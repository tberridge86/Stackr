"""Fetch hash-verified case pixels, then run the previous and new print policies together."""
import argparse
import csv
import gzip
import hashlib
import json
from pathlib import Path


def chunk_rows(roster, part, parts):
    with roster.open() as f:
        rows = sorted(csv.DictReader(f), key=lambda row:(int(row["shard"]),int(row["payload_offset"])))
    if len(rows) != 988 or len({r["sha256"] for r in rows}) != len(rows):
        raise ValueError("The frozen union must contain 988 distinct payloads")
    return rows[len(rows)*part//parts:len(rows)*(part+1)//parts]


def fetch_images(rows, directory):
    from archive import download, DATA_URL, SHARDS
    directory.mkdir(parents=True, exist_ok=True)
    groups = []
    for row in rows:
        shard = int(row["shard"])
        start = int(row["payload_offset"])
        end = start+int(row["byte_length"])
        if groups and shard == groups[-1][0] and start-groups[-1][2] <= 1024*1024 and end-groups[-1][1] <= 20*1024*1024:
            groups[-1][2] = end
            groups[-1][3].append(row)
        else:
            groups.append([shard,start,end,[row]])
    for shard,start,end,group in groups:
        path = directory/"range.tmp"
        download(f"{DATA_URL}/data_shard_{shard:04d}.tar",path,bounds=(start,end,SHARDS[shard][0]))
        data = path.read_bytes()
        for row in group:
            offset = int(row["payload_offset"])-start
            pixels = data[offset:offset+int(row["byte_length"])]
            if hashlib.sha256(pixels).hexdigest() != row["sha256"]:
                raise ValueError("Source image SHA mismatch")
            (directory/row["sha256"]).write_bytes(pixels)
        path.unlink()


def run_scan(rows, args):
    from recognize import CardCorpus, mobile_import
    from app.cardcorpus import rank_review_candidates
    model = CardCorpus.load(str(args.weights))
    with gzip.open(args.output,"xt", encoding="utf-8") as f:
        for n,row in enumerate(rows,1):
            key = row["sha256"]
            pixels = (args.images/key).read_bytes()
            if hashlib.sha256(pixels).hexdigest() != key:
                raise ValueError("Input image SHA mismatch")
            _, previous, evidence = model.identify_rank_context(mobile_import(pixels))
            updated = rank_review_candidates(previous,evidence)
            result = {"sha256":key,"previous":previous,"updated":updated}
            f.write(json.dumps(result,separators=(",",":"))+"\n")
            if n%20==0:
                print(f"{n}/{len(rows)} scans",flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("fetch","scan"))
    parser.add_argument("--roster", type=Path, required=True)
    parser.add_argument("--part", type=int, required=True)
    parser.add_argument("--parts", type=int, default=12)
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--weights", type=Path)
    parser.add_argument("--output", type=Path)
    args=parser.parse_args()
    if not 0 <= args.part < args.parts:
        parser.error("Invalid case partition")
    rows=chunk_rows(args.roster,args.part,args.parts)
    if args.mode=="fetch":
        fetch_images(rows,args.images)
    elif args.weights and args.output:
        run_scan(rows,args)
    else:
        parser.error("Scanning requires weights and an output file")
