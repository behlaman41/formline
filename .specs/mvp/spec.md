# MVP spec: formline

## User and result

One person training for muscle growth, logging on their own phone. Success: they get a sensible editable split, complete sessions without a signal, and understand why the next targets changed.

### Personalized split extension

Someone who has never counted weekly sets can choose a personalized split, a template (empty or filled around their priorities), or blank days, then review and save an editable week. The same paths work from New plan. Success is the selected first workout on Today, with History kept and no replacement without confirmation.

- PS1: Ask about duration, recent consistency and familiarity, allow an override and a shorter first-timer path. Infer a starting volume from the answers, available time, days and priorities without requiring logs or strength numbers.
- PS2: Offer up to three genuinely different feasible weeks, explain the recommendation and any missing work, and honor equipment, order and time constraints. Never silently fill a template with another layout.
- PS3: Keep the draft, active plan and alternate suggestions distinct. Back, failed writes, incomplete days and missing exercises must have a way out.
- PS4: An optional recent compound set can inform the first weight for that exercise only. No max test, body statistics, inferred strength rank, AI, new service or silent progression.

## Requirements

| ID | Requirement |
|---|---|
| REQ-001 | Use the approved Neon Round 4 plan and workout direction across all screens. |
| REQ-002 | Setup asks for goal, days per week, minutes per session, experience, equipment, priority muscles and exercises to avoid. Nothing about the user is prefilled as fact. |
| REQ-003 | Rank feasible schedules by goals and available time. Explain the choice and any trade-offs. |
| REQ-004 | Days can be added, removed, renamed and reordered. Exercises can be added, removed, swapped and reordered, and their sets edited. Warnings do not block a valid edit. |
| REQ-005 | The next session comes from a completion queue. No backlog, missed-day count or streak. |
| REQ-006 | Sets record weight, reps and RIR. Planned targets are stored separately from actual results and never overwritten. |
| REQ-007 | Planning, logging and progression work offline. A reload resumes the active session. |
| REQ-008 | Routine rep and load targets adapt to comparable complete performances, effort and later sets. Users can overwrite them. |
| REQ-009 | Gather feedback per muscle per session. Offer at most one set change per muscle per pass with lifter approval and a time check. |
| REQ-010 | Begin with four building passes at a configurable 2 RIR and a movable lighter fifth. Include a next-block handoff. |
| REQ-011 | Each changed target shows its reason. |
| REQ-012 | The app can be installed and opened offline after its first load. |
| REQ-013 | Data can be exported to a file and restored. |

Accessibility: 44 px minimum touch targets, labelled controls, WCAG AA contrast, reduced-motion support, and no meaning carried by colour alone.

## Program and progression

The [build contract](build.md) and [methodology](../../research/hypertrophy/training-methodology-v1.md) define the current behavior. The [initial proposal](initial-proposal.md) is historical. Preserve the approved direction and completion queue. Use guided autonomy and explain each change in language a lifter can act on.

A pass is a trip through the scheduled days. A completed or explicitly skipped session advances the queue. Time off creates no debt. Never assume recovery or invent a weight. Keep actual results separate from the plan. Preserve history through edits, deloads and new blocks.

## Edge cases

- No matching exercise: name the muscle and offer to change equipment or remove the slot.
- No load history: show a blank weight and help the user find one. Never invent it.
- Plan edited mid-block: keep past sessions unchanged and resolve the next day by its ID, not its position.
- Storage failure: keep the entry on screen and say it is not saved.

## Non-goals

Accounts, cloud sync, social features, coaching chat, nutrition, wearables, medical advice and native apps.

## Acceptance criteria

| ID | Check |
|---|---|
| AC-001 | The user has approved a mockup direction in writing. |
| AC-002 | Different goals at equal availability change the allocation. Respect time, equipment and exclusions or explain what cannot fit. |
| AC-003 | Every suggestion shows its reason, and setup starts with no assumed personal data. |
| AC-004 | Day and exercise edits survive a reload, and untouched slots stay unchanged. |
| AC-005 | A session can be started, logged and finished in airplane mode. |
| AC-006 | A reload mid-session loses no confirmed set, and planned values still match the original plan. |
| AC-007 | After a 10-day pause the next workout stays in order with no backlog. Explain any suggestion to revisit load. |
| AC-008 | Two comparable successes lead to a rep opportunity and eventually a weight step. Failure, unknown effort or unusual later-set collapse blocks the increase. |
| AC-009 | 5 unilateral sets, logged as 5 per side, count as 5 when planning next week. |
| AC-010 | Skipping an exercise holds its target and does not reduce that muscle's planned volume. |
| AC-011 | Combine feedback for a muscle once per pass, including delayed recovery. Extra sets require confirmation and remaining time. |
| AC-012 | A deload never adds sets or repeats indefinitely. A new block returns to starting volume and uses comparable normal loads. |
| AC-013 | The installed app opens offline. |
| AC-014 | Export, clear and restore returns the same plan, history and next session. |

