"""Score a directory of independent front scans through the owner recognition service."""

import argparse
import csv
import hashlib
from io import BytesIO
from pathlib import Path

import httpx
import os
from PIL import Image, ImageOps


def run(args):
    # Use the app's owner endpoint. Never forward an owner token on an HTTP redirect.
    url = httpx.URL(args.api_origin)
    if (url.scheme != "https" and not (url.scheme == "http" and url.host in {"127.0.0.1", "localhost"})) or url.userinfo or url.path != "/" or url.query or url.fragment:
        raise ValueError("Supply the HTTPS origin of your Stackr owner API, or a local test origin.")
    token = os.environ["STACKR_OWNER_ACCESS_TOKEN"]
    fields = ["source", "sha256", "expected_print_id", "status", "quality", "top_print_id", "exact", "http"]
    with args.labels.open(encoding="utf-8-sig", newline="") as labels, args.output.open("x", encoding="utf-8", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=fields)
        writer.writeheader()
        with httpx.Client(base_url=url, follow_redirects=False, timeout=90) as client:
            for row in csv.DictReader(labels):
                name = row["source"]
                if Path(name).name != name:
                    raise ValueError("Expected an image filename")
                data = (args.images / name).read_bytes()
                digest = hashlib.sha256(data).hexdigest()
                if row.get("sha256") and row["sha256"] != digest:
                    raise ValueError(f"Source scan hash changed: {name}")
                with Image.open(BytesIO(data)) as image:
                    image = ImageOps.exif_transpose(image).convert("RGB")
                    image.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
                    jpeg = BytesIO()
                    image.save(jpeg, format="JPEG", quality=90)
                response = client.post("/api/owner-recognition/cardcorpus", content=jpeg.getvalue(),
                                       headers={"Authorization": f"Bearer {token}", "Content-Type": "image/jpeg"})
                if response.status_code in {401, 403}:
                    raise RuntimeError("Owner authentication failed")
                result = response.json() if response.status_code == 200 else {}
                top = next(iter(result.get("candidates", [])), {}).get("printId", "")
                expected = row["expected_print_id"]
                writer.writerow(dict(source=name, sha256=digest, expected_print_id=expected,
                                     status=result.get("status", "request_error"), quality=result.get("quality", ""),
                                     top_print_id=top, exact=int(top == expected) if expected else "",
                                     http=response.status_code))
                target.flush()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-origin", required=True)
    parser.add_argument("--labels", required=True, type=Path, help="CSV with source, expected_print_id and optional sha256")
    parser.add_argument("--images", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    run(parser.parse_args())
