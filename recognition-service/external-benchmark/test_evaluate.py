import copy
import unittest

from evaluate import POLICIES, score_rows


def response(ids, strong=False):
    return {"status": "candidate" if strong else "unresolved", "quality": "sure" if strong else "unsure",
            "candidates": [{"printId": i, "similarity": 0.9} for i in ids]}


class EvidenceIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.labels = {
            "front": {"id": "front", "sha256": "a", "source_id": "front.jpg", "side": "front",
                      "language": "en", "expected_print_id": "english/set/1"},
            "back": {"id": "back", "sha256": "b", "source_id": "back.jpg", "side": "back"},
        }
        self.predictions = {
            "front": {"id": "front", "sha256": "a", "responses": {p: response(["japanese/set/1", "english/set/1"]) for p in POLICIES}},
            "back": {"id": "back", "sha256": "b", "responses": {p: response(["english/set/1"], True) for p in POLICIES}},
        }

    def test_wrong_language_and_back_strong_do_not_count_as_success(self):
        summary, _ = score_rows(self.labels, self.predictions)
        self.assertEqual(summary["groups"]["front"]["baseline"]["exact_first"], 0)
        self.assertEqual(summary["groups"]["front"]["baseline"]["exact_in_five"], 1)
        self.assertEqual(summary["groups"]["back"]["baseline"]["wrong_strong"], 1)

    def test_missing_duplicate_or_changed_evidence_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "rosters differ"):
            score_rows(self.labels, {"front": self.predictions["front"]})
        changed = copy.deepcopy(self.predictions)
        changed["front"]["sha256"] = "other-image"
        with self.assertRaisesRegex(ValueError, "hash differs"):
            score_rows(self.labels, changed)
        changed = copy.deepcopy(self.predictions)
        changed["front"]["responses"]["baseline"] = response(["english/set/1", "english/set/1"])
        with self.assertRaisesRegex(ValueError, "candidate roster"):
            score_rows(self.labels, changed)

    def test_processing_failure_stays_in_front_denominator(self):
        failed = copy.deepcopy(self.predictions)
        failed["front"] = {"id": "front", "sha256": "a", "error": {"type": "DecodeError"}}
        summary, _ = score_rows(self.labels, failed)
        group = summary["groups"]["front"]["baseline"]
        self.assertEqual((group["images"], group["processing_errors"], group["exact_first"]), (1, 1, 0))

    def test_regression_is_not_hidden_by_another_improvement(self):
        before = self.predictions["front"]["responses"]
        before["baseline"] = response(["english/set/1"], True)
        summary, _ = score_rows(self.labels, self.predictions)
        self.assertEqual(summary["paired_vs_baseline"]["linked-print-evidence-v1"]["lost_ids"], ["front"])


if __name__ == "__main__":
    unittest.main()
