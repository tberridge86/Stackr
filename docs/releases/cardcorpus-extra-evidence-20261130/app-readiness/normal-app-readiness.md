# Normal production scanner readiness: independent source check

Checked on 30 November 2026 against exact main revision `665523719b1d637ec4c06fbcbfd209e565a4a01f`. The requested product is the normal StackR scanner. This check does not substitute an owner-only scanner flow for that product.

## Findings

**The checked-in production profile has no enabled engine in the normal recognition orchestrator, and CardCorpus is not integrated into that normal path.** There are also separate local OCR and manual-candidate paths, so the evidence does not establish that every scanner interaction is dead. The installed binary, OTA revision and remote EAS build environment were not inspected.

| Boundary | Verified evidence | Meaning |
| --- | --- | --- |
| Normal route | `app/scan/index.tsx` renders `features/scan/ScanScreen.tsx`; that screen imports `identifyCardsDetailed` from the normal recognition orchestrator | This follows the ordinary scanner, not the owner-only experiment |
| Production flags | `localRecognitionEnabled=false`, `onDeviceEmbeddingEnabled=false`, `stackrRecognitionPrimary=false`, `localRecognitionShadowMode=false`, `legacyCloudFallbackEnabled=false`, `ximilarEmergencyFallback=false`; `stackrApiEnabled=true` | General API availability does not enable the recognition API engine |
| Exact-source routing probe | The actual flag resolver and orchestrator core return `rescan_required`, `RECOGNITION_ENGINES_DISABLED`, zero candidates and zero engine calls under that profile | Reproduces the routing consequence with controlled diagnostics/native boundaries; no image inference or live backend calls |
| Bundled model and catalogue | Actual readiness code returns `LOCAL_MODEL_BLOCKED`, `LOCAL_MODEL_MISSING`, `LOCAL_CATALOGUE_BLOCKED`, `LOCAL_CATALOGUE_MISSING` | The model manifest is unapproved, has no model binary/checksum, and the unapproved catalogue pack has zero embeddings; its 52 metadata rows are not usable embedding vectors |
| Existing normal API engine | Direct execution of the exact API-engine source with the real bundled manifests returns `STACKR_API_EMBEDDING_UNAVAILABLE` before its HTTP client is called | Turning the recognition-primary flag on alone would not repair this path; this engine first requires successful local embedding inference |
| Existing legacy engine | Exact source returns `LEGACY_SERVER_FALLBACK_REQUIRED` and zero candidates | It is a quarantined stub, not an available mobile fallback |
| CardCorpus | No CardCorpus reference in the normal scan screen, orchestrator wrapper/core or engine-ID type contract at this main revision | The separately benchmarked provider cannot improve ordinary production scans until it is actually connected to that path |

Source references: [production build profile](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/eas.json), [flag resolver](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/lib/recognition/featureFlags.ts), [orchestrator](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/lib/recognition/orchestratorCore.ts), [API engine](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/lib/recognition/engines/stackrApiV1.ts), [local readiness](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/lib/recognition/localOnDeviceInference.ts), [legacy stub](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/lib/recognition/engines/legacyEngine.ts).

## Local OCR needs a precise qualification

The separate local OCR matcher defaults on through `EXPO_PUBLIC_SCAN_LOCAL_OCR_MATCHER !== 'false'`. `ScanScreen` can bypass the orchestrator for a strong local match, and it retains weak/ambiguous local candidates for non-inventory flows after the orchestrator returns no candidates.

However, strong OCR matching requires independent artwork confirmation: `artwork-shortlist` evidence and visual similarity of at least 0.55. That confirmation uses a different on-device visual matcher, enabled only by `EXPO_PUBLIC_ON_DEVICE_VISUAL === 'true'`. This flag is absent from the checked production profile and therefore defaults off in the isolated profile evaluation. The visual matcher also needs its native ONNX runtime and a model path or bundled model. The inspected app/features/lib source has no call to register a bundled visual model beyond the setter's own definition.

