# Search miss triage

This process is read-only. It does not publish listings, change stock, widen
visibility, change packs/colours, run migrations or release a deployment.

For each candidate:

1. Record deployment commit, timestamp, channel, collection, category, stock,
   price and colour filters. Separate events before and after the release.
2. Replay from the signed-in customer's search box on mobile. Keep collection
   and filters identical when comparing the phrase with the exact SKU/barcode.
   Record query, request outcome, displayed exact codes and final results.
3. If the phrase works, mark it not reproduced. Never force a synonym based on
   an old zero-result count. A cart addition after zero results is a tracking
   review clue, not proof the event or product was wrong.
4. If the exact code works only after removing filters, classify the filter or
   collection difference. Preserve it; do not bypass the user's scope.
5. If the exact code is absent, compare source existence, authorised visibility,
   current stock/ordering eligibility, image rules and the eligible index.
   Distinguish missing source, held product, stale index and failed requests.
6. Only classify wording when the exact item appears under identical filters
   but its supported description does not. Inspect exact source descriptions
   and photos; never infer material, colour, pack or identity from a neighbour.
7. Add a negative regression as well as a positive one. Test the real search
   entry point, old stored tokens, exact-code controls and basket preservation.
8. Prepare a reviewable Preview candidate. Do not auto-deploy per miss or
   silently change a catalogue/stock record.

## Offline report

Run `node scripts/triage-search-misses.mjs evidence.json ISO_RELEASE_CUTOFF`.
The JSON input has `events` (read-only search export) and optional `cases`, each
with an explicit controlled `observation`. See tests for classification fields.
The report collapses case/whitespace repeats within the same collection,
filters and app version. Missing context is labelled unknown, not invented.
Pack numbers, colours, exact codes and distinct query wording remain distinct.
Keep raw customer analytics outside the repository.

## 8 December 2026 candidate

- Baseline: production commit `6cfcdf8ab15b43a27e3fc18bc097c05f3da6da1c`.
- `8620200108`, Instore: `PHOTO FRAME WOOD A4` matched wood, not wooden.
  Search-only wooden-to-wood normalization fixes the confirmed wording defect.
- `MQ005-10` and `MQ005-100`, Showroom: source spells sleeves as SLEAVES and
  omits clear/plastic. Exact photos show transparent A4 11-hole loose-leaf
  sleeves in distinct 10- and 100-page packs. Metadata is scoped to both exact
  codes plus the reviewed source identity. It never makes every sleeve clear.
- `NEC-ZBC1-MC`, barcode `ZBC1`: Zulu necklace already matches. Retain it as a
  control; no speculative cultural/style synonyms were added.
- Sleeves' recorded misses predate PR #353. Wood-frame events postdate that
  release. Historical exports lack filter/channel/version details and cannot
  establish the original customer context.
- New browser cases use the actual signed-in storefront search box, Main to
  Instore handoff, exact codes and unchanged isolated basket on desktop/mobile.
  They use isolated services, not a real customer session. Browser control was
  unavailable, so a real signed-in hosted mobile replay remains unverified.
- No fresh numeric Positill observation was obtained: the read-only live stock
  request stalled and was stopped. Cached quantities are not presented as fresh.

No production release, database change or catalogue/stock write is authorised
by this candidate. Hosted Preview evidence must be recorded separately from
the local isolated results; a login page alone is not a signed-in pass.
