# Standalone collector web window — 30 November 2026

## Decision and reconciled source

The owner asked for a separate popup HTML collector using the StackR repository.
This bounded slice creates an owner-private website under `collector-web`, built
around Collection, Scan and Discover. It leaves the retail shop and native
delivery independent. Browser-local binders make the first slice usable without
misrepresenting a ChatGPT Site identity as an existing StackR/Supabase account.

Source baseline: `6a1739ca20771c90ff7963beb5e92d213c9e5afc`, merged PR #473.
PR #465 is merged through `53618f4da609c61a928ba3f2970d6711edc6b748`; its
collection/ordinary-scanner repairs are retained. Matching scanner-evidence PRs
#471 (`f8563f9ad37a29e87a42b1af99e25a2c172ef9dc`) and #472
(`42c6946533c896cb9063211677b109fb4e4affea`) were reconciled and not replayed or
modified. No protected benchmark, original failure, training corpus or native
recognition source was changed.

The branch's code commit, hosted CI and separate Site source/deployment revision
are recorded in its PR and the delivery addendum. Tests run on the exact source
content committed by this change; the Site export records the full StackR commit
in `source-revision.json` and verifies the three consumed native source hashes.

## Implemented

Custom and set binders preserve canonical language, printing, variant, finish and
edition facts; owned quantities and condition/grade lots; and explicit wanted
checklist targets. Unknown versions remain unassigned. Master tracking changes
the goal only, and its Missing view includes partially owned version checklists.
Provider prices never create goals. Set counts and terminal pagination must
support completeness; empty/partial responses remain incomplete.

Discover reads the existing canonical catalogue, retains all advertised
languages, and exposes the repository's 46-issue CoroCoro research inventory.
CoroCoro research is not promoted into an ownership identity. A fixed-route
Worker reads only public GET endpoints, with a maximum page size of 50 and a
2 MB response limit. It never forwards cookies, Authorization or Origin,
follows redirects, accepts arbitrary upstream URLs or exposes pricing/writes.

The scan path reads one upright card photograph locally with pinned Tesseract.js
6.0.1, returns editable name/number/set evidence, and reuses the unchanged native
canonical candidate rules through a deterministic generated bundle. The ordinary
app continues to import the original files; the browser bundle records hashes of
all three native dependencies. This shares accepted matching logic rather than
claiming new trained-model or physical-photograph accuracy.

Browser search uses at most three requests of five rows and a 28-second total
deadline; native defaults are unchanged. Prefixed printed promo numbers such as
SM183 produce exact-number retrieval while retaining mandatory name/language
verification. Candidate selection, version/condition confirmation and adding
copies remain separate. Repeated scans never add physical copies automatically.

No market price is displayed. PR #473's native exact-identity valuation path
requires a valid Supabase session; this website has no such account connection.
It does not substitute the Site owner, infer a price, show £0 for missing data,
enable providers, call refresh workers or activate commerce. Seller Sweep and
Ricoh batch processing are not represented as implemented web features.

## Account and storage review

Collections are local to the current browser and a hash of the private Site
identity. Export/import uses bounded schema-v1 documents. Import checks logical
consistency, not cryptographic authenticity of imported catalogue facts.
Replacement is an explicit UI action after the current collection can be backed
up. Existing StackR holdings and credentials are neither read nor written.

Independent review found and corrected a pending-save race between accounts,
retained private photo/header state, delayed file-picker/backup ownership, and
failure to mask private UI after a fresh save/export authentication rejection.
Immutable scope/key/generation tickets, fresh session verification and
same-ticket failure handling now protect these paths. The actual UI code is
executed in focused VM regressions for those cases. Web Locks and a storage
snapshot check protect against overwriting a newer edit from a second window.

The independent data reviewer cleared canonical/edition/language preservation,
price-independent goals, checklist-only additions and the read-only Worker.
The scanner/account reviewer cleared the shared matching path, source hashes,
direct pinned OCR Worker protocol, cancellation, and account boundaries after
the regressions passed. See `evidence/collector-web-20261130/independent-review.json`.
Subsequent small checklist-only and exact-number query additions were reviewed
separately and have focused regressions.

