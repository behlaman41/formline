# Build my own split

Local only on `feat/split-builder` from `b943ffe`. [Specification and journey](proposal.md). Library ranges, no custom lifts, explicit approval of changes. Keep drafts outside saved plans, account sync and backups.

## Phase 1 · implementation and verification

- Entry and local activation landed in 3404ac9, 886eb1d and 32f4c6e. Picker, Day, editing, settings and Week landed through 66b1d4a and 372b195. The journey, draft and edit specs passed 60 cases across both engines. The 14 journey unit tests compare a whole block with the existing editor.
- Both sizes measured 36 taps for the four-day example, 22 lift entries, 67 sets, about 207 minutes, no typing or dragging. Scrolling preceded one tap at 390 and six at 320. The shorter example took 15 taps.
- Early working snapshot passed types, 2,058 unit tests, programming (421 plans, 1,889 workouts), volume (2,016 plans), swaps, one app bundle with a size warning and eight PWA checks. An existing server dependency was restored from offline cache under ignored node_modules. Four pre-existing Markdown formatting findings.
- **Ownership blocker.** dfd1856 exposed anonymous draft transfer on Start fresh. 3254faa now checks stored log ownership and the answer to the claim. No expected failure remains. Profile and draft checks passed 23 Chrome and 12 WebKit with 11 WebKit passkey skips. A restored backup could still take a draft that predated a plan. See the follow-up below.

## Review and corrections

- Round 1 at e219bde captured 128 scenes, 376 stills and 116 films. 475 of 487 checks passed. Eleven WebKit sheet jumps and one interrupted Chromium tap during a 667 ms recording stall. Initial provisional score 5/10, with intent 2, hierarchy 1, continuity 0, response 1, recovery 1.
- 6c3b539 and 4143727 clear the Today title and distinguish draft actions. 56 entry cases passed. The controls below the fold at 320 scroll into reach. Confirmation focuses the heading.
- 51daee8 extends shared Page for Week. 80617e6, 489e9e4, fc252c6 and 701ce42 restore view state. Before fixes, 30 of 36 position cases failed, with shifts up to 453 px. Now 82 Week and position checks passed, including expanded Also trained and dismissed advice. Picker changes measured 0 px movement at 100%, 150% and 200% text. Shortcuts stay visible in Lifts and select a shortlist on previously filled days, leaving the name alone.
- b8600bb and ae1c891 clip the outer modal and scale headings. After 2decaad, the moved row stays visible. Reviewed corrected reorder and editor interruption films. 140 of 140 focused checks and 22 motion tests passed. Final reorder needs transform and opacity only.

## Enlarged Search

9e0785b measures the wrapped shortcut row even when an empty Search hides it. At 200% text, offline reload drift fell from 56 px to 0 px in both engines and sizes. Stability and position passed 66 checks, with another 84 for journey, draft and entry. These were shared-tree runs and the two engine processes used three workers each. At 320 the header itself can return fully shown after up to 24 px of header scroll. Browse keeps its position relative to the pane.

## Ownership and motion follow-up

- df130c5 ties a pre-plan draft to the first locally created plan only after checking the stored block and account. Restoring another backup cannot establish that link. Regression failed on 3254faa, then 38 browser checks passed with 12 WebKit account skips and 145 builder unit tests passed. If the link cannot be established the draft stays on the device. Two anonymous users sharing a device cannot be distinguished.
- 5dbc554 uses only transform for the move and fades Undo. Reviewed round-1-transform/films/reorder-move.png. The chosen lift crosses in front, then Undo appears. Day, Week and title drift measured 0 px in all four cases. 56a1978 checks the actual motion preference and interrupts after the initial entrance. 54 edit and motion checks, 16 rapid repeats and 20 film checks passed.
- An adjacent run with two workers per engine passed 93 and failed one WebKit draft storage Retry case. Three retries passed. It passed in the full suite and ten focused repeats. Cause unconfirmed.

## Phase 1 regression run at 56a1978

