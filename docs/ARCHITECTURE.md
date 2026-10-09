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
### `/`

- `src\App.tsx`
- `src\features\ForecastSummary.tsx`
- `src\features\ProjectionChart.tsx`
- `src\features\Scenarios.tsx`
- `src\features\Settings.tsx`
- `src\features\Accounts.tsx`
- `src\features\Income.tsx`
- `src\features\Automations.tsx`
- `src\features\Assets.tsx`
- `src\features\OfflineSupport.tsx`
