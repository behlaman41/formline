# Formline · Round zero

> **About this record.** The screenshots it links to are not in the repository because of their size. [`capture.cjs`](capture.cjs) made them from commit `bd89405`. The measurements beside this file are complete.

**Verdict — 5.0/10.** Frozen build `bd89405`, 27 December 2026. This feels like a capable training tool with uneven editing. The best moment is entering a set. Large, distinct figures sit over the thumb controls and the action echoes exactly what will be recorded. The weakest moment is deciding what to do. On Today, a five-exercise workout gets a headline, three figures, two progress systems, four day tiles, another title and another duration before the first lift. In the smaller viewport the third lift is cut through. Selecting another day changes the list but leaves Start attached to the original workout.

A paid logger should let someone check a lift between sets in a second, understand what a tap will change and put the phone down without wondering whether they lost anything. Formline gets the mechanics of logging closer than the surrounding screens. Keep the moss and paper palette, the numbered line, the compact figures and the direct route to Log. Spend the first round on these five changes.

1. **Give Today its space back.** Use a 48 px Start button, one line for week and deload, no repeated lineup heading, and an 8 px bottom inset inside the scroller. A normal five-lift day should fit a tall phone.
2. **Make scope unambiguous.** A preview must look temporary. A swap must never silently opt the lifter into avoiding an exercise. Keep the day and effect visible at the point of action.
3. **Protect the live workout.** Keep the lift identifiable during rest. Put optional recovery behind a compact row. Make saving for later as easy to find as ending early.
4. **Write each fact once.** Distinguish time available from time required, explain an optional seventh rep once and compress identical set histories. Keep warnings and training rationale available.
5. **Make selection and feedback unmistakable.** Strengthen the active tab, fix narrow weekday targets and give messages a predictable place that leaves controls accessible.

**Start the comparison** with [Today](screens/today-390.png), [simulated insets](screens/today-insets-390.png), [short phone](screens/today-320.png), [rest](screens/workout-rest-320.png) and [permanent swap](screens/swap-permanent-320.png). All image names below are relative to [screens](screens/). [Full index](screens.md) pairs the two widths. All source references are relative to the frozen app. S means local copy or styling, M spans components or states, L changes a flow or its scroll/focus model. Risk describes what to test after the change.

## Findings in priority order

### 1. Today spends its height before the lifts · M · high regression risk

[Fresh](screens/today-fresh-390.png), [logged](screens/today-390.png), [bottom](screens/today-end-390.png), [small](screens/today-320.png). At 390 the first exercise starts at y=371. At 320 it starts at y=312 in a 443 px pane. The third row is cut off before its supporting text. This makes a normal day's work look longer than it is. “Last Upper” and “Deload” have the same 52 px prominence as an actual lift.

**Change** the 44 px title to 34/39, the eyebrow margin to 16 and the gap under facts to 8. Combine “Week 4 of 5” and “Deload after week 4” into one 44–48 px disclosure, with the existing timing sheet. Keep the week selector, drop its separate “This week” row and move completion count into the week line or the accessible name. Put the lineup directly beneath the tiles with a 12 px gap. Keep 50 px exercise rows, two lines for long names and a 44 px last-session link. Move the current-day duration out of the section heading. At 320, compact the day selector to a single 44–48 px disclosure with day name and progress if full names need three lines. Never clip lists or require everything to fit when a day is long. **Files** `src/app/Today.tsx` Cadence, Week, Lineup, DeloadRow and `src/app.css` 494–702, 786–883. **Test** 2–6 days, scheduled and unscheduled, long names, open rows, deload, active workout and offers. Preserve the accessible count and every day action.

### 2. Start and its surrounding shelf dominate the bottom · S · medium

[Start](screens/today-390.png), [Resume](screens/today-resume-320.png), [summary](screens/summary-390.png). Start occupies 350 × 60 or 292 × 52. It sits alone in 84 or 68 px of permanent space, then comes a full tab row. The shape and size give a one-time navigation action the same urgency as logging every set. **Change** only `.fl-today .fl-footer` to 6 px vertical padding, its primary to min-height 48, radius 14, 16/20 semibold, existing horizontal gutters. Keep full width and allow wrapping. This recovers 24 px at 390 and 8 at 320. Consider the same treatment for Done after measuring it separately. **Files** `src/app.css` 298–330, 396–411, 1819–1830 and `src/app/Screen.tsx` 24–40. **Test** Start, Resume and next block above the home indicator. The generic primary also styles confirmations. Leave Log set independently sized.

### 3. A permanent swap also excludes the previous lift by default · M · high

[Initial state](screens/swap-plan-320.png), [off](screens/swap-avoid-off-320.png), [result](screens/plan-avoid-390.png). “My gym doesn’t have Barbell Bench Press” is already on. A user picking a substitute for variety has made a second, lasting decision by pressing “Use”. The toast names the replacement only. The permanent workout sheet leaves only about 311 px for scope, explanation and choices at 320. **Change** to an initially off “Exclude Barbell Bench Press from future suggestions” switch. Keep affected days adjacent to it. Use a uniform row with a 52 px minimum, allow it to grow when the name wraps, and show “Today only” or “Update plan” at the point of selection. Reserve the dark treatment for a chosen scope, not the first candidate. Include any exclusion in the Undo confirmation. **Files** `src/app/SwapSheet.tsx` 108–160, 166–240, `src/plan-swap.ts` 133–167, `src/workout/swap.css` 301–414. **Test** both scopes, already logged sets, multiple days, undo, persistence and re-allow. This is a product default change.

### 4. A day tile looks like a selection but Start acts on a different day · M · high

[Preview](screens/today-preview-390.png), [short preview](screens/today-preview-320.png). Day 2 has the strong selected border. “Lower + arms” and its targets appear above “Start Upper”. A small dot on Day 1 has to explain the difference. **Change** upcoming tiles to open a read-only sheet titled “Preview · Lower + arms”, with a Close action and one conditional note. Leave Today’s order intact. Completed tiles should continue opening the log. An inline alternative must explicitly label the preview and provide “Back to Upper”. **Files** `src/app/Today.tsx` Week, Lineup and NextWorkout, `src/app.css` 643–704. **Test** focus return to the tile, back navigation and Resume while previewing. Never silently reorder workouts.

### 5. Rest and optional recovery push the exercise name off the short phone · L · high

[Before](screens/workout-set-editor-320.png), [after logging](screens/workout-rest-320.png), [after swap](screens/workout-swap-toast-320.png), [larger phone](screens/workout-rest-390.png). The 320 editor grows from 267 to 320 px of client height. The upper pane falls from 242 to 189 px and scrolls about 92 px to keep set 2 in view. The only stable identity is “Upper / Exercise 1 of 5”. The recovery question stays visible when the lift name disappears. After a swap, the 81 px toast reserves 93 px of top padding but the pane has already scrolled 79 px. The title and target disappear beneath the notification.

**Change** keep the exercise name in the nav when its heading scrolls away, with “1/5” and a disclosure indicator. Use a single 44 px “Chest recovery” row until expanded, or move the optional prompt to the first rest when space permits. Keep active-set data, Undo and the timer together. Keep 44 px timer and choice targets. Reclaim space from “Editing”, “Pending” and repeated last-set lines. **Files** `src/Workout.tsx` 160–201, 489–620, 730–869, `src/workout.css` 195–213, 450–537, 1205–1321, `src/workout/ActiveWorkout.tsx`, `src/workout/set-log.css`. **Test** logged-set edits, rest expiry, skip and double-tap protection, unequal sides, feedback and live region announcements. A change in height must never move Log under a second tap.

### 6. Ending early is easier than saving a workout for later · M · high

