"""Single-card review against the versioned CardCorpus reference index."""
from __future__ import annotations

import hashlib
import math
import os
import re
from pathlib import Path

MODEL_REVISION = "7023a525f30e7f5c09a7d0f74a0aeabc3a0167be"
CHALLENGER_VERSION = "linked-print-evidence-v1"
REVIEW_VERSION = "linked-print-review-v1"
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
        self._group_rows = None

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

    def _scan(self, data: bytes, *, fingerprints: bool):
        from .owner_siglip import decode_card_image

        image = decode_card_image(data)
        raw = self.scanner.scan(image, catalogs="all", fingerprints=fingerprints,
                                rules={"language_check_switch": True})
        return image, raw

    def identify(self, data: bytes):
        policy = os.environ.get("STACKR_CARDCORPUS_PRINT_POLICY")
        if policy in (CHALLENGER_VERSION, REVIEW_VERSION):
            baseline, candidate = self.identify_pair(data)
            return review_only_result(baseline, candidate) if policy == REVIEW_VERSION else candidate
        _, raw = self._scan(data, fingerprints=False)
        return self._baseline(raw["cards"])

    def identify_pair(self, data: bytes):
        """Frozen PR 471 and the challenger, from one unconstrained visual search."""
        image, raw = self._scan(data, fingerprints=True)
        baseline = self._baseline(raw["cards"])
        if baseline["status"] != "unresolved" or not baseline["candidates"]:
            return baseline, baseline
        return baseline, self._review_translation(image, raw, baseline)

    @staticmethod
    def _baseline(detected):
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
            response["candidates"].append(public_candidate(candidate))
        # Upstream grades the visual pick before checking the printing language.
        # A switched or contradicted print still needs manual comparison.
        if card.get("language_check"):
            response["quality"] = "language_review"
        elif quality == "sure" and response["candidates"]:
            response["status"] = "candidate"
        return response

    def _siblings(self, card):
        # A given painting can recur in unrelated sets. Restrict expansion to the
        # catalogue's translation links and score sibling photos with the one
        # already-computed scan fingerprint. Several photos can depict a print.
        top = card["candidates"][0]
        group = top.get("same_card")
        if self._group_rows is None:
            by_group = {}
            for i, handle in enumerate(self.scanner.index.handles):
                canonical = self.scanner.stand_in.get(handle, handle)
                row = self.scanner.cards.get(canonical, {})
                if row.get("print") and row.get("same_card"):
                    by_group.setdefault(row["same_card"], []).append((i, canonical))
            self._group_rows = by_group
        linked = self._group_rows.get(group, [])
        if len(linked) < 2:
            return []
        indexes, handles = zip(*linked)
        scores = self.scanner.matrix[list(indexes)] @ card["fingerprint"]
        by_print = {}
        for handle, sim in zip(handles, scores.tolist()):
            c = self.scanner.candidate(handle, sim)
            if (top.get("artwork_group") and c.get("artwork_group") != top["artwork_group"]
                    or not math.isfinite(sim) or sim < max(0.80, top["sim"] - 0.03)):
                continue
            previous = by_print.get(c["print"])
            if previous is None or sim > previous["sim"]:
                by_print[c["print"]] = c
        return list(by_print.values())

    def _review_translation(self, image, raw, baseline):
        card = raw["cards"][0]
        top = card["candidates"][0]
        number = card.get("number_read") or {}
        printed = number_key(number.get("text"))
        if (not top.get("print") or not top.get("same_card") or not number_key(top.get("number")) or top["sim"] < 0.80
                or not printed or number.get("votes", 0) < 10):
            return baseline
        siblings = self._siblings(card)
        if len({c.get("language") for c in siblings}) < 2:
            return baseline
        eligible = [c for c in siblings if number_key(c.get("number")) == printed]
        if not eligible:
            return baseline
        # Read the visible set-code + language mark, using the same pinned small
        # corner reader as upstream. Older cards and some languages have no mark.
        reader = self.scanner.corner_reader
        mark = None
        if reader and any(c.get("set") in reader.codes for c in eligible):
            read = (card.get("language") or {}).get("corner")
            if not read:
                quad = [[x * image.width / raw["width"], y * image.height / raw["height"]] for x, y in card["quad"]]
                read = reader.read(self.scanner.hires(image, quad))
            if (read or {}).get("votes", 0) >= reader.min_votes:
                from cardcorpus_scanner.corner import marked
                text = read.get("text") or ""
                if marked(text, reader.marks, reader.joined_marks):
                    mark = text
        return choose_translation(card, baseline, eligible, mark, reader.codes if reader else {})


def review_only_result(baseline, candidate):
    """Reorder review suggestions while preserving every baseline acceptance decision."""
    if baseline["status"] != "unresolved":
        return baseline
    original = [c["printId"] for c in baseline["candidates"]]
    revised = [c["printId"] for c in candidate["candidates"]]
    if original == revised:
        return baseline
    return {**baseline, "quality": "language_review", "candidates": candidate["candidates"]}


def number_key(value):
    """Normalise leading zeroes on fractions, preserving promo prefixes and suffixes."""
    if not isinstance(value, str):
        return ""
    value = "".join(value.upper().split())
    # Vintage Japanese unnumbered cards sometimes show a Pokédex number.
    if value.startswith("NO.") or not re.search(r"[0-9]", value):
        return ""
    fraction = re.fullmatch(r"(\d{1,3})/(\d{1,3})", value)
    return f"{int(fraction[1])}/{int(fraction[2])}" if fraction else value


def public_candidate(candidate):
    return {"printId": candidate["print"], "name": candidate.get("name") or "",
            "setName": candidate.get("set_name") or "", "number": candidate.get("number") or "",
            "language": candidate.get("language") or "", "similarity": candidate["sim"]}


def choose_translation(card, baseline, eligible, mark, codes):
    # A printed code is stronger than a language-only guess. It must select a
    # unique print in the linked group, agree with the independently read number
    # and have no high-confidence script disagreement.
    guess = card.get("language_guess") or {}
    confident_language = guess.get("language") if guess.get("confidence", 0) >= 0.90 else None
    if mark:
        choices = [c for c in eligible if codes.get(c["set"]) == mark]
        if len(choices) != 1:
            return baseline
        best = choices[0]
        if (confident_language and confident_language != best["language"]
                and {confident_language, best["language"]} != {"es", "es-419"}):
            return baseline
    else:
        # The classifier has a single Spanish class and cannot disambiguate its
        # regional printings. Require a printed regional mark for those.
        if not confident_language or confident_language in {"es", "es-419"}:
            return baseline
        choices = [c for c in eligible if c["language"] == confident_language]
        if len(choices) != 1:
            return baseline
        best = choices[0]
    status = "candidate" if mark and best["sim"] >= 0.88 else "unresolved"
    # A language-only correction is offered for manual review. Never promote
    # a choice to 'sure' based on a shared illustration.
    seen = {best["print"]}
    ordered = [public_candidate(best)]
    for c in baseline["candidates"]:
        if c["printId"] not in seen:
            ordered.append(c)
            seen.add(c["printId"])
    return {**baseline, "status": status, "quality": "sure" if status == "candidate" else "language_review",
            "candidates": ordered[:5]}
