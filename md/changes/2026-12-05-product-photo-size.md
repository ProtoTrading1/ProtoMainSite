# Larger customer product photographs — 5 December 2026

Baseline: live storefront fd7a6313235d2e19466b98ac8c71dcc06fbd0c6a, deployment dpl_DZJxh28h8JYczyzeEu26iXyNFUbP. Separate branch codex/larger-product-photos-20261205. No production changes.

- Removed the JavaScript square-size cap from ProductImage. CSS now fits each whole photograph into the available rectangle and adapts to resize automatically; no cropping, stretching, file edits or source URL changes.
- Product-card photo areas: desktop 260 to 320px; mobile 168 to 208px; narrow phones use a single-column grid and 280px image area (248px at 380px and below). Skeletons share the same height.
- Instore search no longer overrides shared cards to 132px photos. Instore result images use a square instead of a 4:3 frame. All existing colour/gallery photos use the shared renderer.
- Mobile product viewer uses 42svh bounded to 280–360px rather than a 236px maximum panel and 200px maximum image. Product details and ordering controls remain present.
- Verified actual ProductCard and Instore result rendering locally using existing MA001-1, MA024-4 and MA001-3 photographs. Desktop and 390x844 checks confirm contain fitting; phone grid is one 340.8px column with no horizontal overflow. Enlarged mobile viewer image panel is 354px with a 274px main-image region; thumbnails remain usable. Final viewport override reset.
- Five existing catalogue and colour/basket identity checks passed. Changed JSX lint passed. Production build passed. Full-project lint has one pre-existing no-useless-escape error in tests/catalogue-discovery-foundations.test.js:40 and one unrelated effect-ref warning; neither was changed.
- Local preview entry and dummy localhost auth settings are untracked and must not be released. No database, original-image, stock, price, basket, visibility or product metadata changes.
- Limitation: blank margins embedded inside a source image remain part of that file. Layout fitting cannot remove them without an individual photo adjustment.
- Release regression: the scroll-restoration test must bring the photo button into view before capturing its baseline. A larger whole card no longer always fits the viewport; recording before Playwright's normal click-target scroll incorrectly reported a 30px modal jump. The application scroll-restoration code is unchanged.
