import csv
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from label_map import FIELDS, Reference, assignment, collector_key
from score import Group, evaluate, score, reconcile_input_hashes, review_only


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

    def test_pixel_duplicates_move_the_whole_connected_family(self):
        # Two edges: x links development A to B, and y links B onward to C.
        labels = {}
        manifest = [
            ("1_front.jpg","a","development","x","print-a"),
            ("2_front.jpg","b","protected","x","print-b"),
            ("3_back.jpg","b","protected","y","print-b"),
            ("4_back.jpg","c","protected","y","print-c"),
            ("5_front.jpg","c","protected","z","print-c"),
            ("6_front.jpg","d","protected","k","print-d"),
            ("7_front.jpg","","unscored","l",""),
            ("8_front.jpg","e","protected","l","print-e"),
        ]
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp)/"predictions.jsonl"
            with output.open("w") as f:
                for name, family, split, digest, print_id in manifest:
                    labels[name] = dict(art_family=family, split=split, label_status="mapped",
                                        expected_print_id=print_id, side=name.split("_")[1].split(".")[0])
                    if name == "7_front.jpg":
                        labels[name].update(label_status="unmapped", cert_id="7", source_exposed="True")
                    sha = {"x":"a","y":"b","z":"c","k":"d","l":"e"}[digest]*64
                    # No model predictions are present: reconciliation must not read them.
                    f.write(json.dumps({"filename":name,"sha256":sha})+"\n")
            moved, conflicts, seen = reconcile_input_hashes(labels,[output])
        self.assertEqual(moved, {"b","c","e"})
        self.assertEqual(conflicts, {"a"*64})
        self.assertEqual(len(seen), 8)

    def test_familyless_front_identity_conflicts_are_unscored(self):
        for status in ("mapped", "outside"):
            with self.subTest(familyless_status=status), tempfile.TemporaryDirectory() as temp:
                base = Path(temp)
                labels, predictions = base/"labels.csv", base/"predictions.jsonl"
                rows = [
                    {**self.label, "filename":"1_front.jpg", "art_family":"", "split":"unscored",
                     "label_status":status, "expected_print_id":"english/fossil/2" if status == "mapped" else "",
                     "reason":"set_number_subject" if status == "mapped" else "non_tcg_brand"},
                    {**self.label, "filename":"2_front.jpg", "art_family":"protected-family",
                     "split":"protected", "reason":"set_number_subject"},
                ]
                with labels.open("w", newline="") as f:
                    writer = csv.DictWriter(f, fieldnames=FIELDS)
                    writer.writeheader()
                    writer.writerows(rows)
                predictions.write_text("".join(json.dumps({
                    "filename":row["filename"], "sha256":"a"*64,
                    "baseline":self.response, "candidate":self.response,
                })+"\n" for row in rows))
                moved, conflicts, seen = reconcile_input_hashes({r["filename"]:r for r in rows}, [predictions])
                self.assertEqual(moved, set())
                self.assertEqual(conflicts, {"a"*64})
                self.assertEqual(len(seen), 2)
                report = score(SimpleNamespace(labels=labels, predictions=[[predictions]],
                    output=base/"report.json", rows=None, allow_partial=False))
                self.assertEqual(report["counts"], {"unmapped_front":2})
                self.assertEqual(report["front_label_reasons"], {"contradictory_labels_for_identical_pixels":2})
                self.assertNotIn("protected", report["groups"])

    def test_review_only_keeps_ranking_and_baseline_strength(self):
        baseline = {**self.response, "candidates":[{"printId":"french/fossil/1"},{"printId":"english/fossil/1"}]}
        promoted = {**self.response, "status":"candidate", "quality":"sure", "candidates":list(reversed(baseline["candidates"]))}
        projected = review_only(baseline, promoted)
        self.assertEqual(projected["candidates"], promoted["candidates"])
        self.assertEqual((projected["status"], projected["quality"]), (baseline["status"], "language_review"))
        self.assertIs(review_only(baseline, {**baseline, "quality":"sure", "status":"candidate"}), baseline)
        group = Group()
        label = {**self.label, "art_family":"a1"}
        group.add(label, "mapped_front", {
            k:evaluate(label, p)[0] for k,p in [("baseline",baseline),("candidate",promoted),("review_only",projected)]})
        report = group.result("mapped_front")
        self.assertEqual(report["review_only"]["unique_print_balanced_first_exact_pct"],100.0)
        self.assertEqual(report["review_only"]["accepted"],0)
        self.assertEqual(report["review_only_paired_changes"],{"first_exact_gained":1})
        self.assertEqual(report["paired_changes"],{"accepted_exact_gained":1,"first_exact_gained":1})
        self.assertIsNone(review_only(baseline,None))
        self.assertIs(review_only(promoted,baseline), promoted)

    def test_complete_score_rejects_duplicate_and_missing_files(self):
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            labels, predictions = base/"labels.csv", base/"pred.jsonl"
            with labels.open("w", newline="") as f:
                w = csv.DictWriter(f, fieldnames=FIELDS)
                w.writeheader()
                for side in ("front","back"):
                    w.writerow({**self.label, "filename":"10_"+side+".jpg","side":side, "art_family":"a7","split":"protected"})
            row = json.dumps({"filename":"10_front.jpg","sha256":"a"*64,"baseline":self.response,"candidate":self.response})+"\n"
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
