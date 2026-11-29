# Private CardCorpus recognition

The owner scanner accepts a camera or imported card front. The backend authorises the owner and forwards the image to the private recognition service. The result carries a CardCorpus print ID, set, language, collector number and model revision. The owner can review suggestions. An external print ID is never a Stackr inventory or variant ID.

Use the pinned optional dependencies in `requirements-cardcorpus.txt` in the Python 3.12 owner service. The existing owner package builder accepts `--cardcorpus` to add these to its Docker context. Download the upstream snapshot into a dedicated read-only directory:

```sh
hf download cardcorpus/pokemon-card-scanner --revision 7023a525f30e7f5c09a7d0f74a0aeabc3a0167be --local-dir /models/cardcorpus
```

Set `STACKR_CARDCORPUS_DIRECTORY=/models/cardcorpus`. The implementation checks the published model and index checksums against a pinned manifest. It loads once when the first authorised request arrives. Allow memory for the decoded lookup index, models and existing SigLIP gallery. Keep the existing owner token and access controls. For local standalone CardCorpus runs, start the same ASGI app with just the CardCorpus directory and owner service token. The existing SigLIP endpoint requires its own model and gallery.

The recogniser searches all indexed languages using local embeddings, print reranking and number reading. If the language model strongly disagrees, the engine can reorder candidate prints; any language correction or conflict remains marked for review. Remote reference-image verification is disabled. Each request expects one card; multiple cards and backs are unresolved. A strong result is still a review suggestion. The app makes no physical-finish or grade claim. Disabling the CardCorpus directory disables that endpoint.

Source: [CardCorpus Scanner](https://github.com/cardcorpus/pokemon-card-scanner/tree/f5363cb51363078b3e58a568ddededacec24a820). [Model and index, including the provider notices and DINOv3 licence](https://huggingface.co/cardcorpus/pokemon-card-scanner/tree/7023a525f30e7f5c09a7d0f74a0aeabc3a0167be). Built with DINOv3.

## Comparing language-sensitive print recognition

`CardCorpus.identify_pair(image_bytes)` returns the PR 471 baseline and the `linked-print-evidence-v1` proposal. They share the initial all-language search, image fingerprint, collector-number reading and language classifier output. The proposal reads the printed language mark when it can distinguish visually close, catalogue-linked translations. It searches additional images of those translations, including prints beyond the first five. An exact printed set code, language mark and collector number can yield a review candidate. A language-classifier correction alone remains unresolved. Clear baseline suggestions, inputs without a reliable number, and cards with only a Pokédex number keep their baseline result.

The owner endpoint uses the baseline by default. The candidate uses the same response contract and can be selected with `STACKR_CARDCORPUS_PRINT_POLICY=linked-print-evidence-v1` after evaluating protected physical scans. Clearing that setting restores the baseline. The model snapshot stays the same across both policies.


A second, prespecified alternative, `linked-print-review-v1`, can reorder the first five review suggestions using the same paired output. It preserves every baseline strong decision and leaves every previously unresolved scan unresolved. An unchanged print order preserves the complete original response. Use `review_only_result(baseline, candidate)` to score this policy from the same run, without additional inference. It can be selected through `STACKR_CARDCORPUS_PRINT_POLICY` under the same release gate.
