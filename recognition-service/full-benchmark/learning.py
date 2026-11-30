"""Build and replay exact-print regression cases from verified development images only."""
import argparse
from collections import Counter, defaultdict
import csv
import gzip
import json
from pathlib import Path

AUDIT = Path(__file__).with_name("source-audit.json")
FIELDS = ["filename", "sha256", "expected_print_id", "case", "previous_first", "updated_first",
          "updated_rank", "updated_wrong_strong"]


def table(path):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8-sig", newline="") as stream:
        yield from csv.DictReader(stream)


def excluded_hashes():
    audit = json.loads(AUDIT.read_text())
    hashes = set(audit["cross_side_sha256"]) | set(audit["visually_checked_non_pokemon_payloads"])
    if len(hashes) != audit["duplicate_hash_groups"]:
        raise ValueError("Review the global duplicate groups before selecting learning cases")
    return hashes


def describes_miss(first, expected):
    if not first:
        return "no_suggestion"
    observed = first.split("/", 2)
    correct = expected.split("/", 2)
    if observed[0] != correct[0]:
        return "different_language"
    if observed[1] != correct[1]:
        return "same_language_different_set"
    return "same_set_different_entry"


def development(rows):
    excluded = excluded_hashes()
    for row in rows:
        if row["split"] != "development" or row.get("manifest_split","development") != "development":
            continue
        if row["side"] != "front" or row["label_status"] != "mapped" or not row["expected_print_id"]:
            continue
        if row["sha256"] in excluded or row.get("source_side_conflict") == "1" or row.get("visually_verified_non_pokemon_content"):
            continue
        yield row


def build(inputs, directory):
    seen = {}
    totals = Counter()
    misses = Counter()
    languages = defaultdict(Counter)
    print_counts = defaultdict(Counter)
    unique = set()
    cases = {}
    for path in inputs:
        for row in development(table(path)):
            digest = row["sha256"]
            signature = (row["expected_print_id"], *(row[p+"_"+k] for p in ("baseline","candidate")
                                                       for k in ("first_id","outcome","exact_rank")))
            if digest in seen:
                if seen[digest] != signature:
                    raise ValueError("Conflicting development measurements for "+row["filename"])
                continue
            seen[digest] = signature
            if any(row[p+"_outcome"] == "error" for p in ("baseline", "candidate")):
                totals["processing_errors"] += 1
                continue
            expected = row["expected_print_id"]
            before, after = row["baseline_first_id"], row["candidate_first_id"]
            before_correct, after_correct = before == expected, after == expected
            wrong_strong = row["candidate_outcome"] == "accepted_wrong"
            totals["scored"] += 1
            totals["baseline_correct"] += before_correct
            totals["updated_correct"] += after_correct
            totals["baseline_wrong_strong"] += row["baseline_outcome"] == "accepted_wrong"
            totals["updated_wrong_strong"] += wrong_strong
            before_strong_wrong = row["baseline_outcome"] == "accepted_wrong"
            totals["new_wrong_strong"] += wrong_strong and not before_strong_wrong
            totals["baseline_in_five"] += row["baseline_exact_rank"] in ("1","2","3","4","5")
            totals["updated_in_five"] += row["candidate_exact_rank"] in ("1","2","3","4","5")
            for bucket in (languages[expected.split("/",1)[0]], print_counts[expected]):
                bucket["scans"] += 1
                bucket["before"] += before_correct
                bucket["after"] += after_correct
            unique.add(expected)
            if after_correct:
                case = "preserve_previous_match" if before_correct else "preserve_correction"
            else:
                misses[describes_miss(after, expected)] += 1
                if before_correct:
                    case = "restore_lost_match"
                elif row["candidate_exact_rank"] in ("2","3","4","5"):
                    case = "move_correct_choice_to_first"
                else:
                    case = "retrieve_missing_print"
            totals[case] += 1
            record = dict(filename=row["filename"], sha256=digest, expected_print_id=expected, case=case,
                          previous_first=before, updated_first=after, updated_rank=row["candidate_exact_rank"],
                          updated_wrong_strong=int(wrong_strong))
            # Preserve a strong mistake separately even when another example of the same print was uncertain.
            key = (expected, case, wrong_strong)
            if key not in cases or digest < cases[key]["sha256"]:
                cases[key] = record
    if not seen or not cases:
        raise ValueError("No scoreable development examples")
    directory.mkdir(parents=True, exist_ok=True)
    with (directory/"cases.csv").open("w", encoding="utf-8", newline="") as out:
        writer = csv.DictWriter(out, fieldnames=FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(cases[k] for k in sorted(cases))
    balanced = {k:round(100*sum(c[k]/c["scans"] for c in print_counts.values())/len(print_counts),3)
                for k in ("before","after")}
    summary = {"development_counts":dict(totals), "distinct_prints":len(unique),
               "print_balanced_percent":balanced, "languages":dict(languages),
               "remaining_first_suggestion_errors":dict(misses),"regression_cases":len(cases)}
    (directory/"learning.json").write_text(json.dumps(summary,indent=2)+"\n")
    return summary


def check(cases_path, inputs, policy):
    cases = {row["sha256"]:row for row in table(cases_path)}
    if not cases:
        raise ValueError("Empty case file")
    measured = {}
    counts = Counter()
    failures = []
    for path in inputs:
        for row in development(table(path)):
            digest = row["sha256"]
            if digest not in cases:
                continue
            expected = cases[digest]["expected_print_id"]
            if expected != row["expected_print_id"]:
                raise ValueError("Ground truth changed for "+row["filename"])
            observed = (row[policy+"_first_id"],row[policy+"_outcome"])
            if digest in measured:
                if measured[digest] != observed:
                    raise ValueError("Conflicting predictions for "+row["filename"])
                continue
            measured[digest] = observed
            was_correct = cases[digest]["updated_first"] == expected
            exact = observed[0] == expected
            key = ("preserved" if exact else "regressed") if was_correct else ("now_correct" if exact else "still_to_fix")
            counts[key] += 1
            if observed[1] == "error" or (was_correct and not exact) or (
                observed[1] == "accepted_wrong" and cases[digest]["updated_wrong_strong"] == "0"
            ):
                failures.append(row["filename"])
    if cases.keys()-measured.keys():
        raise ValueError(f"Missing {len(cases.keys()-measured.keys())} required development cases")
    return {"replayed":len(measured), "counts":dict(counts), "failures":failures}


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="command",required=True)
    make=sub.add_parser("build")
    make.add_argument("--output",required=True,type=Path)
    verify=sub.add_parser("check")
    verify.add_argument("--cases",required=True,type=Path)
    verify.add_argument("--policy",choices=("baseline","candidate","review_only"),default="candidate")
    for cmd in (make,verify):
        cmd.add_argument("--scores",required=True,nargs="+",type=Path)
    args=parser.parse_args()
    result=build(args.scores,args.output) if args.command=="build" else check(args.cases,args.scores,args.policy)
    print(json.dumps(result,indent=2))
    if result.get("failures"):
        raise SystemExit(1)
