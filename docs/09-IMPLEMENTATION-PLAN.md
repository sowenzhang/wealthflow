# Implementation Plan — Narrow Vertical Slices

> [Wealthflow v2 direction](wealthflow-v2/00-START-HERE.md) covers manual Bookkeeping, Planning and Flow. Earlier MVP scope, UI and task order below apply to the original planner. Preserve its calculation contracts and regression tests. The v2 brief describes planned work.

Work in small, demonstrable increments. Do not generate a large app in one undifferentiated step. Before each slice: review product boundaries and relevant acceptance tests. After each slice: run checks, document decisions, show demo scenario, and list remaining gaps.

## Slice 0 — Scaffold and test architecture

Create React + TypeScript + Vite project, simple navigation, lint/test tooling, IndexedDB adapter contract, basic accessible layout. Confirm local execution and offline strategy. Write domain interfaces before committing UI-heavy assumptions. Do not scaffold backend.

**Done:** app runs, blank-state explains the three Wealthflow questions; unit test runner works; no network request for financial operations.

**Owner-approved addition:** deliver working versioned JSON export/import in Slice 0, with strict validation, replacement preview/confirmation, and invalid-import preservation. This pulls backup functionality forward from Slice 5, not the forecast engine or service worker. Slice 0 allows editing the plan name/start date; account and schedule entry remain Slice 1 onward.

## Slice 1 — Accounts, income, actual paychecks

Add local accounts and starting balances; planned income schedules; one-tap record actual paycheck; income occurrence timeline, persistence, edit/pause. Include semimonthly and biweekly recurrence tests.

**Done:** acceptance A, D, E; reload preserves values.

**Implemented:** spendable/savings/brokerage/529/other account cash snapshots; income cadence entry/edit/pause; date-only monthly income timeline; record/edit/revert actual amount and deposit date; compatible backups. A/E linked-transfer date contracts are covered by a pure recurrence helper; actual transfer postings and allocation totals remain Slice 2. Additional lifecycle/reference cases are N/O.

**Owner-directed UI change:** compact task-focused views replace the Slice 0 marketing-like hero and placeholder answer cards. Setup guides the next required action; detailed forms/settings are disclosed only when requested.

## Slice 2 — Savings transfers and first answer

Owner explicitly requested Slices 2 and 3 together, with a context-preserving UI instead of adding feature tabs. Implement the conserved ledger first, then purchase simulation on that ledger.

Add transfer schedules (HYSA, brokerage, 529), cash ledger, contribution rate, unallocated income, optional target and monthly essential reserve, cash buffer status.

**Done:** acceptance B, F, G, H, K; target unset never receives a normative verdict.

**Implemented:** transfer creation/edit/pause, linked-paycheck dates, deterministic double-entry ledger, selected-period/monthly contribution rates, unallocated/after-reserve income, independent target/cashflow/per-account-buffer statuses and warning dates. Mixed-date snapshots are rejected without reconciliation; unfunded internal moves are skipped by owner choice.

## Slice 3 — Recurring investment purchases

Add asset reference prices and manually entered starting positions; fixed-price and annual-growth assumptions; units/shares simulation, partial/insufficient funding, separate brokerage cash and asset balance.

**Done:** acceptance C, I, K; asset purchases funded by brokerage transfer never double-count as savings.

**Implemented:** manual asset references and existing positions; recurring/fractional/whole-unit buys; fixed-price default or explicitly enabled hypothetical annual paths; executed principal, units, residual cash and gain/loss; capped funding and no double count. Inputs, inline editors and saved results share one workspace, with draft retention. Additional acceptance P/Q/R applies.

## Slice 4 — Projections and scenarios

Add three-question overview, cumulative account line chart, horizon selector, account/asset detail, baseline/scenario comparison, contribution-only defaults and clearly labeled hypothetical growth.

Basic answer text, horizon settings and account/holding detail were pulled forward as necessary context for Slices 2/3. Slice 4 adds isolated baseline/scenario comparison and purposeful visualization. The later owner-directed layout revision restores task tabs with mounted editors and saved-result context, preserving one workspace without a narrow results sidebar.