## Tested and observed

- `npm run typecheck` passed on the candidate source content.
- `npm run lint` passed with the existing eight warnings and zero errors.
- Focused collector JS/Worker/build/test ESLint passed with zero errors/warnings.
- `npm run test:collector-web`: **57 tests passed**, including real-UI account
  regressions, data/model/goal consistency, public route boundaries, scanner
  cancellation and source reproduction; build and artifact validation passed.
- `node collector-web/scripts/build-recognition.mjs --check` verified all three
  native hashes and the exact generated bytes. A standalone three-source export
  independently reproduced the identical 10,059-byte bundle and receipt.
- `git diff --check` passed. The web test/build gate is added to the existing
  platform workflow without enabling a deployment or modifying native sources.

Managed-preview browser checks on 30 November 2026 established:

1. A custom binder was created and persisted across reload.
2. Exact printed-number search SM183 returned canonical English Pikachu,
   SM Black Star Promos. Card ID `c4cc3a63-6dc2-4ff4-98a3-fcfb70f2766a`, set
   `c5bc0f58-c30c-4115-acc9-3a6d64420cda`, normal variant
   `00088bf3-51de-42a3-8ebb-41ce1d649631` were preserved.
3. Explicit normal / near-mint selection added two copies to the test binder.
   Toggling master mode retained two copies and showed one of one version goals.
4. The real pinned browser OCR Worker read a clearly labelled **synthetic text
   rectangle**, returning `Giratina V` and `186/196` in **9,130 ms**. This is one
   executable plumbing observation, not a card photograph, benchmark accuracy
   result or phone test. The development-only page is excluded by normal builds.

Original failures are retained:

- Broad Giratina 186 and Pikachu UI searches exceeded the initial ten-second
  bridge deadline. A later broad Pikachu request returned an upstream failure
  despite a smaller page. No sample cards were substituted.
- Two successful standalone five-row Pikachu reads took **6,972 ms** and
  **12,822 ms**. A one-row read hit the original ten-second timeout. These sparse
  observations do not establish a latency distribution or whole-catalogue SLA.
- The bridge deadline is now 25 seconds, the ordinary UI request deadline 27
  seconds, and the browser candidate-session deadline 28 seconds. A longer bound
  avoids aborting demonstrated slow successes; it does not make the backend fast.
- English W Promotional metadata reports seven cards, while the bounded live
  card-list response was empty with a terminal cursor. The UI refuses to call
  that a complete seven-card binder. Original response remains in the task's
  read-only evidence; no catalogue mutation was made.
- File-origin browser reads are rejected by the existing gateway CORS policy.
  Source explicitly permits anonymous requests without Origin, so the website
  uses its own narrow server bridge. It does not spoof an allowed browser origin.

## Delivery, rollback and next dependency

The new private Site identity is `appgprj_6b0da1834d988191945ff81e6521f25f`.
Source is exported from the reviewed StackR commit into a separate Site source
repository; its full pushed commit and saved deployment are separate evidence.
Creation/expected URL alone is not deployment proof. Record native tool success
and a published-page check in the delivery addendum before calling it live.

For this first version, stop private access to this separate Site to withdraw the
web release; subsequent versions can roll back to a saved Site version. A source
revert removes `collector-web` and its single CI/script integration. Existing
backend, catalogue, native app and Supabase holdings require no rollback.
Export the local browser collection before changing its storage format or origin.

The next concrete integration dependency is a deliberate StackR/Supabase account
connection, with RLS and account-switch review, before claiming existing-holding
sync or exact authenticated market valuation. Catalogue search latency and empty
historical set responses need separate backend evidence/repair. Physical phone
capture, per-language OCR quality, Ricoh import sessions and Seller Sweep remain
unverified or not implemented in this web slice. No native build or TestFlight
submission is claimed by website publication.
