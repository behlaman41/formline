# Split builder checks

Run `npx playwright test tests/builder-journey.spec.ts tests/builder-draft.spec.ts tests/builder-edit.spec.ts --workers=3` with Chromium and WebKit installed. Run `npx vitest run src/builder` for local rules and progression. See the [build log](build-log.md) for revisions, regressions and review notes.

- **Pass** — Build the proposed four days within 36 taps. 36 taps at both widths. 22 lift entries, 67 sets and about 207 minutes. The fourth Romanian deadlift set takes hamstrings to 13.
- **Pass** — Edit a copy without changing its source. The second pair keeps its own prescriptions and order. Undo restores the earlier draft.
- **Pass** — Interrupt the draft or lose storage. Offline reopen restores the draft. Failed activation retains the previous block. Cancel keeps both. Retry is covered separately.
- **Pass** — Keep unresolved lifts out of training. They add no time or sets and prevent activation until replaced or removed.
- **Pass** — Activate an ordinary plan. The first targets and following week agree with the equivalent edited plan. Swap and backup restore work. Replacing a block keeps History.
- **Pass in Chromium** — Restore a different log before claiming an account. The old draft stays on the device. The regression failed before df130c5 and passed after it in Chromium. WebKit passkey tests were skipped.
- **Untested** — Train one-handed, relaunch in airplane mode and use the native keyboard on installed iOS and Android. No physical phones available.

## Phase 1 regression at 56a1978

- `npm run check` passed. `npx vitest run` passed 2,085 tests in 68 files.
- `node research/programming-v3/check.mjs` covered 421 plans and 1,889 workouts. `node research/volume/check.mjs` covered 2,016 plans. `node research/swaps/check.mjs` passed with the existing library gaps of 20 without a close match and 10 without any alternative.
- `npm run build` produced one 810.29 kB script (263.16 kB gzip) and an 80.13 kB planner worker. The app crossed the 500 kB warning threshold. The build ignored two lucide-react client directives. `npm run test:pwa` passed 8 of 8.
- `npx playwright test --workers=3` with WEBKIT_EXECUTABLE and FORMLINE_V1_BUILD through FORMLINE_V3_BUILD set passed 389 in Chrome and 333 in WebKit, with no failures or retries. The 66 skips cover 54 WebKit passkey cases (12 for builder profiles), two Chrome-only interactions and ten optional screenshots. The 454 passes and 54 skips outside builder specs match the base. The earlier WebKit storage Retry failure also passed ten focused repetitions. Its cause remains unknown.
- The four-day journey used 36 taps, zero keystrokes and zero drags in each browser at each size. Scrolling preceded one tap at 390 and seven at 320.
- `npx prettier --check` passed for changed code and tests. It reported pre-existing formatting in ROADMAP.md and the MVP plan, spec and tasks at this revision.

## Phase 1 candidate at ffa9563

Types passed, 2,085 unit tests passed, all three research sweeps returned the same results as above and all eight PWA checks passed. The production build emitted one 811.35 kB app script (263.51 kB gzip) and an 80.13 kB worker. The size and lucide-react warnings remain. The missing final newline in this file was the only new formatting finding.

The first complete two-worker run of 900 cases passed 443 in Chrome and 389 in WebKit. Five Chrome and 61 WebKit cases were skipped. Two Chrome cases failed during repeated removals in the existing editor at 320 px.

- `builder-entry.spec.ts` — New plan offers the draft, and every answer can be hit, at 200% text. Passed ten focused repeats.
- `v4-editor.spec.ts` — uneven sides stay readable. Failed one of ten focused repeats, and one of 60 at the original base `b943ffe`.

Both failed at Remove on Seated Leg Curl. The missed taps landed 65–66 ms after the previous removal. The older editor schedules scrolling to the Undo message after 60 ms. The coincident timing suggests a race but the first traces did not establish the cause.

## Phase 1 verified at beab18a

