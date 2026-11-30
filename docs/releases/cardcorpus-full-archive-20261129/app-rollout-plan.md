# Embedding scanner learning in StackR

**30 November follow-up:** Target the ordinary production scanner for application work. The owner-only route described in this initial plan is a development/evaluation harness, not the intended product milestone. The [additional evidence and revised sequence](../cardcorpus-extra-evidence-20261130/README.md) identify current backend availability, image-format handling and normal-engine integration blockers. Preserve the owner route's authorization; implement the normal app contract explicitly. The original plan below is retained as historical implementation detail, with its owner-only sequencing superseded.

Prepared 30 November 2026. This is an implementation plan grounded in the completed [archive evidence](README.md) and source at `113f593937f36e44eb5e21153876e4f16380842e`. It does not claim the proposed app features are already implemented. Main was `665523719b1d637ec4c06fbcbfd209e565a4a01f`; PR #471 and its follow-up #472 were open and unmerged.

## Product outcome and sequencing

Make scanning a useful entrance into the existing collection app: capture a card, confirm its exact catalogue identity and finish, save it to the chosen binder, and show what it adds to the collection. The immediate bottleneck is that the CardCorpus screen ends at external printing suggestions. More archive inference alone will not connect those suggestions to a collection action.

Build one recognition and confirmation path shared by single photographs and imported Ricoh files. Keep inference and versioned reference assets in the private service; keep camera/import, review and collection interaction in the app. Retain the repository's [distributed architecture](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/docs/stackr-api/distributed-architecture-20261023.md): GitHub for source, Supabase for identity and application data with existing access controls, Railway for backend/workers, and the existing Cloudflare boundary for approved public assets. User scan images belong in private storage, separate from public card artwork.

The proposed product flow is:

```mermaid
flowchart TD
  A["Camera or single image"] --> C["Private recognition service"]
  B["Ricoh file batch"] --> Q["Resumable job queue"]
  Q --> C
  C --> D["StackR catalogue selection"]
  D --> E["Confirm printing and finish"]
  E --> F["Save to binder"]
  E --> G["Optional private correction"]
  G --> H["Visual review and regression cases"]
  H --> I["Validated recognition release"]
  I --> C
```

## What 'embedded learning' means

| Layer | Durable representation | Runtime role | Current status |
| --- | --- | --- | --- |
| Visual recognition | Pinned pretrained weights, index and checksums | Retrieve visually similar reference cards | Existing CardCorpus integration; no new model training in this work |
| Print disambiguation | Versioned policies for language, printed text, number and related printings | Improve candidate ordering and decide when review is needed | Baseline and three experimental policies in source; baseline remains default |
| StackR identity | Canonical card and variant resolution with language, set, collector number and finish | Connect a confirmed suggestion to the real collection model | Catalogue APIs and existing collection flow exist; CardCorpus bridge is missing |
| Confirmed corrections | Consented image, exact label, provenance and review decision | Supply auditable examples for later fixes or training | Existing owner teaching foundation needs a CardCorpus adapter and usable review images |
| Regression knowledge | Versioned cases, expected identities, source hashes, metrics and release decisions | Keep future changes from silently losing learned improvements | Original 970 cases, targeted replay and 4,513 full-development cases now retained |

Do not package the archive and all training examples into the phone app. The phone should receive a compact recognition response and normal catalogue data. The source cases belong in engineering validation; reviewed private captures belong in the private data pipeline. Storing a correction does not train weights, and passing a benchmark does not deploy a release.

A future recognition release manifest should bind the application/source commit, model hash/revision, reference-index revision, policy version, catalogue snapshot or resolver version, preprocessing and OCR runtime versions, fixed regression results, fresh acceptance results, and rollback target. Current CardCorpus responses expose only `modelRevision`; that alone cannot identify which of the four policies produced a response.

## Current source and delivery gaps

