# Additional archive robustness evidence

Computed on 30 November 2026 from the immutable completed archive results at source commit `2ae01ec944a3acbfabc3a8b536d443d752bc1a5c`. This is additional analysis of the existing archive, not a new image cohort, model inference run, learned policy or deployment.

## Is the ranking gain spread across artwork groups?

The protected cohort has **2,610 images, 2,609 distinct byte hashes, 722 exact printings and 264 artwork families**. The linked-print policies correct 105 first choices and lose none. Those gains occur on **105 distinct image hashes, 52 printings and 48 families**: 101 English images and four Japanese images. The largest gain family contributes nine images; the five largest contribute 35/105. The observed gain is not driven by a single repeated photograph, but the language evidence remains heavily concentrated in English.

Whole-family paired resampling retains all images and printings of each selected artwork family together. Both policies use the same resample. It therefore accounts for one important source of dependence that ordinary image-by-image resampling would ignore.

| Protected measure | Observed improvement | 95% percentile family-bootstrap interval |
| --- | ---: | ---: |
| Exact first suggestion | +4.02 percentage points | +2.85 to +5.42 points |
| Print-balanced exact first | +3.51 percentage points | +2.48 to +4.68 points |

These intervals describe sensitivity to resampling the observed archive families. The archive is not a random sample of future Ricoh/phone captures, and upstream model training overlap is unknown. They do not account for label error and are not population-wide or device-accuracy guarantees. The exact full-archive counts themselves have no sampling uncertainty: they are a census of these recorded decisions.

## Language-specific evidence

| Language | Protected images | Baseline first | Improved first | Paired gain | Family-bootstrap interval for gain |
| --- | ---: | ---: | ---: | ---: | --- |
| English | 1,355 | 1,171 | 1,272 | +7.45 points | +5.18 to +9.97 points |
| Japanese | 1,229 | 1,208 | 1,212 | +0.33 points | +0.00 to +0.80 points |

The remaining protected samples are Simplified Chinese 11, German nine, Korean five and French one; Traditional Chinese has zero. No broad language-level performance claim follows from these small/absent cohorts. This analysis did not fit any correction to protected examples.

## Review workload is still substantial

| Policy | Strong suggestions / all protected fronts | Images still marked for review | Correct first within reviewed images | Correct somewhere in five within reviewed images |
| --- | ---: | ---: | ---: | ---: |
| baseline | 1,076/2,610 (41.23%) | 1,534 (58.77%) | 1,323/1,534 (86.25%) | 1,480/1,534 (96.48%) |
| linked-print-evidence-v1 | 1,496/2,610 (57.32%) | 1,114 (42.68%) | 1,008/1,114 (90.48%) | 1,093/1,114 (98.11%) |
| linked-print-review-v1 | 1,076/2,610 (41.23%) | 1,534 (58.77%) | 1,428/1,534 (93.09%) | 1,513/1,534 (98.63%) |

The review-only policy improves the order presented to people but deliberately keeps the baseline's strong decisions. It therefore does **not** reduce the number marked for review. Of its 1,534 reviewed fronts, 1,428 already show the correct card first, 85 need another choice from the first five, and 21 need a choice outside that shortlist. These counts measure scanner review status; an initial manually confirmed app pilot should still require the user to confirm all cards and physical finishes.

## Zero protected strong errors does not mean zero future risk

No wrong strong suggestion was observed on the 1,076 baseline/review-only strong protected fronts or the 1,496 evidence-policy strong protected fronts. The accepted cases span only 164 artwork families for baseline/review-only and 184 for the evidence policy.

The JSON contains explicitly qualified one-sided 95% zero-event reference bounds. If the individual accepted images were independent, identical-probability trials, their nominal upper bounds would be 0.278% and 0.200%. That independence assumption is inappropriate to take for granted here. Under an independent-family model, the corresponding upper bounds for a **family containing at least one strong error** would be 1.81% and 1.61%. Those have a different denominator and do not bound per-image deployment risk. Neither model corrects archive selection or unknown pretrained-model overlap. The practical conclusion is that fresh capture evidence is still required.

| Negative controls | Images | Baseline wrong strong | Evidence wrong strong | Review-only wrong strong |
| --- | ---: | ---: | ---: | ---: |
| All back-labelled files | 25,914 | 42 (0.1621%) | 49 (0.1891%) | 42 (0.1621%) |
| Backs excluding known cross-side byte conflicts | 25,788 | 6 (0.0233%) | 6 (0.0233%) | 6 (0.0233%) |
| Labelled non-TCG fronts | 722 | 0 (0.0000%) | 0 (0.0000%) | 0 (0.0000%) |

The six remaining back errors are six distinct images. Excluding the independent cross-side conflicts does not erase the original raw-control result or allow the original promotion gate to be rewritten. On clean backs, all three policies also return some suggestion on 430/25,788 images, even though only six receive strong status. Any suggestion and a wrong strong suggestion are different events.

Across all 21,835 mapped fronts, including development, there are five wrong strong suggestions for every policy. Excluding known cross-side conflicts leaves four. These are not the protected-only result. For 3,494 fronts without an independently resolved exact identity, strong-suggestion correctness is unknown: baseline/review-only emit 1,571 strong suggestions and the evidence policy emits 1,620. Those rows must not be silently counted as correct or added to exact-print accuracy.

## Source-conflict sensitivity

Removing nine protected front rows that share image bytes with back-labelled rows leaves 2,601 fronts. Baseline exact first is 2,391; both alternatives score 2,496. The same 105 gains and zero losses remain. This supplementary sensitivity does not alter the official protected cohort or its original release decision.

## Reproduction and validation

`archive_robustness.py` requires Python and NumPy. It verifies SHA-256 for all three frozen inputs, derives counts directly from `scans.csv.gz`, and asserts agreement with the official report for the full protected cohort, each observed language and all mapped fronts. It also checks the source-conflict sensitivity and fixed negative-control counts. The script performs 20,000 deterministic whole-family resamples per main population, using seed 20261130 for all protected fronts, 20261131 for English and 20261132 for Japanese. Percentile endpoints use NumPy's linear quantile method.

```sh
python archive_robustness.py --results docs/releases/cardcorpus-full-archive-20261129/results --output /tmp/stackr-archive-robustness
```

Outputs are `archive_robustness.json`, this report, and `protected_family_summary.csv`. The JSON records source hashes, software version, all denominators, paired changes, sampling assumptions and intervals. The family CSV contains aggregate counts rather than source photos. No runtime code, policy default, inventory, deployment or automation is changed.

The selected default remains baseline. The original completeness/negative-control gate did not pass. `text-review-rank-v2` is a separate development experiment and is absent from this comparison. This analysis supplies no Ricoh hardware, live app, throughput or cost measurements.
