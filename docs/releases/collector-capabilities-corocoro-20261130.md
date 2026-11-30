# Collector capabilities and CoroCoro access

Prepared 30 November 2026 as a bounded implementation of the
[collector product contract](../product-readiness/collector-product-contract-20261130.md).
This slice separates route readiness from compact presentation and restores the
existing CoroCoro journey. It does not implement the whole three-destination
redesign or activate the ordinary recognition/valuation pipeline.

## Reconciled source

| Workstream | Head read before editing | Action |
| --- | --- | --- |
| Main | `665523719b1d637ec4c06fbcbfd209e565a4a01f` | Preserved |
| Collection PR #465 | `a5d5750b0ed1306bfe9c92d3dd8878deb99ef593` | Continued in an isolated worktree; retains its existing collection repairs |
| Scanner PR #471 | `f8563f9ad37a29e87a42b1af99e25a2c172ef9dc` | Reconciled; unchanged |
| Scanner evidence PR #472 | `42c6946533c896cb9063211677b109fb4e4affea` | Reconciled; unchanged |

The original benchmark outputs, protected evaluations and failed gates are not
modified by this change. No catalogue/ownership rows, master preferences or
price records are changed.

## Problem and implemented behavior

The app's compact collection flag previously doubled as a blanket route lock.
It excluded CoroCoro even though Discover rendered an entry pointing to it.
Turning compact mode off would also admit marketplace, seller and other legacy
routes. That was incompatible with restoring selected collector capabilities.

`lib/appCapabilities.ts` now defines explicit release capabilities and stack,
tab and primary-navigation policies. `components/StackrAppShell.tsx` and
`app/(tabs)/_layout.tsx` use these policies without a presentation-mode bypass.
The policies are release configuration, not a replacement for authentication,
account checks or backend commerce locks.

| Capability | Current default | Behavior in this candidate |
| --- | --- | --- |
| Core collection | Available | Existing Home, Search, Collection, Discover Sets and Pokédex paths remain available |
| CoroCoro collections | Available | The existing library and issue paths are reachable |
| Collector scanning | Held | Normal scanner routes and primary entry remain unavailable pending their working-path evidence |
| Card valuation | Held | Dedicated pricing/value-history routes remain unavailable pending their working-path evidence |
| Commerce | Held | Marketplace, seller, listing, offer and order routes stay excluded |
| Community | Held | Community routes stay excluded |

The new route switches can be exercised independently. Enabling scan routes in
a test does not enable pricing routes or commerce, and enabling valuation routes
does not enable scanning. A saved seller mode cannot select seller navigation
while commerce is held. Unknown, owner-only, administrative and diagnostic routes
are denied even when all listed capabilities are enabled.

The current primary navigation remains Home, Collection and Search. Folding Home
into Collection and introducing the final Collection / Scan / Discover navigation
is a subsequent UI slice. Screen-level scanner and valuation checks still use
the legacy collection flag in places; these must be migrated and verified before
activating the new route capabilities. The route split alone does not prove
recognition or pricing works.

## CoroCoro journey

Discover now uses one capability-gated CoroCoro entry in its normal, loading and
initial-error views. The local magazine archive remains reachable while the set
API is pending, after all five language reads fail, and during retry. The existing
set loading, error messages and successful retry recovery are retained.

The CoroCoro screen needed no runtime rewrite. Its normal Back action returns
through navigation history; a direct entry returns to the already-allowed
Discover Sets route. The library, publication and issue views retain their
existing canonical card references and ownership checks.

Browsing never creates a collection review or ownership write. Established
verified inserts retain their reviewed Add action; guests must sign in. Disputed
issue associations, unresolved card bindings and unverified finishes remain
pending. A numbered-printing navigation match still does not authorize an
unverified physical-finish ownership association.

## Verification and independent review

Local checks used Node `v24.22.3` and the repository lockfile. Dependencies were
installed with lifecycle scripts disabled; no native build was performed.
Exact changed-source hashes and results are recorded in
[the validation receipt](collector-capabilities-corocoro-20261130.json).

| Check | Result and scope |
| --- | --- |
| `npm run typecheck` | Passed on the final source |
| `npm run lint` | Passed: zero errors, eight existing warnings in unchanged files |
| `npm run test:core-collection` | Passed: actual shell/tab capability combinations, commerce isolation, profile/account generations, Home/Binder readers and saved-card alias preservation |
| `node --import tsx scripts/test-stackr-navigation-context.ts` | Passed: 128 navigation checks, including direct links, detail origins, mode changes and back-gesture scope |
| `node --import tsx scripts/test-commerce-release-lock.ts` | Passed: explicit route policy plus existing payment, cash, fulfilment, provider and backend-call guards |
| `node --import tsx scripts/test-explore-discover-runtime.ts` | Passed: entry in pending/error/normal states, capability-off behavior, five-language failure and retry recovery |
| `node --import tsx scripts/test-corocoro-screen-runtime.ts` | Passed: normal/direct-entry Back, verified insert actions, guest sign-in, unresolved/disputed bindings, printing/finish/artwork checks and late-response isolation |
| `node --import tsx scripts/test-upcoming-pokemon-sets.ts` | Passed after the explicit capability dependency was added to its isolated Discover harness; all existing announcement/date/language/identity assertions retained |
| `npm run test:device-feedback` | Passed after the harness repair: all seven component/recovery scripts |
| `git diff --check` | Passed |

