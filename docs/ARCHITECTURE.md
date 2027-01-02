# Architecture

This is the frontend source map captured for the UX benchmark, not a replacement
for the architecture contract in `04-ARCHITECTURE.md`. `AGENTS.md` and the numbered
product, calculation and privacy specifications remain authoritative.

Stack: **React + TypeScript + Vite; native SVG; local IndexedDB**.

## Shared components
- `src\styles.css`
- `src\features\shared.ts`
- `src\features\RecurrenceFields.tsx`

## Routes
### `/app/`

- `src\App.tsx` — shared shell: workspace switch, Bookkeeping ledger, Backup & settings page and Help
- `src\PlanningWorkspace.tsx` — the Planning workspace embedded in the shell
- `src\domain\ledger.ts`, `src\storage\database.ts`, `src\storage\ledgerRepository.ts` — ledger rules and IndexedDB v3 persistence
- `src\features\Help.tsx`
- `src\features\ForecastSummary.tsx`
- `src\features\ProjectionChart.tsx`
- `src\features\Scenarios.tsx`
- `src\features\Settings.tsx`
- `src\features\Accounts.tsx`
- `src\features\Income.tsx`
- `src\features\Automations.tsx`
- `src\features\Assets.tsx`
- `src\features\OfflineSupport.tsx`
