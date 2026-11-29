import csv
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from label_map import FIELDS, Reference, assignment, collector_key
from score import evaluate, score


def ref_row(catalog, card, name, art, same):
    return dict(kind="card", set=catalog+"/fossil", card=card, name=name,
                number="No. 142", artwork_group=art, same_card=same)


class LabelTests(unittest.TestCase):
    def test_family_connects_cross_language_and_alternate_art(self):
        ref = Reference([
            ref_row("english", "1", "Aerodactyl", "a1", "x"),
            ref_row("japanese", "no-142", "Aerodactyl", "a1", "y"),
            ref_row("french", "1", "Aerodactyl", "a2", "y"),
        ])
        en = ref.family("english/fossil/1")
        self.assertEqual(en, ref.family("french/fossil/1"))
        self.assertEqual(assignment(en, {en}), "development")
        sample = dict(brand="POKEMON FOSSIL", subject="AERODACTYL-HOLO", card_number="142")
        self.assertEqual(ref.identify_label(sample)[-1], "english/fossil/1")
        self.assertEqual(ref.identify_label({**sample,"subject":"Pikachu"})[2], "subject_conflict")
        self.assertEqual(ref.identify_label({**sample,"brand":"POKEMON CHINESE FOSSIL"})[1], "unmapped")
        self.assertEqual(ref.identify_label({**sample,"brand":"POKEMON JAPANESE TOPSUN"})[1], "outside")
        self.assertEqual(collector_key("025/P"), "25/P")
        self.assertNotEqual(collector_key("TG02"), collector_key("02"))

    def test_ambiguous_label_is_unscored_and_number_not_guessed(self):
        ref = Reference([ref_row("english", "a", "Aerodactyl", "a1", "c1"),
                         ref_row("english", "b", "Aerodactyl", "a1", "c1")])
        self.assertEqual(ref.identify_label(dict(brand="POKEMON FOSSIL", subject="AERODACTYL", card_number="142"))[2], "ambiguous_print")
        self.assertEqual(ref.identify_label(dict(brand="POKEMON FOSSIL", subject="AERODACTYL", card_number="143"))[2], "unknown_collector_number")


class ScoreTests(unittest.TestCase):
    label = {"side":"front","label_status":"mapped","expected_print_id":"english/fossil/1","catalog":"english"}
    response = {"status":"unresolved","quality":"printing_unclear","candidates":[{"printId":"english/fossil/1"}]}

    def test_retrieval_confidence_and_rejection_are_independent(self):
        counts, _ = evaluate(self.label, self.response)
        self.assertEqual((counts["first_exact"], counts["accepted"], counts["abstained_first_exact"]), (1, 0, 1))
        for label in ({**self.label,"side":"back"}, {**self.label,"label_status":"outside"}):
            counts, detail = evaluate(label, {**self.response,"status":"candidate"})
            self.assertEqual((counts["accepted_wrong"], counts["first_exact"], detail[2]), (1, 0, "false_accept"))
        counts, detail = evaluate({**self.label,"label_status":"unmapped"}, {**self.response,"status":"candidate"})
        self.assertEqual((counts["accepted_wrong"], detail[2]), (0, "unknown_label"))
        counts, _ = evaluate(self.label, None)
        self.assertEqual((counts["error"], counts["abstained"]), (1,0))

    def test_complete_score_rejects_duplicate_and_missing_files(self):
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            labels, predictions = base/"labels.csv", base/"pred.jsonl"
            with labels.open("w", newline="") as f:
                w = csv.DictWriter(f, fieldnames=FIELDS)
                w.writeheader()
                for side in ("front","back"):
                    w.writerow({**self.label, "filename":"10_"+side+".jpg","side":side, "art_family":"a7","split":"protected"})
            row = json.dumps({"filename":"10_front.jpg","baseline":self.response,"candidate":self.response})+"\n"
            opts = SimpleNamespace(labels=labels,predictions=[[predictions]],output=base/"out.json",rows=None,allow_partial=False)
            predictions.write_text(row)
            with self.assertRaisesRegex(ValueError,"Missing predictions"):
                score(opts)
            predictions.write_text(row+row)
            with self.assertRaisesRegex(ValueError,"duplicate"):
                score(opts)
            predictions.write_text(row+row.replace("10_front","10_back"))
            actual = score(opts)
            self.assertTrue(actual["complete"])
            self.assertEqual(actual["groups"]["protected"]["back"]["all"]["candidate"]["abstained"],1)


if __name__ == "__main__":
    unittest.main()
