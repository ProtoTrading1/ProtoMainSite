# Browser regression fixture repair

The real-SQL basket browser fixture stopped before checkout because its reviewed source hashes predated the current production handlers. Refresh the eight changed pins against main `8fd6ac9e2050f4dee2461dea5940b3d714ddd86d` and pin the listing-policy and colour-control readers. Allow only their exact synthetic-product read requests inside the fixture; all writes and unknown outbound requests remain blocked.

The supplier-unit test expected obsolete stock-and-unit error wording for a supplier item whose availability is already confirmed. Expect the selling-unit warning, and separately exercise wrong-product and unknown-unit responses. Both still hold Add to Cart until the verified retry.

Validation: affected Playwright files on desktop and mobile: 11 passed, 1 intentionally skipped (duplicate mobile SQL scenario). Changed-file ESLint and diff whitespace checks pass. Assertions still verify one durable order across a lost receipt/retry, exact variants, pending delivery jobs, zero notifier calls and no outbound escapes.

Scope: browser fixtures and tests only. No customer application code, migration, live database, stock, In-store visibility or unavailable-colour changes.
