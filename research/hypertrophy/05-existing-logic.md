# 05. Existing logic audit

Date: 2026-12-24. Scope: what the code does. Nothing here shows that a rule is good for hypertrophy or matches RP.

## Bottom line

1. **Formline has progression functions, not a programme.** No planner, queue, rollover adapter, storage or UI is built. Goals, balanced growth, specialization and cutting have no runtime behaviour.
2. **Specialization barely exists, and can invert.** "Emphasise" adds one starting set and earlier placement. In the spec's own Example B, emphasised chest goes 11 → 12 sets and stops at a cap, while biceps goes 8 → 20.
3. **Volume rises by default.** Mezo's unanswered-feedback defaults evaluate to +1 set, applied per logged exercise.
4. **Load always steps up once the first set reaches `repLow`.** Reported RIR and later sets do not affect it.
5. **Cutting is absent from all three codebases.** The nearest state, "maintain", still adds load and still ramps to 0 RIR.
6. **Keep** the numeric utilities, stable slot IDs, reason codes and the session queue idea. **Revise** volume, emphasis, feedback and deload policy before building the adapter.

## Evidence labels and sources

| Label | Meaning |
|---|---|
| **Ran** | I executed the code with the stated input |
| **Suite** | Covered by an existing test that I ran and saw pass |
| **Static** | Read from source, not executed end to end |
| **Proposed** | Formline spec text or my recommendation, not behaviour |

| Prefix | Path |
|---|---|
| `F/` | This repository, as it was on that date |
| `M/` | Mezo at `731d88f`, an earlier private project of the same owner |
| `W/` | workout-app at `4b9e6f5`, another one |

Suites run on temporary copies: Formline 348 passed, Mezo progression package 538 passed, workout-app engine 617 passed. Mezo's API, database and app suites were **not** run, so its service findings are Static unless marked.

Formline's 17 shared engine files are byte-identical to Mezo's. A passing suite proves the code matches its authors' intent, not that the intent is right.

## 1. What is active, unused or missing

| Capability | Formline | Mezo | workout-app |
|---|---|---|---|
| Load/rep, volume and RIR rules | Exported, no app caller | Active at week rollover | Different rules, active |
| Emphasise/grow/maintain | Types only, plus a `maintain` flag (`F/src/engine/compute-next-week.ts:219`) | Active in builder | Active (`W/packages/engine/src/index.ts:2690`) |
| Split generator | **Missing.** Types remain (`F/src/engine/types.ts:242-517`) | Active (`M/packages/progression/src/mezo-builder.ts:455`) | Active, `composeWeek` (`:4220`) |
| Input for days or minutes | Proposed (`F/.specs/mvp/spec.md:12`) | User picks a template. No session-time input found | Both |
| Early deload and warnings | **Missing** | Active (`M/packages/progression/src/decision-layer.ts:403`) | Deliberately not fatigue-triggered |
| Starting sets and weights | **Missing** (`calibration.ts` not extracted) | Active | Active |
| Compound flag, reference ratios, joint stress and substitution data | **Dropped** from `F/src/library.ts` | Present in seed data | Separate library |
| Cutting | None | None | None. Goal is `hypertrophy` or `strength` (`:2482`) |

**Unused or broken wiring in Mezo**

- **"Target adjusted" explanation is normally unreachable.** Logging overwrites `targetWeight` with the actual weight (`M/apps/api/src/workout/workout.service.ts:383-394`). Rollover then compares the log with itself. Ran at function level: plan 52.5 and log 80 gives `anchorAdjusted: true`; after write-back the same log gives `false`. Service tests supply an unmodified plan, so they miss it.
- **The typo guard is defeated the same way.** Plan 50, log 800: the engine alone clamps to a 100 anchor and prescribes 102.5. After write-back it prescribes **820**. (Ran at function level; the service path is Static.)
- **Choosing a substitution does nothing.** The handler is an empty function (`M/apps/app/src/screens/ActiveWorkoutFocusScreen.tsx:247-248`).
- **`mav` never limits weekly progression.** It only caps starting sets. Growth runs to `mrv` (`F/src/engine/axis-b-volume.ts:124-127`).

