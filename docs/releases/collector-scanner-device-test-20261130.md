# Cards, Binders and Scan: device-test release

Prepared 30 November 2026 for the owner's request to push a simple app revision
and test its scanner in the normal app. The requested primary areas are treated
as Cards, Binders and Scan. This is an ordinary iOS/TestFlight candidate, not an
owner-only diagnostic screen or a public App Store launch.

## Source and authorization

- Main reconciled at `665523719b1d637ec4c06fbcbfd209e565a4a01f`.
- Matching PR #465 continued from `03d4447328cda00a62ae0073f883ceed2d5f399d`.
- PR #471 remains `f8563f9ad37a29e87a42b1af99e25a2c172ef9dc`.
- PR #472 remains `42c6946533c896cb9063211677b109fb4e4affea`.
- The owner's current request authorizes the app test revision and its existing
  release path. Protected environments, repository controls, exact-source
  checks and Apple processing remain effective.

## Candidate changes

Cards, Binders and Scan are the only primary navigation items. The app opens
Cards. Existing collection overview content remains accessible from Binders;
Discover, Pokédex and CoroCoro remain secondary collecting journeys.

The ordinary camera path uses the existing native OCR package and a bounded
canonical catalogue lookup: at most three queries, 30 rows per query, with an
eight-second deadline for the catalogue stage. This is not a measured end-to-end
latency or accuracy claim. It returns up to three possible matches and requires
an explicit choice, including when there is only one candidate.

The selected language controls the OCR script and exact catalogue identity.
Simplified and Traditional Chinese remain distinct, including accepted script
aliases; generic ambiguous Chinese does not qualify. Canonical card/set IDs,
catalogue version and printing/variant facts survive review. Scores remain null;
catalogue default finishes are not treated as observations of a physical card.

This path avoids whole-catalogue indexing, background catalogue synchronization
and disabled visual/paid engines. The result screen works without a commerce
provider. Valuation and market insights remain held, showing unavailable rather
than a zero, fallback or inferred quote. Scan, cancellation and result review do
not create holdings.

The separate collection action prepares an account-bound local review through
the existing manual collection flow. That flow chooses a binder and quantity,
discloses its default-condition behavior, and requires a final confirmation.
It does not claim to assess finish, edition, condition or grade from the photo.
Existing unresolved reviews remain recoverable rather than being overwritten.

Cancellation, leaving the scanner and app backgrounding invalidate old work.
Capture controls cannot reset an in-flight lookup into another language or camera
session. Feedback reports whether a local review record was saved; it does not
claim to update recognition automatically.

### Review findings retained

Independent source/runtime review found and repaired three integration defects
before publication: accepted Chinese script aliases could display as English;
in-flight mode/camera controls could reset busy state and admit an old result;
and the original card-details handoff named an Add action absent from the compact
card screen. The revised result goes directly to the existing explicit collection
review instead of relying on that absent action.

Review of that actual destination also reproduced stale account data: owner A's
private review and binder names could remain visible after switching to B,
although the final writer correctly refused B's save. The bounded destination
repair masks the old owner immediately and invalidates pending loads. This is a
read-boundary repair, with the existing final ownership checks preserved.

Review covers language/printing filtering, held pricing, local-draft ownership,
the existing condition disclosure and final confirmation. The coordinator
independently reviews the destination repair. Hosted CI and installed-device
acceptance remain separate evidence.

Implementation, source validation, merged source, native publication and actual
device acceptance will be recorded separately after each is observed.

### Reversibility

This slice changes app source, regression tests and this receipt; it introduces
no database migration, catalogue rewrite or holding conversion. Revert the
scanner-test commit identified in PR465 to restore parent
`03d4447328cda00a62ae0073f883ceed2d5f399d`'s scanner capability and navigation while
retaining the earlier collection/CoroCoro repairs. No user data needs undoing.
Use the normal release path for any installed-app rollback; a source revert alone
does not replace a phone's installed build.

## Existing backend recovery dependency

