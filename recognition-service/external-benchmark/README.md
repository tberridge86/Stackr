# Frozen external-photo evaluation

This harness gathers identification evidence without changing an application
policy, training weights, writing inventory or deploying a service. The first
completed cohort and its protocols are in
[`docs/releases/cardcorpus-extra-evidence-20261130`](../../docs/releases/cardcorpus-extra-evidence-20261130/README.md).

## Separate inference from labels

`evaluate.py infer` reads only anonymous IDs, payload hashes and image bytes.
It validates the frozen roster, scanner source and input hashes before loading
the locally pinned model. It requires a Linux network namespace containing only
loopback. Expected print identities, source filenames, side labels and expected
language are not inference arguments. The model's local reference catalogue is
normal inference data; evaluation labels are separate.

The existing `mobile_import` helper applies the established image preparation.
One shared visual search produces the frozen baseline and linked-print evidence
responses. The review-only policy preserves baseline acceptance decisions. The
text-ranking policy acts on the evidence policy's eligible review responses and
inherits its strong decisions. These are different policies; a text-ranking
score must not be described as the conservative review-only score.

`evaluate.py score` joins predictions to independently frozen exact-print labels
after inference. It retains all processing errors in the cohort denominator,
requires exact language/set/collector printing IDs, and reports fronts separately
from backs. A back that fails decoding is not a successfully rejected back.

The per-image try block covers all policies together. A late policy exception
would therefore record a shared processing error, not separate per-policy
availability. Report any such errors explicitly. The published normalization run
also receives an independent protocol/runtime/prediction hash reconciliation;
the scorer alone does not validate the runtime receipt. It must not be used to
certify arbitrary unverified prediction files.

## Reproduce the saved cohort

Use the pinned source and model revisions from the saved protocol. Download each
`labels.json` source `url`, verify its original `sha256`, and save the unchanged
payload as `<sha256>.image` in an input directory. Repeated printings remain
separate images; the saved cohort contains every publisher-authentic front and
back at that source revision. The word authentic is the publisher's unverified
category, not a capability measured by this benchmark.

The service dependency files pin the scanner source and PyTorch versions. The
saved `runtime.json` also records actual Python, Pillow, NumPy, ONNX and Tesseract
versions. Tesseract and its English language data must be present. Reproducing
the model/policy source does not guarantee identical image/OCR outputs under
different runtime versions.

From the repository root, with a prepared Python environment:

```sh
python recognition-service/full-benchmark/archive.py model --dest /tmp/stackr-model

unshare --user --map-root-user --net env HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 \
  python recognition-service/external-benchmark/evaluate.py infer \
  --protocol docs/releases/cardcorpus-extra-evidence-20261130/external-photos/protocol.json \
  --roster docs/releases/cardcorpus-extra-evidence-20261130/external-photos/inference-roster.json \
  --images /tmp/stackr-original-images \
  --weights /tmp/stackr-model \
  --output /tmp/stackr-raw-inference

python recognition-service/external-benchmark/evaluate.py score \
  --protocol docs/releases/cardcorpus-extra-evidence-20261130/external-photos/protocol.json \
  --labels docs/releases/cardcorpus-extra-evidence-20261130/external-photos/labels.json \
  --predictions /tmp/stackr-raw-inference/predictions.jsonl \
  --output /tmp/stackr-raw-score
```

The saved raw files are MPO containers despite `.jpeg` filenames. The unchanged
JPEG/PNG decoder rejects them before recognition. Preserve those failures.

## Reproduce the separate normalization arm

`prepare_image.py` selects primary frame 0 for every image, applies EXIF
orientation and converts to RGB, then writes a lossless PNG at the original
upright dimensions. It does not crop, resize, select by card identity, use the
grayscale secondary frame, or change recognition code. Existing `mobile_import`
then performs its usual 1600-pixel/JPEG-quality-90 preparation.

```sh
python recognition-service/external-benchmark/prepare_image.py \
  --labels docs/releases/cardcorpus-extra-evidence-20261130/external-photos/labels.json \
  --images /tmp/stackr-original-images \
  --images-output /tmp/stackr-normalized-images \
  --evidence-output /tmp/stackr-normalization-reproduction
```

Compare the reproduced payload hashes and pixel hashes with the saved
`normalized-png/normalization.json` and `normalization-review-receipt.json`.
The generated preparation timestamp naturally differs. Use the saved normalized
protocol/roster/labels for inference and scoring, changing `--images` to the
normalized payload directory and choosing new output directories.

The raw and normalized arms are two views of the same 94 source images. Do not
add them together as 188 independent examples, replace the raw failure result,
or present normalization as a verified mobile-app/Ricoh export implementation.

## Retained strict-scoring failure and descriptive counts

The normalized run completed all 94 images without processing errors, but the
strict scorer rejects the run for an invalid candidate roster. Independent
recount identifies 11 baseline responses containing duplicate printing IDs.
That failure is retained in `normalized-png/results/strict-scoring-failure.json`.
The scanner output and strict scorer remain unchanged.

`describe_results.py` is a separate post-run diagnostic. It verifies the runtime,
protocol, roster, labels and prediction bindings, records duplicate slots as
contract defects, and computes exact-first and shortlist membership using the
original returned positions. It does not deduplicate, repair, filter or turn the
strict failure into a pass.

```sh
python recognition-service/external-benchmark/describe_results.py \
  --experiment docs/releases/cardcorpus-extra-evidence-20261130/external-photos/normalized-png \
  --inference docs/releases/cardcorpus-extra-evidence-20261130/external-photos/normalized-png/results \
  --output /tmp/stackr-external-descriptive-reproduction
```

## Integrity checks

```sh
python -m unittest discover -s recognition-service/external-benchmark -p 'test_*.py' -v
```

The narrow tests cover wrong-language first choices, inappropriate strong back
suggestions, missing/changed evidence, duplicate candidates, retained processing
failures and a regression that must not disappear behind another improvement.
The saved run also has independent image-normalization and scoring receipts.
No tests here establish native device behavior or production capacity.
