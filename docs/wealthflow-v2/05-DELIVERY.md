# Delivery plan

Each milestone is a reviewable change. Maintain the existing Planning regression suite and offline PWA behavior. Update README, relevant help, decision log and tests with each change. Keep sample data outside production. Wealthflow is live as a static website plus an installable PWA, not a native application target; outstanding verification is listed in the hosting checklist.

| Milestone | Deliver | Exit evidence |
|---|---|---|
| B1 Daily ledger | Shared shell, new palette, account-free ledger, default categories, optional trip/general tag creation, income, expense, refund, transfer, edit, delete with undo, monthly totals, migration, JSON export and restore | Tests A–D and H. Fresh install and upgraded plan both usable offline. No dependency on a valid forecast for ledger access. |
| B2 Review | Category management, tag filters, trip totals, repeated purchases, calculator input, optional trip mode, calendar, ranked bars and annual recorded net | Tests E and I. Filters and edits reconcile. Repeat speed trial. |
| B3 Outlook | Expected income and bills, remaining allowance, overdue and shifted matching, annual actual versus projected chart | Test F. No account required. |
| B4 Wealth Flow | Recorded and Planned flow diagrams, contribution chart, accessible equivalent, drill-down and opt-in reserve snapshot | Test G plus schedule suite. Every link reconciles to a source. |
| B5 Public distribution | Dedicated static origin, installation copy, privacy and recovery guidance, release and update rehearsal | Test J and hosting checklist. Separate deployment authorization. |

## B1 implementation order

1. Capture baseline checks and the existing planner behavior. Inspect src/main.tsx, src/App.tsx, src/features/SetupGuide.tsx, src/features/OfflineSupport.tsx, src/storage, src/platform and current tests. Preserve existing repository conventions.
2. Write failing domain, migration and round-trip tests. Add pure ledger validation, totals, storage and backup support. Use the smallest change compatible with safe transactions.
3. Extract the shell. Reuse the current React root. Keep shared settings reachable without any plan. Extend update guards to cover ledger drafts. Replace green styling across both workspaces. Review public/icon.svg before regenerating assets via npm run generate:icons. Inspect manifest and web install assets independently.
4. Build the capture row, ledger and feedback states. Keep advanced analytics out of B1. The preview demonstrates a later direction as well.
5. Run checks in 06-TESTS.md. Report exact results, migration risks, desktop/mobile screenshots with synthetic data, and remaining gaps.

Do not rewrite the planner, switch frameworks, add an account service, or use a production household backup as a test fixture. If the upgrade fails, preserve the original database and offer read-only recovery. A frontend rollback alone cannot downgrade IndexedDB.
