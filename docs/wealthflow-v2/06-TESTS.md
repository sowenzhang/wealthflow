# Acceptance and regression tests

Use synthetic records in a disposable profile. Capture the pre-change baseline. With the repository's supported Node version run npm ci, npm test, npm run lint, npm run build and npm run test:smoke. Check current package scripts for changes. Test web backup paths when touching shared storage or file handling. Report blocked checks explicitly.

## A. First launch and edits

Start empty. No account wizard, plan or bank login is required. Save Dining 12.25 by keyboard. Press Enter twice rapidly. One record survives offline reload. Edit to 13.25, delete, undo and reopen. Show 13.25 once. Enter 0.10 and 0.20 and reconcile 0.30. Reject 0, NaN, negative expense, invalid day and excess decimals without clearing inputs. Local midnight and DST changes preserve the entered date.

## B. Upgrade and planner regression

Seed a version 1 baseline plan with income, transfer and brokerage purchase. Capture results. Upgrade and verify identical projection output, including scenarios, asset quantities and pay overrides. First open goes to Planning. Switch while an editor is dirty and return. Draft survives. A blocked upgrade gives actionable feedback. A damaged plan is never reset on ledger startup.

## C. Recovery and isolation

Round trip a ledger-only backup, a combined backup and a legacy plan-only file. The last leaves ledger contents identical. Reject invalid dates, unknown versions, orphaned tags, duplicates, malformed money and corrupt JSON. Cancel replacement and simulate an aborted transaction midway through restore. Confirm no partial writes. Test large synthetic backups with multibyte notes and report device memory limits explicitly; there is no application-set file-size cap. Exercise browser file paths. Never display a successful backup after a failed save.

## D. Concurrent use

Two tabs open the same row. One saves. The stale edit fails visibly with the draft recoverable. A separate new entry succeeds. Restore in one tab invalidates older editors. A worker update cannot reload over a dirty ledger, plan or scenario. Simulate a quota failure and retry. No duplicates.

## E. Trip and category fixture

January entries in USD. Income 2,000. Dining 40 untagged. Dining 60 tagged Coast. Parking 20 tagged Coast and Honda. Hotel 180 tagged Coast. Hotel refund 30 tagged Coast. Card payment 300 transfer. Prior December flight 120 tagged Coast.

| Expected query | USD |
|---|---:|
| January Dining | 100 |
| January Coast | 230 |
| January Coast OR Honda | 230 |
| January Coast AND Honda | 20 |
| January expenses after refunds | 270 |
| January net | 1,730 |
| January spending excluding Coast | 40 |
| All-date Coast | 350 |

Rename a tag, archive a category and recalculate. Historical totals survive. Split the untagged 40 into 15 and 25. The original cannot also contribute. Calculator input 12.50+8.75+6.25 yields 27.50. Reject executable input.

## F. Projected months

Recorded net 400 plus expected paycheck 900 less upcoming rent 1,200 less 150 remaining variable spend gives −50. Match a posted paycheck of 880. Result becomes −70. Undo restores −50. Move that paycheck to the next month and verify no duplicate. Missing allowance shows incomplete coverage. Explicit zero gives +100 in the original scenario. No plan reserve is included.

## G. Visualization

Run both worked examples from 04-FLOW.md. Reconcile to cents. Verify a refund-only category goes on the source side. For a plan with a 500 brokerage transfer and a 400 purchase funded from it, the allocation is 500 and remaining brokerage cash from those postings is 100. Inspect empty data, negative net, all zeros, narrow widths, keyboard drill-down and table equivalence.

## H. Accessibility and offline

Test at 320, 390, 768 and 1440 px plus 200% zoom. Check keyboard focus, announcements, error recovery and all interactive names. Run automated checks and manually inspect contrast and reduced motion. Build production, wait for offline readiness, disconnect, close and reopen, edit, export and restore in a disposable environment.

## I. Entry speed

Time five familiar transactions with identical dates and categories in both interfaces. Compare median time and errors. Include a trip tag and repeated merchant. If slow, fix focus or suggested categories before introducing shortcuts.

## J. Public release

Test the dedicated HTTPS host with two clean profiles. Data entered in A is absent in B. Verify no transaction content in requests, paths, logs or caches. Rehearse origin migration, an update with an unsaved entry, and recovery after a cleared disposable profile. Recheck offline launch after deployment. Keep the existing origin available until users can export.
