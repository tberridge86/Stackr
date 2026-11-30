"""Build a prediction-independent label manifest for the pinned physical scan archive."""
import argparse
import csv
import gzip
import hashlib
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

INDEX_SHA256 = "9c3d5c39beb9b0becc6699264874f4b74f5e80f438cdf528f690617215db3188"
METADATA_SHA256 = "b4abe10c628eb621022de643dc4a1dbe372a1fa568ffa78ff3f1fa98ba8b41e4"
PUBLISHED_PILOT = Path(__file__).resolve().parents[2] / "docs/releases/cardcorpus-scan-20261129/results.csv"
FIELDS = ["filename", "cert_id", "side", "catalog", "brand", "subject", "source_number",
          "label_status", "reason", "expected_print_id", "art_family", "split", "source_exposed"]
LANGUAGES = {"JAPANESE": "japanese", "SIMPLIFIED CHINESE": "zh-hans",
             "TRADITIONAL CHINESE": "zh-hant", "GERMAN": "german", "FRENCH": "french",
             "ITALIAN": "italian", "SPANISH": "spanish", "ENGLISH": "english",
             "KOREAN": "korean", "PORTUGUESE": "portuguese", "INDONESIAN": "indonesian",
             "THAI": "thai", "POLISH": "polish", "DUTCH": "dutch", "RUSSIAN": "russian"}
# Explicit catalogue crosswalks for grader labels that differ from the actual set name.
# All lookup paths still require the language, collector number and subject to agree.
SET_ALIASES = {
    "english": {"GAME": "base-set", "ROCKET": "team-rocket", "GAME BASE II": "base-set-2",
                "GAME MOVIE": "wizards-black-star-promos", "PROMO BLACK STAR": "wizards-black-star-promos",
                "BEST OF GAME PROMO": "best-of-game", "EXPEDITION": "expedition-base-set",
                "151": "scarlet-violet-151", "SV BLACK STAR PROMO": "sv-black-star-promos",
                "SWSH BLACK STAR PROMO": "swsh-black-star-promos", "SM BLACK STAR PROMO": "sm-black-star-promos",
                "XY BLACK STAR PROMO": "xy-black-star-promos", "SCARLET & VIOLET": "scarlet-violet", "GO": "pokemon-go", "PLATINUM ARCEUS": "arceus",
                "CELEBRATIONS CLASSIC COLLECTION": "celebrations", "SOUTHERN ISLANDS PROMO": "southern-islands",
                "XY GENERATIONS RADIANT COLLECTION": "generations",
                "CLC-TRADING CARD GAME CLASSIC CHARIZARD & HO-OH EX DECK": "pokemon-tcg-classic-charizard",
                "CLB-TRADING CARD GAME CLASSIC BLASTOISE & SUICUNE EX DECK": "pokemon-tcg-classic-blastoise"},
    "japanese": {"ROCKET": "rocket-gang", "FOSSIL": "mystery-of-the-fossils",
                 "BASIC": "expansion-pack-base-set", "JUNGLE": "pokemon-jungle",
                 "EXPEDITION": "expedition-expansion", "NEO": "gold-silver-to-a-new-world-neo-genesis",
                 "GYM 2": "challenge-from-the-darkness-gym-challenge", "VS": "pokemon-vs",
                 "NEO 2": "crossing-the-ruins-neo-discovery", "NEO 3": "awakening-legends-neo-revelation",
                 "NEO 4": "darkness-and-to-light-neo-destiny",
                 "CLL-TRADING CARD GAME CLASSIC CHARIZARD & HO-OH EX DECK": "pokemon-tcg-classic-charizard",
                 "CLK-TRADING CARD GAME CLASSIC BLASTOISE & SUICUNE EX DECK": "pokemon-tcg-classic-blastoise",
                 "CLF-TRADING CARD GAME CLASSIC VENUSAUR & LUGIA EX DECK": "pokemon-tcg-classic-venusaur",
                 "SV PROMO": "scarlet-violet-promos", "SV-P PROMO": "scarlet-violet-promos",
                 "S PROMO": "sword-shield-promos", "SM PROMO": "sun-moon-promos", "XY PROMO": "xy-promos",
                 "TAG TEAM GX ALL STARS": "tag-all-stars", "TRANSFORMATION MASK": "mask-of-change",
                 "POKEMON 151": "pokemon-card-151", "TERASTAL FEST EX": "terastal-festival-ex",
                 "ULTRA SHINY GX": "gx-ultra-shiny"},
    "german": {"151": "scarlet-violet-151"},
    "zh-hans": {"POLYCHROMATIC GATHERING: FRIEND": "nine-colours-gathering-friend",
                "LILLIE GIFT BOX": "lillie-s-support-box"},
}
NON_TCG = re.compile(r"\b(?:TOPPS|TOPSUN|CARDDASS|SEALDASS|BANDAI ANIME|PLAYING CARDS|BATTRIO|"
                     r"YU-GI-OH|PANINI|DRAGON BALL|UPPER DECK|ONE PIECE|FLEER|MARVEL|GARBAGE PAIL KIDS)\b")
