import os
import unittest
from io import BytesIO
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from PIL import Image

from app.cardcorpus import CHALLENGER_VERSION, REVIEW_VERSION, CardCorpus, MODEL_REVISION, number_key, review_only_result
from app.owner_siglip import create_app


class CardCorpusTest(unittest.TestCase):
    def test_review_uses_external_print_identity_and_abstains_on_uncertainty(self):
        scanner = Mock()
        model = CardCorpus(scanner)
        candidate = {"print": "english/base-set/4", "name": "Charizard", "set_name": "Base Set",
                     "language": "en", "number": "4/102", "sim": .98}
        data = BytesIO()
        Image.new("RGB", (10, 14)).save(data, "PNG")
        for quality, expected in [("sure", "candidate"), ("printing_unclear", "unresolved"),
                                  ("likely_wrong", "unresolved"), ("back", "unresolved")]:
            scanner.scan.return_value = {"cards": [{"quality": quality, "candidates": [candidate]}]}
            result = model.identify(data.getvalue())
            self.assertEqual(result["status"], expected)
            if quality in {"back", "likely_wrong"}:
                self.assertEqual(result["candidates"], [])
            else:
                self.assertEqual(result["candidates"][0]["printId"], candidate["print"])
        scanner.scan.return_value = {"cards": [{"quality": "sure", "candidates": [candidate],
                                                "language_check": {"suggested": "ja", "switched": False}}]}
        self.assertEqual(model.identify(data.getvalue())["quality"], "language_review")
        self.assertEqual(model.identify(data.getvalue())["status"], "unresolved")
        for cards, why in [([], "no_card"), ([{}, {}], "multiple_cards")]:
            scanner.scan.return_value = {"cards": cards}
            self.assertEqual(model.identify(data.getvalue())["quality"], why)

    def test_paired_read_uses_one_unrestricted_search_and_explicit_printed_evidence(self):
        def row(lang, number="007/100"):
            key = f"{lang}/example"
            return {"print": f"{key}/7", "set": key, "name": "Example", "set_name": "Example set",
                    "language": lang, "number": number, "sim": 0.93, "same_card": "linked", "artwork_group": "art"}

        scanner = Mock()
        model = CardCorpus(scanner)
        data = BytesIO()
        Image.new("RGB", (10, 14)).save(data, "PNG")
        french, english = row("fr"), row("en")
        card = {"quality": "printing_unclear", "candidates": [french], "quad": [[0,0], [9,0], [9,13], [0,13]],
                "number_read": {"votes": 12, "text": "7/100"}, "language_guess": {"language": "en", "confidence": 0.95}}
        scanner.scan.return_value = {"width": 10, "height": 14, "cards": [card]}
        corner = scanner.corner_reader
        corner.marks = {"EN": "en", "FR": "fr"}
        corner.joined_marks = {}
        corner.codes = {"en/example": "ABC EN", "fr/example": "ABC FR"}
        corner.min_votes = 5
        corner.read.return_value = {"votes": 11, "text": "ABC EN"}
        # The optional upstream package is only needed to decode a new physical
        # mark; basic owner service tests must also run without its model wheels.
        marked = Mock(return_value=True)
        with patch.object(model, "_siblings", return_value=[french, english]), \
                patch.dict("sys.modules", {"cardcorpus_scanner.corner": Mock(marked=marked)}):
            baseline, revised = model.identify_pair(data.getvalue())
            scanner.scan.assert_called_once()
            self.assertEqual(scanner.scan.call_args.kwargs["catalogs"], "all")
            self.assertTrue(scanner.scan.call_args.kwargs["fingerprints"])
            self.assertEqual(baseline["candidates"][0]["language"], "fr")
            self.assertEqual(revised["candidates"][0]["language"], "en")
            self.assertEqual(revised["status"], "candidate")
            self.assertEqual([c["language"] for c in revised["candidates"]], ["en", "fr"])
            with patch.dict(os.environ, {"STACKR_CARDCORPUS_PRINT_POLICY": CHALLENGER_VERSION}):
                self.assertEqual(model.identify(data.getvalue()), revised)
            with patch.dict(os.environ, {"STACKR_CARDCORPUS_PRINT_POLICY": REVIEW_VERSION}):
                review = model.identify(data.getvalue())
            self.assertEqual(review["quality"], "language_review")
            self.assertEqual(review["status"], baseline["status"])
            self.assertEqual(review["candidates"], revised["candidates"])
            with patch.dict(os.environ, {"STACKR_CARDCORPUS_PRINT_POLICY": ""}):
                self.assertEqual(model.identify(data.getvalue()), baseline)
            corner.read.return_value = {"votes": 0, "text": ""}
            _, language_only = model.identify_pair(data.getvalue())
            self.assertEqual(language_only["candidates"][0]["language"], "en")
            self.assertEqual(language_only["status"], "unresolved")
            corner.read.return_value = {"votes": 11, "text": "ABC EN"}
            card["language_guess"]["language"] = "fr"
            self.assertEqual(model.identify_pair(data.getvalue())[1], baseline)
            card["number_read"]["text"] = "7/200"
            self.assertEqual(model.identify_pair(data.getvalue())[1], baseline)
            card["number_read"]["text"] = "7/100"
            for printed in [None, "", "No.007"]:
                french["number"] = printed
                self.assertEqual(*model.identify_pair(data.getvalue()))
            self.assertEqual(number_key("TG002/TG030"), "TG002/TG030")

    def test_review_only_keeps_identical_rankings_and_every_strong_baseline(self):
        a, b = {"printId": "a", "similarity": .95}, {"printId": "b", "similarity": .94}
        baseline = {"status": "unresolved", "quality": "printing_unclear", "candidates": [a, b]}
        self.assertIs(review_only_result(baseline, baseline), baseline)
        self.assertIs(review_only_result(baseline, {**baseline, "status": "candidate", "quality": "sure",
                                                    "candidates": [{**a, "similarity": .96}, b]}), baseline)
        revised = {"status": "candidate", "quality": "sure", "candidates": [b, a]}
        self.assertEqual(review_only_result(baseline, revised),
                         {"status": "unresolved", "quality": "language_review", "candidates": [b, a]})
        self.assertIs(review_only_result(revised, baseline), revised)

    def test_offline_provider_stays_behind_owner_service_auth(self):
        env = {"STACKR_CARDCORPUS_DIRECTORY": "/test", "OWNER_SIGLIP_SERVICE_TOKEN": "x" * 32}
        engine = Mock()
        engine.identify.return_value = {"provider": "cardcorpus"}
        with patch.dict(os.environ, env, clear=True), patch.object(CardCorpus, "load", return_value=engine) as load:
            with TestClient(create_app()) as client:
                path = "/v1/owner-recognition/cardcorpus"
                ready_path = path + "/ready"
                self.assertEqual(client.get(ready_path).status_code, 401)
                self.assertEqual(client.post(path, content=b"png").status_code, 401)
                load.assert_not_called()
                headers = {"Authorization": "Bearer " + env["OWNER_SIGLIP_SERVICE_TOKEN"],
                           "Content-Type": "image/png"}
                self.assertEqual(client.get(ready_path, headers=headers).json(), {
                    "status": "ready", "ready": True, "provider": "cardcorpus",
                    "modelRevision": MODEL_REVISION,
                })
                for _ in range(2):
                    self.assertEqual(client.post(path, headers=headers, content=b"png").json(),
                                     {"provider": "cardcorpus"})
                load.assert_called_once_with("/test")
                self.assertEqual(client.post("/v1/owner-recognition/identify",
                                             headers=headers, content=b"png").status_code, 503)
