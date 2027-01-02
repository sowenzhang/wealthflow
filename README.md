# Wealthflow

Wealthflow is a live, local-first household bookkeeping and planning app at
https://wealthflow.minibreaks.io/. It includes account-free Bookkeeping, review
views, Monthly Forecast, Savings Plan and Wealth Flow. The current product
direction and milestone order live in
[docs/wealthflow-v2](docs/wealthflow-v2/00-START-HERE.md). Live deployment does
not imply that every hosting, device or recovery check has been completed.

The product is a static website plus an installable, offline-capable PWA.
It has no bank links, backend, analytics or required market feeds. Native
packaging is not a supported target or release requirement. The website routes
are `/` (landing), `/manual-expense-tracker/` (public expense-tracker page),
`/privacy/` (privacy and recovery), and `/app/` (noindex application).
The expense-tracker page opens Bookkeeping in the same app; local records are
shared only when the browser and installed app use the same storage context.

## Read first

1. `docs/wealthflow-v2/00-START-HERE.md` through `06-TESTS.md` — current product,
   interface, storage, calculation boundaries, delivery and verification.
2. `docs/06-SCHEDULES-AND-CALCULATIONS.md` — authoritative existing Planning
   recurrence and accounting math.
3. `docs/10-DECISION-LOG.md` — confirmed scope changes and implementation decisions.

## Run locally

Use Node.js 22.12+ and npm:

```powershell
npm ci
npm run dev
```

Open the local URL printed by Vite. Public pages are at `/`, `/manual-expense-tracker/` and `/privacy/`; the web app is at `/app/`. Use `npm test`, `npm run lint`, and `npm run build` for checks. `npm run preview` serves the production build locally at `http://127.0.0.1:4173/`.

For production offline use:

```powershell
npm run build
npm run preview
```

Visit `/app/` once online on localhost or a hosted HTTPS origin. Under **Backup & settings → Offline & installation**, wait for **Offline reopening ready**. You can then reload, edit, calculate and export/import with the network disconnected. Use **Install Wealthflow** when offered, or your browser's Install app / Add to Home Screen menu. Install UI varies by browser; `file://` and insecure remote HTTP origins are not supported. Development mode deliberately does not install a worker.

For reproducible production-browser checks:

```powershell
npx playwright install chromium --only-shell
npm run test:smoke
```

Smoke tests build the production app, then verify offline reload/save/backup, multi-tab conflicts, a two-build update and recovery, install metadata/icons and automated WCAG checks at desktop/mobile sizes. The update rehearsal uses simulated Chromium, not an installed physical device. `npm run generate:icons` regenerates the original brand's local PNG/icon files.

GitHub Actions runs lint, unit tests, the production build and Chromium smoke tests for pull requests and pushes to `main`.

## Deploy to a VPS

Run `npm ci` and `npm run build`. Upload the **entire `dist/` directory** to the web root of `wealthflow.minibreaks.io`; do not upload only `dist/app/`. The output is static: no Node process or backend is required on the VPS. Configure the virtual host's document root to that directory (for example `/var/www/wealthflow`) and use a normal static-file handler, not a catch-all proxy to the Vite server. Keep `/` and `/privacy/` as directory indexes, serve `/app/` as its own directory, and return 404 for missing files instead of serving `index.html` for every URL. Serve `/app/manifest.webmanifest` as `application/manifest+json` and `/app/sw.js` as `application/javascript`; revalidate HTML, the worker and the manifest. Keep HTTPS enabled. See [hosting guidance](docs/wealthflow-v2/07-HOSTING.md) for migration and release checks.

Expected output: `dist/index.html` (landing), `dist/privacy/index.html`, `dist/app/index.html` (application), and `dist/app/sw.js` (scoped worker).

## Backup and restore

Open the dedicated **Backup & settings** page from either workspace. Use
**Settings section** to choose Ledger & combined backups or Savings Plan settings
and backups. Leaving the page returns to your workspace without discarding
unfinished edits. The ledger section exports either **Export ledger
JSON** or **Export combined JSON**. Import accepts legacy version 1 plan-only
backups and version 2 backups with explicit plan and/or ledger sections.
Review the listed sections and counts, export current data first if desired,
then explicitly choose **Replace listed data**. Import replaces only sections
present in the file; it never merges. An empty ledger section warns that it
will delete current ledger records. Cancelled, invalid or failed restores leave
saved data unchanged. Replacing the ledger also discards its unfinished entry,
forecast, trip, category and tag edits; a plan-only restore retains them.

There is no application-set backup size limit. Export and restore currently
process a whole JSON document in memory, so very large files can exceed a
device's memory or JavaScript string limits. Large-file recovery on constrained
devices remains a release concern; verify a backup in a separate profile.

