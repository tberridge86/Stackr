"""Score the paired scan results and their predeclared review-only projection."""
import argparse
import csv
import json
import re
from label_map import Families
from collections import Counter, defaultdict
from contextlib import ExitStack
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.cardcorpus import REVIEW_VERSION, review_only_result

POLICIES = ("baseline", "candidate", "review_only")
METRICS = ("first_exact", "in_five", "accepted", "accepted_exact", "accepted_wrong",
           "abstained", "abstained_first_exact", "has_suggestion", "wrong_language_first",
           "back_detected", "error")
ROW_FIELDS = ("first_id", "first_quality", "outcome", "exact_rank", "all_ids")


def review_only(baseline, candidate):
    """Keep the updated print ranking but retain the original confidence decision."""
    if baseline is None or candidate is None:
        return None
    return review_only_result(baseline, candidate)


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
        self.paired = {policy: Counter() for policy in POLICIES[1:]}
        self.print_scores = defaultdict(lambda: [0] * (1+len(POLICIES)))
        self.families = set()

    def add(self, label, classification, by_policy):
        for policy in POLICIES:
            self.counts[policy].update(by_policy[policy])
        baseline = by_policy["baseline"]
        for policy in POLICIES[1:]:
            for metric in ("first_exact", "accepted_exact", "accepted_wrong", "in_five"):
                if baseline[metric] != by_policy[policy][metric]:
                    direction = "_gained" if by_policy[policy][metric] else "_lost"
                    self.paired[policy][metric+direction] += 1
        if classification == "mapped_front":
            values = self.print_scores[label["expected_print_id"]]
            values[0] += 1
            for i, policy in enumerate(POLICIES, 1):
                values[i] += by_policy[policy]["first_exact"]
            self.families.add(label["art_family"])

    def result(self, classification):
        result = {
            "files": self.counts["baseline"]["n"],
            "paired_changes": dict(sorted(self.paired["candidate"].items())),
            "review_only_paired_changes": dict(sorted(self.paired["review_only"].items())),
        }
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


def reconcile_input_hashes(labels, paths_to_read):
    """Read only file names and image-byte hashes to close cross-split duplicate paths."""
    connected = Families()
    first_group = {}
    associations = defaultdict(set)
    exposed_unknown = set()
    seen = set()
    for path in paths_to_read:
        with path.open(encoding="utf-8") as fh:
            for line in fh:
                row = json.loads(line)
                filename, digest = row["filename"], row.get("sha256")
                if filename not in labels or filename in seen:
                    raise ValueError("Unexpected or duplicate prediction: "+filename)
                if not isinstance(digest, str) or re.fullmatch(r"[0-9a-f]{64}", digest) is None:
                    raise ValueError("Missing or invalid source image hash: "+filename)
                seen.add(filename)
                label = labels[filename]
                if label["side"] == "front" and label["label_status"] in {"mapped", "outside"}:
                    # Identity conflicts must also include prints without a linked art family.
                    identity = label["expected_print_id"] if label["label_status"] == "mapped" else "outside"
                    associations[digest].add(identity)
                family = label["art_family"]
                if not family and str(label.get("source_exposed", "")).lower() == "true":
                    family = "exposed-cert:"+label["cert_id"]
                    exposed_unknown.add(family)
                if not family:
                    continue
                connected.link(family, first_group.setdefault(digest, family))
    development_roots = {connected.find(label["art_family"]) for label in labels.values()
                         if label["art_family"] and label["split"] == "development"}
    development_roots.update(connected.find(key) for key in exposed_unknown)
    moved = {label["art_family"] for label in labels.values()
             if label["art_family"] and label["split"] == "protected"
             and connected.find(label["art_family"]) in development_roots}
    conflicting = {digest for digest, ids in associations.items() if len(ids) > 1}
    return moved, conflicting, seen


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
    moved, conflicting, roster = reconcile_input_hashes(labels, paths_to_read)
    if len(roster) != len(labels) and not args.allow_partial:
        raise ValueError(f"Missing predictions: {len(labels)-len(roster)} of {len(labels)} files")
    columns = ["filename", "side", "catalog", "split", "label_status", "reason", "expected_print_id", "art_family", "manifest_split", "manifest_label_status", "sha256"]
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
                    original = labels[name]
                    label = original.copy()
                    if label["art_family"] in moved:
                        label["split"] = "development"
                    if label["side"] == "front" and r["sha256"] in conflicting:
                        label.update(split="unscored", label_status="unmapped", reason="contradictory_labels_for_identical_pixels")
                    classification = "back" if label["side"] == "back" else label["label_status"]+"_front"
                    row = {field: label[field] for field in columns[:8]}
                    row.update(sha256=r["sha256"], manifest_split=original["split"], manifest_label_status=original["label_status"])
                    by_policy = {}
                    policies = {key: r[key] for key in ("baseline", "candidate")}
                    policies["review_only"] = review_only(policies["baseline"], policies["candidate"])
                    for policy, response in policies.items():
                        by_policy[policy], detail = evaluate(label, response)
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
        "review_only_policy": REVIEW_VERSION,
        "review_only_definition": "The baseline acceptance decision is retained. Changed suggestions on unresolved scans receive language_review. Already accepted results stay intact.",
        "pixel_duplicate_audit": {"protected_families_moved_to_development": sorted(moved),
                                  "contradictory_front_hashes_unscored": sorted(conflicting)},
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