## 2. Traces

All outputs are **Ran**. Unless noted: machine lift, 6-10 reps, 60 kg × 8 planned, 2.5 kg step, 3 RIR.

### Load and reps

| Input | Output | Why it matters |
|---|---|---|
| 60 × 8 at 3 RIR | 62.5 × 8 | Matches AC-008 |
| Same at **0 RIR** | 62.5 × 8 | Missed effort target ignored |
| Same at **8 RIR** | 62.5 × 8 | Large surplus ignored |
| Reps 8, 4, 3, 2 | 62.5 × 8, `met` | Collapse after set 1 ignored |
| First set 5 reps | 47.5 × 6, `regressed` | One bad set cuts load about 20% |
| 12 kg × 14, range 12-20, 2 kg step | 12 × 15 | Coarse steps fall back to reps |
| 12 kg × 20, same lift | 14 × 12 | Coarse jump at top of range |
| Pull-up × 12 with 10 kg logged | 0 kg × 12, hold | Added load is discarded. Progress stops at `repHigh` |

Cause: only `log.sets[0]` is read (`F/src/engine/axis-a-load-rep.ts:252`). RIR only separates `improved` from `met` (`:301-302`), and the volume matrix treats those two the same.

### Volume feedback (chest, starting at 10 sets)

| Input | Next week |
|---|---|
| Default answers, 2 exposures | 12 |
| Default answers, 2 sessions × 2 exercises, one record per exercise | **14** |
| Recovered early, 1 / 2 / 3 exposures | 12 / 14 / **16** |
| Still sore, then good | 11 |
| Good, then still sore | **10** |

- The same two answers give different totals because the MEV clamp runs after every step (`F/src/engine/fold-muscle-exposures.ts:85-96`).
- Higher frequency means faster growth, because the delta applies per exposure, not per week.
- Performance does not gate additions. `met` plus good recovery is enough.

### Skips (chest, 6 + 6 planned)

| Logged | Next week | Total |
|---|---|---|
| 6 + 6 | 6 + 6 | 12 (wanted 14, capped) |
| 6 + skipped | 5 + 5 | **10** |
| Skipped + skipped | 6 + 6 | 12 |
| 3 + 3 | 6 + 5 | 11 |

Skipping one exercise cuts volume, yet skipping both holds it. The baseline is logged sets, and a muscle with no feedback takes a separate carry-forward path (`compute-next-week.ts:221-234`).

### Unilateral work

Two unilateral side-delt exercises, 4 sets each, with a neutral (0) delta: next week is **6 + 6**. Eight sets count as 16 on input, then 16 is distributed as raw sets and capped at 12. Doubling happens on input (`fold-muscle-exposures.ts:42-46`) and is never reversed on output. This is a unit error whichever convention is chosen.

### Maintain and deload

| Input | Output | Issue |
|---|---|---|
| Quads maintain, 3 + 3; high joint pain, still sore, regressed feedback | 3 + 3 at **62.5 kg**, 2 RIR | Feedback ignored, load and effort still rise |
| Front delts maintain (`mv: 0`), one slot | **0 sets** at 62.5 kg | Slot survives with no work |
| Chest 6 + 6 at 100 kg → deload | 4 + 4 at 60 kg, 5 RIR | As designed |
| Quads maintain, 3 + 3 → deload | 3 + 3 at 35 kg | No set reduction |
| Forearms maintain, 1 + 1 → deload | 2 + 2 | **Sets double** in the deload |
| Triceps 4 × 2 → deload | 4 × 2 | No set reduction; two-set minimum exceeds MV |
| Complete week 5 (deload) | Week 6 **deload**, 35 kg | No path to a new block |

Mezo guards the last case by ending the block (`M/apps/api/src/mesocycle/mesocycle.service.ts:425-443`). I found no code there that carries results into the next block.

### Spec Example B across the block

Setup: planned-set baseline, one default (+1) record per muscle per session, two slots per muscle, and four each for biceps and triceps as the example table shows.