[First view](screens/workout-finish-early-320.png), [scrolled](screens/workout-finish-early-end-320.png), [discard](screens/today-discard-320.png), [restore](screens/settings-restore-320.png). “Save it for later instead” lies below a list in a 284 px scroller. “Finish and skip the rest” stays pinned in solid green. The same positive color confirms deleting a workout or replacing the log. Cancel sits next to a two-line destructive action. **Change** lead with “1 of 19 logged · 18 will be skipped”. Put “Save for later” before the unfinished list, visible on entry. Group the list under “18 remaining sets”. Keep a 48 px Keep training action and an explicit “Finish and skip 18 sets” confirmation. Use destructive styling with AA contrast for actual deletion and replacement. Stack when labels wrap. **Files** `src/Workout.tsx` 1190–1245, `src/workout.css` dialog footer, `src/App.tsx` 506–537, `src/app/Today.tsx` discard. **Test** no implicit finish on dismiss, Escape, return focus and restore scope, with and without an active log.

### 7. Setup presents a recommendation that appears to contradict the time limit · M · medium

[Volume](screens/setup-volume-levels-390.png), [warning](screens/setup-volume-320.png), [review](screens/setup-review-390.png). The recommended Standard card shows 82 sets, 59–60 min and “Needs +5 min”. The accepted plan has 81 sets. These are full demand and achievable work mixed together. The explanation is far down a 1,389 px page in a 435 px pane at 320. A pinned Build button lets the choice pass unseen. **Change** use “81 of 82 sets fit · 59–60 min” on Standard, followed by a single expandable “Add 5 min for the last calf set”. Show achievable numbers for every option, explain the full goal once. Put the current level and trade-off above Build when offscreen. Reduce the station inventory to a count and a check action. **Files** `src/setup/Goals.tsx` 888–1050, `src/setup/VolumePicker.tsx`, `src/setup/volume.ts` 158–223, `src/setup.css` 832–998. **Test** no fitting level, per-day time, logged volume and changed equipment. Preserve the ability to accept a shortfall.

### 8. Explanations repeat prescriptions and contradict each other · M · medium

[First row](screens/today-first-row-390.png), [returning](screens/today-row-390.png), [details](screens/workout-target-320.png), [summary](screens/summary-320.png). Opening Bench adds roughly 276 px at 390. The same set is printed four times. The app says both “Today sets your baseline” and “Two complete sessions set your baseline.” “Try 7” competes with 4 × 6 without saying which set. The post-workout headline about a lighter week discusses only one lift. **Change** lead with the prescription, then one condition (“Set 1 only · 7 if you have 2 reps left”). Summarize identical prior sets once. Put evidence and exceptions under Why. Separate the next actual session from the next occurrence of this lift. **Files** `src/app/Targets.tsx`, `src/Workout.tsx` 578–584, 1137–1177, `src/app/SessionLog.tsx` 263–360, `src/progression.ts` 421, 530, 828 and `src/notes.tsx`. **Test** partial, unequal and skipped sets. Preserve discomfort limits, optional effort, new comparison boundaries and the original numbers. Avoid truncating generated prose by sentence count.

### 9. Plan and editor disagree on warnings and imply a schedule that was never set · M · medium

[Plan](screens/plan-390.png), [review](screens/plan-editor-320.png), [editor notes](screens/plan-editor-notes-390.png), [Plan notes](screens/plan-notes-390.png). The plan has two notes. The editor has six because it adds four “is tight” messages to the same warnings. The editor shows Mon/Tue/Thu/Fri and a rest day while Plan shows numbers. “Example week” appears below the schedule, offscreen. **Change** use Day 1–4 everywhere until weekdays are chosen, or label the grid “Example week” at its top. Use one note per actionable issue, one weekly time warning, and row-level “At limit” or “1 min left” only where useful. Use amber for genuine overruns or missing work. Put “Change” beside an explicit label or replace with “Edit time” and “Edit volume”. **Files** `src/app/Plan.tsx` 184–279, `src/setup/PlanEditor.tsx` 300–311, 435–477, 490–696, `src/planning/explain.ts`. **Test** still surface exercise-specific constraints, day reorder and actual weekday changes.

### 10. Selection is too subtle and some controls are too narrow · M · medium

[Tabs](screens/today-production-390.png), [weekdays](screens/setup-weekdays-320.png), [segments](screens/history-320.png), [volume](screens/setup-volume-levels-320.png). The active tab only changes from muted ink to moss, a 1.39∶1 difference between states. All four icons and labels stay the same weight. The seven weekday labels are 37.4 × 46 at 320. The editor already prioritizes 44 px days in reorder mode. **Change** add a 3 px bar or filled active icon plus weight 700 to `[aria-current]`. At ≤340 px use the same full-width strategy for weekdays, 6 px outer insets, zero gap, 7 × 44 px controls, or wrap to 4+3 with full weekday abbreviations. Use a moss 2 px selection outline for segmented options. **Files** `src/app.css` 129–156, 1285–1318, `src/setup.css` 453–485, 741–784, 1766–1785, `src/setup/WeekFields.tsx`. **Test** keyboard focus, active vs focused, max day limits, 320 text scaling and switch labels. Keep the existing aria-current, radio and checkbox semantics.

### 11. Toast placement creates new scroll and covers the underlying controls · M · medium

[After restoring a backup](screens/today-restored-390.png), [Plan](screens/plan-swap-toast-320.png), [Settings](screens/settings-restore-error-320.png). A swap message rests on the exercise list for up to 10 seconds. On screens with no action shelf it still floats 148 px above the bottom. The backup error covers part of the backup controls. A toast adds 76 px of trailing padding regardless of message size. **Change** anchor a message 8 px above the actual footer or tabs using measured shell geometry. Reuse the editor’s in-flow Undo pattern for changes to a list. Put restore errors by Restore, persistent until retried or dismissed. Keep the status announcement and 44 px Undo, pause dismissal during focus. **Files** `src/app.css` 1600–1659, `src/App.tsx` 180–199, 535–546 and `src/workout/ActiveWorkout.tsx`. **Test** navigation before expiry, undo after a log, timer, enlarged text, safe areas and return to previous scroll position.

### 12. History makes the reader compare strings instead of performances · M · medium

[List](screens/history-320.png), [session](screens/history-session-320.png), [trend](screens/history-trend-390.png), [work](screens/history-trend-work-320.png), [selected point](screens/history-trend-selected-390.png). “60 kg × 6” appears twice in the headline and 12 more times in the three workout rows. The top-set sentence is unchanged when Total work is selected. A 54 px date, chevron and a verbose set count force duration onto a second line at 320. The exercise link in a session looks like a heading.

**Change** show “Week 3 · 21 sets · 60 min” and retain fractions when incomplete. Use a two-column trend row with date and “4 sets of 60 kg × 6” when equivalent, expandable for detail. Bind the headline to the selected measure and comparable period. Put a small trend icon in the tappable exercise heading. Add a visible “Drag to inspect” hint once or date controls for the chart. **Files** `src/app/History.tsx` 68–152, `src/app/ExerciseTrend.tsx` 65–136 and 207–249, `src/app/SessionLog.tsx` 69–130, `src/app.css` 478–490 and 1326–1468. **Test** non-comparable periods, bodyweight, deload, uneven reps, long dates, partial work and keyboard slider values. Keep the full set table accessible.

### 13. Settings makes installation more prominent than the only copy of the log · S · medium

[Installed, worker active](screens/settings-ready-320.png), [browser](screens/settings-install-ios-390.png), [restore](screens/settings-restore-390.png). Twelve workouts later the first card still asks for a test “before your first workout”. Restore is pushed below the fold at 320. **Change** show Your data first for installed users. Lead with “12 workouts · Saved on this device only”. Give Export visual priority, keep Restore secondary, show offline readiness as a one-line status. In a browser put the separate-storage warning before installation steps. In restore confirmation show current and incoming counts on separate lines. **Files** `src/app/Settings.tsx`, `src/app/install.ts`, `src/App.tsx` 295–332. **Test** install vs worker control, signing state where available, offline failure, active session replacement, invalid file and local-only data. Never claim an export succeeded just because download started.

### 14. The same controls use several visual grammars · M · low to medium

[All muscles](screens/setup-all-muscles-320.png), [editor](screens/plan-editor-day-320.png), [History](screens/history-390.png), [swap](screens/swap-today-320.png), [feedback](screens/workout-finish-feedback-320.png). The active segment is pale green in muscle levels, raised white in History, solid moss in swap and feedback. A grabber suggests dragging in setup only. Setup sheets use 90% and a 220 ms rise, shell/workout use 86dvh and 240 ms. On the short editor, input and arrow clusters look actionable while the exercise text hides the set editor.