Unchanged app and test trees. Types passed, 2,085 unit tests passed. Programming, volume and swap sweeps exited successfully. Build and 8 PWA checks passed. Full Playwright with three workers and V1–V3 builds passed 722 with 66 skipped, 0 failures, 0 retries. Both engines counted 36 taps. With the shortcuts fixed in place, one tap follows scrolling at 390 and seven at 320. See [validation](validation.md).

## Unfilmed measurements and next checks

On an earlier build, 172 editor interruptions all ended on the last lift. In quieter repeats, ordinary contact and release p95 stayed within 49 ms using DOM and animation-frame proxies. WebKit 320 missed a frame in 2 of 20 editor interruptions on both runs. Chrome 390 missed in 6 of 20 back-to-back bursts with no pause. At 80 ms spacing it passed. No hardware confirmation.

The Week action extended 22 px into the simulated 34 px bottom inset on both engines. c74ca82 adds the inset only to the Week footer. At d13a554 both engines passed all 14 screen checks in round-2-insets. Save ends exactly at y = 810 with 47/34 simulated insets. 3663c78 adds 32 browser cases for confirming twice, phone Back and position after Undo. 98e1ab8 adds 50 access cases including a damaged-screen control. See [integration notes](integration.md). Keep to one heavy run and two browser workers until the shared timed run ends. The Today multiplication sign measured 4.23:1 outside the builder. Physical phones are unavailable.

## Round 2

At a440fcd all 128 scenes played, with 376 stills, 116 films and 488/488 checks. No WebKit sheet overshoot or missed pick. Repeating 52 scenes after the inset change passed 72 checks, with 172 identical stills on screens without insets. The recordings still showed three issues.

- Lower B disappears behind the other days for 3 of 11 frames in retry-head/films/week-reorder-move.png. Reproduced in 40/40 probes.
- After Undo the last row is clipped by up to 55 px for six frames in films/remove-undo.png. Reproduced in 40/40 probes and visible at 390.
- The top of the More focus ring is missing in stills/chromium-320x568/focus-lifts.png. Check Upper and Lower too. The 320 error sheet keeps Retry and the primary action reachable in both engines.

e16e42b keeps the day in front throughout its transform. 344774e draws the shortcut focus outline inside. 62936f5 moves the card edge with its rows and restores a removed lift directly into the message position. Static checks passed. 4ed9dfb removes the fixed backing height. 3c82d6e sizes the paper directly from the card and keeps a zero-height edge for motion. c5948f4 adds a static background and outline for engines without container units. Safari 15 remains untested. Repeat these films and probes against the moving edge, including a long day, first and last rows, message expiry and reduced motion. Then verify the final tree. Outside the builder, WebKit Plan Swap targets measured 28 and 34 px wide. The inherited Today contrast issue remains.

## Follow-up failures on d13a554

- Return tests passed 12/32. The second Save tap opened History or dismissed replacement in eight cases. Confirmed at 104–132 ms on the real clock. Undo left a lift 52 px high in eight. Back kept the draft, but on return an Undo took focus before the scroller mounted in four.
- Access initially passed 25/50. After 48c58af accounted for the tap guard, actual placeholder dimensions, hidden dots and sticky rows, 44/50 passed including both damage controls. At 200% text, fix the Week overrun behind Delete, clipped library fields, narrow Search placeholder and barely growing experience labels.
- 30f9fde reuses the shared tap guard, restores the pane after Undo and guards the missing screen on Back. cbb0a39 wraps the overrun and stacks the enlarged library fields and experience options. It keeps Clear space only for a nonempty search. c5948f4 shortens the avoid search hint and extends access checks through stations, priorities, exclusions and the selected experience. The 722 passes at 56a1978 predate both new specs.
- The return spec now passes 40/40 at 54ff040. The 32 original assertions stand. Eight added cases cover the focus question and deliberate scrolling. In a wider run, 121 passed per engine and two new cases failed per engine because the test driver scrolled to Undo. Corrected the test position before rerunning. A further 32 probes of Day, Picker, Week and rapid set increments passed with motion on and reduced.
- Access passed 50/50, including settings. eea3d2a fixes the 60 px Week Undo bounce, a second Undo tap hitting the restored row, Day expiry jumping and losing focus, and a remaining border on Week expiry. ffa9563 wraps one-sided prescriptions, which had overflowed by up to 28 px. New regression cases failed on the old implementation. Eight then three preliminary failures in the new tests came from a missing action and sampling or tapping during motion. The final access, motion, edit, return and Week run passed 106 per engine.
- The corrected captures passed 132/132 checks in 28 scenes. Reviewed the Week reorder film, the More outline and the 320 enlarged one-sided and long-day stills. The moving day stayed visible in 40/40 probes and the last lift stayed whole in 40/40. No extra scroll on 4,136 or 12,872 px cards. Remaining limits include a trailing lower border on a restored last lift (up to 58 px during the animation with enlarged text), focus moving to the body after a blocked second touch and untested expiry with a finger held down.