Fresh checks on 30 November returned direct backend `/health` 404, gateway
`/v1/ready` 503, and catalogue manifest 404. Railway confirms the existing
`pocketvault` service is Offline with no active deployments. The ordinary native
workflow's published-mobile-delivery gate therefore cannot pass yet.

The specific previous deployment is independently bound to a successful
[backend release](https://github.com/tberridge86/Stackr/actions/runs/41505622670):

| Field | Exact value |
| --- | --- |
| Project | `d205637b-5376-41aa-9169-1015ba88fec3` |
| Production environment | `b4304736-cac8-4ca9-92a7-93f7f6499c2f` |
| Existing API service | `299d7ad4-5ed8-4301-b609-ef99274078d0` |
| Previous deployment to reuse | `92bcf761-8b24-4337-a537-5de165cee60d` |
| Attested backend source | `67755c1a5574e26c4aeec0ade21053641331454b` |
| Retained image digest | `sha256:0417af4889e09256d25478c97f0a65d8be603f31532d337cfefb7988a5023f38` |
| Current previous-deployment state | `REMOVED`; `canRedeploy=true`, `canRollback=false` |

The bounded recovery action is to redeploy that exact existing build to the
same service and environment. It does not upload current source, create a new
service, modify workers, request a provider refresh, or apply database migrations.
It resumes the existing API resource's ordinary running usage; no additional
service, plan or paid recognition provider is introduced.

Pending patch `6760f37e-07d2-4f20-b1d5-42d41ffee8b0` must remain STAGED and
unchanged. It contains four source-field changes associated with older
`7dc63aab2bb7be9ca69e77e686ef7722db6927a7`. Do not accept or discard that patch.
The service-summary October 20 build failure is older than the removed November
2 deployment; it does not explain why the latter was removed on November 14.

Verify terminal success, the direct backend's exact source/project attestation,
gateway readiness, canonical search and the existing mobile-delivery checks.
Record the new deployment identity and verify the pending patch still matches.

### Recovery attempt and external blocker

The exact existing-build redeploy was attempted on 30 November. Railway rejected
it with `INVALID_ARGUMENT` and the message: "Your trial has expired. Please
select a plan to continue using Railway." Its response also reported that the
removed deployment had no build to copy, despite the earlier `canRedeploy=true`
metadata. No new deployment ID was returned.

Readback at **2026-11-30 14:29:26 UTC** still showed Offline, no active
deployments, and the same four-field STAGED patch with its original update time.
No plan was selected, no billing commitment made, and no alternate deployment was
attempted. Restoring the existing Railway workspace's billing is a concrete
external dependency. After that, recheck retained-image availability. If copying
is unavailable, a source rebuild needs a separately reviewed recovery route:
the existing production workflow requires exact current main and a live rollback
attestation, so it cannot simply be dispatched with historical `67755…` while the
service is Offline. The attested backend and candidate parent `03d444…` have the
same backend tree, `e2209b67ae86625261227c010b16ce15b6a69f76`; this establishes code
equivalence, not permission to skip those gates. Do not apply the unrelated staged
patch or bypass the native workflow's published-API gate.

### Recovery rollback

The pre-action state has no running API deployment. If the recovery is unhealthy,
do not advance the mobile release. The prior release recorded historical fallback
deployment `c40b25c1-b1a3-49d1-aed2-df0fc0852228`, source prefix
`0bf2e6022264`; this is also an existing-build redeploy candidate requiring fresh
verification, not a live rollback. Removing only the new recovery deployment
returns to the observed Offline baseline if necessary; retain the service,
configuration, staged patch and all data. Do not use service deletion.

## Native release path

Use the existing `.github/workflows/build-owner-ios-release.yml` on reviewed
`main`, explicitly selecting `build_profile=production`, `verify_only=false`,
the exact merged app SHA and freshly attested backend SHA. The default
`production-owner` profile is not this request's audience. The workflow requests
an iOS native build and automatic submission using the production submit profile.

The retained November 3 request receipt names build `1.0.6 (64)`, EAS build
`98b19376-79d7-40c2-a6d1-7e7cf76aa9cb`, runtime/channel `1.0.6`/`production`,
and request-time status `NEW`. This does not establish current Apple availability
or the version installed on the owner's phone. Record a new build's terminal
EAS status and TestFlight availability independently; never relabel a source
push or queued build as an installed revision.

## Installed-device acceptance after delivery

Record the installed version/build, source receipt, device/iOS version, account,
card language and exact printing for each run. Use ordinary Scan, not an owner
diagnostic route. Check:

1. Startup opens Cards; Binders and Scan are the only other primary destinations.
   Binders retains Overview, Discover Sets and Pokédex while loading or retrying.
2. Scan → Start camera requests camera permission normally. Select the actual
   card language, capture one card, and inspect the artwork, set and number of the
   possible matches. English, Japanese, Simplified Chinese, Traditional Chinese
   and Korean script selections require separate real-card evidence.
3. Select a candidate explicitly. No scan confidence, assessed condition, finish,
   edition, grade or market value may be invented. Review a collection add only
   through the existing explicit binder/quantity confirmation; scanning or leaving
   results must not change ownership.
4. Cancel during lookup, background and resume, retry an unavailable API, reject
   a wrong match, and try another card. Old results must not reopen a cancelled
   capture. Feedback must distinguish a saved local review record from a failed
   save and must not claim the scanner has learned automatically.
5. Record recognition correctness and elapsed times from these fresh physical
   captures. Source/runtime tests do not establish camera accuracy or latency.

Ricoh imports, Seller Sweep, market valuation and a reviewed learning update are
not completed by this single-card test revision. Their existing work and protected
benchmark failures in PR471/472 remain preserved.

## Current state

At preparation: implemented, locally tested and independently reviewed. Full
`npm run typecheck` and `npm run lint` pass (zero errors, eight existing warnings).
`npm run test:collector-scanner` now runs the three focused OCR, actual capture/
result and actual manual-review/account-boundary regression programs in regular
Platform CI. Core collection, 128 navigation checks, existing mobile scanner
routing, recognition pipeline, navigation serialization, local OCR matcher,
manual review, collection save and composite recovery regressions also pass.

The adjacent JSON records the exact source-file hashes, tested parent and command
evidence. PR465 records the published commit, exact hosted CI run identities and
subsequent merge state; those cannot be known inside a self-referencing commit.
The local tests use controlled camera/OCR/network boundaries and are not native
hardware, live-price, recognition-accuracy or latency evidence.

Backend recovery was rejected because Railway requires an active plan. No native
build, submission, deployment or device acceptance is claimed by this receipt.
The next dependency is owner activation of the existing Railway workspace's
billing, then verification of a recoverable retained build. Source upload, if
required instead, needs the specific recovery review described above. After API
restoration, use the exact reviewed merged app revision through the existing
ordinary production-profile iOS lane and perform the device checks in this file.

### Hosted UI harness follow-up

Runtime revision `4d37619ddfb64cafdfd05f5abda1144c008a7ef1` was published with all
20 blobs and its full tree verified against local source. The first
[Card-first UI validation run](https://github.com/tberridge86/Stackr/actions/runs/46445340271)
failed because its legacy AST assertion dereferenced the removed Binder
`ListHeaderComponent`. That assertion required secondary shortcuts to wait for
the loaded grid, contrary to the deliberate pending-state reachability repair.

The follow-up changes only that harness and these evidence files. It verifies a
real grid, the canonical shortcut list, one explicitly guarded shortcut branch
as a sibling before loading, the sort sheet, reordering and the empty-state icon.
The actual core runtime tests additionally check shortcut labels, route presses,
pending/error states, read-only mode and reorder exclusions. The 13 Card-first UI
tests and five follow-up tests pass locally. Independent review found no blocker;
its suggested canonical-list assertion is included. No app runtime code changed,
and the original failed run remains recorded rather than being called a pass.

The exact follow-up candidate and completed hosted checks are recorded in PR465.
