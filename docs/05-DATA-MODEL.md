# Conceptual Data Model and Invariants

> [Wealthflow v2 direction](wealthflow-v2/00-START-HERE.md) covers manual Bookkeeping, Planning and Flow. Earlier MVP scope, UI and task order below apply to the original planner. Preserve its calculation contracts and regression tests. The v2 brief describes planned work.

This is a contract, **not executable code**. Implementation may choose exact TypeScript types; preserve semantics and IDs.

## Entities

### Plan

- `schemaVersion`, `planId`, `currencyCode` (USD for MVP), `asOfDate`, optional `displayName`.
- `accounts[]`, `incomeSchedules[]`, `transferSchedules[]`, `purchaseSchedules[]`, `paycheckActuals[]`, `assetReferences[]`, `settings`, `scenarioOverrides[]` (or separate ephemeral scenarios).

### Account

- Stable `accountId`, display name, `kind`: `spendable`, `savings`, `brokerage`, `529`, `other-savings`.
- `startingCashCents`, snapshot date, optional manual `startingHoldings[]` (asset ID + quantity + reference price or valuation).
- An account is a **container**. Buying an asset within it does not move it to a different savings destination. User may hold cash and securities in brokerage/529.
- Forecasts require all snapshot dates to equal `Plan.asOfDate`. Cash and units describe the beginning of that date, before its scheduled events. Other snapshots can remain stored, but are not silently reconciled or relabeled.
- A spendable account is a source of income/automation. More than one can exist later; V1 must support at least one.

### IncomeSchedule

- `scheduleId`, `targetAccountId`, planned **net** amount, recurrence, start/end, active flag, optional label.
- Actual paycheck is an override tied to `(scheduleId, nominalOccurrenceDate)`; it may optionally have a recorded actual deposit date.

### TransferSchedule

- `scheduleId`, `sourceAccountId`, `destinationAccountId`, amount, recurrence, active/paused, start/end, description.
- Money is **not** created by a transfer. The source loses exactly what destination gains.
- For *new allocation rate*, count only movement from `spendable` to designated saving/investment destinations, not rebalancing between destinations.

### PurchaseSchedule

- `scheduleId`, `fundingAccountId`, `destinationAccountId` (typically same container; if direct purchase from spendable, funds settle into investment destination), `assetId`, dollar amount, recurrence, fractional share flag, active/paused, start/end.
- A purchase produces a cash debit and an asset quantity increase priced according to the selected scenario on execution date. Direct purchase from spendable increases new investment allocation; brokerage-cash purchase does not.

### Recurrence

- Type `once | weekly | biweekly | monthly | semimonthly | per-paycheck`.
- Base `anchorDate`, interval where applicable, `daysOfWeek` for weekly if needed, monthly day(s) or `last-day`, linked income schedule for per-paycheck, weekend policy `none | previous-weekday | next-weekday`, optional explicit end date.
- An occurrence has **nominal date** and **effective date**. Nominal date remains the stable identity when weekend adjustment shifts the transaction.

### AssetReference / ForecastAssumption

- Stable asset ID, ticker or user-entered identifier, display name, user-provided reference unit price and date, selected annual hypothetical price return (0% default), optional negative return assumption, and share precision/fractional capability.
- **No market API or expected return recommendation.** Investment projections use user-configured illustrative scenarios.

### Settings

- `desiredSavingsRatePercent` optional, `minimumSpendableBufferCents` optional, `monthlyEssentialReserveCents` optional and reserve timing, projection horizon, date display preferences.
- Optional `reserveAccountId`: explicit spendable funding account for the synthetic allowance. Legacy omission is unambiguous only with exactly one spendable account. The minimum cash buffer applies per spendable account.
- Optional `useHypotheticalReturns`: false/omitted defaults to fixed-price contribution-only projections; enabling it explicitly applies each asset's user-entered annual price return.
- No default judgment of “enough”; absence of a target means show rate without assessment.

### ProjectionOutput (derived; never primary saved data)

- Daily/occurrence timeline, cash-by-account, units-by-asset-and-account, principal contributed, new allocations from spendable accounts, computed income, growth assumptions, min spendable balance and warning dates.
- Distinguish: starting balances, contributions in horizon, internal transfers, spendable funds remaining, hypothetical market appreciation.
- Slice 4 adds derived opening/monthly closing/exact-end account samples, not primary stored balances. Contribution basis starts with opening cash/holdings value, incorporates net cash flows and executed direct purchases, and excludes holding gain/loss. Internal moves redistribute basis without increasing destination-wide contributions.
- Ledger events include requested/executed/unfunded cash, per-account cash postings, new-allocation cash, actual/planned income source, and purchase units/assumed prices/residuals. Derived monthly metrics use effective-date periods and mark partial months.

## Invariants

1. All identifiers stable and unique; deleting an account with referenced schedules must be blocked or explicitly handled.
2. Cash transfer posts equal debit/credit and zero net total across accounts.
3. Buying assets from already transferred brokerage cash is **not** counted as new savings a second time.
4. Historical actual paycheck replaces, never adds to, the planned paycheck for the corresponding nominal occurrence.
5. Never use negative contribution / buy amounts to model a withdrawal in MVP. If modeled later, introduce an explicit withdrawal transaction kind.
6. Forecast output can be recreated from persisted inputs and an explicit calculation version.
7. Money, share units, and market values are tracked separately; growth never inflates *contribution rate*.
8. Cash cannot become silently negative by filling unfinanceable purchases. Represent shortfall as warning and record a documented attempted-versus-executed event state.
9. Every displayed number has a date range and category of measurement.

## Ephemeral scenario contract (Slice 4)

Scenario state holds independent validated baseline/candidate plans and an in-memory baseline fingerprint. Supported overrides modify existing transfer/purchase amount, recurrence, dates or active state, and existing asset annual return / hypothetical-mode choice. IDs, snapshots, recorded paychecks and baseline storage remain unchanged while exploring. Apply returns a validated candidate only for a still-current, changed scenario; persistence and explicit confirmation are application responsibilities. Unapplied scenarios are not exported or stored.
