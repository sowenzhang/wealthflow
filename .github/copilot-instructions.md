# Wealthflow — Copilot CLI Repository Instructions

Follow `AGENTS.md` and the specifications under `docs/`. Read docs/wealthflow-v2/00-START-HERE.md and the numbered v2 specs. Support manual bookkeeping independently of Planning and work one slice at a time.

Main contract: static website plus an installable PWA at `/app/`; local-first React + TypeScript; pure deterministic schedule/forecast engine; exact cash handling; explicit forecast assumptions; no bank links, no backend, no required financial account for bookkeeping, no trade execution. Native packaging is not a current target. Test date edge cases and conservation before polishing charts.

Use docs/wealthflow-v2/05-DELIVERY.md and 06-TESTS.md for B milestones. For legacy Planning work use `docs/09-IMPLEMENTATION-PLAN.md` for task order and `docs/08-ACCEPTANCE-TESTS.md` for verification. `.github/agents/wealthflow-builder.agent.md` helps implement slices; `.github/agents/forecast-auditor.agent.md` audits financial math. Refer to `AGENTS.md` for instructions common to all changes.
