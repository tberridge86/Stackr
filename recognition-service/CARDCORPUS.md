# Private CardCorpus recognition

The owner scanner accepts a camera or imported card front. The backend authorises the owner and forwards the image to the private recognition service. The result carries a CardCorpus print ID, set, language, collector number and model revision. The owner can review suggestions. An external print ID is never a Stackr inventory or variant ID.

Use the pinned optional dependencies in `requirements-cardcorpus.txt` in the Python 3.12 owner service. The existing owner package builder accepts `--cardcorpus` to add these to its Docker context. Download the upstream snapshot into a dedicated read-only directory:

```sh
hf download cardcorpus/pokemon-card-scanner --revision 7023a525f30e7f5c09a7d0f74a0aeabc3a0167be --local-dir /models/cardcorpus
```

Set `STACKR_CARDCORPUS_DIRECTORY=/models/cardcorpus`. The implementation checks the published model and index checksums against a pinned manifest. It loads once when the first authorised request arrives. Allow memory for the decoded lookup index, models and existing SigLIP gallery. Keep the existing owner token and access controls. For local standalone CardCorpus runs, start the same ASGI app with just the CardCorpus directory and owner service token. The existing SigLIP endpoint requires its own model and gallery.

The recogniser searches all indexed languages using local embeddings, print reranking and number reading. If the language model strongly disagrees, the engine can reorder candidate prints; any language correction or conflict remains marked for review. Remote reference-image verification is disabled. Each request expects one card; multiple cards and backs are unresolved. A strong result is still a review suggestion. The app makes no physical-finish or grade claim. Disabling the CardCorpus directory disables that endpoint.

Source: [CardCorpus Scanner](https://github.com/cardcorpus/pokemon-card-scanner/tree/f5363cb51363078b3e58a568ddededacec24a820). [Model and index, including the provider notices and DINOv3 licence](https://huggingface.co/cardcorpus/pokemon-card-scanner/tree/7023a525f30e7f5c09a7d0f74a0aeabc3a0167be). Built with DINOv3.
