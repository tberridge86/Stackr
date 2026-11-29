"""Compare a byte-verified replay to the 970 saved cases and the 74 development misses."""
import argparse
from collections import Counter
import csv
import gzip
import json
from pathlib import Path


def records(path):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path,"rt",encoding="utf-8",newline="") as f:
        return list(csv.DictReader(f))


def rank(ids, expected):
    return ids.index(expected)+1 if expected in ids else 0


def compare(learning, predictions, output):
    saved = {r["sha256"]:r for r in records(learning/"cases.csv")}
    previous = {r["sha256"]:r for r in records(learning/"measurements.csv.gz")}
    target = {k for k,r in previous.items() if r["candidate_exact_rank"] in ("2","3","4","5")}
    if (len(saved),len(target),len(saved.keys() & target)) != (970,74,56):
        raise ValueError("Historical case or miss roster changed")
    required = saved.keys() | target
    seen = set()
    rows = []
    groups = {}
    for path in sorted(predictions.glob("replay-*.jsonl.gz")):
        with gzip.open(path,"rt",encoding="utf-8") as f:
            for line in f:
                item=json.loads(line)
                key=item["sha256"]
                if key in seen or key not in required:
                    raise ValueError("Unexpected or duplicate case")
                seen.add(key)
                source=previous[key]
                expected=source["expected_print_id"]
                old,new=item["previous"],item["updated"]
                old_ids=[c["printId"] for c in old["candidates"]]
                new_ids=[c["printId"] for c in new["candidates"]]
                saved_ids=source["candidate_all_ids"].split("|") if source["candidate_all_ids"] else []
                old_rank,new_rank=rank(old_ids,expected),rank(new_ids,expected)
                saved_rank=rank(saved_ids,expected)
                strong=old["status"]=="candidate"
                if old["status"]!=new["status"] or (strong and old!=new) or Counter(old_ids)!=Counter(new_ids):
                    raise ValueError("New policy changed strength, an accepted response or shortlist membership")
                old_exact,new_exact,saved_exact = old_rank==1,new_rank==1,saved_rank==1
                saved_strong=source["candidate_outcome"] in ("accepted_exact","accepted_wrong")
                metrics=dict(scans=1,saved_exact=int(saved_exact),fresh_v1_exact=int(old_exact),new_exact=int(new_exact),
                             fixed=int(not saved_exact and new_exact),lost=int(saved_exact and not new_exact),
                             still_correct=int(saved_exact and new_exact),still_wrong=int(not saved_exact and not new_exact),
                             fixed_vs_fresh=int(not old_exact and new_exact),lost_vs_fresh=int(old_exact and not new_exact),
                             rank_improved=int(bool(new_rank) and (not saved_rank or new_rank<saved_rank)),
                             rank_lowered=int(bool(saved_rank) and (not new_rank or new_rank>saved_rank)),
                             any_rerank=int(old_ids!=new_ids),strong_wrong_before=int(saved_strong and not saved_exact),
                             strong_wrong_after=int(strong and not new_exact),
                             v1_first_drift=int(saved_ids[:1]!=old_ids[:1]),v1_order_drift=int(saved_ids!=old_ids),
                             v1_status_drift=int(strong!=saved_strong),v1_quality_drift=int(source["candidate_first_quality"]!=old["quality"]))
                for label,belongs in (("fixed_970",key in saved),("target_74",key in target),
                                      ("overlap_56",key in saved and key in target),
                                      ("only_18_targets",key not in saved),("union_988",True)):
                    if belongs:
                        groups.setdefault(label,Counter()).update(metrics)
                rows.append(dict(filename=source["filename"],sha256=key,expected_print_id=expected,
                                 in_970=int(key in saved),in_74=int(key in target),saved_first=saved_ids[0] if saved_ids else "",
                                 fresh_v1_first=old_ids[0] if old_ids else "",new_first=new_ids[0] if new_ids else "",
                                 saved_rank=saved_rank,fresh_v1_rank=old_rank,new_rank=new_rank,
                                 old_status=old["status"],new_status=new["status"],new_quality=new["quality"],
                                 new_order="|".join(new_ids)))
    if seen!=required:
        raise ValueError(f"Expected 988 distinct decisions, got {len(seen)}")
    output.mkdir(parents=True,exist_ok=True)
    with (output/"printing-replay.csv").open("w",encoding="utf-8",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator="\n")
        writer.writeheader()
        writer.writerows(sorted(rows,key=lambda r:r["sha256"]))
    result={k:dict(v) for k,v in groups.items()}
    (output/"result.json").write_text(json.dumps(result,indent=2,sort_keys=True)+"\n")
    return result


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ("learning","predictions","output"):
        parser.add_argument("--"+key,type=Path,required=True)
    args=parser.parse_args()
    print(json.dumps(compare(args.learning,args.predictions,args.output),indent=2))
