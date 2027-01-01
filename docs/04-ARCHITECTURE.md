# Architecture — Local-first Forecasting Utility

> [Wealthflow v2 direction](wealthflow-v2/00-START-HERE.md) covers manual Bookkeeping, Planning and Flow. Earlier MVP scope, UI and task order below apply to the original planner. Preserve its calculation contracts and regression tests. The v2 brief describes planned work.

## Technical direction

**Initial delivery:** installable/offline-capable responsive web app using React, TypeScript, Vite, and native SVG/table projection views. No server, API, authentication, or hosted dependency to *calculate* forecasts. A development web server is allowed during local work; a built PWA can be served as static files if users access it through a website. Offline installability requires correct service worker behavior and an appropriate secure origin when hosted.

**Current distribution:** a static website plus an installable PWA, not a native application target. The public landing and privacy pages live outside `/app/`; the application and worker are scoped to `/app/`. The domain/forecast engine remains independent of React.

**Persistence:** IndexedDB behind a repository interface. Preserve dates/money precisely when serializing. Profiles and origins do not share plans; move inputs through explicit backups. Browser/site-data cleanup or removing an installation can remove data; visible manual backup matters.

**Implemented offline delivery:** `vite-plugin-pwa`/Workbox generates a production-only, first-party static app-shell precache and scoped navigation fallback. No runtime cache or financial API route exists. Manifest/local icons support installation on HTTPS/localhost; the development server does not register a worker. Explicit update activation reloads only the confirming tab, never automatically other clients or a tab with pending edits/scenario work.

**Implemented storage/version boundary:** IndexedDB structure 1 stores validated schema-1 plan inputs. Repository `save` performs a transactional compare-and-save against its loaded baseline; `replace` is reserved for confirmed import/reset. Unsupported or damaged data fails visibly, without deletion. Known legacy calculation markers are allowed only with currently valid schema-1 inputs. Unknown future versions have no guessed migration. A future migration must be a named, tested, non-destructive transformation with failure rollback.

## Logical layers

1. **UI:** dashboard, entry forms, charts, schedules/accounts, scenario controls.
2. **Application use cases:** record actual paycheck, create/pause schedule, calculate projection, compare scenario, import/export plan.
3. **Pure domain modules:** recurrence expansion, transfer ledger, asset lot simulation, affordability/rate computation, result aggregation.
4. **Persistence adapter:** versioned storage and migrations; export/import; no direct component-to-storage coupling.
5. **Optional future data service:** consented market prices, behind an interface; not connected or required in V1.

## Suggested *future* source layout (do not create until implementation)

- `src/app/` routes or view composition; `src/features/overview|accounts|schedules|scenarios/`.
- `src/domain/models/` data types and validation.
- `src/domain/schedules/` recurrence expansion.
- `src/domain/forecast/` timeline ledger and investment simulator.
- `src/domain/metrics/` saving rate, unallocated income, projected buffer.
- `src/storage/` IndexedDB adapter, backup format, migrations.
- `src/components/` reusable forms, money formatting, charts.
- `tests/unit/`, `tests/integration/`, `tests/e2e/`.

## Core forecast pipeline

User snapshot + recorded paycheck overrides + recurring schedule definitions + scenario assumptions → validated plan → expand occurrences within [start, end] → sort events deterministically → apply cash transfers and purchases → compute units/valuation and liquid balances → aggregate by date, account, asset, and horizon → derive savings confidence metrics → render UI.

## Engineering constraints

- Pure deterministic calculation functions; tests do not depend on real stock quotes or the current wall-clock unless explicitly injected.
- Use integer minor currency units (cents) or a decimal money library; never use uncontrolled binary-float arithmetic for cash posting. Track asset quantity with sufficient precision and a documented rounding rule.
- Date-only domain values, local calendar semantics, explicit forecast `asOfDate`; no timezone drift or ISO-UTC date-shift bugs.
- Deterministic event identity and ordering; updating an actual paycheck replaces its matching scheduled occurrence.
- A transfer must have balanced debit/credit postings. Buy from brokerage cash must not create new savings contributions.
- All forecast assumptions (especially investment returns) supplied explicitly to domain functions and visible to users.
- Validate schema at persistence/import boundary; version migrations; unit tests for tricky recurrence and cash conservation.
- Favor simple one-process architecture. No microservices, backend, LLM orchestration, analytics pipeline, or network requirements.

## Performance target

A few dozen accounts and hundreds of schedules projected for 5 years must feel interactive on midrange mobile devices. Cache derived results only if profiling shows need; never cache stale plans after editing. No large dependency solely to implement recurrence if a small tested module suffices.

## Security and privacy

No secrets or tokens in data model. No user data leaving device without explicit export. Sensitive amounts should not appear in logs, analytics, or crash reports. See `07-PRIVACY-AND-TRUST.md`.
