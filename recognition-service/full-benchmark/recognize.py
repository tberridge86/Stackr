"""Run both Stackr policies on image pixels. Source labels are never loaded here."""
import argparse
import hashlib
from io import BytesIO
import json
from pathlib import Path
import sys
import tarfile
import time

from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.cardcorpus import CardCorpus, MODEL_REVISION, CHALLENGER_VERSION


def mobile_import(data):
    from app.owner_siglip import decode_card_image
    image = decode_card_image(data)
    image.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
    output = BytesIO()
    image.save(output, "JPEG", quality=90)
    return output.getvalue()


def run(args):
    started = time.monotonic()
    model = CardCorpus.load(str(args.weights))
    names = []
    seen = set()
    errors = 0
    with tarfile.open(args.archive, "r:") as archive, args.output.open("x", encoding="utf-8") as out:
        for member in archive:
            if not member.isfile() or not member.name.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
                continue
            name = member.name
            if name in seen or member.size > 25_000_000:
                raise ValueError(f"Invalid archive record: {name}")
            seen.add(name)
            names.append(name)
            image = archive.extractfile(member).read()
            row = {"filename": name, "sha256": hashlib.sha256(image).hexdigest()}
            try:
                # No filename, language, source pair, expected set, or labels passed to the model.
                baseline, candidate = model.identify_pair(mobile_import(image))
                row.update(baseline=baseline, candidate=candidate)
            except Exception as exc:
                errors += 1
                row.update(baseline=None, candidate=None, error=type(exc).__name__)
                if errors <= 3:
                    import traceback
                    traceback.print_exc()
            out.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
            if len(names) % 50 == 0:
                out.flush()
                print(f"{len(names)} images processed, {errors} errors", flush=True)
            if errors >= 5 and errors > len(names) / 4:
                raise RuntimeError("Repeated image-processing failure")
    if args.parts:
        piece = next(r for r in json.loads(args.parts.read_text())
                     if r["shard"] == args.shard and r["part"] == args.part)
        signature = hashlib.sha256("\n".join(names).encode()).hexdigest()
        if len(names) != piece["files"] or signature != piece["names_sha256"]:
            raise ValueError("Source image roster mismatch")
    print(json.dumps({"modelRevision": MODEL_REVISION, "candidateVersion": CHALLENGER_VERSION,
                      "images": len(names), "errors": errors, "seconds": round(time.monotonic() - started, 2)}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--weights", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--parts", type=Path)
    parser.add_argument("--shard", type=int)
    parser.add_argument("--part", type=int)
    run(parser.parse_args())