# A foreign-market label without a particular script/market is ambiguous.
AMBIGUOUS_MARKET = re.compile(r"^(?:CHINESE|LATIN AMERICAN|ASIAN|HONG KONG|TAIWANESE)\b")
ERA = re.compile(r"^(?:SWORD (?:&|AND) SHIELD|SUN (?:&|AND) MOON|BLACK (?:&|AND) WHITE|XY) ")
# Limit removal to actual grader set-code prefixes. Retain set-name punctuation until the lookup.
CODE_PREFIX = re.compile(r"^(?:[A-Z0-9.]+ (?:EN|DE|FR|IT|ES|C)|(?:SV|S|SM)\d[A-Z0-9.]*)-")
SUFFIX = re.compile(r" (?:1ST EDITION|FIRST EDITION|UNLIMITED)$")
SUBJECT_ALIASES = {
    "PIKACHU/GREY FELT HAT": "Pikachu with Grey Felt Hat",
    "ORGN.FRM.PALKIA VSTAR": "Origin Forme Palkia VSTAR",
    "ORGN.FRM.DIALGA VSTAR": "Origin Forme Dialga VSTAR",
    "MLTRS/ZPDS/ARTCN.GX": "Moltres & Zapdos & Articuno-GX",
}


def normalized(text):
    text = unicodedata.normalize("NFKD", text).casefold().replace("δ", "delta")
    return "".join(ch for ch in text if ch.isalnum())


def normalized_subject(text):
    value = text.upper().strip().removeprefix("FA/")
    value = re.sub(r"[- ](?:REV\.? ?FOIL|REVERSE HOLO|HOLOFOIL|HOLO)$", "", value)
    value = SUBJECT_ALIASES.get(value, value)
    # Delta Species cards may carry a trailing delta symbol which the grader omits.
    return normalized(value.rstrip(" δΔ"))


def collector_key(value):
    token = re.sub(r"^NO\.?\s*", "", value.strip().upper())
    token = re.sub(r"(?<![0-9])0+(?=[0-9])", "", token)
    return token


def source_set(brand):
    if NON_TCG.search(brand):
        return "outside", []
    if not brand.startswith("POKEMON "):
        return "unknown", []
    title = SUFFIX.sub("", brand[8:].upper())
    if AMBIGUOUS_MARKET.match(title):
        return "unknown", []
    lang = "english"
    for prefix, catalogue in LANGUAGES.items():
        if title == prefix or title.startswith(prefix+" "):
            lang, title = catalogue, title[len(prefix):].strip()
            break
    title = CODE_PREFIX.sub("", title)
    plain = ERA.sub("", title)
    choices = [title, plain]
    for name in choices.copy():
        redirect = SET_ALIASES.get(lang, {}).get(name)
        if redirect:
            choices.append(redirect)
    return lang, [normalized(s) for s in choices if s]


class Families:
    """Connected components of all linked prints, pictures, artwork and translations."""
    def __init__(self):
        self.parents = {}

    def find(self, key):
        value = self.parents.setdefault(key, key)
        while value != self.parents[value]:
            self.parents[value] = self.parents[self.parents[value]]
            value = self.parents[value]
        self.parents[key] = value
        return value

    def link(self, a, b):
        first, second = sorted((self.find(a), self.find(b)))
        self.parents[second] = first


