# Build my own split

Local branch `feat/split-builder` starts at `b943ffe`. See the [specification and walkthrough](proposal.md). Library ranges only. Require a known lift or removal for uncounted lines, and explicit approval for changes. No new sync or plan format.

## Phase 1 · review in progress

- Draft and activation landed in 3404ac9, 886eb1d and 32f4c6e. The app checks for a newer log and stores the new plan before clearing the local draft.
- Picker, day editor and week review landed in 078eb6f, e0c5f62, 372b195, 4d6f314, c794ae8, 2b87264, 95df391, f9ab866 and 66b1d4a.
- Journey coverage landed in c8a5ba6, b2fd470, 1354197, e1b53b5 and e93b98a. All 60 journey, editing and draft browser cases and 14 journey unit tests passed. The browser counted 36 taps, 22 lift entries and 67 sets at both widths in both engines. Scrolling preceded one tap at 390 and six at 320. The eight-lift example took 15 taps.
- Browser tests cover restoring a backup to a second browser context, failure and retry, replacement with History, and target parity after a simulated week and a lasting swap. The unit test compares a whole block with the ordinary editor.
- An integration snapshot at e0c5f62 plus local changes passed types, 2,058 tests, programming (421 plans, 1,889 workouts), volume (2,016 plans), swaps, production build and 8 PWA checks. One app script, with a size warning. The locked server dependency was restored from the offline cache under ignored node_modules. Four pre-existing Markdown formatting findings.

## Round 1 · corrections pending

- Final round 1 at e219bde captured 128 scenes, 376 stills and 116 films. The updated focus check passed. Of 487 assertions, 475 passed. Eleven WebKit failures show sheets jumping above their resting position. One interrupted Chromium tap failed while filming stalled for 667 ms and passed without filming.
- Reviewed the 320 and 390 pickup, day switch, Week, settings, replacement, enlarged text and failure states. Three picks read 35 minutes and 9 sets. Filled-to-filled switches stay anchored. The editor interruption film shows the WebKit jump and the reorder film shows a lift disappearing behind its neighbor.
- Returned motion, empty-to-filled drift, narrow settings wrap, dismissal scope, enlarged titles, duplicate red actions, save-error consistency and the toast obscuring Today for correction. Verify whether partially visible controls scroll into reach. The multiplication sign on Today measured 4.23:1 outside the builder.
- Provisional round 1 score 5/10. Intent 2 for the complete measured journey, hierarchy 1 for competing destructive actions, continuity 0 for lost position and sheet jumps, response 1 pending reliable timing, recovery 1 for tested retry paths with access checks outstanding. No release sign-off.
- New offline position tests in 1b63cf8 passed 6 of 36 before fixes. At 390 and 320, Day shifted 242 and 453 px, Week 231 and 403 px, Search 173 and 380 px. Browse after a Search reload moved 4 px at 390.
- Next, verify corrected positions, profile isolation, both starting-weight options, focus and reach. Repeat captures, rerun all checks and the full browser suite, then commit the phase 1 review. Physical phone checks are unavailable.

## Phase 2 · starts after phase 1 verification

Commit templates, current plan copy, movement descriptions, redundancy and move comparisons, then Find room separately. Repeat visual, browser and offline verification.

## Week corrections · shared working tree

- 51daee8 extends the shared Page with a title action, custom class and in-page Back. 80617e6 uses it for Week, saves its scroll position, improves text scaling and wrapping, and matches draft error styling. c764ab2 covers starting weights and Week behavior.
- All 62 Week and position checks passed with the other fixes in the working tree, including all 36 position regressions. Also 201 focused unit tests passed. Choosing weights manually asked for the first weight. Reuse showed 60 kg. Neither changed the log before confirmation.
- Retest after the local draft fields are committed. Two additional cases need work before final verification. Dismissed advice returns on reload and Also trained reopens folded, changing the position of content below them.
- 489e9e4 supplies the optional scroll positions, shortlist, dismissal list and expanded state in local draft storage, including validation of malformed fields. Week can now use these without an uncommitted type dependency.

## Profile isolation · release blocker

- dfd1856 added local profile checks. Ordinary account switches, offline work, two windows and draft exclusion from backups and sync passed. Chrome ran 6 passes and 1 expected failure. WebKit passed the anonymous case and skipped six passkey cases.
- Start fresh could claim a previous device draft created before any plan. Two missing block identities compared equal. Conversely, accepting the original log left that early draft behind. Assigned a fix and regression tests for both answers and pending ownership. Remove the expected-failure annotation and verify before sign-off.

## Entry and replacement

6c3b539 removes the builder-only toast that hid Today. 4143727 distinguishes the two red draft actions. 2a88244 exercises scrolling, hit areas, focus, cancellation and active workouts. All 56 new cases passed at 320 and 390 in both engines at normal and doubled root text size. Start over and Restore are below the fold at 320, reachable by scrolling or keyboard. The replacement heading receives focus. Draft and notices passed 26 checks and setup passed 6. The entry owner used two concurrent three-worker processes, so repeat in the single three-worker final run. WebKit overshoot remains assigned separately.

## Motion follow-up

b8600bb clips the outer modal to stop WebKit scrolling on focus. ae1c891 scales sheet headings. 2decaad keeps the moving lift in front. Watched the new interrupted editor and reorder films at both widths and engines. All 140 checks across 24 scenes and 22 stepped motion tests passed. Nearby specs passed 101 with 5 skipped. One filmed Chromium gap reached 200 ms. Use the unfilmed response evidence for timing. Returned reorder for transform and opacity only, and the normal-motion edit tests for an explicit motion-mode check.

## Positions and expanded Week

- fc252c6 keeps the shortcut row in Lifts so switching destinations no longer displaces lifts. Once a day has been filled and left, shortcuts choose a shortlist without renaming it. Picker owner measured 0 px movement for picks and day changes at 100%, 150% and 200% text, with 122 browser tests passing. Both flagged enlarged lift targets were reachable. Recheck an empty Search box at enlarged text.
- 701ce42 and 831ba79 persist Also trained and dismissed observations in the draft. The global cache is gone. Week and position checks passed 82 cases including reopening within 1 px. Journey, edit and draft passed 60, including the 36-tap build. The 130 builder unit checks passed. Browser runs overlapped at four workers, so rely on the single three-worker run for final verification.
- A transient reorder or Undo line closes on reload. During a storage error, killing the app before pagehide may lose the latest view-only changes.
