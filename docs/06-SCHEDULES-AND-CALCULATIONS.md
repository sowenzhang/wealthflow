# Schedule and Forecast Rules (Authoritative)

> Scope under [Wealthflow v2](wealthflow-v2/00-START-HERE.md): these rules still govern Planning schedules and forecasts. Bookkeeping ledger totals follow [03-RECORDS.md](wealthflow-v2/03-RECORDS.md) and [06-TESTS.md](wealthflow-v2/06-TESTS.md). Transfers are excluded from income and expense totals, and refunds reduce expenses.

Implement and test these rules before polishing charts. Changes require updating this document and acceptance examples.

## Calendar and occurrence generation

- All schedules use **calendar dates** (not timestamps) for execution planning.
- Weekly: anchor weekday and every `interval=1` week. Biweekly: every 14 days from anchor, not “twice per calendar month.”
- Semimonthly: exactly two nominal dates per month, e.g. 15th and last calendar day. Must handle February and leap years.
- Owner-approved Slice 1 restriction: reject semi-monthly pairs that can clamp to the same nominal date (both choices are day 28 or later, including last-day). Keep the schedule + nominal-date override identity unambiguous. Distinct nominal dates that shift onto the same effective weekday still remain separate occurrences.
- Monthly fixed day 1–31: when day does not exist, default **clamp to last calendar day**, and label this behavior in UI. A user may later choose `skip` as advanced setting; do not silently skip.
- `per-paycheck`: generate one transfer linked to each nominal income occurrence, using the paycheck's effective date if weekend-shifted, with its own stable identifier.
- Optional weekend policy: no adjustment, prior Friday, next Monday. Ignore bank holidays in MVP, and explicitly say so.
- On date collision, retain both distinct occurrences even if effective dates match. Same schedule with duplicate effective dates must preserve nominal-event IDs.
- Forecast window uses inclusive start/end date boundaries; disclose whether a partial month appears in monthly summaries.
- Schedule start/end bounds apply to nominal dates; period inclusion applies to effective deposit dates, including weekend shifts across month boundaries. Weekly/biweekly schedules do not generate occurrences before their anchor date.

## Recorded income (Slice 1)

- A recorded actual replaces its exact `(scheduleId, nominalOccurrenceDate)` planned occurrence, including a zero actual deposit. It never changes the usual scheduled amount.
- An explicit actual deposit date overrides weekend handling for that recorded paycheck. Move it into the effective-date period and remove the planned duplicate from its original period.
- Pausing excludes unrecorded planned occurrences but preserves recorded actual income. Reverting an actual on a paused schedule removes that occurrence from the timeline.
- Reject schedule edits that would orphan recorded nominal dates. Reject changing the receiving account while recorded actuals exist; revert those overrides first.
- Income view totals cover a full selected calendar month and separate recorded from still-expected income. These totals are not account balances, unallocated income, or affordability assessments.
- The next-paycheck shortcut searches unrecorded planned income from the later of today (injected by UI) and the plan anchor date, through the end of the month twelve months later. It does not fabricate a paycheck when no occurrence exists in that window.

## Same-day processing order

Forecast initial balances are beginning-of-day snapshots at the explicit plan anchor date. Every account's balance date must match that anchor; refuse inconsistent dates with an actionable error, without modifying saved data or inventing reconciliation.

1. Actual/forecast income arrives in spendable account.
2. Essential-expense reserve is applied if configured, with a transparent synthetic reserve line item; it is a *planning allowance*, not a recorded transaction.
3. Account transfers from spendable to destination accounts are applied.
4. Internal transfers between destination accounts are applied.
5. Investment buys are attempted with available account cash.
6. Value all cash/holdings at that date under the chosen explicit scenario.

Stable tie-break by schedule ID within a priority tier. Show a warning if same-day flows still leave projected cash below zero or buffer; do not hide funding deficits.

## When funds are insufficient

Do not generate fictitious loans or hide overdrafts. For a transfer from spendable, process the scheduled outflow as a projected commitment and allow spendable balance to go negative **with an explicit warning**; no silent capping. For a scheduled asset buy, choose a conservative and consistent policy: **do not buy more than cash available** in its funding account (if no fractional share, round whole units down) and show `unfunded amount/partial fill` in forecast results. V1 may require explicit user confirmation for such a partial buy; tests should use unambiguous fully funded cases first.

**Owner-approved internal-transfer policy:** if a transfer between designated destinations cannot be fully funded, skip it. Show the entire unexecuted commitment and the funding gap separately. Do not debit or credit either account, fabricate borrowing, or silently execute a partial transfer.

Asset partial fills are derived **forecast estimates**, not trades. Cap affordable cash at `min(requested, max(funding cash, 0))`; record funding shortfall separately from whole-unit/quantity-rounding residual. Only executed direct spendable-funded buys enter new saving allocations.

## Allocation and saving rate