Consequently, the source contains a strong-local-match branch, but this profile alone does not establish an operational strong OCR bypass. Manual or weak/ambiguous local candidates remain possible if their local catalogue and native OCR inputs are available. Actual installed configuration, cached catalogue availability and device accuracy are unmeasured.

Sources: [normal scanner branches](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/features/scan/ScanScreen.tsx), [OCR defaults](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/lib/config.ts), [OCR strong-evidence requirement](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/lib/localOcrCardMatcher.ts), [separate visual matcher](https://github.com/tberridge86/Stackr/blob/665523719b1d637ec4c06fbcbfd209e565a4a01f/lib/onDeviceVisualMatcher.ts).

## Public delivery observations are a separate layer

The coordinator's read-only HTTP receipts were independently read and hashed, not re-requested by this reviewer:

| URL | Observed on 30 November 2026, UTC | Result |
| --- | --- | --- |
| `https://api.stackrtcg.com/v1/health` | 11:14:26 request time | HTTP 200; gateway reports `ok` |
| `https://api.stackrtcg.com/v1/catalog/manifest` | 11:12:16 and 11:14:26 request times | HTTP 404; `downstream_404`, `Application not found` both times |
| `https://api.stackrtcg.com/v1/languages` | 11:12:23 request time | HTTP 404; `downstream_404`, `Application not found` |
| `https://pocketvault-production.up.railway.app/health` | 11:14:26 request time | HTTP 404; `Application not found` |

The healthy gateway route does not prove a healthy downstream catalogue/backend. These observations support a current delivery blocker at the recorded URLs and times. They do not establish loss of database contents, identify the precise deployment/configuration cause, or prove the state of every StackR screen. The separate Railway deployment inspection remains the coordinator's evidence and was not independently repeated here.

## Reproduction and scope

### Further infrastructure evidence collected by the coordinator

A subsequent read-only Railway environment-status request reports the configured production backend `pocketvault` as **offline with zero active deployments**. Its most recent deployment is `FAILED`. The retained build log from 20 October 2026 shows `onnxruntime-node` installation failing while downloading the GPU runtime package from NuGet, with `ETIMEDOUT` and `ENETUNREACH`. The [service status and exact build-log messages](railway-offline-and-build-failure.json) supplement the public 404 responses. They identify the recorded build failure; they do not establish every current recovery requirement or the full outage history. Existing staged changes were not applied.

### Source probe

The companion `normal-app-readiness.mjs` reads exact source bytes using `git show <revision>:<path>` and records SHA-256 and Git blob IDs for 16 files. It executes the unmodified flag resolver, orchestrator core, local readiness/inference blocked path, API-engine blocked path and legacy stub using Node 24.22.3's TypeScript stripping and VM module facilities.

Diagnostics, native-engine imports, type-only imports and the HTTP client are explicit test boundaries. The routing probe records zero calls under the production profile. An in-memory positive control selects a mock API engine once, proving that the call counter can observe engine execution. That control changes no source, build environment, runtime policy or deployment. No native image processing or real recognition request occurs in this test.

```sh
node --experimental-vm-modules normal-app-readiness.mjs \
  --repo /path/to/Stackr \
  --probes /path/to/public-api-receipts \
  --output /tmp/stackr-normal-scanner-readiness
```

The `--probes` directory is optional and, when supplied, contains the coordinator's `public-api-probes.json` and `availability-followup.json`. `normal-app-readiness.json` stores observed outcomes, exact source hashes, resolved flags, manifest state and those HTTP receipt hashes/observations. These are source/control-flow and public-endpoint checks, not installed-phone acceptance.

## Implication for the next change

The next application work should repair and validate the **normal production scanner path**: restore the required backend/catalogue delivery, provide a working recognition engine contract, connect its suggestions to canonical StackR identities and explicit finish confirmation, then verify the installed-device journey. Existing blocked model flags should not be switched on as a substitute for that implementation. Any CardCorpus connection needs the normal application's authorization and private-image handling, rather than weakening the separate owner's access controls.

All current source/configuration, inventory and deployment settings were left unchanged by this review.
