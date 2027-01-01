# Product Requirements Document (MVP)

> [Wealthflow v2 direction](wealthflow-v2/00-START-HERE.md) covers manual Bookkeeping, Planning and Flow. Earlier MVP scope, UI and task order below apply to the original planner. Preserve its calculation contracts and regression tests. The v2 brief describes planned work.

## Actors and assumptions

One local user per installation. USD in MVP, but the design must not embed `$` in calculations. All amounts entered as take-home / after-tax unless explicitly labeled otherwise. No account authentication or cloud profile. User-entered balances are snapshots, not automatically reconciled.

## P0 — Must have

### R1. Setup and starting state
- First run asks for a projection start date, the user's spendable cash account, and optional current cash balance.
- Let user create multiple named destinations, each of type `savings`, `brokerage`, `529`, or `other savings goal`; checking/spendable accounts remain distinct.
- Allow starting cash balances for each account; optionally enter existing positions by symbol, units, and manual reference price. Starting wealth and future contributions must not be conflated.
- Entire experience works without registering, linking institutions, or downloading market data.

### R2. Income and recorded paychecks
- Planned recurring take-home income supports twice monthly (two specific dates, including last day), weekly, every two weeks, monthly, and one-time.
- Allow a different *actual* take-home amount for an occurrence when the paycheck arrives, without silently rewriting future scheduled amounts.
- Show next expected payday and a short, one-tap flow to record the actual deposit. Allow edits/deletion of actual overrides.
- Multiple income schedules may feed a spendable account.

### R3. Saving/transfers
- A recurring transfer records source account, destination account, amount, cadence, anchor/start date, optional end date, and active/paused state.
- Examples: spendable → HYSA every payday; spendable → brokerage biweekly; spendable → 529 monthly.
- Frequency options: weekly, biweekly, monthly, semi-monthly, every paycheck (linked to an income schedule), and one-time.
- Support explicit weekend adjustment (`none`, `previous weekday`, `next weekday`) where applicable; do not silently interpret bank holidays.
- A transfer between two already-designated savings/investment accounts is a movement of funds, NOT newly saved income.

### R4. Scheduled investments
- Recurring buy records the **funding cash account**, asset identifier (user-entered ticker/name), amount in dollars, recurrence schedule, start/end, and fractionality preference.
- Initial implementation supports manually entered reference prices and user-controlled growth scenarios. Market data is optional and not required.
- Show projected total dollars spent, incremental units purchased, starting units, ending units, estimated value, and uninvested residual cash.
- Buying from brokerage cash decreases that account's cash and increases its asset units; **it does not count as a second saving contribution** after a transfer into brokerage.
- Allow purchases funded directly from a spendable account without requiring a separate brokerage transfer; count only that external investment allocation once.

### R5. Three-question dashboard
- **Am I saving enough?** Show saving + investing contribution rate as percent of take-home income over selected period. Compare to user-set target and indicate whether schedule appears *affordable under entered assumptions*. No universal target or financial advice.
- **How much will I accumulate?** Show starting balances, new contributions, optional hypothetical growth, and projected balances by destination for horizons: 3 months, 6 months, 1 year, 3 years, and 5 years. User can choose custom dates later.
- **How much will I own?** Per-investment detail: recurrence, contributed dollars, estimated share/units purchased, optional starting units, estimated future value under chosen assumptions.
- **How much is left?** Distinguish `unallocated income` from `comfortable spending estimate`. Do not label anything “safe to spend” unless the user entered a minimal recurring expenses reserve and cash buffer.

### R6. Confidence and scenarios
- User can set a desired savings-rate target (optional) and minimum spendable-account cash buffer (optional).
- Optional single monthly *essential-expense reserve* amount, without categorization or transaction tracking. If absent, describe income minus automated commitments as **unallocated**, not safely spendable.
- Flag projected negative spendable balances or drops below buffer at any point in the horizon; do not silently allow “comfortable” status.
- A simple scenario lets user change contribution amounts, frequencies, or estimated return *without modifying the saved baseline* and compare outputs.

### R7. Local privacy, backups, accessibility
- Store local data only; support explicit export/import to a versioned JSON backup. Restore must preview impact or clearly confirm replacement.
- No analytics, ads, financial API credentials, or network calls by default.
- Accessible keyboard interactions, readable mobile charts, screen-reader descriptions, and clear number/date localization.
- Saving and reopening the app offline preserves data. Explain local device-loss risk and backup responsibility.

## P1 — Possible after MVP

- Native packaging and biometric lock are not current targets. The product is the static website plus an installable PWA; local reminders remain deferred.
- Explicit interest/APY for savings and 529 asset mixes; live prices via optional provider and user consent.
- Import/export CSV of schedules; recurring raises and bonus assumptions; multi-currency.
- Shareable *redacted* scenario summary, not personal account data.

## Explicit exclusions

Bank account syncing, Plaid, brokerage trading, stock screening, recommendations, purchase timing, tax reporting, automated bill payment, budget envelopes, monetization, login/sync server, AI assistant, and predictive market prices.

## Open design choices (defaults for prototype; don't treat as confirmed user preferences)

- Initial period: next 12 months, user can select 3m/6m/1y/3y/5y.
- Default savings target: **unset**; never assume 20% or 30%.
- Default return assumption: **0% contribution-only**, with user-editable hypothetical growth scenarios.
- No automated market data, multi-currency, dividend modeling, or tax assumptions.
