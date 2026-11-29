"""Single-card review against the versioned CardCorpus reference index."""
from __future__ import annotations

import hashlib
import math
from pathlib import Path

MODEL_REVISION = "7023a525f30e7f5c09a7d0f74a0aeabc3a0167be"
MANIFEST_SHA256 = "1027e930313a470ed4c5e5de9872af243f70adaaa3897f29c670083a52170d7c"


def verify_snapshot(directory: Path):
    manifest = (directory / "SHA256SUMS").read_bytes()
    if hashlib.sha256(manifest).hexdigest() != MANIFEST_SHA256:
        raise ValueError("Unexpected CardCorpus snapshot manifest")
    for line in manifest.decode("ascii").splitlines():
        digest, filename = line.split(maxsplit=1)
        if filename == "pipeline.json" or filename.startswith(("index/", "models/")):
            with (directory / filename).open("rb") as file:
                if hashlib.file_digest(file, "sha256").hexdigest() != digest:
                    raise ValueError(f"Unexpected CardCorpus snapshot file: {filename}")


class CardCorpus:
    def __init__(self, scanner):
        self.scanner = scanner

    @classmethod
    def load(cls, directory: str):
        import onnxruntime
        onnxruntime.disable_telemetry_events()
        from cardcorpus_scanner import Scanner
        import cv2
        import torch

        verify_snapshot(Path(directory))
        torch.set_num_threads(4)
        cv2.setNumThreads(1)
        # All reference fingerprints are local. Do not fetch images at scan time.
        scanner = Scanner(directory, device="cpu", runtime="torch", verifier=False, mirror=None)
        return cls(scanner)

    def identify(self, data: bytes):
        from .owner_siglip import decode_card_image

        image = decode_card_image(data)
        detected = self.scanner.scan(image, catalogs="all", rules={"language_check_switch": True})["cards"]
        response = {"provider": "cardcorpus", "modelRevision": MODEL_REVISION,
                    "status": "unresolved", "quality": "no_card", "candidates": []}
        if len(detected) != 1:
            if detected:
                response["quality"] = "multiple_cards"
            return response
        card = detected[0]
        quality = card["quality"]
        response["quality"] = quality
        if quality not in ("sure", "printing_unclear", "unsure"):
            return response
        for candidate in card["candidates"][:5]:
            if not candidate.get("print") or not math.isfinite(candidate["sim"]):
                continue
            response["candidates"].append({
                "printId": candidate["print"], "name": candidate.get("name") or "",
                "setName": candidate.get("set_name") or "", "number": candidate.get("number") or "",
                "language": candidate.get("language") or "", "similarity": candidate["sim"],
            })
        # Upstream grades the visual pick before checking the printing language.
        # A switched or contradicted print still needs manual comparison.
        if card.get("language_check"):
            response["quality"] = "language_review"
        elif quality == "sure" and response["candidates"]:
            response["status"] = "candidate"
        return response
