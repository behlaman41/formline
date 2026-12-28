# MVP tasks: formline

| ID | Task | Depends on | Done when | Status |
|---|---|---|---|---|
| T-01 | Produce mockups for setup, plan editing, logging and progression review | none | User can compare them on a phone-sized screen | Direction approved and applied to setup and review |
| T-02 | Record the chosen direction and answers to open questions | T-01 | AC-001 | Neon selected. [Production decisions](decisions.md) recorded |
| T-03 | Build the split planner | T-02 | AC-002 and reason tests | Implemented |
| T-04 | Add plan, session and queue storage | T-02 | Storage and duplicate-finish tests pass | Implemented |
| T-05 | Build setup and plan editor | T-03, T-04 | AC-003, AC-004 | Implemented |
| T-06 | Build session logging and queue | T-05 | AC-006, AC-007 | Implemented |
| T-07 | Add offline shell and install support | T-06 | AC-005, AC-013 | Implemented. Phone install pending |
| T-08 | Implement new progression with regression tests and block simulations | T-04 | AC-008 to AC-012 at logic level | Implemented |
| T-09 | Build feedback and progression review | T-06, T-08 | AC-008 to AC-012 in the app | Implemented |
| T-10 | Add export and restore | T-06 | AC-014 | Implemented |
| T-11 | Try the full journey on a real phone | T-07, T-09, T-10 | Results recorded in validation.md | Untested on physical hardware |
| T-12 | Independent local QA and release rebuild | T-07, T-09, T-10 | Reproduce findings, add regression tests and verify packaged assets | Passed: 834 automated tests, 76 browser tests and PWA checks |

See [validation](validation.md) for test evidence and physical-device checks.

## Programming V2

- Research complete. [IR-01 through IR-15](../../research/programming-v2/07-independent-review.md#7-acceptance-checks) supplement the original criteria.
- Passed locally. All A–H planner cases, the legacy grid and uneven weekday limits are covered.
- Passed locally. Manual ordering, overload comparisons, contributing sets, approved offers, deload length and the edited queue have regression checks.
- Passed locally. Chrome and WebKit exercised setup, saved plans, logging, offline upgrades and backup continuity. The rebuilt V2 release matched the LAN preview.
- Field testing remains open for a physical phone, installation over HTTPS and actual gym sessions.

## V3 · Focused plans

- [x] AC-015 and AC-016. Review RP and MacroFactor, add the focused planner and preserve explicit exercise order.
- [x] AC-017. Keep history, separate load evidence and check backup restoration and discomfort.
- [x] AC-018. Reduce repeated instructions, retain accessible explanations and check the target dialog in WebKit.

## V4

- [x] Apply shared typography and refine setup, plan, Today, history and summary.
- [x] Integrate the editable workout and set log with existing controls and accessible labels.
- [x] Verify temporary substitutions, history and recovery across reloads.
- [x] Verify previous releases, build and package locally.

## Swapping an exercise

- [x] AC-032 to AC-038. One swap sheet for today or from now on, exclusions that carry into new plans, undo, and a ranking audit (`node research/swaps/check.mjs`).

## Build my own split

- [ ] Build, resume and save the four-day example. Check Undo, failures, progression and restore.
- [ ] Review both sizes and engines, correct defects and run the regression suite.
- [ ] Verify templates, copy, descriptions, comparisons and Find room in separate steps.
