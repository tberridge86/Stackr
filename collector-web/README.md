# StackR Collector web window

A separate, owner-private collector website. Its primary routes are Collection,
Scan and Discover. The retail shop, native app release lane and stored StackR
holdings are not modified by this project.

## What this slice delivers

- Custom binders and catalogue set binders; explicit owned-copy quantities,
  separate physical-version/condition/grade lots, wanted checklist targets,
  owned/missing views and optional master goals.
- Real, anonymous public catalogue reads through a fixed-route Worker bridge.
  Every UI request is bounded to at most 50 rows. Card search initially requests
  five rows; pagination retains its opaque cursor and filters.
- Existing supported catalogue languages, plus the repository's 46-issue
  CoroCoro research archive. Issue research never becomes a canonical ownership
  alias. A set with missing rows or uncertain pagination remains incomplete.
- Photo text extraction in the browser using pinned Tesseract.js 6.0.1, followed
  by editable fields and the unchanged ordinary StackR canonical matching rules.
  Card selection, version confirmation and adding ownership are separate steps.
- A browser-local collection scoped to the private Site identity. This is not a
  Supabase/StackR account link. Versioned JSON export/import moves a collection
  between browsers without writing to the existing app's holdings.

Market prices remain unavailable here. The StackR price endpoint requires a
valid Supabase account session and exact physical/pricing identity. This website
does not possess or substitute one. Seller Sweep and Ricoh batches remain future
integration work; no placeholder valuations or automatic ownership are offered.

## Source and build

Run from the StackR repository root:

```sh
npm run test:collector-web
node collector-web/scripts/build-recognition.mjs --check
```

The generated recognition bundle records hashes of the three actual native
source files it consumes. Only the catalogue transport import is substituted.
Browser retrieval uses at most three queries of five rows with a 28-second
whole-search deadline; the native helper retains its existing defaults.
Physical-card OCR accuracy and native/browser OCR parity are unmeasured.

Within `collector-web`, `npm run build` creates one self-contained Worker ES
module at `dist/server/index.js`. Essential UI source, the original StackR logo,
and the CoroCoro JSON are embedded. The hosting manifest omits `static` because
the Worker serves the HTML and the bounded public-read bridge. No paid provider,
database migration, production catalogue mutation or account credential is used.

The first OCR run needs network access for pinned public Tesseract worker/core
and the selected language pack. Google Fonts and approved catalogue image URLs
also use network access. Photo bytes stay inside the browser Worker; only edited
text goes to catalogue search. A file picker can take a phone photo or choose an
existing JPEG, PNG or WebP. This is not Ricoh batch processing.

For a separate deployment checkout, commit the reviewed StackR source, then run:

```sh
node collector-web/scripts/export-site.mjs /workspace/sites/stackr-collector
```

The export copies only committed collector files and the three attested native
dependencies into `upstream/lib`. `source-revision.json` binds that copy to the
full StackR source SHA. Standalone recognition regeneration uses those exact
sources and esbuild 0.28.1; in StackR it always prefers the ordinary app's files.
The Sites workflow separately commits and pushes the exported source before
packaging and private deployment.

## Data and account rules

The Worker accepts only selected public catalogue GETs. It never forwards
incoming Origin, cookies or Authorization to StackR, follows no redirects, and
bounds response size and request duration. It has no holdings, pricing,
provider-refresh, commerce or arbitrary URL proxy route.

Private Sites authentication supplies `oai-authenticated-user-id`; the session
route hashes it into a Site-local storage namespace and never reports it as a
StackR owner. The development server injects an explicitly local preview
identity only; that server is absent from the production bundle.

Every save/export binds to an immutable account scope, key and generation,
re-verifies the Site session, and ignores stale results. Account checking masks
private names and counts; changed/failed sessions revoke private photo state.
File-picker and backup parsing results remain bound to the initiating account.
Web Locks plus a storage snapshot check prevent a second window from silently
overwriting a newer local collection. Unsupported storage or lock capability
fails without replacing existing data.

Backups are local schema-v1 documents, limited to 2 MB. Import validates exact
identities, quantities, lot keys, variant/edition facts, language, allowed image
URLs and the absence of account/credential fields before explicit replacement.
That is consistency validation, not cryptographic verification of user-supplied
catalogue facts. Browser data is not a cloud backup; clearing it can remove the
collection. Existing StackR account data is never read or modified by this UI.

## Verification and rollback

Focused tests cover the real UI's account races in a VM, canonical/variant
preservation, master goals, no-ownership checklist additions, import bounds,
public-route isolation, shared scanner rules and cancellation. Fake browser
boundaries in unit tests do not establish actual OCR or device accuracy.

`node scripts/build.mjs --preview-checks` adds a development-only synthetic OCR
plumbing page at `/__checks/ocr`. The normal production build excludes it. The
synthetic text check is not a photograph, benchmark or quality score.

Rollback the private website by redeploying a previously saved Site version.
For the first version, removing private access to the new Site stops its use;
the native app and backend are independent. Revert the collector directory and
its CI step through a normal StackR PR if source rollback is required. No schema
or production ownership rollback exists because no such changes are made.

See `docs/releases/collector-web-20261130.md` in StackR for the tested revision,
live observations, independent review, deployment identity and next dependency.
