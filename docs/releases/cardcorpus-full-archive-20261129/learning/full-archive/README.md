# Full-archive development learning

Built from the official completed archive results, independently replayed with the corrected scorer at `113f593937f36e44eb5e21153876e4f16380842e` on 30 November 2026. The official archive artifact SHA-256 is `e76292f44453fe0c687df5d5ed45ba03023a8f075c8779fc95b64994f8092aed`.

This comparison is the original baseline versus `linked-print-evidence-v1`. It is separate from the earlier 988-image `text-review-rank-v2` experiment. The selected records were originally assigned to development, have independent exact labels, and exclude globally duplicated or known conflicting source images. No protected outcomes were used to select these learning cases.

## Measured development results

| Measure | Baseline | Linked-print evidence |
| --- | ---: | ---: |
| Exact first suggestion | 16,847/18,651 (90.33%) | 17,687/18,651 (94.83%) |
| Exact entry in first five | 18,323/18,651 (98.24%) | 18,499/18,651 (99.19%) |
| Print-balanced exact first | 88.875% | 92.903% |
| Wrong strong suggestions | 4 | 4 |

The cohort contains **18,651 clean development images across 3,982 exact entries**. There were **843 corrected first choices and 3 lost first choices**, a net gain of 840. The four wrong strong suggestions were already present in the baseline; there were no newly wrong strong suggestions. There were no processing errors in this cohort.

## Remaining repair work

- 964 first choices remain wrong or absent.
- 812 of those still contain the correct printing within the first five: 809 unresolved ranking misses plus the three lost first choices.
- 152 need the expected printing retrieved into the first five.
- The remaining first-choice errors comprise 878 wrong-language choices, 61 wrong-set choices in the correct language, nine wrong entries in the correct set, and 16 missing suggestions.

All three newly lost first choices remain unresolved, with the correct English printing ranked second:

| Original source file | Expected printing | Revised wrong first |
| --- | --- | --- |
| `75215962_front.jpg` | `english/ex-crystal-guardians/100` | `german/ex-crystal-guardians/100` |
| `75382327_front.jpg` | `english/plasma-freeze/111` | `french/plasma-freeze/111` |
| `95628490_front.jpg` | `english/silver-tempest/186` | `german/silver-tempest/186` |

## By language

| Language | Images | Baseline exact first | Updated exact first |
| --- | ---: | ---: | ---: |
| Japanese | 9,281 | 9,101 | 9,109 |
| English | 9,247 | 7,652 | 8,477 |
| German | 59 | 43 | 44 |
| Simplified Chinese | 29 | 28 | 28 |
| Korean | 15 | 15 | 15 |
| Spanish | 8 | 1 | 6 |
| Italian | 7 | 5 | 6 |
| French | 3 | 1 | 1 |
| Polish | 1 | 0 | 0 |
| Indonesian | 1 | 1 | 1 |

Traditional Chinese has no eligible image in this development cohort. Small language samples cannot establish language-wide accuracy.

## Saved cases and continuity

`cases.csv` contains **4,513 deterministic regression cases**, preserving distinct print/case/strong-error categories. This includes previous successes, corrected choices, outstanding ranking/retrieval problems, and the three regressions. These are versioned evaluation cases, not newly trained model weights.

`fixed-case-check.json` records the original 970-case replay: **895 previous corrections/successes preserved, 75 still to fix, zero failures**. The original 970-case pack remains unchanged; this full-archive pack adds coverage beside it. `regressions.json` records the three new development failures with original payload hashes.

## Release interpretation

These are development measurements, not unseen-card or Ricoh-device accuracy. The independently protected archive score is reported separately in the full-archive result. The default remains baseline: 132 published back-image records are absent, so the original coverage gate does not pass. The stronger evidence policy also adds seven strong back-label mistakes on the full source controls. No deployment, inventory mutation, policy activation, hardware test or mobile release is claimed.
