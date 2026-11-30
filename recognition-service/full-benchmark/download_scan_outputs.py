"""Download the original run's 104 official ZIPs and verify each API digest before extraction."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess
import zipfile


def fetch_one(artifact, repo, dest):
    name = artifact["name"]
    index = re.fullmatch(r"index-([0-7])", name)
    worker = re.fullmatch(r"scored-([0-7])-(1[01]|[0-9])", name)
    if index:
        member, subdir = f"shard-{index[1]}.json", "parts"
    elif worker:
        member, subdir = f"predictions-{worker[1]}-{worker[2]}.jsonl.gz", "predictions"
    else:
        raise ValueError(f"Unexpected artifact: {name}")
    archive = subprocess.check_output(["gh", "api", f"repos/{repo}/actions/artifacts/{int(artifact['id'])}/zip"])
    if "sha256:"+hashlib.sha256(archive).hexdigest() != artifact["digest"]:
        raise ValueError(f"Official ZIP digest mismatch: {name}")
    with zipfile.ZipFile(BytesIO(archive)) as zipped:
        if zipped.namelist() != [member] or zipped.getinfo(member).file_size > 32 * 1024 * 1024:
            raise ValueError(f"Unexpected ZIP contents: {name}")
        target = dest/subdir/member
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(zipped.read(member))


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--artifacts", required=True, type=Path)
    p.add_argument("--repo", required=True)
    p.add_argument("--dest", required=True, type=Path)
    args=p.parse_args()
    rows=json.loads(args.artifacts.read_text())
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(lambda row: fetch_one(row,args.repo,args.dest), rows))
    print(f"Verified {len(rows)} official ZIP digests")
