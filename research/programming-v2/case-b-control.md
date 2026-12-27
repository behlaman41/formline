# Does prioritizing biceps require starting with curls?

26 December 2026 · Controlled planning experiment, not a prescription

**No.** In [case B](00-brief.md), four sessions with the same 57 working sets, 12 direct biceps sets and the same weekly sets for every individual exercise can start with bench, squat, row and leg press. This establishes feasibility. It does not establish which week will produce more growth.

## What was held constant

Ran the production [planner](../../src/planner.ts) in memory with `defaultProfile()`, `goal = "specialize"` and `priorities.biceps = "emphasize"`. Assigned Mon/Tue/Thu/Fri for analysis because V1 does not read actual weekdays. Made alternative orders in memory; no user state or exercises changed. All comparisons hold rep ranges and effort (2 RIR) constant. The numbers after exercises are working sets. Time is V1's `dayMinutes` estimate, not measured gym time: five minutes of warm-up, a minute per slot and three minutes per compound or two per isolation set in these examples.

## Observations

1. **V1:** Mon cable curl → bench → pulldown. Tue incline curl → squat → accessories. Thu preacher curl → incline press → row. Fri leg press → Romanian deadlift → accessories. Day estimates 40/50/40/46 min. Direct biceps work on Mon/Tue/Thu; pulling also uses the elbow flexors on Mon/Thu.
2. **Order-only control:** move compounds before isolations, preserving their relative order. The same number of sets fit in the same time. Both pulling exercises now precede curls. Mon/Tue direct biceps work remains consecutive, as does the pattern of pressing one day and training triceps directly the next. A compound-first sort alone cannot decide whether to change that.
3. **Three-exposure alternative:** move Tuesday's incline curls to Friday after leg press and Romanian deadlift; move Tuesday's pushdowns to Monday after pulling and curls. Start Thursday with the row, then press, then preacher curl. Estimates 47/34/40/55 min. This only shifts the consecutive curl days to Thu/Fri. Every choice of three days from Mon/Tue/Thu/Fri includes at least one consecutive pair.
4. **Two-exposure alternative:** split the four incline curl sets into two on each upper day and put direct triceps work on pressing days. Verify by summing working sets by exercise ID and comparing with V1. Every total matched. The extra slot costs one estimated minute over the week.

| Day | Working order for the two-exposure alternative | Sets | Minutes |
|---|---|---:|---:|
| Mon | Bench 4 → lat pulldown 4 → cable curl 4 → pushdown 3 → incline dumbbell curl 2 | 17 | 52 |
| Tue | Back squat 3 → seated leg curl 2 → dumbbell lateral raise 3 → standing calf raise 3 | 11 | 34 |
| Thu | Seated cable row 4 → incline dumbbell press 4 → preacher curl 4 → overhead triceps extension 3 → incline dumbbell curl 2 | 17 | 52 |
| Fri | Leg press 3 → Romanian deadlift 3 → machine lateral raise 3 → seated calf raise 3 | 12 | 39 |

Wednesday and weekends are free. The upper days now place six direct biceps sets after four pulling sets. That concentration could reduce curl performance. Repeating incline curls late in two sessions is not necessarily the best use of the time. This is an adversarial comparison for the independent reviewer, not the proposed winner.

## What evidence can and cannot decide

- [Vilaça-Alves et al., 2014](https://pubmed.ncbi.nlm.nih.gov/25414749/) found fewer pulldown repetitions and higher perceived effort after biceps pre-exhaustion in 19 participants. Their curl and rest protocol was not this program: barbell curls, no intervening bench press. Do not assign a fixed penalty to V1 or infer a growth difference.
- [Nunes et al., 2021](https://pubmed.ncbi.nlm.nih.gov/32077380/) found exercise-specific strength advantages for earlier lifts, not a clear overall hypertrophy difference between orders. [RP's exercise-order guidance](https://help.rpstrength.com/hc/en-us/articles/43549578923415-Exercise-Order) supports compound-first for most intermediates while allowing intentional exceptions.
- The abstracts of [Schoenfeld et al., 2019](https://pubmed.ncbi.nlm.nih.gov/30558493/) and [Ramos-Campo et al., 2024](https://pubmed.ncbi.nlm.nih.gov/38595233/) do not establish a universal advantage to more frequent exposures or a particular split at equal volume. Neither settles this exact two-versus-three exposure decision.

**Decision to test:** prefer an order-only correction when it solves the user's problem. Change the weekly layout only for a stated reason: available days, time pressure, repeated performance or recovery problems, or user preference. Check what happens to the other muscles each time. Don't treat consecutive training as automatically harmful or a six-set concentration as a universal optimum.

**Field check:** record actual time, completed vs planned work, comparable pulling and curl performance at the chosen effort, late-set drops, next-exposure recovery, discomfort, skips and manual reorders. Mark a changed sequence as a new comparison context; do not interpret an immediate gain from moving a lift earlier as proof of progress. A short trial can establish usability and tolerability, not growth superiority.
