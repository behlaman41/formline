# Formline Training Methodology v1

**Decision draft · 24 December 2026 · Research complete, product rules pending review**

Formline helps one person plan and log hypertrophy training offline. The user chooses muscle priorities and available time. Formline proposes an editable program, explains the next target, and asks before changing the amount of work. The approved [Neon prototype](../../design/round-4/neon.html) remains the visual direction.

**Recommendation:** progress reps or weight within a sustainable plan. Keep set counts stable unless there is a clear reason to change them. A well-executed workout should open a path to progress even when the user follows the prescription exactly.

This document reconciles six research reports. It proposes changes to the [MVP spec](../../.specs/mvp/spec.md) and [earlier decisions](../../.specs/mvp/decisions.md). It does not approve those changes or describe a working app. All numerical defaults below are Formline proposals for testing. No agent observed a live RP account, and the public documentation leaves important formulas unspecified.

## What the user would see

> **Bench press · 100 kg · 8–9 reps · keep 2 in reserve**  
> Twice you completed 8 reps with about 2 left. Try a ninth if you can keep the same effort. Eight is fine if that is where you need to stop.

The previous two sessions must be comparable, including later working sets. If the ninth rep is too much, repeating eight at the intended effort counts as following the plan. A failed experiment should not trigger a weight reduction.

> **Chest · keep 12 sets**  
> You completed 6 of 12 planned sets. We’ll keep the plan unchanged until we have a complete round of workouts to compare.

> **Side delts · one more set available**  
> You finished the planned work and recovered early. One extra set on Thursday would bring the session to about 55 minutes. **Add one set** / **Keep current plan**

These examples illustrate suggestions, never promises of muscle growth. Every change has an explanation, an override and an undo option.

## 1. Build a program from goals

Ask about available days, time on each day, experience, equipment and weight increments, excluded movements, and optional recent training. Ask for a goal per muscle. Treat training in a calorie deficit as a separate setting. The planner can suggest fewer days than available. Respect an explicit preference to use particular days.

| Goal | Starting allocation | How it changes |
|---|---|---|
| Balanced growth | Distribute work across the selected muscles | Progress reps or load first. Consider extra sets only when warranted. |
| Emphasize | Reserve a larger share of available time and early exercise slots for selected muscles | Give those muscles first choice of feasible additions. Show which other work must move or shrink. |
| Maintain | Start from an editable maintenance allocation | Hold sets outside growth rules. Adjust load to preserve the chosen rep range and effort, without chasing more volume. |
| No direct work | Allocate zero direct sets | Show incidental work separately. Never impose a minimum. |
| Training during a cut | Begin with recent tolerable work where available | Keep sets stable by default. Allow load or rep progress. Require explicit opt-in before offering more sets. |

**Starting amounts.** Prefer recent comparable, completed training that the user says was manageable. Otherwise show an editable starter plan flagged as provisional. The library’s muscle landmarks are estimates. Avoid imposing a fixed lower bound, an automatic four-set premium, or an assumed personal maximum. The exact starter table by experience and available time still needs selection and testing.

**Scheduling.** Compare several suitable layouts, including full body, upper/lower and mixed days. Eliminate layouts that violate equipment, exclusions, required days or time. Rank the rest by priorities covered, fit for other goals, recovery spacing, and room to progress. Keep user edits locked when regenerating. If no layout fits, identify the shortfall and offer specific choices such as moving an exercise, changing a priority, or extending a day. Never silently remove work.

**Check every day again after every change.** Include warm-ups, equipment changes, rest and both sides of unilateral exercises. Replace rough duration estimates with observed pacing when available. Check exercise slots as well as minutes. If two chest slots each fit six sets, a 13th needs another slot or a revised plan. An unrelated muscle should not inherit the time by default.

