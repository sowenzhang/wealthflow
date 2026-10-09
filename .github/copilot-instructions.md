# Wealthflow — Copilot CLI Repository Instructions

Follow `AGENTS.md` and the specifications under `docs/`. Respect the narrow personal-first MVP and work one slice at a time.

Main contract: local-first React + TypeScript; pure deterministic schedule/forecast engine; exact cash handling; explicit forecast assumptions; no bank links, no backend, no expense tracker, no trade execution. Test date edge cases and conservation before polishing charts.

Use `docs/09-IMPLEMENTATION-PLAN.md` for task order and `docs/08-ACCEPTANCE-TESTS.md` for verification. `.github/agents/wealthflow-builder.agent.md` helps implement slices; `.github/agents/forecast-auditor.agent.md` audits financial math. Refer to `AGENTS.md` for instructions common to all changes.
