# Instore notes from main search to basket

The owner reported that searching stones through the main search shows Instore products without an immediate notes control, and explicitly required notes to appear in the basket. A read-only live Instore lookup confirmed S/PRECIOUS STONES 2mm, code 8613000635, as an example. No product descriptions or source records changed.

The main-search InstoreResultCard previously rendered only an instruction to open Instore Products and opened ProductCard without a preferenceSlot. ProductCard also omitted the supplied preferenceSlot inside its preview, despite showing it on dedicated Instore page cards.

## Change

- Show the optional preferred colour/design or notes field directly on compact Instore main-search cards.
- Show that same controlled input in the product preview, including previews from the dedicated Instore page.
- Carry the note through the existing item-preference basket field. Preserve selected colour and additional notes together. Do not clear typed notes on rejected adds.
- Keep stock/unit verification and existing availability rules unchanged. No existing basket is migrated or edited.

## Verification

- Before the change, the main-search regression failed because the notes textbox did not exist.
- Four new desktop/mobile scenarios pass for main search and dedicated Instore search: enter a note before opening the product, edit it in the preview, add to an isolated basket, verify the visible note, preserve a pre-existing item's quantity, and reload to verify account-basket persistence.
- The targeted 22-scenario run passed 20 scenarios; two mobile scenarios timed out in shared sign-in setup before entering the tested flow. Both passed on a targeted two-worker retry without application changes.
- Existing rejected-add preference preservation, reviewed-colour search, cross-catalogue loading and stale-response tests pass.
- Changed-file ESLint, diff check and production build pass.
- These browser tests run only on a loopback server with mocked account, catalogue, stock and basket services. No live basket, stock, product setting or order is modified.

## Release

Local candidate only. Production rendering was not inspected because Computer Use cannot initialize in this session. Opening www.proto.co.za through Codex was queued. Public push, merge and production release have not been performed for this notes change.
