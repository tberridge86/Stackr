# Collector scan pricing and discovery — 30 November 2026

## Scope and baseline

Owner request: scan cards in the StackR app and see accurate market pricing;
retain discoverable sets, CoroCoro magazines, card lists and binders. Source
baseline is merged PR #465, `53618f4da609c61a928ba3f2970d6711edc6b748`.
The implementation revision and hosted CI are attached to the matching pricing
PR. This receipt does not claim native delivery or physical-device acceptance.

The existing Cards / Binders / Scan shell remains. Cards now exposes **Discover
sets** and **CoroCoro magazines** before searching, independently of loading or
empty results. Set discovery already links each language-specific set to its
card list. The broader valuation and commerce routes remain held.

A live broad query for Giratina 186 returned unrelated number-186 cards. The
ordinary scanner now rejects candidates whose canonical/native name conflicts
with captured name evidence. Unicode typography is normalized, while meaningful
gender/voicing distinctions and captured card-class suffixes are retained. A
missing trailing class can leave a candidate for explicit review; uncertain
fragments require manual recovery. With no captured name, number-based review
remains available. This improves that demonstrated failure without changing the
backend search or claiming new photograph/model accuracy.

## Reviewed scan-to-price behavior

The ordinary OCR result now has a **Market value** panel after explicit card
selection. The user chooses a canonical physical version/finish and a raw-card
condition before pressing **Check price**. Neither the OCR match nor a catalogue
default chooses the finish or grades the card. A price check does not add a
holding; the existing collection review remains a separate confirmation.

The read sends canonical card, language, set UUID, exact variant UUID, finish,
raw condition and GBP through `fetchStackrPrice`. It revalidates the returned
printing, number, set, language, canonical variant and full pricing identity.
Missing finish evidence fails closed. It rejects printing-level, general,
baseline, unscoped legacy and conflicting-condition values. Missing, zero,
negative, non-finite and unsourced/undated values never become a displayed £0.

The existing server's constrained `legacy-market-snapshot-v1` TCGdex response
is accepted only as an exact-variant, raw near-mint **cached reference estimate**.
Its response must have exact scope, TCGdex snapshot provenance, a positive value,
a valid date and no fallback or conflicting identity. It cannot value a damaged
copy as near mint. Other quotes require the full matching pricing identity key.

The panel distinguishes cached estimates, stale estimates, asking indications
and sales-based estimates. A sale aggregate is never labelled “last sold”.
Expiry is rechecked against the clock even if the stored flag says fresh.
Current quote responses do not separately supply source-observation time or
original-currency/dated-FX details. The UI explicitly says so; it does not
relabel fetch/calculation time or static conversions as current market evidence.
For the mixed legacy timestamp, the label is **Stored estimate dated**.

Requests have a 12-second visible deadline and duplicate-click protection.
Changing card, account, physical version, condition, authentication readiness or
screen focus clears the previous result and prevents late delivery. Connection,
auth/access and timeout failures are distinct from an honest no-price result.
Checking again rereads stored evidence, without enabling providers or queueing
a price-refresh job.

## Source review and verification

Independent review found and corrected a contradictory legacy unavailable panel,
retained quotes during pending/failed auth, and an incomplete finish comparison.
The final client review found no remaining material pricing/account/race blocker
within this bounded slice. It does not establish provider coverage or physical
recognition accuracy.

Focused checks include:

- `npm run typecheck`.
- `npm run lint` (the existing eight warnings remain; zero errors).
- `npm run test:collector-scanner`, including the real result-screen auth and
  separate-collection-review regressions.
- `npm run test:scan-valuation`: 30 deliberately rejected quote cases, exact and
  constrained cached-source contracts, stale/asking/sale labels, timeout,
  duplicate press, changed account/focus/condition, and discovery navigation.
- `npm run test:core-collection`; the bounded existing Varoom fixture was
  materialized into the sparse checkout for its final preservation test.
- `git diff --check`.

The new valuation suite runs in the existing collector-scanner CI command.
Mocked UI/request tests are separate from authenticated live-price and phone
acceptance. No backend code, schema, provider activation, billing, stored
ownership or catalogue records are changed by this client patch.

## Fresh runtime observations

The earlier trial-expired recovery rejection is historical. During this task,
the owner's Railway recovery produced successful API deployment
`56f03d3a-5cb5-4b7d-88ca-f02b3e483c10`. A fresh direct health read at
**15:39:49 UTC** returned production and Supabase `oakdbbzdqwurpjnoqhmu`, with
`gitCommitSource: bundled_workflow_sha` and `gitCommit: 67755c1a5574`.
The prior source attestation binds that prefix to
`67755c1a5574e26c4aeec0ade21053641331454b`.

At **15:41:01 UTC**, the public canonical-card read returned Giratina V,
English Lost Origin #186, with:

- Card: `c6bc0559-2c23-499a-b57e-818746b94fab`.
- Set: `d91046d7-be79-4824-960a-4a0979f023a0`.
- Holo variant: `9e82371d-1711-47e3-a1a4-6f3097402eee`.

The actual new valuation identity/request helpers accepted those returned facts
and built the exact raw-near-mint GBP request. This proves compatibility with one
real canonical record; it does not prove a quote, a photograph or whole-catalogue
coverage. Public reads succeeded with ordinary curl; Python urllib was denied,
so successful transport and timestamp are recorded rather than inferring a
service outage from that client-specific denial.

At **15:41:37 UTC**, an anonymous exact raw-near-mint GBP price read returned
HTTP 401 `authentication_required`. The endpoint requires the user's Supabase
session. No owner was impersonated and no authenticated live value is claimed.

Three existing price-worker deployments also resumed successfully: catalogue
daily `6d70ebaf-e6be-497c-a957-9487ebf21ef4`, owner automatic
`f67080b5-e759-4760-9c66-a205b4652c3b`, and manual queue
`ac00f4c0-6c0d-4286-9d07-a508e32f527f`. Cardmarket daily remained offline at the
bounded observation. Deployment readiness is not evidence of fresh provider
ingestion, persisted quotes or an authenticated owner's result.

## Delivery and rollback

After review and CI, merge this client slice through the existing release path.
The native workflow is `build-owner-ios-release.yml`, explicitly using the
`production` profile and the exact reviewed main/client and live backend SHAs.
Record the native build and submission identities separately. Successful source
checks or restored API health must not be called phone delivery.

Device acceptance remains: install the delivered build, open Cards discovery
and a CoroCoro issue/card list, scan a physical card, confirm its exact version
and condition, verify the returned evidence label/value or honest unavailable
state, and add through collection review exactly once. Real scan accuracy,
price coverage and capture-to-result latency remain unmeasured for this slice.

Rollback is a reviewed revert of this client patch and delivery through the same
native channel. There are no migrations or data writes to reverse. Preserve the
restored backend and existing worker configuration.
