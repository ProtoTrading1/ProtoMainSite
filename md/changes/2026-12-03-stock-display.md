# Stock display refinement — 3 December 2026

- Owner-approved visual-only refinement: separated numeric stock reading and refresh action; emerald positive quantity, slate zero/checking, amber unavailable, soft slate secondary button. Observation values and refresh callback unchanged.
- No stock, availability, API, database, basket or ordering changes. No migrations.
- Exact production baseline 2de12fe745db30cfc638d0676732e152450c5368; rollback dpl_33jCggg7S1p3D34WBP161EVtQoy7.
- All 1,123 node tests passed. Production build and focused lint passed. Actual React interaction verified at 720px and 320px: positive/zero/loading/unavailable, 44px target, no overlap/overflow, keyboard focus, no runtime errors.
- Local screenshot fixtures/scripts excluded from production. Release identity and live check recorded in local handoff after promotion.