**Change** share 14/20 px horizontal gutters at 320/390, 8 px within groups, 16–20 between, 24 px sheet corners, one 220 ms entrance and 44 px close control. Use one selected treatment for options and one for navigation. Add an expand chevron to the lift name and keep move controls separate. Remove the grabber if the sheet cannot drag. Apply overscroll containment to the shell sheet scrollport too. **Files** `src/setup/parts.tsx`, `src/app/ui.tsx`, `src/workout/parts.tsx`, `src/setup.css` 1323–1404, `src/app.css` 1518–1582, `src/workout.css` 929–985, `src/notes.css` 10–19, 161–169. **Test** preserve dialog focus trapping, explicit back, Escape, reduced motion and return to opener. No need for new motion on every tap.

### 15. Type and contrast are strong for numbers, uneven for controls · S · medium

[Goal](screens/setup-goal-390.png), [set](screens/workout-set-editor-320.png), [unequal](screens/workout-unequal-320.png), [rename](screens/plan-editor-rename-390.png). Manrope works for names. Barlow Condensed distinguishes kg and repetitions, but the 11 px Editing pill, 12 px optional text and 13 px hints stack up. On unequal sides the active ledger almost disappears, while “One side only” wraps. Use 16/21 for names and body, 14/19 for supporting copy, 13/17 for compact units and tabs, 22/24 for targets. Reserve large condensed figures for changing quantities. Use “One side” and “Different reps” where they fit. Keep 16 px or larger form text and tabular digits. Avoid making every number in a paragraph bold.

