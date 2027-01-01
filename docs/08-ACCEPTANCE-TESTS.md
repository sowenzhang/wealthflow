# Acceptance Scenarios (Given / When / Then)

> [Wealthflow v2 direction](wealthflow-v2/00-START-HERE.md) covers manual Bookkeeping, Planning and Flow. Earlier MVP scope, UI and task order below apply to the original planner. Preserve its calculation contracts and regression tests. The v2 brief describes planned work.

These are durable product contracts. Build unit tests around them and add integration/UI tests where relevant. Dollar figures below are illustrative fixtures, **not** the user's personal finances.

## A. Semimonthly income, actual override

**Given** net salary $3,000 on the 15th and last calendar day and a $500 HYSA transfer `per-paycheck`, **when** July 2027 is forecast, **then** there are two $3,000 income occurrences and two $500 transfers, for $6,000 income and $1,000 new savings. **When** the July 15 paycheck is recorded as $3,200, **then** July income is $6,200 (not $9,200), future scheduled paychecks stay $3,000, and the transfers remain two $500 occurrences.

## B. Multi-account allocation and no double count

**Given** July 2027 income is $6,000 and (1) HYSA $500 every paycheck (2) brokerage transfer $200 every paycheck (3) 529 transfer $150 monthly, **then** new allocations = $1,000 + $400 + $150 = **$1,550**, contribution rate = **25.8333…%**, and unallocated income = **$4,450** before expenses.

**When** two brokerage-funded fund buys of $100 occur in that month, **then** the contribution rate remains **25.8333…%**. Brokerage cash falls by $200 and holdings receive the purchased units; total brokerage wealth is not credited with $200 twice.

## C. Different recurring buy cadence

**Given** fixed manual price $10/unit, starting 0 units, brokerage cash sufficiently funded, purchases of $50 weekly (Fridays) and $100 every 14 days (anchored Wednesday), **when** a bounded timeline is projected, **then** dates follow each distinct schedule, $50 purchase adds 5 units and $100 adds 10 units at the fixed price. No assumption that biweekly equals semimonthly.

## D. Months and leap year

**Given** income on the 15th and last day, **when** February 2028 (leap year) is forecast, **then** occurrences are February 15 and February 29; February 2027 uses February 28. A monthly 31st defaults to the last day in months lacking a 31st, as the UI explains.

## E. Weekend shift identity

**Given** paycheck on 15th with `previous weekday` handling and a linked per-paycheck transfer, **when** the 15th falls on Saturday, **then** income and linked transfer occur on Friday the 14th; the occurrence IDs still reference the nominal 15th and editing the actual paycheck overrides exactly that occurrence.

## F. Saving enough is conditional

**Given** no savings target, **when** forecast computed, **then** show contribution rate but **no** “enough/not enough” verdict. **Given** target 25% and actual forecast rate 27%, show `above target`, but if the projected spendable account drops below a provided $1,000 buffer, warn even though the target was met.

## G. Unallocated versus comfortable

**Given** monthly net income $6,000 and new allocations $1,550 and **no** essential-expense reserve, **then** display `$4,450 unallocated before living expenses`, not `$4,450 safe to spend`. **When** $3,000 monthly essential reserve is entered, display `$1,450 estimated remaining after essential reserve`, while independently checking the projected lowest cash balance against buffer.

## H. Transfer conservation

**Given** $1,000 transfer from brokerage cash to HYSA, **then** HYSA cash +$1,000, brokerage cash -$1,000, combined wealth unchanged, saving contribution numerator unchanged.

## I. Invested units versus valuation

**Given** an unchanging manual reference price of $20/unit and four fully funded $50 buys, **then** executed purchase principal $200, purchased units 10, hypothetical ending value $200 at 0% growth. **Given** positive growth in another scenario, quantities use the price at **each** purchase date and ending valuation uses the ending assumed price. Never multiply full principal by expected return as a substitute for unit simulation.

## J. Scenario isolation

**Given** a saved baseline with weekly $50 buys, **when** a scenario increases them to $100, **then** baseline storage is unchanged until user explicitly chooses to apply changes.

