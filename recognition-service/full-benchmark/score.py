"""Compare two frozen policies over a complete archive, separating fronts, backs and controls."""
import argparse
import csv
import json
from collections import Counter, defaultdict
from contextlib import ExitStack
from pathlib import Path

POLICIES = ("baseline", "candidate")
METRICS = ("first_exact", "in_five", "accepted", "accepted_exact", "accepted_wrong",
           "abstained", "abstained_first_exact", "has_suggestion", "wrong_language_first",
           "back_detected", "error")
ROW_FIELDS = ("first_id", "first_quality", "outcome", "exact_rank", "all_ids")


def evaluate(label, response):
    """Score the reviewed print separately from an unconfirmed first suggestion."""
    expected = label["expected_print_id"]
    eligible = label["side"] == "front" and label["label_status"] == "mapped"
    negative = label["side"] == "back" or label["label_status"] == "outside"
    counts = Counter(n=1)
    if response is None:
        counts["error"] = 1
        return counts, ("", "", "error", "", "")
    if response["status"] not in {"candidate", "unresolved"}:
        raise ValueError("Unknown app status")
    ids = [c["printId"] for c in response["candidates"]]
    first = ids[0] if ids else ""
    accepted = response["status"] == "candidate"
    if accepted and not first:
        raise ValueError("Accepted response without a first candidate")
    quality = response["quality"]
    rank = ids.index(expected)+1 if eligible and expected in ids else None
    first_exact = rank == 1
    counts.update({"has_suggestion": bool(first), "accepted": accepted, "abstained": not accepted,
                   "back_detected": label["side"] == "back" and quality == "back"})
    if eligible:
        counts.update({"first_exact": first_exact, "in_five": rank is not None and rank <= 5,
                       "accepted_exact": accepted and first_exact, "accepted_wrong": accepted and not first_exact,
                       "abstained_first_exact": not accepted and first_exact,
                       "wrong_language_first": bool(first) and first.split("/", 1)[0] != label["catalog"]})
        outcome = ("accepted_exact" if first_exact else "accepted_wrong") if accepted else "unresolved"
    elif negative:
        counts["accepted_wrong"] = int(accepted)
        outcome = "false_accept" if accepted else "correct_abstention"
    else:
        outcome = "unknown_label"
    return counts, (first, quality, outcome, rank or "", "|".join(ids))


def percentage(n, d):
    return round(100*n/d, 3) if d else None


class Group:
    def __init__(self):
        self.counts = {name: Counter() for name in POLICIES}
        self.paired = Counter()
        self.print_scores = defaultdict(lambda: [0, 0, 0])
        self.families = set()

    def add(self, label, classification, by_policy):
        for policy in POLICIES:
            self.counts[policy].update(by_policy[policy])
        baseline, candidate = (by_policy[name] for name in POLICIES)
        for metric in ("first_exact", "accepted_exact", "accepted_wrong", "in_five"):
            if baseline[metric] != candidate[metric]:
                self.paired[metric+("_gained" if candidate[metric] else "_lost")] += 1
        if classification == "mapped_front":
            values = self.print_scores[label["expected_print_id"]]
            values[0] += 1
            values[1] += baseline["first_exact"]
            values[2] += candidate["first_exact"]
            self.families.add(label["art_family"])

    def result(self, classification):
        result = {"files": self.counts["baseline"]["n"], "paired_changes": dict(sorted(self.paired.items()))}
        for i, policy in enumerate(POLICIES, 1):
            c = self.counts[policy]
            result[policy] = d = {key: c[key] for key in METRICS}
            if classification == "mapped_front":
                d.update({
                    "first_exact_pct_all": percentage(c["first_exact"], c["n"]),
                    "top_five_pct_all": percentage(c["in_five"], c["n"]),
                    "accepted_coverage_pct": percentage(c["accepted"], c["n"]),
                    "accepted_precision_pct": percentage(c["accepted_exact"], c["accepted"]),
                    "unique_print_balanced_first_exact_pct": round(100*sum(v[i]/v[0] for v in self.print_scores.values())/len(self.print_scores), 3),
                })
                result.update(unique_prints=len(self.print_scores), linked_families=len(self.families))
            elif classification in {"back", "outside_front"}:
                d["false_accept_pct_all"] = percentage(c["accepted_wrong"], c["n"])
                d["returned_any_suggestion_pct_all"] = percentage(c["has_suggestion"], c["n"])
        return result


