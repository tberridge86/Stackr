# Stackr full physical-scan evaluation

Compare the owner scanner from PR 471 and its candidate language disambiguation policy on the same pixels. The publisher lists 26,046 card records and 52,092 front/back filenames. The independent byte audit found 51,965 image files across the eight published TAR archives. The app receives no filename, label, expected language, paired front or grading record. It searches the pinned CardCorpus index across all languages.

## Frozen inputs

- [Physical scans](https://huggingface.co/datasets/jyesr/pokemon-tcg-grading/tree/02e6b335b59b67e2d2df678ce8fcff4b1a0b1d8a). The eight source TAR files total about 17 GB. Each archive is checked against its upstream SHA-256, then indexed in 12 non-overlapping parts aligned to file boundaries. Workers verify both the byte ranges and the ordered filenames.
- [CardCorpus model, catalogue fingerprints and licences](https://huggingface.co/cardcorpus/pokemon-card-scanner/tree/7023a525f30e7f5c09a7d0f74a0aeabc3a0167be). The image matcher, print ranker and on-image number reader are frozen. The challenger compares visually similar translations of the same art using evidence visible on the scan. It adds no evaluation scans to the reference gallery.
- The [earlier 80 examples](../../docs/releases/cardcorpus-scan-20261129/results.csv) count as development exposures. The label mapper groups printings that share art or card identities, keeps both sides of each physical card in the same group and assigns whole groups deterministically. Unresolved labels retain an explicit reason and do not contribute invented exact identities. Backs test whether the scanner incorrectly suggests an identifiable front. Non-TCG fronts serve as additional negative controls.

## Decision rules fixed before protected scoring

Count exact first suggestions and strong-but-wrong matches separately. The exact first suggestion must identify the correct language, expansion and card entry; finish and condition are outside this test. Inspect per-language results and unique-print-balanced scores to check whether duplicates drive a gain. Keep all files in completeness accounting, including errors. An apparent gain on the initial 80 is insufficient for promotion.

The candidate remains opt-in unless the reconciled full run has no processing errors, improves both the protected first-suggestion count and print-balanced score, and adds no wrong strong suggestion on protected mapped fronts, backs or labelled out-of-catalogue fronts. Also check for material regressions in languages with at least 100 protected examples. Publish a human-reviewed release decision independent of workflow completion.

Before viewing any full-archive predictions or scores, we recorded a second, more conservative option, `linked-print-review-v1`. It uses exactly the same suggested order as `linked-print-evidence-v1` and preserves the baseline's strong-match decisions. Prefer the evidence policy if it qualifies. If it fails, evaluate the review-only policy under the same rules. For a language represented by at least 100 protected fronts, a decline of one percentage point or more in exact first suggestions blocks either policy. Any newly wrong strong result blocks promotion even if another error was corrected. Check all backs and all labelled out-of-catalogue fronts. The protected accuracy comparison also requires at least one previously unseen print family. Before scoring, use raw image-byte hashes to move overlapping protected families into development and exclude fronts with contradictory identities for the same photograph.

## Run and reproduce

The GitHub Actions workflow uses standard public-repository Linux runners and read-only repository permissions. No production or staging services, user accounts or database credentials are required. Model execution runs in its own Linux network namespace without external interfaces. The only uploaded outputs are archive checksums, model decisions and aggregate or per-file scores. The source photos stay in temporary runner storage.

The workflow completes only after the scorer reconciles every prediction with the pinned metadata. Each final results artifact contains `report.json` and `scans.csv.gz` and each worker publishes separate compressed predictions. Failed jobs can be retried without rerunning successful parts. No workflow changes the active scanner policy or deploys the app.

For the original run at revision `a93ec72`, use the `scans.csv.gz` in the `full-archive-results` artifact to apply the byte-duplicate audit and compare the prespecified review-only fallback. The compact CSV preserves the full five ranked IDs, image hash, status through quality/outcome, and source filename. `replay_rows.py` reconstructs those fields without rerunning image inference. On the earlier pilot, the recovered fields matched both original model responses for all 80 images. Rebuild the current truth manifest first, then use:

```sh
python3 recognition-service/full-benchmark/replay_rows.py scans.csv.gz decisions.jsonl
python3 recognition-service/full-benchmark/score.py --labels truth.csv --predictions decisions.jsonl --output report.json --rows all-scans.csv
python3 recognition-service/full-benchmark/decision.py report.json
```

`decision.py` reports which policy meets the published rules and lists any blockers. An eligible policy still requires implementation verification and release review. The original workflow and its scoring inputs remain pinned.

## Reconciling the publisher's metadata with the actual TAR members

The independent source audit examines every TAR header, including anything after end-of-archive padding, and hashes each original image payload. The eight original archives are verified against the SHA-256 digests in `archive.py`. `source-audit.json` records the audited counts and an additional digest for each shard. That digest is calculated over UTF-8 lines of `filename<TAB>lowercase SHA-256 of original payload<LF>`, sorted by filename. It binds both the identity and the original bytes of each image to the audited source.

The aggregate-only workflow joins the existing image workers' queue. It downloads and verifies the official ZIP digests for all 96 prediction parts and 8 indices from the original run. It verifies every ordered filename roster and all eight independent image-payload digests before scoring. This workflow runs no image inference. A published metadata row without an image is saved to `metadata-only.csv`. A physical image without a label contributes to processing coverage and is flagged explicitly. The original 52,092-input and 26,046-back default-promotion checks are preserved.

The recovery ZIP contains three-policy scores. To replay its compact CSV, use `replay_rows.py` to reconstruct the decisions and the effective physical roster when calling `score.py`. The aggregate-only workflow additionally reconciles the 52,092 declared metadata entries before applying `decision.py`. The results README, archive coverage section and missing-file ledger distinguish these two denominators.

Some physical filenames use a different extension from the published CSV. The independently verified one-to-one crosswalk in `source-aliases.csv` matches the exact certification string and front/back side. An extension does not establish the file format. `scans.csv.gz` preserves both the metadata filename and the on-disk filename, the SHA of the original payload, and which batch processed it. `supplemental.jsonl.gz` contains decisions only for original image members excluded by the first run's filename-extension filter. Each supplemental input uses the same pinned model, single-image preprocessing and paired recognition policies. No existing worker image is processed twice.

For an independent compact-results replay after downloading the official recovery ZIP and checking its digest, run `python3 recognition-service/full-benchmark/verify_replay.py --labels truth.csv --results extracted-results`. This rebuilds all protected and per-language metrics, per-print weighting, cross-split duplicate checks and the original default decision from the archived decision fields and separately generated truth manifest.

## Learning from the development scans

[Measured findings and regression cases](../../docs/releases/cardcorpus-full-archive-20261129/learning/README.md). Use `learning.py build --scores scans.csv.gz --output learning` to derive cases from the independently labelled development fronts in a results file. The builder excludes originally protected families, global byte duplicates and known source conflicts. `learning.py check --cases learning/cases.csv --scores later-scans.csv.gz` compares a later set of predictions on the same source images against the saved cases. These files inform development and cannot establish held-out accuracy.