**Stress test.** With four 60-minute days, the [balanced example](03-program-design.md#1-balanced-growth) initially uses 196 minutes. Under its simplified timing assumptions, two rounds of adding one set to each of eight muscles use 234 minutes. The two lower days alone need 126 of their available 120 minutes. Move work with consent or hold the additions, even though the weekly total fits. This is a test case, not a forecast.

## 2. Log enough to make a decision

- Record planned and actual weight, reps, set status and exercise setup separately. Preserve the original plan when a user makes an edit.
- Ask for estimated reps in reserve (RIR) on the first working set, with **Not sure** available. A target of 2 means stopping when the lifter estimates they could do about two more reps. Use a steady, editable target around 1–3 RIR, initially 2, with no mandatory progression to failure.
- If a set ends early, ask only what matters for the next decision. Distinguish reaching the effort target, being unable to continue, interruption, discomfort and uncertainty.
- At the last exercise for a muscle, capture workload and any discomfort. Make pump optional. At the next exposure, ask how the muscle recovered. Attach that answer to the previous exposure exactly once. Never fabricate a favorable default.
- Count a completed left/right pair as one set for volume and both sides for time. Record unequal sides independently. One unfinished side makes the set partial. Show indirect work separately without converting it into automatic set changes.

## 3. Decide the next exercise target

**Proposed first version.** Use a rep range and a small optional test before increasing weight. This departs from RP’s usual weekly load-first progression. It avoids making a noisy estimate of maximum strength the deciding factor. No runtime AI service is required.

Apply the first relevant guard before suggesting progress.

1. **User choice or discomfort.** Preserve manual changes. If the user reports new or worsening discomfort, suppress the increase and offer to stop, skip or change the movement. Do not diagnose the cause.
2. **Calibration.** For a new exercise or materially different setup, leave the starting load blank. Let the user choose and correct it. Collect two comparable completed exposures before suggesting progression. Exclude calibration from plateau and fatigue conclusions. The two exposures may establish the first rep-test baseline.
3. **Insufficient evidence.** Hold if the comparison set is missing, was interrupted, has unknown effort, or the exercise is incomplete. Never promote a later set into the missing first set. After repeated unknown effort, offer a manual target review so the user can still progress.
4. **Unexpected difficulty.** If the lifter reaches failure against a positive reserve target, misses the range, or later sets fall unusually far below their own comparable pattern, withhold increases. Ask about rest, effort or a changed setup. A single event does not trigger simultaneous load and set cuts. Repeated difficulty plus supporting evidence can prompt a smaller load or easier session for approval.
5. **Progression opportunity.** After two comparable, complete performances meeting the current target at the intended effort or easier, offer one more rep on the first working set within the range. Keep other targets stable. Once confirmed, use the achieved rep count as the new baseline. An unachieved optional rep never counts as a miss. If repeated attempts stall, offer a review of rest, setup or rep range.
6. **Top of the range.** After two such performances at the upper end, offer the smallest available increase and restart near the lower end at the same effort. If the equipment jump is large or unfamiliar, offer a wider rep range or an explicit load trial with a fallback. Do not invent unavailable weights or automatically raise both weight and reps.

Use actual weight available on that machine or implement. Track assisted, bodyweight and added-weight movements separately. Compare the same movement, setup and similar exercise order. A harder effort alone is insufficient evidence of improvement.

| Example for a 6–10 range, prescribed 100 kg × 8 at 2 RIR | Proposed next action |
|---|---|
| Two complete sessions at 8 with 2 left, later sets stable | Offer an optional ninth rep at 100 kg, same effort. |
| 8 with none left | No increase. Hold the load and stop at the intended effort even if that means fewer reps. |
| 6 with 4 left, interrupted | Keep the prior target. Do not infer improved capacity or regression. |
| 8, 4, 3, 2 against four planned sets of 8 | Hold load and volume, ask what changed. |
| Two complete sessions at the top of the range with reserve | If available and suitable, offer 102.5 kg at the lower end. Allow a return to 100 kg. |

**Why the earlier calculation changed.** With constant effort, the [original proposal](04-adaptive-progression.md#core-comparison-demonstrated-capacity) estimates capacity as 8 + 2 = 10. It requires 11 for a ninth rep and predicts only about 9.02 at 102.5 kg against 10 required. Both options fail every time the target is met exactly. Another example requires 10 and produces 9.975. Remove the strict formula from the decision. Revisit estimates only if replay data shows a benefit.

## 4. Decide muscle volume separately

A training week means one pass through the scheduled workouts. Track elapsed days and actual sets over the last seven days separately. Finishing a pass does not prove the user completed all the planned sets.

**One decision per muscle per pass.** Review all exposures together. Wait for the last relevant recovery answer before offering an addition. If the next session has started, leave logged work intact. Apply any approved change to remaining future work only. Do not count delayed feedback again. If there is no suitable slot, leave the plan unchanged.

| Signal | Proposed decision |
|---|---|
| Missing, partial or contradictory data, frequency change, or a single bad day | Hold. A completed exercise can still earn a rep suggestion if its own evidence is sound. |
| Work is productive and manageable, with ordinary recovery | Hold. A low pump alone changes nothing. |
| All work complete, stable performance, consistently easy workload and early recovery, growth goal, sufficient time and slots | Offer at most one extra direct set for that muscle across the entire pass. Require approval. |
| Repeated poor recovery plus declining comparable performance or excessive workload | Offer a lighter session or one fewer set. Explain the signals and let the user choose. |
| Several affected muscles across repeated sessions | Offer a block review and an earlier deload. Avoid automatic fatigue diagnoses. |

Discomfort and incomplete data veto additions. An increase is a ceiling on an offer, never a weekly quota. Recheck every accepted change against shared time. Preserve the user's priority order when two muscles compete for the same time. Avoid stacking an extra set and a harder target on the same exercise at once.

## 5. Manage interruptions and blocks

- **Missed day.** Keep the next unfinished workout in order with no backlog. Explicit skips advance the queue and preserve the affected baseline. After a gap such as ten days, offer a check-in before reusing loads. Avoid automatic penalties based on calendar time.
- **Schedule edit.** Preserve total planned sets unless the user changes them. Redistribute only where feasible and confirmed. Restart affected recovery comparisons after a frequency change. Keep unaffected history.
- **Deload.** Suggest four building passes and a lighter fifth as an editable starting schedule. Allow an earlier, later or skipped deload. Reduce work relative to actual building work, with no minimum that raises sets. Start with a comfortable earlier load and easier effort. Avoid a fixed prescription of 60% of the last working weight. End the block exactly once.
- **Next block.** Offer to copy goals, exercises and equipment. Restore the selected starting set allocation. Suggest loads from recent comparable normal sessions at the new effort target. Exclude deloads, partial work and flagged performances. Recalibrate changed exercises. Show the user what carried over and why.

## 6. Evidence and corrections

| Basis | What it supports | What remains a Formline decision |
|---|---|---|
| [RP builder](https://help.rpstrength.com/hc/en-us/articles/43746837058583-Building-a-Mesocycle) and [progression guide](https://help.rpstrength.com/hc/en-us/articles/43864744488599-Hypertrophy-App-Progressions) | Muscle priorities, editable workouts, weight or rep changes, and feedback-driven sets | Ranking candidate schedules, reps first, optional pump, and a one-set offer with approval |
| [RP dieting guide](https://help.rpstrength.com/hc/en-us/articles/45290372340759-Training-While-Dieting-with-the-RP-Hypertrophy-App) | RP suggests broad emphasis while dieting | Starting from tolerated work and disabling additions unless enabled |
| [RP block length](https://help.rpstrength.com/hc/en-us/articles/43549555189399-Change-the-Length-of-Your-Mesocycle) and [deload](https://help.rpstrength.com/hc/en-us/articles/45081499825175-Deload-Week) | A user can move the final lighter week. RP describes weights around week one. | Skipping it, the proposed effort target and exact carryover rules |
| [Plotkin et al.](https://pubmed.ncbi.nlm.nih.gov/36199287/) and [Halperin et al.](https://pubmed.ncbi.nlm.nih.gov/34542869/) | Rep and load progression were both viable in a short lower-body trial. Effort estimates vary. | Two exposures, precise thresholds and the sequence of offers |
| [Enes et al.](https://pubmed.ncbi.nlm.nih.gov/37796222/) and [Bartolomei et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC11343444/) | Adding sets improved squat strength in the former, with uncertain differences in hypertrophy. The latter found no clear advantage from recovery-based volume changes, with nonrandom groups. | Holding volume by default is a conservative choice. Neither trial validates the full feedback rule. |
| [Murphy and Koehler](https://pubmed.ncbi.nlm.nih.gov/34623696/) | Energy deficits impaired lean mass gains. The difference in strength gains was statistically inconclusive. | Stable performance is useful feedback but cannot establish muscle retention. |

The reports are a targeted review, often of abstracts. The reviewer’s noise simulation illustrates sensitivity to assumptions. Its percentages do not estimate an individual lifter’s risk. The unvalidated starter values, first-set prompts and extra-rep test need evaluation with real logs.

## 7. What must change before implementation

Keep the planning records, stable exercise IDs, separate prescriptions and actuals, completion-based queue, explanation codes, export and offline requirements. Reconsider the earlier acceptance of Mezo’s progression policy. Its service defaults and duplicate soreness handling are legacy risks. Formline has no production service applying those defaults. The extracted functions themselves still demonstrate effort-insensitive increases and volume counting issues.

| Existing expectation | Proposed replacement for the next spec revision |
|---|---|
| AC-002, fixed splits and set counts | Same availability with different goals changes allocation. Every day fits or the user sees explicit trade-offs. |
| AC-007, unchanged session after a pause | Preserve workout identity and order. Offer a transparent load check. |
| AC-008, automatic increase after 60 kg × 8 | Distinguish effort, later sets, missing information and a repeatable path to a rep test. |
| REQ-009, AC-009–011, session adjustments | Collect session feedback, decide once per muscle per pass, and count completed pairs correctly. |
| REQ-010, AC-012, mandatory ramp and fixed deload | Editable effort, movable deload, separate load and volume carryover. |

Before connecting any engine to the UI, convert the [16 review cases](06-independent-review.md#minimal-acceptance-cases) into proposed examples with explicit inputs and expected outputs. For R-03, crossing the 9.975 estimate must have no effect by itself. For R-16, changing estimated RIR by one must never cause a jump of multiple equipment steps. Add cases for repeated unknown effort, declining the extra-set offer, delayed feedback applied once, and two competing additions with only one slot free. Replay a full block and the next start for each goal. These checks have not been run against the proposed rules.

**Decisions for review.** Agree on rep-first versus load-first progression, approval for extra sets, and whether a cut disables additions by default. Then choose starter ranges, large equipment-step criteria, comparable-session rules, how to flag unusual later sets and timing for return check-ins. Keep automatic plateau diagnosis, learned volume ceilings, injury prediction and automatic early deloads out of v1.

## Research record

[01 · RP product behavior](01-rp-methodology.md) · [02 · Exercise science](02-exercise-science.md) · [03 · Program design](03-program-design.md) · [04 · Adaptive progression](04-adaptive-progression.md) · [05 · Existing logic](05-existing-logic.md) · [06 · Independent review](06-independent-review.md)
