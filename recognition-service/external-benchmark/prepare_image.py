"""Uniform primary-frame PNG export for a separately reported format test.

The original-input failures remain a separate result. This never crops using
card labels or changes the original source files or recognition policy.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
from io import BytesIO
import json
from pathlib import Path

from PIL import Image, ImageOps, __version__ as pillow_version


def digest(data):
    return hashlib.sha256(data).hexdigest()


def run(args):
    labels = json.loads(args.labels.read_text())
    args.images_output.mkdir(parents=True, exist_ok=False)
    args.evidence_output.mkdir(parents=True, exist_ok=False)
    roster, prepared_labels, transforms = [], [], []
    for label in labels:
        source = (args.images / (label['sha256'] + '.image')).read_bytes()
        if digest(source) != label['sha256']:
            raise ValueError('Source image changed: ' + label['id'])
        with Image.open(BytesIO(source)) as image:
            image.seek(0)
            record = {
                'id': label['id'], 'source_sha256': label['sha256'],
                'source_format': image.format, 'source_frames': image.n_frames,
                'source_size': list(image.size), 'exif_orientation': image.getexif().get(274),
                'selected_frame': 0,
            }
            prepared = ImageOps.exif_transpose(image).convert('RGB')
            output = BytesIO()
            prepared.save(output, 'PNG', compress_level=1)
            payload = output.getvalue()
            record.update(prepared_format='PNG', prepared_size=list(prepared.size),
                          prepared_sha256=digest(payload), prepared_bytes=len(payload))
        (args.images_output / (record['prepared_sha256'] + '.image')).write_bytes(payload)
        roster.append({'id': label['id'], 'sha256': record['prepared_sha256']})
        prepared_labels.append({**label, 'source_sha256': label['sha256'],
                                'sha256': record['prepared_sha256'],
                                'original_image_used_for_inference': False,
                                'input_transform': 'primary-frame-exif-rgb-lossless-png-original-size'})
        transforms.append(record)
    for name, data in [('inference-roster.json', roster), ('labels.json', prepared_labels)]:
        (args.evidence_output / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
    manifest = {
        'prepared_at_utc': datetime.now(timezone.utc).isoformat(),
        'method': 'All images: primary frame0, EXIF orientation applied, RGB, lossless PNG at original oriented dimensions. No resize, card crop, additional JPEG loss or label-dependent transformation. Existing mobile_import runs afterward unchanged.',
        'scope': 'Secondary normalization experiment; does not replace raw-input failures or establish actual app export behavior.',
        'script_sha256': digest(Path(__file__).read_bytes()),
        'original_labels_sha256': digest(args.labels.read_bytes()),
        'pillow_version': pillow_version,
        'images': len(transforms),
        'source_format_counts': dict(Counter(r['source_format'] for r in transforms)),
        'source_frame_count_counts': dict(Counter(str(r['source_frames']) for r in transforms)),
        'records': transforms,
    }
    (args.evidence_output / 'normalization.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(json.dumps({k: v for k, v in manifest.items() if k != 'records'}, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('labels', 'images', 'images-output', 'evidence-output'):
        parser.add_argument('--' + name, type=Path, required=True)
    run(parser.parse_args())