| Boundary | Observed state | Consequence |
| --- | --- | --- |
| [CardCorpus screen](../../../app/scan/cardcorpus.tsx) | Camera/import and five textual external-print suggestions | No canonical selection, correction, binder save or feedback handoff |
| [Client contract](../../../lib/ownerRecognition.ts) and [backend route](../../../backend/routes/ownerRecognition.js) | Model revision is carried; backend reconstructs a strict response whitelist | Policy/index provenance must be added end to end; a Python-only field would be dropped |
| [Owner catalogue functions](../../../lib/ownerTeachingCatalogue.ts) | Existing canonical set/card/collector lookup | Reuse them; reduce 100-row UI requests to the required maximum of 50 with bounded pagination |
| [Existing result screen](../../../app/scan/result.tsx) | Catalogue review, finish, pricing, binder choice, idempotent collection save | Reuse this flow after an explicit canonical selection |
| [Owner teaching screen](../../../app/scan/owner.tsx) | Private captures and canonical corrections; CardCorpus entry depends on SigLIP readiness | Add a proper provider adapter and separate readiness checks |
| [Feedback review screen](../../../app/admin/recognition-feedback.tsx) | Review metadata and storage paths; no rendered private image | Reviewer cannot reliably compare photo and label in this screen |
| [Reviewed dataset exporter](../../../scripts/export-recognition-feedback-dataset.ts) | One unpaginated approved-row query; existing session-based splits | Add pagination and the additional duplicate/family leakage protections before scaling training data |
| Owner request handling | One active inference per process; backend has a router-wide `inFlight` guard | Concurrent demand needs bounded scheduling and shared job state, not only more UI entry points |
| Hosted owner recognition | Read-only Railway inspection found no latest deployment and only removed deployment history for `stackr-owner-siglip` | Source and benchmark success do not establish a reachable app scanner |

