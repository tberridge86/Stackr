# StackR: the simple collector app

Prepared 30 November 2026 from the owner's clarified product goal. This is the
product direction and implementation contract, not a claim that the experience
is already delivered. The navigation and delivery targets below are proposals
derived from that goal.

Source baseline: `main` at `665523719b1d637ec4c06fbcbfd209e565a4a01f`.
Matching collection candidate: [PR #465](https://github.com/tberridge86/Stackr/pull/465),
runtime head `02347f2ce922841e089facbae433dad5dbca6d4a`. Preserve its existing
Home, catalogue, binder and ownership repairs. This document does not change
their runtime code, merge status or device acceptance.

Implementation follow-up: [route-level capabilities and CoroCoro access](../releases/collector-capabilities-corocoro-20261130.md).
That bounded slice does not mark the wider product contract delivered.

## Product promise

**Know what a card is, see a credible market value, and put it into a collection
with as little effort as possible.**

Use the existing English, Japanese, Simplified Chinese and Traditional Chinese
catalogue, including historical releases and CoroCoro issues. Continue that
work with its existing identities and evidence. Preserve other already-supported
languages and holdings, including Korean. English display translations must
never change the physical card's language or edition.

The main product is collection management, scanning and valuation. Marketplace
browsing, listings, checkout, offers, seller onboarding and payouts are outside
this release's primary experience. Existing commerce records and access controls
remain intact; hiding a route is not data deletion or an authorization boundary.

## 1. Three primary destinations

| Destination | Main job | What belongs here |
| --- | --- | --- |
| **Collection** | See and organise what I collect | Set binders, custom binders, owned/missing progress, all owned cards, duplicates and a compact estimated-value summary with coverage |
| **Scan** | Identify and value cards quickly | Single card by default; Seller Sweep and Import batch as secondary modes; one review tray and consistent result cards |
| **Discover** | Find a card or a collecting goal | One search for cards, sets and CoroCoro issues; language and era filters; set/issue pages with Start binder |

Collection is the landing screen. Reuse the useful Home work from PR #465 inside
that landing experience instead of maintaining two competing collection
dashboards. Settings, account, help and optional detailed value history remain
secondary destinations. Pokédex/species collections can remain children of
Discover or Collection; they do not need another primary tab.

The first-use journey should lead directly to **Start a binder** or **Scan a
card**. Remember the last language and destination binder. Use the current
authentication model; an account-flow rewrite is not part of this simplification.
Advanced filters and collection settings belong in a sheet, not permanently
above the card grid. Keep the existing visual identity and binder artwork.

## 2. Binders that are easy to understand

### Set binders

Choose a language and set, then start the binder. Show a complete, validated
checklist for that edition, including legitimate cards numbered beyond the
printed set total. Mark owned, adjust quantity, show missing and add a scanned
card without navigating to a separate inventory product.

Incomplete catalogue reads must not become an apparently complete checklist.
Preserve visible cached cards while a bounded refresh continues. If the total
is unknown, show progress as provisional rather than claiming 100% completion.
Use all legitimate printings for new standard binders. Preserve any explicit
collector-selected scope and its recorded rule/version in an existing binder;
explain a proposed expansion before changing that saved goal. Distinguish that
choice from an accidental legacy printed-total truncation: correcting omitted
cards must preserve ownership and explain the changed denominator.

### Custom binders

Start with a name and optional cover. Add any supported cards, mix languages
deliberately, arrange pages and track chosen goals. A Pikachu collection, an
artist collection or a favourite-card binder uses the same canonical cards and
ownership records as a set binder.

Moving or viewing an existing owned card in another binder must not silently
create another physical copy. A deliberate quantity increase records another
owned copy. Collection totals deduplicate shared ownership references, while
individual binder goals may legitimately refer to the same printing. Reuse the
existing ownership model first; prove any schema gap before proposing a migration.

### Optional master tracking

The switch changes **what the binder aims to complete**, not what the person
owns. Keep normal collecting as the default.

| Mode | Checklist rule |
| --- | --- |
| Standard | Each canonical card printing in the selected set/edition; secret-numbered cards remain included |
| Master | Expand the verified physical finishes/variants defined for those printings, such as normal, holo and reverse where applicable |
| Extra collecting goals | Stamped, event, magazine or other related releases only when their exact relationship and the user's selected scope justify inclusion |

Do not infer finish slots from available price columns. Do not assume every set
has the same variants. Display a short explanation of what the selected master
definition includes. Retain quantities, finish ownership, notes, costs and
history when the switch is turned off and back on.

Use one definition for binder detail, binder library, Home/Collection summaries
and backend aggregates. Catalogue revisions that add verified requirements must
explain the changed denominator; a collector's saved goal should not silently
change. Unknown finish evidence stays pending rather than generating invented
slots.

## 3. Reuse the catalogue, and describe coverage honestly

The ambition is historical coverage back to each language's beginning. Existing
imports are valuable assets, but four separate questions need separate answers:

1. Is the set/issue and its expected checklist established?
2. Are the exact card printing, language, edition and finish represented?
3. Is a suitable image delivered for that identity?
4. Is a usable, correctly matched market price available?

A card can be collectable in the app without a current price. An image match
does not prove a physical printing or finish. Missing artwork or price evidence
must not erase valid catalogue records or owned cards.

Use familiar labels in the interface: **English**, **Japanese**, **Simplified
Chinese**, and **Traditional Chinese (Taiwan)** where that is the actual market
edition. Preserve market/edition distinctions within Traditional Chinese rather
than assuming the language code alone proves a Taiwan release.

Internally maintain an evidence-backed coverage register by language, set/issue
and catalogue revision: expected population and source, present identities,
verified finishes, artwork status, recognition eligibility, priced identities,
and unresolved items. Unknown denominators remain unknown. Reconcile named gaps
and changed sources; do not repeatedly download or audit the whole asset library.

### CoroCoro belongs in Discover and collections

Represent the publication, issue month/year and associated cards explicitly.
An issue page can start an issue-based binder/checklist and link to the existing
canonical card identities. A navigable card reference is not proof of the
physical edition or finish supplied with that issue.

Keep issue ownership separate from ownership of an included card. Owning the
magazine must not mark every related card owned; owning the card must not claim
ownership of an intact magazine. Do not duplicate the same canonical printing
for every issue in which it is mentioned. Existing issue artwork and unusual
release animations are secondary to a clear issue list and reliable collecting.
Default issue completion includes verified inserts within the selected scope.
Prize draws, mail-in offers and other associated releases remain separate optional
goals; disputed or unresolved bindings remain pending.

## 4. One scanner experience, three capture modes

All modes should share image normalization, canonical identification, valuation
semantics, uncertainty handling and corrections. They differ in capture and
review ergonomics.

### Single card

Open Scan, frame the card, then see its image, name, language, set, collector
number and market estimate. A clear match can present the estimate immediately.
If the printing or finish is ambiguous, show the small relevant choice beside
the result. Use a remembered batch context as a hint or explicit user setting,
never as permission to relabel contradictory evidence.

The main actions are **Add to binder**, **Add to collection** and **Scan next**.
A price check alone does not write ownership. An undo must reverse an accidental
addition. Manual search remains a useful recovery path when recognition fails.

### Seller Sweep

Treat this as a **rapid valuation session** that a collector can use while
looking through a seller's cards. It must not require a seller account or enter
a listing workflow.

Accumulate cards in a visible tray, show the priced subtotal and how many still
need matching or valuation, and allow quick corrections. A frame containing
several distinct cards needs one independent region/result per card; rapid
sequential capture also belongs to the same session. Start with the reliable
capture method, then add multi-card detection when its overlap/occlusion behavior
is measured. Do not label a manual cropper as proven automatic multi-card sweep.

Separate repeated sightings of one physical card from a second identical copy.
Suppress duplicate video frames within a capture track; do not globally deduplicate
by card ID or artwork. Allow explicit quantity correction. Keep the session
recoverable after interruption and let the user decide which cards, if any, to
add to their collection. Market subtotal, seller's asking amount and amount
actually paid are different values.

### Imported Ricoh batches

Begin with **imported scanner output**. This reuses scanner capture software and
does not require building a printer/scanner driver or a new desktop application.
The owner's exact Ricoh model and representative output files remain unconfirmed.

Maintain batch ID, capture/file IDs, input order, front/back relationships,
original checksums, processing status and correction history. Detect actual
container type, orientation and supported frame policy; a `.jpeg` extension is
not proof of a simple JPEG. Retain originals and normalize reproducibly.

Pair front and back as one captured card where the input metadata establishes the
pair. Never count a back as another card. A content hash can help detect a
re-imported file, but it cannot establish that two identical physical cards are
one copy. Use explicit capture identities and review unresolved pairing.

Process through a bounded, resumable queue. A failed file must not discard the
rest of the batch. Retries must not add another holding or charge twice for one
processing request. Optional CSV export can carry reviewed identities, quantity,
condition, estimate, currency, source and timestamp without enabling a marketplace.
A watched folder or companion app is a later convenience, justified by measured
import friction.

## 5. The meaning of an immediate price

The promise should be **the latest usable market estimate for the identified
card, shown quickly**, with a clear state when evidence is missing.

Price selection must respect printing, language, edition, finish, condition,
grading company/grade where relevant, currency and market/source. An English
lookalike price cannot be silently presented as a Chinese or Japanese price.
A near-mint raw-card reference must not be presented as an assessed value for a
damaged copy or a graded slab.

Show the best permitted cached quote first and refresh in the background within
the existing provider policy. Preserve source observation time separately from
fetch time. Use GBP as the existing default, with the source currency and dated
FX treatment available where conversion occurred. Do not make a fresh-looking
label from an old observation merely because it was fetched today.

| Result state | User-facing behavior |
| --- | --- |
| Exact identity and usable estimate | Show estimate, relevant condition/finish basis and last observation/update information |
| Possible match or unknown finish | Ask for the specific distinction; keep any displayed reference explicitly provisional |
| Exact match, no usable price | Show **No reliable price yet**; still permit collecting |
| Stale estimate | Show the dated estimate as stale and refresh where permitted |
| Partially priced binder/batch | Show known subtotal plus priced/total counts and unresolved count |

Never replace missing prices with £0. A response that repeats the requested card
ID is not enough: verify the underlying provider item actually resolves to that
printing. Asking prices, buylist offers, model estimates and confirmed sold
observations retain their evidence labels. Market value is not purchase cost,
guaranteed sale proceeds or a listing instruction.

## 6. Put the learning into durable product assets

More chat prompts alone do not improve the scanner. Maintain these connected
assets in the existing architecture:

| Durable asset | What it contains | How it improves the app |
| --- | --- | --- |
| Canonical catalogue and mappings | Exact language/edition/printing/finish relationships and source evidence | All discovery, binder, recognition and pricing paths agree on the same card |
| Recognition release | Versioned reference/index/model, preprocessing policy and candidate-selection rules | The ordinary app can consume a reproducible, tested recognizer |
| Correction evidence | Original prediction, reviewed correction, source/capture identity, confidence context and consent/retention status | Repeated failure types become measured repair work |
| Regression and release evidence | Frozen evaluation sets, real-device cases, price/identity contracts and rollout receipts | A later change cannot quietly reintroduce known errors |

User corrections are evidence to review, not automatic ground truth. Separate
private uploads from public catalogue artwork. Do not train on or publish private
scans without the applicable permissions. Prevent duplicate physical-card,
session and shared-artwork leakage across training/development/evaluation splits.

Promote a correction rule, mapping or model only after it improves the intended
scope without breaking the protected cases. Connect accepted releases to the
normal app path; an owner-only experiment does not fulfil this product promise.
Keep the original failed benchmark gates and their evidence unchanged.

Prove one complete learning trace: a reviewed development correction passes
through the existing feedback/review path into a versioned mapping, policy or
reference release; an ordinary Scan prediction records and consumes that release;
fresh evaluation evidence verifies the intended effect. Reuse
`lib/recognitionFeedbackLoop.ts` and `lib/scanLearning.ts` where appropriate.
Do not select or tune the fix using protected evaluation errors.

Scale by measuring capture-to-reviewed-card throughput, not scanner feed speed
alone. Record decode failures, identity accuracy, review time, price coverage,
queue delay, retry rates, bytes stored and cost per reviewed/valued card. Increase
worker concurrency only after locating the bottleneck and checking service
limits, permissions and cost. Reuse the current GitHub/Supabase/Cloudflare/Railway
responsibilities and bounded page contracts; do not start with a platform rewrite.

## 7. Evidence that changes the implementation order

| Finding | Evidence and limit | Consequence |
| --- | --- | --- |
| The broad collection switch removes required features | `lib/appCapabilities.ts` and `components/StackrAppShell.tsx` at main exclude normal scan, CoroCoro and value-history routes. Screen-level checks also suppress valuation and scanner actions. PR #465 adds Discover and stored Home value, but retains the broad switch. | Separate commerce exclusion from collection, scan and valuation readiness. Do not fix this by flipping the broad switch off. |
| Useful collection repairs already exist | [Build 64 receipt](../releases/build64-collection-experience-20261104.md) and PR #465 cover full Japanese checklists, canonical binder progress and restored Home. Its Home value is a stored estimate with unavailable freshness. | Continue the matching candidate and retain those repairs. A stored Home total is not proof of scan-to-live-price delivery. |
| Imported catalogue records do not prove historical completion | [22 October quality receipt](../releases/catalogue-quality-denominator-20261022.md) reports 234 EN, 221 JA, 134 SC and 108 TC active sets, with unknown expected totals in each of those language groups. This is a dated set-quality inventory, not today's complete census. | Preserve the catalogue and reconcile exact coverage claims; do not advertise all sets/variants as verified complete. |
| CoroCoro has a reusable issue collection | [16 October continuation](../releases/corocoro-binder-continuation-20261016.md) distinguishes issue/card references from verified ownership bindings and leaves historical completeness unmeasured. | Expose the issue collection when the user path is ready; preserve unverified links as references. |
| Master completion definitions diverge | Binder helpers use canonical finish metadata; `lib/collectionSummary.ts` and the 25 October summary SQL still use provider price keys. PR #465 improves binder progress but does not change that summary logic. This is source evidence; live migration state is not reverified here. | Unify the denominator before making master completion a headline metric. |
| Existing capture components are useful but do not establish continuous Sweep | `lib/binderPageScan.ts` divides guided 1×1 through 5×5 page layouts into cells; the inventory scan callback returns one card to a review draft. Busy/cooldown and save idempotency do not track distinct physical copies. | Reuse crop/review/recovery components, then add and measure the missing session and multi-card behavior. Do not infer arbitrary overlapping-card detection from a grid cropper. |
| The scan price UI drops useful specificity | `app/scan/result.tsx` calls `fetchStackrPrice` with raw-card/GBP options without passing the selected language, finish or condition, and says “Fetching live prices”. It does guard against applying a default-variant quote to a different selected finish. | Forward available identity constraints and preserve the richer pricing response's provenance, scope and freshness. Do not describe every cached estimate as live. |
| Stored summary value has a separate basis | `lib/collectionSummaryValue.ts` contains a fixed USD→GBP factor of 0.79; `lib/collectionSummary.ts` marks freshness unknown. This is source behavior, not a current FX quotation. | Retain honest labels on the existing Home estimate and replace the conversion path deliberately before promising current market value. |
| The normal scanner is not established by the benchmark | [30 November evidence](https://github.com/tberridge86/Stackr/blob/42c6946533c896cb9063211677b109fb4e4affea/docs/releases/cardcorpus-extra-evidence-20261130/README.md) records disabled standard recognition engines, missing embedding assets and an offline catalogue backend/public downstream 404s at its observation time. | Recover a representative ordinary app/API journey before enabling the Scan promise. Health-only HTTP success is insufficient. |
| New scan evidence exposes input/output defects | The same report records 94 MPO inputs rejected by the raw decoder; normalization permits evaluation, but strict scoring still fails on duplicate exact candidates. The 47-front normalized cohort is mostly modern English, with one Japanese front. | Repair real input normalization and candidate uniqueness. Do not infer Chinese, historical or Ricoh-owner accuracy from that cohort. |

### What the fast-scanning products establish

Official [Card Dealer Pro setup documentation](https://carddealerpro.zendesk.com/hc/en-us/articles/21788884792219-Trading-Card-Scanner-Getting-Started)
describes scanner capture, image review, batch import, identification and pricing.
Its [supported-scanner list](https://carddealerpro.zendesk.com/hc/en-us/articles/21789296752539-Tested-and-Supported-Scanners-Trading-Card-Scanner-Application)
includes Ricoh fi-series devices. These establish a practical workflow pattern,
not a measured StackR integration, guaranteed handling safety or accepted-card
throughput for the owner's hardware.

[TCGplayer's Scan & Identify FAQ](https://help.tcgplayer.com/hc/en-us/articles/27302442668695-Scan-Identify-FAQ)
documents importing images from other scanners and review/correction of matches.
Its [technology explanation](https://help.tcgplayer.com/hc/en-us/articles/27303183354007-How-Scan-Identify-Technology-Works)
says a non-English card sharing artwork can initially match the English version.
That is direct reason to require exact-language validation in StackR, not evidence
that a vendor supplies complete four-language recognition or pricing. Reviewed
30 November 2026. No vendor purchase or integration is selected by this brief.

## 8. Delivery sequence

These are dependency-based slices, not promises of dates or completed work.
Catalogue/binder improvements can proceed while the scanner foundation is repaired.

| Slice | Focus | Exit evidence |
| --- | --- | --- |
| C1: capability boundaries | Separate commerce exclusion from collection, issue discovery, scan and valuation availability; prepare the three-destination shell | Commerce stays absent; intended child routes work; no broken engine is activated by a broad toggle |
| C2: collecting foundation | Carry forward PR #465; set/custom binders, consistent master counts, CoroCoro issue entry and canonical holdings | Same-account reopen, account change, missing/owned state, mode toggle and duplicate references retain correct quantities and progress |
| C3: one complete scan | Recover API dependencies and the ordinary app recognition route; normalize inputs, return unique candidates, resolve identity and a permitted quote | Representative real phone scan reaches a correctly labelled value or honest unavailable state, and can be added exactly once |
| C4: rapid sessions | Sequential Sweep, review tray, optional multi-card regions, import batches and pairing | Interrupted/retried sessions recover; ambiguous cards remain reviewable; repeated frames and real extra copies behave differently |
| C5: quality and scale | Expand real Ricoh/phone evidence across languages, historical releases, energies, finishes and magazine promos; tune measured bottlenecks | Per-cohort accuracy, review burden, coverage, latency, cost and capacity support the intended audience and workload |

### Acceptance measures

The following are proposed product targets and mandatory correctness checks,
not measurements already achieved. They supplement existing release gates:

- A user can start a set binder from a set page with one primary action; a custom
  binder needs a name, with cover and layout optional.
- Aim for useful cached binder content within 500 ms at p95 and a useful scan
  result within two seconds at p95 on a declared reference device/network.
  Measure cold and warm paths separately. A result may honestly require a match
  choice or lack a price; report price availability alongside latency so fast
  unavailable states cannot masquerade as successful valuation.
- Require zero lost or unintended duplicate ownership writes in the retry,
  account-switch, mode-toggle and interrupted-batch regression scenarios.
- Require correct language/printing/finish boundaries on protected challenge
  cases, including shared artwork, energies, card backs and CoroCoro links.
  A perfect finite suite is not proof of population-wide accuracy; report sample
  sizes, confidence intervals and false-confident matches by cohort.
- Report priced/eligible and identified/eligible counts per supported language
  and relevant era. Do not hide missing Chinese or historical coverage inside
  an English-heavy overall percentage.
- Measure reviewed, correctly identified and valued cards per minute for a full
  batch, including operator corrections. No cards/minute claim is accepted from
  hardware advertising or image ingestion speed alone.
- Acceptance on the affected installed app remains separate from source tests,
  API receipts, CI, merge and deployment.

## 9. Current delivery state

This change records the product contract and [copyable implementation prompts](collector-autoprompts-20261130.md)
in the existing collection workstream. It changes documentation only. It does
not activate routes, recognition engines, price providers or background tasks;
does not modify holdings or catalogue data; and does not merge, deploy or publish
a native/OTA build. Prior runtime checks remain attributed to their exact code
revision. There is no claim that the redesigned app is installed or complete.

Documentation review covered catalogue/CoroCoro/master scope and navigation,
pricing, scan-session behavior and embedded learning independently. The reviewed
clarifications preserve explicit saved goals, distinguish verified inserts from
associated releases, separate finishing a valuation session from adding ownership,
and require a concrete correction-to-normal-Scan release trace. Markdown structure,
relative links and whitespace were checked; runtime tests are not reclassified
as newly run for this documentation-only change.

Continue with the highest-impact unblocked slice, preserve existing approvals,
and prepare exact reviewable scope and rollback for any step that needs a new
production decision. Do not turn missing technical evidence into a generic
request to approve the entire project.
