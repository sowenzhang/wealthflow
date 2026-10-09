# AGENTS.md — Wealthflow Repository Agent Contract

You are building **Wealthflow**, a narrow savings confidence and forecast utility for personal use first.

## Read in order

1. `docs/01-PRODUCT-VISION.md`
2. `docs/02-REQUIREMENTS.md`
3. `docs/04-ARCHITECTURE.md`
4. `docs/05-DATA-MODEL.md`
5. `docs/06-SCHEDULES-AND-CALCULATIONS.md`
6. `docs/08-ACCEPTANCE-TESTS.md`
7. `docs/09-IMPLEMENTATION-PLAN.md`

Read UX, privacy and decision log when relevant. Treat docs as authoritative, with schedule/calculation contracts taking priority for financial math. If two docs disagree, stop and record a concrete conflict instead of guessing.

## Nonnegotiable behavior

- Solve only: saving sufficiency under user settings, accumulated destination balances, and estimated holdings from recurring purchases.
- Do not build a budgeting app, investment adviser, brokerage connector, trading assistant, or account-sync platform.
- MVP entirely local; no backend, authentication, analytics, financial data upload, or required market feeds.
- Recurrences are calendar/date deterministic; money postings precise; transfers conserved; brokerage purchases not double-counted.
- No universal ‘saving enough’ verdict. Missing essential-expense reserve means remaining income is `unallocated`, not safe spending.
- Default forecast is contribution-only; return assumptions are hypothetical and entered by user.

## Workflow

- Implement only the requested vertical slice from `docs/09-IMPLEMENTATION-PLAN.md`.
- Begin with a compact plan; inspect existing code before changing it; keep project structure small.
- Write domain tests for recurrence, balances, and saving-rate invariants before elaborate visualization.
- Use named, synthetic test amounts only; never embed personal financial details.
- Run actual tests/build/lint that exist; do not claim success without execution.
- Update decision log when changing behavior and keep docs consistent with code.
- End each slice with modified files, tests run, remaining gaps, and next suggested slice.

## First task

When given an open-ended ‘build Wealthflow’ command, start with **Slice 0** and stop after validation rather than implementing the entire backlog in one pass.