| Week | Chest (emph.) | Side delts (emph.) | Back | Biceps | Triceps | Total sets | Avg min/day at 3 min/set |
|---|---|---|---|---|---|---|---|
| 1 | 11 | 9 | 10 | 8 | 8 | 68 | 51 |
| 2 | 12 | 11 | 12 | 12 | 12 | 87 | 65 |
| 3 | 12 | 12 | 12 | 16 | 16 | 102 | 77 |
| 4 | 12 | 12 | 12 | **20** | **18** | 110 | 83 |

- Moving arm work to lower days to save time doubles arm frequency, and so doubles its growth rate.
- Chest hits the 6-sets-per-exercise cap (`axis-b-volume.ts:24`) after one added set.
- The plan breaks its 60-minute limit from week 2. A time check in week 1 alone is not enough.

### Delayed soreness in Mezo

I ran the extracted `toMuscleFeedback` function on two sessions with two chest exercises each, and `still_sore` reported at session 2.

- Expected: soreness applies to session 1.
- Actual: `[on_time, still_sore, still_sore, on_time]`. One answer penalises **both** sessions.
- Cause: each exercise log is an exposure (`mesocycle.service.ts:1176-1181`), and "next exposure" may be in the same session (`:1241-1248`).
- With one exercise per session the shift works. The suite covers that case only.
- The week's last exposure always becomes `recovered_on_time`, so soreness reported next week is never used (`:1213`, `:1245-1246`).

### workout-app comparison

| 60 kg, 6-10 reps, 3 sets | Next |
|---|---|
| 10/10/10 | 62.5 × 6/6/6 |
| 10/10/8 | 60 × 10/10/9 |
| 8/4/3 | 60 × 9/6/6 |

It checks every prescribed set and never lowers load. Volume is maintain 4, grow 10, emphasise 16 for every muscle, with at most two emphasised. Only emphasised muscles gain sets, earned by three consecutive sessions on target and withdrawn on a stall (`W/packages/engine/src/index.ts:2821-2960`, `:3241-3294`).

## 3. Goal support today

| Goal | What exists | Gap |
|---|---|---|
| Balanced growth | `grow` = MEV start, then feedback growth | Rates depend on frequency and slot count, not on balance. Indirect work earns no credit |
| Specialization | +1 set and earlier slots | No priority growth, no trade-off against other muscles, no cap on how many are emphasised |
| Maintenance | Sets fixed at MV | Load rises and RIR reaches 0. MV of 0 for front delts, glutes and abs assumes indirect work covers them |
| Cutting | Nothing | Needs an explicit policy. It must not silently reuse maintain |

## 4. Keep, revise, drop

### Keep

- `safety.ts`, increment rounding, coarse-step fallback, stable slot IDs and pure functions.
- Reason codes from progression functions, not from comparing two targets afterwards.
- From workout-app: queue on completed sessions, no backlog, and separate counts for sessions and elapsed days.
- Formline's immutable planned snapshot, planned-set baseline and neutral skips.

### Revise

| Area | Proposed change |
|---|---|
| Goal to split | Validate week 1 **and** projected peak for time and slot capacity. Spec both |
| Emphasis | Define a weekly set budget, how emphasised and other muscles differ in growth, and a limit on emphasised muscles |
| Volume step | One record per muscle per session, one bounded change per week. Combine raw signals before clamping |
| Missing feedback | Unknown means hold. Never substitute an answer that adds sets |
| Load step | Use RIR error and later sets, or state clearly that they are ignored |
| Unilateral | One unit throughout: one set = both sides. Convert only for display or time |
| Deload | Never exceed the muscle's last building-week sets. Allow removing slots |
| New block | Define load, volume and RIR separately (see conflict 6) |
| Maintain | Give it its own load and effort policy |

### Drop

- Direct use of `computeNextWeek` for rollover, as the MVP plan already proposes.
- Unilateral doubling, target write-back and per-exercise volume feedback.
- "RP" wording in copied comments and user-facing text unless the RP researcher confirms each claim.
- Unused builder and substitution types, unless their implementations are brought over too.

