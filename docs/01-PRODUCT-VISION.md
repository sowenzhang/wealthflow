# Wealthflow — Product Vision

> [Wealthflow v2 direction](wealthflow-v2/00-START-HERE.md) covers manual Bookkeeping, Planning and Flow. Earlier MVP scope, UI and task order below apply to the original planner. Preserve its calculation contracts and regression tests. The v2 brief describes planned work.

**Status:** Product direction approved for personal-first MVP.  
**One-line promise:** Save with confidence. See your future.

## The problem

People often know their take-home pay and already have automated transfers and recurring stock/fund purchases. Yet they cannot easily answer whether those commitments are comfortable, how much money they will accumulate, or how many shares they could own over time. Conventional budgeting, bookkeeping, brokerage, and retirement-planning apps solve adjacent problems but bring unnecessary complexity.

## The three questions Planning must answer

1. **Am I saving enough?** Compare my scheduled savings and investments to *my* chosen contribution target, and show whether the schedule leaves a comfortable amount of money available.
2. **How much will I accumulate?** Project cash contributions and balances across multiple destination accounts (savings, brokerage cash, 529, etc.) over selectable horizons.
3. **How much will I own in these investments?** Project dollars contributed, estimated units/shares purchased, and hypothetical future value for each asset under recurring purchases.

## Emotional outcome

Users should finish a short session feeling informed and confident about starting, maintaining, reducing, or increasing their automatic schedules. Spending money left over is not presented as a moral failure.

## Product boundaries

- Manual Bookkeeping includes categories, tags and spending views. Keep receipt scanning, bank statement imports and budget envelopes outside this scope.
- **Not an investment/trading app.** No recommendations to buy or sell, trade execution, performance leaderboard, signals, or market predictions.
- **Not a full retirement planner.** No tax optimization, Monte Carlo engines, social security, or longevity modeling in MVP.
- **No account connection required.** User types plans and starting balances; the application works offline.
- **No business model first.** Build a useful, trustworthy personal tool before considering customers, subscriptions, or growth.

## Guiding principles

- Schedule-first instead of transaction-first.
- Three answers above the fold, with optional detail behind them.
- Contributions and hypothetical market growth must always be visually distinct.
- Accounts and assets are different entities; an account transfer is not the same as buying a stock.
- Never imply that a projected return, a savings target, or “safe to spend” is guaranteed.
- Keep manual entry fast, especially actual paychecks on mobile.
- Privacy, portability, and offline operation by default.

## Definition of MVP success

A person can set up paychecks, more than one saving destination, at least two differently timed investment buys, and see all three answers without an external account, financial API, or server. The same schedule produces the same forecast on every run. Users can export their configuration and restore it offline.