Computed from `src/base.css` and component colors using relative luminance. Ink/pearl **14.68∶1**, muted/pearl **5.27∶1**, white/moss **8.30∶1**, amber/pearl **5.69∶1** pass for normal text. An unchecked goal or volume ring (#9ca19c on paper) gives **2.53∶1**. The input border (#c5c9c4 on paper) gives **1.62∶1**. Where these identify a control, raise them to at least 3∶1, e.g. #747c75 on paper gives 4.15∶1. Decorative dividers need no such change. The off switch (#8d938e on paper, 3.02∶1) is borderline. Preserve the thumb position cue. **Files** `src/setup.css` 321–340, 390–413, 572–583, 900–914, `src/workout/set-log.css` 295–306 and 397, `src/workout.css` 1259–1292, `src/notes.tsx` Figures. **Test** focus outlines separately, selected states, text expansion and larger fonts. The check here is a sample, not a compliance certification.

## What actually makes Today scroll

### Button size

`src/app/Today.tsx` NextWorkout passes the same `.fl-primary` into Screen for Start and Resume. `src/app.css` 298–319 assigns 100% width, 50 px minimum height and 15 px type. The more specific footer rule at 403 raises this to 60, radius 18 and type 17. The short-height override at 1824 brings height down to 52 only at ≤680 px. The 20 or 14 px gutters leave 350 or 292 px of button. The button is intentionally oversized in CSS. Use finding 2. Shrinking it alone would still leave **119 px** of travel in the logged, simulated-inset case.

### Scroll owner and exact budget

`index.html` sets viewport-fit=cover and the default Apple status-bar style. `public/manifest.webmanifest` requests standalone. `src/App.tsx` Routed renders the navigation and page as siblings in a reversed column. `src/app/Screen.tsx` puts the footer after the scroller. In `src/app.css` 9–45 and 129–154 the app is **100dvh**, the tabs do not shrink, the page flexes with min-height zero and the only normal vertical overflow is `.fl-scroll` with `overflow-y:auto` and `overscroll-behavior:contain`. The bar and button appear pinned because both are outside that pane. Neither uses fixed or sticky positioning. The sticky rule at 1663 belongs to an unsaved warning. Of the three main shells, Setup alone declares a 100vh fallback before 100dvh. No evidence of vh/dvh stacking.

Measured after fonts loaded. Values in CSS px. Chrome and WebKit agreed on each of these integer heights. [Chrome data](metrics-chrome-390.json) · [WebKit data](metrics-webkit-390.json) · [short Chrome](metrics-chrome-320.json) · [short WebKit](metrics-webkit-320.json).

| View and state | Action + tabs | Pane | Scroll height | Travel | Evidence |
|---|---:|---:|---:|---:|---|
| 390×844 fresh, five lifts | 84 + 63 | 697 | 701 | **4** | [end](screens/today-fresh-end-390.png) |
| 390×844 logged, five lifts | 84 + 63 | 697 | 763 | **66** | [end](screens/today-end-webkit-390.png) |
| 390×844 logged, seven lifts | 84 + 63 | 697 | 863 | **166** | [long](screens/today-long-390.png) |
| 390×844 simulated 47/34, fresh | 84 + 93 | 667 | 748 | **81** | [top](screens/today-fresh-insets-390.png) |
| 390×844 simulated 47/34, logged | 84 + 93 | 667 | 810 | **143** | [end](screens/today-insets-end-webkit-390.png) |
| 390×844 simulated 47/34, seven lifts | 84 + 93 | 667 | 910 | **243** | [end](screens/today-long-insets-end-390.png) |
| 320×568 fresh | 68 + 57 | 443 | 642 | **199** | [fresh](screens/today-fresh-320.png) |
| 320×568 logged | 68 + 57 | 443 | 724 | **281** | [logged](screens/today-webkit-320.png) |
| 320×568 seven lifts | 68 + 57 | 443 | 824 | **381** | [long](screens/today-long-320.png) |

**Why a page that looks finished still moves.** The fresh 390 last row ends around y=673. The scroller then reserves 28 px of blank space (line 43), four beyond the 697 available. History adds a 52 px last-session action and a 10 px gap (852–870). The top inset is padding inside the scroller. The bottom inset replaces a 4 px minimum in the tabs, so the 47/34 test costs 47 + 30 = 77 px more. The document measured exactly 844 or 568 high with scrollY zero in both engines. The scroller moved to the measured ends. There is no observed double bottom inset. Top padding can scroll away. A cutout crossing the content during a gesture still needs a device test.

When a toast exists, `body:has(.fl-toast) .fl-scroll` at 1618 changes 28 to 104 px. [Restore](screens/today-restored-390.png) increases 66 to 142 even with zero insets. [Opening Bench](screens/today-row-390.png) increases 66 to 342. These have different remedies. Padding-only travel should disappear, expanded content must scroll. Elastic pull at a boundary on an iPhone is a separate possibility that these runs cannot establish.

**Acceptance budget for the next round.** At 390 with simulated insets, 844 − 93 tabs − 60 action − 47 top = **644 px** for all content and trailing space. Aim for ≤620. A 111 px intro, 44 px week/deload row, 12 gap, 76 tiles, 12 gap, 250 lineup, 44 previous log and 8 trailing total 557 px, leaving room for wrapping and progress. At 320, preserve a safe 44 px target and aim to show at least four complete exercise rows before the action using the compact selector. Test with history, toast, active and wrapped names. Measure the pane again after dismissing the toast. If the top safe area must remain clear throughout scrolling, put its inset once on the non-scrolling parent and remove the inner top inset. Keep a single owner for the bottom safe area. Do not suppress document gestures globally or hide real overflow.

### Why the words accumulate

`Today.tsx` NextWorkout supplies day and minutes, Week repeats the name and Lineup unconditionally prints name and duration. `Targets.tsx` adds effortText, a generated reason and previous sets. `Workout.tsx` adds another optional-rep explanation to the reason. `SessionLog.tsx` combines the next target with the full reason again. `src/notes.tsx` splits sentences and emphasizes numbers without deciding which facts have already been shown. The problem starts at composition. Give the view a short action, supporting evidence on demand and a separate warning path. Preserve full accessible names, exercise-specific qualifiers and historical records. Avoid string surgery on saved reasons.

## Text audit

Quoted cells use the captured example, including its numbers, with inline spacing normalized. Separate quotes indicate distinct labels. Apply each edit to the corresponding template, inflect counts and retain data-dependent qualifications. “Remove” applies to the visible duplicate only. Leave accessible descriptions intact. The [state inventory](screens.md) links the full screenshots, and the metrics files include a searchable text extract for every state. Repeated exercise names, dates, values and unchanged controls are covered by the keep decisions. Conditional rows marked “source” come from the named file, not this synthetic lifter.

### Setup and generated review

| Where | Current | Problem | Decision |
|---|---|---|---|
| Goal cards | “Spread the work across every muscle you train.” | Long under a self-explanatory title | “Train all selected muscles evenly.” |
| Goal cards | “Give a few muscles more work across the week.” | Extra time qualifier | “Prioritize a few muscles.” |
| Goal cards | “Hold what you have with fewer sets.” | Vague object | “Maintain muscle with fewer sets.” |
| Goal switch | “Sets hold steady by default. You may be offered fewer if the work gets too much.” | Passive, vague | “Keep set counts steady. Formline may suggest fewer sets if the workload feels too high.” |
| New plan | “Choose myself” / “Use past lifts” / “Your workout history stays either way.” | Unclear object, repeats reassurance after New plan | “Set manually” / “Use past lifts”. Remove the last line after confirmation. |
| Initial setup action | “Restore a backup” | Settings drops the article | “Restore backup” |
| Priorities | “Set muscle priorities” / “Priority muscles” | Same heading twice | Keep the first. Visually hide the second, keep the group name. |
| Priorities | “Tap a muscle to give it more work. Adjust the others below.” | Unclear whether Off is selectable | “Choose muscles for extra work. You can also select muscles marked Off.” |
| Priorities | “0 chosen” / “No focus muscles chosen.” | Duplicate empty selection | Keep count. Remove footer copy when empty. Show names only after selection. |
| Priorities | “Adjust all muscles” / “8 grow, 6 off” | Verb and status read like instructions | “All muscle settings” / “Grow 8 · Off 6” |
| All muscles | “Focus gets the most work. Hold keeps what you have. Off gets no direct work.” | Four levels, three explained | “Focus adds work. Grow uses normal volume. Hold maintains muscle. Off skips direct sets.” |
| Recent weekly sets | “Optional. If you know what you handle well, the plan starts there.” | Missing units and blank behavior | “Enter weekly sets per muscle. Leave blank for an estimate.” |
| Time | “Sessions are built to fit, including warm-ups and rest.” | Overpromises before fit is known | “Time includes warm-ups and rest.” |
| Time | “Mix muscle groups across the week to fit your time.” | Repeated time qualifier | “Mix muscle groups as needed.” |
| Time | “Training days a week” / “Time per session” | Different noun than the rest of the product | “Days per week” / “Time per workout” |
| Weekdays | “Choose weekdays” / “Optional. Set your real days and a time limit for each.” | Wordy | “Choose weekdays” / “Set a time limit for each day.” |
| Weekdays, source WeekFields | “Two days is the fewest. To move one, add the new day first.” / “Six days is the most. To move one, remove a day first.” | Awkward limit messages | “Minimum 2 days. Add a day before removing one.” / “Maximum 6 days. Remove a day before adding one.” |
| Equipment | “Only exercises you can do will be suggested.” | Redundant and unverified gym assumptions | Remove. |
| Equipment | “What can you use?” | Missing instruction on preselected equipment | “Available equipment” plus “Deselect what you don’t have.” |
| Stations | “Assumed for a full gym: flat bench, incline bench, rack, sturdy support to lean on, pull-up bar, dip bars, two cable pulleys, lat pulldown, seated cable row.” | Full inventory repeated in sheet | “9 assumed · Review equipment”. Use “9 selected” once confirmed. |
| Stations sheet | “Untick anything you can’t use. Exercises that need it won’t be suggested.” | Repeats parent instruction | “Unavailable equipment rules out exercises that need it.” |
| Stations sheet | “For Lat Pulldown” / “For Seated Cable Row” | Repeats station name exactly in meaning | Remove for one same-name lift. Keep dependency counts for shared equipment. |
| Stations action | “This is what I have” | Long and different from other sheets | “Confirm equipment” |
| Avoid list | “Exercises to avoid” / “Exercises you avoid” | Two names for one list | “Excluded exercises” in Setup, Plan and swap. |
| Avoid list | “Checked exercises are never suggested. Leave the rest alone.” | Redundant instruction | “Select exercises to exclude from plans and swaps.” |
| Empty search | “No exercise matches “zzzz”.” | Missing recovery action | Keep message, add “Clear search” with a 44 px hit area. |
| Volume levels | “Lean” / “Standard” / “High” | Lean can read as a body composition goal | “Low” / “Standard” / “High” throughout, including “Use Lean (66 sets/wk)”. |
| Volume | “Fewer sets per muscle. Suits beginners, busy weeks, or faster recovery.” | Audience and outcome claims crowd the figures | “Fewer weekly sets per muscle.” |
| Volume | “A balanced weekly load. Suits most lifters looking for steady growth.” | Repeats default recommendation | Remove if recommendation shown. |
| Volume | “More exercises and sets per week. Suits experienced lifters who recover well.” | Two sentences under a figure | “Extra work for experienced lifters.” |
| Volume | “Suggested for intermediate” | Awkward and competes with warning | “Suggested for intermediate lifters” only when the level fits. Otherwise “Based on experience”. |
| Volume | “82 sets/wk” / “59–60 min” / “Needs +5 min” | Demand versus available time unclear | “81 of 82 sets fit · 59–60 min” / “+5 min for all sets”. Apply to High using its own calculated fit. |
| Warning | “Needs about 5 more minutes per workout. Standard volume asks for 82 sets a week, and 81 fit right now.” / “Would fall short: calves 9 of 10.” | Repeats the chip, obscures actual compromise | “Calves get 9 of 10 sets. Add 5 min per workout to fit all 10.” |
| Warning actions | “Raise session time to 65 min” / “Use Lean (66 sets/wk)” | Verbosity and unit mismatch | “Set workouts to 65 min” / “Use Low · 66 sets/week” |
| Editor volume | “Start from my logged training” / “Based on 3 weeks” / “Starts each muscle from the weekly sets you’ve been logging.” | Third line repeats first two | “Use my last 3 weeks” / “Match weekly sets per muscle.” |
| Effort | “Reps left in reserve” / “How many more reps you could do when you stop a set. Two is a good place to start.” | “Left” repeats reserve | “Reps in reserve” / “How many more reps you could do at the end of a set.” Keep the default visible. |
| Effort | “A lighter week follows. You can move or skip it later.” | Missing the term used on Today | “A lighter week (deload) follows. You can move or skip it.” |
| Setup journey | “Choose your goal” / “Continue” / “Build my plan” / “Accept plan” | Distinct stages, useful labels | Keep, along with step count, exercise names, selected values and units. |

### Today, deload and block

| Where | Current | Problem | Decision |
|---|---|---|---|
| Header | “Next workout” / “Upper” / “59 min” / “5 exercises” / “19 sets” | Useful when returning or off schedule | Keep this single source of the current workout facts. |
| Week | “Block” / “Week 4 of 5” / “This week” / “0 of 4 done” | Too many labels for two progress values | “Week 4 of 5” and “0 of 4 workouts”. Remove “Block” and the second heading. |
| Week selector | “Day 1” / “Upper” | Dot meaning is only explicit to assistive tech | Keep the day and name. Mark the next day with “Next” if an inline preview remains. |
| Current lineup | “Upper lineup” / “59 min” | Duplicates header | Remove both. Keep the accessible Targets region. |
| Preview | “Lower + arms lineup” / “Week 4 of 5. Targets as they stand today. Workouts you log before then can change them.” | Wordy caveat, no visible preview label | “Preview · Lower + arms” / “Targets may change after your next workout.” |
| Start | “Start Upper” / “Resume workout” | Scope must survive a preview | Keep dynamic Start. Use “Resume Upper” where space allows. |
| Targets | “4 × 6” / “Try 7” | Ambiguous units and optional rep | Label figures “Sets × reps” once in accessible and first-use help. “Set 1 · 7 optional”. |
| First row | “Stop with 2 in reserve.” / “First time here. Choose a weight you can lift for about 6 reps with 2 left. Two complete sessions set your baseline.” / “Not logged yet. Pick a weight you can control and adjust from there.” | Three versions of the same decision | “Choose a weight for 6 reps with 2 left. Two complete workouts set your baseline.” Remove the remaining duplicates. |
| Returning row | “You completed 6 reps at 60 kg at the intended effort 3 times.” | Evidence ahead of instruction | Under Why, “You hit this target 3 times.” |
| Returning row | “Try 7 on the first set if you can still keep 2 in reserve. 6 is fine.” | Same effort appears above and below | “On set 1, try 7 only if you can leave 2 reps in reserve.” |
| Last sets | “Last time, 20 Dec: 60 kg × 6, 60 kg × 6, 60 kg × 6, 60 kg × 6.” | Four equal values | “20 Dec · 4 sets of 60 kg × 6”. Preserve variation and order when unequal. |
| Last workout | “Last Upper, 20 Dec” | Hard to distinguish from row detail | “View Upper log · 20 Dec” |
| Resume | “Workout saved on this device.” / “Saving your workout…” | Success consumes a full status row | “Saved locally” inline with date. “Saving…” transiently. Keep failure instructions prominent. |
| Discard | “The 1 set you logged will be deleted. Upper stays next.” | Awkward singular | “Delete 1 logged set? Upper stays next.” Use as body under “Discard workout”, avoid a double question. |
| Return after gap | “It’s been 19 days since your last workout. Nothing is overdue. Check the first set feels right at the suggested weight, and go lighter if it doesn’t.” | Long enough to displace the list | “19 days since your last workout. Check the first set and lower the weight if needed.” |
| Deload week | “This week is lighter on purpose. Finish feeling fresh, and don’t chase records.” / “Block Deload week” / “This deload” / “Deload Under way” | Four announcements | “Deload week” / “Fewer sets and less effort this week.” Fold timing into the same control. |
| Timing sheet | “Your lighter week comes after week 4.” / “A week is one trip through your workouts, however long it takes.” | Repeats current timing and introduces a metaphor | “Deload after week 4” / “A training week ends when you complete all its workouts.” |
| Timing sheet | “A deload cuts sets and effort so you start the next block fresh.” / “Move it earlier if several muscles stay sore or performance keeps slipping.” | Help above controls | “Deloads reduce sets and effort.” Move the second line to optional guidance. |
| Timing choices | “Go lighter next week” / “Finish week 1, then deload.” / “Build for one more week” / “Deload after week 5.” | Same consequence twice | “Deload after week 1” and “Deload after week 5”. Preserve the explicit end week under “Skip the deload”. |
| Timing toast | “Deload timing changed” | Does not say when | “Deload after week 1” plus Undo, or actual outcome. |
| Offers, source Offers.tsx | “Your call” / “Nothing changes until you choose” / “Keep current plan” | Ambiguous scope | “Suggested set changes” / “Only applied if accepted” / “Keep current sets”. Preserve separate muscle decisions. |
| Block complete | “The next block keeps your days and exercises. Set counts return to your starting plan, and weights come from your recent normal workouts, not the deload.” | Buried reset consequence | “Keep days and exercises. Sets reset to your starting plan. Weights use recent workouts excluding deloads.” |
| Block complete | “Before you start” / “Adjust this plan” / “Change goals, days or exercises first” / “Look back” / “See how each exercise moved” | Filler and unclear destination | Remove lead and sublines. Use “Edit plan” and “View history”. Keep “Start next block” and the Undo toast. |

### Workout, rest, finish and summary

| Where | Current | Problem | Decision |
|---|---|---|---|
| Header | “Upper” / “Today” | Back label changes by workout name length, same destination | “Today” consistently. Keep “stays open” in its accessible name. |
| Exercises button | “Exercise 1 of 5” | No persistent identity once scrolled | “1/5 · Bench Press” after the heading scrolls away. Announce the full name. |
| First exercise | “First session. Today sets your baseline.” | Conflicts with two complete workouts and appears for a new swap mid-block | “First time logging this lift.” Or remove when first-use guidance is visible. |
| Blank weight | “– kg × 6” | Missing next step until validation | “Enter weight” beside the blank field. Keep “Enter the weight you used.” after invalid submission. |
| Target | “Target 60 kg × 6, 2 in reserve” | Keep target vs recorded values distinct | “Target · 60 kg × 6 · 2 reps in reserve”. Keep kg per hand and each side when applicable. |
| Recovery | “How did your chest recover?” / “Still sore” / “Ready” / “Ready early” | Ready relative to what date | “Chest recovery since Upper” / “Still sore” / “Ready today” / “Ready earlier”. Use the actual source workout. |
| Ledger | “Editing” / “Pending” | Active highlight and dashed blank rows already indicate state | Remove repeated pending labels. Keep active marker and row state in the accessible name. |
| Ledger | “Last 60 kg × 6” on each of four rows | No variation | “Last workout · 4 sets of 60 kg × 6” once. Keep per-set figures if they differ. |
| Editor | “Rep 7 is optional” | Leaves the condition in a sheet | “7 if 2 reps remain” on set 1 only. |
| Effort | “Reps left in reserve” / “Optional” / “Not sure” | Two ways of skipping appear equivalent | “Reps in reserve (optional)”. Keep “Not sure” if users need a deliberate unknown. Explain once in details. |
| Sides | “Both sides” / “Unequal” / “One side only” | Both sides can also be unequal | “Same reps” / “Different reps” / “One side”. Use “Left” and “Right” for the split controls. |
| Timer | “Rest” / “−15 s” / “+15 s” / “Skip” | Skip also applies to a set and exercise | Keep timer and increments. “End rest” with the full label accessible. |
| Exercise list | “Today’s exercises” / “Upper, week 4” / “0 of 4 sets” / “4 × 6” | Two counts per untouched lift | “Upper · Week 4” as title. Show progress once started and keep the target. Preserve full accessible values. |
| Options | “Skip this set” / “Skip this exercise” / “Open sets are marked skipped” | Similar adjacent verbs and broad scope | “Skip set 1” / “Skip exercise” / “Skip all 4 remaining sets”. |
| Options after logging | “End this exercise here” / “Open sets are marked skipped” | “Here” and “open” add little | “End exercise” / “Skip 3 remaining sets”. |
| Options after editing | “Why it ended early” / “Clear this set” / “Bring this set back” | Unclear effect | “Reason for stopping” / “Clear logged set” / “Reopen skipped set”. |
| Undo | “Undo” / “Set 1 logged” | Looks like a status beside a generic action | “Undo log for set 1”. Similarly “Undo skip for set 1”. |
| Swap entry | “Swap exercise” / “Just today or from now on” | Scope choice is in the next sheet | Keep “Swap exercise”. Remove subline where both options will appear. |
| Target details | “On set 1, rep 7 is an optional extra.” | Repeats “Try 7 on the first set if you can still keep 2 in reserve.” | Remove the extra bullet. |
| Target details | “Reps in reserve (RIR)” / “How many more reps you could have done.” / “Logging it is optional, and “Not sure” is fine.” | Repeats the editor | Keep definition and acronym. Remove last sentence. Use RIR only after defining it. |
| Short set | “What ended set 1?” / “Your set is saved. This helps set the next target.” | Unnatural phrasing and vague “this” | “Why did you stop set 1?” / “Set saved. Your answer guides the next target.” Keep all reasons. |
| Discomfort | “Stop if it’s new or getting worse. You can end this exercise and keep the rest of your workout.” / “Continue” | Action could mean resuming the lift | Preserve warning. “End this exercise” / “Back to workout”. Keep the user's remaining exercises intact. |
| Completion | “Barbell Bench Press complete” / “Sets logged” / “4 of 4” / “All sets done” | Lift and workout completion compete | Keep the exercise result. Replace the last line with the total workout count only if it adds information. |
| Feedback | “How was your chest work today?” / “How was your side delts work today?” / “Optional” | Awkward agreement, repeats for every muscle | “Chest” / “Side delts” beneath “Workout feedback (optional)”. Keep Workload, Any discomfort? and Pump. |
| Finish | “Add feedback for chest, back, side delts, triceps” | Long list wraps before expansion | “Feedback · 4 muscles (optional)”. Show names inside. |
| Finish early | “1 of 19 sets logged. 18 open sets will be marked skipped. They won’t carry over as extra work.” | Three sentences before same counts | “1 of 19 logged. The other 18 will be skipped and won’t carry over.” |
| Unfinished list | “3 open” / “4 open” | Internal terminology | “3 left” / “4 left” |
| Actions | “Save it for later instead” / “Finish and skip the rest” | Low visibility and generic consequence | “Save for later” / “Finish and skip 18 sets”. Keep “Keep training”. |
| Finished | “Upper finished” after 1 of 19 | Full and early finishes look identical | “Upper ended early” when ending with unfinished sets. Keep actual logged count. |
| Full summary | “19 of 19 sets logged” | Repeated figure | “19 sets logged”. Keep the fraction for incomplete work. |
| Summary insight | “Next week is lighter” / “Barbell Bench Press, 2 × 4, 60 kg. Lighter week. Use 60 kg, a load you have already handled, for 2 sets with about 4 reps in reserve. This will not affect your normal targets.” | Repeats weight and sets, conflates next week and next workout | “Deload next week” / “Next Upper · Bench press 2 × 4 at 60 kg, 4 reps in reserve. Regular targets stay unchanged.” Use the actual counts and exercise. |
| Best sets | “Same top set” × 5 | Makes unchanged rows compete with improvements | If all are unchanged, one “All top sets unchanged”. Keep individual deltas and “Skipped” or “Partial” as needed. |
| Summary | “Next time you do Upper” / “See every set” / “Done” | Verbose heading, indistinct navigation | “Next Upper” / “View workout log” / “Back to Today”. Keep “Next workout” distinct. |
| Core actions | “Log set 1” / “Save set 1” / “Edit sets” / “Add set” / “Finish workout” | Clear, action specific | Keep, including the live kg × reps echo. It prevents entry mistakes. |

### History and trends

| Where | Current | Problem | Decision |
|---|---|---|---|
| Empty | “Finish a workout and every set shows up here, with a trend for each exercise.” / “Go to today’s workout” | A line needs two performances | “Finish a workout to see your sets here.” / “Go to Today” |
| History header | “12 workouts logged” / “This block” / “12 workouts” | Same total twice for one block | Keep global total. Show per-block counts only across multiple blocks. |
| Session row | “Week 3, 21 of 21 sets, 60 min” | Wraps a single unit at 320 | “Week 3 · 21 sets · 60 min”. Keep fractions if incomplete and bind number to unit. |
| Exercises | “Most recent first” / “Top set” | Filler heading and disconnected label | “Latest top sets”. Keep sort order in accessible description. |
| Exercise row | “30 kg × 8, same top set over 3 workouts” | Identical prose down list | “30 kg × 8 · unchanged” when appropriate. Keep comparison window in details. |
| No sets, source History.tsx | “No complete sets logged yet. Trends start with the first one.” | Contradicts one-point message | “Log a complete set to see the exercise here.” |
| Session header | “Week 3. Thursday 24 December. 21 of 21 sets logged in 60 minutes.” | Prose for data | “Thu 24 Dec · Week 3” and “21 sets · 60 min” |
| Session table | “Reserve” / “Same top set compared with 17 Dec.” | Term drift and repeated full sentence | “RIR” with expanded header for assistive tech. “Unchanged since 17 Dec” or one summary when all match. |
| Session feedback | “How it felt” / “Workload about right” | Repeats across muscles | “Feedback” / “About right” under a Workload label. Keep discomfort and recovery exceptions distinct. |
| Single point | “One workout logged. The trend line starts with the next one.” | Long empty-state instruction | “Log this lift again to see a trend.” |
| Trend | “Top set went from 60 kg × 6 to 60 kg × 6 since 6 Dec: same top set.” | Tautology | “Top set unchanged since 6 Dec.” Show a numeric delta when different. |
| Measures | “Weight” / “Reps” / “Total work” / “Weight × reps, all sets” | Top-set recap stays visible for total work | Keep buttons. For work show “Total load · weight × reps across all sets” and the corresponding change. |
| Chart | “Heaviest complete set” / “Reps on the heaviest set” | Useful definitions, interaction missing | Keep. Add “Drag to inspect” on first use. Preserve date, value, keyboard and accessible slider. |
| Comparison break, source ExerciseTrend.tsx | “The line breaks where earlier exercises, planned sets or effort changed. Top sets are compared only within the latest stretch.” | Technical phrasing | “A gap means exercise order, sets or effort changed. Comparisons restart after the gap.” |
| Detail rows | “Every set” / “60 kg × 6” repeated four times on each date | Grid of repetitions | “Sets by workout” / “4 sets of 60 kg × 6”. Retain individual rows for mixed loads and sides. |
| Navigation | “Workouts” / “Exercises” / “History” | Clear routes | Keep. Add a visible trend affordance to session exercise links. |

### Plan, notes, editor and swap

| Where | Current | Problem | Decision |
|---|---|---|---|
| Plan title | “Balanced growth” twice | Default plan name equals goal | Show goal only if it differs from the name. Preserve cutting status. |
| Plan meta | “4 days a week, 60 min available each” / “Standard volume, 81 sets a week” | Three lines before controls | “4 days/week · 60 min each” / “Standard · 81 sets/week” |
| Plan controls | “Edit plan and goals” / “New plan” | Equal-looking actions with very different scope | “Edit plan” primary / “New plan” secondary. Make goals easy to reach inside. |
| Active Plan | “Finish Upper before editing the plan. You can still swap an exercise below.” | Wordy lock explanation | “Finish Upper to edit. Swaps are still available.” |
| New plan sheet | “Build a new plan?” / “Saving it ends this block and replaces upcoming workouts. Your 12 logged workouts will stay in history.” / “Build a new plan” | Repeats heading and action, unclear when effect occurs | “Start a new plan?” / “Saving ends this block and replaces upcoming workouts. Your 12 logged workouts stay in History.” / “Continue to setup” |
| Block | “5-week block” / “4 building, then 1 lighter” / “4 Now” | Inconsistent term for the same lighter week | “5-week block” / “4 build weeks + 1 deload” / “Week 4” with current marker. |
| Schedule | “Each week” / “Example week · Start any day. Missed workouts wait.” | Example qualification is below the grid | “Example week” above untimed schedules. “Start any day. Workouts stay in order.” Use “Weekly schedule” if actual dates are set. |
| Schedule | “Tight, 1 min spare” / “Tight, 0 min spare” / “Tight, no min spare” | Two different zero states and four warnings | “1 min left” / “At limit” in both places. Use amber for overrun. |
| Expanded day | “Typically 60 min across 3 matching workouts.” | Estimate and observation lack explicit labels | “Typical · 60 min over 3 workouts”. Label the 59 min figure “Est.” |
| Plan notes | “Plan notes” / “Worth checking” / “How it was built” / “Why this split?” | Two systems for same explanations | “Plan notes” and “Why this plan?” in both views. Remove intermediate heading if it adds nothing. |
| Notes | “Below your starting sets: calves 9 of 10. About 5 more min per workout would fit them all. You can also try another training day or the lean volume level, or keep this plan.” | Excess options without direct actions | “Calves · 9 of 10 sets. Add 5 min per workout for the last set.” Link “Edit time” and “Edit volume”. |
| Notes | “Little time to spare on Upper, Lower + arms, Full body A and Full body B. One more minute per exercise would go over. Leaving out Lying Leg Curl on Lower + arms brings it to about 55 min.” | Lists every day but solves just one | “All 4 workouts are within 1 min of the limit.” Put “Without Lying Leg Curl · about 55 min” inside Lower + arms only. |
| Editor warnings | “Upper is tight. It uses 59 of your 60 minutes, so slow changeovers could run over.” / “Lower + arms is tight. It uses 60 of your 60 minutes, so slow changeovers could run over.” | Duplicates weekly warning | Remove both from the note count and list. Keep actual minutes in rows. |
| Editor warnings | “Full body A is tight. It uses 60 of your 60 minutes, so slow changeovers could run over.” / “Full body B is tight. It uses 59 of your 60 minutes, so slow changeovers could run over.” | Same generated duplicates | Remove both. |
| Rationale | “A mixed week over 4 days, built around what fits.” / “81 sets are shared across your growth muscles.” | Generic and repeats meta | Remove. Keep “Every day opens with a main lift.” |
| Rationale | “Spacing between workouts is unknown because no weekdays are chosen.” | Internal limitation without an action | “No weekdays set.” Offer “Choose weekdays” next to it. |
| Rationale | “You train biceps on 3 of 4 days. That includes 10 direct sets plus 12 sets of other lifts.” / “You train triceps on 3 of 4 days. That includes 10 direct sets plus 6 sets of other lifts.” | Repeats volume tables | Move to muscle detail. “Biceps · 3 days · 10 direct, 12 indirect” and “Triceps · 3 days · 10 direct, 6 indirect”. |
| Rationale | “Workouts take about 59–60 min with warm-up and rest.” | Duplicates schedule | Remove from notes. Keep “Includes warm-ups and rest” with time settings. |
| Rationale | “Starting sets are estimates for an intermediate lifter. Everything is editable.” / “This plan uses the standard volume level. This is a starting point. Change it if you recover well or poorly.” | Explains controls and repeats settings | “Starting volume reflects your experience.” Keep only where the level was estimated. |
| Volume | “Direct sets per week” / “Also trained” / “These sets already count toward another muscle. How much they help varies by lift.” | Second label hides distinction | Keep first. “Indirect sets” / “Already counted under another muscle. Their effect varies by exercise.” |
| Exclusions | “Allow again” / “Barbell Bench Press can be suggested again” | Clear effect but verbose confirmation | Keep action. “Barbell Bench Press allowed” plus Undo. |
| Editor | “Review” / “Goals” / “Change” twice | Editing an accepted plan looks like setup | “Edit plan” when editing, “Review” during setup. “Goals”, “Edit time”, “Edit volume”. |
| Editor goals | “Back to plan” twice | Header and footer answer different questions after editing | Use “Cancel” only if it really discards the pending choices. Otherwise use one “Back to plan” and a distinct “Update plan” when dirty. |
| Reorder | “Use the arrows, or tap a day and then its new place.” | Useful alternate interaction but wordy | “Use arrows or select a day, then a position.” |
| Editor day | “59 min of your 60, with warm-ups and rest. Tight if setup runs long” | Sentence fragment and repeated warning | “59 of 60 min · Includes warm-ups and rest” |
| Editor day | “Place in the week” / “Smallest weight increase” | Placement vs scheduled date unclear | “Workout order” for unscheduled days. Keep the weight label and kg unit. |
| Editor block | “A week here means one full trip through your plan, however many calendar days it takes.” | Different wording from timing sheet | “A training week ends when you complete all its workouts.” |
| Editor block | “Build with 2 in reserve” / “Lighter, so you can recover” | Inconsistent unit and label | “2 reps in reserve” / “Deload” |
| Editor picker | “Same movement” / “Different movement” / “Chest · Dumbbells · 8–12 reps” | Repeats active muscle and differs from swap | “Closest matches” / “Other movements”. Omit Chest only under an active Chest filter. |
| Picker empty, source PlanEditor.tsx | “No available exercise matches. Clear the filters, or change your equipment and exclusions.” | Repeats buttons | “No matching exercises.” Keep “Clear filters” and “Change equipment”. |
| Editor discard | “Discard your changes?” / “Your edits to this plan have not been saved.” | Same warning twice | “Discard unsaved plan changes?” Remove body. Keep “Keep editing” and “Discard changes”. |
| Editor actions | “Add day” / “Add exercise” / “Rename plan” / “Remove day” / “Save changes” / “Barbell Bench Press removed” / “Undo” | Clear object and action | Keep. Explain that sheet Done returns to the unsaved plan through a visible edited state. |
| Update choice, source Setup.tsx | “Keeping your workouts leaves every day, exercise and set as it is, and applies your new goals around them. A new suggestion replaces all of them.” | Long comparison | “Keep the current workouts with your new goals, or rebuild every day, exercise and set.” Preserve any lost edits, weekday and history warnings. |
| Swap scope | “Just today” / “From now on” / “Changes this workout only. Your plan stays the same.” | Third statement repeats the active option | “Today only” / “Update plan”. Remove note for Today. Keep the current-workout exception if already logged. |
| Plan swap | “Changes Upper from now on. Your block and history carry on as they are. Only need it once? Start Upper, then swap it there.” | Buried scope | “Updates Upper. History and block progress stay unchanged.” Add “For one workout, swap after starting.” only when relevant. |
| Swap lists | “Closest matches” / “Same muscle, different movement” / “Use” / “Use today” | Short action hides lasting effect | Keep headings. Use “Update plan” / “Use today” or a clear scope header with “Use” in every row. |
| Exclusion | “My gym doesn’t have Barbell Bench Press” / “Leaves it out of new plans and swaps. You can allow it again in Plan.” | Assumes reason, switch defaults on | “Exclude Barbell Bench Press from future suggestions” / “Change this later in Plan.” Default off. |
| Swap toast | “Dumbbell Bench Press replaces Barbell Bench Press from now on” | Long and misses exclusion | “Upper updated · Dumbbell Bench Press”. If excluded, also say “Barbell Bench Press excluded”. Keep Undo. |
| Empty swap, source SwapSheet.tsx | “Nothing available does the same movement. These train the same muscle.” / “Nothing else you can do trains your chest directly.” | First repeats heading, second overstates what the app knows | Remove first if the alternative heading remains. “No other chest exercises match your settings.” |
| Avoided swap, source SwapSheet.tsx | “Choosing one allows it again” | Important exception | “Selecting an exercise also removes its exclusion.” |

### Settings, errors and navigation

| Where | Current | Problem | Decision |
|---|---|---|---|
| Installed | “Install” / “Formline is installed.” | Instruction heading for completed state | One status row “Installed”. |
| Worker active | “Offline mode is active. Try reopening without a signal before your first workout.” | Irrelevant after 12 logs | “Offline mode active”. Offer a first-use check only before the first workout. |
| Worker unavailable | “Offline mode isn’t ready. Stay online for setup. If this persists, reopen the app in a supported browser over HTTPS.” | Technical diagnostics on main surface | “Offline mode isn’t ready. Stay online and reopen Formline.” Put HTTPS and browser details under Help. |
| Install intro | “Add Formline to your home screen to open it full screen and train without a signal.” | Installation and offline status are separate | “Add Formline to your home screen for full-screen access.” |
| Browser | “In your browser menu, choose Install app or Add to Home screen. If you don’t see it, try Chrome, Edge or Safari.” | Browser names crowd main step | “In the browser menu, choose Install app or Add to Home screen.” Put fallback under Help. |
| iOS | “Open this page in Safari and tap Share.” / “Choose Add to Home Screen, then Add.” / “Open Formline from the new icon once while online.” | Long but necessary steps | “In Safari, tap Share.” / “Choose Add to Home Screen, then Add.” / “Open the new icon once while online.” |
| iOS data | “The installed app keeps its own data. Export a backup here first, then restore it there.” | Important warning after instructions | Move first. “Export a backup before installing. Restore it in the Home Screen app, which uses separate storage.” |
| Local data | “Your plan and 12 workouts live only on this device. Clearing browser data deletes them, so keep a backup somewhere safe.” | Risk buried in paragraph | “Your plan and 12 workouts are stored only on this device. Clearing browser data deletes them. Export a backup.” |
| Save status | “All changes saved.” / “Saving…” / “Latest changes not saved.” | Success can be mistaken for cloud backup | “Saved locally” for local branch. Keep saving and failure states. |
| Restore | “Replace what’s on this device?” / “This backup has “Balanced growth” and 1 workout, the latest on 6 Dec. It replaces your current plan and 12 logged workouts. Export a backup first if you might want them back.” | Counts hard to compare | “Replace local data?” / “Current · 12 workouts” / “Backup · Balanced growth, 1 workout, latest 6 Dec” / “Export first to keep your current data.” Name any active workout explicitly. |
| Invalid file | “This file is not a readable Formline backup. Nothing was changed.” | Temporary error needs recovery action | “Couldn’t read this backup. Your data is unchanged.” Add “Choose another file”. |
| Actions | “Export backup” / “Restore backup” / “Replace with backup” / “Backup restored” | Appropriate clarity | Keep. Distinguish reversible file selection from destructive replacement. |
| Shell, source App.tsx | “Opening your training log…” / “Your data didn’t open” / “Not saved.” | Error states need recovery first | Keep loading delay. “Couldn’t open your training log” on load failure. Keep “Not saved.” with retry and export, never casually dismiss it. |
| Shell, source Backup.tsx | “Damaged data is for manual recovery, not a backup you can restore. Keep it private. Only the most recent damaged copy stays on this device.” | Wordy but privacy and recoverability matter | “For manual recovery only. This file can’t be restored as a backup. Keep it private. Only the latest damaged copy is kept.” |
| Navigation | “Today” / “History” / “Plan” / “Settings” | Stable and clear | Keep order and labels. Active indication needs a shape change. |

## Scorecard

Nine equally weighted criteria per surface, ten surfaces equally weighted. The mean is computed before rounding. **1–2** blocks use, **3–4** creates material ambiguity or avoidable effort, **5–6** usable with visible compromises, **7–8** strong under time pressure, **9–10** exceptionally clear across sizes and awkward states. Score the worse recurring experience when one viewport hides a critical action. Installed scores reflect layout resilience in these tests only.

H = first-glance hierarchy, D = density and scanning, T = type and figures, S = spacing and alignment, C = component consistency, W = wording, A = actions and reach, I = installed layout, P = perceived finish. [Machine-readable scores](scores.json).

| Surface | H | D | T | S | C | W | A | I | P | Mean | What determined the mark |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Setup | 6 | 4 | 6 | 5 | 5 | 4 | 6 | 5 | 5 | **5.1** | Clear start, then equipment, assumptions and time conflict compete on step 4. |
| Today | 5 | 4 | 6 | 5 | 5 | 4 | 5 | 4 | 5 | **4.8** | Strong start affordance but excessive height, duplicate context and a misleading preview. |
| Workout | 6 | 4 | 6 | 5 | 5 | 5 | 7 | 4 | 5 | **5.2** | Excellent numerical echo, cramped context during rest and unequal reps. |
| Finish and summary | 5 | 4 | 6 | 5 | 5 | 3 | 4 | 5 | 4 | **4.6** | Pause alternative below fold, repeated deload copy above actual results. |
| History and session | 7 | 6 | 6 | 6 | 6 | 5 | 6 | 6 | 6 | **6.0** | Predictable list and well-aligned set table, hidden links and wrapped metadata. |
| Exercise trend | 6 | 5 | 6 | 6 | 6 | 4 | 6 | 6 | 5 | **5.6** | Legible plot with keyboard selection, weak metric-specific summary. |
| Plan | 5 | 4 | 6 | 5 | 5 | 3 | 5 | 5 | 4 | **4.7** | Useful direct/indirect distinction buried below redundant metadata and warnings. |
| Plan editor | 5 | 4 | 5 | 5 | 4 | 4 | 5 | 5 | 4 | **4.6** | Looks like setup, shows fictive weekdays and inflates the note count. |
| Swap | 5 | 4 | 5 | 5 | 4 | 4 | 3 | 5 | 4 | **4.3** | Fast choice with a second persistent effect preselected. |
| Settings | 5 | 5 | 6 | 6 | 6 | 4 | 5 | 6 | 5 | **5.3** | Data actions compete with stale onboarding and a transient restore error. |

**Overall 451/900 = 5.0/10.** For round one, compare each row before looking at the mean. A higher polish score cannot compensate for starting a different session, losing data, cutting off a target or weakening a warning.

## Evidence, reproduction and limits

- [272 PNGs](screens.md) include 254 Chrome frames and 18 WebKit frames. There are 124 paired Chrome states including a reduced-height diagnostic, plus six additional 390 inset views. WebKit covers fresh, logged and longer Today at both sizes, with six additional inset views. PNGs are at 1 CSS pixel per image pixel, no device bezel. `-end` means the bottom of the named scrolling region. Two `workout-reduced-height` images intentionally use 390×584 and 320×308.
- [Capture script](capture.cjs) and [synthetic fixtures](fixtures.json) stay together in out beside the frozen app directory. In the app, run `npm run build`, then `npm run dev -- --port 4387 --strictPort` and `npm run preview -- --port 4388 --strictPort` in separate terminals. Run `node ../out/capture.cjs` from the app. For later rounds copy the script and fixtures to a new sibling out folder so round zero remains intact. Keep the inputs fixed. Use `PART=today` for the two-engine check or `ONLY=chrome WIDTH=320 PART=workout` for the smallest logger. Then run [index.cjs](index.cjs) with Node to validate dimensions and fonts and refresh the paired screenshot index. The script uses the provided WebKit path by default. If labels or selectors change update the interaction, preserving the state and filenames. Record changed defaults separately with REGENERATE=1 in a new output folder.
- I generated the default balanced four-day, 60-minute plan through Setup. The simulation driver logged three weeks of synthetic workouts at prescribed reps, consistent loads, and neutral workload. The fourth week begins with Upper and 19 planned sets. Logged end states and deload use the app’s own session transitions. The fully logged fixture reopens on exercise 1 for review. Early finish logs one set through the UI. The fixed clock makes timer images comparable. Extension from 2:00 to 2:15 was exercised. This does not test background timer accuracy. The synthetic flat trend deliberately makes repeated values visible.
- The frozen copy’s linked dependencies caused Vite dev font requests to return 403. The script resolves only the affected font files from this copy’s production build. The final Today PNG and the production-preview Today PNG compared with **zero differing pixels at both widths**. The preview loaded a backup through the actual restore control and showed an active service worker in Settings. Development mode deliberately does not register that worker (`src/register.ts`). Its “isn’t ready” message is a state to review, not evidence of an offline defect in production.
- CDP accepted the standalone media request but `matchMedia` stayed false. The script used the app’s `navigator.standalone` fallback in both engines, and explicitly switched to browser and iPhone detection for the installation instructions. No Today CSS branches on standalone. Chrome’s safe-area override supplied 47 px top and 34 bottom. WebKit used equivalent temporary padding on the two affected elements. These are controlled stress cases. They do not establish the owner’s actual insets. Desktop WebKit is not iOS Safari.
- Focus and viewport reduction were tested separately from an actual keyboard. [320×308](screens/workout-reduced-height-320.png) crosses `workout.css` 1310’s ≤500 px cutoff and becomes an 822 px document with the editor below the fold. [390×584](screens/workout-reduced-height-390.png) keeps the pane split. Test on hardware with a decimal keyboard, split-side input and Done. Verify the focused control stays visible, focus returns after dialogs and closing the keyboard brings back Log. Avoid hardcoding a keyboard height.
- No horizontal document overflow appeared in the run. Raw small-element records include child captions and digit-width inputs. `src/workout/parts.tsx` 124–172 forwards focus from the whole value area, which is 44 px high even in compact mode. The weekday label is an actual undersized target. Retest effective hit areas using 44×44 CSS px minimum and 48 where space allows, AA 4.5∶1 for ordinary text and 3∶1 for meaningful control boundaries. Keep vertical scrolling, visible focus and reduced-motion styles. Do not disable zoom.
- **Unverified** physical installation, native status bar and home indicator, iOS elastic overscroll, Android gesture navigation/back, real keyboard occlusion, system font scaling, VoiceOver/TalkBack, haptics, one-handed use in a gym, offline relaunch without connectivity, real backup recovery and destructive data loss. No account server, sign-in or sync flows, live site or real user records were used. Conditional planner combinations and storage failures were not exhaustively generated. No application source was changed.
