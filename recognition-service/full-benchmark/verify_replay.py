"""Replay all score-affecting decisions from the official compact results without image inference."""
import argparse
import csv
import gzip
import json
from pathlib import Path
import re
import tempfile
from types import SimpleNamespace

from decision import decide
from reconcile_archive import write_table
from replay_rows import restore
from score import score


def verify(labels_path, results):
    report = json.loads((results/"report.json").read_text())
    with labels_path.open(encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        columns = reader.fieldnames
        declared = {r["filename"]: r for r in reader}
    if len(declared) != 52_092:
        raise ValueError("Wrong publisher roster")
    with tempfile.TemporaryDirectory() as temp:
        directory = Path(temp)
        recovered = directory/"predictions.jsonl"
        available = {}
        with gzip.open(results/"scans.csv.gz","rt",encoding="utf-8",newline="") as csv_input, recovered.open("w") as out:
            for row in csv.DictReader(csv_input):
                name = row["filename"]
                filename = re.fullmatch(r"(\d+)_(front|back)\.jpg",name)
                if name in available or not filename:
                    raise ValueError("Duplicate or unrecognised metadata key: "+name)
                available[name] = declared.get(name, dict(filename=name,cert_id=filename[1],side=filename[2],
                         catalog="unknown",label_status="unmapped",reason="no_publisher_metadata",
                         split="unscored",source_exposed=False))
                if available[name]["side"] != row["side"]:
                    raise ValueError("Mismatched card side: "+name)
                output = {k:row[k] for k in ("filename","sha256")}
                output.update({p:restore(row,p) for p in ("baseline","candidate")})
                out.write(json.dumps(output)+"\n")
        with (results/"metadata-only.csv").open(encoding="utf-8",newline="") as f:
            missing = {r["filename"] for r in csv.DictReader(f)}
        if set(declared)-set(available) != missing:
            raise ValueError("Wrong missing-photo ledger")
        truth = directory/"physical-truth.csv"
        write_table(truth, columns, available.values())
        replay = score(SimpleNamespace(labels=truth,predictions=[[recovered]],output=directory/"replay.json",
                                       rows=None,allow_partial=False))
        for key in ("groups","counts","front_label_reasons","pixel_duplicate_audit","predicted_files"):
            if replay[key] != report[key]:
                raise ValueError("Score field differs on replay: "+key)
        extras = set(available)-set(declared)
        replay.update(complete=not missing and not extras, manifest_files=len(declared), missing_files=len(missing))
        verdict = decide(replay)
        if verdict != json.loads((results/"decision.json").read_text()):
            raise ValueError("Default decision differs on replay")
        print(f"Verified all group metrics and {verdict['eligible_policy']} decision from {len(available):,} scored rows.")


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--labels",type=Path,required=True)
    p.add_argument("--results",type=Path,required=True)
    args=p.parse_args()
    verify(args.labels,args.results)
