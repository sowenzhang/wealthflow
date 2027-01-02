# Wealthflow product and specifications

Wealthflow is live at https://wealthflow.minibreaks.io/ as a static website and
installable PWA. Bookkeeping, Savings Plan and Wealth Flow are available;
installation and a financial account are optional. The app is local-first and
has no backend, bank connection, analytics or required financial feeds.

Public pages are `/`, `/manual-expense-tracker/` and `/privacy/`; the noindex
app and its service worker are at `/app/`. Deployment does not certify physical
devices, live-host privacy or large-file recovery.

## Read in order

1. [Product](01-PRODUCT.md) — workspaces and boundaries.
2. [Interface](02-INTERFACE.md) — interaction and accessibility.
3. [Records and recovery](03-RECORDS.md) — storage and backup contracts.
4. [Flow and forecast](04-FLOW.md) — totals and assumptions.
5. [Delivery](05-DELIVERY.md) — milestone status and remaining checks.
6. [Verification](06-TESTS.md) — synthetic cases and release checks.
7. [Hosting](07-HOSTING.md) — deployment and migration.
8. [Income reconciliation](08-INCOME-RECONCILIATION-DESIGN.md) — unimplemented proposal.

For Planning math, also follow the authoritative
[schedule and calculation rules](../06-SCHEDULES-AND-CALCULATIONS.md). See the
[decision log](../10-DECISION-LOG.md) for historical decisions and supersessions.
The original `preview.html` and `scope.patch` are historical design artifacts,
not the current application or instructions to reapply a patch.
