# Wealthflow existing design system

Derived from `src/styles.css`, the live app, `docs/03-USER-STORIES-AND-UX.md`
and owner feedback. The numbered product/calculation/privacy specifications
remain authoritative.

## Atmosphere
Calm, serious, light-mode personal utility. Restrained motion: immediate focus,
hover and pressed feedback, no entrance reveals or decorative animations.
Balanced density; chart-led projection and progressively disclosed exact detail.

## Color
Canvas `#f7f8f5`; surface `#ffffff`; ink `#253b30`; muted `#59675e`;
line `#d0d8ce`; primary green `#214c3b`; scenario comparison `#875922`;
errors `#862e26`; focus outline `#916c20`.
Warnings use text and labels as well as color. Chart patterns and named legends
distinguish total, contribution basis and scenario—not color alone.

## Typography
Retain the local Segoe UI / Trebuchet MS / sans-serif stack; no font downloads.
Readable body copy, restrained 28px page heading, 18px section heading, tabular
financial numbers. Use exact currency to cents and established unit formatting.
Never use a big number without its period, category and assumption context.

## Spacing and layout
Existing 4px-based scale: 4, 8, 12, 16, 20, 24, 32, 48.
Semantic spacing tokens and fluid 20–48px page gutters.
Use the available viewport width; no centered marketing container or narrow
results sidebar. Document-only vertical scrolling. Wide exact tables scroll
horizontally inside a keyboard-reachable wrapper, never widen the document.
Phone, tablet and desktop composition should respond to content fit.

## Components and interactions
Native inputs, selects, details and HTML tables; small React feature components.
Primary/secondary/text buttons with visible focus and at least 44px targets.
Projection plus four task tabs with arrow/Home/End keyboard navigation.
Phone tabs are a fixed bottom bar with safe-area/content clearance; task screens
show only their editor and compact saved context. Desktop retains top tabs and
full-width saved results below the editor. Starting a task by bottom navigation
returns its screen to the top without discarding fields.
Keep task editors mounted and mark preserved drafts; forecasts exclude drafts.
Settings/backup and extra detail are secondary disclosures.
Use saved-plan confirmation for scenario apply and destructive restore/reset.
Report validation and persistence failures explicitly near the affected work.

## Projection
Make the chart the primary visualization. Explain contribution-only versus
hypothetical assumptions; keep starting wealth separate from new allocations.
Expose high-frequency exploration controls near the chart, not deep settings.
Maintain exact accessible data alternatives and explicit funding warnings.

## Boundaries
No budgeting dashboard, live market prices, performance leaderboard,
recommendations, bank connections or sales hero. No nested cards or ornamental
dividers. Do not trade context retention, warning visibility or readability for
visual novelty. No new animations unless they solve an observed task problem.