Railway observation on 30 November: project `d205637b-5376-41aa-9169-1015ba88fec3`, production environment `b4304736-cac8-4ca9-92a7-93f7f6499c2f`, service `ca7e7957-85ac-4597-ba20-4692e41c4c47`. The service resource and its 5,000 MB `/models` volume exist; `latestDeployment` was null and there were no service/custom domains. The two returned deployments were `REMOVED`. A separate four-change environment patch was pending; it was not applied. These observations concern this owner recognition service only, not overall StackR availability. Reinspect the [service dashboard](https://railway.com/project/d205637b-5376-41aa-9169-1015ba88fec3/service/ca7e7957-85ac-4597-ba20-4692e41c4c47?environmentId=b4304736-cac8-4ca9-92a7-93f7f6499c2f) before planning a release.

## First implementation: a useful owner scan journey

Keep the initial scope owner-only and preserve baseline behaviour. The first milestone is a complete, manually confirmed collection action, independent of challenger-policy promotion.

1. Add an action on a CardCorpus suggestion to find that card in the StackR catalogue. Prefill language, set name and collector number as search hints. Explicitly map provider language labels such as `english`, `japanese` and `zh-hans` to the catalogue's supported `en`, `ja` and `zh-cn` codes. Leave unsupported languages unresolved rather than falling back to English. Also allow a correction outside all five suggestions.
2. Require explicit selection of a canonical StackR catalogue card. Never use external `printId` as a StackR card or variant ID, and never accept the only search hit implicitly. Preserve distinctions between same artwork in different languages, sets and collector entries.
3. Convert only that confirmed catalogue object through the existing `stackrCardToLegacyCard` and `stackrLegacyCardToRow` adapters. Route to `/scan/result` using its existing `cardsJson` contract and a new scan session ID. Mark the canonical identity as user-selected and preserve the original external suggestions separately; a correction must not rewrite prediction history to make the model appear correct.
4. Let the existing result screen own finish selection, binder selection and `saveScanCollectionVariant`, but add an explicit finish-confirmation requirement for this flow. The current screen can select a default finish after pricing lookup and permits a save with a null variant; neither action proves the physical finish. Require the user to confirm the actual finish, or deliberately choose an unknown-finish state if the product supports it. A pricing-derived/default choice must not count as confirmation, and later price refreshes must preserve the user's choice. Recognition, search and navigation should make no collection writes. Keep the existing owner-bound idempotency behaviour for the eventual save.
5. Treat image lifetime separately. The CardCorpus image is a full-frame import, while the result route's feedback field is called `rectifiedImageUri`. Do not mislabel that full-frame image as a rectified crop. The first collection bridge can omit photo-feedback handoff; the later provider adapter must preserve the image with an accurate preparation description, consent and explicit cache ownership.
6. Apply existing cancellation/account-change guards to every new catalogue lookup. Parent selection changes must clear stale set/card choices. Separate CardCorpus readiness from the unrelated SigLIP readiness check so a ready provider is reachable.

Suggested source scope: `app/scan/cardcorpus.tsx`, a small canonical handoff helper, `lib/ownerTeachingCatalogue.ts` pagination, the readiness entry in `app/scan/owner.tsx`, and an explicit confirmation guard in the existing result flow. Reconcile its adapters and result contract with current main before implementing the bridge: these have changed since this stacked branch's integration base. Keep provider provenance and feedback capture as explicit subsequent changes if they would make this bridge too broad.

Meaningful checks cover external IDs rejected as internal identities, distinct languages/sets preserved, unsupported language codes remaining unresolved, corrections outside the shortlist, missing canonical identity blocked, no stale response after account change, no unrectified image passed as a crop, no inventory mutation before confirmation, and a price/default selection never counting as physical-finish confirmation. Run the required native/backend typechecks and lint for the changed paths and the existing owner-teaching and collection-save suites. Verify actual native camera/import/navigation and binder save on a device; a web/unit test cannot substitute for that journey.

## Make corrections usable learning

Add `policyVersion` and reference-index/catalogue provenance across Python service, Express sanitizer, client response types, diagnostics and stored feedback. Preserve provider, source image hash, capture/job/session ID, preprocessing version, suggested candidates and scores, the chosen canonical identity, language and finish, correction reason, consent, and reviewer decision. Similarity is not a calibrated probability.

The current owner capture schema is tied to SigLIP and canonical variant candidates. Add an explicit CardCorpus capture adapter; do not invent SigLIP provenance or fake a rectification step to make it fit. New examples should remain pending review with training approval false until the existing review process accepts them. A user correction may itself be wrong, so it must not instantly change other users' predictions.

Make the review tool operational by adding authorized, expiring image access and an image renderer. Then paginate approved exports and keep related physical captures, exact byte duplicates and related artwork/translation families together when constructing evaluation partitions. Preserve a genuinely fresh device cohort outside development. The public pretrained model's original data is not known, so do not claim the archive is guaranteed unseen by that model.

Prioritize the **development** failures now available: 964 first choices remain wrong or absent; 812 have the correct card already in the shortlist, and 152 require better retrieval. Wrong language accounts for 878. Three English cards were newly demoted to German/French and must be retained as explicit regression cases. Use these development cases for improvement. Protected archive failures remain evaluation evidence, not a tuning set.

For each future policy change, run fresh inference on fixed development cases, preserve gains and account for losses, then measure against an independently specified acceptance set. The completed compact replay validates old decisions and scoring; reusing those old predictions cannot test new ranking code. Weight fine-tuning should come only after a sufficiently diverse, visually reviewed and legally usable private dataset demonstrates a need beyond retrieval, mapping and ranking fixes.

## Ricoh batches as a second input path

Start with exported image files; the exact Ricoh model, output settings and acquisition method still need real capture acceptance. The current [batch CLI](../../../recognition-service/cardcorpus_batch.py) scores a folder against labels serially. It is not a resumable product import queue or a hardware driver.

A product import should create a user-bound batch and capture records, validate supported image payloads, retain source hashes, pair front/back images where evidence permits, and submit bounded jobs. Persist states such as uploaded, queued, processing, needs review, confirmed and failed, with bounded retries and clear per-file errors. Let the user resume after interruption and review exceptions without rescanning the successful portion. Keep public catalogue artwork separate from uploaded private scans.

Use file hashes to recognize duplicate uploads, not to infer how many physical copies a user owns. Two identical scans may be the same upload twice; two copies of the same printing may legitimately belong in the binder. Quantities and collection additions require an explicit physical-card/copy decision and the existing idempotent save path. Do not automatically discard copies, fabricate front/back pairings or silently write a whole batch to inventory.

The same canonical review screen should serve camera and batch sources. A useful batch summary reports confirmed cards, items needing identity/finish review, repeated uploads, failures and pending additions. A review batch should remain small enough to inspect; apply the 50-row UI request limit.

## Measure capacity before buying more of it

First establish a reachable owner service with the pinned model assets, readiness, authenticated backend path and actual OCR/preprocessing versions. The documented `--cardcorpus` package already installs Tesseract and its English character model; validate the built runtime rather than assuming it matches the development replay's version. Inspect the existing Railway volume and staged changes before assembling a concrete deployment plan. Source integration, service deployment and app distribution are separate release steps.

For broader demand, place durable job state and a bounded worker queue around the existing recognition path. Give interactive scans and long batch imports separate scheduling limits so a large import cannot consume all capacity. Use per-user request limits, bounded upload sizes, ownership checks, retry limits and explicit backpressure. A per-process boolean does not coordinate several replicas. Keep heavy models warm where justified by measurement and scale workers from observed queue demand and memory limits.

Measure warm and cold end-to-end latency separately, including upload and queue time; record median and 95th percentile, image error rate, manual correction rate, canonical mapping coverage, RAM/startup requirements and cost per 1,000 scans at the intended load. For batch imports, measure sustained throughput and time to finish a realistic box of cards. There is no measured production throughput or cost estimate in this benchmark. Do not promise a device latency target, buy GPU capacity or create an additional platform before identifying the bottleneck.

## Release decisions and evidence required

| Milestone | Deliverable | Evidence before expansion |
| --- | --- | --- |
| Evidence retained | Completed report, decision, per-image ledger and all development packs | Official digest match; corrected replay; fixed 970 continuity; three regressions retained |
| Useful owner flow | Scan/import, canonical selection, finish confirmation and existing binder save | Device acceptance, correct identity, no early/double save, account-change protection |
| Controlled learning | CardCorpus provenance/capture adapter, usable private image review, complete exports | Correct provider metadata, consent, visual review, leakage-aware grouping |
| Ricoh batch pilot | Exported image ingestion, retry/resume and manual review | Real Ricoh output cases, front/back handling, duplicates and copy counts, interruption recovery |
| Broader access | Multiuser queue, appropriate API policy and measured capacity | Fresh acceptance cohort, cost/latency evidence, bounded load, monitoring and tested rollback |

The original 52,092-file / 26,046-back promotion gate remains failed and unchanged. Baseline is the selected default. The review-only policy has the same protected ranking gain while retaining baseline strong outcomes, making it a reasonable candidate for a separately specified manual-review pilot; the pilot and any policy switch still require their own concrete acceptance evidence. `text-review-rank-v2` has only the selected 988-image development result and must not inherit the full archive score.

Define the new device and batch acceptance protocol before examining its results: supported languages/capture conditions, identity and finish behaviour, wrong strong suggestions on backs/noncards, review frequency, mapping coverage, latency, interrupted uploads and collection-save idempotency. Keep proposed targets distinct from observed measurements. Preserve the ability to select baseline and the last known service/app release. Do not silently relax a gate after seeing a failure.

## What makes this valuable to the app

The first release should make adding a real card easier and more trustworthy. After save, surface existing collection value: which binder it entered, whether the printing is already owned, whether the user has another physical copy, and which collection gaps it fills. Use existing pricing only where canonical printing/finish identity and price provenance support it; recognition similarity does not establish monetary value or grade.

Then improve the time needed to process a stack of cards through batch review and reusable corrections. Measure successful confirmed additions, time per card, correction rate and repeated use. These outcomes are a firmer basis for reinvigorating StackR than adding another scanner screen or a broad redesign before the collection journey works.
