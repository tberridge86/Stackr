# Scanner validation continuation — 29 November 2026

## Completed on 30 November 2026

The continuation below is retained as the historical handoff. All 96 original scan workers finished successfully, the audited aggregation completed, and the official 51,965-image results were replayed through the corrected scorer. All metrics, duplicate reconciliation and the baseline decision matched. The [final evidence index](README.md), [original result files and verification receipt](results/README.md), and [4,513-case full-development learning pack](learning/full-archive/README.md) are now retained alongside the earlier experiments. The default remains baseline. The [app rollout plan](app-rollout-plan.md) records the next integration and real-device milestones.

## Original handoff

The exact-print ranking replay has finished. Its [verified results and reproducible decisions](learning/print-ranking/README.md) cover 988 distinct development images. The earlier linked-print policy placed the exact entry first on 895; the additional text-ranking policy placed it first on 910. It corrected 15 first choices, lost none, and produced no wrong strong suggestion in this cohort. All 467 existing strong responses were preserved in full. These measurements are a targeted development regression, not the protected full-archive result or Ricoh-device accuracy.

The original archive workers and their queued aggregation remain the sole full-archive run. Keep the baseline default while their final evidence is reconciled. This continuation does not deploy the recognition service, alter inventory, enable a scanner policy, or change the original promotion rules.

## Duplicate-label scoring repair

The scorer at `0f504812a41d61685bfba23db90ec9a563aaa006` still skipped a front's exact identity when it had no `art_family`. Two records with the same image hash and conflicting identities could therefore leave the family-bearing record in protected scoring. The release review in PR #472 had reported this defect.

The repaired `reconcile_input_hashes` records mapped and outside-catalogue front identities before applying the family-linkage guard. Conflicting front identities are excluded even when one record has no family. Family-based partitioning remains unchanged.

The regression exercises both a familyless mapped front and a familyless outside-catalogue front paired with a protected mapped record. It checks the conflicting hash, the complete input count, exclusion of both front identities, and removal from protected metrics.

Validation on this continuation:

- 11/11 full-benchmark unit tests passed, with no failures or skips.
- 7/7 CardCorpus service and ranking unit tests passed, with no failures or skips.
- `git diff --check` passed.
- The pinned metadata and reference catalogue were downloaded and checked against their declared SHA-256 digests. Regenerating the independent truth roster yielded 21,858 mapped front records: 18,740 originally assigned to development and 3,118 originally protected. Final duplicate-aware scoring can change the effective partitions.

These unit tests exercise source contracts and scoring. The separate 988-image ranking replay supplies real image-inference evidence.

## Full-archive continuation

1. Let [original run 46307671925](https://github.com/tberridge86/Stackr/actions/runs/46307671925), inference revision `a93ec72846bd823ba2974d8144e3946375875d3b`, finish its existing 96 workers. Retry only genuinely failed workers. Do not start another complete inference run. The original metadata-only score is expected to reject the source mismatch.
2. Obtain `full-archive-results` from [aggregation run 46313848263](https://github.com/tberridge86/Stackr/actions/runs/46313848263), at `c90131bc7c662fafbd9228ef1c539e4a1e3191bd`. Verify the ZIP against GitHub's official artifact digest. Its source scorer predates the familyless-identity repair.
3. Rebuild `truth.csv` from the pinned metadata and catalogue. Run `recognition-service/full-benchmark/verify_replay.py` from the current repaired branch against the official results. This independently replays all compact decisions through the corrected scorer. The source audit reports zero identical front hashes with different raw source labels, but equality of the corrected and published scores must be demonstrated, not assumed. If they differ, retain the original artifact, diagnose the difference, and identify corrected results separately.
4. Preserve the full per-image evidence, aggregate scores, decision, source ledgers and replay receipt in this release folder. Distinguish 51,965 actual images from 52,092 declared metadata records. The source has 132 missing back images and five additional fronts without metadata. All 23 previously excluded extension aliases have supplemental inference; do not rerun them.
5. Build the full development learning pack in a new `learning/full-archive` subfolder with `learning.py build`, then run `learning.py check` against the original fixed 970 cases. Preserve the existing first-development measurements, case pack and completed text-ranking replay. Use only originally development-labelled, independently mapped, globally clean images. Do not tune to protected outcomes.
6. Publish the measured result and release decision in PR #472. The original 52,092-file / 26,046-back promotion requirement remains unchanged. Missing source images are not processing failures, but the original gate still cannot pass without them. Record any additional performance or wrong-strong-suggestion blockers from the completed report.

The completed text-ranking experiment is `text-review-rank-v2`. The full archive compares the baseline with the separately prespecified `linked-print-evidence-v1` and `linked-print-review-v1` policies. Do not combine these experiments' denominators or treat the targeted text-ranking result as unseen validation.

## Delivery state

The matching work remains PR #472, stacked on #471. This record establishes a tested scoring repair and a verified development ranking result. Full protected scores, full-development learning, integration, deployment, the installed-app journey and a real Ricoh feed remain separate milestones. No hardware-specific accuracy claim is supported by these public archive image imports.