**When** apply confirmation is cancelled or persistence fails, **then** preserve both the baseline and scenario work. **When** the saved baseline changes after scenario creation, **then** mark comparison stale and block apply until restart. Pending plan/scenario editor fields cannot silently replace the displayed comparison at apply. Reload discards only unapplied scenario state.

## K. Funding shortfall and negative cash

**Given** a recurring transfer exceeds available spendable funds, **when** it posts, **then** show negative projected spendable balance and warning (not hidden cap or automatic loan). **Given** a purchase cannot be funded, **then** it cannot fabricate units or silently make funding account negative; identify unfunded amount.

## L. Persistence and offline

**Given** a populated plan, **when** browser is reloaded and network is disconnected, **then** local plan and forecasts still work (once offline app assets are installed). **When** JSON is exported and imported into clean local state, **then** the same anchor date and assumptions produce equivalent outputs. Malformed imports do not erase existing data.

**Implemented production smoke coverage:** after offline readiness, disable the browser context's network, reload, compare forecast outputs, save local changes, download a real JSON backup, reject an invalid import, restore and reload again. Verify static-only cache entries and no external financial requests.

**Given** a stale second tab, **when** it saves after another tab, **then** reject overwrite and instruct reload. **Given** a newer database/schema record or a failed replacement write, **then** preserve data; never guess a migration.

**Given** an app update, **then** require explicit confirmation and completed plan/scenario work. Updating one tab does not reload another tab's draft. **Given** local reset, **then** cancel preserves data, typing `RESET` permits one atomic empty replacement, and failed persistence preserves the baseline.

## M. Accessible interpretation

**Given** a chart of 529, brokerage, and HYSA, **then** textual/table alternatives explain horizon, contributions versus hypothetical growth, account balances, and assumptions. All critical functionality works by keyboard.

**Then** allow total-destination or individual-account selection; distinguish total vs starting/contribution basis by line pattern and labels, not color alone. Opening samples precede first-day events; closing samples match the ledger through each month/end. Exact tables are keyboard-reachable, readable on mobile, and identify account cash/holdings/value changes. A selected account's deletion recovers to total destinations with an explicit explanation.

## N. Recorded income lifecycle (Slice 1)

**Given** a recorded paycheck, **when** its actual amount is edited, **then** exactly one override remains and future usual pay is unchanged. **When** its schedule is paused, **then** actual income remains and unrecorded planned occurrences disappear. **When** the actual is reverted, **then** use the usual amount if active, or omit the occurrence if paused.

**Given** an actual deposit date in a different month, **then** include it in that effective-date month's income and never also count the planned occurrence in the original month. Schedule changes that orphan its nominal date or retarget its recorded receiving account are rejected without changing storage.

## O. Ambiguous dates and account references (Slice 1)

**Given** semi-monthly days 28 and last-day, **when** saving/importing, **then** reject the potentially ambiguous pair with an explicit error. **Given** days 14 and 15 that both shift to the same Friday, **then** retain two nominal occurrence IDs and two independently editable paychecks.

**Given** an account referenced by any income, transfer, or purchase schedule (including paused schedules), **then** deletion is blocked. Editing starting cash uses exact cents and keeps any pre-existing holdings intact.

## P. Forecast snapshots and internal funding (Slices 2/3)

**Given** mixed account snapshot dates, **then** refuse forecast calculation, identify the plan anchor date, and leave stored data unchanged. **When** the user explicitly corrects them, **then** calculate from beginning-of-day balances.

**Given** brokerage cash $80 and an internal transfer of $100, **then** execute $0, identify $100 unexecuted and a $20 funding gap, and preserve $80 combined destination wealth. No loan or partial move is invented.

## Q. Executed buy principal, residuals and existing units (Slice 3)

**Given** $75 available and a $100 fractional buy at $20/unit, **then** execute $75, purchase 3.75 units, and show $25 funding shortfall. Brokerage cash ends at zero, not negative. For a directly spendable-funded buy, count only executed $75 as new allocation.

**Given** 2 starting units, $100 cash, and a whole-unit $50 buy at $20/unit, **then** purchase 2 units for $40, retain $10 purchase residual within $60 ending cash, end with 4 units/$80 estimated holdings, and preserve $140 total destination wealth at 0% growth.

## R. Context-preserving interaction

