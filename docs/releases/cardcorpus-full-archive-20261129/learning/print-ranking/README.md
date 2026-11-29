# Verified print-ranking development replay

The rules-text ranking experiment corrected 15 first suggestions across the 988
selected development images and lost none of the 895 previously correct first
suggestions. Twelve corrections belong to the fixed 970-case regression pack;
three belong to additional development targets. The scanner default remains the
baseline. This measurement does not establish held-out, live-app or Ricoh accuracy.

## Measured comparison

[GitHub run 46316278060](https://github.com/tberridge86/Stackr/actions/runs/46316278060)
completed successfully on 29 November 2026 at source
`0f504812a41d61685bfba23db90ec9a563aaa006`. All 12 image-processing parts and the
comparison job completed. The same image pixels were processed by the previous
`linked-print-evidence-v1` policy and the opt-in `text-review-rank-v2` policy,
using the frozen model revision
`7023a525f30e7f5c09a7d0f74a0aeabc3a0167be`.

| Development cohort | Images | Previous exact first | Updated exact first | Corrected | Lost correct first |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixed regression pack | 970 | 895 | 907 | 12 | 0 |
| Known misses with the correct print at positions 2–5 | 74 | 0 | 15 | 15 | 0 |
| Union, counting each physical image once | 988 | 895 | 910 | 15 | 0 |

The first two rows overlap by 56 images. They must not be added together. These
cases were selected from the original development partition: the 970 saved
cases plus all 74 known ranking misses, with 18 additional images after removing
the overlap. They are a regression and improvement check, not a representative
accuracy estimate for unseen cards. The remaining 59 of the 74 ranking misses
still need work. Across the full 988-image union, 78 first suggestions remain
incorrect or absent.

| Catalogue language in the 988-image union | Images | Previous exact first | Updated exact first | Corrected | Lost correct first |
| --- | ---: | ---: | ---: | ---: | ---: |
| English | 603 | 519 | 534 | 15 | 0 |
| Japanese | 382 | 374 | 374 | 0 | 0 |
| Simplified Chinese | 2 | 1 | 1 | 0 | 0 |
| German | 1 | 1 | 1 | 0 | 0 |

The Chinese and German samples cannot support language-wide conclusions. No
Traditional Chinese or Korean image is present in this replay.

## What the change does

The experiment reads the rules box within the detected card and uses the printed
words, collector number and visual language evidence to reorder existing,
closely matching translations. Every changed suggestion remains unresolved for
manual review. For example, `100013340_front.jpg` changed from the German
Lost Origin TG10 printing to the expected English Lost Origin TG10 printing.
All 15 corrections in this replay identify English printings previously placed
behind a different language.

The replay verified that all 467 strong responses retained their complete
previous response, every candidate's metadata and similarity stayed intact, and
every shortlist retained the same members. There were zero wrong strong
suggestions before and after. Strong responses are preserved by design; this
result does not establish new strong-match capability. The earlier policy's
first choices, full order, status and quality also matched the saved development
measurements on all 988 images, with zero drift.

## Evidence and independent verification

- [Result counts](result.json) are the unchanged official aggregate result.
- [Per-image comparison](printing-replay.csv.gz) contains all 988 scored rows.
- [Paired raw decisions](replay-decisions.jsonl.gz) retain both complete responses
  per source-image SHA-256, sorted by hash and compressed deterministically.
- [Verification receipt](verification.json) records all 13 official ZIP artifact
  digests, source revision, exact runtime versions by job, per-language counts,
  all changed first suggestions and the retained file digests.
- [Frozen input roster](inputs.csv) is unchanged and supplies each original
  image's source byte range and SHA-256.

The verification downloaded the 12 official worker artifacts and the official
`print-ranking-results` artifact, and matched every ZIP SHA-256 against GitHub.
The final artifact is `15332348038`, with SHA-256
`e76919657ac8028fa8b8c32d8c9071d88ccf595ba2a5c7f5cf4ca07ae00c6028`.
Each worker's ordered hashes matched its prescribed slice of the frozen roster.
The complete set equals the fixed cases plus targets, with exactly 988 distinct
payload hashes. The worker workflow checked those hashes against the original
image bytes before model inference. This verification reused its decisions and
did not repeat model inference.

Recomputing the aggregate JSON and per-image CSV from all 12 worker outputs
reproduced the official files exactly. All worker logs report Tesseract 5.3.4,
Leptonica 1.82.0 and Python 3.12.16. Seven focused CardCorpus service and policy
tests also passed locally. These mocked tests cover the runtime contract; the
988-image replay supplies the physical-image recognition evidence.

## Reproduce from the retained decisions

From the repository root, run:

```sh
python3 recognition-service/full-benchmark/score_print_rank.py \
  --predictions docs/releases/cardcorpus-full-archive-20261129/learning/print-ranking \
  --learning docs/releases/cardcorpus-full-archive-20261129/learning \
  --output /tmp/stackr-print-ranking-replay

python3 - <<'PY'
import gzip
import json
from pathlib import Path

saved = Path('docs/releases/cardcorpus-full-archive-20261129/learning/print-ranking')
replayed = Path('/tmp/stackr-print-ranking-replay')
assert json.loads((saved / 'result.json').read_text()) == json.loads(
    (replayed / 'result.json').read_text()
)
assert gzip.decompress((saved / 'printing-replay.csv.gz').read_bytes()) == (
    replayed / 'printing-replay.csv'
).read_bytes()
print('All 988 retained decisions reproduce the official result.')
PY
```

The comparison script reports gains and regressions. A successful workflow exit
alone is not a release decision; inspect the counts and the separate protected
full-archive evaluation. No live service, inventory, phone build or physical
Ricoh scanner changed or was tested in this development replay. The experiment
remains opt-in. Clearing `STACKR_CARDCORPUS_PRINT_POLICY` restores the baseline.
