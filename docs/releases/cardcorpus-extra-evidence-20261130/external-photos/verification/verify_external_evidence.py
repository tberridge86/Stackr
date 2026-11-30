"""Independent hash/roster/runtime audit and recount; never imports the scorer.

Input files are read only. The receipt is written to the caller's output path.
No recognition model, policy fitting, image transformation or network call runs.
"""
from __future__ import annotations
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import gzip
import hashlib
import json
import math
from pathlib import Path
import subprocess


POLICIES = ["baseline", "linked-print-evidence-v1", "linked-print-review-v1", "text-review-rank-v2"]


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def load(path):
    return json.loads(Path(path).read_text())


def unique(rows):
    assert rows and all(isinstance(r.get("id"), str) for r in rows)
    answer = {r["id"]: r for r in rows}
    assert len(answer) == len(rows), "Duplicate IDs"
    return answer


def ratio(n, d):
    return 100 * n / d if d else None


def utc(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root-evidence", required=True, type=Path)
    p.add_argument("--protocol-dir", required=True, type=Path)
    p.add_argument("--results", required=True, type=Path)
    p.add_argument("--repo", required=True, type=Path)
    p.add_argument("--weights-manifest", type=Path)
    p.add_argument("--reference-catalogue", type=Path)
    p.add_argument("--verify-source-files", action="store_true")
    p.add_argument("--output", required=True, type=Path)
    a = p.parse_args()
    root, arm, results = a.root_evidence, a.protocol_dir, a.results
    protocol = load(arm / "protocol.json")
    labels_list = load(arm / "labels.json")
    labels = unique(labels_list)
    roster_list = load(arm / "inference-roster.json")
    roster = unique(roster_list)
    predictions_list = [json.loads(s) for s in (results / "predictions.jsonl").read_text().splitlines()]
    predictions = unique(predictions_list)
    runtime = load(results / "runtime.json")
    runtime_start = load(results / "runtime-start.json")
    published = load(results / "result.json")
    detail_rows = [json.loads(s) for s in (results / "per-image.jsonl").read_text().splitlines()]
    protocol_hash, labels_hash = sha(arm / "protocol.json"), sha(arm / "labels.json")
    roster_hash, predictions_hash = sha(arm / "inference-roster.json"), sha(results / "predictions.jsonl")
    assert labels_hash == protocol["labels_sha256"] == published["labels_sha256"]
    assert roster_hash == protocol["roster_sha256"] == runtime["roster_sha256"]
    assert predictions_hash == runtime["predictions_sha256"] == published["predictions_sha256"]
    assert protocol_hash == runtime["protocol_sha256"] == published["protocol_sha256"]
    assert all(runtime.get(k) == v for k, v in runtime_start.items())
    assert runtime["model_revision"] == protocol["model_revision"]
    assert runtime["snapshot_manifest_sha256"] == protocol["snapshot_manifest_sha256"]
    assert runtime["policies"] == protocol["policies"] == POLICIES
    assert runtime["network_interfaces"] == ["lo"]
    assert utc(protocol["protocol_frozen_at_utc"]) < utc(runtime["started_at_utc"]) < utc(runtime["completed_at_utc"])
    assert set(labels) == set(roster) == set(predictions)
    assert len(labels) == protocol["images"] == runtime["processed"] == published["images"] == 94
    assert len({r["sha256"] for r in roster_list}) == 94
    assert all(set(r) == {"id", "sha256"} for r in roster_list)
    assert [r["id"] for r in labels_list] == [r["id"] for r in roster_list] == [r["id"] for r in predictions_list]
    for key in labels:
        assert labels[key]["sha256"] == roster[key]["sha256"] == predictions[key]["sha256"]
    sources = {}
    for relative, expected in protocol["scanner_source_sha256"].items():
        actual = sha(a.repo / "recognition-service" / relative)
        assert actual == expected, (relative, "Source hash changed")
        sources[relative] = {"sha256": actual, "matches_frozen_protocol": True}
    assert runtime["runner_sha256"] == sources["external-benchmark/evaluate.py"]["sha256"]
    if a.weights_manifest:
        assert sha(a.weights_manifest) == protocol["snapshot_manifest_sha256"]
    cohort = load(root / "cohort-frozen.json")
    selection = load(root / "selection-frozen.json")
    assert sha(root / "cohort-frozen.json") == protocol["cohort_manifest_sha256"]
    assert sha(root / "selection-frozen.json") == protocol["selection_manifest_sha256"] == cohort["selection_manifest_sha256"]
    assert cohort["source"]["repo"] == protocol["source_repo"]
    assert cohort["source"]["revision"] == protocol["source_revision"]
    source_records = unique(cohort["records"])
    assert set(source_records) == {r["id"] for r in selection} == {r["source_id"] for r in labels_list}
    assert all(str(r["labels"]) == "1" for r in selection)
    original_labels = unique(load(root / "labels.json"))
    original_roster = unique(load(root / "inference-roster.json"))
    assert set(labels) == set(original_labels) == set(original_roster)
    assert [r["sha256"] for r in original_roster.values()] == sorted(r["sha256"] for r in original_roster.values())
    for key, label in labels.items():
        original = original_labels[key]
        source = source_records[label["source_id"]]
        assert original["sha256"] == source["source_sha256"] == original_roster[key]["sha256"]
        for field in ("source_id", "side", "language", "expected_print_id", "label_status"):
            assert label.get(field) == original.get(field), (key, field, "Original label changed")
        for field in ("side", "language", "expected_print_id", "label_status"):
            assert label.get(field) == source.get(field), (key, field, "Cohort label changed")
    normalization = None
    if "normalization_manifest_sha256" in protocol:
        manifest = load(arm / "normalization.json")
        assert sha(arm / "normalization.json") == protocol["normalization_manifest_sha256"]
        assert manifest["original_labels_sha256"] == sha(root / "labels.json")
        assert manifest["script_sha256"] == protocol["scanner_source_sha256"]["external-benchmark/prepare_image.py"]
        assert protocol["parent_raw_protocol_sha256"] == sha(root / "protocol.json")
        assert protocol["parent_raw_predictions_sha256"] == sha(root / "raw-results/predictions.jsonl")
        transform_rows = unique(manifest["records"])
        assert set(transform_rows) == set(labels)
        for key, transformed in transform_rows.items():
            assert transformed["source_sha256"] == original_labels[key]["sha256"]
            assert transformed["prepared_sha256"] == labels[key]["sha256"]
            assert labels[key]["source_sha256"] == original_labels[key]["sha256"]
            assert transformed["selected_frame"] == 0 and transformed["prepared_format"] == "PNG"
            assert labels[key]["original_image_used_for_inference"] is False
            assert labels[key]["input_transform"] == "primary-frame-exif-rgb-lossless-png-original-size"
        normalization = {"manifest_sha256": sha(arm / "normalization.json"), "all_94_source_to_prepared_hash_bindings_match": True,
                         "all_original_exact_labels_unchanged": True,
                         "pixel_equivalence": "Not repeated here; separate normalization reviewer receipt supplies image-pixel verification."}
    source_file_check = None
    if a.verify_source_files:
        from PIL import Image, __version__ as pillow_version
        formats, frame_counts, primary_modes, secondary_modes, sizes = Counter(), Counter(), Counter(), Counter(), Counter()
        byte_total = 0
        for source in source_records.values():
            image_path = Path(source["path"])
            assert sha(image_path) == source["source_sha256"]
            assert image_path.stat().st_size == source["source_bytes"]
            byte_total += source["source_bytes"]
            with Image.open(image_path) as image:
                formats[image.format] += 1
                frame_counts[str(image.n_frames)] += 1
                primary_modes[image.mode] += 1
                image.seek(1)
                secondary_modes[image.mode] += 1
                sizes[str(tuple(image.size))] += 1
        source_file_check = {"verified_payloads": len(source_records), "bytes": byte_total,
                             "pillow_version": pillow_version, "formats": dict(formats),
                             "frame_counts": dict(frame_counts), "primary_modes": dict(primary_modes),
                             "secondary_modes": dict(secondary_modes), "secondary_sizes": dict(sizes),
                             "scope": "Original byte hashes and image-header/frame metadata only; no normalized-image pixel comparison."}
    catalogue_check = None
    if a.reference_catalogue:
        expected_hash = cohort["catalogue_mapping"]["sha256"]
        assert sha(a.reference_catalogue) == expected_hash
        want = {r["expected_print_id"] for r in labels_list if r["side"] == "front"}
        matches = defaultdict(list)
        with gzip.open(a.reference_catalogue, "rt", encoding="utf-8") as f:
            for line in f:
                card = json.loads(line)
                if card.get("kind") == "card":
                    identity = card["set"] + "/" + card["card"]
                    if identity in want:
                        matches[identity].append(card)
        assert set(matches) == want and all(len(v) == 1 for v in matches.values())
        for label in labels_list:
            if label["side"] == "front":
                card = matches[label["expected_print_id"]][0]
                assert card["language"] == label["language"]
                assert card["name"] == label["catalogue_name"]
        catalogue_check = {"sha256": expected_hash, "distinct_print_ids_verified_unique": len(want), "front_labels_checked": 47,
                           "scope": "Existence, uniqueness, language and recorded catalogue name; visual transcription was separately reviewed before freeze."}
    independent_details = {}
    error_types = Counter()
    error_count = 0
    for key, label in labels.items():
        prediction = predictions[key]
        error = prediction.get("error")
        if error:
            error_count += 1
            error_types[error["type"] + ": " + error["message"]] += 1
            assert not prediction.get("responses"), "Error mixed with responses"
        else:
            assert set(prediction["responses"]) == set(POLICIES)
            assert isinstance(prediction.get("preprocessed_sha256"), str) and len(prediction["preprocessed_sha256"]) == 64
        assert label["side"] in ("front", "back")
        expected = label.get("expected_print_id")
        assert bool(expected) == (label["side"] == "front")
        for policy in POLICIES:
            response = prediction.get("responses", {}).get(policy)
            if response:
                assert response["provider"] == "cardcorpus"
                assert response["modelRevision"] == protocol["model_revision"]
                assert response["status"] in ("candidate", "unresolved")
                candidates = response["candidates"]
                ids = [c["printId"] for c in candidates]
                assert len(ids) <= 5 and len(set(ids)) == len(ids)
                assert all(isinstance(x, str) and x for x in ids)
                assert all(math.isfinite(c["similarity"]) for c in candidates)
                accepted = response["status"] == "candidate"
                assert not accepted or ids
                rank = next((i + 1 for i, value in enumerate(ids) if value == expected), None)
            else:
                assert error
                ids, accepted, rank = [], False, None
            independent_details[key, policy] = {
                "id": key, "sha256": label["sha256"], "source_id": label["source_id"],
                "side": label["side"], "language": label.get("language"), "expected_print_id": expected,
                "policy": policy, "first_print_id": ids[0] if ids else None, "exact_rank": rank,
                "strong": accepted, "wrong_strong": accepted and rank != 1,
                "any_suggestion": bool(ids), "quality": response.get("quality") if response else None,
                "processing_error": bool(error),
            }
    assert error_count == runtime["errors"]
    assert len(detail_rows) == len(labels) * len(POLICIES)
    published_details = {(r["id"], r["policy"]): r for r in detail_rows}
    assert len(published_details) == len(detail_rows)
    assert independent_details == published_details, "Per-image scoring differs"
    groups = {}
    interpretation = {}
    for side in ("front", "back"):
        side_labels = [r for r in labels_list if r["side"] == side]
        assert len(side_labels) == protocol[side + "_images"] == 47
        groups[side] = {}
        interpretation[side] = {}
        for policy in POLICIES:
            rows = [independent_details[r["id"], policy] for r in side_labels]
            n = len(rows)
            processed = sum(not r["processing_error"] for r in rows)
            accepted = sum(r["strong"] for r in rows)
            wrong = sum(r["wrong_strong"] for r in rows)
            group = {
                "images": n, "unique_image_hashes": len({r["sha256"] for r in rows}),
                "processing_errors": n - processed, "strong_suggestions": accepted,
                "wrong_strong": wrong, "any_suggestion": sum(r["any_suggestion"] for r in rows),
                "quality_counts": dict(Counter(r["quality"] if not r["processing_error"] else "processing_error" for r in rows)),
            }
            interpreted = {"successfully_processed": processed, "error_trials_retained": n - processed,
                           "wrong_among_strong_pct": ratio(wrong, accepted),
                           "strong_error_per_all_trials_pct": ratio(wrong, n)}
            if side == "front":
                firsts = sum(r["exact_rank"] == 1 for r in rows)
                top5 = sum(r["exact_rank"] is not None for r in rows)
                print_rows = defaultdict(list)
                for r in rows:
                    print_rows[r["expected_print_id"]].append(r)
                group.update(exact_first=firsts, exact_in_five=top5, distinct_printings=len(print_rows),
                    print_balanced_exact_first_pct=sum(sum(r["exact_rank"] == 1 for r in group) / len(group) for group in print_rows.values()) * 100 / len(print_rows),
                    by_language={language: {"images": sum(r["language"] == language for r in rows),
                                            "exact_first": sum(r["language"] == language and r["exact_rank"] == 1 for r in rows),
                                            "exact_in_five": sum(r["language"] == language and r["exact_rank"] is not None for r in rows)}
                                 for language in sorted({r["language"] for r in rows})})
                interpreted.update(exact_first_per_all_front_trials_pct=ratio(firsts, n),
                                   exact_first_per_processed_front_pct=ratio(firsts, processed),
                                   exact_in_five_per_all_front_trials_pct=ratio(top5, n),
                                   correct_among_strong_pct=ratio(accepted - wrong, accepted))
            else:
                rejected = sum(not r["processing_error"] and not r["strong"] for r in rows)
                no_suggestion = sum(not r["processing_error"] and not r["any_suggestion"] for r in rows)
                interpreted.update(processed_unresolved_controls=rejected,
                                   unresolved_per_processed_back_pct=ratio(rejected, processed),
                                   processed_backs_with_no_suggestion=no_suggestion,
                                   no_suggestion_per_processed_back_pct=ratio(no_suggestion, processed))
            pub_group = published["groups"][side][policy]
            if side == "front":
                assert math.isclose(group["print_balanced_exact_first_pct"], pub_group["print_balanced_exact_first_pct"], abs_tol=1e-10)
                comparable = dict(group)
                comparable["print_balanced_exact_first_pct"] = pub_group["print_balanced_exact_first_pct"]
                assert comparable == pub_group
            else:
                assert group == pub_group
            groups[side][policy], interpretation[side][policy] = group, interpreted
    paired = {}
    for policy in POLICIES[1:]:
        gain, loss, new_wrong = [], [], []
        for label in labels_list:
            key = label["id"]
            before, after = independent_details[key, "baseline"], independent_details[key, policy]
            if after["wrong_strong"] and not before["wrong_strong"]:
                new_wrong.append(key)
            if label["side"] == "front":
                if after["exact_rank"] == 1 and before["exact_rank"] != 1:
                    gain.append(key)
                elif before["exact_rank"] == 1 and after["exact_rank"] != 1:
                    loss.append(key)
        assert {"gained_ids": gain, "lost_ids": loss} == published["paired_vs_baseline"][policy]
        paired[policy] = {"gained_ids": gain, "lost_ids": loss, "new_wrong_strong_ids_all_sides": new_wrong}
    baseline_strong_checked = evidence_strong_checked = evaluable_response_rows = 0
    for result in predictions.values():
        if result.get("error"):
            continue
        evaluable_response_rows += 1
        response = result["responses"]
        assert response["linked-print-review-v1"]["status"] == response["baseline"]["status"]
        if response["baseline"]["status"] == "candidate":
            baseline_strong_checked += 1
            assert response["linked-print-review-v1"] == response["baseline"]
        if response["linked-print-evidence-v1"]["status"] == "candidate":
            evidence_strong_checked += 1
            assert response["text-review-rank-v2"] == response["linked-print-evidence-v1"]
    receipt = {
        "verified_at_utc": datetime.now(timezone.utc).isoformat(),
        "verification_script_sha256": sha(__file__),
        "verifier": "Independent recount; no import or execution of external-benchmark/evaluate.py",
        "arm": protocol["experiment"],
        "file_sha256": {"protocol.json": protocol_hash, "labels.json": labels_hash, "inference-roster.json": roster_hash,
                        **{n: sha(results / n) for n in ["runtime-start.json", "runtime.json", "predictions.jsonl", "result.json", "per-image.jsonl"]}},
        "protocol_before_runtime": True,
        "all_runtime_protocol_label_roster_prediction_hash_bindings_match": True,
        "runtime_start_preserved_in_completed_runtime": True,
        "all_anonymous_id_and_payload_hash_rosters_equal": True,
        "no_labels_or_source_filenames_in_inference_roster": True,
        "scanner_source_files": sources,
        "model_revision": runtime["model_revision"],
        "snapshot_manifest_sha256": runtime["snapshot_manifest_sha256"],
        "snapshot_manifest_file_independently_hashed": bool(a.weights_manifest),
        "model_binary_rehash_scope": "Snapshot manifest hash checked; no second heavy rehash of model binary files by this reviewer.",
        "source_file_verification": source_file_check,
        "catalogue_label_verification": catalogue_check,
        "normalization_bindings": normalization,
        "unique_images": len(labels), "shared_image_processing_errors": error_count,
        "processing_error_types": dict(error_types),
        "all_376_independently_recounted_policy_rows_match": True,
        "all_published_aggregate_metrics_match": True,
        "groups": groups,
        "denominator_interpretation": interpretation,
        "paired_vs_baseline": paired,
        "policy_invariants": {"evaluable_response_rows": evaluable_response_rows,
                              "review_only_preserved_baseline_status_rows": evaluable_response_rows,
                              "baseline_strong_responses_preserved_exactly": baseline_strong_checked,
                              "evidence_strong_responses_preserved_by_text_v2_exactly": evidence_strong_checked},
        "limitations": [
            "The raw and normalized arms are separate experiments and must both remain visible.",
            "A back-image processing error is not successful card-back rejection; rejection percentage is null when no back is processed.",
            "47 front trials and 47 back controls are distinct denominators; four policies are correlated results from the same images.",
            "Independent source and zero exact-byte overlap do not prove no transformed duplicates or upstream training exposure.",
            "Visual labels were frozen and reviewed separately; this audit checks bindings, source payloads where requested, catalogue mapping and scores.",
            "Python raw decoding and lossless-normalized import do not establish actual Expo image export, installed-phone or Ricoh acquisition behaviour.",
            "No policy fitting, default change, deployment or inventory writes were performed.",
        ],
    }
    a.output.parent.mkdir(parents=True, exist_ok=True)
    a.output.write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({"arm": receipt["arm"], "images": len(labels), "errors": error_count, "groups": groups,
                      "paired_vs_baseline": paired, "all_bindings_and_recounts_match": True}, indent=2))


if __name__ == "__main__":
    main()
