import os
import unittest
from io import BytesIO
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from PIL import Image

from app.cardcorpus import CardCorpus, MODEL_REVISION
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
