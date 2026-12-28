# Round two: from 6.0 to 9.0

Round one was scored by the design reviewer at **6.02 out of 10** (it was 4.86). The review is [`round-1/review.md`](./round-1/review.md). Read all of it before you start: the verdict on the owner's five complaints, your rows in both tables, the ranked work, and the regressions. Its image links are absolute paths you can open.

The owner's bar has not moved: a first-class native app from a top product team, something they would show off proudly. The reviewer's answer to "does it feel premium" is still **no**. Round two exists to change that answer.

## What the score is telling us

Two different things are holding rows down, and they need different work.

1. **Real faults** the reviewer could see: thirteen ranked items and three polish items. These are yours to fix, by screen, in the table below.
2. **Missing evidence.** Most rows have C, D and E capped at 1 because nobody showed a timing series, an interrupted or reversed transition, an edge state, or an access check. A row cannot pass 7 without that evidence, however good the screen is. One engineer is building a gate runner that produces this evidence for every row (section 7 of [`direction.md`](./direction.md), steps 3 to 6). Your part: make the behaviour true (reversal, interruption, rapid repeat, reduced motion, 200% text, focus return, 44 px hits at corners) so that the runner finds it passing, and tell that engineer what states your screens need covering.

Where the reviewer says the direction itself was wrong (the travelling outline on the set list, the terse swap wording, the fade on sheet exit, the floating Undo), follow the review, not the direction.

## Who owns what

Screen ownership is the same as round one ([`round-1-screens.md`](./round-1-screens.md)), with two additions: a shell engineer who owns the shared surfaces, and an evidence engineer who owns the tools.

| Engineer | Review items | Extra ownership this round |
|---|---|---|
| Today | 9; the Today half of 3 and 6; rows S06, S07, I21 | |
| Workout | 1, 4; the Finish half of 5; polish "Target details"; rows S08–S10, I09, I17, I18, I23 | |
| Plan | 2, 3 on Plan and the editor, the Swap half of 5, the Discard part of 11, polish "Editor at rest"; rows S12, S16, S17, I10, I20, I22 | |
| Setup | 7, 8; rows S01–S05, I04, I07, I11–I15 | `src/ui/Slider.tsx`, `src/ui/slider.css`, and the chip and weekday rules in `src/ui/controls.css` |
| History | 12; the Summary half of 5 (Summary's first draw is part of the finish stall); polish "Summary at 320"; rows S11, S13–S15, I03, I08 | |
| Account | 10, the account part of 11; rows S18–S26, I16, I24, I25 | |
| Shell | 6, the shared part of 3, 13 for buttons, tabs, Back, sheets and dialogs; rows I01, I02, I03, I05, I06, I19 | `src/ui/Modal.tsx`, `modal.css`, `Sheet.tsx`, `Dialog.tsx`, `Toast.tsx`, `press.ts`, `press.css`, `Shell.tsx`, `shell.css`, `pane.ts`, `focus.ts`, `motion.ts`, `src/app/route.ts`, `src/app/Screen.tsx`, `src/app/ui.tsx`, [`building.md`](./building.md) |
| Evidence | the gate runner and the missing scenes; "Evidence still required" in the review | `design/v6/tools/**` |

### Two things that cross boundaries

- **Undo beside the change (item 3).** The floating strip is being replaced by a status line with Undo at the changed row. The shell engineer provides the component and documents it under "Inline status" in `building.md` as their first job. Screen engineers: do your other items first, then read that section and place it. If it is not there when you need it, build your screen's version to the same description in the review and say so in your report.
- **Sheets (item 6).** The shell engineer makes the sheet opaque through exit and keeps one top edge and Back position through nested sheets. Screen engineers: if your sheet content fights that (a preview that changes height into Swap), fix the content side and tell the shell engineer what you need.

Everything else in round one's rules stands: one checkout, re-read a shared file before each edit, change only your own rules in a shared stylesheet, Prettier `--write` only on files that are wholly yours, no git state changes, no `fly`, no `gh`, no new dependencies, and behaviour and saved data do not change. Push notifications were added alongside round one (`src/push/**`, a Notifications section in Settings, handlers at the end of `pwa/sw.js`, `server/push*.ts`); leave them alone.

## Verify by looking, then by measuring

As before: capture, open the images, judge them against the review and your own taste, fix, capture again. Nine engineers share this machine, so:

- Use your own Playwright `--output` folder.
- Timings taken while others are running are noise. Use them to find a problem, not to prove its absence. The evidence engineer's runner does the sign-off on a quiet machine afterwards.
- Old builds for the upgrade tests: `FORMLINE_V1_BUILD`, `FORMLINE_V2_BUILD`, `FORMLINE_V3_BUILD` = `/Users/AB/.t3/scratch/2026-12-24-what-is-a-software-factory-2e8f905a/formline-work/builds/v1`, `v2`, `v3`.
- Captures of the old build and of round one, to compare against: `/Users/AB/.t3/scratch/2026-12-24-what-is-a-software-factory-2e8f905a/formline-work/ui-review/look/baseline/` and `.../look/round-1/`.
- Keep your evidence under `/Users/AB/.t3/scratch/2026-12-24-what-is-a-software-factory-2e8f905a/formline-work/ui-review/round-2/<your screens>/`.

## Checks before you report

`npm run check`; the vitest files for what you touched; your Playwright specs in Chrome and WebKit (`WEBKIT_EXECUTABLE="$HOME/Library/Caches/ms-playwright/webkit-2359/pw_run.sh"`); `npx prettier --check` on your files.

## Report

For each review item you own: what you found, what you changed (file and line), and the before and after images. Then, for each of your rows, the five letters you now expect and what evidence would prove each 2. Then test results, changes to shared code, anything you disagree with in the review and why, and what you could not verify. Be as hard on your own work as the reviewer was: round one's self-scores of 9 came back as 6 and 7.
