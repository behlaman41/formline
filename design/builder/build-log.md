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
