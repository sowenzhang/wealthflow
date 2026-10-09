---
applyTo: "src/domain/**/*.ts,src/storage/**/*.ts,tests/**/*.ts"
---

## Wealthflow finance-engine rules

Before editing calculations, read `docs/05-DATA-MODEL.md`, `docs/06-SCHEDULES-AND-CALCULATIONS.md`, and `docs/08-ACCEPTANCE-TESTS.md`.

- Preserve double-entry cash-transfer conservation and exact cent arithmetic.
- Use an injected `asOfDate`; never silently read current system time inside the projection core.
- Distinguish nominal date from weekend-adjusted effective date and keep stable occurrence IDs.
- Count new contributions only when spendable funds cross into savings/investing destinations or a spendable-funded purchase occurs; not on purchase of shares with previously allocated cash.
- Keep each asset's current price assumption separate from actual purchase spending, share units, and hypothetical ending value.
- No invented market data, guaranteed returns, or normative savings thresholds.
- Add targeted tests for any modified financial rule.
