# Independent external-photo verification

## Outcome

The normalized run has consistent frozen inputs and runtime receipts, and its descriptive counts reproduce exactly from the unmodified predictions. Its strict scoring result remains **failed**: 11 baseline responses repeat a printing within the original five candidate slots. The separate raw arm retains 94 image-format errors. Neither result approves a production policy change.

This verification executed no model inference and imported neither the frozen scorer nor the post-run descriptive script. It read the files, computed hashes, reconstructed every policy row directly from raw response objects, and compared the reconstructed counts with the published descriptive files.

## Separate experiments

| Arm | Front trials processed | Back controls processed | Interpretation |
|---|---:|---:|---|
| Original image payloads | 0/47 | 0/47 | All 94 raise `ValueError: JPEG or PNG required` before visual search. The `.jpeg` files are MPO containers. |
| Uniform primary-frame PNG normalization | 47/47 | 47/47 | All inference trials finish; strict candidate uniqueness fails in 11 baseline responses. Descriptive positions remain observable. |

The raw arm has no successfully processed backs. Its zero wrong suggestions cannot be described as 47 successful rejections; the conditional rejection rate is undefined. In the normalized arm, all 47 backs are successfully processed, receive `quality=back`, and have no candidates in all four policies. Those are 47 observed rejections, not a guarantee about future inputs.

Normalization was a disclosed follow-up to the raw-format failure. Original frame zero was EXIF-oriented, converted to RGB, and saved losslessly as PNG without resizing. The same 94 image identities and exact labels were retained. This audit checked source-to-prepared hash bindings and the separately frozen normalization script. The image-pixel equivalence check is supplied by the separate normalization reviewer and was not repeated here.

## Descriptive front results

The denominator is 47 fronts, representing 39 exact printings. “Within five” means membership in the original first five positions; repeated entries were not removed, replaced, or counted as extra distinct printings.

| Frozen policy | Exact first | Within original five slots | Print-balanced exact first | Strong suggestions | Wrong among strong | Fronts still in review |
|---|---:|---:|---:|---:|---:|---:|
| `baseline` | 35/47 (74.47%) | 45/47 (95.74%) | 74.36% | 0/47 | Undefined (0 strong) | 47 |
| `linked-print-evidence-v1` | 42/47 (89.36%) | 47/47 (100.00%) | 87.18% | 32/47 | 0/32 | 15 |
| `linked-print-review-v1` | 42/47 (89.36%) | 47/47 (100.00%) | 87.18% | 0/47 | Undefined (0 strong) | 47 |
| `text-review-rank-v2` | 43/47 (91.49%) | 47/47 (100.00%) | 89.74% | 32/47 | 0/32 | 15 |

Both linked policies gain seven exact first choices with no observed losses, across six distinct printings. Text v2 gains eight with no observed losses, across seven printings; its additional gain is one English image beyond linked evidence. Both baseline shortlist misses enter the original five positions under all three alternatives, with no shortlist losses.

All gains are English. The cohort has 46 English fronts and one Japanese front; the single Japanese image is first-correct and remains in review under every policy. The observations do not support a broad Japanese or multilingual improvement claim.

For the review-only policy, all 47 fronts remain in review: 42 are first-correct and five have the correct printing elsewhere in the five slots. For linked evidence, 15 remain in review: ten are first-correct and five are elsewhere in the five slots. Text v2 leaves the same 15 in review, with eleven first-correct and four elsewhere. All 32 linked-evidence strong responses are preserved exactly by text v2. Review-only preserves baseline status for all 94 images; baseline had no strong responses in this cohort.

Zero wrong strong outcomes among 32 strong suggestions is an observation on a small, selected cohort. It is not a demonstrated zero error rate or permission to auto-add cards. Baseline and review-only have no strong suggestions, so their conditional strong accuracy is undefined.

## Contract finding

There are exactly 11 duplicate-containing baseline shortlists, each with one repeated printing ID. All 11 are English fronts with the correct printing already in the first position. No response exceeds five slots; the other policies have no duplicate candidate lists. These are output-contract defects even though they do not make those 11 first choices wrong.