The first typecheck and aggregate collection-test attempts exposed tracked
fixtures omitted by the sparse checkout. The original synthetic foil JSON and
saved Japanese search receipt were restored from the pinned source, without
editing their contents or adding declaration stubs; the full commands then
passed. The commerce test's obsolete check for the text `CORE_COLLECTION_MODE`
was replaced with direct capability/route assertions. Its substantive commerce
locks remain intact.

The first published runtime revision was
`40a585c1f87401e89d3a8d534a29976d0fc3a464`. Its
[hosted platform run](https://github.com/tberridge86/Stackr/actions/runs/46430552513)
failed in `test:mobile-recovery`: the upcoming-set test's isolated Discover
dependency map rejected the new `../../lib/appCapabilities` import. Earlier
mobile checks and the CoroCoro/Explore tests passed in that run. This failure is
retained as evidence; it was not an app runtime failure or a passed overall gate.

The follow-up adds the real, dependency-free `APP_CAPABILITIES` object to that
test's explicit import map. Its strict unexpected-import check and all existing
assertions remain unchanged. The focused test and complete `test:device-feedback`
command then passed locally, as did a fresh typecheck and lint. No runtime source
or release default changed in this follow-up. Hosted CI must run again on the
follow-up head; its final exact-revision result belongs to PR #465's delivery
record rather than being inferred from the first attempt.

An independent reviewer inspected the route policies, actual shell/tab guards,
CoroCoro restoration and the pending/error follow-up. No blocking defect remained.
The review explicitly limits approval to this source scope. Component tests use
mocked native/network boundaries and do not establish installed-phone behavior.
The two-line upcoming-set harness follow-up also received independent approval;
the reviewed file's SHA-256 is recorded in the receipt.

## Next complete slices

### Master-set summary parity

A one-line replacement of provider price keys in the client is insufficient.
The normal compact `collection_summary_v1` RPC returns before the fallback, and
`coreHomeData` also consumes it directly. Both completion paths use legacy
`public.pokemon_cards` facts; canonical variant metadata is not guaranteed there.

The next repair should change only the completion part of the aggregate through
an additive migration, preserving authentication, invoker security, account
filters, holdings totals and valuation calculations. Use the published canonical
set/printing/variant facts with exact language-scoped alias resolution and a
known complete denominator. Empty, partial and ambiguous facts must remain
unresolved rather than fall back to false standard completion.

Update `lib/collectionSummary.ts`, `lib/collectionSummaryRead.ts`, the direct
consumer in `lib/coreHomeData.ts`, cache compatibility and the existing PGlite/
client regressions together. Old RPC/cache responses must retain useful holdings
without being presented as verified completion. Do not rewrite the applied
October migration or mutate ownership to make the counts agree.

### Ordinary scanner and embedded learning

The existing feedback code records consent and reviewed corrections. Its dataset
export produces a candidate manifest with `deploymentAction: 'none'`.
`scanLearning` logs events. Neither is currently a demonstrated ordinary-inference
consumer of a reviewed release. Synthetic test metadata cannot establish that
real scanner learning has reached users.

The next learning slice needs one genuinely reviewed development correction with
canonical identity, capture/OCR provenance and permitted image use; a bounded
versioned mapping/policy/reference update; an ordinary recognizer consumer with
release provenance on predictions; and fresh independent evaluation. Reuse
`lib/recognitionFeedbackLoop.ts`, `lib/recognitionFeedbackCore.ts`,
`lib/scanLearning.ts` and the existing export/review path. Keep protected evaluation
errors out of update selection and tuning.

Ordinary scanner availability remains a separate dependency: reconcile its
disabled engine flags, model/index assets and current API service state using
the existing scanner work. Do not turn on a route or paid fallback to make a
source test appear end-to-end. Seller Sweep and Ricoh import depend on that
working identity/valuation path and retain the contract's review, copy-counting
and intentional ownership rules.

## Delivery and rollback

This is implemented, locally tested and independently reviewed source, continued
in the existing PR #465. Merge, live deployment, native/OTA publication and
installed-device acceptance are separate and not claimed here. Existing hosted
CI must report its own exact commit and results; prior PR checks are not relabelled
as checks of this change.

Rollback is a source revert of this bounded change, newest follow-up first and
then runtime commit `40a585c1f87401e89d3a8d534a29976d0fc3a464`, followed by the
normal mobile release path if it has been published. Preserve all earlier PR
#465 repairs and any later unrelated work. There is no database, catalogue, ownership,
provider or scheduler rollback. For a CoroCoro-only hold, setting
`corocoroCollections` false removes both its guarded route and all three Discover
entry states; that still requires the normal reviewed client release.
