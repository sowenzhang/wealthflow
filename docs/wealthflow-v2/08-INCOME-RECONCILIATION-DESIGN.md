# Optional income reconciliation: technical proposal

Status: design only. No schema, calculation, migration or linking behavior is implemented by this proposal.

## Goals and boundaries

Allow a person to reuse an income source and explicitly reconcile pay across Bookkeeping, Monthly Forecast and Savings Plan without entering the same actual twice. Bookkeeping remains usable without a plan, financial accounts, shared sources or reconciliation. All data and processing remain local. Existing independent schedules and actuals remain valid until the person opts in.

## Model

Add a local shared-income-source record with an opaque ID and display name. Each workspace retains its own schedule and assumptions; an optional source ID associates schedules without forcing identical cadence, destination account, category or amounts. Avoid automatic merging of same-name sources.

Keep ledger transactions authoritative for linked actuals. Store reconciliation links separately, identifying the workspace occurrence by its schedule ID and **nominal** date, plus the ledger transaction ID and an allocated positive amount. An occurrence may have multiple links for partial payments; a transaction may be allocated across occurrences, but the sum of allocations must not exceed its amount. A transaction can simultaneously satisfy a Monthly Forecast occurrence and a Savings Plan occurrence for the same pay, but allocations are checked separately within each projection to avoid counting the payment twice in that projection. The UI must show both associations. Use exact cents throughout.

For Savings Plan, an adapter derives each linked occurrence's projected actual from linked ledger allocations and posted dates; do not copy amounts into plan paycheck overrides. For Monthly Forecast, extend its current one-transaction occurrence link model to allocation records. Keep legacy plan overrides and legacy Monthly Forecast links readable. Decide the migration and coexistence rules before implementation: conflicting legacy actuals require explicit review, never automatic replacement. An unlinked legacy override remains a plan-only adjustment.

## Workflow

* After a user records a paycheck, offer (not require) matching to an eligible occurrence in either projection. Show source, nominal date, posting date, amount and existing associations. Also offer creating a ledger entry from an occurrence, with a review and confirmation.
* Matching is explicit, never based solely on amount or date. Unmatched occurrences remain expected. A linked amount replaces the corresponding expected portion once, with any unpaid remainder clearly marked; do not treat a partial payment as fully paid.
* Book actual income in its ledger posting month, not the occurrence's nominal month. Suppress only the allocated portion of the nominal slot; show shifted payments and remaining expected amounts separately.
* Unlink removes the association, not the ledger entry. Recalculate both projections from saved records and restore the outstanding expectation. Provide confirmation and undo where practical.
* When correcting an entry, preview downstream effects. Amount reductions that would make allocations exceed the new amount must be refused until the user adjusts or unlinks them. Changing the date shifts the actual to the new posting month without changing occurrence identity. Changing the type away from income requires unlinking first.
* Deletion must present its affected occurrences and require confirmation. Delete the entry and links atomically, restoring outstanding expectations; undo restores both only if their revisions still match.

## Persistence, concurrency and recovery

Version IndexedDB with an indexed reconciliation store and stable occurrence keys. Validate source, occurrence and transaction references, currency, positive amounts, allocation sums and revision/generation markers. Reconcile, unlink, correct and delete in a single transaction using compare-and-swap checks; stale editors must fail visibly without losing drafts. The service worker must not replace a draft during an update.

Define a new backup version with shared sources and reconciliation links, and validate every reference and allocation before an atomic restore. Old backups must restore without fabricating links; backups without an integration section must not silently erase it. Specify behavior for partial-section restore and dangling links before implementation. This is dependent on resolving the existing backup capacity and memory limits.

## Acceptance cases before implementation

Test exact-cent conservation, multiple partial payments, one payment split across occurrences, shifted dates across month and year boundaries, simultaneous links in both projections, unmatched remainders, duplicate links, edits, deletion, unlink and undo. Exercise concurrent tabs, aborted writes, quota failures, backup/restore, old backups, offline operation and disabled integration. Verify no transaction is included twice within either projection, and that independent ledger use requires no accounts. Include clear previews, keyboard flows and screen-reader announcements.

## Open decisions

Confirm whether an overdue partial remainder carries forward or stays attributed to the nominal month, how overpayments are allocated, and how historical forecast snapshots should react to corrections. Decide migration and partial-restore policies before implementation rather than inferring them from labels or dates.