The frozen strict scorer rejects the run with `ValueError: Invalid candidate roster`. The failure receipt, original predictions, original slot order, and each duplicate list remain available. The descriptive analysis is not a repaired scorer output or a strict pass.

## Provenance checks

The independent script verifies all 94 anonymous IDs and payload hashes across labels, roster, predictions, and the frozen cohort; labels and source filenames are absent from the inference roster. It verifies that the protocol was frozen before the recorded run start, that completed runtime preserves the start record, and that runtime, prediction, roster, label, normalization, model revision, source file and snapshot-manifest hashes agree. The recorded network interface list is loopback only.

All 376 policy rows match the independent reconstruction exactly, as do all aggregate counts, print-balanced rates, paired gain/loss lists, and the 11 contract defects. The reference catalogue maps all 47 front labels to 39 unique printing records with matching recorded names and languages. Visual transcription was independently reviewed before freezing; this script does not re-read the card photographs.

The snapshot manifest is independently hashed. Model binary files were not hashed again by this reviewer. Original payload hashes and MPO frame metadata were checked in the raw-arm receipt. Runtime and source binding checks support reproducibility of the retained experiment; they are not independent proof of an installed build or a production deployment.

### Core hashes

| Evidence | SHA-256 |
|---|---|
| Normalized `protocol.json` | `edc8f82957938d7d8d8a6ef786f3f928180edc2fa4524eee6115e8bccfd944b9` |
| Normalized `labels.json` | `dad64735cf923c09d313d6bfc0987262008d2ad5d15fdf33104b1f4d26b639ec` |
| Normalized `inference-roster.json` | `f21fe0e604200acab6961c8500872dc670291c2964ef7d8fbe7ecfc4a9c58b96` |
| Normalized `predictions.jsonl` | `a3a113d754e0adb5a45c98b4abbeb1a5f13fadf69f7c8301ced6382a4d0c9547` |
| Normalized `runtime.json` | `7d149a91c982ec861d156a4cdbe2da3efb573569f3f32332ccfb4d6bded6d34a` |
| `verify_external_evidence.py` | `d71b83163de486e5fc815bd077b3f797c8610a01df01555b95016d3cd1e68df1` |
| `external-raw-verification.json` | `cd5761f68021d608ac65876ea371a3e3342ec12ae0045935dbb06a863c0b1fe6` |
| `verify_normalized_descriptive.py` | `90597c92d325078214a50b944eb38bcf939b92b5dbdd6dd81b980b0477aa60e2` |
| `external-normalized-verification.json` | `21610ca62740e16426608b423b9a3342c41457eea52faf0d368e07a63ac48152` |

## Reproduction

Run from the StackR repository root. The script only reads source/evidence and writes the requested receipt; it does not launch inference. Its assertions intentionally bind this 94-image experiment.

```bash
python docs/releases/cardcorpus-extra-evidence-20261130/external-photos/verification/verify_normalized_descriptive.py \
  --root-evidence docs/releases/cardcorpus-extra-evidence-20261130/external-photos \
  --protocol-dir docs/releases/cardcorpus-extra-evidence-20261130/external-photos/normalized-png \
  --results docs/releases/cardcorpus-extra-evidence-20261130/external-photos/normalized-png/results \
  --descriptive docs/releases/cardcorpus-extra-evidence-20261130/external-photos/normalized-png/descriptive-analysis \
  --repo . \
  --weights-manifest /tmp/stackr-extra-evidence-model-20261130/SHA256SUMS \
  --reference-catalogue /tmp/stackr-benchmark-review-20261130/cards.jsonl.gz \
  --output /tmp/stackr-extra-evidence-analysis-20261130/external-normalized-verification.json
```

## Scope limits

The source is a small public-photo cohort concentrated in a recent English set and related energy cards. Exact-byte independence from the earlier archive does not establish independent card designs, transformed-image independence, or absence from upstream model training. The four policies share the same images and visual search; they are not four independent experiments.

Lossless preparation plus Python import does not validate native Expo image export, an installed phone build, Ricoh acquisition, normal production routing, latency under load, or deployed availability. Those require their own evidence. This reviewer made no scanner edits, prediction repairs, default-policy changes, deployments, or inventory writes.
