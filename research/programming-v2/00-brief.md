# Formline programming V2 · research brief

26 December 2026 · Research and program review, before production changes

**Question:** Can the planner give a muscle more useful work without automatically putting its isolation exercise ahead of the session's main lifts? Judge the entire week, not just the first slot. No live user history is available. These are synthetic examples, not the phone user's exact choices.

## Comparison profiles

Unless specified, use `defaultProfile()` in `src/planner.ts` (intermediate, full equipment, default muscles, no exclusions or recent sets, 2 RIR, four building passes). Focus means `goal: "specialize"` and the named priorities set to `emphasize`, with other priorities unchanged. Weekdays and unequal budgets are additional V2 preferences; document V1's inability to represent them. Assume days repeat weekly including the last-to-first boundary.

| Case | Inputs | What to challenge |
|---|---|---|
| A | Balanced, Mon/Tue/Thu/Fri, 60 min | Does each session have a clear purpose and a suitable first working lift? |
| B | A with biceps focus | V1 opens Upper A with four cable curls before bench and pulldowns, and a lower day with curls before squats. Can direct arm work improve on A without compromising pulling? |
| C | B, Mon/Tue/Wed/Thu | Does the planner respond to compressed recovery opportunities, or just relabel days? |
| D | A with biceps and triceps focus | V1 puts curls and pushdowns before bench. Compare a dedicated arm emphasis vs distributing work. |
| E | Beginner, balanced, Tue/Sat, 35 min, dumbbells and bodyweight only, no bench or pull-up bar | Avoid hidden equipment, explain shortfalls and preserve a manageable introduction. |
| F | Intermediate, chest focus, Mon/Wed/Fri, 45 min, cutting, recent chest 8 direct sets, exclude barbell bench press | Respect the exclusion, avoid default volume inflation and explain what is retained. |
| G | Advanced, side delts and biceps focus, Mon/Tue/Thu/Fri/Sat, 60/35/60/45/40 min | Compare default compound-first with an explicitly chosen specialization exception. |
| H | Two 20-minute days, only cables, quads and chest focus, all other defaults | Show infeasibility or compromises. Do not invent equipment, exceed the budget or silently drop priorities. |

## Evaluation rules

- Separate evidence (primary studies, syntheses, official product documents), coaching opinion, inspected code, observed runs, and proposed Formline policy. Link the specific source for each important claim. Mark abstract-only evidence and uncertainty. Do not infer RP internals. No live accounts or personal data.
- Compare V1, a simple compound-first reorder holding exercises and sets fixed, and a proposed redesigned week. Specify training and rest days, ordered exercises, working sets, reps or ranges, RIR, time assumptions and totals. Count each unilateral pair once for work and both sides for time. Show direct and indirect work separately. Label estimates, not simulated muscle growth.
- Non-negotiable for automatic plans: no unavailable or excluded equipment or movements, no silent time overruns, no silent loss of goals or manual locks, no arbitrary work added to use spare minutes. Respect missing evidence, discomfort, user control, offline operation, stable history, and a queue without calendar debt. Do not reorganize a live workout.
- Compare focus coverage, competing muscle demands, overlap across days, first working lift suitability, avoidable pre-fatigue, redundant movements, practical transitions, recovery opportunities, session length and spare capacity. Don't declare a winner from a single weighted score or greater volume. Give a concrete reason for each exception and a counterexample to each proposed rule.
- Before any implementation, independently review complete programs, challenge citations and calculations, reconcile conflicts, and produce a decision document with measurable acceptance cases. Distinguish what tests can verify from what requires personal field trials.

## Assignments

01 RP and coaching references · 02 sequencing and fatigue · 03 weekly design and complete programs · 04 exercise metadata · 05 indirect workload · 06 personalization · 07 independent critique after the other reports · 08 baseline and adversarial simulations. All production code, live builds, user plans and backups stay untouched during this phase.