Backups are plain, unencrypted JSON with private household records. Keep a
separate protected copy and verify it before relying on it. Ledger and Savings Plan
data remain local to this browser profile; they do not sync across devices or
browser installations. Savings Plan settings and plan-only JSON
backup controls are under **Savings Plan settings & backups** on the same page.
Settings shows the last browser download request. Browsers cannot confirm a download was saved; check the file
and test restoring it in a separate profile. These timestamps are device-local.

Automatic Folder Backup is planned, not implemented. The intended first release
requires encrypted backups; existing manual JSON exports remain unencrypted.

## Activity log

Wealthflow keeps a private, device-only activity log to help troubleshoot:
actions such as adding, editing or deleting an entry, saving the plan or
restoring a backup, plus predefined categories for refused or failed actions.
It does not store exception messages, stacks, arbitrary detail text or amounts;
it can record the sign of a failing amount. Earlier log entries are deleted
when this privacy change is installed; retention settings and financial records
are preserved. Activity timestamps reveal when the app was used, so review a log before sharing it.
Days roll over at local midnight and are kept for 3 days by default
(Off, 1, 2 or 3 days at most, and no more than 5,000 events). Under **Backup & settings →
Activity log** choose how long to keep it or open **View activity log** to
filter problems, download a `.log` file (JSON Lines) to share yourself, or
clear it. The log is stored separately from your records, is not included in
backups and is never uploaded.

## Use Savings Plan

1. **Accounts:** add the spendable/checking account receiving your pay, its starting cash and balance date. Starting cash accepts ungrouped amounts or comma-separated thousands, such as `1,234.56`. Add savings/brokerage/529 destinations as needed. Balances are manual snapshots; account deletion is blocked while schedules reference it.
2. **Income Sources:** add usual take-home pay, its receiving account and frequency (twice monthly, every 14 days, weekly, monthly, or once). Preview upcoming dates. Short months clamp to the last day; weekend shifts are explicit and bank holidays are ignored.
3. **Transfers:** choose source/destination and cadence, including every linked paycheck. Preview dates/funding, then save. Transfers into destinations count once; movements between destinations do not increase the contribution rate.
4. **Recurring Investments:** add a manual asset price, optionally set existing units, then add recurring buys. Fractional/whole-unit choices preserve residual cash. These are estimates; no trade is executed.

**Adjust forecast paycheck** opens an inline editor. The amount/date replace that occurrence in Savings Plan only; future usual pay stays unchanged. It does not record a ledger entry or update Monthly Forecast. **Revert to planned** removes the override after confirmation.

Opening another section keeps unfinished fields and the selected income month. A `draft kept` badge marks open editors; results use only saved data. Desktop results remain beside the plan; mobile has a sticky period/rate/balance/remaining summary. Settings and backup are disclosures, not separate feature tabs. See the documented [UX benchmark](docs/03-USER-STORIES-AND-UX.md).

Pausing a schedule hides its unrecorded income but retains recorded paychecks. Recurrence edits cannot orphan actuals; retargeting their receiving account is blocked. Semi-monthly pairs that could share a nominal February date (both days >=28, including last-day) are rejected. Monthly totals cover full effective-date calendar months and separate actual from expected income; they are **not** balances or safe-to-spend estimates.

## Projections and scenarios

The results panel includes **Balances over time** for all savings destinations or one selected account. It shows the opening snapshot, monthly closing samples and the exact forecast end date. With hypothetical returns, dashed lines show starting wealth plus net contributions/internal moves separately from total value. **Projection table (text alternative)** exposes exact cash, holdings, value changes and account names; the graph does not replace cash-shortfall warnings.

Open **Explore a scenario** in the same workspace. Select an existing transfer/purchase, change amount/cadence/active state, or enter your own asset return assumptions, then choose **Update scenario comparison**. Compare saving allocations, balances, units, cash minimums and buffer status. Nothing is saved or included in ordinary exports until **Apply scenario to saved plan** and explicit confirmation.

Scenario drafts are in-memory only: reload discards them, not your baseline. Baseline changes make an existing scenario stale; restart explicitly rather than overwrite newer data. Finish plan editors and update/discard pending scenario fields before applying. Cancelled or failed applies preserve saved data and scenario work. Horizon settings still offer 3m/6m/1y/3y/5y under **Backup & settings**.

## Forecast assumptions and safety

All account balance dates must match the projection start date. Enter cash/units **before that day's scheduled events**. Different-date snapshots are not reconciled or changed automatically; the forecast asks for correction.

