# Build my own split

Local branch `feat/split-builder` starts at `b943ffe`. See the [specification and walkthrough](proposal.md). Library ranges only. Require a known lift or removal for uncounted lines, and explicit approval for changes. No new sync or plan format.

## Phase 1 · review in progress

- Draft and activation landed in 3404ac9, 886eb1d and 32f4c6e. The app checks for a newer log and stores the new plan before clearing the local draft.
- Picker, day editor and week review landed in 078eb6f, e0c5f62, 372b195, 4d6f314, c794ae8, 2b87264, 95df391, f9ab866 and 66b1d4a.
- Journey coverage landed in c8a5ba6, b2fd470, 1354197, e1b53b5 and e93b98a. All 60 journey, editing and draft browser cases and 14 journey unit tests passed. The browser counted 36 taps, 22 lift entries and 67 sets at both widths in both engines. Scrolling preceded one tap at 390 and six at 320. The eight-lift example took 15 taps.
- Browser tests cover restoring a backup to a second browser context, failure and retry, replacement with History, and target parity after a simulated week and a lasting swap. The unit test compares a whole block with the ordinary editor.
- An integration snapshot at e0c5f62 plus local changes passed types, 2,058 tests, programming (421 plans, 1,889 workouts), volume (2,016 plans), swaps, production build and 8 PWA checks. One app script, with a size warning. The locked server dependency was restored from the offline cache under ignored node_modules. Four pre-existing Markdown formatting findings.

## Round 1 · corrections pending

- 128 scenes, 376 stills, 116 films at 372b195 plus local changes. First report passed 424 of 428 checks. Investigate four replacement focus reports despite visible heading focus. Check actual scroll reach of setup actions and enlarged picker rows. Existing Plan swap targets and Today contrast flagged outside the builder.
- Reviewed pickup, counts, day switching, Week, settings, replacement, enlarged text and failure states. Three picks read 35 minutes and 9 sets. Filled-to-filled transitions stay anchored. Returned the empty-to-filled jump, narrow settings wrap and cross-draft dismissals for correction.
- New offline position tests in 1b63cf8 passed 6 of 36 before fixes. At 390 and 320, Day shifted 242 and 453 px, Week 231 and 403 px, Search 173 and 380 px. Browse after a Search reload moved 4 px at 390.
- Next, verify corrected positions, profile isolation, both starting-weight options, focus and reach. Repeat captures, rerun all checks and the full browser suite, then commit the phase 1 review. Physical phone checks are unavailable.

## Phase 2 · starts after phase 1 verification

Commit templates, current plan copy, movement descriptions, redundancy and move comparisons, then Find room separately. Repeat visual, browser and offline verification.
