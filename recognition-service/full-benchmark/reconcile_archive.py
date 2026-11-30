"""Reconcile frozen worker decisions with an independently audited physical archive."""
import argparse
import csv
import gzip
import hashlib
import json
import re
import tempfile
from collections import Counter, defaultdict
from io import TextIOWrapper
from pathlib import Path
from types import SimpleNamespace

from decision import decide
from score import score


def roster_digest(rows):
    digest = hashlib.sha256()
    for name, image_hash in sorted(rows):
        digest.update(f"{name}\t{image_hash}\n".encode("utf-8"))
    return digest.hexdigest()


def collect_predictions(parts, predictions, audit, destination, aliases=None, supplemental=None):
    expected = {f"predictions-{s}-{p}.jsonl.gz" for s in range(8) for p in range(12)}
    if {p.name for p in predictions.glob("predictions-*.jsonl.gz")} != expected:
        raise ValueError("Expected all 96 distinct original worker outputs")
    aliases = aliases or {}
    additions = {s: [] for s in range(8)}
    if supplemental is not None:
        with gzip.open(supplemental, "rt", encoding="utf-8") as f:
            for line in f:
                row = json.loads(line)
                alias = aliases.get(row["filename"])
                if not alias or alias["inference"] != "supplemental" or alias["sha256"] != row["sha256"]:
                    raise ValueError("Unverified supplemental image: "+row["filename"])
                additions[int(alias["shard"])].append(row)

    sources = {}

    def save(row, out, shard, lane):
        source, digest = row["filename"], row["sha256"]
        alias = aliases.get(source)
        if alias and (int(alias["shard"]) != shard or alias["sha256"] != digest or (supplemental is not None and alias["inference"] != lane)):
            raise ValueError("Alias disagrees with audited original image: "+source)
        canonical = alias["metadata_filename"] if alias and alias["metadata_filename"] else source
        if canonical in sources or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError("Repeated canonical filename or invalid digest: "+canonical)
        sources[canonical] = (source, lane)
        row["filename"] = canonical
        out.write(json.dumps(row, separators=(",", ":"))+"\n")

    with destination.open("w", encoding="utf-8") as out:
        for shard in range(8):
            index = json.loads((parts/f"shard-{shard}.json").read_text())
            if {p["part"] for p in index} != set(range(12)) or len(index) != 12:
                raise ValueError(f"Incomplete part index for shard {shard}")
            records = []
            for part in sorted(index, key=lambda p: p["part"]):
                if part["shard"] != shard:
                    raise ValueError("Part belongs to a different shard")
                member_names = []
                path = predictions/f"predictions-{shard}-{part['part']}.jsonl.gz"
                with gzip.open(path, "rt", encoding="utf-8") as source:
                    for line in source:
                        row = json.loads(line)
                        name, image_hash = row["filename"], row["sha256"]
                        records.append((name, image_hash))
                        member_names.append(name)
                        save(row, out, shard, "original")
                names_hash = hashlib.sha256("\n".join(member_names).encode()).hexdigest()
                if len(member_names) != part["files"] or names_hash != part["names_sha256"]:
                    raise ValueError(f"Worker output differs from indexed member order: {path.name}")
            for row in additions[shard]:
                records.append((row["filename"], row["sha256"]))
                save(row, out, shard, "supplemental")
            independent = audit["shards"][str(shard)]
            if len(records) != independent["files"] or roster_digest(records) != independent["roster_sha256"]:
                raise ValueError(f"Input names or image bytes differ from audited source shard {shard}")
    if set(aliases) - {source for source, _ in sources.values()}:
        raise ValueError("An audited alias has no prediction")
    return sources


def load_aliases(path, audit):
    if hashlib.sha256(path.read_bytes()).hexdigest() != audit["alias_ledger_sha256"]:
        raise ValueError("Alias ledger differs from independent source audit")
    with path.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    aliases = {r["source_filename"]: r for r in rows}
    if len(aliases) != len(rows):
        raise ValueError("Duplicate source name in alias ledger")
    for source, row in aliases.items():
        physical = re.fullmatch(r"(\d+_(?:front|back))\.(?:jpg|jpeg|png|webp)", source, re.I)
        if not physical or row["metadata_filename"] != physical[1]+".jpg":
            raise ValueError("Alias requires independent evidence for certificate and side: "+source)
    return aliases


def write_table(path, columns, rows):
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=columns)
        writer.writeheader()
        writer.writerows(rows)


