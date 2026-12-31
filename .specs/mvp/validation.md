# Validation: formline

## Historical baseline, 2026-12-24

Environment: macOS, Node v24.16.0.

| Check | Observed | Result |
|---|---|---|
| `npm test` | 8 files, 348 tests passed | Pass |
| `npm run check` | TypeScript reported no errors | Pass |
| Library count | 68 exercises, 4 unilateral, 14 muscle landmarks | Pass |
| Source comparison | Extracted engine files match Mezo `731d88f`, except the reduced `index.ts` exports | Pass |

These checks cover the extracted logic only. The working app was built later. Passing upstream tests also does not cover the [rollover pitfalls](plan.md#rollover-pitfalls-to-test-first), some of which are intended Mezo behaviour that formline will change.

## Round 4 design verification

[Prototype](../../design/round-4/neon.html) · [Regression checks](../../design/round-4/verify.mjs)

Playwright ran the standalone HTML offline in Chrome and WebKit at 320 × 568, 360 × 740, 390 × 844 and 430 × 932. All eight runs passed. WebKit used the locally installed build 2359 via WEBKIT_EXECUTABLE. These are simulated viewports. A physical phone remains untested.

The checks cover four-, five- and six-week labels, session reordering, load, reps, RIR, logging, rest countdown, discarding edits, saving corrections, completing the exercise, adding a heavier set, finishing early and returning to the plan. They also check that the active set, Add set, Skip and Log controls fit during rest. The demo uses fixed sample data and does not call the app engine.

## Historical acceptance results, 2026-12-24

| Criterion | Result | Reason |
|---|---|---|
| AC-001 | Pass | Aman selected direction C from Neon in round 2 and requested refinement. |
| AC-002 to AC-007 | Untested | Planner, queue and app not built |
| AC-008 | Untested in app | The engine returned 62.5 kg × 8 for this input in a one-off run |
| AC-009 to AC-012 | Untested | Rollover adapter not built. Direct engine use would fail AC-009, AC-010 and AC-012 |
| AC-013, AC-014 | Untested | Offline shell and export not built |

No release approval has been requested or given.

## Implementation checks · 26 December 2026

The 24 December results above describe the prototype and extracted engine only.

- Session queue and integrated block simulations passed 197 checks across four files with `npm test -- src/session.test.ts src/simulation`. The session unit tests isolate progression, while the block, progression and backup simulations use the production modules. Browser coverage is separate.

## Integrated MVP, 26 December 2026

The following results supersede the historical acceptance table. See [the spec](spec.md) for the original checks. Browser tests use the production app in fresh, isolated profiles. The targets are installed Chrome and Playwright WebKit 2359, with touch enabled at 390 × 844. Separate visual spot checks covered 320 × 568 and 390 × 844.

| Criterion | Result | Observation |
|---|---|---|
| AC-001 | Pass | Neon C approved in writing. Round 4 informed setup, planning, logging and review. |
| AC-002 | Pass | Under equal time limits, changing muscle priorities shifted sets. Planner tests cover equipment, exclusions, cut, maintenance and shortfalls. |
| AC-003 | Pass | Setup starts with editable suggestions. The user can review the split and its reasons before accepting. |
| AC-004 | Pass | Edited days and lifts survived reload. Plan revision tests cover stable slots and older sessions. |
| AC-005 | Pass in browsers | Stopped the server before starting the workout, verified that it was unreachable, then reloaded, trained and finished offline. |
| AC-006 | Pass | Entered 70 kg × 12 and 72.5 kg × 11. Both survived reload and reopening the page offline. The target was unchanged. |
| AC-007 | Pass | Advanced the browser clock by ten days. The next workout stayed in place with a reminder to reassess the first set. |
| AC-008 | Pass | Progression tests cover two comparable successes, extra reps, increment size and holds for failed, unknown or deteriorating sets. The discomfort regression covers two days sharing a lift, deload and restart. An older 100 kg result did not reinstate that load after 60 kg was reported. |
| AC-009 | Pass | Simulations count a unilateral pair once. Different left and right counts survive storage and editing. Progression uses the lower count. |
| AC-010 | Pass | Skipped work advances the queue without changing the planned baseline or creating a failed performance. |
| AC-011 | Pass | Recovery attached to the correct past workout. Set offers require approval. Time limits, competing offers, duplicate answers and stale recommendations have tests. |
| AC-012 | Pass | A full block reached a lighter week and a new block. Baseline set counts returned. Simulations cover rescheduling, skips and repeated blocks. |
| AC-013 | Untested on a phone | Browser cold starts with the server off passed. Physical installation and launching from a home-screen icon remain unverified. |
| AC-014 | Pass | A backup restored into a fresh profile and exported identically. Invalid files were rejected. A stale tab could not overwrite a newer logged set during restore. |

### Regression observations

- The three messages for saved plan, new plan and restored workout disappeared on navigation. Their tests now wait for the destination screen and the save.
- A stale setup tab previously could replace a workout in another tab. The new regression failed before the change. All eight backup and conflict cases passed in Chrome and WebKit after the fix.
- Leaving or reloading with 62.5 kg × 9 and one rep in reserve typed now preserves those inputs in the tab. The workout still counts zero sets until Log is pressed.
- The automated checks establish how Formline implements its own rules. They do not establish equivalence with private RP algorithms or validate physiological outcomes.

### Physical check still needed

From an authorized, stable HTTPS location install on the intended phone. Launch once online, then switch to airplane mode. Close and reopen from the icon, log and correct a set with the on-screen keyboard, lock the screen during rest and resume. Finish the workout and reopen History. Check screen reader announcements and large text. Export a backup and restore in a separate profile. Preserve the original profile throughout.

### Local release verification

- `npm run build` completed. The TypeScript check covers the application sources. Vite ignored two library-level React client directives in Lucide.
- `npm test` passed 814 tests in 20 files, including worker tests, storage, block simulations and reference tests.
- `npm run test:pwa` passed. The Chrome release fixtures exercised an open second window, isolated subfolders, an incomplete update, offline launch with stored data and 24 successive update handoffs. These checks cover a prior intermittent stall in Chrome. The worker now serves complete versions at launch without forcing an active workout to reload.
- `WEBKIT_EXECUTABLE="$HOME/Library/Caches/ms-playwright/webkit-2359/pw_run.sh" npx playwright test --workers=3` passed 42 checks, including the offline status warning when service workers are blocked. With the same WebKit setting, `npx playwright test tests/update.spec.ts --workers=2` then passed two additional checks. Total across these runs was 44 browser checks, 22 per browser.
- In the full-app update test, logged 62.5 kg × 10 and downloaded a second app build with a changed script. The original stayed open until closed. With the server off, a new page loaded the updated script and restored the set. The second set at 62.5 kg × 9 survived another reload.
- Ran the Mac launcher with automatic browser opening disabled, starting outside the repository with a minimal PATH. All 18 served files matched the build. The server stopped after verification.
- Verified the ZIP contents against the build, including 17 asset checksums in the service worker. Served the extracted archive under a subdirectory in a fresh, non-incognito Chrome profile. The manifest and installability checks reported zero errors. The setup screen opened in a new page after the server stopped. Chrome disallows installation in an incognito test profile.

### Final QA · integration regressions, 26 December 2026

Chrome reproduced four failures before the fixes. The following checks passed on the production build in both Chrome and WebKit with synthetic data:

- AC-006, AC-014: a temporary IndexedDB read failure now offers retry without inviting replacement. Retry recovered the existing 55 kg × 10 set. A conflicting write in another window no longer produces a “saved” message on Today. At 320 × 568 the save warning, Resume and tabs fit together.
- AC-004, AC-007: a different plan reusing `day-1` no longer links to a previous block’s unrelated workout. The old workout is still in History.
- AC-012: the deload schedule and duration now use the prescription. A five-set bench slot showed three sets in Targets but five in the schedule before the fix. Both now show three. A 15-week block wraps readable week markers at 320 × 568.

Ran `npx playwright test -g 'temporary read failure|stale workout|starting a new plan|full block offers|extended blocks'` (10 passed), then `npx playwright test tests/conflict.spec.ts` (6 passed, overlapping the first run) with the WebKit launcher above.

### Final QA · data integrity and replacement plans

- AC-004, AC-007: after logging the first day of a two-day plan, replacing it through Edit plan → Goals used to mark the first new workout complete. The replacement now opens on day one with 0 of 3 done after reload. The previous log and new active session both exported successfully. Ordinary edits still retain existing IDs.
- AC-014: refusing a conflicting write now covers a cleared database, a replacement log with the same revision and timestamp, and recovery after a different window repaired the data. A newer record format cannot be replaced during recovery. Downloaded the damaged JSON before replacing it and again from Settings after recovery; both copies matched the damaged record, and the restored backup matched the original valid data.
- Pass: `npm run check`, `npm test -- src/storage.test.ts src/storage.lifecycle.test.ts src/simulation-backup.test.ts src/app.test.ts` (119 tests), `npx playwright test tests/backup.spec.ts tests/conflict.spec.ts tests/setup.spec.ts --workers=3` (22 tests across Chrome and WebKit). Inspected the recovery and Settings screens at 320 × 568.

### Final local release · 26 December 2026

Four fresh Opus 5.6 QA passes covered training decisions, planner and session lifecycle, data integrity and mobile workouts. The integrated runs below supersede the earlier local counts. Focused runs are subsets, not extra tests.

| Check | Result |
|---|---|
| `npm test` | Pass: 834 tests across 20 files, including the historical reference suite. |
| `WEBKIT_EXECUTABLE="$HOME/Library/Caches/ms-playwright/webkit-2359/pw_run.sh" npx playwright test --workers=3` | Pass: 76 tests, 38 per browser, without retries. |
| `npm run test:pwa` | Pass: installability, offline startup, multiple windows, isolated folders, 24 successive updates and refusal of an incomplete update. |
| `npm run build` | Pass: TypeScript and production build. Two non-blocking Lucide directive warnings. Prettier checks passed on the QA files. |
| `releases/formline-web.zip` | Pass: all 18 files matched `dist` byte for byte, `index.html` at the root, all 17 cached asset hashes matched `sw.js`. |

- AC-002 to AC-004: tight plans can use days with spare capacity across split boundaries. The editor refreshes warnings after set decisions and block changes. Keeping workouts when leaving a cut updates generated names and guidance without losing a custom name.
- AC-005 to AC-007: rapid repeat taps no longer log a second set or answer a follow-up. Enter closes the input without logging. Corrections, input hit areas, error messages, rest and discomfort advice have phone-size browser coverage. Starting a workout dismisses the plan confirmation.
- AC-008 to AC-012: a heavier failed trial below range no longer raises the target. Added but unperformed optional sets do not count as missed prescriptions. Effort, later-set changes, long gaps and post-discomfort limits have regression coverage. A stop at three reps due to discomfort no longer produces a six-rep target. Newer hard work, soreness or discomfort invalidates a pending set addition.
- AC-013: physical phone installation, the native keyboard, screen lock during rest and real assistive technology remain untested. This was local QA only, not a deployment or a test of real-world training outcomes.

## Programming V2 integration · 26 December 2026

- The original planner reproduced the source and plan fingerprints for 15,120 synthetic profiles. The [ordering experiment](../../research/programming-v2/09-controlled-comparisons.md) compares reorder controls separately from generating a new week.
- The first run of `node research/programming-v2/check-plans.mjs` against the old planner rejected B, C, D, F and G for isolation openers, E for unconfirmed equipment and H for its impossible focus claim. The first integrated run passed the eight cases. These examples describe synthetic lifters.
- `npm test -- src/storage.test.ts src/storage.lifecycle.test.ts` passed 115 checks after adding schedule and equipment validation. The valid profile failed to save before the change. Old backups with no extra fields round-trip unchanged.
- `npm test -- src/app.test.ts` passed 15 checks covering, among other features, duration estimates and comparisons after relevant exercise reordering.
- `tests/v2-plan.spec.ts` passed eight checks across Chrome and WebKit. Restoring a manual curl-first active session preserved its logged sets and order. Schedules and contributing sets displayed separately, reordered exercises retained both logs, and skipped pulldowns explained a held biceps addition.

### V2 planner and integration review

| Check | Observed | Result |
|---|---|---|
| A–H via `node research/programming-v2/check-plans.mjs` | All eight control cases passed. The four-day biceps example keeps 12 direct sets of 57. Mon/Tue/Thu/Fri puts curls after squats and hinges on Tue/Fri. Mon–Thu moves them to Mon/Thu. Two-arm emphasis gives each arm muscle 12 of 63 sets. | Pass |
| Same command with `--matrix` | 15,120 profiles and 58,789 generated days. No isolation opener ahead of an available compound, forbidden pair order, duplicate exercise, unavailable lift or time overrun. Repeat generation gave identical output and left inputs intact. | Pass |
| Same command with `--scheduled` | 588 profiles with unequal limits, the Sunday boundary, limited apparatus, exclusions and single-muscle priorities. Each selected date retained its own time limit. | Pass |
| Single maintenance session | Chest on Mon 20 min and Sun 90 min previously produced a one-day schedule that failed export. The Sunday workout now survives save, restore and regeneration. | Pass |
| Original setup regression | In both Chrome and WebKit, Specialize → Biceps focus with default days and no selected weekdays gave Upper A in the order Barbell Bench Press, Lat Pulldown, Cable Curl. The full-volume option shows the difference before selection. | Pass |
| Edited dates | Moving Wednesday to Tuesday without reordering refreshes current spacing and minutes. The original rationale is available separately. | Pass |
| Workout queue and deload | Regression tests cover untouched vs started weeks, inserted days, the rollover after a new first day is completed last and repeated replacement during a deload. Replacing all workouts after a lighter workout needs confirmation and keeps history. | Pass |
| Repeated earlier-work differences | Consistently logging 5 or 1 of 3 bench sets now allows subsequent pushdowns to progress from matching sessions. A single unusual workout does not set a new routine. | Pass |

### V2 local release · 26 December 2026

| Check | Observed | Result |
|---|---|---|
| `npm run check` and `npm test` | TypeScript clean. 978 checks in 24 files, including the historical engine tests. | Pass |
| `npm run test:pwa` | Chrome install requirements, offline reopening, two windows, separate app folders, 24 update handoffs and rejection of a partial update. | Pass |
| `npx playwright test --workers=3` | Set WEBKIT_EXECUTABLE to local WebKit 2359 and FORMLINE_V1_BUILD to the previous production directory. 104 passed across Chrome and WebKit without retries. Rechecked the strengthened biceps example separately in each browser. | Pass |
| Real V1 → V2 update on loopback | Two completed workouts and a curl-first active session in V1. Updated the worker, stopped the server, reopened offline with the new bundle and compared the entire exported state. Both browsers matched. | Pass |
| `npm run build` | Production build succeeded with two ignored Lucide directives. The previous local release is preserved in releases/formline-v1.zip. | Pass |
| Local release | 18 files in releases/formline-web.zip matched dist. All 17 cached files passed integrity checks. The Mac fetched all 18 matching files via its own Wi-Fi address on port 4174. | Pass |
| Physical device | LAN HTTP allows online testing only. Physical mobile install, airplane mode on a phone, keyboard and real workout performance remain unverified. No external deployment. | Untested |

A matching simulation verifies these rules on the covered inputs. It cannot establish a best possible split, recovery or hypertrophy outcome. The app uses planned order as a proxy for actual sequence.

## V3 focused planner and mobile screens

27 December 2026. Synthetic data only. The [preview](../../research/programming-v3/qa/preview.png), [saved plan](../../research/programming-v3/qa/plan.png) and [workout](../../research/programming-v3/qa/log.png) are from WebKit. On a [small viewport](../../research/programming-v3/qa/log-compact.png) the current set and editor remain visible. Future sets may require scrolling.

| Check | Expected and observed result | Result |
|---|---|---|
| AC-015 | Specialize selected Focused. For the two named priorities, intermediate, full gym, Mon/Tue/Thu/Fri at 60 minutes, the result was Push, Legs, Pull, Shoulders + calves. No curls or overhead shoulder press on Push. Each focus receives 12 sets. | Pass |
| AC-016 | `node research/programming-v3/check.mjs` covered 421 profiles and 1,889 workouts with 3–6 days, varying time, extra priorities, gear and cuts. Checked availability, opening compound when present, order, duplicates, time and backup round trip. 112 profiles fell short on one or more focus targets. Every such plan had a shortfall or availability warning. | Pass |
| AC-017 | A new plan keeps the earlier workout. After reload the matching lift has no ordinary weight by default and uses 60 kg when enabled. New logged weights establish a fresh baseline. Discomfort persists and an invalid history boundary is rejected. | Pass |
| AC-018 | Opening the saved plan expands just the next day. Resetting manual order restores grouped presses. Both phone sizes expose target details and keep discomfort visible. The first run lost WebKit focus after the target dialog closed. Giving its trigger focus before opening fixed both cases. | Pass |
| Regression | `npm run check`, `npm test` (1,006 tests across 25 files), `node research/programming-v2/check-plans.mjs` cases A–H and Prettier checks of the edited application and tests. | Pass |
| Browser | `npx playwright test --workers=3` with WEBKIT_EXECUTABLE and the V1 and V2 builds configured. All 124 checks passed without retries. Both browsers upgraded from both older builds offline with active workout and history intact. | Pass |
| Offline | `npm run test:pwa` passed all eight fixture checks, including 24 further updates and a rejected incomplete release. | Pass |
| Packaging | `npm run build` succeeded. All 18 dist files matched the ZIP and HTTP responses from 192.168.1.60 on port 4174. Verified all 17 service worker integrity entries. SHA-256 of formline-web.zip was `ea24d367f1388f1af6b104ca4ed6b0aef76721bafeeb3f4585ea8c292f19cc0b`. | Pass |
| Physical phone, HTTPS installation, actual gym times and recovery | The LAN check ran from the host computer. WebKit and Chrome tests used mobile viewports. | Untested |

### Example with the two named priorities

- Monday, Push, 57 min. Incline Dumbbell Press × 3, Barbell Bench Press × 3, Pec Deck × 2, Triceps Pushdown × 3, Overhead Cable Triceps Extension × 3, Dumbbell Lateral Raise × 6.
- Tuesday, Legs, 50 min. Back Squat × 3, Romanian Deadlift × 3, Leg Extension × 3, Seated Leg Curl × 2, Standing Calf Raise × 6.
- Thursday, Pull, 44 min. Lat Pulldown × 4, Seated Cable Row × 4, Cable Curl × 6.
- Friday, Shoulders + calves, 31 min. Machine Lateral Raise × 6, Seated Calf Raise × 6.

Counts are working sets. Minutes are estimates. Monday has little room for extra rest. The plan puts the other directly trained muscles on one day each. Both considerations appear in the plan notes.

## V4 readability and workout flow

27 December 2026. Synthetic data only. WebKit captures at 390 × 844: [priorities](../../design/v4/qa/priorities.png), [review](../../design/v4/qa/review.png), [Today](../../design/v4/qa/today.png), [workout](../../design/v4/qa/workout.png), [swap for today](../../design/v4/qa/swap.png) and [summary](../../design/v4/qa/summary.png). At [320 × 568](../../design/v4/qa/workout-compact.png) the logged set, the current set and the whole editor stay visible. Later sets need scrolling.

| Check | Expected and observed result | Result |
|---|---|---|
| Typography and screens | Manrope and Barlow Condensed are bundled locally. Setup, review, Today, plan, history and summary use the Fable direction. The set rows follow the Neon log: logged, editing and pending are distinct, and the row being edited shows the live draft. No horizontal overflow at 320, 390, 768 or 1280 wide. | Pass |
| Workout editor | Weight, reps and reserve are edited directly. Effort buttons, set rows and setup controls are at least 44 px. The Log button states exactly what it records, including uneven sides and bodyweight plus added kilos. | Pass |
| Swap for today | An unlogged lift can be replaced with a same-muscle option that fits the equipment. The swap survives an offline reload, is recorded in history, can be restored, and leaves the saved plan unchanged. | Pass |
| First browser run | 162 of 166. WebKit showed a weight field too narrow in three cases and lost keyboard focus after closing the muscle selector. Both were fixed and the suite rerun in full. | Fixed |
| Regression | `npm run check` clean. `npm test` passed 1,010 tests in 26 files. `node research/programming-v3/check.mjs` covered 421 profiles and 1,889 workouts. `node research/programming-v2/check-plans.mjs` ran cases A–H. Prettier is clean on every file edited for V4. | Pass |
| Browser | `npx playwright test --workers=3` with WEBKIT_EXECUTABLE set to local WebKit 2359 and the V1, V2 and V3 builds configured. All 168 checks passed without retries, 84 per browser. Both browsers upgraded from all three older builds offline with the active workout and history intact. | Pass |
| Offline | `npm run test:pwa` passed all eight fixture checks, including 24 further updates and a rejected incomplete release. | Pass |
| Packaging | `npm run build` succeeded. All 20 dist files match releases/formline-web.zip and the HTTP responses from 192.168.1.60 on port 4174. All 19 service worker integrity entries verified. SHA-256 of formline-web.zip is `97822669e9371d9ce396a85451f71b318da27147e8ffc301ea04e5efd5c8ccaf`. The same archive is kept as formline-v4.zip and V3 as formline-v3.zip. | Pass |
| Physical phone, HTTPS installation, haptics and real gym use | The LAN check ran from the host computer. Browser tests used mobile viewports. | Untested |

## Volume levels (engine)

27 December 2026. Synthetic data only. Revised the same day after an independent review found eleven problems. The setup control is built and checked separately. See the [notes and full numbers](../../research/volume/01-volume-levels.md).

| Check | Expected and observed result | Result |
|---|---|---|
| AC-019 | New plans record lean for beginners and standard for the rest, or the chosen level. Recent sets give the same target at every level. | Pass |
| AC-020 | 672 plans made by the earlier engine kept the same targets and notes when reopened without a level. Save, reload, export and restore keep a level and never add one. Three invalid values were rejected. | Pass |
| AC-021 | The floor held for every target. Back is 10 sets in a lean specialization, up from 8. | Pass |
| AC-022, AC-023 | `node research/volume/check.mjs` covered 2,016 plans. None went over its minutes, day cap or weekly ceiling. Every second raise or curl followed the rule. No push day had two raises. | Pass |
| AC-024 | Every shortfall in the sweep was named with its cause. Suggested minutes matched `extraMinutes`, were enough, and five fewer were not. No plan suggested minutes that could not help. | Pass |
| AC-025 | Accepting every offer for eight weeks stayed inside the range and day cap. A focus uses the higher ceiling, and a cut or full volume elsewhere removes it. The hold names the weekly total. | Pass |
| AC-026 | One week gives nothing. Two to four completed weeks give averages without lighter weeks, weeks under 80% done, skipped sets or single sides. | Pass, engine only |
| AC-027 | 79 leg days in 1,008 focused plans hold arm or shoulder work, down from 416. Every one has the note. | Pass |
| AC-028 | 0 of 1,344 level pairs give a muscle fewer sets at the higher level, down from 439. | Pass |
| AC-029 to AC-031 | Unit tests cover the capped target, the recent training note, and the triceps press with its conditions. | Pass |
| Known cost of AC-028 | Flexible Standard and High now leave 130 muscles each under their minimum in the sweep, up from 0 and 1. They keep Lean's focus-first sets when time is short. The notes name each shortfall. | Accepted, see limits |
| Speed | `volumeOptions` on one Mac, 576 profiles: median 31 ms, worst 480 ms. One profile was over the 400 ms goal: Flexible, six short uneven days, all 14 muscles growing. The owner's cases took 12–43 ms. | Partly met |
| Regression | `npm run check` clean. `npx vitest run` passed 1,607 tests in 45 files. `node research/programming-v3/check.mjs` covered 421 profiles, 234 of them short of a focus target. `check-plans.mjs` passed at its default level. | Pass |
| Browser | First run in Chrome: 107 passed, 2 skipped, 4 failed. Three failures were accounts tests still being written, and one expected advanced lifters to start on high. After the fixes, a clean checkout of `de277d3` passed 196 with 4 skipped in Chrome and WebKit. | Fixed |
| WebKit, production build, offline upgrade, phone speed of `volumeOptions`, real training | Not run for this change. | Untested |

## Accounts and sync

27 December 2026. Local runs on one Mac, with software passkeys in Chrome. See the [contract](../../docs/ACCOUNTS.md) and the [operator's guide](../../docs/DEPLOY.md).

| Check | Expected and observed result | Result |
|---|---|---|
| Joining and signing in | People join by a single-use invite link and a passkey. The first account uses a one-time bootstrap link and becomes the admin. Signing out keeps the training on the device. | Pass |
| Sync | A second device gets the training and later changes. Two devices used offline end in one question, and the log that loses is kept on the device and for 30 days on the server. A restored server never silently replaces newer training. | Pass |
| Other people's data | Training from before an account is only backed up after a yes. Another person on a device with a log or a plan is always asked. | Pass |
| Failures | A busy, broken or unreachable server loses nothing. A session ended by the server is said on every launch until answered. A log that is too big, or an app that needs updating, says so in the notice and in Settings. | Pass |
| Offline app | Nothing under `/api` and no `/healthz` answer passes through the service worker or its caches. V1, V2 and V3 builds upgrade offline in both browsers with the workout and history intact. | Pass |
| Two reviews | An independent security review found two blockers and seven serious problems, and a final review found thirteen more. All were fixed and retested. | Fixed |
| Regression | `npm run check` clean. `npx vitest run` passed 1,658 tests in 47 files, 388 of them the server's. | Pass |
| Browser | `npx playwright test` with local WebKit 2359 and the V1, V2 and V3 builds: 235 passed, 29 skipped, none failed. The skipped ones are passkey flows that only Chrome can run, and screenshot tasks that are off by default. `npm run test:pwa` passed. | Pass |
| Layout | Account screens were checked at 320 and 390 px for overflow and 44 px targets. The first-backup question, the notices and the kept copies were looked at by eye at both widths. | Pass |
| Production image | Not built locally. The workflow builds it, starts it on an empty volume and runs a join, sync and sign-in script against it. | In CI |
| Real passkeys on iPhone and Android, iOS 15 and 16, a real two-phone conflict, Fly volume snapshots and restore | Not run. | Untested |

## Welcome screen and open sign-up

27 December 2026. Local runs on one Mac, with software passkeys in Chrome.

| Check | Expected and observed result | Result |
|---|---|---|
| Welcome gate | On a site with accounts, nobody enters the app before creating an account or signing in. A site without accounts shows no gate. A typed address does not skip it. | Pass |
| Sign-up | Anyone can create an account with a name and a passkey. It is refused before an admin exists, when the admin has switched it off, at 50 accounts, and after 10 new accounts in a day. A sign-up never makes an admin. Invite links still work when it is closed or full. | Pass |
| Never locked out | An unfinished workout, a session ended by the server, an unreachable server, and a device with a log that cannot get an account all open the app, with a notice. A deliberate sign-out returns to the gate, which offers the device's log as a download. | Pass |
| Storage | 50 full accounts take about 569 MB of the 1 GB volume. Deleting accounts frees room for uploads at once. One account's stalled transfer no longer blocks another's. | Pass |
| Rollback | The database stays at schema 3, and the code of `89d4b77` opens a database written by this release. | Pass |
| Independent review | No way was found to become admin, pass a refusal or the cap, or read another account. Two blockers and six further findings were fixed and retested. | Fixed |
| Address limits | On the live site, 13 wrong codes sent with 13 different made-up `Fly-Client-IP` values were refused from the 11th. Fly replaces the header, so the limits cannot be dodged that way. | Pass |
| Regression | `npm run check` clean. `npx vitest run` passed 1,699 tests in 48 files, 429 of them the server's. `npm run test:pwa` passed. | Pass |
| Browser | `npx playwright test` with local WebKit 2359 and the V1, V2 and V3 builds: 253 passed, 43 skipped, none failed. The skipped ones are passkey flows that only Chrome can run, and screenshot tasks that are off by default. | Pass |
| Layout | The welcome, sign-in, closed, full, unsupported browser and backup link states, and the admin switch, are checked at 320 and 390 px for overflow and 44 px targets. | Pass |
| Known limit | A log over 6 MB stops backing up and the app says so. That is about 7 years of typical training, or 4 of the heaviest. | Accepted |
| Real phones, in-app browsers, the on-screen keyboard, memory on the 256 MB machine | Not run. | Untested |

## Swapping an exercise

27 December 2026. Local runs on one Mac. Synthetic data only.

| Check | Expected and observed result | Result |
|---|---|---|
| AC-032 to AC-038 | An exercise can be swapped from Plan, Today and an open workout, for today or from now on. A lasting swap changes every workout that has it and keeps the block week, deload timing, set counts and history. An open workout follows unless sets are logged for that exercise. | Pass |
| Avoiding | "My gym doesn't have" keeps the exercise out of new plans, offers and later swaps. It can be allowed again in Plan, in setup and from the sheet. A new plan keeps the list. | Pass |
| Undo | The message offers Undo for 10 seconds, also in a workout, and restores the plan exactly. | Pass |
| Ranking | `node research/swaps/check.mjs` lists the top three alternatives for every exercise with full equipment and with a home setup. Three wrong orders were fixed. Eleven exercises have no close match with full equipment and fall back to the same muscle. | Pass, gaps listed |
| Saved data | No new saved fields. A swapped plan exports and restores exactly, and older backups load. | Pass |
| Regression | `npm run check` clean. `npx vitest run` passed 1,729 tests. `npm run test:pwa`, `research/programming-v3/check.mjs` (421 plans) and `research/volume/check.mjs` passed. | Pass |
| Browser | `npx playwright test` with local WebKit 2359 and the V1, V2 and V3 builds: 267 passed, 47 skipped, none failed. The sheet, the avoid list and the Undo message are checked at 320 and 390 px for overflow and 44 px targets. | Pass |
| Server memory test | `server/testing/load.test.ts` failed once in four local full runs at 192 MB against its 190 MB limit, while other browser tests ran on the same Mac. The last GitHub run peaked at 161 MB. `fly.toml` now gives the machine 256 MB of swap. | Watch |
| A lasting swap arriving on a second signed-in device, a real phone, a screen reader | Not run. | Untested |


## Speed

28 December 2026. Local runs on one Mac. Synthetic data only.

| Check | Expected and observed result | Result |
|---|---|---|
| Measured gain | `research/performance/results.md`, Chrome at 4× CPU slowdown, medians of 5. Reopening with a 5-year log 712 → 203 ms, with a 1-year log 229 → 148 ms. Logging a set 119 → 83 ms (1 year) and 267 → 133 ms (5 years). Back to Today with a 5-year log 548 → 116 ms. The first visit is not faster. | Pass, below the 10× asked for |
| Same answers | An old-against-new comparison of every changed planner, progression and history function over 25,040 generated profiles and 82,817 log states found no difference in any plan, prescription or volume offer. | Pass |
| Saved data | Same record, same backup and same sync document. 89,100 backup files with one field changed were accepted or refused exactly as before, with the same message. | Pass |
| Appearance | The stylesheet has the same rules in the same order as before, and computed styles matched on every compared screen at 320, 390 and 1024 px. All font subsets are kept. | Pass |
| One script file | Splitting the script was tried and dropped: only the first visit gained (about 0.3 s), and a part that failed to download left a screen Safari could not reopen without a reload. | Decided |
| Review | Two independent reviews found a hang on an absurd imported weight, looser checks on imported numbers, a changed spacing on account screens, dates that went stale after a time zone change, and failures when a part of the script did not load. All fixed and retested. | Fixed |
| Regression | `npm run check` clean. `npx vitest run` passed 1,736 tests. `npm run test:pwa`, `research/programming-v3/check.mjs` (421 plans), `research/volume/check.mjs` and `research/swaps/check.mjs` passed. | Pass |
| Browser | `npx playwright test` with local WebKit 2359 and the V1, V2 and V3 builds: 267 passed, 47 skipped, none failed. | Pass |
| A real phone | Not run. Timings on a real iPhone or Android phone are unknown. | Untested |

## Automatic updates

28 December 2026. Local runs on one Mac. Synthetic data only.

| Check | Expected and observed result | Result |
|---|---|---|
| Finding an update | Checked on return to the app and every 15 minutes on screen. One that finished in the background is still found. A half-deployed one is not offered. | Pass |
| Opening by itself | On return to a resting screen, or after an idle minute, the same screen reopens on the new version. Never during a workout, in setup or with a sheet open. | Pass |
| Asking | The notice stays until answered. Later lasts until the next return. Update now during a workout keeps logged and typed sets. | Pass |
| Safari reloads | WebKit does not tell a worker that a navigation is a reload, so a reload alone kept the old version. The page now asks the new version's worker first. | Fixed |
| Two windows | Neither reloads, and the notice names the other window. After it closes, Update now works. | Pass |
| Layout | The notice covers nothing on Today and in a workout at 320, 390 and 1024 px, with 44 px targets. | Pass |
| An installed app on a real iPhone or Android phone | Not run. | Untested |

## Personalized split

31 December 2026. Local runs on one Mac at merge `9530d43`, one Playwright worker. Synthetic data only.

| Check | Expected and observed result | Result |
|---|---|---|
| PS3 Three starts | `tests/personalized-entry.spec.ts` at 390 × 844 and 320 × 568: on first run and under New plan, Get a personalized split, Start with a template and Build from scratch each open what their label says, with nothing in between. Build from scratch under New plan still offers Copy current plan. | Pass |
| PS1 Someone who has never lifted | Same file and sizes: I’ve never lifted hides the two follow-up questions, and balanced growth reaches the same Review in three steps and saves. `tests/adjust-in-builder.spec.ts`: clearing how long someone has lifted clears what followed it. | Pass |
| PS2 Templates | Same file and sizes: a template picked by hand starts as its named, empty days. A template filled around priorities keeps its days through the steps, shows Use a different split, and saves. | Pass |
| PS2 Split options | `tests/personalized-training.spec.ts` at 320 × 568 and 390 × 844, offline with the server stopped: an advanced lifter specializing on chest compares weeks under Choose a split, the first marked Recommended and each other with its own Instead of sentence naming the recommended week, saves the alternative and starts its first workout on Today, without entering previous volume. | Pass |
| PS2 Saved plan | Same test: the saved plan has the chosen days, the advanced level and chest as a focus, no recent sets, no experience answers anywhere in the stored data, and no Recommended or Instead of sentence in its notes. | Pass |
| PS3 Drafts | `tests/personalized-entry.spec.ts` at both sizes: a waiting draft hides no start. A number of days or a template asks Replace your draft?, Keep draft goes back to that choice, and only Replace draft puts the new one in its place. | Pass |
| PS3 Adjust in builder | `tests/adjust-in-builder.spec.ts` at 390 × 844: the chosen week opens in the builder, and Back closes the week, then returns to the same Review. A draft in progress is named, kept on Keep draft and replaced only on Replace draft. A muscle the builder counts differently is named before it opens. | Pass |
| PS4 First weight | `tests/personalized-training.spec.ts` at both sizes: the estimate is optional, shows a message for each unusable input (a missing number, a weight of 0 or over 999 kg, 0 reps, more than 10 reps), and is never a logged set. | Pass |
| Text at 200% | `tests/first-screen.spec.ts` at 320 × 568: the question, a waiting draft and the first step can be read whole at 200% text. | Pass |
| Review | Two independent reviews (planning logic; screens and state) found 19 issues and an earlier integration review 3. Among them: a comparison sentence saved with the plan; alternatives shown without their reason; a recommendation sentence that could count sets above the target as an advantage, or say the other week fits more when it did not; hidden experience answers still setting the level; I’ve never lifted with a chosen level still planning from zero recent sets; automatic volume reading a leftover schedule; Choose a volume level instead counting as a choice; Optional cut off at 200% text at 320 × 568; a number separated from “sets” at 125% and 150% on Review; a replacement draft that failed to store marking the old one as unsaved; 57 places in the browser specs where Today’s start button was found with a pattern that the new Start with a template button also matched. All fixed and retested. | Fixed |
| Regression | `npm run check` no errors. `CI=1 npx vitest run --project src` passed 2,305 tests in 85 files. `npm run build` and `npm run test:pwa` (offline, updates, no requests outside the app) passed. `prettier --check` clean on every changed file under `src/` and `tests/`. | Pass |
| Server and memory | `CI=1 npx vitest run --project server --project load` passed 582 tests in 13 files, before the merge of `main` and again after it. | Pass |
| Chrome | `npx playwright test --project=chrome --workers=1`: 1,083 passed, 7 skipped, none failed, in 56.6 minutes. | Pass |
| WebKit | WebKit 2359 through `WEBKIT_EXECUTABLE`, `--workers=1`, on `personalized-entry`, `personalized-training`, `adjust-in-builder`, `first-screen`, `builder-starts`, `builder-entry`, `volume-setup`, `v4-setup`, `setup`, `v3-setup`, `v4-journey` and `workout`: 149 passed, 5 skipped, none failed. | Pass |
| `tests/builder-suggestions.spec.ts:995` | Timed out on `page.reload` in 3 of 6 repeated runs under machine load, and in 6 of 6 on `main` in the same conditions. It passed in the full Chrome run. Not caused by this work. | Known, not caused here |
| A real iPhone or Android phone, and the installed app | Not run. | Untested |
| WebKit for the rest of the browser suite | Not run. Only the 12 spec files above ran in WebKit. | Untested |
| Safari 15.4 | Not run. WebKit 2359 is newer. | Untested |
| Whether the suggested volumes and splits suit real people over weeks of training | No training study was run. The rules are the app’s own preferences on top of its existing volume targets. | Untested |
