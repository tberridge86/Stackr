# Independent scanner evidence source audit — 30 November 2026

## Cohort ready for inference

**94 unchanged original photographs, frozen before any scanner prediction:** all 47 publisher-authentic fronts and47 publisher-authentic backs from [stevelohwc’s source](https://huggingface.co/datasets/stevelohwc/pokemon_card_image_for_authenticity_classification), revision `91851c4aa6644071f7b0cf7f43ea1305f8bd1af1`.

`cohort-frozen.json` SHA256: `8e638278731d551bdacb37357d0947082388bab74fc8d8253618bbe8b4f7bd5b`. Freeze time: 2026-11-30T11:20:21.176350Z.

The publisher supplies side and authenticity-category labels only. We independently transcribed exact print identity from each front’s visible name, language, set code and collector number. Root separately reviewed all 47 front labels before freeze. All 47 backs were visually checked as backs. Every front maps to one row in the pinned CardCorpus catalogue; no scanner predictions were consulted.

| Property | Verified value |
|---|---:|
| Full source rows |290|
| Publisher-authentic fronts / backs |47 /47|
| Publisher-counterfeit fronts / backs, not selected |98 /98|
| Frozen front photographs |47|
| Unique exact front print IDs |39|
| English front images |46|
| Japanese front images |1|
| MEG English / MEE English energy / M1L Japanese |42 /4 /1|
| Ambiguous front print labels |0|
| Separate back controls |47|
| Total downloaded source bytes |168,868,893|
| Distinct source SHA256 hashes |94|
| Exact source-byte overlap with old archive |0|
| Old archive rows / distinct SHA256 hashes checked |51,965 /51,689|

The source dataset card declares MIT in its YAML. The downloaded README, labels.csv and metadata.jsonl match Git blob IDs in the pinned source tree; all 94 image files match their pinned LFS SHA256 and byte sizes. The source card’s language=en field is incomplete: one front is Japanese Vulpix, M1L010/063, mapping to `japanese/mega-brave/010`.

**Evaluation scope:** run unchanged original files through normal scanner image loading, including EXIF handling. Contact sheets contain display-only crops/resizing to make labels readable; they are not inference inputs. Score47 fronts for exact print identity and47 backs separately for inappropriate front-identity acceptance. Finish, condition, authenticity and grading are not labelled. Publisher-authentic is a source category, not an independent authenticity verification.

These are mostly clear tabletop photographs of one recent English expansion, four energy cards and one Japanese card. Some cards have foil glare; one is held in a hand and one sits on a laptop. There are repeated print identities and unknown physical-card reuse. The cohort provides useful independent-source evidence but cannot establish broad phone robustness, Ricoh-device performance, zh-tw/ko support, or lack of overlap with upstream model training.

## Downloaded additional board dataset

[University of Liège TCG-AR](https://github.com/ULiege-VIULab/tcg-ar), revision `ee69f2f5a1dc128e3a2932a33b90268f3a530285`, links its real evaluation archive via the authors’ download script. The local ZIP is 168,692,834 bytes, SHA256 `fb1219340cfc4344f61bb1819ee70e47573043ea69815e06bf6fd1a0d2edbf38`. This is an observed local digest; no official upstream checksum was located.

The archive contains51 real 1920×1080board images with832 quadrilateral annotations:636 known card-ID labels and196 unknowns, covering214 distinct known IDs. All 51 identity annotation files match the pinned repository after whitespace normalization. Their byte differences are line-ending/whitespace differences. Identity rows contain8 corner coordinates, a PokémonTCGAPI card ID, difficulty and orientation.

The first inspected board is French, while supplied identity labels are English PokémonTCGAPI reference IDs. Exact-language labels therefore need independent correction before scoring. A crop using the supplied corners and orientation is an **oracle-localized/oriented recognition test**, not full single-card scanner performance. Whole-board images can serve as a separate multi-card control test. Neither is included in the frozen94 image cohort.

The repository declares GPL-3.0 and CITATION.cff lists GPL-3.0-or-later, with instructions to cite code or data. No separate photo licence was located. Dataset publication is not proof of all underlying artwork rights or of unseen-by-CardCorpus status.

## Sources rejected from the current cohort

| Source | Observed material | Reason |
|---|---|---|
| [Artur-Gar classical-CV project](https://github.com/Artur-Gar/pokemon-card-identification-computer-vision), pin `29988d5847dc888df25ea51b26f2d2fe5c95b9a4` |29 real query photos and29 CSV mappings |No explicit licence found; French query photos target English reference filenames; multiple filename typos and one ambiguous set filename. Not ready exact-language ground truth.|
| [CardCorpus scanner examples](https://github.com/cardcorpus/pokemon-card-scanner), pin `f5363cb51363078b3e58a568ddededacec24a820` |6 photo/JSON example pairs including multilingual binders |Vendor regression examples do not supply independent evaluation evidence.|
| Simplified-Chinese and Korean catalogue repositories found in the search |Clean artwork or metadata |Not real camera captures.|

No usable Traditional-Chinese or Korean exact-labelled real-capture source was verified in the bounded search. The practical next dataset is a consented collection of real app/Ricoh captures with printing-level correction labels and frozen capture/physical-card groups. More catalogue art alone will not fill this evidence gap.

## Files

- `cohort-frozen.json` and `cohort-frozen.csv`:94 image roster, unchanged-source hashes/URLs, exact front labels and separate back controls.
- `authenticity-download-manifest.json`:download verification and prior-archive byte-overlap flags.
- `authenticity-README.md`, `authenticity-labels.csv`, `authenticity-Images-metadata.jsonl`, `authenticity-pinned-api.json`:pinned provenance evidence.
- `authentic-fronts-sheet-1.jpg` through`-6.jpg`, `authentic-backs-sheet-1.jpg` and`-2.jpg`:visual review aids only.
- `source-audit.json`:structured pins, counts, limitations and supporting metadata hashes.
- `tcgar-observed-inventory.json`:independent archive/annotation inventory.


## Post-freeze input compatibility finding

The untouched original-input run exposed a format problem: root reported all 94 files rejected by the unchanged JPEG/PNG decoder before visual search. Independent inspection confirms **all 94 are MPO containers with two frames**, despite `.jpeg` filenames. Frame 0 is RGB and marked as the primary image; frame 1 is half-resolution grayscale. There are 92 originals at 4032×3024 with EXIF orientation 6, plus two hand-held photographs at 1536×2048 without an orientation tag.

A separate secondary arm retains all 94 images and frozen labels. It uniformly selects frame 0, applies EXIF orientation, converts to RGB and exports lossless PNG at original upright dimensions. Independent review verified all 94 PNG pixel hashes against the upright original primary-frame pixels: exact equality, one RGB frame, no remaining orientation tag, unchanged identities and source mappings. The normalizer does not crop or choose a card using the labels. The unchanged mobile import subsequently performs its usual resize/JPEG encoding.

The normalization manifest SHA256 is `29b6a30ae778e049e520608950b0df413345bd491f6d5461737c3a3404a4341d`. Detailed verification is in `normalization-review-receipt.json`. Raw decode failures remain an input-compatibility result and must not be replaced by normalized recognition results. In particular, card-back decode errors are not successful card-back rejection. Actual app and Ricoh export behavior remains untested.