def reconcile(args):
    audit = json.loads(args.source_audit.read_text())
    with args.labels.open(encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source)
        columns = reader.fieldnames
        labels = list(reader)
    declared = {label["filename"]: label for label in labels}
    if len(declared) != len(labels) or len(declared) != 52092:
        raise ValueError("Unexpected published metadata roster")
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        joined = work/"predictions.jsonl"
        aliases = load_aliases(args.aliases, audit)
        sources = collect_predictions(args.parts, args.predictions, audit, joined, aliases, args.supplemental)
        seen = set(sources)
        extras = seen-declared.keys()
        missing = sorted(declared.keys()-seen)
        available = [label for label in labels if label["filename"] in seen]
        for name in sorted(extras):
            match = re.fullmatch(r"(\d+)_(front|back)\.jpg", name)
            if not match:
                raise ValueError("Needs independent source-side verification: "+name)
            available.append(dict(filename=name, cert_id=match[1], side=match[2],
                                  catalog="unknown", label_status="unmapped", reason="no_publisher_metadata",
                                  split="unscored", source_exposed=False))
        if not len(available) == len(seen) == audit["physical_files"] or len(missing) != audit["metadata_only"] or len(extras) != audit["archive_only"]:
            raise ValueError("Audit and worker-to-metadata reconciliation disagree")
        physical_labels = work/"physical-labels.csv"
        write_table(physical_labels, columns, available)
        write_table(args.output/"metadata-only.csv", columns, (declared[n] for n in missing))
        if extras:
            write_table(args.output/"archive-only.csv", ["filename"], ({"filename": n} for n in sorted(extras)))
        rows = args.output/"scans.csv"
        result_path = args.output/"report.json"
        report = score(SimpleNamespace(labels=physical_labels, predictions=[[joined]], output=result_path,
                                       rows=rows, allow_partial=False))
        sides = Counter(row["side"] for row in available)
        declared_sides = Counter(row["side"] for row in labels)
        report["archive_coverage"] = {
            "verified_image_files": len(seen), "verified_image_sides": dict(sides),
            "predicted_image_files": report["predicted_files"], "all_physical_inputs_reconciled": True,
            "declared_metadata_files": len(labels), "declared_metadata_sides": dict(declared_sides),
            "metadata_with_image": len(seen)-len(extras), "metadata_without_image": len(missing),
            "metadata_without_image_sides": dict(Counter(declared[n]["side"] for n in missing)),
            "images_without_metadata": len(extras),
            "extension_aliases": len(aliases),
            "recognition_batches": dict(Counter(lane for source, lane in sources.values())),
        }
        # Preserve the original declared-input decision gate even when every physical image was processed.
        report.update(complete=not missing and not extras, manifest_files=len(labels), missing_files=len(missing))
        cross_side = set(audit["cross_side_sha256"])
        clean = defaultdict(Counter)
        conflict_counts = Counter()
        with rows.open(encoding="utf-8", newline="") as source, rows.with_suffix(".csv.gz").open("wb") as target:
            with gzip.GzipFile(filename="scans.csv", mode="wb", fileobj=target, mtime=0) as zipped:
                with TextIOWrapper(zipped, encoding="utf-8", newline="") as wrapped:
                    reader = csv.DictReader(source)
                    writer = csv.DictWriter(wrapped, fieldnames=[*reader.fieldnames, "archive_filename", "inference_batch", "source_side_conflict", "visually_verified_non_pokemon_content"])
                    writer.writeheader()
                    for row in reader:
                        content = audit["visually_checked_non_pokemon_payloads"].get(row["sha256"])
                        row["visually_verified_non_pokemon_content"] = content["content"] if content else ""
                        conflicted = row["sha256"] in cross_side
                        row["source_side_conflict"] = int(conflicted)
                        if conflicted:
                            conflict_counts[row["side"]] += 1
                        elif row["side"] == "back" or row["label_status"] == "mapped":
                            key = "backs" if row["side"] == "back" else "mapped_fronts"
                            partitions = [key] if row["split"] != "protected" else [key, "protected_"+key]
                            for partition in partitions:
                                subset = clean[partition]
                                subset["files"] += 1
                                for policy in ("baseline","candidate","review_only"):
                                    subset[policy+"_first_exact"] += row[policy+"_exact_rank"] == "1"
                                    subset[policy+"_wrong_strong"] += row[policy+"_outcome"] in ("false_accept", "accepted_wrong")
                        row["archive_filename"], row["inference_batch"] = sources[row["filename"]]
                        writer.writerow(row)
        rows.unlink()
        if sum(conflict_counts.values()) != audit["cross_side_identical_files"]:
            raise ValueError("Scored cross-side conflict count differs from source audit")
        report["side_label_sensitivity"] = {"excluded_files_by_declared_side": dict(conflict_counts),
                                           "without_cross_side_duplicates": dict(clean)}
        result_path.write_text(json.dumps(report, indent=2)+"\n")
        verdict = decide(report)
        (args.output/"decision.json").write_text(json.dumps(verdict, indent=2)+"\n")
        print(json.dumps({"coverage":report["archive_coverage"],"decision":verdict},indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for argument in ("parts", "predictions", "source-audit", "labels", "output", "aliases"):
        parser.add_argument("--"+argument, required=True, type=Path)
    parser.add_argument("--supplemental", type=Path, help="Decision file for members excluded from the original run")
    reconcile(parser.parse_args())
