"""Independent normalized-arm descriptive audit; does not declare strict acceptance.

Preserves repeated candidate positions; never imports the scorer or diagnostic.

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
    p.add_argument("--descriptive", required=True, type=Path)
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
    published = load(a.descriptive / "observations.json")
    strict_failure = load(results / "strict-scoring-failure.json")
    published_defects = load(a.descriptive / "contract-defects.json")
    detail_rows = [json.loads(s) for s in (a.descriptive / "per-image.jsonl").read_text().splitlines()]
    protocol_hash, labels_hash = sha(arm / "protocol.json"), sha(arm / "labels.json")
    roster_hash, predictions_hash = sha(arm / "inference-roster.json"), sha(results / "predictions.jsonl")
    assert labels_hash == protocol["labels_sha256"] == published["input_sha256"]["labels"]
    assert roster_hash == protocol["roster_sha256"] == runtime["roster_sha256"]
    assert predictions_hash == runtime["predictions_sha256"] == published["input_sha256"]["predictions"]
    assert protocol_hash == runtime["protocol_sha256"] == published["input_sha256"]["protocol"]
    assert all(runtime.get(k) == v for k, v in runtime_start.items())
    assert runtime["model_revision"] == protocol["model_revision"]
    assert runtime["snapshot_manifest_sha256"] == protocol["snapshot_manifest_sha256"]
    assert runtime["policies"] == protocol["policies"] == POLICIES
    assert runtime["network_interfaces"] == ["lo"]
    assert utc(protocol["protocol_frozen_at_utc"]) < utc(runtime["started_at_utc"]) < utc(runtime["completed_at_utc"])
    assert set(labels) == set(roster) == set(predictions)
    assert len(labels) == protocol["images"] == runtime["processed"] == 94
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
    # These diagnostics are explicitly a new post-run descriptive calculation.
    # The fixed inference runner and strict scoring contract remain unchanged.
    assert sha(arm / "inference-roster.json") == published["input_sha256"]["roster"]
    assert sha(results / "runtime.json") == published["input_sha256"]["runtime"]
    diagnostic_script = a.repo / "recognition-service/external-benchmark/describe_results.py"
    assert sha(diagnostic_script) == published["diagnostic_script_sha256"]
    assert published["strict_candidate_uniqueness_requirement_passed"] is False
    assert published["strict_scoring_failure_retained"] is True
    assert published["candidate_lists_repaired_or_deduplicated"] is False
    assert published["default_policy_change"] is False
    assert published["model_training_performed"] is False
    assert strict_failure["predictions_sha256"] == predictions_hash
    assert strict_failure["exception_type"] == "ValueError"
    assert strict_failure["message"] == "Invalid candidate roster"
    assert strict_failure["exit_code"] != 0
    assert strict_failure["scorer_or_scanner_changed"] is False
    assert strict_failure["predictions_repaired_or_filtered"] is False
    independent_details = {}
    defects = []
    policy_validity = {policy: Counter() for policy in POLICIES}
    error_count = 0
    error_types = Counter()
    for key, label in labels.items():
        trial = predictions[key]
        error = trial.get("error")
        if error:
            error_count += 1
            error_types[error["type"] + ": " + error["message"]] += 1
            assert not trial.get("responses")
        else:
            assert set(trial["responses"]) == set(POLICIES)
            assert isinstance(trial.get("preprocessed_sha256"), str) and len(trial["preprocessed_sha256"]) == 64
        assert label["side"] in ("front", "back")
        expected = label.get("expected_print_id")
        assert bool(expected) == (label["side"] == "front")
        for policy in POLICIES:
            response = trial.get("responses", {}).get(policy)
            if response:
                assert response["provider"] == "cardcorpus"
                assert response["modelRevision"] == protocol["model_revision"]
                assert response["status"] in ("candidate", "unresolved")
                candidates = response["candidates"]
                ids = [candidate["printId"] for candidate in candidates]
                assert len(ids) <= 5, "More than five slots would require a separately qualified description."
                assert all(isinstance(value, str) and value for value in ids)
                assert all(math.isfinite(candidate["similarity"]) for candidate in candidates)
                accepted = response["status"] == "candidate"
                assert not accepted or ids
                # Rank/membership uses original order, without replacing or filtering any slot.
                rank = next((index for index, value in enumerate(ids, 1) if value == expected), None)
                duplicate_slots = len(ids) - len(set(ids))
                policy_validity[policy]["responses"] += 1
                policy_validity[policy]["duplicate_responses"] += duplicate_slots > 0
                policy_validity[policy]["duplicate_slots"] += duplicate_slots
                if duplicate_slots:
                    defects.append({"id": key, "source_id": label["source_id"], "policy": policy,
                                    "defect": "duplicate_print_id_slots", "duplicate_slots": duplicate_slots,
                                    "original_print_ids": ids})
            else:
                assert error
                ids, accepted, rank, duplicate_slots = [], False, None, 0
            independent_details[key, policy] = {
                "id": key, "source_id": label["source_id"], "sha256": label["sha256"],
                "side": label["side"], "language": label.get("language"), "policy": policy,
                "expected_print_id": expected, "first_print_id": ids[0] if ids else None,
                "exact_rank_in_original_slots": rank, "strong": accepted,
                "wrong_strong": accepted and (label["side"] == "back" or (ids[0] if ids else None) != expected),
                "any_suggestion": bool(ids), "processing_error": bool(error),
                "quality": response.get("quality") if response else None,
                "candidate_slots": len(ids), "unique_printings_in_slots": len(set(ids)),
                "duplicate_candidate_slots": duplicate_slots,
            }
    assert error_count == runtime["errors"]
    assert len(detail_rows) == len(labels) * len(POLICIES)
    published_details = {(r["id"], r["policy"]): r for r in detail_rows}
    assert len(published_details) == len(detail_rows)
    assert independent_details == published_details, "Independent raw-position per-image recount differs"
    assert defects == published_defects, "Independent contract-defect list differs"
    assert len(defects) == strict_failure["duplicate_response_images"]
    assert {d["policy"] for d in defects} == {strict_failure["affected_policy"]}
    assert len(defects) == 11
    for defect in defects:
        label = labels[defect["id"]]
        assert label["side"] == "front" and label["language"] == "en"
        assert defect["original_print_ids"][0] == label["expected_print_id"]
        assert defect["duplicate_slots"] == 1

    groups = {}
    interpreted = {}
    for side in ("front", "back"):
        side_labels = [label for label in labels_list if label["side"] == side]
        assert len(side_labels) == protocol[side + "_images"] == 47
        groups[side], interpreted[side] = {}, {}
        for policy in POLICIES:
            rows = [independent_details[label["id"], policy] for label in side_labels]
            n = len(rows)
            processed = sum(not row["processing_error"] for row in rows)
            strong = sum(row["strong"] for row in rows)
            wrong = sum(row["wrong_strong"] for row in rows)
            group = {
                "images": n, "successful_processing": processed, "processing_errors": n - processed,
                "strong_suggestions": strong, "wrong_strong": wrong,
                "any_suggestion": sum(row["any_suggestion"] for row in rows),
                "duplicate_shortlist_images": sum(row["duplicate_candidate_slots"] > 0 for row in rows),
                "duplicate_candidate_slots": sum(row["duplicate_candidate_slots"] for row in rows),
                "quality_counts": dict(Counter(row["quality"] if not row["processing_error"] else "processing_error" for row in rows)),
            }
            detail = {"successful_processing": processed, "processing_error_trials_retained": n - processed,
                      "strong_coverage_pct": ratio(strong, n), "wrong_among_strong_pct": ratio(wrong, strong),
                      "wrong_strong_per_all_trials_pct": ratio(wrong, n)}
            if side == "front":
                firsts = sum(row["exact_rank_in_original_slots"] == 1 for row in rows)
                within5 = sum(row["exact_rank_in_original_slots"] is not None and row["exact_rank_in_original_slots"] <= 5 for row in rows)
                by_print = defaultdict(list)
                for row in rows:
                    by_print[row["expected_print_id"]].append(row)
                macro = sum(sum(row["exact_rank_in_original_slots"] == 1 for row in members) / len(members)
                            for members in by_print.values()) * 100 / len(by_print)
                group.update(exact_first=firsts, exact_in_first_five_slots=within5,
                             distinct_printings=len(by_print), print_balanced_exact_first_pct=macro,
                             review_images=sum(not row["strong"] for row in rows))
                review = [row for row in rows if not row["strong"] and not row["processing_error"]]
                detail.update(
                    exact_first_pct=ratio(firsts, n), exact_in_original_five_slots_pct=ratio(within5, n),
                    correct_among_strong_pct=ratio(strong-wrong, strong),
                    processed_review_images=len(review),
                    review_first_correct=sum(row["exact_rank_in_original_slots"] == 1 for row in review),
                    review_correct_elsewhere_in_five=sum(row["exact_rank_in_original_slots"] is not None and 1 < row["exact_rank_in_original_slots"] <= 5 for row in review),
                    review_missing_from_five=sum(row["exact_rank_in_original_slots"] is None or row["exact_rank_in_original_slots"] > 5 for row in review),
                    by_language={language: {
                        "images": sum(row["language"] == language for row in rows),
                        "exact_first": sum(row["language"] == language and row["exact_rank_in_original_slots"] == 1 for row in rows),
                        "exact_within_five_slots": sum(row["language"] == language and row["exact_rank_in_original_slots"] is not None and row["exact_rank_in_original_slots"] <= 5 for row in rows),
                        "strong": sum(row["language"] == language and row["strong"] for row in rows),
                        "wrong_strong": sum(row["language"] == language and row["wrong_strong"] for row in rows),
                    } for language in sorted({row["language"] for row in rows})})
            else:
                no_suggestion = sum(not row["processing_error"] and not row["any_suggestion"] for row in rows)
                group.update(successfully_processed_without_suggestion=no_suggestion,
                             no_suggestion_among_processed_pct=ratio(no_suggestion, processed))
                detail.update(processed_backs_with_no_suggestion=no_suggestion,
                              no_suggestion_per_successfully_processed_back_pct=ratio(no_suggestion, processed))
            pub_group = published["groups"][side][policy]
            comparable = dict(group)
            if side == "front":
                assert math.isclose(group["print_balanced_exact_first_pct"], pub_group["print_balanced_exact_first_pct"], abs_tol=1e-10)
                comparable["print_balanced_exact_first_pct"] = pub_group["print_balanced_exact_first_pct"]
            assert comparable == pub_group, (side, policy, "Published group differs")
            groups[side][policy], interpreted[side][policy] = group, detail

    paired = {}
    for policy in POLICIES[1:]:
        gained, lost, new_wrong = [], [], []
        shortlist_gained, shortlist_lost = [], []
        for label in labels_list:
            key = label["id"]
            before, after = independent_details[key, "baseline"], independent_details[key, policy]
            if after["wrong_strong"] and not before["wrong_strong"]:
                new_wrong.append(key)
            if label["side"] != "front":
                continue
            b, c = before["exact_rank_in_original_slots"], after["exact_rank_in_original_slots"]
            if b != 1 and c == 1:
                gained.append(key)
            if b == 1 and c != 1:
                lost.append(key)
            if b is None and c is not None:
                shortlist_gained.append(key)
            if b is not None and c is None:
                shortlist_lost.append(key)
        assert {"gained_ids": gained, "lost_ids": lost} == published["paired_vs_baseline"][policy]
        paired[policy] = {"gained_ids": gained, "lost_ids": lost,
                          "exact_first_net_gain_pp": ratio(len(gained)-len(lost), 47),
                          "gain_distinct_printings": len({labels[key]["expected_print_id"] for key in gained}),
                          "gain_by_language": dict(Counter(labels[key]["language"] for key in gained)),
                          "shortlist_gained_ids": shortlist_gained, "shortlist_lost_ids": shortlist_lost,
                          "new_wrong_strong_ids_all_sides": new_wrong}
    compared = baseline_strong = evidence_strong = 0
    for prediction in predictions.values():
        if prediction.get("error"):
            continue
        responses = prediction["responses"]
        compared += 1
        assert responses["linked-print-review-v1"]["status"] == responses["baseline"]["status"]
        if responses["baseline"]["status"] == "candidate":
            baseline_strong += 1
            assert responses["baseline"] == responses["linked-print-review-v1"]
        if responses["linked-print-evidence-v1"]["status"] == "candidate":
            evidence_strong += 1
            assert responses["linked-print-evidence-v1"] == responses["text-review-rank-v2"]
    raw_receipt_path = a.output.parent / "external-raw-verification.json"
    receipt = {
        "verified_at_utc": datetime.now(timezone.utc).isoformat(),
        "verification_script_sha256": sha(__file__),
        "verifier": "Independent raw-position recount and provenance audit. Does not import or execute evaluate.py or describe_results.py.",
        "arm": protocol["experiment"],
        "verification_outcome": "Provenance and descriptive recount agree; the frozen strict candidate-uniqueness contract remains FAILED.",
        "strict_acceptance_passed": False,
        "candidate_lists_modified_or_deduplicated": False,
        "strict_scoring_failure_sha256": sha(results / "strict-scoring-failure.json"),
        "file_sha256": {"protocol.json": protocol_hash, "labels.json": labels_hash, "inference-roster.json": roster_hash,
                        **{name: sha(results / name) for name in ["runtime-start.json", "runtime.json", "predictions.jsonl"]},
                        **{"descriptive-analysis/" + name: sha(a.descriptive / name) for name in ["observations.json", "per-image.jsonl", "contract-defects.json"]}},
        "diagnostic_source_sha256": sha(diagnostic_script),
        "protocol_before_runtime": True,
        "all_runtime_protocol_label_roster_prediction_hash_bindings_match": True,
        "runtime_start_preserved_in_completed_runtime": True,
        "all_anonymous_id_and_payload_hash_rosters_equal": True,
        "no_labels_or_source_filenames_in_inference_roster": True,
        "scanner_source_files": sources,
        "model_revision": runtime["model_revision"],
        "snapshot_manifest_sha256": runtime["snapshot_manifest_sha256"],
        "snapshot_manifest_file_independently_hashed": bool(a.weights_manifest),
        "model_binary_rehash_scope": "Manifest checked; no second heavy rehash of binary model files.",
        "catalogue_label_verification": catalogue_check,
        "normalization_bindings": normalization,
        "raw_arm_independent_receipt_sha256": sha(raw_receipt_path) if raw_receipt_path.exists() else None,
        "unique_images": len(labels), "shared_image_processing_errors": error_count,
        "processing_error_types": dict(error_types),
        "all_376_raw_position_policy_rows_recounted_and_equal": True,
        "all_descriptive_aggregate_metrics_equal": True,
        "all_11_duplicate_defects_recounted_and_equal": True,
        "duplicate_defect_context": {"all_have_correct_print_in_first_slot": True,
                                     "all_are_english_fronts": True,
                                     "all_have_one_duplicate_slot": True,
                                     "no_candidate_list_exceeds_five_slots": True},
        "candidate_contract_by_policy": {policy: dict(counts) for policy, counts in policy_validity.items()},
        "groups": groups, "denominator_interpretation": interpreted,
        "paired_vs_baseline": paired,
        "policy_invariants": {"evaluable_response_rows": compared,
                              "review_only_preserved_baseline_status_rows": compared,
                              "baseline_strong_responses_preserved_exactly": baseline_strong,
                              "evidence_strong_responses_preserved_by_text_v2_exactly": evidence_strong},
        "limitations": [
            "Descriptive results preserve original slot positions; they are not strict acceptance or a repaired result.",
            "This normalized follow-up was designed after the raw format failures; both arms must remain visible.",
            "47 fronts and 47 back controls have separate denominators; all four policies use the same correlated images.",
            "No error observed among 32 strong suggestions does not establish a zero future-error rate or production approval.",
            "The cohort is 46 English and one Japanese front, 39 printings, concentrated in one recent English set and associated energy cards; broader language/capture performance is unmeasured.",
            "47 backs with no suggestions is an observed outcome after successful processing, unlike the raw arm's 47 back processing errors.",
            "Independent source and no exact-byte overlap do not rule out transformed duplicates or upstream model-training exposure.",
            "The image-pixel equivalence audit is supplied separately; this verifier checks normalization hash bindings without repeating heavy pixel work.",
            "Python normalized image imports do not validate installed-phone, Expo export, normal production scanner or Ricoh acquisition paths.",
            "No inference, policy fitting, source correction, default change, deployment or inventory write was performed by this verifier.",
        ],
    }
    a.output.parent.mkdir(parents=True, exist_ok=True)
    a.output.write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({"receipt": str(a.output), "strict_acceptance_passed": False,
                      "provenance_and_descriptive_recount_match": True,
                      "shared_processing_errors": error_count,
                      "duplicate_responses": len(defects), "groups": groups,
                      "paired_vs_baseline": paired}, indent=2))


if __name__ == "__main__":
    main()
