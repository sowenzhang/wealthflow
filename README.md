# Wealthflow

Wealthflow is a live, local-first household bookkeeping and planning app at
https://wealthflow.minibreaks.io/. It works in a browser and as an installable,
offline-capable PWA. No financial account, bank connection, backend, analytics
or market feed is required.

- **Bookkeeping** records expenses, income, refunds and transfers without an account.
- **Monthly Forecast** estimates a month from records and user-entered expectations.
- **Savings Plan** projects manual schedules, destination balances and estimated holdings.
- **Wealth Flow** shows recorded or planned flows without double-counting savings.

The public pages are `/`, `/manual-expense-tracker/` and `/privacy/`; the
noindex app is at `/app/`. See the [product specifications](docs/wealthflow-v2/00-START-HERE.md)
and [delivery status](docs/wealthflow-v2/05-DELIVERY.md). Live deployment is not
proof that every hosting, device or recovery check has been completed.

## Run and test

Use Node.js 22.12+ and npm:

```powershell
npm ci
npm run dev
```

For a production build and local preview:

```powershell
npm run build
npm run preview
```

Visit `/app/` on localhost or HTTPS and wait for **Offline reopening ready**
under **Backup & settings → Offline & installation**. The development server
does not install a service worker. Installation is optional and varies by browser.

Run `npm test`, `npm run lint` and `npm run build`. For production Chromium
checks, install the browser once and run:

```powershell
npx playwright install chromium --only-shell
npm run test:smoke
```

GitHub Actions runs lint, unit tests, the build and Chromium smoke tests for pull
requests and pushes to `main`. Automated tests do not certify physical devices.
See [acceptance tests](docs/wealthflow-v2/06-TESTS.md) and
[hosting checks](docs/wealthflow-v2/07-HOSTING.md).

## Use the app

Bookkeeping works independently of Savings Plan. Entries, categories and tags
are manual; transfers are excluded from income and expense totals. Monthly
Forecast is a projection, not a bank balance. It labels incomplete inputs as a
partial estimate.

In Savings Plan, enter accounts and snapshot dates, income, transfers and
optional recurring purchases. Starting cash accepts ungrouped amounts or
correctly comma-grouped thousands, such as `1,234.56`. Forecasts use saved
inputs, not unfinished drafts. All account snapshots must match the projection
start date and describe balances before that day's events.

The default forecast uses fixed user-entered prices. Optional returns are
hypothetical, not predictions. A transfer from spendable cash to savings or
brokerage counts as a new allocation; a purchase using that brokerage cash does
not count again. Without an essential-expense reserve, remaining income is
**unallocated before living expenses**, not safe spending. Targets, cash
shortfalls and buffers are separate checks. See
[calculation rules](docs/06-SCHEDULES-AND-CALCULATIONS.md).

## Backup, privacy and recovery

Financial data stays in IndexedDB in this browser profile and origin. Wealthflow
does not encrypt browser storage. Clearing site data, losing a device or moving
to another profile or origin can make records unavailable; installation is not
a backup.

Under **Backup & settings**, export a ledger, combined or plan-only JSON backup.
These files are **unencrypted** and contain private data: keep a protected copy
and test restoring it in a separate profile. A browser download request does not
prove that a file was saved.

Restore previews its sections and requires confirmation. It replaces only
included sections, never merges them; an empty ledger section warns of deletion.
Replacing the ledger discards its unfinished entry, forecast, trip, category and
tag edits; a plan-only restore retains them. Invalid, cancelled or failed
restores leave saved data unchanged. Whole-file processing can exceed a
device's memory or JavaScript string limits. See
[records and recovery](docs/wealthflow-v2/03-RECORDS.md).

Automatic Folder Backup is **planned, not implemented**. Its first release is
intended to require encryption; existing manual exports remain unencrypted.

The optional device-only activity log stores predefined event categories, not
amounts, exception messages or arbitrary text. Timestamps can reveal when the
app was used. Review a log before sharing it; it is not included in backups or
uploaded. See [privacy and trust](docs/07-PRIVACY-AND-TRUST.md).

## Updates and deployment

The following describes this checkout; a deployed release may differ.

Settings shows the package version, source revision, last successful update
check, offline readiness and browser storage persistence. Builds with
uncommitted changes are labelled; builds without Git metadata show an
unavailable revision.

While visible and online, the app checks automatically at most once every six
hours, including on foreground or reconnection; manual checks can run sooner.
The last successful check is kept locally when storage permits. Checks do not
activate updates. A new version appears in the header and requires confirmation;
drafts and pending writes block reload, including after activation. **Later**
dismisses the notice; **Review app update** remains in settings. Other tabs do
not reload automatically, so save their work first.

Deploy the entire `dist/` directory to the static HTTPS web root, not just
`dist/app/`. No server-side application process is needed. Follow the
[hosting and migration checklist](docs/wealthflow-v2/07-HOSTING.md) for cache
headers, retained assets, privacy, recovery and device verification.

## Further documentation

- [Product and specifications](docs/wealthflow-v2/00-START-HERE.md)
- [Planning calculations](docs/06-SCHEDULES-AND-CALCULATIONS.md)
- [Acceptance and regression tests](docs/wealthflow-v2/06-TESTS.md)
- [Decision history](docs/10-DECISION-LOG.md)
- [Repository contributor contract](AGENTS.md)
