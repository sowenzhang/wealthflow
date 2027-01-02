# Wealthflow • Copilot handoff
Design brief for the 2027 release | 31 December 2026

## Current product and routes

Wealthflow is live at https://wealthflow.minibreaks.io/ as a static website plus an installable PWA, not a native application target. Deployment and device verification remain separate from this status.
`/` is the indexable public landing page; `/manual-expense-tracker/` is an indexable
expense-tracking page; `/privacy/` is public privacy and recovery guidance;
`/app/` is the noindex application and PWA entry. The app is usable in a browser without installation.
Native packaging references in historical documents are not current scope or release gates.

## Historical: install the brief

Extract the archive at the repository root. All files land under docs/wealthflow-v2/. Review the included patch on a clean working branch. From the root run:

    git apply --check docs/wealthflow-v2/scope.patch
    git apply docs/wealthflow-v2/scope.patch

If the check fails, skip the second command. Compare the changed hunks with the current instructions and merge the intended scope by hand. Preserve newer work. Keep the Markdown specs with the change. The patch updates existing documentation and agent instructions only. The preview is a standalone design exercise with temporary sample data. Never ship it as the product or copy its inline scripts into production.

## Paste into a fresh Copilot session after applying the patch

> Work in this repository. Read AGENTS.md, .github/copilot-instructions.md and docs/wealthflow-v2/00-START-HERE.md through 06-TESTS.md in numeric order. Inspect the existing React shell, plan schema, repository, browser backup paths, offline update guards and tests. Use preview.html as a visual reference. Implement milestone B1 in 05-DELIVERY.md only, end to end. Preserve existing Planning behavior and financial math. Start with a short plan and baseline checks, then write failing tests, implement and verify. Keep real household data out of fixtures, logs and commits. Use the existing toolchain. Do not deploy, push, reset data, or introduce a backend. Report files changed, commands and actual results, any unverified behavior, and the next milestone. If the current branch differs from the handoff, preserve newer work and explain material differences.

For later sessions replace B1 with the next milestone. The old Slice 0 is historical. No public rollout is implied.

## Reading order

1. [Product](01-PRODUCT.md) defines the decisions this app supports.
2. [Interface](02-INTERFACE.md) covers input, accessibility and visual style. [Open the demo](preview.html).
3. [Records and recovery](03-RECORDS.md) defines storage and compatibility.
4. [Flow and forecast](04-FLOW.md) specifies totals, diagrams and unknowns.
5. [Delivery](05-DELIVERY.md) defines vertical milestones.
6. [Verification](06-TESTS.md) supplies synthetic fixtures and release gates.
7. [MiniBreaks](07-HOSTING.md) covers deployment and migration before release.

## Decision record

Extend the product scope to manual household records while keeping the existing forecasting contract. The current direction permits broad UI changes. The proposed typography, deployment hostname, USD-only initial ledger and milestone sequence are design defaults open to revision. Preserve the existing privacy boundary. Record this decision in the project's decision log when integrating. No user data migration or live launch occurs by applying this pack.
