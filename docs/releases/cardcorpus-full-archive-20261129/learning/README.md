# What the development scans taught Stackr

Stackr often finds the right illustration across several languages. When an English Bulbasaur 166/165 from Scarlet & Violet 151 appeared Indonesian, the updated scanner put the English printing first and left it for review. The change uses the collector number and, where available, the printed set and language mark to compare visually similar printings. A language-classifier guess alone stays under review.

## What improved

The first measured development set contains 2,624 distinct, scoreable front images across 919 catalogue entries. It combines 2,556 eligible fronts from the first archive shard with the earlier pilot, which contributed 68 further eligible images. Ten images occurred in both. The evidence comes from 953 English, 1,668 Japanese, two Simplified Chinese and one German scan. No protected test examples were selected.

| Measure | Original scanner | Revised scanner |
|---|---:|---:|
| Exact first suggestion | 2,451 / 2,624 (93.41%) | 2,527 / 2,624 (96.30%) |
| Exact printing in the first five suggestions | 2,585 / 2,624 | 2,601 / 2,624 |
| Exact-first accuracy, each distinct print weighted equally | 89.48% | 93.63% |
| Correct strong suggestions | 1,081 | 1,368 |
| Wrong strong suggestions | 0 | 0 |

The revised scanner corrected 76 first suggestions and lost none in this set. English gained 75, from 793 to 868 correct on 953 scans. Japanese gained one, from 1,656 to 1,657 on 1,668. The Chinese and German samples are too small to judge a language-wide change.

## Where to improve next

Of the 97 remaining first-choice errors, 74 already contained the right printing at positions two through five. Ranking those candidates is the larger opportunity. English Mewtwo δ 12/113 from EX Delta Species illustrates the problem. Its French printing ranks first and the English one ranks second.

For the other 23, changing the order of the five suggestions cannot recover the card. Simplified Chinese Boss’s Orders 070/059 from Brilliant Counterattack is one example. Stackr offers the Portuguese Lost Origin printing TG24/TG30 and omits the correct entry. That case needs investigation earlier in the search.

Across the 97 misses, 91 first suggestions had the wrong catalogue language, four had the right language but a different set, and two had no suggestion. Those observations identify which outputs need investigation. They do not establish which model component caused the error.

## How the learning is retained

The case file contains 970 development regression cases. It retains a representative image per expected print, outcome type and wrong-strong status. It includes correctly handled cards so that fixing a difficult example cannot silently break a previously correct one. It also retains known wrong choices as explicit targets. In the first replay, the revised policy preserved all 895 previously correct case outcomes. The other 75 cases remain targets.

The source audit excludes repeated image bytes, conflicting front/back labels and known non-Pokémon placeholders. Only independently matched, originally development-labelled fronts enter this case file. The earlier pilot by itself had six wrong first suggestions on 79 scoreable fronts. The stricter duplicate filter excluded one additional, correctly recognised pilot image from this development set.

The improvement is a change to the print-selection logic. The pretrained model weights remain frozen. This development score does not establish live phone or Ricoh accuracy. The separate full-archive test retains its original promotion criteria.

[Per-image measurements](measurements.csv.gz) · [Regression cases](cases.csv) · [Machine-readable counts](learning.json) · [Original shard verification](shard-verification.json)

From the repository root, replay the saved cases using:

```sh
python3 recognition-service/full-benchmark/learning.py check \
  --cases docs/releases/cardcorpus-full-archive-20261129/learning/cases.csv \
  --scores docs/releases/cardcorpus-full-archive-20261129/learning/measurements.csv.gz
```

To test a later scanner version, supply its score CSV for the same source images. The check fails on missing cases, lost correct first suggestions, processing errors and newly wrong strong suggestions. A previously wrong case stays visible until it is fixed. The full held-out benchmark remains the check on generalisation.
