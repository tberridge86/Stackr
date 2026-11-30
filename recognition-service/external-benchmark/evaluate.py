"""Frozen external-photo evidence; inference never reads exact-card labels.

The inference roster contains only anonymous IDs and payload hashes. Run it in a
Linux network namespace with no external interfaces after downloading the pinned
model. This harness does not activate a policy or write application data.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import platform
import re
import resource
import subprocess
import sys
import time


POLICIES = ("baseline", "linked-print-evidence-v1", "linked-print-review-v1", "text-review-rank-v2")
SERVICE = Path(__file__).resolve().parents[1]


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_unique(path):
    rows = json.loads(Path(path).read_text())
    if not isinstance(rows, list) or not rows:
        raise ValueError("Expected a nonempty JSON row list")
    by_id = {}
    for row in rows:
        key = row.get("id")
        if not isinstance(key, str) or key in by_id:
            raise ValueError("Missing or duplicate row identity")
        by_id[key] = row
    return by_id


def infer(args):
    protocol = json.loads(args.protocol.read_text())
    if digest(args.roster) != protocol["roster_sha256"]:
        raise ValueError("Inference roster changed after protocol freeze")
    for relative, expected in protocol["scanner_source_sha256"].items():
        if digest(SERVICE / relative) != expected:
            raise ValueError("Scanner source changed: " + relative)
    roster = read_unique(args.roster)
    if len(roster) != protocol["images"]:
        raise ValueError("Frozen cohort size changed")
    for row in roster.values():
        if set(row) != {"id", "sha256"} or not re.fullmatch(r"[0-9a-f]{64}", row["sha256"]):
            raise ValueError("Inference roster must contain only ID and SHA-256")
        if digest(args.images / (row["sha256"] + ".image")) != row["sha256"]:
            raise ValueError("Original image bytes changed: " + row["id"])
    # /proc remains readable when the host restricts netlink socket inspection.
    interfaces = [line.split(":", 1)[0].strip() for line in Path("/proc/net/dev").read_text().splitlines()[2:]]
    if interfaces != ["lo"]:
        raise RuntimeError("Run in an isolated network namespace with only loopback")
    args.output.mkdir(parents=True, exist_ok=False)
    sys.path.insert(0, str(SERVICE))
    sys.path.insert(0, str(SERVICE / "full-benchmark"))
    from app.cardcorpus import CardCorpus, MODEL_REVISION, rank_review_candidates, review_only_result
    from recognize import mobile_import

    start = time.monotonic()
    started_at = datetime.now(timezone.utc).isoformat()
    model = CardCorpus.load(str(args.weights))
    load_seconds = time.monotonic() - start
    runtime = {
        "started_at_utc": started_at,
        "protocol_sha256": digest(args.protocol),
        "roster_sha256": digest(args.roster),
        "runner_sha256": digest(__file__),
        "model_revision": MODEL_REVISION,
        "policies": list(POLICIES),
        "snapshot_manifest_sha256": digest(args.weights / "SHA256SUMS"),
        "network_interfaces": interfaces,
        "python": sys.version,
        "platform": platform.platform(),
        "cpu_count": os.cpu_count(),
        "model_load_seconds": round(load_seconds, 6),
        "packages": {name: importlib.metadata.version(name) for name in (
            "cardcorpus-scanner", "torch", "torchvision", "numpy", "pillow", "onnxruntime", "opencv-python-headless"
        )},
        "tesseract": subprocess.check_output(["tesseract", "--version"], text=True).splitlines()[0],
        "timing_scope": "Sequential local CPU, four policies sharing one visual search; excludes upload, queue, API, phone and production load.",
    }
    (args.output / "runtime-start.json").write_text(json.dumps(runtime, indent=2) + "\n")
    errors = 0
    with (args.output / "predictions.jsonl").open("x") as out:
        for index, row in enumerate(roster.values(), 1):
            result = dict(row)
            item_start = time.monotonic()
            try:
                original = (args.images / (row["sha256"] + ".image")).read_bytes()
                prepared = mobile_import(original)
                result["preprocessed_sha256"] = hashlib.sha256(prepared).hexdigest()
                baseline, evidence, context = model.identify_rank_context(prepared)
                result["responses"] = dict(zip(POLICIES, (
                    baseline, evidence, review_only_result(baseline, evidence), rank_review_candidates(evidence, context)
                )))
                result["rank_context"] = context
            except Exception as exc:
                errors += 1
                result["error"] = {"type": type(exc).__name__, "message": str(exc)}
            result["seconds"] = round(time.monotonic() - item_start, 6)
            out.write(json.dumps(result, ensure_ascii=False, allow_nan=False) + "\n")
            out.flush()
            if index % 10 == 0 or index == len(roster):
                print(json.dumps({"processed": index, "total": len(roster), "errors": errors}), flush=True)
    runtime.update(
        completed_at_utc=datetime.now(timezone.utc).isoformat(),
        processed=len(roster), errors=errors,
        total_seconds=round(time.monotonic() - start, 6),
        maximum_process_rss_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
        predictions_sha256=digest(args.output / "predictions.jsonl"),
    )
    (args.output / "runtime.json").write_text(json.dumps(runtime, indent=2) + "\n")


def score_rows(labels, predictions):
    if set(labels) != set(predictions):
        raise ValueError("Prediction and label rosters differ")
    details = []
    for key, label in labels.items():
        result = predictions[key]
        if result["sha256"] != label["sha256"]:
            raise ValueError("Prediction image hash differs from label: " + key)
        if label["side"] not in {"front", "back"}:
            raise ValueError("Unknown side")
        expected = label.get("expected_print_id")
        if (label["side"] == "front") != bool(expected):
            raise ValueError("Every scored front needs an independent exact label; backs must not have one")
        for policy in POLICIES:
            response = (result.get("responses") or {}).get(policy)
            error = bool(result.get("error"))
            if not error and response is None:
                raise ValueError("Missing policy response without an error")
            candidates = (response or {}).get("candidates", [])
            ids = [candidate["printId"] for candidate in candidates]
            if len(ids) > 5 or len(ids) != len(set(ids)):
                raise ValueError("Invalid candidate roster")
            if any(not math.isfinite(c["similarity"]) for c in candidates):
                raise ValueError("Non-finite similarity")
            strong = (response or {}).get("status") == "candidate"
            if strong and not ids:
                raise ValueError("Strong status without a candidate")
            rank = ids.index(expected) + 1 if expected in ids else None
            details.append({
                "id": key, "sha256": label["sha256"], "source_id": label["source_id"],
                "side": label["side"], "language": label.get("language"),
                "expected_print_id": expected, "policy": policy,
                "first_print_id": ids[0] if ids else None,
                "exact_rank": rank, "strong": strong, "wrong_strong": strong and rank != 1,
                "any_suggestion": bool(ids), "quality": (response or {}).get("quality"),
                "processing_error": error,
            })
    groups = {}
    for side in ("front", "back"):
        for policy in POLICIES:
            rows = [r for r in details if r["side"] == side and r["policy"] == policy]
            item = {
                "images": len(rows), "unique_image_hashes": len({r["sha256"] for r in rows}),
                "processing_errors": sum(r["processing_error"] for r in rows),
                "strong_suggestions": sum(r["strong"] for r in rows),
                "wrong_strong": sum(r["wrong_strong"] for r in rows),
                "any_suggestion": sum(r["any_suggestion"] for r in rows),
                "quality_counts": dict(Counter(r["quality"] or "processing_error" for r in rows)),
            }
            if side == "front":
                by_print = defaultdict(list)
                for r in rows:
                    by_print[r["expected_print_id"]].append(r)
                item.update(
                    exact_first=sum(r["exact_rank"] == 1 for r in rows),
                    exact_in_five=sum(r["exact_rank"] is not None for r in rows),
                    distinct_printings=len(by_print),
                    print_balanced_exact_first_pct=100 * sum(
                        sum(r["exact_rank"] == 1 for r in group) / len(group) for group in by_print.values()
                    ) / len(by_print) if by_print else None,
                    by_language={language: {
                        "images": sum(r["language"] == language for r in rows),
                        "exact_first": sum(r["language"] == language and r["exact_rank"] == 1 for r in rows),
                        "exact_in_five": sum(r["language"] == language and r["exact_rank"] is not None for r in rows),
                    } for language in sorted({r["language"] for r in rows})},
                )
            groups.setdefault(side, {})[policy] = item
    lookup = {(r["id"], r["policy"]): r for r in details}
    paired = {}
    for policy in POLICIES[1:]:
        gains, losses = [], []
        for key, label in labels.items():
            if label["side"] != "front":
                continue
            before = lookup[key, "baseline"]["exact_rank"] == 1
            after = lookup[key, policy]["exact_rank"] == 1
            if after and not before:
                gains.append(key)
            elif before and not after:
                losses.append(key)
        paired[policy] = {"gained_ids": gains, "lost_ids": losses}
    return {"groups": groups, "paired_vs_baseline": paired}, details


def score(args):
    protocol = json.loads(args.protocol.read_text())
    if digest(args.labels) != protocol["labels_sha256"]:
        raise ValueError("Labels changed after protocol freeze")
    labels = read_unique(args.labels)
    predictions = {}
    for line in args.predictions.read_text().splitlines():
        row = json.loads(line)
        if row["id"] in predictions:
            raise ValueError("Duplicate prediction")
        predictions[row["id"]] = row
    summary, details = score_rows(labels, predictions)
    summary.update(protocol_sha256=digest(args.protocol), labels_sha256=digest(args.labels),
                   predictions_sha256=digest(args.predictions), images=len(labels),
                   default_policy_change=False, model_training_performed=False)
    args.output.mkdir(parents=True, exist_ok=False)
    (args.output / "result.json").write_text(json.dumps(summary, indent=2) + "\n")
    with (args.output / "per-image.jsonl").open("x") as out:
        for row in details:
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("infer")
    for field in ("protocol", "roster", "images", "weights", "output"):
        p.add_argument("--" + field, type=Path, required=True)
    p = commands.add_parser("score")
    for field in ("protocol", "labels", "predictions", "output"):
        p.add_argument("--" + field, type=Path, required=True)
    args = parser.parse_args()
    (infer if args.command == "infer" else score)(args)
