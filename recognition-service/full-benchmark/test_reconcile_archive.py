import gzip
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from decision import decide
from reconcile_archive import collect_predictions, roster_digest


class PhysicalRosterTests(unittest.TestCase):
    def create_roster(self, folder):
        audit = {"shards": {}}
        for shard in range(8):
            parts, rows = [], []
            for part in range(12):
                name = f"{shard}{part:02d}_front.jpg"
                image_hash = hashlib.sha256(name.encode()).hexdigest()
                rows.append((name, image_hash))
                with gzip.open(folder/f"predictions-{shard}-{part}.jsonl.gz", "wt") as output:
                    output.write(json.dumps({"filename":name,"sha256":image_hash})+"\n")
                parts.append({"shard":shard, "part":part, "files":1, "names_sha256":image_hash})
            (folder/f"shard-{shard}.json").write_text(json.dumps(parts))
            audit["shards"][str(shard)] = {"files":12,"roster_sha256":roster_digest(rows)}
        return audit

    def test_every_worker_and_original_hash_required(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            audit = self.create_roster(directory)
            self.assertEqual(len(collect_predictions(directory,directory,audit,directory/"all.jsonl")),96)
            # A worker still has the right filename and file count, but supplies the wrong image hash.
            name = directory/"predictions-0-0.jsonl.gz"
            with gzip.open(name,"wt") as output:
                output.write(json.dumps({"filename":"000_front.jpg","sha256":"a"*64})+"\n")
            with self.assertRaisesRegex(ValueError,"input names or image bytes|Input names or image bytes"):
                collect_predictions(directory,directory,audit,directory/"all.jsonl")
            name.unlink()
            with self.assertRaisesRegex(ValueError,"96 distinct"):
                collect_predictions(directory,directory,audit,directory/"all.jsonl")

    def test_missing_published_inputs_keep_default_even_with_better_results(self):
        def group():
            return {"files":400, "linked_families":50, "paired_changes":{}, "review_only_paired_changes":{},
                    "baseline":{"error":0,"first_exact":200,"unique_print_balanced_first_exact_pct":60},
                    "candidate":{"error":0,"first_exact":240,"unique_print_balanced_first_exact_pct":68},
                    "review_only":{"error":0,"first_exact":240,"unique_print_balanced_first_exact_pct":68}}
        report = {"complete":False, "manifest_files":52092, "predicted_files":51942,
                  "counts":{"back":26046}, "groups":{
                      "all":{key:{"all":group()} for key in ("mapped_front","back","outside_front")},
                      "protected":{"mapped_front":{"all":group()}}}}
        verdict = decide(report)
        self.assertEqual(verdict["eligible_policy"], "baseline")
        self.assertEqual(verdict["reasons_against"]["linked-print-review-v1"], ["Missing archive inputs"])
        report.update(complete=True, predicted_files=52092)
        self.assertEqual(decide(report)["eligible_policy"], "linked-print-evidence-v1")

    def test_alias_and_supplement_verify_bytes_without_changing_predictions(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            audit = self.create_roster(directory)
            supplemental = directory/"new.jsonl.gz"
            image_hash = hashlib.sha256(b"independent original image").hexdigest()
            source = "999_back.webp"
            aliases = {source:{"metadata_filename":"999_back.jpg","sha256":image_hash,
                               "shard":"0","inference":"supplemental"}}
            row = {"filename":source,"sha256":image_hash,"baseline":{"candidates":[]},"candidate":{"candidates":[]}}
            with gzip.open(supplemental,"wt") as f:
                f.write(json.dumps(row)+"\n")
            records=[(f"0{i:02d}_front.jpg",hashlib.sha256(f"0{i:02d}_front.jpg".encode()).hexdigest()) for i in range(12)]
            records.append((source,image_hash))
            audit["shards"]["0"]={"files":13,"roster_sha256":roster_digest(records)}
            output = directory/"joined.jsonl"
            actual = collect_predictions(directory,directory,audit,output,aliases,supplemental)
            self.assertEqual(actual["999_back.jpg"],(source,"supplemental"))
            recovered = [r for r in map(json.loads,output.read_text().splitlines()) if r["filename"]=="999_back.jpg"][0]
            self.assertEqual(recovered,{**row,"filename":"999_back.jpg"})
            aliases[source]["metadata_filename"] = "000_front.jpg"
            with self.assertRaisesRegex(ValueError,"Repeated canonical filename"):
                collect_predictions(directory,directory,audit,output,aliases,supplemental)
