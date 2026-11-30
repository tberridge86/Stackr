# StackR scanner: completed archive evidence and app handoff

Verified and preserved on 30 November 2026. This is the final evidence index for PR #472, stacked on PR #471. The source default remains **baseline**. The archive benchmark is complete; a production release and physical Ricoh/device acceptance are separate work.

The [30 November additional evidence](../cardcorpus-extra-evidence-20261130/README.md) adds independent-source photographs, a raw-image format compatibility finding, family-level robustness analysis and a reproducible audit of the normal production scanner. Its application sequencing supersedes the owner-only emphasis in the original rollout plan. The archive results and failed promotion decision below remain unchanged.

## Final measurement

All **51,965 physically available images** were processed, with zero processing errors. All 96 original scan workers and eight index jobs succeeded. The original aggregation failed on metadata/filename disagreement; the audited [aggregation-only recovery](https://github.com/tberridge86/Stackr/actions/runs/46313848263) completed successfully. No second full inference run was started.

The official results ZIP has SHA-256 `e76292f44453fe0c687df5d5ed45ba03023a8f075c8779fc95b64994f8092aed`. Its nine result files are retained byte-for-byte in [results](results/README.md). The [verification receipt](results/verification.json) records the official digest, original artifact provenance, pinned inputs, corrected scorer replay, and development learning hashes.

Replaying all 51,965 compact decisions with the corrected scorer at `113f593937f36e44eb5e21153876e4f16380842e` reproduced every group metric, the duplicate audit, and the baseline release decision. A second local replay from the publication checkout also matched. This replay verifies the published decisions and scorer; it is not fresh image inference.

| Protected exact-print measure | Baseline | Linked-print evidence | Review-only policy |
| --- | ---: | ---: | ---: |
| Exact first suggestion | 2,399/2,610 (91.92%) | 2,504/2,610 (95.94%) | 2,504/2,610 (95.94%) |
| Exact within first five | 2,556/2,610 (97.93%) | 2,589/2,610 (99.20%) | 2,589/2,610 (99.20%) |
| Print-balanced first | 89.620% | 93.135% | 93.135% |
| Correct strong suggestions | 1,076 | 1,496 | 1,076 |
| Wrong strong suggestions on these fronts | 0 | 0 | 0 |

The protected cohort contains 722 distinct catalogue entries in 264 artwork families. Both alternatives correct 105 first choices and lose none here. Their 4.02 percentage-point gain does not establish equivalent accuracy on new phone photographs or a Ricoh feed. Most evidence is English and Japanese; the other languages have small samples, and Traditional Chinese has none. Third-party model training overlap with this public source is unknown.

## Why the default remains baseline

The original promotion requirement was 52,092 metadata records including 26,046 backs. The source contains 132 fewer back images and five extra fronts without metadata. The original completeness requirement therefore fails for both alternative policies.

On all 25,914 back-labelled controls, wrong strong suggestions are 42 baseline, 49 linked-print evidence, and 42 review-only. The evidence policy adds seven. After independently excluding 126 back files whose bytes also appear under front filenames, the comparable counts are six for each policy on 25,788 controls. This sensitivity result is useful context; it does not replace the original gate or erase its outcome. See [decision.json](results/decision.json) and [source audit](results/source-audit.json).

The review-only policy is a promising candidate for a separately specified, manually confirmed app pilot because it preserves baseline strong-response behaviour. It has not been promoted by this benchmark. Any fresh-device acceptance protocol must be documented before its new results are examined, without rewriting this failed gate.

## What learning is retained

| Evidence pack | Population and comparison | Result | Purpose |
| --- | --- | --- | --- |
| [Initial development pack](learning/README.md) | 2,624 development fronts; baseline to linked-print evidence | 76 corrections, zero losses; 970 fixed cases | Preserve the first measured improvements |
| [Text-ranking replay](learning/print-ranking/README.md) | 988 distinct selected development images; linked-print evidence to `text-review-rank-v2` | 895 to 910 exact first choices; 15 corrections, zero losses | Separate targeted experiment; not the protected archive score |
| [Full development pack](learning/full-archive/README.md) | 18,651 originally development, independently mapped, globally clean images | 16,847 to 17,687 exact first choices; 843 corrections and three regressions | 4,513 deterministic cases for future engineering |

The full-archive predictions were checked against the unchanged original 970-case pack: 895 earlier successes/corrections remain correct, 75 remain to fix, and the check has zero failures. Both case packs remain retained. The additional 4,513 cases cover successes, improvements, outstanding ranking and retrieval misses, and three newly lost first choices. The packs overlap and must not be added together as independent examples or gains.

These assets preserve engineering knowledge. They are not newly trained weights and are not automatically consumed by a deployed app. Future algorithm changes need fresh inference against the fixed development cases, followed by an independent release evaluation. Replaying old predictions alone cannot establish a new algorithm's accuracy.

## App continuation

The next product outcome is **scan/import → confirm the exact StackR catalogue card → choose finish → save to a binder**. The [app rollout plan](app-rollout-plan.md) records the current integration gaps, the smallest useful implementation, private correction handling, Ricoh batch ingestion, and measured scaling steps.

The [29 November handoff](validation-handoff.md) is retained as historical context with its completion status added. PRs #471 and #472 were open and unmerged when this publication was prepared. This publication adds evidence and an implementation plan; it does not deploy a service, publish an app build, change inventory, or activate a challenger policy.