## Round 3 at ffa9563

All 128 scenes played, 376 stills, 116 films, 488/488 checks. Reviewed narrow enlarged text, Week totals and removal Undo. The last row stays whole with 0 px drift in the tracked controls. At 320 with doubled text and the simulated keyboard the list shows only part of one row at once. It scrolls. The Week dot is a suppressed separator. The earlier entry checks confirmed the lower actions are reachable. Day count films still show isolated 44–47 ms gaps in WebKit.

The first complete two-worker run passed 832, skipped 66 and failed two Chrome cases in the older editor. One failure also reproduced on b943ffe. See [validation](validation.md). beab18a settled the editor test helper. The two cases passed 120 repeats in total. The full two-worker rerun passed 834 with 66 skips and no failures. All 66 changed files passed formatting. The app tree stayed at ffa9563.

## Phase 1 handoff

Local verification complete. The [results and commit list](validation.md) cover three visual rounds, response measurements, remaining limits and a provisional 8/10. The [integration notes](integration.md) identify shared changes. WebKit frame pacing and physical device checks remain open for release.

## Phase 2 · starting a week

- After the phase 1 handoff at 72d46ae, 1e06c43 adds five named templates. They supply only the day names and order. dcb5252 adds Copy current plan. It opens Week with fresh IDs, independent settings, the accepted prescriptions and no training log or offers. It keeps personal names and replaces generated titles with My split. Unsupported plans get an explanation rather than silent edits.
- Review round 4 covered 48 scenes, 116 stills and 32 films, with 80/80 checks. Reviewed the narrow template choice and empty week, the copied prescriptions, the confirmation and the enlarged explanation of copy limits. The capture check now tests both endpoints when the same sheet changes height.
- Types, 160 builder unit tests, build, PWA, formatting and 222 browser cases passed. The walkthrough still takes 36 taps. One earlier Chrome replacement-heading failure at 320 and 200% text passed eight repeats and the final run. Cause unconfirmed.

## Movement descriptions

- f6e058b gives all 76 library lifts short cues. Search checks descriptions only if names and aliases miss. At least two distinctive words must match. A description match still offers Keep in draft. Details omit the cue below 620 px height so Remove remains reachable. At 320 with doubled text the cue can require scrolling above the keyboard.
- Round 5 passed 144/144 checks in 32 scenes with 112 stills and 32 films. Reviewed Reverse Pec Deck, ambiguous matches, aliases, blocked lifts and the uncounted belt squat on both engines. Types, 297 builder unit tests, build, eight PWA tests and formatting passed. The walkthrough still takes 36 taps.
- Four position cases failed at 390 after offline reload or reopen. The first visible result is now Cable Curl. Its text gains In day on return. 9db11fa verifies the same item, the expected transition from picked to In day after a restart and the unchanged 1 px limit. The four cases now pass.

## Repetition and moving lifts