- `netIncome(period)`: summed planned or overridden actual net income occurrences in period.
- `newSavingAllocations(period)`: money newly committed out of spendable account to savings/529/brokerage/other-saving, **plus** direct investment purchases funded by spendable accounts. Do **not** add brokerage buys funded from pre-allocated brokerage cash or transfers between saving destinations.
- `savingRate(period) = newSavingAllocations / netIncome` if net income > 0; otherwise `N/A`.
- If transfers to destination are later returned to spendable during horizon (when withdrawals become supported), savings should eventually be tracked net of such return; withdrawals are outside MVP.
- `unallocatedIncome(period) = netIncome - newSavingAllocations`; label it `before living expenses` unless an essential reserve is entered.
- `estimatedSpendableAfterReserve(period) = netIncome - newSavingAllocations - essentialExpenseReserve(period)` (if configured). This is **not** bank balance or guaranteed safe-to-spend.
- A cash buffer is a balance threshold, not an expense: never subtract it from net income each month. Compare projected minimum spendable cash balance to buffer separately.
- Track minimum cash independently per spendable account, including initial cash and every ordered event. Do not hide a negative account behind another account's positive balance. With multiple spendable accounts, the essential reserve needs an explicit source; a legacy single-account plan is unambiguous.
- Rate and remaining amounts should also allow a per-paycheck or monthly view, avoiding misleading monthly denominator when income is irregular.
- Monthly breakdowns use effective event dates within the selected forecast window, retain zero-income `N/A`, and explicitly mark partial first/last months. Income/allocations/reserves are period totals; starting cash is not income.

## Confidence assessment

Do **not** claim users are saving enough for retirement or “too much” based on a fixed percentage. Present three independent statuses:

- `target`: above / below / on user-selected contribution target, or `no target set`.
- `cashflow`: projected negative or nonnegative spendable cash through selected horizon (given known inputs).
- `buffer`: projected minimum balance below/above user's chosen buffer, or `not provided`.

Summary language may say `Your current plan meets your 25% target, but projected cash falls below your $1,000 buffer in November` or `Your rate is 22%; no target was entered.` No investment advice.

## Investment accumulation

For each buy occurrence:

1. Determine **assumed unit price** from user reference price and assumed price scenario at that date. A fixed-price scenario must always be available.
2. Determine affordable spend from funding cash; buy `spend / assumedPrice` fractional units if enabled. For whole shares, floor to integer quantity and keep remaining cash.
3. Update asset units and funding cash. Show residual uninvested cash.
4. At horizon end, `estimatedAssetValue = estimatedEndingUnits × assumedEndingPrice`.
5. `estimatedInvestmentGainLoss = estimatedAssetValue - startingHoldingAssumedValue - executedPurchaseSpend`. Do **not** count uninvested cash as asset gain.

A positive estimated annual price return changes both future purchase prices and ending value; do not assume a constant share price for purchases but a growing ending price, unless explicitly selecting different assumptions and labeling them. Provide a 0%-growth contributions-only mode. An investment's future **quantity** depends on the price path, not simply total dollars divided by today's price in changing-price scenarios.

Future values are hypothetical, not predictions. Exclude fees, taxes, distributions and dividends in MVP; make exclusion visible.

### Implemented price and quantity convention (`forecast-1`)

- Fixed mode always uses the manual reference price, ignoring stored annual return assumptions.
- Enabled hypothetical mode: `priceCents(date) = roundHalfUp(referencePriceCents × (1 + annualPriceReturnPercent / 100)^((date - referenceDate) / 365.25))`. Differences are exact calendar-day ordinals. A reference after the anchor extrapolates backward before its date.
- Use a local 50-digit `decimal.js` context for price paths and quantities. Assumed prices round half-up to integer cents; sub-cent/non-finite/out-of-range results fail explicitly rather than clamp to a fabricated price.
- Floor purchased units to the asset's configured decimal places (0 for a whole-unit purchase). Round `units × assumedPriceCents` half-up to posted cents, never above affordable cash. Residual stays in the funding account.
- Starting quantities remain intact. Sum purchased quantities without rounding to the UI's 6-place display precision; internal precision is up to 12 places.
- Round each ending/starting holding valuation half-up to cents. Gain/loss is ending value minus starting assumed value minus executed principal, excluding cash; it can include cent-rounding effects, which the UI discloses.
- Use checked integer/BigInt cash additions/subtractions and fail on unsupported aggregate amounts. Hypothetical growth never changes saving contribution numerators.

## Assets across destinations

Cash in HYSA, brokerage, and 529 is saved cash; shares/fund units inside brokerage or 529 are held assets. Total destination wealth = cash plus estimated holdings value. Aggregating destination wealth must never double-count both transferred cash and invested holdings purchased with that cash.

## Validation and rounding

- Accept valid currency amounts and percentages with bounds and useful errors; no negative schedule amounts.
- Store cash as integer cents; round at actual postings, use defined rounding mode consistently. Display dollar totals to cents and shares to sensible precision; do not round internal share quantities to UI precision.
- Use a versioned JSON export for reproducibility, including projection anchor date, asset assumptions, and the calculation version.

## Projection samples and scenarios (Slice 4)

- Replay the existing forecast's executed postings/units once. Do not generate a different set of fills for the chart. Opening samples precede first-day events; monthly closing samples include all ordered events through that date; the final sample uses the exact inclusive forecast end.
- Revalue holdings at each sample's explicitly assumed price, including months with no events. Reconcile the final cash/holding sample against the underlying forecast.
- Per-account contribution basis starts with opening cash plus assumed holding value. Cash postings adjust it; each executed purchase adds its posted principal to the holding destination, cancelling the debit within the same container. Internal transfers move basis but do not increase its destination-wide total. Sample gain/loss is total value minus basis and includes the existing cent-rounding convention.
- Use monthly samples only for visualization; minimum spendable cash and warnings still come from every ordered event. Partial-month samples and opening/closing phases remain labelled.
- Scenario changes operate on independent validated input clones using the same forecast engine and selected period. Price-return changes affect each buy price as well as ending value. Do not mutate saved baseline inputs, actuals or exports before confirmed application; reject stale application rather than overwrite a later baseline.
- Existing ledger/price semantics and backup calculation marker remain `forecast-1`; scenario state and chart samples are derived, not new persisted calculation rules.
