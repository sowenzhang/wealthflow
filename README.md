# Wealthflow

**Local-first app for desktop, Android and PWA.** Slices 0-5 implement accounts/income, actual paychecks, transfers, contribution/cashflow checks, investment estimates, accessible charts, isolated scenarios, and offline storage safeguards. The owner-approved Tauri 2 packaging extension adds native desktop/Android builds using the same app and engine. No bank links, trading, backend, or market feeds.

> Wealthflow is a simple, local-first savings confidence and accumulation planner. It answers: Am I saving enough? How much will I accumulate with my schedules? How much will I own in each automatically purchased investment?

## Read first

1. `docs/01-PRODUCT-VISION.md` — product boundaries.
2. `docs/02-REQUIREMENTS.md` — MVP scope and out-of-scope.
3. `docs/06-SCHEDULES-AND-CALCULATIONS.md` — authoritative recurrence/accounting math.
4. `docs/08-ACCEPTANCE-TESTS.md` — examples the coding agent must pass.
5. `docs/09-IMPLEMENTATION-PLAN.md` — incremental implementation order.

Remaining docs define UX, architecture, data model, privacy and decision status.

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

Open **Backup & settings**, then choose **Export JSON backup**. Plan name/start date and forecast assumptions are under **Plan details & confidence settings**. Export includes only the saved baseline, not unsaved drafts. The file is human-readable and unencrypted; treat it as private financial information.

To restore, choose a Wealthflow JSON file (up to 5 MB), review its name, start date, account and schedule counts, and explicitly confirm **Replace plan with backup**. Import replaces rather than merges, including unsaved drafts after confirmation. Cancelled, invalid, incompatible-version, or failed imports preserve saved data. The format records schema, backup and calculation versions. `forecast-1` and compatible `income-1`/`scaffold-1` inputs are supported; unknown versions are rejected, not silently migrated.

Normal saves compare the persisted baseline with the version this tab loaded. A newer save from another tab blocks stale overwrite and asks you to reload. Explicit import/reset are separate atomic replacement operations, not ordinary saves.

**Reset local plan** requires confirmation by typing `RESET`. Export first: reset removes saved plan inputs and this tab's drafts, but does not delete downloaded backups or app-shell caches. A failed reset leaves saved inputs intact. Other tabs must reload before saving.

## Use the Plan workspace

1. **Accounts:** add the spendable/checking account receiving your pay, its starting cash and balance date. Add savings/brokerage/529 destinations as needed. Balances are manual snapshots; account deletion is blocked while schedules reference it.
2. **Income:** add usual take-home pay, its receiving account and frequency (twice monthly, every 14 days, weekly, monthly, or once). Preview upcoming dates. Short months clamp to the last day; weekend shifts are explicit and bank holidays are ignored.
3. **Transfers:** choose source/destination and cadence, including every linked paycheck. Preview dates/funding, then save. Transfers into destinations count once; movements between destinations do not increase the contribution rate.
4. **Purchases:** add a manual asset price, optionally set existing units, then add recurring buys. Fractional/whole-unit choices preserve residual cash. These are estimates; no trade is executed.

The next-paycheck action opens its inline editor. Actual amount/date replace that occurrence only; future usual pay stays unchanged. **Revert to planned** removes the override after confirmation.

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

**Version/migration policy:** current IndexedDB structure and plan schema are version 1. All supported prior backups contain valid schema-1 inputs and are explicitly validated; no fictional migration is needed. Unknown plan/backup/calculation/database versions are refused without erasure. Future migrations must define and test an explicit transformation, preserve originals on failure, and require a backup/replacement preview where appropriate.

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

## MVP scope completed

The documented MVP slices are complete. Use the app with synthetic or manually entered plans and keep backups before expanding scope. Native packaging is an owner-approved post-MVP extension; live market feeds,
multi-device sync, dividends/taxes and monetization remain intentionally excluded. Automated browser/accessibility checks do not replace device-specific installation or assistive-technology testing.

## GitHub Copilot CLI — native entry points

- `AGENTS.md`: root behavioral contract loaded by Copilot CLI.
- `.github/copilot-instructions.md`: repository-wide rules.
- `.github/agents/wealthflow-builder.agent.md`: implementation specialist.
- `.github/agents/forecast-auditor.agent.md`: financial-logic reviewer.
- `.github/instructions/financial-engine.instructions.md`: rules scoped to financial source/tests once generated.

From this folder run `copilot`. To select the builder explicitly, use `copilot --agent=wealthflow-builder` or `/agent` inside the interactive CLI. Future changes should remain bounded by the product contract and preserve the completed acceptance scenarios. If agents aren't discovered in an existing session, restart the CLI.

Official reference: https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/create-custom-agents-for-cli
