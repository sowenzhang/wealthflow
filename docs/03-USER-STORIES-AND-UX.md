# User Stories and UX Specification

> [Wealthflow v2 direction](wealthflow-v2/00-START-HERE.md) covers manual Bookkeeping, Planning and Flow. Earlier MVP scope, UI and task order below apply to the original planner. Preserve its calculation contracts and regression tests. The v2 brief describes planned work.

## User stories, ordered by value

1. As a semi-monthly earner, I can define a usual net paycheck and update the **actual** amount whenever I am paid, so the forecast reflects reality without losing the schedule.
2. As a saver, I can create HYSA, brokerage, and 529 destinations and different transfer schedules so I can see where future savings land.
3. As an automatic investor, I can set $50 each Friday for an index fund and $100 every other Wednesday for another asset and see their separate contributions, estimated units, and future values.
4. As a cautious spender, I can tell what income remains after my commitments and optional living-cost reserve, without reviewing a traditional budget.
5. As a scenario planner, I can try “What if I add $200 every paycheck?” and immediately see the impact on account balances, saving rate, and minimum spendable cash.
6. As a private person, I can use Wealthflow offline and export my entire plan without linking a financial institution.

## Information architecture

**Owner-directed layout revision (superseding the Slices 2/3 disclosures):** one full-viewport Plan workspace, not a centered website or disconnected feature pages. Projection is the default tab for configured plans; Accounts, Income, Transfers and Purchases are task tabs with keyboard arrow/Home/End navigation. Keep editors mounted when switching tabs, show `draft kept`, and preserve fields/month selection. Saved results occupy the full width below an active editor; a compact context strip also summarizes saved results while editing. Projection leads with the accumulation chart, with confidence/holdings below and exact tables on demand. Only the document scrolls vertically; wide tables scroll horizontally on small screens. Settings/backup and scenarios remain secondary disclosures. No hero, aspirational copy, placeholder answers, or narrow independently scrolling forecast sidebar.

**Owner-directed phone app behavior:** at phone widths, the five task tabs form a
fixed bottom bar with safe-area and content clearance. Users can switch from any
scroll position; selecting a task starts its screen at the top without losing
drafts. Mobile editing screens show the active task and compact saved forecast
context, not the full forecast/scenario appended beneath every editor. Forecast
errors remain visible and actionable. Projection holds the full visualization
and detail. Desktop retains top tabs and full-width saved results below editors.

**Benchmark-driven projection controls:** choose the saved horizon beside the
destination selector, inspect exact monthly samples by touch or keyboard, and
open a scenario from the chart area. Changing the horizon retains other task
drafts, refreshes clean settings, and is blocked while settings have unsaved
changes. Funding risk is labelled before the chart and links by focus/scroll to
its full warning detail; a rising destination balance is not an affordability
verdict.

**Owner-directed information hierarchy:** the initial Projection screen shows
the chart, key amounts, the user's target status, and an immediate funding-risk
flag. Explanations, monthly sample inspection, exact tables, cashflow/reserve
breakdowns and full warning lists are available through labelled disclosures.
Do not make readers scan calculation notes before understanding the projection.
Opening the funding flag expands and focuses its full details.

The following are conceptual responsibilities, **not a requirement to add separate navigation tabs**:

- **Overview:** answers 1–3, confidence indicator, remaining cash, forecast line.
- **Schedules:** income, transfers, recurring asset buys; easy add/edit/pause.
- **Accounts:** destinations, starting cash, existing holdings; account-level projections.
- **Explore:** horizons, conservative/base/optimistic assumptions, side-by-side baseline/scenario.
- **Settings:** currency/display preferences (USD only MVP), target rate, cash buffer, essential reserve, backup/import, privacy information.

## Overview screen (critical)

Once calculation slices exist, present the three answers concisely without marketing panels. Until then, show setup or the next paycheck instead of empty answer cards. Use actual labels, not marketing metrics:

1. `Am I saving enough?` → allocation rate with target comparison when a target exists; confidence wording based on projected liquid cash and optional buffer.
2. `How much will I accumulate?` → contributions-only forecast by destination plus hypothetical growth separately.
3. `How much will I own?` → short list of top recurring asset plans with units and values; navigate to all.

When supported: `Income left after automations` and, only if expense reserve and buffer were specified, a separate `Estimated comfortable amount`. Include next scheduled activity and projection chart only when useful and implemented. Never mistake the sum of all future income for account net worth.

The current workspace uses `Unallocated income before living expenses` or `Estimated remaining after essential reserve`, not a guaranteed spending label. Saved-result period, contribution-only/hypothetical mode, independent cash/buffer warnings and draft exclusion must stay explicit. Account/holding detail, monthly rates and ledger attempts use progressive disclosure rather than new pages.

## Comparable-app benchmark and resulting changes

This is a **documentation-based workflow comparison**, not hands-on timed usability testing or a claim to copy whole applications.

