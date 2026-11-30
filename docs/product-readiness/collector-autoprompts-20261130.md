# StackR collector app: implementation autoprompts

Prepared 30 November 2026. These prompts apply the
[collector product contract](collector-product-contract-20261130.md). They are
copyable work instructions, not scheduled tasks or a claim that an autonomous
process is running. Start with the coordinator prompt, then use a focused prompt
for the next dependency. Each prompt directs implementation and verification,
not another broad audit.

## 1. Coordinator: continue the collector app

```text
Continue StackR as the simplest practical Pokémon collector app. Read AGENTS.md,
the relevant specialist instructions, and docs/product-readiness/collector-product-contract-20261130.md.
Inspect the current matching source and open work before choosing a change.

The product has three primary destinations: Collection, Scan and Discover.
Collection holds set binders, custom binders, ownership, quantities and optional
master tracking. Discover reuses our existing English, Japanese, Simplified
Chinese and Traditional Chinese catalogue, historical releases and CoroCoro
issues. Preserve other supported languages and all existing holdings. Scan
provides single-card identification and market value, Seller Sweep and imported
Ricoh batches through one consistent identity and valuation path. Marketplace
and seller commerce are outside the primary experience for now.

Continue the collection repairs in PR465 and the scanner evidence in PR471/472;
re-read their current heads and check relevant older work such as PR201 before
duplicating a repair. Do not replay old branches wholesale. Preserve existing
Home/binder work and fold useful Home content into Collection when implementing
the new navigation. The broad CORE_COLLECTION_MODE switch currently hides some
required capabilities: separate those decisions rather than simply disabling it.

Pick the highest-impact unblocked slice and implement a bounded, reversible
change in an isolated checkout. Coordinate at most two helpers with exclusive
file ownership. Do not stop after a plan if implementation is possible. Keep
exact language, printing, edition, finish, condition and price provenance intact.
Never make missing prices zero or use price columns to invent master-set slots.
Valuing a card must not automatically mark it owned.

Connect accepted scanner learning to the ordinary app, not only an owner-only
experiment. Preserve frozen benchmarks and failed gates. User corrections are
reviewable evidence, not automatic training truth. Treat unknown catalogue,
recognition or price coverage as unknown and improve the named gaps.

Run the checks required for the changed component and obtain independent review
for identity, pricing or account-boundary logic. Preserve existing authorizations;
for a step requiring a new production decision, finish the reviewable change,
evidence and rollback first. Do not create paid infrastructure, activate commerce
or restart paused reporting schedules as a side effect.

Record what changed, why, the exact tested revision and remaining dependency.
Report implemented, tested, merged, deployed and device-verified separately.
Continue until the selected slice is complete or a concrete external dependency
prevents it, then leave a precise resumable handoff in the matching workstream.
```

## 2. Simplify navigation and capability boundaries

```text
Implement the next safe capability/navigation slice of the StackR collector
contract. Read lib/appCapabilities.ts, components/StackrAppShell.tsx,
app/(tabs)/_layout.tsx, lib/routes.ts and all affected screen-level collection-mode
checks. Reconcile the current PR465 candidate before editing.

Make commerce exclusion independent of Collection, Discover/CoroCoro, Scan and
valuation readiness. Initially preserve runtime behavior while separating the
decisions; activate each required path only when its dependencies work. Do not
flip CORE_COLLECTION_MODE=false and expose every old feature. Prepare Collection,
Scan and Discover as the primary destinations, with account/settings secondary.
Reuse the restored Home content inside Collection. Keep set/custom binders and
all-owned-card views within that destination, with advanced controls in sheets.

Preserve legacy navigation compatibility and account/authorization boundaries.
Hiding commerce links must not delete records or weaken backend controls. Keep
unavailable scanner states useful without suggesting that disabled recognition
is working. Expose CoroCoro as collection discovery, not commerce.

Implement the smallest complete user journey, check route and account behavior,
and run required TypeScript/lint gates plus focused regressions. Record source
and installed-device evidence separately. Keep deployment in the existing lane.
```

## 3. Catalogue continuity and CoroCoro

