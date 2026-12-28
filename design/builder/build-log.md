# Build my own split

Branch `feat/split-builder` starts at `b943ffe`. Local only. See the [walkthrough and acceptance criteria](proposal.md).

## Phase 1 · In progress

- Confirmed the base and divided work among the draft and activation, picker, day editor, week and settings, regression test and visual capture owners.
- Keep one local draft per profile. Count known slots only. Require replacement or removal of unresolved lines, library rep ranges and explicit consent to changes. Save through the existing new-plan path.
- Next, inspect integration and the first capture round, address findings, rerun checks and record the actual four-day tap count. The proposed 36 taps are an estimate.
- No candidate checks recorded yet. Physical phone checks are unavailable. The baseline browser result supplied by the parent was 454 passed, 54 skipped.

## Phase 2 · Pending phase 1 verification and commit

Commit named templates, copying the current plan, movement descriptions, redundancy and move comparisons, then Find room separately. Repeat browser, visual and offline verification.

## Phase 1 checkpoint · through 2b87264

- Draft model and storage landed in 3404ac9 and 886eb1d. Entry, routing and activation landed in 32f4c6e. The save path checks for a newer log, calls the existing fresh-plan logic and stores the result before clearing the draft.
- Picker and shell landed in 078eb6f. Day calculations, lift editing and reorder landed in 4d6f314, c794ae8 and 2b87264. Week facts and journey tests landed in 95df391 and c8a5ba6. Week UI, browser tests and capture harness still in progress at this checkpoint.
- Draft owner reports 49 focused tests passing and 311 passing in a broader subset. Initial type check missing the existing server dependency @simplewebauthn/server. Offline dependency recovery and integrated checks assigned.
- Follow up on persistent scroll after reopening Day, Week and search results. Initial Chrome smoke report stopped at 66 sets. Verify the extra hinge set and 67 total in the measured walkthrough before signing off.

## Day review

- The Day owner measured 36 taps to Start Upper A, 67 sets and about 207 minutes on Chrome and WebKit at both sizes using a development build. This includes the last extra set. Repeat on the committed production build.
- 14 editing and compatibility checks passed. Reviewed the change snapshots and per-day Undo guard. Unresolved names can be replaced or removed. Move is available only for known lifts.
- Added a test assignment for restoring scrolled Day, Week and search results after interruption. Review shared Page use during integration. The current custom headers use shared layout classes and pane hooks.

## Integration snapshot and first picker review

- Week settings and review committed in f9ab866 and 66b1d4a. Picker size and keyboard work landed in e0c5f62 and 372b195. The visual harness starts at 99da692.
- The verification owner restored the existing locked server dependency from the offline npm cache under ignored node_modules. A frozen e0c5f62 working tree including the in-progress Week, picker and test changes passed types, 2,058 unit tests across 67 files, programming (421 plans, 1,889 workouts), volume (2,016 plans), swaps, production build and 8 PWA checks. The app still has one script bundle, with a chunk size warning. Prettier flagged four previously unformatted planning documents. Recheck the final commit.
- Picker owner reports 24 draft and journey cases passing across both engines and 18 passing picker unit tests. The four-day case measured 36 taps.
- Inspected first-round Chrome Lifts stills at 320 and 390. The three picks, 35 minutes, 9 sets and day selection read cleanly. At 320, prescriptions wrap and the keyboard leaves the day selector and totals reachable. The simulated keyboard cannot establish real phone behavior.
- Returned the reported 56 px jump on an empty-to-filled day change and lost search and Day positions for correction. Review Week persistence separately. Full capture review, a final clean run and phase 2 are pending.

## Week review and first capture round

- Week owner reports 26 focused unit and compatibility tests and 24 week-related scene runs passing. Earlier 10 of 12 timeouts at setup were absent in the rerun. Retest Resume on the final build.
- Round 1 at 372b195 plus local changes covered 128 scenes, 376 stills and 116 films. Its first report passed 424 of 428 assertions. Investigate all four replacement focus reports, which show the heading despite a failed button check. Keep initial focus off the destructive action.
- Reviewed Week day totals, muscle counts, settings, blocked and red replacement actions, failure states, enlarged text and day-switch film. Filled-to-filled controls stay put. The narrow settings summary wraps a separator awkwardly. A new Week assignment covers shared Page use, wrapping, scroll on resume, draft-specific observation dismissal and proof of both history weight options.
- Confirm scrollability of partially visible setup actions at 320 and enlarged picker results with the keyboard. Existing Plan swap targets and Today contrast were flagged outside builder screens. Keep these separate from candidate regressions.

## Offline position regressions · before fixes

The 36 cases in 1b63cf8 passed 6 and failed 30 on both engines combined. Day moved 242 px at 390 and 453 px at 320. Week moved 231 and 403 px. Search moved 173 and 380 px. Browse after reloading Search also moved 4 px at 390 when the picked row changed height. Shared these measurements with both screen owners. A separate check covers actual reachability on the Resume screen and initial focus on replacement.
