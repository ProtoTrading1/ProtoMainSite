# Automatic stock refresh — 5 December 2026

User requested automatic checks only every fifteen minutes. Prepared locally on top of the larger-product-photo candidate; no production deployment or database changes.

- Shared fifteen-minute clock gates catalogue interval, focus, online and visibility revalidation. Initial catalogue loading is not duplicated.
- Showroom card observations remain usable for fifteen minutes. New responses must still be fresh (30 seconds maximum), exact-code, authenticated Positill observations. Checkout/server freshness rules unchanged.
- Stable stock target identities avoid effect restarts caused by unrelated product-object rendering. Card focus/visibility events share a cooldown; manual Check live stock requests still bypass it once per click. Interrupted in-flight requests may resume; failed completed checks do not create a rapid retry loop.
- Existing three-request concurrency limit and alias/account separation retained. Basket synchronization, initial product discovery, manual checks and checkout are independent and unchanged.
- Thirteen focused stock/freshness/timing tests passed, changed JavaScript/JSX lint passed, production build passed. Full lint's previously recorded unrelated failure remains outside scope.
- Release follow-up: the existing browser stock scenario still advanced only 31 seconds. Updated it to assert no extra reads after 31 seconds plus focus/visibility events, and then refresh after fifteen minutes; failed-source and unchanged main-photo/unit checks are retained. This uses a virtual browser clock, not a fifteen-minute wall-clock wait.