```text
Continue the existing StackR catalogue for English, Japanese, Simplified Chinese
and Traditional Chinese, preserving Korean and all other supported records.
Use the collector contract and current catalogue specialist instructions. Reuse
the existing canonical sets, cards, assets, language aliases and issue mappings.

Choose a named historical/set/issue gap that affects discovery or collecting.
Establish its authoritative expected checklist and exact edition before repair.
Distinguish catalogue identity, artwork availability, recognition eligibility
and price coverage. Do not report a language complete from imported row counts,
unknown totals, a bounded search sample or an English artwork match.

For CoroCoro, preserve publication and issue identity, link existing canonical
printings, and retain unverified references as references. Do not convert a
navigation link into confirmed physical edition/finish ownership. Keep magazine
ownership separate from card ownership and avoid duplicate canonical cards.
Default issue completion includes verified inserts in the selected scope;
prize draws, mail-in offers and other associated releases remain optional goals.
Disputed or unresolved bindings stay pending.

Implement a bounded discovery/checklist repair with provenance, before/after
identities and complete paginated reads of at most 50 rows per new UI response.
Use actual published artwork URLs; never fabricate missing assets. Avoid full
asset-library downloads. Validate the exact app path and save the remaining gap
with its denominator and source. Prepare any catalogue mutation through its
existing authorized release lane rather than silently applying it.
```

## 4. Set binders, custom binders and master tracking

```text
Implement the next binder slice using the current PR465 work and the collector
contract. Preserve all legitimate set printings, including collector numbers
beyond a printed set total. Standard mode tracks cards; master mode adds only
verified canonical physical finish/variant requirements for the selected edition.

Use all legitimate printings for new standard binders. Preserve explicit existing
collector-selected scopes and their recorded rule/version; explain a proposed
expansion before changing a saved goal. Distinguish those choices from accidental
legacy truncation, whose correction must retain ownership and explain new totals.

Trace binder detail, binder library, collectionSummary and collection_summary_v1
so they use the same definition. Provider price availability must never determine
the checklist denominator. Unknown or partial catalogue totals must not produce
false completion. Reuse existing helpers and add an additive reviewed migration
only if the backend aggregate actually needs one; never rewrite an applied one.

Make the master toggle change the goal while preserving ownership, quantities,
finish entries, notes, purchase costs and history. Explain included variants and
retain the goal's catalogue/rule version when later evidence changes requirements.

Custom binders must reuse canonical cards and existing holdings. Distinguish
placing an owned card in another binder from recording a second physical copy.
Keep collection value from double-counting shared binder references. Check
cross-language aliases, account changes, retry/idempotency, toggle off/on and
incomplete reads. Implement and independently review the bounded change, then
record the actual source and device acceptance states.
```

## 5. Make the ordinary single-card scanner work end to end

```text
Continue the ordinary StackR scanner. Read the 30 November extra-evidence report
at PR472 and recheck only dependencies whose state may have changed. Start with
one representative real input through the actual app recognition, canonical
identity, permitted price lookup and Add to binder path.

Resolve the actual normal-route blockers rather than only improving the owner
benchmark. Inspect build-time flags, bundled model/index requirements, API route
health and the current backend failure. Gateway /health alone is not acceptance.
Do not enable missing engines or silently turn on a paid fallback.

Normalize supported inputs by actual container and orientation with a recorded
frame policy, retaining originals. Cover the observed MPO-in-.jpeg failure and
honest unsupported-file behavior. Return unique canonical candidate identities,
preserve their score/order semantics and reject card backs/poor captures. Keep
the historical strict-scoring failure unchanged; fix the producer and evaluate
a new pinned candidate instead of editing old predictions.

Handle uncertain language, edition and finish with a short confirmation step.
Show an exactly matched cached market estimate or an honest pending/unavailable
state. A price check must not create ownership; confirmed addition must be
idempotent and undoable. Verify real normal-app behavior and report exact source,
capture scope, latency, price coverage and unresolved cases. Protect all existing
regression sets and keep source tests separate from installed-phone proof.
```

## 6. Trustworthy market value with fast display

