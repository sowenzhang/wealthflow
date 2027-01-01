# Wealthflow

Wealthflow is a local-first household bookkeeping and planning app. The current
product direction and milestone order live in
[docs/wealthflow-v2](docs/wealthflow-v2/00-START-HERE.md). B1 adds an account-free
Bookkeeping workspace alongside the existing Savings Plan workspace, B2 adds its
review views, B3 adds a Monthly Forecast and B4 adds a Wealth Flow workspace. Later
milestones are not presented as shipped features. Existing Planning calculations
and their regression tests remain in scope for compatibility.

The app runs as a browser PWA and retains its existing Tauri desktop/Android
targets. It has no bank links, backend, analytics or required market feeds.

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

Open the local URL printed by Vite. Use `npm test`, `npm run lint`, and `npm run build` for checks; `npm run preview` serves the production build locally.

For production offline use:

```powershell
npm run build
npm run preview
```

Visit once online on localhost or a hosted HTTPS origin. Under **Backup & settings → Offline & installation**, wait for **Offline reopening ready**. You can then reload, edit, calculate and export/import with the network disconnected. Use **Install Wealthflow** when offered, or your browser's Install app / Add to Home Screen menu. Install UI varies by browser; `file://` and insecure remote HTTP origins are not supported. Development mode deliberately does not install a worker.

For reproducible production-browser checks:

```powershell
npx playwright install chromium --only-shell
npm run test:smoke
```

Smoke tests build the production app, then verify offline reload/save/backup, multi-tab conflicts, confirmed updates, install metadata/icons and automated WCAG checks at desktop/mobile sizes. `npm run generate:icons` regenerates the original brand's local PNG/icon files.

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
saved data unchanged.

There is no application-set backup size limit. Export and restore currently
process a whole JSON document in memory, so very large files can exceed a
device's memory or JavaScript string limits. Large-file recovery on constrained
devices remains a release concern; verify a backup in a separate profile.

Backups are plain, unencrypted JSON with private household records. Keep a
separate protected copy and verify it before relying on it. Ledger and Savings Plan
data remain local to this browser profile or native app profile; they do not
sync across devices or installations. Savings Plan settings and plan-only JSON
backup controls are under **Savings Plan settings & backups** on the same page.
Settings shows the last confirmed native file save and the last browser download
request separately. Browsers cannot confirm a download was saved; check the file
and test restoring it in a separate profile. These timestamps are device-local.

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

1. **Accounts:** add the spendable/checking account receiving your pay, its starting cash and balance date. Add savings/brokerage/529 destinations as needed. Balances are manual snapshots; account deletion is blocked while schedules reference it.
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

**Offline strategy:** the production worker caches only first-party static HTML/JS/CSS/icons/manifest, not inputs, results, backups or API responses. Financial state remains in IndexedDB. New versions wait for **Review app update** and confirmation; work-in-progress and unapplied scenarios block reload. Other tabs are not automatically reloaded. Save their work before updating. Cache eviction/site cleanup/device loss can still remove data or offline assets; installation is not a backup.

**Version/migration policy:** IndexedDB version 2 adds ledger stores and
preserves the existing version 1 Planning store. A fresh install starts in
Bookkeeping; an upgraded profile with a saved legacy plan is directed to
Savings Plan once. Version 1 plan-only backups remain supported alongside version 2
sectioned backups. Unknown or invalid versions are rejected without erasing
saved data. Future migrations must be explicit, tested and non-destructive.

## Intended launch approach

Wealthflow now shares one React/TypeScript app and deterministic engine across
the offline PWA and a **Tauri 2 desktop/Android app**. Native installers bundle
the UI, so they need no hosted website or online first launch. No application
server, bank connections, analytics or market feed is introduced.

### Windows app

Install Rust, Microsoft C++ Build Tools (Desktop development with C++), and
WebView2 as described in the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```powershell
npm ci
npm run app:dev
npm run app:build
```

Windows outputs are under `src-tauri\target\release\bundle\nsis` (setup EXE)
and `src-tauri\target\release\bundle\msi`. These initial installers are not
publisher-signed; public distribution needs signing and release review.
Other desktop operating systems need their own platform tools/builds.

### Android app

The Android Studio project is included at `src-tauri\gen\android`. Install
Android Studio, JDK 21, Android SDK command-line tools, the SDK platform
specified by its `compileSdk`, build tools, and a side-by-side NDK. Set paths
in your current PowerShell session (substitute your actual install paths):

```powershell
$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-21.0.9.10-hotspot'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NDK_HOME = "$env:ANDROID_HOME\ndk\29.0.14206865"
rustup target add aarch64-linux-android x86_64-linux-android
npm run android:build:debug
```

The ARM64 debug APK is under
`src-tauri\gen\android\app\build\outputs\apk\universal\debug`.
It can be sideloaded for testing, not submitted as a store release.
For a connected phone/emulator, use `npm run android:dev`. If regenerating
the native project, use `npm run android:init`; review generated changes
before overwriting platform customizations. For an x86-64 emulator build:

```powershell
node .\node_modules\@tauri-apps\cli\tauri.js android build --debug --target x86_64
```

`npm run android:build` builds release ARM64 APK/AAB artifacts. Before
distributing them, configure a private signing key and follow
[Tauri's Google Play guide](https://v2.tauri.app/distribute/google-play/).
Keep keystores/passwords out of Git. The application ID is
`io.github.sowenzhang.wealthflow`; debug installs use a `.debug` suffix.
Confirm the permanent ID, store policies, privacy disclosures, target SDK,
versioning, and real-device behavior before first publication. No store
submission or signing credentials are configured by this slice.

### Local data and backups across installations

Native builds retain the validated IndexedDB repository in the app's local
WebView profile; they do not share storage with a browser PWA, a different
device, or the debug installation. Export/import JSON to move a plan.
Native backup actions use system file pickers and access only selected files,
including Android document-provider URIs. Restore still requires the existing
preview and explicit replacement confirmation. Backups/local storage are not
encrypted by Wealthflow; uninstall, app-data cleanup, or device loss can erase
the plan.

Android OS cloud backup and automatic device transfer of app storage are
disabled; explicit JSON export/import remains the portability mechanism.

Native builds do not register service workers or offer browser install/update
buttons. Updates arrive through the installer/store; save drafts and export
first. `npm run build` still generates the PWA for HTTPS/localhost delivery.
The native brand icons can be regenerated with:

```powershell
node .\node_modules\@tauri-apps\cli\tauri.js icon .\public\pwa-512x512.png
```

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

## GitHub Copilot CLI — native entry points

- `AGENTS.md`: root behavioral contract loaded by Copilot CLI.
- `.github/copilot-instructions.md`: repository-wide rules.
- `.github/agents/wealthflow-builder.agent.md`: implementation specialist.
- `.github/agents/forecast-auditor.agent.md`: financial-logic reviewer.
- `.github/instructions/financial-engine.instructions.md`: rules scoped to financial source/tests once generated.

From this folder run `copilot`. To select the builder explicitly, use `copilot --agent=wealthflow-builder` or `/agent` inside the interactive CLI. Future changes should remain bounded by the product contract and preserve the completed acceptance scenarios. If agents aren't discovered in an existing session, restart the CLI.

Official reference: https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/create-custom-agents-for-cli
