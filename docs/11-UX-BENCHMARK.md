# Wealthflow UX benchmark

> Historical planner-only UX benchmark, kept for reference. The current direction is in [Wealthflow v2](wealthflow-v2/00-START-HERE.md); Bookkeeping visualizations (ranked category bars, calendar, annual net) are planned for milestone B2.

## Outcome and method

Expert heuristic score: **28/40 before, 32/40 after**. Spiderloop's dashboard
visual/interaction assessment accepted the revised app at **7.8/10** against
its 7.5 profile target.

These are self-judged design assessments, not recruited-user findings,
completion-time statistics, or accessibility certification. The benchmark used
real browser interaction with named synthetic fixtures and public peer demos.
It covered projection interpretation, horizon selection, recording pay,
schedule context, scenario comparison, and phone navigation. No personal
financial data was uploaded or used in peer tools.

The owner refined the brief during the run: phone layouts should behave like a
mobile app, with persistent bottom tabs and focused task screens; explanations
should not overwhelm the initial Projection view.

## Design health

Scores use Nielsen's ten heuristics, each from 0 to 4. A score of 4 is exceptional,
not a synonym for passing a technical check.

| Heuristic | Before | After | Evidence / remaining limitation |
|---|---:|---:|---|
| Visibility of system status | 2 | 3 | Funding risk is now labelled before the chart; detailed warnings open and receive focus. |
| Match with the real world | 3 | 3 | Dates, contribution-only prices and remaining-income categories are explicit; some accounting terminology still needs optional explanation. |
| User control and freedom | 4 | 4 | Retained drafts, actual-paycheck cancellation/reversion, isolated scenarios and confirmed replacement remain intact. |
| Consistency and standards | 3 | 3 | Native controls and task tabs remain consistent; phone uses a fixed five-item bottom bar while desktop keeps top tabs. |
| Error prevention | 4 | 4 | Settings drafts block horizon changes; failed writes retain the saved baseline; stale/dirty scenario application remains blocked. |
| Recognition rather than recall | 2 | 3 | Horizon and scenario exploration are adjacent to the chart instead of hidden in distant settings/detail. |
| Flexibility and efficiency | 2 | 3 | Direct horizon selection, one-action scenario opening, keyboard monthly inspection and reachable bottom navigation reduce detours. |
| Aesthetic and minimalist design | 2 | 3 | First view prioritizes chart/key amounts; calculation notes, detailed cashflow and exact data are disclosed on request. |
| Error recovery | 3 | 3 | Save failures are visible beside the horizon control; broader browser-storage recovery remains explanatory rather than automated. |
| Help and documentation | 3 | 3 | Clear optional explanations retain assumptions and limitations without making everyone read them. |
| **Total** | **28** | **32** | **Improved, with minor polish and device-validation work remaining.** |

Anti-pattern verdict: the revised app avoids marketing heroes, fake statistics,
decorative card grids and unnecessary motion. Its established local system
font and neutral/green palette are deliberate utility conventions, not a new
visual rebrand. Native disclosure rows are justified by the owner's preference
for optional detail, but adding more would recreate a long first page.

Cognitive-load walkthrough: the original had three significant friction points
in grouping, hierarchy and recall. The revised flow co-locates exploration,
prioritizes the chart and preserves context. The five labelled task destinations
remain an intentional mobile-navigation convention, not a reason to add a
second menu or hide essential tasks.

## Peer evidence

