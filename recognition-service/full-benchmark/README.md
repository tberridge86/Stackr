# Stackr full physical-scan evaluation

Compare the owner scanner from PR 471 and its candidate language disambiguation policy on the same pixels. The archive contains 26,046 labelled physical cards and 52,092 front/back JPEGs. The app receives no filename, label, expected language, paired front or grading record. It searches the pinned CardCorpus index across all languages.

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