```text
Implement a bounded scan-to-value improvement using StackR's existing pricing
pipeline and the collector contract. Read the pricing specialist instructions
and current identity/freshness contracts before choosing a fix.

Trace a real canonical printing through the provider mapping to the displayed
quote. Match language, set/edition, collector number, finish, condition and grade
where supported. Prove resolved provider identity, not just echoed request IDs.
Do not substitute an English price for another language without an explicitly
labelled comparison that is excluded from that card's exact valuation.

Render a permitted cached quote promptly and refresh through existing policy.
Keep source observation time distinct from fetch time; label stale and unknown
freshness. Preserve original currency, source and dated FX where conversion is
used. Keep raw near-mint references distinct from assessed condition or slabs.

Show missing prices as unavailable, and partial totals with priced/eligible
counts. Preserve cost paid, asking price, buylist offer, market estimate and sold
evidence as different values. Test identity mismatch, stale/absent quotes,
currency conversion and account-safe caching on the changed path. Measure
time-to-useful-value alongside price coverage. Do not launch an unrestricted
provider refresh, new paid source or live worker change as part of a UI fix.
```

## 7. Seller Sweep and imported Ricoh batches

```text
Build on the working single-card identity and pricing path. Implement Seller
Sweep as a collector's valuation session without seller onboarding or listings.
Use the existing scanner/multi-card components where suitable. Start with a
reliable capture/review slice, then prove multiple-card regions separately.

Keep a visible result tray, priced subtotal, unpriced count, unresolved matches
and quantity controls. Persist the valuation session as it progresses. Finish
without changing ownership; offer separate optional actions to export results
or add selected cards to the collection. Seeing the same card in
consecutive video frames must not add copies; two distinct identical physical
cards must remain countable. Preserve a recoverable session and explicit undo.
Scanning another person's stock must not silently change the user's collection.

For Ricoh, first accept supported scanner output files. Obtain the actual model,
capture settings and representative files when available; do not assume the
owner has a fi-8170. Preserve file/capture IDs, order and front/back pairs. Detect
actual image format and normalize reproducibly. A content hash identifies bytes,
not physical ownership. Use a bounded resumable queue with per-file errors and
idempotent processing/commit, not one giant synchronous upload.

Keep reviewed CSV export optional and separate from marketplace publication.
Measure a full batch including corrections, wrong-language matches, duplicates,
unpriced items, retries and cost per reviewed card. Use those results to decide
queue capacity/concurrency; do not claim scanner feed speed as verified throughput
or build a desktop driver before file import has demonstrated its limits.
```

## 8. Embed the learning and prove the next release

```text
Turn accepted StackR scanner/catalogue/pricing findings into versioned reusable
assets in the existing architecture. Link the canonical mappings, preprocessing
policy, reference/index/model versions, correction evidence and regression cases
to the ordinary app's release. Do not leave the learning only in chat or an
owner-only experimental endpoint.

Trace one reviewed development correction through the existing feedback record
and review process into a versioned mapping, policy or reference release. Reuse
lib/recognitionFeedbackLoop.ts, lib/scanLearning.ts and the applicable review path.
Show that an ordinary Scan prediction records and consumes that release, then
verify the intended effect on fresh evaluation evidence. Do not tune using
protected evaluation errors.

Treat user corrections as reviewable observations. Retain prediction, correction,
capture identity, relevant versions and provenance without exporting private
account data into public catalogue assets. Respect permissions and retention.
Group physical copies, sessions and shared-artwork families appropriately when
splitting evaluation data; keep held-out labels and original gates protected.

Evaluate the intended four languages and historical/modern/promotional cohorts
separately. Include energies, same-art reprints, foil/finish ambiguities, backs,
poor images, CoroCoro references, re-imports and legitimate duplicate copies.
Publish exact denominators, failures, false-confident matches, review burden,
latency, price coverage and cost. Unknown cohorts remain unmeasured.

Promote only the measured improvement through the current release lane with
rollback and account/ownership checks. A green benchmark is not proof of a
working installed scanner. Verify Collection, Discover and Scan in the affected
app, then update the existing receipt with implemented/tested/merged/deployed/
device-verified states. Continue authorized work without creating reminders,
background schedules, new paid services or an unrequested marketplace rollout.
```