The editor race reproduced five times in 60 attempts. Expanding the next row pushed the previous Undo out of view. The editor then scrolled 22 px just 0.4–1.4 ms before the click. The test helper keeps Undo in view after expansion and verifies each removed lift's message. No app code changed. Both affected cases passed 30 repetitions each in each browser, 120 in total.

- **Full run** — `npx playwright test --workers=2` with both engines and the three old builds passed 445 in Chrome and 389 in WebKit. Five Chrome and 61 WebKit skips, zero failures. The skips include 54 WebKit passkey checks, two Chrome-only interactions and ten optional screenshot tasks.
- **Static** — `npm run check`, `git diff --check b943ffe` and Prettier on all 66 changed files passed. The tested app source is identical to ffa9563.
- **Effort** — 36 taps at both sizes in both engines. One follows scrolling at 390 px, seven at 320 px. No typing or dragging. The short journey takes 15 taps.

### Builder review

Provisional **8/10** for the builder journey. This covers three full rounds of 128 scenes each, plus focused recaptures. It is separate from the full app scorecard. Round 3 has 376 stills, 116 films and 488 passing scene checks. Evidence folders are relative to the local builder-review folder.

- **Intent 2/2.** The journey reaches the expected day, totals and first workout in 36 taps. The entry and replacement cases confirm what changes and when.
- **Hierarchy and state 2/2.** The Week sheet keeps the day, direct and additional work distinct. The trouble sheets keep the error and next action together. See round-3/sheets/390-4-week-1.png and 320-5-trouble.png.
- **Continuity 2/2.** The moving day stays visible, Undo restores the previous position and the tracked controls stayed fixed. See round-3/films/remove-undo.png and round-2-corrections/probe. The card border can trail the last restored row during motion. Its contents remain whole.
- **Response 1/2.** In round-3-response/index.md all 92 interrupted editor runs ended on the last lift. No lost input. Worst contact and release p95 were 49.7 and 49.6 ms in Chrome at 4× CPU slowdown, 40 and 39 ms in WebKit. Six of 53 WebKit series exceeded the frame budget, including editor open and close, reorder, Undo and a rapid toggle burst. Worst gap 39 ms. Chrome missed a frame in 1 of 906 runs and WebKit in 18 of 906. These are event and animation-frame proxies on a shared machine. WebKit holds used a mouse.
- **Access and recovery 1/2.** All seven inset screens per engine kept controls inside 47–810 px. Doubled text, real hit corners, Undo, failed storage and Back are covered. A caught second tap can leave focus on the body. At 320 px with doubled text and simulated keyboard, results need scrolling. Installed phones, native keyboards, screen readers, physical insets, Safari 15 and airplane-mode relaunch remain untested. Outside the builder, Plan Swap buttons measured 28–34 px wide in WebKit and Today's multiplication sign measured 4.23:1.

### Phase 1 history

Local commits following b943ffe through the passing rerun, oldest first. The handoff itself follows this list.