def paths(requested):
    files = []
    for value in requested:
        for p in value:
            if p.is_dir():
                files.extend(sorted(p.rglob("*.jsonl")))
            else:
                files.append(p)
    if not files:
        raise ValueError("No prediction files supplied")
    return files


def score(args):
    with args.labels.open(encoding="utf-8-sig", newline="") as fh:
        label_rows = list(csv.DictReader(fh))
    labels = {r["filename"]: r for r in label_rows}
    if len(labels) != len(label_rows) or not labels:
        raise ValueError("Empty manifest or duplicate source labels")
    seen = set()
    groups = defaultdict(Group)
    known = Counter()
    status_reasons = Counter()
    paths_to_read = paths(args.predictions)
    columns = ["filename", "side", "catalog", "split", "label_status", "reason", "expected_print_id", "art_family", "sha256"]
    columns += [p+"_"+field for p in POLICIES for field in ROW_FIELDS]
    with ExitStack() as files:
        writer = None
        if args.rows:
            args.rows.parent.mkdir(parents=True, exist_ok=True)
            writer = csv.DictWriter(files.enter_context(args.rows.open("w", encoding="utf-8", newline="")), fieldnames=columns)
            writer.writeheader()
        for path in paths_to_read:
            with path.open(encoding="utf-8") as fh:
                for line in fh:
                    r = json.loads(line)
                    name = r["filename"]
                    if name in seen or name not in labels:
                        raise ValueError("Unexpected or duplicate prediction: "+name)
                    seen.add(name)
                    label = labels[name]
                    classification = "back" if label["side"] == "back" else label["label_status"]+"_front"
                    row = {field: label[field] for field in columns[:8]}
                    row["sha256"] = r.get("sha256", "")
                    by_policy = {}
                    for policy in POLICIES:
                        by_policy[policy], detail = evaluate(label, r[policy])
                        row.update(zip((policy+"_"+field for field in ROW_FIELDS), detail))
                    # Keep unknown labels and all backs in reporting independently of print scores.
                    for where, lang in {
                        ("all", "all"), (label["split"], "all"),
                        ("all", label["catalog"]), (label["split"], label["catalog"]),
                    }:
                        groups[where, classification, lang].add(label, classification, by_policy)
                    known[classification] += 1
                    if label["side"] == "front":
                        status_reasons[label["reason"]] += 1
                    if writer:
                        writer.writerow(row)
    if len(seen) != len(labels) and not args.allow_partial:
        raise ValueError(f"Missing predictions: {len(labels)-len(seen)} of {len(labels)} files")
    report = {
        "complete": len(seen) == len(labels), "manifest_files": len(labels),
        "predicted_files": len(seen), "missing_files": len(labels)-len(seen),
        "counts": dict(sorted(known.items())), "front_label_reasons": dict(sorted(status_reasons.items())),
        "groups": {},
    }
    for (split, classification, lang), group in sorted(groups.items()):
        bucket = report["groups"].setdefault(split, {}).setdefault(classification, {})
        bucket[lang] = group.result(classification)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temp = args.output.with_suffix(args.output.suffix+".tmp")
    temp.write_text(json.dumps(report, indent=2)+"\n", encoding="utf-8")
    temp.replace(args.output)
    return report


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--labels", type=Path, required=True)
    p.add_argument("--predictions", type=Path, nargs="+", action="append", required=True,
                   help="JSONL files or directories containing only prediction JSONL files")
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--rows", type=Path)
    p.add_argument("--allow-partial", action="store_true")
    report = score(p.parse_args())
    print(json.dumps({key: report[key] for key in ["complete","predicted_files","missing_files","counts"]}))
