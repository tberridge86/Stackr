# StackR scanner: additional evidence and production readiness

Collected on **30 November 2026**. This supplement adds a separately sourced photo
cohort, reproduces a deeper analysis of the completed archive, and checks the
ordinary application's recognition path and backend availability.

**The ranking improvements carry over to these additional photographs, but the
evidence exposes concrete import, output and application-delivery defects.**
The next work should make the normal scanner operational and usable. Further
ranking work alone will not deliver that outcome.

No production flag, recognition policy, service, inventory or model weights were
changed. The original archive promotion gate remains failed and baseline remains
the default. These results do not establish physical Ricoh or installed-phone
performance.

## 1. A new cohort fixed before predictions

The public [stevelohwc photo dataset](https://huggingface.co/datasets/stevelohwc/pokemon_card_image_for_authenticity_classification)
was pinned at `91851c4aa6644071f7b0cf7f43ea1305f8bd1af1`.
We selected **every publisher-authentic record**: 47 fronts and 47 backs. The
publisher supplies side/authenticity-category labels; exact printing labels were
independently read from the visible name, language, set code and collector number.
Two agents checked every front before inference; all backs were visually checked.
The publisher's authenticity category is not an authentication finding.

| Cohort property | Observed value |
| --- | ---: |
| Original photographs | 94 |
| Front photographs / separate back controls | 47 / 47 |
| Distinct exact front printings | 39 |
| English / Japanese fronts | 46 / 1 |
| English Mega Evolution / English basic energies / Japanese Mega Brave | 42 / 4 / 1 |
| Ambiguous exact front labels | 0 |
| Distinct original image hashes | 94 |
| Exact-byte overlap with the earlier 51,965-image archive | 0 |

The [cohort manifest](external-photos/cohort-frozen.json) was frozen at
11:20:21 UTC, before predictions, with SHA-256
`8e638278731d551bdacb37357d0947082388bab74fc8d8253618bbe8b4f7bd5b`.
All source payloads match their pinned upstream LFS hashes. Model weights,
catalogue and ranking rules were unchanged; the inference process had only a
loopback network interface. It received image pixels, with no expected language,
card identity or source-filename hint.

This is independent-source evidence, not proof of absence from the upstream
model's training data. Exact-byte checks do not exclude transformed duplicates.
Repeated printings and possible reuse of physical cards remain in the cohort.
Most photographs are clear tabletop captures of one recent English set. One
Japanese image cannot establish multilingual performance.

## 2. Raw-image import fails before recognition

**All 94 untouched files failed with `JPEG or PNG required`.** Despite their
`.jpeg` filenames, Pillow 13 identifies each file as an MPO container with two
frames. The existing decoder accepts only JPEG or PNG.

Every primary frame is full-colour RGB. The second frame is half-resolution
grayscale. There are 92 full-resolution photographs with EXIF orientation 6 and
two smaller hand-held photographs. The primary frame is explicitly marked as
the baseline primary image in the container metadata.

This is an actual raw-import compatibility finding, not an accuracy result for
the visual model. Both the 47 fronts and 47 backs fail before visual search.
**Zero back suggestions in this raw arm is not 47 successful back rejections:**
zero backs were processed successfully.

The [raw protocol](external-photos/protocol.json), [raw decisions](external-photos/raw-results/predictions.jsonl),
[runtime](external-photos/raw-results/runtime.json) and [strict score](external-photos/raw-results/result.json)
are retained. An earlier preflight-only network-inspection failure is also
documented in the protocol history; it processed no images.

### Separate normalization experiment

After the raw failure, we specified one transformation for **all 94 images**:
primary frame 0, EXIF orientation, RGB, lossless PNG at the original upright
dimensions. The unchanged scanner import then performs its normal
1600-pixel/JPEG-quality-90 preparation. No label-dependent crop, extra JPEG loss,
expected-language restriction or card-specific treatment was used.

An [independent pixel audit](external-photos/normalization-review-receipt.json)
verified that all 94 decoded PNGs equal the upright original primary-frame pixels
exactly. Each has one RGB frame and no orientation tag. The secondary protocol
was frozen at 11:32:02 UTC before its predictions; the pixel verification
completed during inference without consulting recognition outputs.

This secondary arm separates format handling from recognition. It does not
replace the raw failure or establish the current app's export behavior. The two
arms use the same 94 source images and must not be added as independent samples.

## 3. Recognition after normalization: useful gains with remaining limits

All 94 normalized images completed with **zero processing errors**. The following
are descriptive counts from the original returned positions:

| Measure on 47 fronts | Baseline | Linked-print evidence v1 | Review-only v1 | Text-ranking v2 |
| --- | ---: | ---: | ---: | ---: |
| Exact first printing | 35/47 (74.47%) | 42/47 (89.36%) | 42/47 (89.36%) | 43/47 (91.49%) |
| Exact printing in first five returned slots | 45/47 (95.74%) | 47/47 (100%) | 47/47 (100%) | 47/47 (100%) |
| Correct strong suggestions | 0 | 32 | 0 | 32 |
| Wrong strong suggestions | 0 | 0 | 0 | 0 |
| Images marked for review | 47 | 15 | 47 | 15 |
| Exact first gains / losses versus baseline | — | 7 / 0 | 7 / 0 | 8 / 0 |
| Responses with duplicate printing slots | 11 | 0 | 0 | 0 |
| Print-balanced exact first, 39 printings | 74.36% | 87.18% | 87.18% | 89.74% |

All 47 normalized backs were successfully processed, classified as backs and
returned no card suggestions under every policy. This small, mostly
international-back cohort does not erase the back errors in the larger archive.

The review-only policy improves ordering while keeping all 47 fronts at review
status. The evidence policy supplies 32 strong, correct suggestions in this
cohort, but that small sample does not justify automatic collection writes.
Text-ranking v2 inherits the evidence policy's acceptance decisions; it is not
the conservative review-only policy. Its extra gain here is one photograph.

The four first-choice errors remaining under text-ranking v2 are:

| Original photograph | Independently verified identity | First suggestion |
| --- | --- | --- |
| `5657.jpeg` | English basic Grass Energy, MEE 001 | Japanese Grass Energy |
| `5646.jpeg` | English basic Lightning Energy, MEE 004 | Japanese Lightning Energy |
| `5637.jpeg` | English basic Fighting Energy, MEE 006 | Japanese Fighting Energy |
| `5642.jpeg` | English Mantine, MEG 032/132 | French Mantine |

All four correct identities are present in the returned shortlist. They remain
evaluation findings; no ranking rule was adjusted to fix them in this work.
The single Japanese front is correct under every policy. The cohort supplies no
Traditional Chinese or Korean front evidence, and scores no finish, condition,
authenticity or grading attributes.

### The strict output check failed; that failure remains

The frozen strict scorer rejects the run for an invalid candidate roster.
Independent recount identifies **11 baseline responses** that each repeat an
exact printing ID within five candidate slots. Those lists contain only four
distinct printings. No response exceeds five slots. The repeats occur on
baseline responses whose first printing is already correct; they are still an
output-contract and review-interface defect.

The [strict-scoring failure](external-photos/normalized-png/results/strict-scoring-failure.json)
has not been changed to a pass. A separate
[descriptive analysis](external-photos/normalized-png/descriptive-analysis/observations.json)
records the observable exact-first and shortlist counts above while retaining
every original slot and [duplicate defect](external-photos/normalized-png/descriptive-analysis/contract-defects.json).
Neither predictions nor the strict scorer were repaired or filtered. This is
evidence for engineering decisions, not a clean release-acceptance pass.

The [normalized predictions](external-photos/normalized-png/results/predictions.jsonl)
and [runtime receipt](external-photos/normalized-png/results/runtime.json) bind the
same pinned model and scanner source. The local run took 430.65 seconds including
model load, using CPU inference with four policies sharing a search. This is not
a phone, API latency, concurrency, throughput or operating-cost benchmark.
Tesseract 5.5.0 differs from the earlier replay environment and is recorded.

## 4. The earlier archive improvement spans multiple artwork groups

This part reanalyses the completed archive; it is **not another image cohort or
inference run**. The protected 2,610 fronts contain 722 printings and 264 artwork
families. The 105 improved first choices span **105 distinct image hashes, 52
printings and 48 families**. The largest family contributes nine gains and the
five largest contribute 35.

A paired bootstrap of 20,000 complete artwork-family samples gives:

| Measure | Observed gain | 95% family-resampling interval |
| --- | ---: | ---: |
| Exact first suggestion | +4.02 percentage points | +2.85 to +5.42 points |
| Print-balanced exact first | +3.51 percentage points | +2.48 to +4.68 points |

These intervals describe stability when resampling the observed archive
families. They do not establish deployment accuracy, correct unknown model
training overlap or account for every source of capture dependence or label
error. The gains are concentrated in English: 101 English images and four
Japanese images.

Review workload is substantial. Under review-only v1, **1,534/2,610 fronts
(58.77%)** still receive review status. Of those, 1,428 already have the right
card first, 85 need another of the first five choices, and 21 need a choice beyond
the shortlist. The policy improves the order shown to the user; it does not
reduce the number marked for review.

See the [robustness report](archive-robustness/archive_robustness.md),
[machine-readable results](archive-robustness/archive_robustness.json) and
[reproducer](archive-robustness/archive_robustness.py). Root independently reran
the analysis and reproduced every metric and bootstrap endpoint exactly.

## 5. The ordinary application has concrete delivery blockers

The source audit targets the normal `/scan` route at main
`665523719b1d637ec4c06fbcbfd209e565a4a01f`. It executes exact source with explicit
native/network test boundaries, then separately checks real public endpoints.

| Boundary | Evidence | Implication |
| --- | --- | --- |
| Checked-in production recognition profile | Actual orchestrator returns `RECOGNITION_ENGINES_DISABLED`; zero engine calls | No enabled artwork-recognition engine in this declared profile |
| Packaged model/catalogue | Model blocked, model binary absent, catalogue blocked, zero embeddings | The 52 metadata rows do not provide a usable on-device model/index |
| Existing normal API adapter | `STACKR_API_EMBEDDING_UNAVAILABLE` before any HTTP call | Enabling the primary API flag alone is insufficient; this adapter requires a successful local embedding first |
| CardCorpus integration | No CardCorpus reference in the normal scan screen, orchestrator or engine-ID contract | The benchmarked provider is not connected to the ordinary scanner |
| Gateway health | HTTP 200 | The gateway itself responds |
| Catalogue manifest and languages | HTTP 404, `downstream_404`, `Application not found`; manifest confirmed twice | The configured catalogue delivery is unavailable at the probed times |
| Production backend | Direct health URL returns HTTP 404; Railway reports offline and no active deployments | A live backend recovery is required |
| Latest failed backend build | `onnxruntime-node` installation fails fetching a NuGet GPU runtime package, with network timeout/unreachable errors | A concrete build failure to resolve before a validated release |

The public HTTP requests were made at 11:12–11:14 UTC. The failed deployment's
build log is dated 20 October. Its cause does not establish every current
recovery requirement or the full outage history. No staged deployment changes
were applied.

Separate local OCR and manual/ambiguous candidate paths remain in source. Strong
local OCR also requires a separate visual matcher, whose enabling flag is absent
from this declared profile. **The evidence is not a claim that every installed
scanner interaction is dead.** The installed binary, OTA revision, EAS remote
environment and device catalogue cache were not inspected.

The [normal-app report](app-readiness/normal-app-readiness.md),
[source execution receipt](app-readiness/normal-app-readiness.json),
[HTTP observations](app-readiness/availability-followup.json) and
[Railway status/build log](app-readiness/railway-offline-and-build-failure.json)
retain those distinctions. Root independently reran the source probe and
reproduced its outputs.

## 6. Revised implementation sequence

1. **Restore the required backend/catalogue delivery.** Resolve the observed
   dependency-install failure in a reviewable change, inspect the intended
   deployment configuration, and verify downstream health and catalogue
   endpoints. A healthy gateway response alone is insufficient.
2. **Define and test the real image-input boundary.** Cover the formats produced
   by the user's actual Ricoh export and mobile capture/import. Preserve source
   hashes and orientation, handle supported primary-frame containers explicitly,
   and display actionable per-file errors. The supplemental PNG preparation is
   an evaluation tool, not an installed app fix.
3. **Connect a working provider to the normal scanner.** Use the ordinary
   recognition contract, authenticated private image handling, versioned
   policy/index/preprocessing provenance, distinct candidate printings, and
   explicit mapping to canonical StackR identities. Preserve the existing owner
   endpoint's authorization. The owner-only screen is an evaluation harness,
   not the intended product milestone.
4. **Complete scan → review → confirm finish → save to binder.** Keep deliberate
   confirmation, support a correction outside the shortlist, preserve prediction
   history, and use the existing idempotent collection-save path. Measure review
   time and correction effort as well as recognition accuracy.
5. **Collect a frozen real-device acceptance batch.** Retain Ricoh model/settings,
   untouched exports, front/back pair evidence, physical-card/session groups,
   exact printing labels, difficult captures and failures. Include more languages
   and older sets. Keep that acceptance batch outside development tuning.
6. **Measure scaling only after the full path works.** Record batch completion,
   retries, queue/load behavior, review effort, latency and cost on the intended
   service configuration. The current local timing cannot supply those numbers.

This sequence supersedes the owner-only emphasis in the initial rollout plan.
The new evidence is retained as reproducible scanner knowledge in source; it is
not newly trained weights or an already deployed application improvement.

## Evidence and reproduction

- [Evaluator, normalizer and reproduction instructions](../../../recognition-service/external-benchmark/README.md)
- [Source audit and excluded datasets](sources/source-audit.md)
- [Frozen raw cohort](external-photos/cohort-frozen.json) and [secondary protocol](external-photos/normalized-png/protocol.json)
- [Independent evaluator review](external-photos/evaluator-review-receipt.json) and [pixel audit](external-photos/normalization-review-receipt.json)
- [Independent raw and normalized result verification](external-photos/verification/external-verification.md)
- [Root reproduction receipt](root-reproduction-receipt.json)
- [Original archive decision, unchanged](../cardcorpus-full-archive-20261129/results/decision.json)

The source search also downloaded the University of Liège's 51 real board
photographs for a possible separate multi-card test. Its English reference IDs
do not by themselves label the French printings visible on the first inspected
board. Those images were not scored or added to this cohort. Additional public
examples with ambiguous language labels or absent licensing evidence were also
excluded. No verified Traditional Chinese, Korean or user-owned Ricoh capture
cohort was obtained in this work.
