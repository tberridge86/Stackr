import csv
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from learning import build, check, excluded_hashes


def record(number, **changes):
    expected = f"english/set/{number}"
    return dict(dict(filename=f"{number}_front.jpg", sha256=f"{number:064x}", side="front", split="development",
                     manifest_split="development", label_status="mapped", expected_print_id=expected,
                     baseline_first_id="french/set/7", baseline_exact_rank="2", baseline_outcome="unresolved",
                     candidate_first_id=expected, candidate_exact_rank="1", candidate_outcome="unresolved"), **changes)


def save(path, rows):
    with path.open("w",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)


class LearningTests(unittest.TestCase):
    def test_excludes_protected_and_duplicate_photos_and_detects_regression(self):
        with TemporaryDirectory() as temp:
            root=Path(temp)
            scores=root/"scores.csv"
            rows=[record(1),record(2,split="protected"),record(3,manifest_split="protected"),
                  record(4,sha256=next(iter(excluded_hashes()))),record(5,label_status="unmapped"),
                  record(6,side="back"),record(7,candidate_first_id="french/set/7",candidate_exact_rank="2")]
            save(scores,rows)
            summary=build([scores],root)
            self.assertEqual(summary["regression_cases"],2)
            first=check(root/"cases.csv",[scores],"candidate")
            self.assertEqual(first["counts"],{"preserved":1,"still_to_fix":1})
            rows[0].update(candidate_first_id="french/set/1",candidate_outcome="accepted_wrong",candidate_exact_rank="2")
            rows[-1].update(candidate_outcome="accepted_wrong")
            save(scores,rows)
            self.assertEqual(check(root/"cases.csv",[scores],"candidate")["failures"],["1_front.jpg","7_front.jpg"])
            save(scores,rows[1:])
            with self.assertRaisesRegex(ValueError,"Missing 1 required"):
                check(root/"cases.csv",[scores],"candidate")
