# Round one, part two: the screens

Six engineers rework the screens at the same time, in one checkout, on the foundation committed as `9cd3ad5`. Read this, then [`direction.md`](./direction.md) (all of it; your screens are specified in section 5, their scorecard rows and probes in section 7) and [`building.md`](./building.md).

## Why

The owner uses Formline every day and is unhappy with it: it does not feel premium or polished; the Start button on Today is too big; whole screens scroll with little on them; there is unnecessary and repeated text everywhere; moving around and choosing things felt cheap. The foundation fixed how controls and navigation feel. This part fixes what is on each screen.

The bar is a first-class native app from a top product team: calm, exact, fast, made for one hand in a gym, every screen something the owner would show off proudly. Be ambitious about quality and strict about restraint: fewer words, clearer hierarchy, one primary action, nothing that moves or repeats without a reason. Premium on the scorecard is 9 out of 10 on every row.

## Who owns what

| Engineer | Screens | Files |
|---|---|---|
| Today | Today in every state, its preview and deload sheets, targets and offers | `src/app/Today.tsx`, `src/app/Targets.tsx`, `src/app/Offers.tsx`, `src/app/Deload.tsx`, Today's rules in `src/app.css` and `src/notes.css` |
| Workout | The workout: logging, rest, set options, stop reasons, the finish sheet | `src/Workout.tsx`, `src/workout/ActiveWorkout.tsx`, `src/workout/SetLog.tsx`, `src/workout/parts.tsx`, `src/workout/drafts.ts`, `src/workout/logic.ts`, `src/workout.css`, `src/workout/set-log.css` |
| Plan | The swap sheet everywhere, Plan, the plan editor | `src/app/SwapSheet.tsx`, `src/workout/swap.ts`, `src/workout/swap.css`, `src/app/Plan.tsx`, `src/setup/PlanEditor.tsx`, `src/setup/order.ts`, Plan's rules in `src/app.css`, the editor's rules in `src/setup.css` |
| Setup | Setup steps 1 to 4, volume, review | `src/Setup.tsx`, `src/setup/Goals.tsx`, `src/setup/WeekFields.tsx`, `src/setup/VolumePicker.tsx`, `src/setup/OtherVolume.tsx`, `src/setup/parts.tsx`, setup's rules in `src/setup.css` |
| History | History, a past session, the summary after a workout, the exercise trend | `src/app/History.tsx`, `src/app/SessionLog.tsx`, `src/app/ExerciseTrend.tsx`, their rules in `src/app.css` |
| Account | Settings, backup, the update notice, welcome, sign up, sign in, join, recover, manage account, people, the sync prompt | `src/app/Settings.tsx`, `src/app/Backup.tsx`, `src/app/UpdateNotice.tsx`, `src/account/**` |

Tests follow the screens: each engineer updates the specs in `tests/` and the unit tests that cover their screens. In specs that cross screens (`tests/v4-journey.spec.ts`, `tests/progression.spec.ts`, `tests/shell.spec.ts`, `tests/controls.spec.ts`) change only the lines about your own screen.

Shared code belongs to nobody this round: `src/ui/**`, `src/base.css`, `src/main.tsx`, `src/App.tsx`, `src/app/data.ts`, `src/app/ui.tsx`, `src/app/Screen.tsx`, `src/app/route.ts`, `src/app/context.ts`, `tests/support/**`, `design/v6/tools/**`. If you truly need a change there, make the smallest one that keeps every other use working, and name it in your report.

In a stylesheet shared with other screens, change only your screens' rules. Re-read a shared file immediately before each edit. Never rewrite or reformat a whole shared file: run Prettier with `--write` only on files that are wholly yours and use `--check` on the rest.

No git state changes (no commit, stash, checkout, restore). No `fly`, no `gh`. No new npm dependencies.

## What must not change

What the app does and what it saves: plans, targets, progression, the swap default, sync, backups, the account gate, offline use, the update rules. Layout and wording are yours; behaviour is not. Where the direction's wording would need a fact the app does not have, keep the truthful version and say so in your report.

## Verify by looking, then iterate

As `building.md` describes. Capture your screens and interactions at 390×844 and 320×568 in Chrome (CPU slowed 4×) and WebKit (`WEBKIT_EXECUTABLE="$HOME/Library/Caches/ms-playwright/webkit-2359/pw_run.sh"`). Open the images. Judge them against the direction and against your own taste. Fix and capture again. Keep going until you would hand each screen to the owner without excuses; a screen that merely matches the checklist but still looks ordinary is not done. Compare with the `baseline` capture so you can show the difference.

Save before and after images and numbers under `/private/tmp/claude-502/-Users-AB--t3-scratch-2026-12-24-what-is-a-software-factory-2e8f905a/a4efd89d-436f-45bb-bbf0-f1a0ff56e945/scratchpad/ui-review/round-1/<your screens>/`.

## Checks before you report

- `npm run check`
- the vitest files for what you touched
- the Playwright specs for your screens, in Chrome and WebKit, updated where wording or structure changed without weakening what they assert (the suite checks overflow and 44 px targets at 320 and 390)
- `npx prettier --check` on your files

Six engineers share this machine. Run only your own specs and scenes, never the whole suite. Failures caused by someone else's edits in flight: list them and leave them.

## Report

For each screen: what changed (file and line), the words you cut, before and after image paths, and your score for each of your scorecard rows with the reason for every point not awarded. Then test results, any change to shared code, and what you could not verify.
