"""Write the public, human-readable summary from complete reconciled physical scan measurements."""
import argparse
import json
from pathlib import Path


def count(value):
    return format(value, ",")


def fraction(correct, total):
    return f"{count(correct)}/{count(total)} ({100*correct/total:.2f}%)" if total else "No examples"


def report_text(report, verdict):
    coverage = report["archive_coverage"]
    groups = report["groups"]
    protected = groups["protected"]["mapped_front"]
    holdout = protected["all"]
    all_faces = groups["all"]["mapped_front"]["all"]
    lines = [
        "# Stackr physical-card scan results", "",
        f"Stackr processed {count(coverage['predicted_image_files'])} of {count(coverage['verified_image_files'])} images verified in the pinned archive. "
        f"The publisher's {count(coverage['declared_metadata_files'])} metadata rows include {count(coverage['metadata_without_image'])} without an image. "
        f"The archive contains {count(coverage['images_without_metadata'])} images without a metadata row.", "",
        f"The original workers processed {count(coverage['recognition_batches'].get('original',0))} images. "
        f"The supplemental batch processed {count(coverage['recognition_batches'].get('supplemental',0))} additional images. "
        f"{count(coverage['extension_aliases'])} records used a different filename extension in metadata; the audit checked the certificate, side and original bytes.", "",
        f"The release decision selects **{verdict['eligible_policy']}**. "
        "The comparison tests catalogue entry, set, collector number and language. Finish, first-edition stamp, condition, grading and scanner hardware were outside the measurement.", "",
        "## Exact identification on held-out card fronts", "",
        f"The test contains {count(holdout['files'])} scoreable fronts across {count(holdout['unique_prints'])} distinct catalogue entries and "
        f"{count(holdout['linked_families'])} groups of related artwork. Each scan contributes once to the first two columns. "
        "The print-balanced score gives every distinct catalogue entry equal weight.", "",
        "| Scanner policy | Exact first suggestion | Exact in first five | Print-balanced first | Correct strong suggestions | Wrong strong suggestions |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for key, title in (("baseline","Baseline"),("candidate","Printed evidence"),("review_only","Review only")):
        p = holdout[key]
        lines.append(f"| {title} | {fraction(p['first_exact'],holdout['files'])} | {fraction(p['in_five'],holdout['files'])} | "
                     f"{p['unique_print_balanced_first_exact_pct']:.2f}% | {count(p['accepted_exact'])} | {count(p['accepted_wrong'])} |")
    lines += ["", "## Held-out results by language", "",
              "| Language | Scans | Baseline exact first | Printed evidence exact first | Review only exact first |",
              "|---|---:|---:|---:|---:|"]
    for language, group in sorted(protected.items(), key=lambda item:-item[1]["files"]):
        if language != "all":
            scores = [fraction(group[p]["first_exact"], group["files"]) for p in ("baseline","candidate","review_only")]
            lines.append(f"| {language} | {count(group['files'])} | " + " | ".join(scores) + " |")
    lines += ["", "## All available images", "",
              "| Input | Images | Baseline | Printed evidence | Review only |", "|---|---:|---:|---:|---:|"]
    for cat, name, metric in (("mapped_front","Exactly labelled fronts, correct first","first_exact"),
                              ("outside_front","Known non-TCG fronts, wrong strong suggestions","accepted_wrong"),
                              ("back","Card backs, wrong strong suggestions","accepted_wrong"),
                              ("unmapped_front","Fronts with unresolved identity, strong suggestions of unknown correctness","accepted")):
        g=groups["all"].get(cat,{}).get("all")
        if g:
            lines.append(f"| {name} | {count(g['files'])} | "+" | ".join(count(g[p][metric]) for p in ("baseline","candidate","review_only"))+" |")
    side_check = report["side_label_sensitivity"]
    uncertain = side_check["excluded_files_by_declared_side"]
    clean = side_check["without_cross_side_duplicates"]["backs"]
    lines += ["", f"The source attached identical image bytes to both front and back filenames for "
              f"{count(uncertain.get('front',0))} front-labelled files and {count(uncertain.get('back',0))} back-labelled files. "
              f"After excluding those conflicts, {count(clean['files'])} back-labelled controls remain. "
              f"Wrong strong suggestions on those controls were {count(clean['baseline_wrong_strong'])} for baseline, "
              f"{count(clean['candidate_wrong_strong'])} for printed evidence, and {count(clean['review_only_wrong_strong'])} for review only."]
    lines += ["", "Inspection of the source images found 63 records that repeat a cropped PSA logo and 116 front-labelled records that repeat one baseball-card photograph. The per-image ledger flags both payloads. Photo counts therefore include images unsuitable for identifying a Pokémon printing."]
    dup = report["pixel_duplicate_audit"]
    errors = sum(g["all"]["baseline"]["error"] for g in groups["all"].values())
    lines += ["", f"{count(errors)} image processing errors. Exact first suggestions across all labelled fronts, including development exposures, "
              f"were {fraction(all_faces['baseline']['first_exact'],all_faces['files'])} with the baseline and "
              f"{fraction(all_faces['candidate']['first_exact'],all_faces['files'])} with printed evidence.", "",
              f"The identical-image check moved {count(len(dup['protected_families_moved_to_development']))} protected families into development and "
              f"excluded {count(len(dup['contradictory_front_hashes_unscored']))} distinct image hashes with conflicting front labels.", "",
              "## Default policy decision", ""]
    for policy, reasons in verdict["reasons_against"].items():
        lines.append(f"- **{policy}**. " + (". ".join(reasons)+"." if reasons else "Passed the published checks."))
    lines += ["", "The benchmark ran Stackr’s image-import preprocessing and owner recognition code. "
              "It did not test a Ricoh feed, a live phone camera or a production deployment. Overlap with CardCorpus's third-party training data is unknown.", "",
              "The results package includes the per-image scores in `scans.csv.gz`, publisher records with no image in `metadata-only.csv`, "
              "the full per-language metrics in `report.json`, the decision in `decision.json`, and the audit inputs in `source-audit.json`.", ""]
    return "\n".join(lines)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path)
    args = parser.parse_args()
    print(report_text(json.loads((args.results/"report.json").read_text()),
                      json.loads((args.results/"decision.json").read_text())))