Target, cashflow, and buffer are independent checks. No target or buffer is assumed. Without an essential reserve, remaining income is **unallocated before living expenses**, never safe spending. A reserve is a monthly planning allowance, not tracked expenses. With multiple spendable accounts, choose its source explicitly; a buffer is checked per spendable account and is not subtracted monthly.

Spendable-to-destination commitments post in full and can create a **warned** negative projection. An unfunded internal transfer is skipped. Asset buys are capped at available cash; only executed direct purchases out of spendable cash count as new allocations. Whole-unit/precision residuals stay in cash.

Contribution-only fixed prices are the default. Enable **Use my hypothetical asset returns** to apply user-entered annual price paths to each purchase and ending value. Paths use actual calendar-day differences / 365.25; prices and cash postings round half-up to cents, purchased quantities round down to configured precision. Cash uses exact integer cents; quantity/price calculations use `decimal.js`. Overflow or sub-cent assumed prices fail explicitly. Fees, taxes, distributions, dividends, and cash interest are excluded.

Data stays in IndexedDB in this browser profile and origin. Browser cleanup, device loss, or using a different port/origin can make the plan unavailable; keep your own backups. Wealthflow does not encrypt browser storage.

**Offline strategy:** the production worker caches only first-party static HTML/JS/CSS/icons/manifest, not inputs, results, backups or API responses. Financial state remains in IndexedDB. New versions appear in the header and wait for confirmation; unfinished editors and unapplied scenarios block reload. Safety is checked again after activation if new work starts while it is pending. **Later** dismisses the header notice; **Review app update** remains in settings. Other tabs are not automatically reloaded. Save their work before updating. Cache eviction/site cleanup/device loss can still remove data or offline assets; installation is not a backup.

**Version/migration policy:** IndexedDB version 2 adds ledger stores and
preserves the existing version 1 Planning store. A fresh install starts in
Bookkeeping; an upgraded profile with a saved legacy plan is directed to
Savings Plan once. Version 1 plan-only backups remain supported alongside version 2
sectioned backups. Unknown or invalid versions are rejected without erasing
saved data. Future migrations must be explicit, tested and non-destructive.

## Live distribution

The website and installable PWA share a single static deployment. No separate
app package, store submission, backend, bank connection or market feed is
required. Installation is optional; a browser can use `/app/` directly.
Browser profiles and different origins do not share data. Use explicit JSON
export/import to move records between them.

## Critical accounting reminder

`Spendable → Brokerage $200` is **one new saving allocation**. `Brokerage cash → SWPPX purchase $50` is **not a second saving allocation**. The purchase changes cash to shares within the brokerage account. The app must never show inflated saving rates or wealth from double counting.

## Delivery status

B1 delivers the first account-free ledger and keeps Savings Plan available. B2 adds
review: calculator amounts, repeat and split entries, optional trip mode, category
bars, tag filters and exclusions, trip totals across all dates, a calendar with a
day-by-category table, annual recorded net, category/tag rename and archive, and
permanent tag delete in Backup & settings. B3 adds Monthly Forecast: recurring expected
income and bills, record/match/skip/unlink per occurrence, month confirmations and
a remaining-spending or monthly-target allowance. A month is labelled a projection
only when income, bills and the allowance are all confirmed; otherwise it is a
partial estimate. It is never a bank balance. B4 adds Wealth Flow, a third workspace:
a recorded sources → uses diagram for a month with an equivalent drill-down table
(refunds netted, transfers excluded, a remainder or unfunded difference so both
sides reconcile to the cent), a planned flow from the saved plan that counts only
new saving from spendable money, projected destination balances, and an optional
essential-reserve estimate that is copied to Savings Plan only after review, with undo.
Actual net worth is not shown. Continue with the next milestone in
`docs/wealthflow-v2/05-DELIVERY.md`; do not treat later features in that brief as
implemented. Automated
browser/accessibility checks do not replace device-specific installation or
assistive-technology testing.

## GitHub Copilot CLI — repository entry points

- `AGENTS.md`: root behavioral contract loaded by Copilot CLI.
- `.github/copilot-instructions.md`: repository-wide rules.
- `.github/agents/wealthflow-builder.agent.md`: implementation specialist.
- `.github/agents/forecast-auditor.agent.md`: financial-logic reviewer.
- `.github/instructions/financial-engine.instructions.md`: rules scoped to financial source/tests once generated.

From this folder run `copilot`. To select the builder explicitly, use `copilot --agent=wealthflow-builder` or `/agent` inside the interactive CLI. Future changes should remain bounded by the product contract and preserve the completed acceptance scenarios. If agents aren't discovered in an existing session, restart the CLI.

Official reference: https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/create-custom-agents-for-cli
