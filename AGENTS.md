# AGENTS.md — Wealthflow Repository Agent Contract

Wealthflow is a static website and installable, offline-capable PWA, not a native application target. It supports independent manual Bookkeeping, savings Planning and an incremental Flow view. Read docs/wealthflow-v2/00-START-HERE.md and the numbered v2 specs first. The v2 scope and milestones supersede earlier product exclusions and UI assumptions. The existing planning math and privacy protections remain binding.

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

- For Planning preserve: saving sufficiency under user settings, accumulated destination balances, and estimated holdings from recurring purchases.
- Do not build a budgeting app, investment adviser, brokerage connector, trading assistant, or account-sync platform.
- MVP entirely local; no backend, authentication, analytics, financial data upload, or required market feeds.
- Website routes are `/` (public), `/privacy/` (public), and `/app/` (noindex application). Do not introduce native packaging or release requirements; historical native references are not current scope.
- Recurrences are calendar/date deterministic; money postings precise; transfers conserved; brokerage purchases not double-counted.
- No universal ‘saving enough’ verdict. Missing essential-expense reserve means remaining income is `unallocated`, not safe spending.
- Default forecast is contribution-only; return assumptions are hypothetical and entered by user.

## Workflow

- For B-series work follow docs/wealthflow-v2/05-DELIVERY.md and 06-TESTS.md in that directory. For legacy Planning work implement only the requested vertical slice from `docs/09-IMPLEMENTATION-PLAN.md`.
- Begin with a compact plan; inspect existing code before changing it; keep project structure small.
- Write domain tests for recurrence, balances, and saving-rate invariants before elaborate visualization.
- Use named, synthetic test amounts only; never embed personal financial details.
- Run actual tests/build/lint that exist; do not claim success without execution.
- Update decision log when changing behavior and keep docs consistent with code.
- End each slice with modified files, tests run, remaining gaps, and next suggested slice.

## First task

When given an open-ended ‘build Wealthflow’ command, start with **B1** unless already completed and stop after validation rather than implementing the entire backlog in one pass.
