# Shared colour descriptions and basket selection


## Colour descriptions and individual availability — 2026-12-03

- Connect verified named gallery colours to selected descriptions and basket photos across current and future products. Ordinary unlabelled gallery angles remain photos; separate-code variants retain their own stock handling.
- Add owner-authorised colour description and unavailable-for-new-orders controls in Product Manager and published Instore details, with revision guards, exact current-photo proof, idempotent audit and uncertain-save readback.
- Website-only migrations add the service-only labelled gallery reader and private colour controls; no Positill, main SQL, stock, price, unit or customer-basket writes. Instore content generation invalidates cached catalogue metadata.
- Verification: 1,139 storefront node tests; four actual App desktop/mobile browser tests; storefront build and focused lint. Admin lint/build, three route tests and 27 relevant UI tests pass. PostgreSQL-compatible isolated tests cover privileges, stale edits, replay, restore and unchanged stock/basket fixtures.
- Production Admin configuration: server-only STOCK_SUPABASE_KEY (Secret) and pinned STOCK_SUPABASE_URL reuse the existing website StockTracking identity. No credential value is recorded.
- Status: prepared for authorised release; final PRs, migration and deployment evidence recorded in the release follow-up.
