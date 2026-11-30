"""Pin the public physical scans and fetch an integrity-checked slice for a worker."""
import argparse
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import tarfile
import time
import urllib.request

DATA_REV = "02e6b335b59b67e2d2df678ce8fcff4b1a0b1d8a"
DATA_URL = f"https://huggingface.co/datasets/jyesr/pokemon-tcg-grading/resolve/{DATA_REV}"
WEIGHTS_REV = "7023a525f30e7f5c09a7d0f74a0aeabc3a0167be"
WEIGHTS_URL = f"https://huggingface.co/cardcorpus/pokemon-card-scanner/resolve/{WEIGHTS_REV}"
MANIFEST_HASH = "1027e930313a470ed4c5e5de9872af243f70adaaa3897f29c670083a52170d7c"
LABELS_HASH = "b4abe10c628eb621022de643dc4a1dbe372a1fa568ffa78ff3f1fa98ba8b41e4"
SHARDS = [
    (2152550400, "ca2c048657d39d879403edb5fe52791dd4b875ab457178da15d32075b05af81e"),
    (2152417280, "06adba9a9a16d7c4bf4a0763672cffc17856e33e338ac3cf430c44e04d3a5c5e"),
    (2152591360, "4fba0fe5bf1aeee0be7b4dac5b62565ed43b1150bf6498d6b63e782f6d3eee38"),
    (2152990720, "2c4e8e941fef9b0431108fdce6844ef26bd99efc1de38f722082cec1e4f539c5"),
    (2152888320, "0a1ab5becc5abcb3f25c93ca0f13be9d28e8584d4289ef2fa39088345953d4d1"),
    (2152785920, "0fb77d0e4de369bdabebc47952cbd137450ed0a0cc98076ee049f90090973468"),
    (2152796160, "3cba64ed1e4f991b478969b50cd4fa060cb64b6ed8f18e5f6b2b0ec64822d1cc"),
    (1913569280, "998930f7927618fd274fbd8ed86173b881549dc2a61d454d75075638e3d08241"),
]


def download(url, dest, digest=None, bounds=None):
    dest.parent.mkdir(parents=True, exist_ok=True)
    temp = dest.with_suffix(dest.suffix + ".part")
    for attempt in range(4):
        try:
            headers = {"User-Agent": "Stackr-public-card-benchmark/1.0"}
            if bounds:
                start, end, total = bounds
                headers["Range"] = f"bytes={start}-{end - 1}"
                target = f"{url}?part={start}-{end - 1}"
            else:
                target = url
            with urllib.request.urlopen(urllib.request.Request(target, headers=headers), timeout=120) as response:
                if bounds and (response.status != 206 or response.headers.get("Content-Range") != f"bytes {start}-{end - 1}/{total}"):
                    raise ValueError("Archive server did not return the requested range")
                hash_ = hashlib.sha256()
                with temp.open("wb") as file:
                    while chunk := response.read(1 << 20):
                        file.write(chunk)
                        hash_.update(chunk)
            if (digest and hash_.hexdigest() != digest) or (bounds and temp.stat().st_size != end - start):
                raise ValueError("Download did not match the pinned content")
            temp.replace(dest)
            return
        except Exception:
            temp.unlink(missing_ok=True)
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


def index_shard(shard, dest, num_parts=12):
    """Split only at TAR headers; validate the entire archive against the publisher."""
    size, expected = SHARDS[shard]
    url = f"{DATA_URL}/data_shard_{shard:04d}.tar"
    dest.mkdir(exist_ok=True, parents=True)
    archive = dest / f"shard-{shard}.tar"
    download(url, archive, expected, (0, size, size))
    try:
        with tarfile.open(archive, "r:") as tar:
            members = [(m.offset, m.name) for m in tar if m.isfile() and m.name.lower().endswith((".jpg", ".jpeg", ".png", ".webp"))]
        if not members or members[0][0]:
            raise ValueError("Unexpected archive layout")
        positions = [len(members) * i // num_parts for i in range(num_parts)] + [len(members)]
        parts = []
        with archive.open("rb") as file:
            for i, (first, after) in enumerate(zip(positions, positions[1:])):
                start = members[first][0]
                end = members[after][0] if after < len(members) else size
                remaining = end-start
                hash_ = hashlib.sha256()
                while remaining:
                    block = file.read(min(1 << 20, remaining))
                    if not block:
                        raise EOFError("Unexpected end of archive")
                    hash_.update(block)
                    remaining -= len(block)
                names = [name for _, name in members[first:after]]
                parts.append(dict(shard=shard, part=i, start=start, end=end, files=len(names),
                                  sha256=hash_.hexdigest(), names_sha256=hashlib.sha256("\n".join(names).encode()).hexdigest()))
        (dest / f"shard-{shard}.json").write_text(json.dumps(parts) + "\n")
    finally:
        archive.unlink(missing_ok=True)


def fetch_model(dest):
    manifest = dest / "SHA256SUMS"
    download(f"{WEIGHTS_URL}/SHA256SUMS", manifest, MANIFEST_HASH)
    def fetch(line):
        digest, name = line.split(maxsplit=1)
        download(f"{WEIGHTS_URL}/{name}", dest / name, digest)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(fetch, manifest.read_text().splitlines()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    for name in ("index", "part", "model", "metadata", "catalogue"):
        cmd = sub.add_parser(name)
        cmd.add_argument("--dest", type=Path, required=True)
        if name in ("index","part"):
            cmd.add_argument("--shard", type=int, choices=range(8), required=True)
        if name == "part":
            cmd.add_argument("--parts", type=Path, required=True)
            cmd.add_argument("--part", type=int, required=True)
    args = parser.parse_args()
    if args.action == "index":
        index_shard(args.shard, args.dest)
    elif args.action == "part":
        piece = next(r for r in json.loads(args.parts.read_text()) if r["shard"] == args.shard and r["part"] == args.part)
        url = f"{DATA_URL}/data_shard_{args.shard:04d}.tar"
        download(url, args.dest, piece["sha256"], (piece["start"], piece["end"], SHARDS[args.shard][0]))
    elif args.action == "catalogue":
        download(f"{WEIGHTS_URL}/index/cards.jsonl.gz", args.dest, "9c3d5c39beb9b0becc6699264874f4b74f5e80f438cdf528f690617215db3188")
    elif args.action == "model":
        fetch_model(args.dest)
    else:
        download(f"{DATA_URL}/metadata.csv", args.dest, LABELS_HASH)