**Done:** acceptance J, M; useful on 360px mobile and desktop; charts have text equivalents.

**Implemented:** in-place ephemeral scenario editor/comparison with confirmed apply, stale/dirty guards and failed-save preservation; native SVG cumulative total/account projections with monthly/exact-end ledger-reconciled samples, contribution basis vs hypothetical value, and exact keyboard-accessible table alternatives. Owner-directed revision makes Projection the primary full-width tab and retains task drafts across navigation; tables keep readable columns with horizontal mobile overflow and no nested vertical scrolling. No market/financial network dependency. Unapplied scenarios are intentionally not persisted.

## Slice 5 — Offline/persistence hardening

Versioned backup export/import and migration policy, service worker/installability, accessibility fixes, privacy audit, end-to-end smoke tests.

Backup export/import is implemented in Slice 0 by owner request. Slice 5 must harden it for subsequent schema/calculation versions and offline installation.

**Done:** acceptance L, security and data-loss review; financial details not sent to a service.

**Implemented:** production-only app-shell precache, valid install manifest/local icons, offline-ready/install/update feedback, explicit draft-safe single-tab update activation, optional persistent-storage request, typed-confirmation atomic reset, and compare-and-save protection against stale tabs. Known schema-1 backups are explicitly validated; incompatible/future data is refused, not migrated or erased.

Production Playwright smoke tests cover offline reload/edit/forecast/export/import, static-only caches/no external financial requests, multi-tab conflicts, update confirmation with another tab's retained draft, manifest/icon sizes, and automated mobile/desktop WCAG checks. No backend/native wrapper/market feed was introduced. Device-specific installation and assistive-technology testing remain ongoing validation, not a promise of universal support.

## Not part of these slices

Mobile store submission, market APIs, notifications, multi-device sync, brokerage connections, AI assistant, dividend/tax modeling, monetization. Desktop/Android packaging is now the owner-approved post-MVP extension below; it does not broaden the financial product.

## Post-MVP Slice 6 — Native desktop and Android foundation

Owner requested downloadable/store-ready direction and Android support, and
selected Tauri 2 for desktop/Android while retaining the PWA. Add the thin native
wrapper, branded icons, build scripts, bundled offline assets, platform-aware
offline feedback, and native backup file pickers. Reuse the existing local
repository/forecast engine; do not add a backend, sync or new financial features.

**Acceptance:** S, with prior L/R preserved. Produce Windows installers and an
Android test APK; native file handling retains size validation and explicit
replacement safeguards. Keep signing secrets out of source control. Physical
device/accessibility certification, release signing, store metadata/privacy
forms and submission remain separate release work, not claims of this slice.

**Implemented:** native desktop/Android wrapper and icons, restricted file
pickers, bundled offline feedback, Android OS-backup exclusions, and native
system-bar/keyboard clearance. Windows MSI/NSIS installers and a debug APK/AAB
with ARM64/x86-64 support were built. Native Windows offline reopening and
Android emulator file export/import/confirmed restore, offline saved-input
reopening, and actual keyboard/tab clearance were exercised. Ten mocked native
boundary regressions supplement the existing PWA smoke checks; emulator results
are not physical-device, store or accessibility certification.

## Completion checklist each slice

- Scope limited to slice; no unrelated features.
- Documentation still matches implementation, or marked as updated with rationale.
- Representative acceptance scenarios have automated tests.
- Manual spot-check of money preservation and no double counting.
- User-facing labels distinguish actual, projected, and hypothetical amounts.
- Unit tests/lint/build run and results are reported truthfully; no passing claims without runs.
- Commit-sized deliverable and short summary of what changed and what is intentionally deferred.

## First suggested prompt to the coding CLI

> Read the repository instructions and `docs/01-PRODUCT-VISION.md` through `docs/09-IMPLEMENTATION-PLAN.md`. Implement **Slice 0** only, following the defined local-first architecture. Avoid adding features outside the three Wealthflow questions. Add tests, run validations, and report any design decisions and gaps. After Slice 0, stop and summarize.
