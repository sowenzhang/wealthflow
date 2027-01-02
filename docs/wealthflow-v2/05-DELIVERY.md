# Delivery plan

Wealthflow is live as a static website and installable PWA. B1–B4 are implemented; B5 is partially verified. The exit evidence below remains a verification contract, not a claim that every device and release check has passed. Maintain Planning regressions, offline behavior and synthetic test data.

| Milestone | Deliver | Exit evidence |
|---|---|---|
| B1 Daily ledger | Shared shell, new palette, account-free ledger, default categories, optional trip/general tag creation, income, expense, refund, transfer, edit, delete with undo, monthly totals, migration, JSON export and restore | Tests A–D and H. Fresh install and upgraded plan both usable offline. No dependency on a valid forecast for ledger access. |
| B2 Review | Category management, tag filters, trip totals, repeated purchases, calculator input, optional trip mode, calendar, ranked bars and annual recorded net | Tests E and I. Filters and edits reconcile. Repeat speed trial. |
| B3 Outlook | Expected income and bills, remaining allowance, overdue and shifted matching, annual actual versus projected chart | Test F. No account required. |
| B4 Wealth Flow | Recorded and Planned flow diagrams, contribution chart, accessible equivalent, drill-down and opt-in reserve snapshot | Test G plus schedule suite. Every link reconciles to a source. |
| B5 Public distribution | Dedicated static origin, installation copy, privacy and recovery guidance, release and update rehearsal | Test J and hosting checklist. Separate deployment authorization. |

Outstanding hosting, privacy, recovery and physical-device checks are in the
[hosting checklist](07-HOSTING.md). If an upgrade fails, preserve the original
database and offer recovery; a frontend rollback cannot downgrade IndexedDB.
