# Wealthflow UX benchmark and targeted improvements

> Historical planner-only UX benchmark, kept for reference. The current direction is in [Wealthflow v2](wealthflow-v2/00-START-HERE.md); Bookkeeping visualizations (ranked category bars, calendar, annual net) are planned for milestone B2.

## Scope
Benchmark the existing `/` app and its Projection, Accounts, Income, Transfers,
Purchases, scenario, and settings states. Improve only high-priority friction
observed in the core workflows. No new product areas or general restyling.

## Audience
A person with manually entered paychecks, automatic savings transfers, and
recurring investment purchases who wants to understand the plan without a
budgeting app or account connection.

## Goal
Make the projection understandable and easy to explore, while keeping paycheck
entry, schedule editing, and scenario comparison quick and context-preserving.

## Positioning
A calm, private, practical planning utility. Learn from relevant public peer
workflows without copying branding, assets, financial advice, or budgeting scope.

## Primary action
Understand the saved projection, then change the horizon/destination or explore
a scenario to answer a concrete savings question. Recording actual pay and
maintaining schedules remain essential supporting tasks.

## SEO / GEO
This is a local-first app, not a public marketing site. Preserve meaningful
document title, language, install metadata and structure. Public discovery,
social cards, locality, sitemap and sales content are not goals.

## Constraints
- Existing React, TypeScript, Vite, native SVG and IndexedDB architecture.
- AGENTS.md and numbered docs are authoritative; preserve them when reporting.
- Financial engine, exact cents, schedule semantics and privacy stay unchanged.
- Use named synthetic data in benchmark evidence; never upload user finances.
- No backend, analytics, bank links, required feeds, external fonts or trade UI.
- Preserve task tabs, mounted drafts, full-viewport layout and one vertical scroll.
- Phone UI is app-like: fixed five-tab bottom navigation, safe-area/content
  clearance, and focused task screens rather than a full forecast appended to
  every editor. Desktop navigation remains at the top.
- Initial screens are concise: chart, key amounts and visible risk flags;
  explanations, assumptions and exact breakdowns are available through clearly
  labelled extra steps rather than dumped on the first page.
- Compare desktop, tablet and phone; keyboard access, readable contained tables,
  visible assumptions and funding warnings are required.
- Existing tests, lint, build, offline and accessibility checks remain gates.
- Benchmark scores are expert heuristic judgments, not participant study results.
- An existing user plan must not be reset or overwritten for the benchmark.

## Visual ambition
Restrained and confident: prioritize readable data, chart interpretation,
navigation and meaningful feedback. Retain the established green/neutral system.
No decorative motion, hero, card-grid redesign or typography rebrand.