- 61324ea shows three or more lifts with the same primary muscle and pattern on a day. It names them and offers a different movement where available. Days containing an unresolved name do not get the note. 9dd8aa6 compares all destinations, pending set changes, direct work, limits, focus and ordering. 5fab435 brings the changed day and Undo into view. At 320 px the message can scroll the list by 2–3 px to reveal Undo.
- Review round 6 passed 52/52 checks in 28 scenes with 80 stills and 24 films. Reviewed the three-press example and swap at 320. The 390 comparison moves Cable Curl from Upper A to Lower A, from 56 to 49 and 46 to 53 minutes respectively. Biceps stay at six direct sets. Upper B already has the lift and cannot be selected.
- 618ae80 waits for the draft to open before checking its day. The WebKit case failed twice in ten before and passed 20/20 after. Types, 318 builder unit tests, build, PWA and formatting passed. The four-day journey took 36 taps. Builder browser suite passed 517, skipped 12 and failed one WebKit profile test during reload. It failed on both broad runs and passed ten isolated repeats. The test left a freshly loaded page while WebKit was reading its offline caches.
- 2471e6f waits for the visible Resume split and startup controls before navigating again. The WebKit stress run went from 23 errors in 144 trials to zero in 144. Both edited cases passed 32 repeats. The related browser run passed 110 with 12 WebKit account skips. No ownership assertions or app code changed.

## Find room

- b4880c8 compares up to four fits and three alternatives that run over. The search tries additions, swaps, moves of up to three lifts and fewer sets. It can miss combinations. Apply anyway allows a stated overrun. Uncounted lifts make the estimate uncertain. Settings stay unchanged. One Undo restores the affected days.
- Round 7 passed 56/56 checks across 24 scenes, 116 stills and 28 films. Reviewed opening, reduced motion, the comparison and Undo at large text. Swapping Dumbbell Lateral Raise for Reverse Pec Deck saves no time. Moving Cable Curl and Triceps Pushdown as well gives 42 and 60 minutes and exchanges three side delt sets for three rear delt sets. At 45 minutes every day the same option flags Lower A as 15 minutes over, Upper B as 11 and Lower B as four.
- Types, 343 builder unit tests, 36 Find room and 192 related browser cases, build, eight PWA checks and formatting passed. The WebKit access probe scrolled the background at 320 px with 200% text. The test now restores that position before Apply and verifies Undo in full.
- fe1df65 shows the custom weight step lost on replacement. Reviewed 1.25 kg → 2.5 kg at 390 and at 320 with doubled text. Apply and Undo restore the expected values. Types, formatting, 410 related unit tests, 38 browser cases, build and PWA passed.
- The two clipped headings were whole after scrolling. The double-tap guard briefly intercepted a 292 × 60 lift and 292 × 56 button. The flagged separator was invisible with identical pixels when removed. See round-7-review. Over 15 taps on the four-day example, median time to results was 46 ms in Chrome, 29 ms in WebKit and 67 ms in Chrome at 4× CPU slowdown. A six-day stress case with 60 distinct lifts reached 249 ms and a 217 ms frame gap in slowed Chrome.
- In progress. Apply the same disclosure to Day swaps and suggestions for repeated movements, then run the full regression, round 8 captures, timing and inset checks.

## Phase 2 review

- f09a45d discloses custom steps in Swap and repeated-movement replacements. Reviewed the 320 px enlarged pending and saved values and the 390 px replacement rows. The affected specs passed 92 cases. Round 8 covered all 236 scenes with 708 stills, 204 films and 684 passing checks. See validation.md for the 8/10 review, six timing misses and device limits.
- The first full run passed 1,014 cases and skipped 66. Two WebKit cases failed and reproduced intermittently. One read the logged set just after reload. The other found finished animations after enabling reduced motion. Some jobs overlapped and engines ran as two single-worker invocations. Investigating both failures, then running all checks sequentially with a single two-worker browser suite. No handoff yet.
- 862453c fixes the reload and reduced-motion tests. Both passed 72 focused cases in total. The sequential rerun passed 1,015 and skipped 66. One WebKit failure exposed Undo behind the sticky time bar in the existing editor. It reproduced in 14 of 30 repeats. Keeping the full visibility check. The remaining work is an isolated editor correction, enlarged-text hit checks and another complete regression.