## 5. Risks in the current Formline plan

1. **Bypassing `computeNextWeek` also bypasses maintain.** The plan calls the fold directly (`F/.specs/mvp/plan.md:47`), but the MV rule lives in the orchestrator. Ran: a maintained chest at 8 sets with default feedback becomes 10, its MEV.
2. **"Week" has two meanings.** A block week is one pass through the queue, but landmarks are weekly. A 6-day plan trained 3 times a week takes two calendar weeks, halving the weekly dose while the app shows full volume. Deload also moves later.
3. **Late soreness collides with the frozen plan.** The next pass may start before every muscle's soreness is known. Each muscle needs a pending state and one final decision, stored once.
4. **No gap rule.** Reopening after months resumes the old load and RIR. workout-app resets a muscle's evidence after three weeks and labels that a convention (`:4634`, `:4688`).
5. **Queue position by count is unsafe after edits.** Five sessions done: a 4-day plan gives index 1, but deleting a day gives index 2. Keep Formline's next-day-by-ID proposal.
6. **Edited exercises have no progression rule.** Swaps, new slots and changed set counts need explicit history and baseline handling.
7. **Fatigue handling is thin.** Formline lacks Mezo's early deload, and the volume rule cannot see systemic fatigue or overlap such as deadlifts and hamstring work.

### Portability

| Source | Reuse | Do not copy |
|---|---|---|
| Mezo engine | Pure TypeScript, already runs here | Assumes kg, one muscle per exercise and complete weeks |
| Mezo builder | Validation checks | Alphabetical exercise choice. Ran: emphasised chest gets bench press then **cable fly** as its only two lifts |
| Mezo decision layer | Structured reasons | Thresholds, until reviewed |
| Mezo service | Transaction and retry ideas | Prisma-bound code. It also rejects a week whose days or slots changed (`mesocycle.service.ts:1133-1197`), which conflicts with free editing |
| workout-app | Queue, gap and replay concepts | Its muscle list differs: one `Delts` group and `Lower back`, no side/rear split or traps. Needs a mapping |

Licensing was not checked for either clone.

## 6. Conflicts for evidence review

The code cannot settle these. The science and RP researchers should.

1. **Volume numbers.** Chest maintain is 8 in Mezo and 4 in workout-app. Mezo's table carries a TODO to verify (`M/packages/db/prisma/seed.ts:892-895`).
2. **Volume driver.** Mezo uses pump and soreness. workout-app rejects both and uses logged performance.
3. **Set counting.** Direct sets only, or partial credit for indirect work? Do unilateral sets count once?
4. **Effort.** Is a ramp to 0 RIR suitable for every exercise, for maintenance and for a cut?
5. **Deload.** Scheduled, triggered or offered? Mezo cuts sets and load; workout-app cuts sets only.
6. **New block.** AC-012 says to start "from the last building week". Is that load only? Carrying volume too would start Example B's biceps at 20 sets, its MRV.
7. **Load rule.** Weekly load increases from set 1, or double progression across all sets?
8. **Cutting.** What should change: volume, load expectations, RIR, exercise choice or deload frequency?
9. **Citations inside workout-app** are unverified here and must not be passed on as evidence.

## 7. Tests to write first

These extend the pitfalls already listed in the MVP plan. All are Proposed.

- An emphasised muscle never ends a block with a smaller relative increase than a `grow` muscle unless a shown constraint caused it.
- Peak-week time and per-exercise capacity are checked before a plan is accepted.
- Unanswered feedback never adds sets.
- Reordering identical feedback does not change the weekly result.
- Deload sets are never above the last building week.
- A maintained muscle stays at its maintenance target through the adapter.
- Late soreness changes one muscle once, including after a reload.
- A slow queue pass shows actual weekly dose, not planned dose.

## Limits

- Example B assumes identical +1 feedback every session. Real answers would differ. It shows what the rules allow, not a forecast.
- Mezo's builder was run with every exercise marked non-compound, because Formline's library lacks that field. Selection order does not use it.
- No database, API or phone journey was run.
