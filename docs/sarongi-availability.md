# Sarongi website availability rule

Owner's final instruction, 3 December 2026: an existing item is available if
the supplied Excel list confirms positive stock OR live Positill has stock.
If neither confirms stock, show unavailable. Supplier identity alone is insufficient.
Customer browsing and search hide supplier items that meet neither criterion.
Admin and private Archive records remain intact; no listing or photo is deleted.

The 617 positive Excel codes are recorded in supplier-confirmed-stock.json.
Keep all colour/size suffixes. Approved photo mappings identify shared-code
colour families. B-BOW-2104 confirms 14 for website code B-BOW2104 even though
Positill currently has zero. Do not copy the Excel price over the website price.

Use exact supplier identity from the website supplier index (`supplier_name =
SARONGI`) or the reviewed Sarongi code set. Never infer the supplier from a title,
photo, or code prefix. Showroom products retain their exact source-index link;
Instore products carry the supplier availability marker in their catalogue payload.

This is website supplier availability, not an invented Positill quantity. Preserve
Positill balances, stock-unit verification, prices, basket contents, incoming
markers, publication controls and normal checkout validation. The rule does not
unhide or publish an item, assign a missing price, or bypass a missing selling unit.

Keep supplier-list dates and internal evidence notes off customer product screens.
Keep the reviewed evidence and rule in source control for maintenance.
