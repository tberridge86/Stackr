"""Single-card review against the versioned CardCorpus reference index."""
from __future__ import annotations

import hashlib
from io import BytesIO
import math
import os
import re
from pathlib import Path
import subprocess

MODEL_REVISION = "7023a525f30e7f5c09a7d0f74a0aeabc3a0167be"
CHALLENGER_VERSION = "linked-print-evidence-v1"
REVIEW_VERSION = "linked-print-review-v1"
RANK_VERSION = "text-review-rank-v2"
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
        if policy == RANK_VERSION:
            _, previous, evidence = self.identify_rank_context(data)
            return rank_review_candidates(previous, evidence)
        if policy in (CHALLENGER_VERSION, REVIEW_VERSION):
            baseline, candidate = self.identify_pair(data)
            return review_only_result(baseline, candidate) if policy == REVIEW_VERSION else candidate
        _, raw = self._scan(data, fingerprints=False)
        return self._baseline(raw["cards"])

    def identify_pair(self, data: bytes):
        """Frozen PR 471 and the challenger, from one unconstrained visual search."""
        image, raw = self._scan(data, fingerprints=True)
        return self._pair_from_scan(image, raw)

    def _pair_from_scan(self, image, raw):
        baseline = self._baseline(raw["cards"])
        if baseline["status"] != "unresolved" or not baseline["candidates"]:
            return baseline, baseline
        return baseline, self._review_translation(image, raw, baseline)

    def identify_rank_context(self, data: bytes):
        """Compute reusable rank evidence and both earlier responses with one visual search."""
        image, raw = self._scan(data, fingerprints=True)
        baseline, previous = self._pair_from_scan(image, raw)
        return baseline, previous, self.rank_context_from_scan(image, raw, previous)

    def rank_context_from_scan(self, image, raw, previous):
        """Only the oriented card, its retrieved printings and pixel readers enter the ranker."""
        candidates = previous["candidates"]
        if previous["status"] != "unresolved" or len(candidates) < 2 or len(raw["cards"]) != 1:
            return {}
        card = raw["cards"][0]
        retrieved = card["candidates"]
        if not retrieved or candidates[0]["printId"] != retrieved[0].get("print"):
            return {}  # A v1 correction already replaced the visual winner.
        top = retrieved[0]
        if not top.get("artwork_group") or not top.get("same_card"):
            return {}
        linked = {c["print"] for c in retrieved if c.get("print") and
                  c.get("artwork_group") == top["artwork_group"] and c.get("same_card") == top["same_card"]}
        if sum(c["printId"] in linked for c in candidates) < 2:
            return {}
        quad = [[x * image.width / raw["width"], y * image.height / raw["height"]] for x, y in card["quad"]]
        crop = self.scanner.hires(image, quad)
        hits, ocr = read_rules_words(crop)
        return {"ranked_prints": [c["printId"] for c in candidates], "linked_prints": sorted(linked),
                "language_guess": card.get("language_guess") or {}, "number_read": card.get("number_read") or {},
                "word_hits": hits, "ocr": ocr}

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


def read_rules_words(crop):
    """Read the rules box inside the card, excluding the slab, foot and name bar."""
    from cardcorpus_scanner.language import FUNCTION_WORDS, TEXT

    x, y, width, height = TEXT
    box = (round(crop.width * x), round(crop.height * y),
           round(crop.width * (x + width)), round(crop.height * (y + height)))
    image = BytesIO()
    crop.crop(box).convert("L").save(image, format="PNG")
    # The eng pack provides a Latin alphabet. Disable dictionaries so the English
    # word lists from Tesseract cannot decide which printing to select.
    command = ["tesseract", "stdin", "stdout", "-l", "eng", "--psm", "6",
               "-c", "load_system_dawg=0", "-c", "load_freq_dawg=0", "tsv"]
    try:
        run = subprocess.run(command, input=image.getvalue(), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             timeout=5, check=True, env={**os.environ, "OMP_THREAD_LIMIT": "1"})
    except (OSError, subprocess.SubprocessError):
        return {}, "unavailable"
    words = set()
    for line in run.stdout.decode("utf-8", errors="replace").splitlines()[1:]:
        fields = line.split("\t", 11)
        if len(fields) == 12 and fields[0] == "5" and float(fields[10]) >= 60:
            words.update(re.findall(r"[^\W\d_]+(?:'[^\W\d_]+)?", fields[11].lower().replace("’", "'")))
    # Card names, brand names and repeated tokens do not constitute language evidence.
    words = {w for w in words if len(w) >= 3 and w not in {"pokemon", "pokémon"}}
    return {lang: sorted(words & vocabulary) for lang, vocabulary in FUNCTION_WORDS.items()
            if words & vocabulary}, "read"


def rules_language(hits):
    """Require independently readable vocabulary that distinguishes one of all supported languages."""
    by_language = {lang: set(words) for lang, words in hits.items()}
    ranked = sorted(by_language, key=lambda lang: len(by_language[lang]), reverse=True)
    if not ranked:
        return None
    best = by_language[ranked[0]]
    others = [by_language[lang] for lang in ranked[1:]]
    if len(best) >= 3 and len(best.difference(*others)) >= 2 and len(best) >= 2 * max(map(len, others), default=0):
        return ranked[0]
    return None


def rank_review_candidates(previous, evidence):
    """Reorder existing suggestions only when independently read text distinguishes one print."""
    candidates = previous["candidates"]
    if (previous["status"] != "unresolved" or len(candidates) < 2
            or evidence.get("ranked_prints") != [c["printId"] for c in candidates]):
        return previous
    top = candidates[0]
    linked = set(evidence["linked_prints"])
    near = [c for c in candidates if c["printId"] in linked and c["similarity"] >= top["similarity"] - 0.04]
    guess = evidence["language_guess"]
    number = evidence["number_read"]
    printed = number_key(number.get("text")) if number.get("votes", 0) >= 10 else ""
    language = rules_language(evidence["word_hits"])
    if language:
        if guess.get("confidence", 0) >= 0.90 and guess["language"] != language:
            return previous
    elif (printed and "/" in printed and printed != number_key(top["number"])
          and guess.get("confidence", 0) >= 0.97):
        # A trustworthy different collector fraction plus agreement from the
        # image language classifier can distinguish re-numbered regional cards.
        language = guess["language"]
    else:
        return previous
    if language in {"es", "es-419"}:
        return previous  # Neither reader distinguishes Spanish regions.
    # A reliable collector reading vetoes an incompatible translation. Without
    # a number read, the two printings must already agree on a non-empty number.
    required_number = printed or number_key(top["number"])
    eligible = [c for c in near if c["language"] == language and number_key(c["number"]) == required_number]
    if not required_number or len(eligible) != 1 or eligible[0]["printId"] == top["printId"]:
        return previous
    best = eligible[0]
    return {**previous, "quality": "language_review",
            "candidates": [best, *(c for c in candidates if c["printId"] != best["printId"])]}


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