class Reference:
    def __init__(self, records):
        self.numbers = defaultdict(set)
        self.names = defaultdict(set)
        self.sets = defaultdict(set)
        self.families = Families()
        self.with_family = set()
        for r in records:
            if r.get("kind") not in {"card", "variant"}:
                continue
            sid = r["set"]
            print_id = sid+"/"+r["card"]
            lang, slug = sid.split("/", 1)
            for s in (slug, r.get("set_name") or ""):
                if s:
                    self.sets[lang, normalized(s)].add(sid)
            if r.get("number"):
                number = collector_key(r["number"])
                self.numbers[sid, number].add(print_id)
                self.numbers[sid, number.split("/")[0]].add(print_id)
            if r.get("name"):
                self.names[print_id].add(normalized_subject(r["name"]))
            for key in ("artwork_group", "same_card", "picture"):
                if r.get(key):
                    self.families.link("print:"+print_id, key+":"+r[key])
                    if key != "picture":
                        self.with_family.add(print_id)

    def family(self, print_id):
        if print_id in self.with_family:
            return self.families.find("print:"+print_id)
        return ""

    def identify_label(self, r):
        lang, set_keys = source_set(r["brand"])
        number = collector_key(r["card_number"])
        sid_set = set().union(*(self.sets.get((lang, key), ()) for key in set_keys))
        if lang == "outside":
            return lang, "outside", "non_tcg_brand", ""
        if not r["brand"] or not r["subject"] or not number:
            return lang, "unmapped", "missing_source_fields", ""
        if len(sid_set) != 1:
            return lang, "unmapped", "ambiguous_set" if sid_set else "unknown_set", ""
        sid = next(iter(sid_set))
        if sid == "english/swsh-black-star-promos" and number.isdecimal():
            number = "SWSH" + number
        choices = self.numbers.get((sid, number), ())
        if not choices:
            return lang, "unmapped", "unknown_collector_number", ""
        name = normalized_subject(r["subject"])
        ids = [p for p in choices if name and name in self.names[p]]
        if len(ids) == 1:
            return lang, "mapped", "set_number_subject", ids[0]
        return lang, "unmapped", "ambiguous_print" if ids else "subject_conflict", ""


def assignment(group, exposed):
    if group in exposed:
        return "development"
    # Hash the linked identity rather than any image, certification number or prediction.
    bucket = int(hashlib.sha256(("stackr-cardcorpus-v1/"+group).encode()).hexdigest()[:16], 16)
    return "protected" if bucket % 5 == 0 else "development"


def sha256(path):
    with path.open("rb") as fh:
        return hashlib.file_digest(fh, "sha256").hexdigest()


def create(args):
    if sha256(args.index) != INDEX_SHA256 or sha256(args.metadata) != METADATA_SHA256:
        raise ValueError("Input hash differs from the pinned archive metadata or CardCorpus index.")
    with gzip.open(args.index, "rt", encoding="utf-8") as fh:
        db = Reference(json.loads(line) for line in fh)
    exposed_families, exposed_certs = set(), set()
    for path in [PUBLISHED_PILOT, *args.exposed]:
        with path.open(encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh)
            if not set(reader.fieldnames or ()) & {"expected_print_id", "expected_id", "cert_id", "filename", "source", "scan_source_file"}:
                raise ValueError("Exposure CSV lacks print or source identifiers: "+str(path))
            for row in reader:
                print_id = row.get("expected_print_id") or row.get("expected_id")
                if print_id:
                    family = db.family(print_id)
                    if not family:
                        raise ValueError("Previously exposed print missing from the pinned index: "+print_id)
                    exposed_families.add(family)
                filename = row.get("scan_source_file") or row.get("source") or row.get("filename") or ""
                if row.get("cert_id") or filename:
                    exposed_certs.add(row.get("cert_id") or filename.split("_")[0])
    with args.metadata.open(encoding="utf-8-sig", newline="") as fh:
        rows = list(csv.DictReader(fh))
    result, cert_labels = [], {}
    for r in rows:
        match = re.fullmatch(r"(\d+)_(front|back)\.jpg", r["filename"])
        if not match or match[1] != r["cert_id"]:
            raise ValueError("Invalid input file/certification pair: "+r["filename"])
        lang, status, reason, print_id = db.identify_label(r)
        group = db.family(print_id)
        if status == "outside":
            group = "outside:"+normalized(r["brand"])+"|"+collector_key(r["card_number"])+"|"+normalized_subject(r["subject"])
        if r["cert_id"] in exposed_certs and group:
            exposed_families.add(group)
        key = (status, print_id, group)
        previous = cert_labels.setdefault(r["cert_id"], key)
        if previous != key:
            raise ValueError("Inconsistent metadata across card sides: "+r["cert_id"])
        result.append(dict(filename=r["filename"], cert_id=r["cert_id"], side=match[2], catalog=lang, brand=r["brand"],
                           subject=r["subject"], source_number=r["card_number"], label_status=status, reason=reason,
                           expected_print_id=print_id, art_family=group, split="", source_exposed=r["cert_id"] in exposed_certs))
    if len(result) != 52092 or len({r["filename"] for r in result}) != len(result) or len(cert_labels) != 26046:
        raise ValueError("Unexpected archive manifest size or repeated source filename")
    for r in result:
        r["split"] = assignment(r["art_family"], exposed_families) if r["art_family"] else "unscored"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(result)
    print(dict(Counter((r["label_status"], r["split"]) for r in result if r["side"] == "front")))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--metadata", type=Path, required=True)
    p.add_argument("--index", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--exposed", type=Path, action="append", default=[])
    create(p.parse_args())
