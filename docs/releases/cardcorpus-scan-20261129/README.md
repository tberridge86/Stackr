# Stackr owner scanner · real card identification

On 29 November 2026, the first suggestion matched the exact CardCorpus print on 58 of 63 eligible scans in the initial cohort and 15 of 16 previously unseen prints in a separate holdout. One additional out-of-catalogue Topsun card was included as a negative control. [Results for all 80 scans](results.csv)

| Final recognition path | Initial cohort | Blind holdout |
|---|---:|---:|
| Exact first suggestion | 58/63 (92.1%) | 15/16 (93.8%) |
| Wrong first suggestion | 5 | 1 |
| Strong suggestions, all correct in this batch | 21 | 4 |
| Marked unresolved, requiring comparison | 42 | 12 |
| Correct print among up to five suggestions | 60/63 | 16/16 |

The strong-result row and the unresolved row describe the app's confidence. An unresolved scan can still display the right first choice. The six wrong first choices were all marked unresolved, and all six had the wrong printing language. English Bulbasaur 166/165 from 151 was assigned its Indonesian counterpart. The Topsun Charizard was unresolved but still displayed a misleading TCG suggestion. Across both cohorts, English scored 42/47, Japanese 28/28, Simplified Chinese 2/3 and German 1/1 on exact first suggestion. These are small, uneven samples. Physical finish, condition and grade were outside the scoring definition.

## Method and reproducibility

- **Source:** [Public physical scans and independent labels](https://huggingface.co/datasets/jyesr/pokemon-tcg-grading/tree/02e6b335b59b67e2d2df678ce8fcff4b1a0b1d8a). From each of eight archives, take the first eight front images with a labelled set and number, skipping repeated set/number pairs within that archive. Two physical copies of the same Squirtle occur across archives. The initial cohort was fixed before predictions.
- **Holdout:** In each archive, start at the 512-byte boundary at its midpoint. From the next 8 MiB, take the first two complete, labelled front images with distinct set/number pairs absent from the initial cohort. All 16 expected print IDs were distinct from those in the original cohort.
- **Answer key:** Labelled language, set, subject and number were matched independently to the [pinned CardCorpus catalogue](https://github.com/cardcorpus/pokemon-card-dataset/tree/28ee9506f4c291c3f219600c0231a0724744f6b3). Exact requires the correct language, set and card entry. This handles vintage Japanese cards with no printed collector number. The app received image bytes alone.
- **Run:** Stackr source revision `81fea13a3df28e9c351ecebc203de78e0da63282`, model/index revision `7023a525f30e7f5c09a7d0f74a0aeabc3a0167be`. Python prepared full-frame JPEGs with a maximum long side of 1600 px and JPEG quality 90 to approximate the Expo import path. Requests passed through the app's real Express owner scan route and the real private ASGI recognition endpoint, using an isolated test owner and in-memory HTTP transport. Both services ran locally with external IP sockets blocked. All 80 returned HTTP 200. No serial number, expected language, set filter, catalogue label or filename was provided to inference.
- **Adjustment:** Before activating the model's language-based reranking the initial cohort scored 51/63 first suggestions. The initial cohort informed the change. The 16-card holdout was first run after the policy was fixed. The archive provides no evidence about overlap with the third-party model's original training data.
- **Applicability:** These are cropped physical card fronts. The test excludes phone autofocus, live camera framing, Ricoh feeding, installed Expo behaviour, automatic inventory entry and production network latency. A strong suggestion still requires owner review.

To repeat a batch against a configured Stackr owner API, extract the matching front JPEGs under their original filenames, provide a signed-in owner's access token through `STACKR_OWNER_ACCESS_TOKEN`, then use the included client:

```sh
python recognition-service/cardcorpus_batch.py --api-origin https://YOUR-STACKR-API --images /path/to/fronts --labels docs/releases/cardcorpus-scan-20261129/results.csv --output fresh-results.csv
```

The client validates each source image against the SHA-256 in the CSV before sending it. The released test evidence contains measurements and source file identifiers. Images stay with their publisher.