**Given** an unfinished income editor and selected month, **when** Accounts or Purchases is opened, **then** keep the form fields/month and show a draft indicator. Saved results remain available and exclude unsaved inputs. Returning to Income restores the same editing context, not a blank form.

**Given** a valid saved plan with transfers, existing positions and buys, **then** reload/backup restore recreates the same cents, quantities and forecast outputs without network financial services. Preserve the original actual-paycheck and invalid-import contracts across navigation changes.

**Given** a configured plan, **then** Projection is the initial task tab and the accumulation chart precedes detailed confidence/holdings content. At 1600 × 900, the chart fits within the first viewport and uses the available page width. Tab navigation supports arrows/Home/End and retains editor drafts. Exact projection tables keep unbroken headers, use keyboard-scrollable horizontal overflow at 360px, and do not create a second vertical scroll container.

**Given** a phone viewport and a long task editor, **then** all five tabs remain
visible in a fixed bottom bar, meet 44px targets, and remain unobstructed while
scrolling. Switching tasks starts the selected screen at the top and restores
its draft. Full saved forecasts appear on Projection, not below mobile editors;
compact context and any forecast error remain available. Desktop retains its
top tab bar and shared full-width results.

**Given** a saved projection, **then** changing the chart-adjacent horizon
preserves other assumptions and task drafts. Unsaved settings block the change;
failed persistence keeps the prior horizon and produces an inline error.
Opening a scenario from Projection focuses the existing disclosure and preserves
unapplied work. A labelled sample control exposes exact dates, opening/closing
phase, contribution basis and value from the existing ledger-reconciled samples.

## S. Native desktop and Android packaging (post-MVP)

**Given** a Tauri desktop/Android installation, **then** bundled assets open
without an initial hosted visit or browser service worker. Local forecasts,
settings and saved plans survive offline reopening. Native settings explain
installer/store-managed updates rather than offering PWA installation/update
buttons. The separate production PWA keeps its existing offline contracts.

**Given** native backup export/import, **then** use a system-selected file,
including Android document-provider URIs and JSON MIME filtering. Export
cancellation writes nothing; a write/read failure is visible. Oversized or
invalid imports leave saved data intact; valid input still requires the
existing replacement preview/confirmation. Picker cancellation preserves the
baseline, and confirmation cancellation restores focus to the import action.
Browser/native/debug installations share no implicit data; use backups to move
plans. No broad filesystem, bank, analytics or cloud capability is introduced.

**Release gate:** produce Windows installers and an Android test APK, then
exercise native offline reopening, file round trips, keyboard/safe-area behavior
and navigation on target devices. Automated browser widths and mocked native
APIs are not physical-device certification. Signing and store submission require
separate owner-controlled credentials and review.

## T. First-run guidance

**Given** no saved accounts, **then** Accounts offers account entry, while
Projection, Income, Transfers and Purchases show the account prerequisite and
a working Accounts action instead of unusable zero-result forecasts, scenarios
or dependent editors. All task tabs remain available.

**Given** a new empty plan, **then** show an optional four-tip guide once,
anchored to the workflow tabs and kept inside desktop/phone viewports on scroll
and resize. Back/Next changes the explained task without saving data or clearing
drafts. Skip/Finish/Escape closes it and restores focus to `Setup guide`; that
control can replay the guide. Reopening respects the local seen preference.
Storage-preference failures are visible but do not block account entry.

**Given** account/income drafts, **then** setup progress changes only after
successful saves. The prompt advances from accounts to income to a savings
destination/transfer. Configured plans retain their normal Projection startup,
results, warnings and financial assumptions without an automatic guide.

## U. Product help

**Given** the workspace, **when** the question-mark icon beside the logo is
activated by pointer or keyboard, **then** open a help page explaining what
Wealthflow is, what it is not, how to use it, forecast assumptions and local
backup responsibility. Focus the page heading; hide workspace controls and any
open setup tour. At 360px and desktop widths, the icon has a labelled 44px target
and the help page has no horizontal overflow.

**When** returning to the plan, **then** restore focus to the help icon, retain
the selected task and editor drafts, restore the prior scroll position, and
resume any open tour at its current tip. Help performs no plan writes.