```text
5deee5a Record split builder milestones and acceptance criteria
3404ac9 Add the draft model for hand-built splits
c8a5ba6 Test the hand-built week from draft to the end of its block
4d6f314 Work out what a lift change does to a day and how to undo it
95df391 Add the facts and observations for a hand-built week
886eb1d Keep one split in progress per person on this device
32f4c6e Open the split builder from setup and New plan
078eb6f Add the lift list and shell of the split builder
c794ae8 Edit one lift of a draft with its cost in view and a way back
2b87264 Show a day in training order and reorder it in three taps
2b4b7bc Track split activation review and remaining integration checks
b5da529 Record measured Day walkthrough and resume review
e0c5f62 Fit the builder shell to small screens and large text
f9ab866 Add training settings for a hand-built split
66b1d4a Show the whole split with its days, totals and one save
372b195 Keep the place, the keyboard and the query while picking lifts
99da692 Add a capture tool for every builder screen
94dd852 Record integrated checks and first picker review
e18b37d Film a real interruption and wait for targets to rest
b2fd470 Build the proposal's four-day week in a browser and count the taps
1354197 Test that a split survives interruptions, failures and Cancel
e1b53b5 Test the lift list, day edits, Undo and large text of the split builder
1b63cf8 Check that Day, Week and Search reopen where they were left
411610e Record Week and first-round visual review findings
0256bf9 Record failing offline position cases before fixes
e93b98a Test the short build, starting weights and a first save that fails
e219bde Check that a sheet does not overshoot its resting place
3cb11fe Consolidate builder evidence and record browser journey counts
5c742b2 Record sheet and reorder frame defects from completed first review
51daee8 Let a Page go back inside its own screen and carry an action on its title
80617e6 Keep the place in Week, tie what is kept to its draft and scale its header
c764ab2 Test starting weights, the place, dismissals and large text in Week
d7187cc Record Week recovery results and expanded view cases
489e9e4 Store where each builder list was left
b5642cd Note local draft storage dependency is committed
dfd1856 Test that each person on a shared device keeps their own split draft
318bd40 Block builder sign-off on anonymous draft ownership
6c3b539 Leave Today clear after a split replaces the plan
4143727 Let only Replace draft stand out in Start over
2a88244 Check that every way into the builder can be reached and backed out of
926c3e4 Record entry reachability and dialog focus verification
b8600bb Keep a sheet from scrolling past its place in WebKit
2decaad Keep a lift in front while it moves past another
ae1c891 Let the title of a sheet grow with larger text
b9da845 Record WebKit and reorder film review
fc252c6 Keep every lift still between days and reopen lists where they were
701ce42 Keep what was put away and unfolded in Week with its draft
831ba79 Check that Week resumes inside Also trained with kept notices away
c4e7a12 Record stable day changes and expanded Week recovery
3254faa Carry a split draft only when its own log is claimed
ad5208e Record verified claim paths and remaining restore case
9e0785b Keep empty Search in place after a reload with larger text
dddbb3d Record enlarged Search regression and recovery evidence
df130c5 Keep a split draft from whoever restores their own log
5dbc554 Move a lift with transform alone and keep it in front
56a1978 Test rapid taps with motion really on
a440fcd Measure how the split builder answers without filming it
bf13e7c Record privacy regression and transform review
a1abb5e Document how to try the split and reproduce its acceptance checks
21e9568 Record the phase one full suite and final tap counts
c74ca82 Keep Save plan above the home indicator
004dcf9 Keep split builder evidence together and leave shared planning files unchanged
3663c78 Test double taps, the system's Back and Undo in the split builder
4d74499 Explain shared screen changes and record pending return checks
98e1ab8 Check hit areas, contrast and growing text across the split builder
d13a554 Track the new access checks before their first browser run
ab4605a Record three visible defects missed by round two automation
e16e42b Keep a day in front while it passes others
344774e Show the whole focus ring on the shortcuts above the lifts
62936f5 Keep the last lift whole while its card closes up
2f79b5c Track visual fixes and long-day verification
48c58af Measure the access checks by what is really drawn
4ed9dfb Size a day's paper by its card, not by a fixed length
784d67f Record passing phone insets and new access and navigation defects
30f9fde Stop a second tap on Save plan and undo the scroll of an Undo
cbb0a39 Give enlarged words in the builder the room they need
3c82d6e Measure a day's paper by the card itself
d1a33cd Document shared tap and Undo changes and enlarged text fixes
c5948f4 Keep a day's paper in older Safari and shorten the avoid search
4c2e764 Record older Safari fallback and settings checks awaiting verification
54ff040 Test a double tap on the focus question and Undo after a scroll
0bba76c Record double-tap, Back and scroll recovery verification
eea3d2a Bring a removed day back without pushing the others down
ffa9563 Let a dose for one side at a time wrap in large text
51d3d0c Record corrected motion and enlarged text review on both engines
5d6f298 Record third visual review and the two legacy editor test failures
beab18a Keep the last Undo in view before removing the next lift in tests
```
