# Project Roadmap

> Historical planner-only UX benchmark, kept for reference. The current direction is in [Wealthflow v2](wealthflow-v2/00-START-HERE.md); Bookkeeping visualizations (ranked category bars, calendar, annual net) are planned for milestone B2.

- **Routes:** 1
- **Stack:** React + TypeScript + Vite; native SVG; local IndexedDB
- **Total time:** 49m

## Judge policy
- **/:** dashboard, target 7.5/10

## Per-route quality
| Route | Build attempts | Judge rounds | Score | Verdict |
|---|---|---|---|---|
| / | 1 | 1 | 7.8 | accept |

## Site-level
- **Distinctiveness:** –/10
- **SEO:** 8/10
- **Accessibility:** 8.2/10
- **Performance:** 8/10

## Challenge
- **Outcome:** applied 0 improvements over 1 round
- **Decision:** Banked (no change)
  - **Selection warning:** Banked despite high-priority candidate "Expand assistive-technology and installed-PWA device coverage"; rationale should explain why it was not safe or cheap enough.
  - **Candidates considered:**
    - Tune initial phone plot height against the fixed tab bar _(medium, small size, medium risk, confidence 6/10)_ — Only a P3 polish issue remains; more shrinking risks repeating the owner's concern about cramped visualization. Needs real-device/keyboard evidence rather than another guessed fixed height.
    - Shorten the native aggregate destination option label _(low, small size, very low risk, confidence 9/10)_ — The selected long label truncates visually but the full native option and chart description remain available; do not churn a gate-green route solely on a minor copy nit.
    - Expand assistive-technology and installed-PWA device coverage _(high, medium size, low risk, confidence 8/10)_ — Useful release validation, but real iOS/Android/VoiceOver/NVDA hardware is not available in this session; emulator checks must not be presented as device certification.
  - **Rationale:** Bank the run: the requested high-priority exploration, bottom navigation and concise-first-screen issues are implemented and verified. Remaining findings are P3 polish or real-device validation, not grounds for another unrequested restyle or speculative size change.

## Deferred P3 nits
- **/:** Phone default destination text is longer than its native select.
- **/:** The initial phone chart lower edge/date labels extend under the fixed tab bar until slight scrolling.

## Recommended next steps

The owner confirmed real-phone and accessibility validation as the leading
priority. These are recommendations, not additional scope implemented in this run.

- **P1 — Validate installed phone use on iOS and Android:** check safe areas, virtual keyboards, bottom-tab reachability, offline reopening and VoiceOver/TalkBack; emulated browser widths are not physical-device certification.
- **P2 — Expand accessibility/interaction regressions:** cover expanded sample inspection, scenario comparison, settings, warning focus and 200% zoom so concise screens do not hide essential interpretation.
- **P2 — Improve schedule scanning:** expose next effective date/status beside schedule amount and funding context, reusing the deterministic engine without adding budgeting or transaction tracking.
- **P2 — Polish the phone projection in a bounded pass:** test plot height and concise destination labels on real devices without shrinking the chart into an unreadable panel or restoring first-page explanation walls.
