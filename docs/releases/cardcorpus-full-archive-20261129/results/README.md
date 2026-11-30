# Stackr physical-card scan results

Stackr processed 51,965 of 51,965 images verified in the pinned archive. The publisher's 52,092 metadata rows include 132 without an image. The archive contains 5 images without a metadata row.

The original workers processed 51,942 images. The supplemental batch processed 23 additional images. 202 records used a different filename extension in metadata; the audit checked the certificate, side and original bytes.

The release decision selects **baseline**. The comparison tests catalogue entry, set, collector number and language. Finish, first-edition stamp, condition, grading and scanner hardware were outside the measurement.

## Exact identification on held-out card fronts

The test contains 2,610 scoreable fronts across 722 distinct catalogue entries and 264 groups of related artwork. Each scan contributes once to the first two columns. The print-balanced score gives every distinct catalogue entry equal weight.

| Scanner policy | Exact first suggestion | Exact in first five | Print-balanced first | Correct strong suggestions | Wrong strong suggestions |
|---|---:|---:|---:|---:|---:|
| Baseline | 2,399/2,610 (91.92%) | 2,556/2,610 (97.93%) | 89.62% | 1,076 | 0 |
| Printed evidence | 2,504/2,610 (95.94%) | 2,589/2,610 (99.20%) | 93.14% | 1,496 | 0 |
| Review only | 2,504/2,610 (95.94%) | 2,589/2,610 (99.20%) | 93.14% | 1,076 | 0 |

## Held-out results by language

| Language | Scans | Baseline exact first | Printed evidence exact first | Review only exact first |
|---|---:|---:|---:|---:|
| english | 1,355 | 1,171/1,355 (86.42%) | 1,272/1,355 (93.87%) | 1,272/1,355 (93.87%) |
| japanese | 1,229 | 1,208/1,229 (98.29%) | 1,212/1,229 (98.62%) | 1,212/1,229 (98.62%) |
| zh-hans | 11 | 11/11 (100.00%) | 11/11 (100.00%) | 11/11 (100.00%) |
| german | 9 | 5/9 (55.56%) | 5/9 (55.56%) | 5/9 (55.56%) |
| korean | 5 | 4/5 (80.00%) | 4/5 (80.00%) | 4/5 (80.00%) |
| french | 1 | 0/1 (0.00%) | 0/1 (0.00%) | 0/1 (0.00%) |

## All available images

| Input | Images | Baseline | Printed evidence | Review only |
|---|---:|---:|---:|---:|
| Exactly labelled fronts, correct first | 21,835 | 19,736 | 20,724 | 20,724 |
| Known non-TCG fronts, wrong strong suggestions | 722 | 0 | 0 | 0 |
| Card backs, wrong strong suggestions | 25,914 | 42 | 49 | 42 |
| Fronts with unresolved identity, strong suggestions of unknown correctness | 3,494 | 1,571 | 1,620 | 1,571 |

The source attached identical image bytes to both front and back filenames for 129 front-labelled files and 126 back-labelled files. After excluding those conflicts, 25,788 back-labelled controls remain. Wrong strong suggestions on those controls were 6 for baseline, 6 for printed evidence, and 6 for review only.

Inspection of the source images found 63 records that repeat a cropped PSA logo and 116 front-labelled records that repeat one baseball-card photograph. The per-image ledger flags both payloads. Photo counts therefore include images unsuitable for identifying a Pokémon printing.

0 image processing errors. Exact first suggestions across all labelled fronts, including development exposures, were 19,736/21,835 (90.39%) with the baseline and 20,724/21,835 (94.91%) with printed evidence.

The identical-image check moved 10 protected families into development and excluded 1 distinct image hashes with conflicting front labels.

## Default policy decision

- **linked-print-evidence-v1**. Missing archive inputs. 7 newly wrong strong suggestions on all backs.
- **linked-print-review-v1**. Missing archive inputs.

The benchmark ran Stackr’s image-import preprocessing and owner recognition code. It did not test a Ricoh feed, a live phone camera or a production deployment. Overlap with CardCorpus's third-party training data is unknown.

The results package includes the per-image scores in `scans.csv.gz`, publisher records with no image in `metadata-only.csv`, the full per-language metrics in `report.json`, the decision in `decision.json`, and the audit inputs in `source-audit.json`.

