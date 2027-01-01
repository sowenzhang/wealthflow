# Privacy, Trust, and Safety

## Privacy stance

> Under [Wealthflow v2](wealthflow-v2/00-START-HERE.md), these protections apply equally to Bookkeeping ledger data (transactions, categories, tags and notes): local only, never transmitted, and exported only in user-initiated JSON backups.

Wealthflow starts as a **single-user local-first utility**, not a financial account aggregator. Default network traffic must not contain entered paychecks, balances, holdings, schedules, goals, or computed results. Do not implement analytics, advertising, cloud storage, user accounts, social login, or automatic financial data fetches in the MVP.

## Required protections

- Persist only the minimal user-entered data and local settings.
- Export a human-readable, versioned JSON backup with a conspicuous warning that it contains private financial information. Import must validate schema, explain whether it merges or replaces, and avoid accidental data loss.
- Design storage abstraction to permit device-local encryption/native secure storage later. Do not advertise browser IndexedDB as encrypted-at-rest by Wealthflow.
- Do not log financial values or exported files to consoles, telemetry, or errors by default.
- Local activity log (D-053, amended by D-055): a device-only IndexedDB store, separate from records and backups and never transmitted. It records only allowlisted event and diagnostic categories; a failing amount may be represented by its sign. It does not record exception messages, stacks, arbitrary strings, numeric details, notes or financial values. Activity timestamps still show when the app was used. Older log entries are deleted on upgrade because they could contain private text; retention settings and financial records are not changed. Retention is per local day (default 3; Off/1/2/3) with a 5,000-event cap. Viewing, downloading (user-initiated file) and clearing are third-level actions under Backup & settings.
- Offline forecasts and schedule creation work without any external endpoint.
- If optional stock-price connectivity is introduced later, require explicit opt-in, disclose provider and limitations, and prevent transmitting account totals or transaction schedules unnecessarily.
- Format hypothetical investments clearly and present no buy/sell advice, price certainty, or outcome guarantees.

## Reliability

- Label outdated reference price assumptions, absent starting balances, and missing expense reserves.
- Do not call unallocated money “safe to spend.”
- Show data backup reminder without repeated intrusive popups; no automatic export to a remote service.
- Never erase user records on malformed import, version mismatch, or failed migration.
- Include a user-friendly `Reset local data` flow with explicit confirmation.

## Implemented Slice 5 safeguards

- Production cache contains only static first-party assets. Financial inputs/results and downloaded JSON files are not cached as network responses. No analytics, remote price/provider calls or financial uploads were introduced.
- Installation/offline readiness is reported explicitly; HTTPS/localhost and one successful online asset installation are required. Offline settings, forecasts and file round trips are covered by production-browser smoke tests, not only simulated storage tests.
- App updates never automatically reload clients. Confirmation is blocked by unfinished editors or unapplied scenarios; other tabs retain their work. Browser reload/leave warnings are a best-effort aid, not draft persistence.
- Transactions reject stale-tab saves instead of overwriting another tab's current plan. Incompatible stored data is retained. Only explicit import/reset can replace it; failed writes preserve the prior record.
- Reset requires typing `RESET` and warns about backup responsibility. It atomically saves an empty plan, leaving downloaded files/static caches alone. Browser profile/origin changes, site cleanup, uninstall or device loss can still make data unavailable.
- Current versions are known and explicit; no speculative migration or silent fallback is implemented. New database/plan/backup/calculation versions require a deliberate compatibility/migration release.
- Automated WCAG checks cover the tested mobile/desktop workspace and an income editor. Native confirmations, labels/focus, keyboard chart-table alternatives and no color-only funding statuses are retained. Browser/device and assistive-technology behavior still varies.

## Distribution

Android disables OS cloud backup and automatic app-data device transfer using
manifest flags and data-extraction exclusions. Portability remains an explicit
JSON backup chosen by the user, not an implicit upload of WebView storage.

A published static PWA may need static hosting for initial delivery, but forecasting and user storage need **no backend server**. The owner-approved Tauri 2 desktop/Android wrapper bundles assets for offline first launch, not a cloud migration. It keeps plans in its local WebView profile and grants file access through explicit system backup pickers; no broad storage permission, financial upload or analytics is introduced. Browser, native and debug installations have separate data. Native updates are installer/store-managed; users must save work and back up first. Uninstall/app-data cleanup may erase plans. Publisher signing, real-device checks, store privacy disclosures and submission remain release prerequisites.
