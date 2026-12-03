# Motarro 60g air-clay colour group

Group the 13 verified ME035 colours on one card, Pink ME035-7 as the real primary product. Every option preserves its existing SKU/barcode, original photo, independent stock, price and unit. Different weights, sets, tools and brands remain separate. Existing Admin assignments take precedence. No site-wide flag change, database write, product republication or basket mutation.

Both full catalogue and exact-code paths attach the scoped group, with refreshed server ETags. Verification: seven focused clay/tassel tests, two actual App desktop/mobile option/basket tests and production build pass. Browser tests verify image URLs and exact basket identities with external image transport blocked; real live image rendering is checked separately after release.

Rollback: dpl_Droa4xAZUFY2dS3R6Jvee2ZVtDLm. Release evidence is recorded after domain verification.


## Released and checked on the live website

- PR #344, merged commit 7dde0a35b01c6d7aae49a4c864999ccdb0fbf0fc, tree 800bf40887095d04a9ab4fea2f5a4165405b731f. Production dpl_9bxwyq9pdCo4bpEFhyZ3yDDnJ2pT (protoportal-main-4at5tvjo6-proto-team.vercel.app), www.proto.co.za alias confirmed. Previous deployment dpl_Droa4xAZUFY2dS3R6Jvee2ZVtDLm retained for rollback.
- Signed-in in-app browser: ME035 and ME035-7 searches show one 13-option card with Pink main image. All 14 modal images (main plus 13 option images) loaded. Dark Blue ME035-16 showed 48, Orange ME035-24 showed 44 and Purple ME035-12 showed 0 with Add disabled. Source code and image changed with the selection. No Add or order action performed.
- Limitation: Pink's customer live-stock reading returned unavailable during the check, despite separate read-only Positill confirmation of 79. No balance was overridden. This numeric customer reading remains unconfirmed; grouping and independent option identities were verified.
- 27 focused unit regressions, two desktop/mobile actual App browser cases, focused lint and build passed. CI unit/build steps passed; full CI browser suite running at release recording.
- No database updates, source stock/price/unit changes, incoming marker changes or basket writes by this task. Site-wide grouping flag unchanged. Only exact ME035 60g members grouped.
