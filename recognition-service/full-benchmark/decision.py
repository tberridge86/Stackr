"""Apply the published decision rules to the completed archive score. No app writes."""
import argparse
import json
from pathlib import Path


NAMES = {
    "baseline": "baseline",
    "candidate": "linked-print-evidence-v1",
    "review_only": "linked-print-review-v1",
}


def decide(report):
    all_files = report["groups"]["all"]
    protected = report["groups"].get("protected", {}).get("mapped_front", {})
    front = protected.get("all", {})
    required_count = report["complete"] and report["manifest_files"] == report["predicted_files"] == 52_092
    checks = {}
    for name, paired in (("candidate", "paired_changes"), ("review_only", "review_only_paired_changes")):
        reasons = []
        if not required_count or report["counts"].get("back") != 26_046:
            reasons.append("Missing archive inputs")
        if any(data["all"][policy]["error"] for data in all_files.values() for policy in ("baseline", name)):
            reasons.append("Processing errors")
        if not front.get("linked_families"):
            reasons.append("No protected art families")
        else:
            base, revised = front["baseline"], front[name]
            if revised["first_exact"] <= base["first_exact"]:
                reasons.append("No protected first-suggestion gain")
            if revised["unique_print_balanced_first_exact_pct"] <= base["unique_print_balanced_first_exact_pct"]:
                reasons.append("No protected print-balanced gain")
            for language, group in sorted(protected.items()):
                if language == "all" or group["files"] < 100:
                    continue
                lost = group["baseline"]["first_exact"] - group[name]["first_exact"]
                if 100 * lost >= group["files"]:
                    reasons.append("Protected accuracy declined by at least one percentage point in " + language)
        for label, group in (("protected fronts", front), ("all backs", all_files.get("back", {}).get("all")),
                             ("outside-catalogue fronts", all_files.get("outside_front", {}).get("all"))):
            if not group:
                reasons.append("Missing controls for " + label)
            elif group[paired].get("accepted_wrong_gained", 0):
                reasons.append(f"{group[paired]['accepted_wrong_gained']} newly wrong strong suggestions on {label}")
        checks[name] = reasons
    chosen = next((k for k in ("candidate", "review_only") if not checks[k]), "baseline")
    return {"eligible_policy": NAMES[chosen], "reasons_against": {NAMES[k]: v for k, v in checks.items()}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    print(json.dumps(decide(json.loads(args.report.read_text())), indent=2))
