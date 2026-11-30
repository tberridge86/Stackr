"""Descriptive, family-clustered robustness analysis of the frozen archive results.

This performs no model inference, policy fitting, dataset relabelling or release
promotion. It is conditional resampling of already observed artwork families,
not proof of accuracy on a random sample of future captures.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import csv
from datetime import datetime, timezone
import gzip
import hashlib
import json
import math
from pathlib import Path

import numpy as np


POLICIES = ("baseline", "candidate", "review_only")
POLICY_NAMES = {
    "baseline": "baseline",
    "candidate": "linked-print-evidence-v1",
    "review_only": "linked-print-review-v1",
}
INPUT_SHA256 = {
    "scans.csv.gz": "374f3332fecc8076a3edae9473a163f6de43776d9cbb6e6a06d3821f5e4c3ee0",
    "report.json": "58d20d22918cc284e4e7140e9f1d6679c89cd7547ecc4409835613a702b0e83a",
    "verification.json": "b41ee177e31868700b33f7127dd6e64c6ff389a862288ea35c35910b612c801d",
}
SOURCE_COMMIT = "2ae01ec944a3acbfabc3a8b536d443d752bc1a5c"


def pct(n, d):
    return 100.0 * n / d if d else None


def strong(row, policy):
    return row[policy + "_first_quality"] == "sure" and bool(row[policy + "_first_id"])


def first(row, policy):
    return row[policy + "_exact_rank"] == "1"


def top_five(row, policy):
    return row[policy + "_exact_rank"] in {"1", "2", "3", "4", "5"}


def one_sided_zero_upper(n):
    # Exact one-sided 95% upper limit with zero observed Bernoulli events.
    # Its independence/equal-probability assumptions are explicitly qualified.
    return 100.0 * -math.expm1(math.log(0.05) / n) if n else None


def identity_summary(rows):
    by_print = defaultdict(list)
    families = {r["art_family"] for r in rows}
    assert "" not in families
    for row in rows:
        by_print[row["expected_print_id"]].append(row)
    for group in by_print.values():
        assert len({r["art_family"] for r in group}) == 1
    out = {
        "images": len(rows),
        "unique_image_hashes": len({r["sha256"] for r in rows}),
        "exact_printings": len(by_print),
        "artwork_families": len(families),
        "source_side_conflict_images": sum(r["source_side_conflict"] == "1" for r in rows),
        "policies": {},
        "paired": {},
    }
    for policy in POLICIES:
        accepted = [r for r in rows if strong(r, policy)]
        wrong = [r for r in accepted if not first(r, policy)]
        review = [r for r in rows if not strong(r, policy)]
        review_correct = sum(first(r, policy) for r in review)
        review_in_five = sum(top_five(r, policy) for r in review)
        strong_families = {r["art_family"] for r in accepted}
        error_families = {r["art_family"] for r in wrong}
        out["policies"][policy] = {
            "first_exact": sum(first(r, policy) for r in rows),
            "first_exact_pct": pct(sum(first(r, policy) for r in rows), len(rows)),
            "in_first_five": sum(top_five(r, policy) for r in rows),
            "in_first_five_pct": pct(sum(top_five(r, policy) for r in rows), len(rows)),
            "print_balanced_first_pct": float(np.mean([
                pct(sum(first(r, policy) for r in group), len(group))
                for group in by_print.values()
            ])),
            "strong_suggestions": len(accepted),
            "strong_coverage_pct": pct(len(accepted), len(rows)),
            "wrong_strong": len(wrong),
            "wrong_among_strong_pct": pct(len(wrong), len(accepted)),
            "strong_represented_families": len(strong_families),
            "families_with_wrong_strong": len(error_families),
            "review_images": len(review),
            "review_pct": pct(len(review), len(rows)),
            "first_correct_among_review": review_correct,
            "first_correct_among_review_pct": pct(review_correct, len(review)),
            "in_five_among_review": review_in_five,
            "in_five_among_review_pct": pct(review_in_five, len(review)),
            "review_missing_from_five": len(review) - review_in_five,
        }
        if not wrong:
            out["policies"][policy]["zero_error_reference_bounds"] = {
                "image_iid_one_sided_95_upper_wrong_among_strong_pct": one_sided_zero_upper(len(accepted)),
                "family_iid_one_sided_95_upper_family_with_any_wrong_strong_pct": one_sided_zero_upper(len(strong_families)),
                "interpretation": (
                    "Hypothetical independent, equal-probability Bernoulli sampling bounds only. "
                    "Image independence is especially implausible for related artwork. The family bound "
                    "is for a family containing any strong error, not per-image error. Neither bound "
                    "is a deployment guarantee or corrects unknown source/model selection bias."
                ),
            }
    for policy in POLICIES[1:]:
        gains = [r for r in rows if first(r, policy) and not first(r, "baseline")]
        losses = [r for r in rows if first(r, "baseline") and not first(r, policy)]
        top_gains = sum(top_five(r, policy) and not top_five(r, "baseline") for r in rows)
        top_losses = sum(top_five(r, "baseline") and not top_five(r, policy) for r in rows)
        gain_family_counts = Counter(r["art_family"] for r in gains)
        out["paired"][policy] = {
            "first_gained": len(gains),
            "first_lost": len(losses),
            "first_delta_pp": pct(len(gains) - len(losses), len(rows)),
            "first_error_reduction_pct": pct(len(gains) - len(losses), len(rows) - out["policies"]["baseline"]["first_exact"]),
            "top_five_gained": top_gains,
            "top_five_lost": top_losses,
            "gain_distinct_image_hashes": len({r["sha256"] for r in gains}),
            "gain_printings": len({r["expected_print_id"] for r in gains}),
            "gain_families": len(gain_family_counts),
            "loss_families": len({r["art_family"] for r in losses}),
            "gain_languages": dict(sorted(Counter(r["catalog"] for r in gains).items())),
            "largest_family_gain_count": max(gain_family_counts.values(), default=0),
            "largest_five_families_gain_count": sum(n for _, n in gain_family_counts.most_common(5)),
        }
    return out


def family_bootstrap(rows, repetitions, seed):
    families = defaultdict(list)
    for row in rows:
        assert row["art_family"]
        families[row["art_family"]].append(row)
    names = sorted(families)
    # n, print count, then each policy's first, top-five, strong count and
    # sum of within-print first-choice proportions. Complete families travel
    # together in every resample; both policies share exactly the same draws.
    values = np.zeros((len(names), 2 + 4 * len(POLICIES)), dtype=np.float64)
    family_rows = []
    for j, name in enumerate(names):
        group = families[name]
        prints = defaultdict(list)
        for row in group:
            prints[row["expected_print_id"]].append(row)
        values[j, :2] = (len(group), len(prints))
        item = {"art_family": name, "images": len(group), "exact_printings": len(prints)}
        for i, policy in enumerate(POLICIES):
            count = sum(first(r, policy) for r in group)
            values[j, 2 + 4 * i:6 + 4 * i] = (
                count,
                sum(top_five(r, policy) for r in group),
                sum(strong(r, policy) for r in group),
                sum(sum(first(r, policy) for r in print_rows) / len(print_rows) for print_rows in prints.values()),
            )
            item[policy + "_first_exact"] = count
        family_rows.append(item)
    rng = np.random.default_rng(seed)
    # Multinomial multiplicities are equivalent to sampling F entire families
    # uniformly with replacement F times, avoiding repeated per-image arrays.
    counts = rng.multinomial(len(names), np.full(len(names), 1 / len(names)), size=repetitions)
    totals = counts @ values
    metrics = {}
    for i, policy in enumerate(POLICIES):
        metrics[policy] = {
            "first_exact_pct": 100 * totals[:, 2 + 4 * i] / totals[:, 0],
            "in_first_five_pct": 100 * totals[:, 3 + 4 * i] / totals[:, 0],
            "strong_coverage_pct": 100 * totals[:, 4 + 4 * i] / totals[:, 0],
            "print_balanced_first_pct": 100 * totals[:, 5 + 4 * i] / totals[:, 1],
        }
    interval = lambda x: [float(q) for q in np.quantile(x, [0.025, 0.975], method="linear")]
    result = {
        "clusters": len(names),
        "repetitions": repetitions,
        "seed": seed,
        "policy_intervals": {p: {k: interval(v) for k, v in m.items()} for p, m in metrics.items()},
        "paired_delta_intervals_pp": {
            p: {k: interval(v - metrics["baseline"][k]) for k, v in metrics[p].items()}
            for p in POLICIES[1:]
        },
    }
    return result, family_rows


def controls(rows):
    out = {"images": len(rows), "unique_image_hashes": len({r["sha256"] for r in rows}), "policies": {}}
    for policy in POLICIES:
        accepted = [r for r in rows if strong(r, policy)]
        out["policies"][policy] = {
            "wrong_strong": len(accepted),
            "wrong_strong_per_control_pct": pct(len(accepted), len(rows)),
            "wrong_strong_unique_hashes": len({r["sha256"] for r in accepted}),
            "any_suggestion": sum(bool(r[policy + "_first_id"]) for r in rows),
            "any_suggestion_pct": pct(sum(bool(r[policy + "_first_id"]) for r in rows), len(rows)),
        }
    return out


def check_against_report(summary, published):
    assert summary["images"] == published["files"]
    assert summary["exact_printings"] == published["unique_prints"]
    assert summary["artwork_families"] == published["linked_families"]
    for policy in POLICIES:
        a, b = summary["policies"][policy], published[policy]
        for local_key, source_key in (
            ("first_exact", "first_exact"), ("in_first_five", "in_five"),
            ("strong_suggestions", "accepted"), ("wrong_strong", "accepted_wrong"),
            ("review_images", "abstained"), ("first_correct_among_review", "abstained_first_exact"),
        ):
            assert a[local_key] == b[source_key], (policy, local_key, a[local_key], b[source_key])
        assert round(a["print_balanced_first_pct"], 3) == b["unique_print_balanced_first_exact_pct"]
    for policy, field in (("candidate", "paired_changes"), ("review_only", "review_only_paired_changes")):
        paired = summary["paired"][policy]
        assert paired["first_gained"] == published[field].get("first_exact_gained", 0)
        assert paired["first_lost"] == published[field].get("first_exact_lost", 0)
        assert paired["top_five_gained"] == published[field].get("in_five_gained", 0)
        assert paired["top_five_lost"] == published[field].get("in_five_lost", 0)


def write_markdown(output, data):
    p = data["protected_mapped_fronts"]
    b = data["family_bootstrap"]["all"]
    candidate = p["policies"]["candidate"]
    review = p["policies"]["review_only"]
    delta = p["paired"]["candidate"]
    gain_ci = b["paired_delta_intervals_pp"]["candidate"]["first_exact_pct"]
    print_ci = b["paired_delta_intervals_pp"]["candidate"]["print_balanced_first_pct"]
    print_delta = candidate["print_balanced_first_pct"] - p["policies"]["baseline"]["print_balanced_first_pct"]
    lines = [
        "# Additional archive robustness evidence", "",
        "Computed on 30 November 2026 from the immutable completed archive results at source commit `" + SOURCE_COMMIT + "`. This is additional analysis of the existing archive, not a new image cohort, model inference run, learned policy or deployment.", "",
        "## Is the ranking gain spread across artwork groups?", "",
        f"The protected cohort has **{p['images']:,} images, {p['unique_image_hashes']:,} distinct byte hashes, {p['exact_printings']} exact printings and {p['artwork_families']} artwork families**. The linked-print policies correct 105 first choices and lose none. Those gains occur on **105 distinct image hashes, 52 printings and 48 families**: 101 English images and four Japanese images. The largest gain family contributes nine images; the five largest contribute 35/105. The observed gain is not driven by a single repeated photograph, but the language evidence remains heavily concentrated in English.", "",
        "Whole-family paired resampling retains all images and printings of each selected artwork family together. Both policies use the same resample. It therefore accounts for one important source of dependence that ordinary image-by-image resampling would ignore.", "",
        "| Protected measure | Observed improvement | 95% percentile family-bootstrap interval |", "| --- | ---: | ---: |",
        f"| Exact first suggestion | +{delta['first_delta_pp']:.2f} percentage points | +{gain_ci[0]:.2f} to +{gain_ci[1]:.2f} points |",
        f"| Print-balanced exact first | +{print_delta:.2f} percentage points | +{print_ci[0]:.2f} to +{print_ci[1]:.2f} points |", "",
        "These intervals describe sensitivity to resampling the observed archive families. The archive is not a random sample of future Ricoh/phone captures, and upstream model training overlap is unknown. They do not account for label error and are not population-wide or device-accuracy guarantees. The exact full-archive counts themselves have no sampling uncertainty: they are a census of these recorded decisions.", "",
        "## Language-specific evidence", "",
        "| Language | Protected images | Baseline first | Improved first | Paired gain | Family-bootstrap interval for gain |", "| --- | ---: | ---: | ---: | ---: | --- |",
    ]
    for language in ("english", "japanese"):
        s = data["protected_by_language"][language]
        ci = data["family_bootstrap"][language]["paired_delta_intervals_pp"]["candidate"]["first_exact_pct"]
        lines.append(f"| {language.title()} | {s['images']:,} | {s['policies']['baseline']['first_exact']:,} | {s['policies']['candidate']['first_exact']:,} | +{s['paired']['candidate']['first_delta_pp']:.2f} points | +{ci[0]:.2f} to +{ci[1]:.2f} points |")
    lines.extend([
        "", "The remaining protected samples are Simplified Chinese 11, German nine, Korean five and French one; Traditional Chinese has zero. No broad language-level performance claim follows from these small/absent cohorts. This analysis did not fit any correction to protected examples.", "",
        "## Review workload is still substantial", "",
        "| Policy | Strong suggestions / all protected fronts | Images still marked for review | Correct first within reviewed images | Correct somewhere in five within reviewed images |", "| --- | ---: | ---: | ---: | ---: |",
    ])
    for policy in POLICIES:
        s = p["policies"][policy]
        lines.append(f"| {POLICY_NAMES[policy]} | {s['strong_suggestions']:,}/{p['images']:,} ({s['strong_coverage_pct']:.2f}%) | {s['review_images']:,} ({s['review_pct']:.2f}%) | {s['first_correct_among_review']:,}/{s['review_images']:,} ({s['first_correct_among_review_pct']:.2f}%) | {s['in_five_among_review']:,}/{s['review_images']:,} ({s['in_five_among_review_pct']:.2f}%) |")
    lines.extend([
        "", "The review-only policy improves the order presented to people but deliberately keeps the baseline's strong decisions. It therefore does **not** reduce the number marked for review. Of its 1,534 reviewed fronts, 1,428 already show the correct card first, 85 need another choice from the first five, and 21 need a choice outside that shortlist. These counts measure scanner review status; an initial manually confirmed app pilot should still require the user to confirm all cards and physical finishes.", "",
        "## Zero protected strong errors does not mean zero future risk", "",
        "No wrong strong suggestion was observed on the 1,076 baseline/review-only strong protected fronts or the 1,496 evidence-policy strong protected fronts. The accepted cases span only 164 artwork families for baseline/review-only and 184 for the evidence policy.", "",
        "The JSON contains explicitly qualified one-sided 95% zero-event reference bounds. If the individual accepted images were independent, identical-probability trials, their nominal upper bounds would be "
        f"{p['policies']['baseline']['zero_error_reference_bounds']['image_iid_one_sided_95_upper_wrong_among_strong_pct']:.3f}% and {candidate['zero_error_reference_bounds']['image_iid_one_sided_95_upper_wrong_among_strong_pct']:.3f}%. That independence assumption is inappropriate to take for granted here. Under an independent-family model, the corresponding upper bounds for a **family containing at least one strong error** would be "
        f"{p['policies']['baseline']['zero_error_reference_bounds']['family_iid_one_sided_95_upper_family_with_any_wrong_strong_pct']:.2f}% and {candidate['zero_error_reference_bounds']['family_iid_one_sided_95_upper_family_with_any_wrong_strong_pct']:.2f}%. Those have a different denominator and do not bound per-image deployment risk. Neither model corrects archive selection or unknown pretrained-model overlap. The practical conclusion is that fresh capture evidence is still required.", "",
        "| Negative controls | Images | Baseline wrong strong | Evidence wrong strong | Review-only wrong strong |", "| --- | ---: | ---: | ---: | ---: |",
    ])
    for key, label in (("backs_all", "All back-labelled files"), ("backs_without_cross_side_duplicates", "Backs excluding known cross-side byte conflicts"), ("outside_catalogue_fronts", "Labelled non-TCG fronts")):
        s = data["negative_controls"][key]
        cells = [f"{s['policies'][q]['wrong_strong']:,} ({s['policies'][q]['wrong_strong_per_control_pct']:.4f}%)" for q in POLICIES]
        lines.append(f"| {label} | {s['images']:,} | " + " | ".join(cells) + " |")
    lines.extend([
        "", "The six remaining back errors are six distinct images. Excluding the independent cross-side conflicts does not erase the original raw-control result or allow the original promotion gate to be rewritten. On clean backs, all three policies also return some suggestion on 430/25,788 images, even though only six receive strong status. Any suggestion and a wrong strong suggestion are different events.", "",
        "Across all 21,835 mapped fronts, including development, there are five wrong strong suggestions for every policy. Excluding known cross-side conflicts leaves four. These are not the protected-only result. For 3,494 fronts without an independently resolved exact identity, strong-suggestion correctness is unknown: baseline/review-only emit 1,571 strong suggestions and the evidence policy emits 1,620. Those rows must not be silently counted as correct or added to exact-print accuracy.", "",
        "## Source-conflict sensitivity", "",
        "Removing nine protected front rows that share image bytes with back-labelled rows leaves 2,601 fronts. Baseline exact first is 2,391; both alternatives score 2,496. The same 105 gains and zero losses remain. This supplementary sensitivity does not alter the official protected cohort or its original release decision.", "",
        "## Reproduction and validation", "",
        "`archive_robustness.py` requires Python and NumPy. It verifies SHA-256 for all three frozen inputs, derives counts directly from `scans.csv.gz`, and asserts agreement with the official report for the full protected cohort, each observed language and all mapped fronts. It also checks the source-conflict sensitivity and fixed negative-control counts. The script performs 20,000 deterministic whole-family resamples per main population, using seed 20261130 for all protected fronts, 20261131 for English and 20261132 for Japanese. Percentile endpoints use NumPy's linear quantile method.", "",
        "```sh", "python archive_robustness.py --results docs/releases/cardcorpus-full-archive-20261129/results --output /tmp/stackr-archive-robustness", "```", "",
        "Outputs are `archive_robustness.json`, this report, and `protected_family_summary.csv`. The JSON records source hashes, software version, all denominators, paired changes, sampling assumptions and intervals. The family CSV contains aggregate counts rather than source photos. No runtime code, policy default, inventory, deployment or automation is changed.", "",
        "The selected default remains baseline. The original completeness/negative-control gate did not pass. `text-review-rank-v2` is a separate development experiment and is absent from this comparison. This analysis supplies no Ricoh hardware, live app, throughput or cost measurements.", "",
    ])
    (output / "archive_robustness.md").write_text("\n".join(lines), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    hashes = {}
    for filename, expected in INPUT_SHA256.items():
        value = hashlib.sha256((args.results / filename).read_bytes()).hexdigest()
        assert value == expected, (filename, "input digest mismatch")
        hashes[filename] = value
    report = json.loads((args.results / "report.json").read_text())
    with gzip.open(args.results / "scans.csv.gz", "rt", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 51_965 == len({r["filename"] for r in rows})
    protected = [r for r in rows if r["split"] == "protected" and r["side"] == "front" and r["label_status"] == "mapped"]
    summary = identity_summary(protected)
    check_against_report(summary, report["groups"]["protected"]["mapped_front"]["all"])
    by_language = {}
    for language in sorted({r["catalog"] for r in protected}):
        group = [r for r in protected if r["catalog"] == language]
        by_language[language] = identity_summary(group)
        check_against_report(by_language[language], report["groups"]["protected"]["mapped_front"][language])
    all_mapped = identity_summary([r for r in rows if r["side"] == "front" and r["label_status"] == "mapped"])
    check_against_report(all_mapped, report["groups"]["all"]["mapped_front"]["all"])
    clean_protected = identity_summary([r for r in protected if r["source_side_conflict"] == "0"])
    sensitivity = report["side_label_sensitivity"]["without_cross_side_duplicates"]["protected_mapped_fronts"]
    assert clean_protected["images"] == sensitivity["files"]
    for p in POLICIES:
        assert clean_protected["policies"][p]["first_exact"] == sensitivity[p + "_first_exact"]
        assert clean_protected["policies"][p]["wrong_strong"] == sensitivity[p + "_wrong_strong"]
    controls_result = {
        "backs_all": controls([r for r in rows if r["side"] == "back"]),
        "backs_without_cross_side_duplicates": controls([r for r in rows if r["side"] == "back" and r["source_side_conflict"] == "0"]),
        "outside_catalogue_fronts": controls([r for r in rows if r["side"] == "front" and r["label_status"] == "outside"]),
    }
    for local_key, kind in (("backs_all", "back"), ("outside_catalogue_fronts", "outside_front")):
        s = controls_result[local_key]
        official = report["groups"]["all"][kind]["all"]
        assert s["images"] == official["files"]
        for p in POLICIES:
            assert s["policies"][p]["wrong_strong"] == official[p]["accepted_wrong"]
            assert s["policies"][p]["any_suggestion"] == official[p]["has_suggestion"]
    clean_backs = controls_result["backs_without_cross_side_duplicates"]
    official = report["side_label_sensitivity"]["without_cross_side_duplicates"]["backs"]
    assert clean_backs["images"] == official["files"]
    for p in POLICIES:
        assert clean_backs["policies"][p]["wrong_strong"] == official[p + "_wrong_strong"]
    repetitions, seed = 20_000, 20_261_130
    bootstrap, family_rows = family_bootstrap(protected, repetitions, seed)
    bootstraps = {"all": bootstrap}
    for offset, language in enumerate(("english", "japanese"), 1):
        bootstraps[language], _ = family_bootstrap([r for r in protected if r["catalog"] == language], repetitions, seed + offset)
    unknown = [r for r in rows if r["side"] == "front" and r["label_status"] == "unmapped"]
    data = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "analysis": "Additional analysis of frozen archive decisions; no new inference or policy fitting",
        "source_commit": SOURCE_COMMIT,
        "input_sha256": hashes,
        "numpy_version": np.__version__,
        "policies": POLICY_NAMES,
        "protected_mapped_fronts": summary,
        "protected_by_language": by_language,
        "family_bootstrap": bootstraps,
        "negative_controls": controls_result,
        "all_mapped_fronts_including_development": all_mapped,
        "protected_without_cross_side_duplicates": clean_protected,
        "unmapped_fronts": {"images": len(unknown), "strong_suggestions_of_unknown_correctness": {p: sum(strong(r, p) for r in unknown) for p in POLICIES}},
        "method": {
            "resampling_unit": "art_family from effective duplicate-reconciled protected ledger",
            "resampling": "Uniform family sampling with replacement, keeping every observed image/printing in each sampled family; same draws for all policies",
            "statistic_image_weighted": "Sum exact-image indicators divided by sampled image count",
            "statistic_print_balanced": "Sum each sampled printing's within-print success proportion divided by sampled print count",
            "interval": "2.5th and 97.5th percentiles of 20,000 paired family bootstrap replicates, NumPy linear quantile",
            "zero_error_bounds": "Exact one-sided 95% upper limit 1 - 0.05**(1/n), with independent Bernoulli assumptions and distinct image/family denominators explicitly stated",
        },
        "limitations": [
            "Additional archive analysis, not a fresh capture cohort.",
            "The archive is not a random sample of deployment captures; resampling intervals are conditional on observed families and source selection.",
            "Artwork-family grouping handles one dependence source, not unknown upstream model training overlap or all acquisition dependence.",
            "Resampling does not account for possible source label error.",
            "Zero observed protected strong errors cannot establish zero future error or justify automatic inventory writes.",
            "Very small/absent non-English/Japanese protected populations do not support broad language claims.",
            "No Ricoh hardware, phone camera, native journey, load, latency or cost measurement was made.",
            "The original failed promotion gate and baseline default remain unchanged; text-review-rank-v2 is a separate experiment.",
        ],
    }
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "archive_robustness.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    with (args.output / "protected_family_summary.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(family_rows[0]))
        writer.writeheader()
        writer.writerows(family_rows)
    write_markdown(args.output, data)
    print(json.dumps({
        "rows": len(rows), "protected": summary["images"], "families": summary["artwork_families"],
        "paired_first_gain_pp": summary["paired"]["candidate"]["first_delta_pp"],
        "family_bootstrap_gain_interval_pp": bootstrap["paired_delta_intervals_pp"]["candidate"]["first_exact_pct"],
        "print_balanced_gain_interval_pp": bootstrap["paired_delta_intervals_pp"]["candidate"]["print_balanced_first_pct"],
    }, indent=2))


if __name__ == "__main__":
    main()