## Merge and review

- 8bcbc59 corrected the existing editor’s Undo position. Before the merge the new test went from eight failures to eight passes, then passed 80 repeats. The original failure passed 30 WebKit and ten Chrome repeats. The full run was stopped before it finished.
- d06caf9 merged local 3fbf27d into 8bcbc59. Retained the controlled setup steps, history handling, account gate, tap guard and shared modal. 870a34d put the Undo correction in the shared scroll logic because the incoming editor removed its own delayed scroll. d8a1b40 resolves the competing destinations on save after reload. 1c5bc50 and 5128471 use the shared controls and align Restore a backup.
- Reviewed round-9-merge/pairs-320-large.png, pairs-390-entry.png and setup-after-align.png. Larger headings can occupy six lines at 320 px. Save and Cancel remain available. The first setup screen keeps Restore and Build my own together.
- At 5128471 types, 2,337 unit tests, build, eight PWA checks and a focused browser run of 412 passes and four skips passed. Earlier runs caught the wrong landing screen, two answer layout failures and two alignment failures. Ten WebKit failures in an interrupted early run lacked diagnostics and passed on rerun. Find room sweeps exceeded five seconds under load, passed 26/26 alone and now have a 30 s test limit. This was not the full merged suite.
- Review of R1–R13 is underway. The merged account switch puts another owner’s log away, but agreement between the draft owner and the signed-in account alone does not prove ownership of an unclaimed log. Testing that boundary and concurrent saves first. Draft validation, storage recovery and suggestion corrections are in progress. Nested Back, simultaneous errors and stale panels remain before final verification.

## Review fixes in the model and draft store

- R4, 4caf372. Six failures before and nine passes after. Enabling weekdays or adding a day now seeds an integer limit between 20 and 120 minutes. Unscheduled time stays as supplied. Invalid schedules already written by an earlier development build still fail validation.
- R5, 83c45b7. Fourteen failing cases before and 53 related passes after. The account write is retried on the next log check, edit or Retry. The device copy stays until storage succeeds. A newer draft in another window is protected. A conflicting edit kept only in memory can still show the generic unsaved message.
- R6, d34253b. Two failures before and 28 passes after. A reduction must cut sets. Equivalent weeks count once before taking the first four. A temporary probe reported 419 duplicates before and zero after in 1,512 searches. Two probe runs exceeded five seconds.
- R7, a95aa07. Four failures before and 36 passes after. Move and Find room compare each warning with what that day already had.
- R10, 35c4e2b. Three failures before and 18 passes after. The draft keeps an explicit Day N through reorder and reload. The name editor still needs to show that value when reopened.
- R12, 7c25c0b. Five failures before and 36 passes after. Reject whitespace IDs without deleting the draft. Drop unusable weekdays and obsolete exclusions. A removed lift in a workout still waits for a replacement.
- R13, 6590c75. Two failures before and seven passes after. Empty equipment now reads No equipment selected.
- The unit work briefly restored older storage and room sources for failing examples. Results reported here are focused runs. The full suite on the final committed revision is the integration check. Account and activation tests are underway. The UI pass follows.

## Ownership and concurrent saves