| Public source | Documented behavior | Transferable pattern |
|---|---|---|
| [Actual: Schedules](https://actualbudget.org/docs/schedules/) | Upcoming schedules appear in schedule and account-register views; one upcoming-length setting controls their visibility. | Keep planned flows near the account context and use an explicit shared period. Do not copy its expense categories, matching rules, or its different 31st-day skip behavior. |
| [YNAB: Scheduled Transactions](https://support.ynab.com/en_us/scheduled-transactions-a-guide-BygrAIFA9) | Official summary describes future/repeating transactions directly in the account register. | Edit anticipated flows in place, without making the user remember another screen's account information. Do not copy a budgeting model. |

The prior four-view UI scored 25/40 in a heuristic inspection, with 3/8 cognitive-load checks failing: cross-screen grouping, recall, and editing-context loss. These are qualitative design judgments, not participant measurements. Preserve the fixes for retained drafts, persistent saved results, funding selectors with account names/starting cash, linked-income labels with cadence and on-demand detail. The owner's later feedback restores task tabs without restoring the original context-loss behavior.

While a section's editor is open, competing edit/pause/delete actions in that section are unavailable until Save or Cancel, preventing accidental replacement of its draft. Editors in other sections may still be used; saving account cash preserves positions subsequently saved elsewhere. Import replacement is the explicit exception that clears all drafts.

Settings drafts have an explicit `Discard settings changes` action: restore every field from the current saved plan, clear errors/draft guards, and keep unapplied scenario work without writing storage. The next-paycheck shortcut remains repeatable after cancelling its inline editor.

## Product help

A labelled question-mark icon beside the wordmark opens an in-app help page.
Explain the three product questions, explicit exclusions, setup through Accounts,
Income, Transfers, optional Purchases and Projection, confidence settings,
scenario application, forecast assumptions, and local backup responsibility.
Keep the current task, drafts, settings and scenario state mounted while reading.
Suspend any open setup tour, then resume its current tip on return. Focus the help
heading on entry and restore the help trigger and prior scroll position on return.
Help is informational; it never saves or changes financial inputs.

## Fast paycheck entry

From the Plan workspace: tap `Record paycheck` → open Income inline → preselect next expected occurrence → prefill planned amount → edit actual net deposit and optional date → save. Update realized-to-date amounts and forecast immediately. Allow correction and reverting to plan. Do not ask user to categorize payroll transactions.

## Add schedule wizard

Step 1 choose `Income`, `Move to savings`, or `Buy an investment`. Step 2 choose amount and account(s). Step 3 select frequency with human preview (`$50 every Friday`, `$300 on the last day of each month`, `$500 every paycheck from Salary`). Step 4 preview next five dates and destination/funding availability. Step 5 save. The preview should highlight if a schedule could draw more cash than planned.

## Investments view

Asset row: user-entered symbol/name, destination account, purchase amount, schedule, user-entered price/assumed return, initial units (if provided), future purchases, estimated units and future valuation. Detail must separate starting holding value, contributed principal, hypothetical gain/loss, and residual cash. No buy/sell UI or live quotation implied.

## Scenarios

Edit a cloned baseline plan; show a two-column comparison for (a) allocated amount (b) end balance per account (c) estimated shares/value (d) lowest spendable cash (e) affordability warnings. An action to make the scenario the new saved plan must be explicit, not automatic.

**Implemented in Slice 4:** `Explore a scenario` is an in-place optional disclosure, not a new tab. Update existing transfer/purchase amounts, timing or active state and manually entered asset returns. `Update scenario comparison` only updates the scenario clone. Applying needs explicit confirmation, a matching current baseline, and no pending plan/scenario editor work. Failed persistence keeps both baseline and scenario. Changed baselines produce a visible stale warning and require restart; unused scenarios begin from the current baseline when first opened. Reload discards unapplied scenario drafts.

**Projection interpretation:** one chart defaults to total destinations and lets the user select an account rather than show dozens of competing lines. Solid lines are total value; dashed lines exclude holding-value changes and include starting wealth plus net flows. Scenario comparison adds distinctly labelled scenario lines. Opening-before-events and monthly closing/end samples are explained in text. Keyboard-reachable tables provide exact cash, holdings, principal/net flows and value changes by account, including HYSA, brokerage and 529. A monthly graph cannot hide an intramonth cash warning.

## Empty and error states

- Before any accounts exist, hide saved forecast totals, charts, scenarios and
  compact forecast context. Projection, Income, Transfers and Purchases instead
  explain the account prerequisite and link to Accounts; keep all tabs available.
- The top-right next action uses saved milestones: `Step 1 of 3: Set up accounts`,
  `Step 2 of 3: Add income`, then `Step 3 of 3: Plan your savings`. The last step
  first asks for a destination if missing, otherwise a transfer. Drafts and
  reading tour tips never count as completed setup.
- Empty-plan first run automatically opens a four-tip, nonmodal guide anchored
  to Accounts, Income, Transfers and Projection. Users can interact with real
  controls, go Back/Next, Skip or press Escape. `Setup guide` replays it.
  A device-local, nonfinancial seen preference prevents automatic repeats;
  preference failures are visible and do not prevent plan entry. Configured
  plans do not automatically open the guide. Existing forecasts/assumptions
  remain available as soon as there are saved accounts.

- No schedules: invite user to add a paycheck, never show fabricated projections.
- No savings target: show actual projected contribution rate and invite target entry, not a verdict.
- No essential expense reserve: say `Unallocated income (before living expenses)`.
- No price entered: show contributed dollars, label shares/value `Needs a reference price`.
- Negative projected spendable balance: prominent non-alarmist warning with date and which schedule caused it.
- Insufficient data: `We cannot determine affordability yet` rather than false reassurance.

## Visual and accessibility constraints

Mobile-first, calm typography, neutral palette, clear semantics; never green/red solely for decisions. Charts need a table or textual equivalent, tooltips on assumptions, and screen-reader-readable totals. Charts should distinguish `Contributions` and `Illustrative growth` in legends. Show dates and all financial amounts with units; do not hide important assumptions.