## Focused training and logging

| ID | User-visible check |
|---|---|
| AC-015 | A new Specialize plan defaults to Focused. With a full gym, four 60-minute days on Mon/Tue/Thu/Fri, intermediate experience and side delts and calves emphasized, push starts with presses followed by a fly, triceps and one lateral raise. Pull pairs back with biceps. |
| AC-016 | Generated focused days fit the selected equipment and time. Each day has at most one lateral raise, elbow curl and calf raise. Missing priority work is disclosed. Manual edits remain possible and restoring suggested order preserves the focused grouping. |
| AC-017 | A new plan keeps history. The default starts normal weight suggestions from new logs. Earlier comparable lifts can be included by choice. Existing discomfort guidance is preserved. |
| AC-018 | Plan explanations and workout details open on demand. The next workout opens on the saved plan. A warning about discomfort stays visible on the workout. |

## V4 · Workout experience

A returning lifter can review a focused split, start today's workout, read the last set and current draft at a glance, adjust weight, reps and effort, and finish without losing history. If equipment is busy, the lifter can change an unlogged movement for today without editing future sessions. Keep prior backups, manual overrides, comfort warnings and deloads intact. No changes to split selection, progression rules, accounts or notifications.

## Volume levels

| ID | User-visible check |
|---|---|
| AC-019 | A new plan without a chosen level starts lean for beginners and standard for intermediate and advanced lifters, and records the level. High is only used when chosen. Recent weekly sets for a muscle win over the level. |
| AC-020 | A plan or backup saved without a level opens, edits, continues and restores with the same numbers as before. An unknown level is rejected. |
| AC-021 | In a specialization no other growing muscle is asked for less than its minimum. Back stays at 10 sets for an intermediate lifter. |
| AC-022 | No day exceeds its minutes, or 8, 10 or 12 direct sets per muscle for lean, standard and high. Ten to twelve chest sets become two presses and a fly. |
| AC-023 | A push day has at most one lateral raise. Any other focused day has a second lateral raise, curl or calf raise only above lean, and only when six sets on every day open to that muscle cannot hold the week. |
| AC-024 | When a level does not fit, the plan names each muscle that falls short and why: time, days or exercises. It suggests more minutes or another day only when that helps, with the same number of minutes the volume options give. |
| AC-025 | Formline does not offer an extra set that takes a muscle past the top of its weekly range, and says why. A focus has a higher top than other muscles, except on a cut or when the others keep their full volume. |
| AC-026 | With at least two completed normal weeks, usual weekly sets can be read from the log. Lighter weeks, weeks with less than 80% of their planned sets, skipped sets and single sides are left out. |
| AC-027 | In a focused week, arms and shoulders go on a leg day only when no other day suits them and has room. The plan then names the day and says why. |
| AC-028 | For the same inputs, no muscle gets fewer sets at a higher level than at a lower one. |
| AC-029 | A growing muscle with one suitable day in a focused week is asked for no more than that day may hold. One set over the cap never adds a day. |
| AC-030 | When recent weekly sets decide a muscle, the notes say so and say the level does not change it. |
| AC-031 | Above lean, for intermediate and advanced lifters, a push day opens its triceps work with a close-grip press or dip when it has two triceps lifts, fewer than three heavy presses before it, and time for the rests. Chest work, fly included, comes first. |

AC-024 and AC-026 describe the engine. Choosing a level and starting from logged training in setup are a separate task.

## Swapping an exercise

| ID | User-visible check |
|---|---|
| AC-032 | Every planned exercise on Today, in Plan and in an open workout with nothing logged for it can be swapped from one sheet. It lists only exercises for the same muscle that the person can do and that the workout does not have yet, with the same movement first. A close match hidden by the equipment setup is mentioned. |
| AC-033 | **Just today** changes the open workout only. It is offered when a workout with nothing logged for that exercise is open. |
| AC-034 | **From now on** replaces the exercise in every workout that has it. The week, deload timing, other exercises, set counts and history stay as they are. The replacement starts without a borrowed weight, or from its own history. |
| AC-035 | An open workout follows a lasting swap unless a set of that exercise is logged. Logged sets are never rewritten. |
| AC-036 | With **My gym doesn’t have…** on, the old exercise stays out of new plans and swap lists. Plan lists it under **Exercises you avoid**, where it can be allowed again. |
| AC-037 | A lasting swap can be undone from its message, also during a workout, and later by choosing the original in the sheet. |
| AC-038 | A replacement keeps its place in the workout, unless it would newly break an ordering rule. Then it moves only as far as the rule needs. |