- R1, ca53a6f. The merged account switch already put the previous log away. A real shared-browser test on Chrome showed Bob can make and train a split without changing Ann’s local log, history, draft or server copy. Two other real-account cases and five simulated cases in each engine failed before the change. Dismissing the ownership question now blocks taking or replacing the unclaimed plan through the builder. The normal save checks the account, log version and active workout in the IndexedDB transaction. Damaged data uses a separate check. WebKit has no test passkey authenticator.
- R2 and R3, db44f12. Four failures in each engine before the change. Today now explains why a workout took precedence and offers Resume workout. If another tab saved a plan first, the same builder stays mounted and asks about replacing that plan. A cleared plan needs a new decision.
- R11 item 3, 418aac8. Nine failures in each engine before the change. A changed split cancels the old confirmation. Retry checks the reviewed split too. The focused ownership and activation run passed 51 with three skips. Source unit tests passed 1,835. Types, build and PWA passed. No timeouts.
- Reviewed the ownership, active workout, new plan and cleared plan captures in round-10-activation. Enlarging text while the ownership question is already open clips Cancel at 320 px. This is in the UI pass along with R8, R9, reopening a typed name and R11 items 1–2. A separate follow-up checks delayed storage events, explicit sign-out and cleanup after activation.

## Save follow-up

- R1, a68bdd2. A stale window can no longer activate a split after an explicit sign-out. A session ended by the server still allows local access. One failing case before the fix.
- R11 item 3, 875d91f. Eleven failures before the fix. Save reads the stored draft even when the browser has yet to deliver a change event. A new or edited draft that arrives during activation is kept. Accepting a focus gap changes the decision. Scrolling does not.
- R5, e637cb1. Three failures before the fix. Scrolling a carried draft no longer prevents Retry. A different draft in the account gets its own explanation. The two focused unit files passed 103 tests together.
- These checks cover activation. Ordinary edits, Retry and Start over can still race an unseen change. Local storage offers no atomic compare and remove. Keep a window with conflicting unsaved edits open. Remaining work is the UI review followed by the full merged checks.

## Round 11, Week and nested sheets

- R8, 837ad58. Four failures before and four passes after. Header Back, browser Back and Escape return to Worth checking from either kind of lift. Close leaves both sheets.
- R9, cbbb288. Four failures before and four passes after. When the storage warning occupies the footer, Save plan opens a separate explanation with Choose a lift or Add lifts. Retry stays available on Week.
- R10, b86e2bc. Both engines now show a typed Day 5 when its name is reopened. Two failures before and two passes after.
- R11 items 1 and 2, b70eb43 and 1798d9d. Both engines reproduced the missing-day crash and the stale sheet. Both now close the sheet if the day disappears or the other window switches to Week. Restoring the day or leaving Week keeps it closed.
- R1, 3beb9c3. The ownership question uses a Sheet. Two 320 px failures before, four passes after. The 390 px checks already passed. At that revision 400 focused browser checks passed, 200 in each engine. Types, 423 builder unit tests, build, PWA and formatting passed.
- I checked the 320 px WebKit captures at doubled text. The ownership question has both actions and the blocked-save question shows the correction. The explicit day name, equipment summary and 120-minute cap are visible. A simulated long Find room title filled the entire panel, hiding Apply. The next pass checks that against real generated options, along with very long day names and two more nested sheet cases. The full merged suite follows.

## Round 12 and handoff checks

- 50837b7. Ten failures before and ten passes after. Find room generated a triceps option long enough to hide Cancel and Apply on both engines. I compared the 320 px WebKit captures at 200% text. The full title now scrolls in a 383 px reading area, up from 12 px, with both actions visible at the start and end. I also checked the 390 px Chrome detail, the wide unmatched lift, ordering and the focus question. The change stays in builder sheets.
- f0e57e0 and db320b5. Four failures before and four passes after. Settings opened from Worth checking leads back to that list. Ending a repeat in another window closes its preview even if the repeat returns.
- Three focused groups passed 148, 144 and 48 browser checks. Types, 423 builder unit tests, build, PWA and formatting passed. These groups overlap previous rounds. The full merged regression is next. Report its totals against the tested commit in the handoff.
- Start over can leave just 83 px of scrollable text when enlarged while open. All three actions remain reachable. The oversized unmatched lift example has as little as 143 px to scroll because Remove names the day. Older engines without container queries may keep long titles fixed. No physical phone or screen reader checks.