| Peer and observed surface | Useful pattern | Deliberately not copied |
|---|---|---|
| [Actual Budget demo](https://demo.actualbudget.org/schedules): built-in demo, schedule list and Add new schedule dialog | Aligned next-date/status scanning; account context and recurrence preview near editing | Budget categories, synchronization and transaction-tracking scope |
| [Investor.gov compound-interest calculator](https://www.investor.gov/financial-tools-calculators/calculators/compound-interest-calculator): executed synthetic calculation and inspected chart/table | Explicit horizon, intermediate values, accessible chart interpretation and exact table | Formula semantics, return assumptions or guarantee-like result phrasing |
| [Calculator.net investment calculator](https://www.calculator.net/investment-calculator.html): public prefilled example and annual/monthly accumulation output | Parameters near results; clear separation of starting amount, contributions and growth | Advertising, cramped website container and default growth assumptions |

ProjectionLab was considered but its current application entry required account
creation. It was replaced rather than treated as an inspected interactive peer.
The comparison is scoped to observed workflows, not a comprehensive ranking of
different products. Actual's next-date/status scan remains stronger; Wealthflow
deliberately offers less budgeting complexity and retains fixed-price defaults.

Peer screenshots and baseline/final app captures are under the ignored
`.spiderloop` evidence directory. Spiderloop's HTML report records the fixes,
gate observations and self-judged assessment.

## High-priority changes delivered

- **Explore where the chart is:** choose a saved horizon beside destination
  selection. Preserve other task drafts; refresh clean settings; block changes
  while settings are dirty and surface persistence failures inline.
- **Reach scenarios without searching:** one action opens/focuses the existing
  scenario disclosure while retaining unapplied work and confirmation guards.
- **Do not confuse growth with affordability:** funding risk is visible before
  the chart, and its action expands/focuses full warning details.
- **Use phone app navigation:** fixed bottom tabs with safe-area/content
  clearance remain reachable while scrolling. Switching starts the selected
  task at the top without discarding fields. Mobile editors do not append the
  entire forecast; compact saved context and forecast errors remain available.
- **Keep the opening screen concise:** monthly sample inspection, calculation
  notes, exact tables and cashflow/holding breakdowns are optional details.
- **Inspect exact projection samples:** a labelled native range exposes
  opening/monthly closing dates, contribution basis, value change and scenario
  totals from the existing ledger-reconciled series, not a new calculation.
- **Avoid startup movement:** wait for local storage before mounting final
  content/settings/footer. Observed phone startup CLS fell from 0.17795 to
  0.000386 in the local browser check.

## Persona walkthroughs

- **Alex, efficient repeat user:** horizon selection changed from four control
  actions through settings to one direct selection. Recording pay still opens
  and focuses the expected actual amount in one action.
- **Casey, interrupted phone user:** bottom navigation stays available at deep
  scroll positions; switching Income/Transfers/Projection restores an unfinished
  income draft and no longer adds a full forecast to every editing screen.
- **Sam, keyboard-dependent user:** tab arrows/Home/End, focus jumps, contained
  table scrolling and monthly sample Home/End work. The sample exposes exact
  date/phase/value through `aria-valuetext`; physical assistive-technology
  testing remains a gap.

These personas are evaluation lenses, not participants.

## Verification and limits

The final run passed 134 unit/UI tests and seven production browser smoke tests,
plus TypeScript/build and lint. Browser checks covered 390, 768 and 1440 widths;
durable regressions additionally cover 360/1280 accessibility states and
1600-wide chart geometry. Bottom-tab tests check fixed placement, unobstructed
44px-or-larger targets, deep-scroll use, draft retention and desktop behavior.

The functional harness reported complete passing checks for runtime errors,
same-origin requests, accessible names, target sizes, CLS and responsive page
overflow. Client-route transition checks are not applicable to this single-route
workspace. Exact tables retain contained horizontal scrolling; there is no
second vertical document panel.

Measured representative text contrast ranged from 5.95:1 to 12.02:1. A fresh
unthrottled local-dev navigation measured 260ms LCP, and one real keyboard
sample change measured approximately 12ms to the observed next paint. These are
local desktop Chromium observations with a phone viewport, not production
mobile-device benchmarks or a complete INP study.

Captured layout positions are illustrative: the original 390px screenshot had
an import-status banner and placed the chart at about 999px; the final clean
reload placed it at about 529px. Those different banner states are not a
controlled timing comparison or a percentage-performance claim.

No financial engine, money/date semantics, storage schema, calculation marker,
dependency set, bank connection or network financial service was changed.

## Remaining gaps

- **P3:** long aggregate destination wording truncates in the phone native
  select; its full option/description remains available.
- **P3:** the first phone chart's lower edge/date labels need slight scrolling
  past the bottom tab bar; do not blindly shrink the chart back into a cramped
  visualization.
- **Release validation:** real iOS/Android safe areas, installation, virtual
  keyboards, VoiceOver/NVDA and 200% zoom require physical-device testing.
- **Later focused UX work:** expose next-date/status scanning in schedule
  overviews without introducing a transaction register or budgeting scope.
