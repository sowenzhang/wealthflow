# Wealth Flow and monthly projections

## Recorded activity

Use a half-open local calendar interval from the first day through the start of the next month. Aggregate unique IDs. Income is the sum of income rows. Net expense is expenses less refunds. Recorded net is income minus net expense. Exclude internal transfers, including card repayments. Label this a spending-based result. It does not predict the bank balance on a particular day.

Show incomplete months as “Recorded so far”. With no entries show “No records”. If income is missing, show recorded outflows and “Income unconfirmed” until the user confirms zero or enters income. Never infer that a month is complete from today’s date.

## Visualization progression

1. Start with ranked horizontal category bars and signed monthly net columns. Provide drill-down to the contributing rows and “Clear filters”. A trip is a filter across categories. Do not add a trip node alongside those same categories.
2. Introduce a proportional flow diagram for a selected month. Income sources feed the available pool. Category outflows and the positive remainder leave it. On a deficit, show “Unfunded difference” on the source side. Never infer a withdrawal, borrowing or actual savings. Use exact cents for labels. If a category has net refunds, move its absolute value to sources as “Net refunds — category”. Use a table for zero totals.
3. Give the flow view a distinct Planned mode. Read the existing forecast’s executed postings and show planned income, reserve, new allocations and unallocated remainder with assumptions. Show unmet commitments separately. Transfers between owned accounts conserve cash. A brokerage purchase funded from an already counted transfer is a detail of that destination. Never count both as new saving.
4. Add an accumulation chart by destination and horizon with a contribution-only baseline, optional hypothetical returns and accessible table. Label it projected balances. Actual net worth requires dated asset and liability balances. Keep that view unavailable until those inputs exist.

## Worked example, synthetic USD

Salary 3,000 plus other income 200 funds housing 1,800, groceries 400, dining 150 and a remainder of 850. The two sides both total 3,200. Add a repair of 1,100. Expenses become 3,450. Show a 250 shortfall and zero remainder. Every link opens the matching ledger rows or an explanation of the computed difference. Use a table with identical numbers on narrow screens. Avoid dozens of thin links by grouping the smallest categories into an expandable remainder of categories, distinct from unspent money.

## Projected months without accounts

Offer optional expected income, recurring bills, individual future expenses and a user-entered allowance for remaining variable spending. Start each month with recorded net, add outstanding expected income and subtract outstanding expected expenses and remaining variable allowance. The allowance covers only spending still expected outside scheduled bills. If using a monthly variable target, subtract eligible posted spending from the target and floor at zero. Never subtract both forms of allowance.

Use a stable occurrence key combining schedule ID and nominal date. Keep expected, matched and skipped states. A linked actual replaces the expected occurrence once even when the amount or deposit date differs. Undo reinstates the expectation. For a shifted payment, book the actual in its posted month and suppress the original slot. Flag overdue unmatched expectations. Recurring rules create projections only. Recording an actual always requires a user action.

Require confirmation of income, expense coverage and the remaining allowance, including explicit zero, before flagging a forecast surplus or deficit. Otherwise show a partial estimate and identify missing inputs. Distinguish a negative month from insufficient account funds. Keep the planner’s essential reserve and transfers outside this calculation.

## Optional bridge

Offer a reviewed estimate from user-selected earlier months with records and
categories, showing the divisor and source range. Do not assume those months
are complete. Require the user to choose what counts as essential. Copy a
snapshot into Planning only on confirmation with a before/after diff. Retain
undo. Never silently write back. Ledger and Planning paycheck reconciliation
remains an [unimplemented proposal](08-INCOME-RECONCILIATION-DESIGN.md).
