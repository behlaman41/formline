# Goal-driven program design

Research and planning only, 2026-12-24. Nothing here is implemented or approved. Reviewed against [ROADMAP](../../ROADMAP.md) and the [MVP spec](../../.specs/mvp/spec.md), [plan](../../.specs/mvp/plan.md), [decisions](../../.specs/mvp/decisions.md) and [tasks](../../.specs/mvp/tasks.md).

**Evidence labels**

- **[RP]**: stated on an official RP page I could read.
- **[RP excerpt]**: official RP help page that blocked direct reading (HTTP 403). Known only through search excerpts, so check it by hand before relying on it.
- **[Study]**: independent literature. I read abstracts, not full texts.
- **[Repo]**: read from or run against formline's code.
- **[Design]**: a formline assumption proposed here. Not RP's method and not a research finding.
- **[Unknown]**: not established by anything found.

## Conclusions

1. **Choose muscle targets first, then the split.** Days per week should be a limit, not a lookup key. Split and full-body routines grow muscle similarly when volume is equal, so the split is mainly a tool for fitting work into sessions.
2. **Ask for two things separately:** a priority for each muscle (Emphasise, Grow, Maintain, No direct work) and a phase (gaining or steady, or cutting). "Maintain everything" is just every muscle set to Maintain.
3. **A new goal does not always need a new split.** Balanced growth and a cut can start with the same week. What differs is how volume changes later.
4. **Check the whole block, not just week 1.** The balanced example below fits in week 1. With the current engine and good feedback, one of its days passes 60 minutes in week 2.
5. **Two engine conflicts need an adapter rule before the planner is built:** Maintain targets get raised to growth volume, and training a muscle more often makes its volume climb faster.
6. **When goals do not fit, say so and offer choices.** Never trim silently.

## What the evidence supports

### Split and frequency

| Finding | Source | Use in formline |
|---|---|---|
| Split and full-body routines gave similar growth with equal volume (14 studies, 392 people) | [Study] [Ramos-Campo 2024](https://pubmed.ncbi.nlm.nih.gov/38595233/) | Pick the shape by fit and preference |
| With equal volume, frequency did not meaningfully change growth (25 studies) | [Study] [Schoenfeld 2019](https://pubmed.ncbi.nlm.nih.gov/30558493/) | Twice a week is a sensible default, not a requirement |
| Frequency's effect on growth was compatible with negligible, while more volume helped with diminishing returns (67 studies) | [Study] [Pelland 2026](https://pubmed.ncbi.nlm.nih.gov/41343037/) | Spend scarce time on useful sets first |
| Choose days you can realistically complete. A consistent 3 or 4-day plan usually beats a missed 5 or 6-day one | [RP] [How to train for any goal](https://rpstrength.com/blogs/articles/how-to-train-for-any-goal) | Treat availability as a ceiling |
| Most people recover from chest 2 to 4 times, quads 2 to 5 times and calves 3 to 6 times a week | [RP] [Chest](https://rpstrength.com/blogs/articles/chest-hypertrophy-training-tips), [quads](https://rpstrength.com/blogs/articles/quad-hypertrophy-training-tips), [calves](https://rpstrength.com/blogs/articles/calves-hypertrophy-training-tips) | Allow different frequencies per muscle |

### Volume

| Finding | Source | Use in formline |
|---|---|---|
| RP calls its landmarks "starting points, not gospel" | [RP] [Volume landmarks](https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth) | Show them as editable estimates |
| RP cites a maximum of 8 to 12 sets per muscle per session | [RP] [Chest](https://rpstrength.com/blogs/articles/chest-hypertrophy-training-tips), [back](https://rpstrength.com/blogs/articles/back-hypertrophy-training-tips) | Warn above 8, stronger warning above 12 [Design] |
| Beyond about 11 fractional sets per session, extra growth was not reliably detectable. The authors urge caution | [Study] [Remmert 2026](https://pubmed.ncbi.nlm.nih.gov/43155272/) | Supports a warning, not a hard cap |
| Raising each trained person's own previous volume by 20% beat a standard 22 sets (16 people, thigh muscle) | [Study] [Scarpelli 2022](https://pubmed.ncbi.nlm.nih.gov/32108724/) | Prefer logged volume to a table once history exists |

**The library's landmarks do not match RP's current guides.** `src/library.ts` holds single numbers; RP publishes ranges for intermediate lifters.

| Muscle | Library MV / MEV [Repo] | RP guide MV / MEV [RP] |
|---|---|---|
| Chest | 8 / 10 | [2–4 / 4–6](https://rpstrength.com/blogs/articles/chest-hypertrophy-training-tips) |
| Quads | 6 / 8 | [2–4 / 4–6](https://rpstrength.com/blogs/articles/quad-hypertrophy-training-tips) |
| Triceps | 6 / 8 | [0–4 / 4–6](https://rpstrength.com/blogs/articles/triceps-hypertrophy-training-tips) |
| Calves | 6 / 8 | [2–4 / 4–6](https://rpstrength.com/blogs/articles/calves-hypertrophy-training-tips) |
| Biceps | 6 / 8 | [6–8 / 8–10](https://rpstrength.com/blogs/articles/bicep-hypertrophy-training-tips) |

RP is not consistent with itself either: its landmarks article gives a general MV of [about 6 sets](https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth). The examples below keep the library values so they can be compared with the spec. Lower values would make many more goals fit, so this choice matters.

### Indirect work

- [Study] Counting an indirect set as half a set fitted growth data better than counting it as zero or one ([Pelland 2026](https://pubmed.ncbi.nlm.nih.gov/41343037/)). The same group says the 0.5 is [not empirically derived](https://pubmed.ncbi.nlm.nih.gov/43155272/).
- [RP] RP counts only sets where the muscle is the prime mover or is isolated, and says its landmarks [already factor in](https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth) indirect work. Its triceps numbers rise if [pressing is reduced or removed](https://rpstrength.com/blogs/articles/triceps-hypertrophy-training-tips). More back work means [less direct biceps work may be needed](https://rpstrength.com/blogs/articles/bicep-hypertrophy-training-tips).
- [Study] Compound lifts are an uneven substitute for direct arm work:
  - Similar results: [pulldowns or curls in untrained men](https://pubmed.ncbi.nlm.nih.gov/26446291/), and [adding isolation work in 20 trained men](https://pubmed.ncbi.nlm.nih.gov/26244600/).
  - Curls ahead: [curls against rows in 10 untrained men](https://pubmed.ncbi.nlm.nih.gov/31268995/).
  - Bench press alone grew the triceps long head [less than programs with triceps extensions](https://pubmed.ncbi.nlm.nih.gov/32149887/).

**Recommendation [Design]:** compare direct sets with the landmarks, because that is how RP defines them. Show indirect sets separately at 0.5 as an estimate. Do not subtract them from direct targets, which would count them twice. Use them to explain fatigue, to warn when pressing or pulling is removed, and to choose what to cut first.

### Priority placement and specialisation

- [Study] Exercise order had no detectable effect on growth. Strength improved most in the lifts done first ([Nunes 2021](https://pubmed.ncbi.nlm.nih.gov/32077380/)). Putting priorities first is reasonable because they are done fresh and survive a shortened session [Design]. Do not claim it builds more muscle.
- [RP] Muscles can be set to [Emphasize, Grow or Maintain](https://rpstrength.com/blogs/articles/how-to-train-for-any-goal). RP's higher "primary priority" landmarks apply when other muscles are [reduced substantially](https://rpstrength.com/blogs/articles/chest-hypertrophy-training-tips).
- [RP] One arm program starts at about [12 weekly sets per arm muscle](https://rpstrength.com/blogs/video-guides/the-new-blueprint-for-massive-arms), uses three arm days and two maintenance days, and gives other muscles four hard sets a week.
- [Unknown] I found no published formula for how RP's app builds a mesocycle.

The spec's Emphasise = MEV + 1 is too weak to be specialisation. Example B adds 2 sets to 66, or 3%.

### Maintenance

- [Study] After 16 weeks of training, one-third and one-ninth of the original dose both kept muscle size for 32 weeks in young adults, but not in older ones ([Bickel 2011](https://pubmed.ncbi.nlm.nih.gov/21131862/)).
- [Study] A review suggests younger people can keep size on one weekly session and one set per exercise if effort stays high. Older people may need up to [two sessions and 2 to 3 sets](https://pubmed.ncbi.nlm.nih.gov/33629972/). It found too little data to advise athletes.
- [Unknown] The right maintenance dose for a well-trained lifter. Library MV is probably cautious.

### Training during a cut

- [Study] A deficit reduces lean-mass gains but not clearly strength gains. In a regression, about 500 kcal a day was the point where [lean-mass gains disappeared](https://pubmed.ncbi.nlm.nih.gov/34623696/). That is a group average, not a personal threshold.
- [Study] Evidence that extra volume protects muscle is mixed. A review found [insufficient evidence](https://pubmed.ncbi.nlm.nih.gov/35146569/), though its data leaned towards not reducing volume. A trial in 38 trained men found [no difference between 3 and 5 sets per exercise](https://pubmed.ncbi.nlm.nih.gov/36114738/) over six weeks.
- [RP] RP usually suggests a balanced setup during fat loss, with [every muscle on Emphasize](https://rpstrength.com/blogs/articles/how-to-train-for-any-goal).

**Recommendation [Design]:** keep the current plan and effort, start from recent volume, and hold sets by default. Let the user add sets when recovery is good. This is more cautious than RP's suggestion. Word the goal as "Keep muscle, build where possible" and never promise growth. Formline does not track nutrition, so it cannot judge the deficit.

### Exercises, equipment and time

- [Study] Free weights and machines gave [similar growth](https://pubmed.ncbi.nlm.nih.gov/37582807/). Equipment is a filter, not a quality score.
- [Study] Some planned variety may help regional growth, while [excessive or random rotation may hurt](https://pubmed.ncbi.nlm.nih.gov/35438660/). Keep exercises stable within a block.
- [RP] RP suggests [1 to 3 chest exercises a session and 2 to 5 a week](https://rpstrength.com/blogs/articles/chest-hypertrophy-training-tips).
- [Study] For limited time, a review suggests at least [4 weekly sets per muscle](https://pubmed.ncbi.nlm.nih.gov/34125411/), built on one leg press, one upper-body pull and one push.
- [Study] One set of nine exercises twice a week still produced [appreciable gains in trained people](https://pubmed.ncbi.nlm.nih.gov/40249908/) over eight weeks. Low volume is a valid option, not a failed plan.
- [Study] Rest above 60 seconds may help slightly, with [no appreciable difference beyond 90 seconds](https://pubmed.ncbi.nlm.nih.gov/39205815/).
- [Study] Supersets save time with [similar long-term growth](https://pubmed.ncbi.nlm.nih.gov/39903375/) but feel harder. Opposing-muscle pairs preserve reps best. Make them opt-in.

### Experience

[RP excerpt] RP's help centre suggests even training for new lifters, slight emphasis for intermediates and [more targeted emphasis for advanced lifters](https://help.rpstrength.com/hc/en-us/articles/30807184781335-What-body-part-emphasis-should-I-select).

**Recommendation [Design]:** experience should change defaults, not permissions.

| Experience | Default |
|---|---|
| Beginner | Balanced, fewer exercises, +1 RIR as already specified. A warning if specialising |
| Intermediate | Up to 2 emphasised muscles |
| Advanced | Up to 3 emphasised muscles. Ask for recent weekly sets, since a table may be far off |

## Alternatives to the fixed split table

| Option | Strength | Weakness | Verdict |
|---|---|---|---|
| A. Day count picks the split (current spec) | Easy to explain and test | Different goals get the same shape. Uses every available day even for maintenance | Keep only as a fallback |
| B. User picks the split | Full control | Puts the hardest decision on the user | Offer as an override |
| C. Goals set targets, then a few known shapes are filled and compared | Responds to goals, still explainable and repeatable | Needs placement and scoring rules | **Recommended** |
| D. General optimiser | Can find unusual fits | Hard to explain, small input changes can reshuffle everything | Avoid for the MVP |
| E. Copy the last block and adjust | Best use of personal history | Useless for a first plan | Add after block 1 |

## Recommended planner

All rules here are **[Design]**.

1. **Collect** muscle priorities, phase, maximum days, minutes per session, experience, equipment, exclusions and, optionally, recent weekly sets.
2. **Set direct-set targets.**

   | Priority | Week 1 target | Later weeks |
   |---|---|---|
   | Emphasise | MEV + 4, never above MRV | First claim on spare time |
   | Grow | MEV | Added after emphasised muscles |
   | Maintain | MV | Held |
   | No direct work | 0 | Held, listed by name |

   MEV + 4 gives 12 sets for side delts, biceps and triceps, matching the start of RP's arm program. It is untested for other muscles. If recent volume is known, start there instead, within the MEV to MRV range for growing muscles.
3. **Build candidates.** For each day count from 2 to the maximum, try full body, upper/lower with small muscles moved, push/pull/legs where it fits, and a priority hybrid that spreads emphasised muscles across more days.
4. **Place exercises.** Emphasised muscles first, then compounds, then the rest. Use the 4-set soft limit per exercise and the engine's limit of 6.
5. **Reject** candidates that break equipment, exclusions, time or set limits.
6. **Rank the rest in this order:** emphasised targets met, other targets met, two exposures for each growing muscle, room for later weeks, fewer training days, more even day lengths. Break ties with a fixed shape order.
7. **Explain** the choice, one trade-off and the best rejected alternative. Then open the editor.

### Time estimate

The spec's flat 3 minutes per set ignores setup and treats curls like leg presses. Proposed starting values, all [Design]:

`minutes = 5 warm-up + 1 per exercise + 3 per compound set + 2 per isolation set`

Two minutes leaves about 40 seconds of work and 80 of rest. Unilateral sets need more; try +1 minute per set. Replace the defaults with the user's own logged pace once several sessions exist. This change would alter the figures in AC-002, so it needs approval.

### Block fit

Volume should grow only into available time. At rollover, give spare minutes to emphasised muscles first, then Grow muscles. If a set earned by feedback does not fit, show "Earned but not added: no time left" and offer more time, a swap or no change.

## Worked examples

**Every profile is invented and is not a recommendation.** All four main profiles have the same availability: **at most 4 days, 60 minutes each (240 minutes a week)**, an intermediate lifter and a full gym. They use the eight default muscles, library landmarks and the time formula above. All sums were checked by script.

| Profile | Direct sets | Suggested shape | Week 1 minutes | Later weeks |
|---|---:|---|---:|---|
| 1. Balanced growth | 66 | 4 days: upper / lower + arms, twice | 196 | Add evenly while time allows |
| 2. Side delt and arm specialisation | 68 | 4 days: delts and arms daily, rest at maintenance | 200 | Only the three priorities grow |
| 3. Maintenance | 52 | 3 days, one left free | 157 | Hold |
| 4. Cut | 66 | Same as profile 1 | 196 | Hold unless the user opts to add |

### 1. Balanced growth

Targets are MEV: chest 10 + back 10 + side delts 8 + biceps 8 + triceps 8 + quads 8 + hamstrings 6 + calves 8 = **66**.

| Day | Exercises and sets | Time |
|---|---|---|
| A and C: Upper | Bench 3, cable row 3, pec deck 2, pulldown 2, lateral raise 4 = 14 | 5 + 5 exercises + 8 compound × 3 + 6 isolation × 2 = **46** |
| B and D: Lower + arms | Leg press 4, leg curl 3, calf raise 4, curl 4, pushdown 4 = 19 | 5 + 5 + 4 × 3 + 15 × 2 = **52** |

2 × (46 + 52) = 196 minutes. Indirect estimate: biceps +5, triceps +3.

**Trade-off:** arms share the leg day, so upper days stay short but lower days have only 8 spare minutes.

### 2. Side delt, biceps and triceps specialisation

Priorities: 3 × 12 = 36. Maintain at MV: chest 8 + back 8 + quads 6 + hamstrings 4 + calves 6 = 32. Total **68**.

| Day | Exercises and sets | Time |
|---|---|---|
| A and C | Curl 3, pushdown 3, lateral raise 3, bench 4, cable row 4 = 17 | 5 + 5 + 8 × 3 + 9 × 2 = **52** |
| B and D | Curl 3, pushdown 3, lateral raise 3, leg press 3, leg curl 2, calf raise 3 = 17 | 5 + 6 + 3 × 3 + 14 × 2 = **48** |

2 × (52 + 48) = 200 minutes. Spare time is 2 × (8 + 12) = 40 minutes, enough for 20 more isolation sets.

**Trade-off:** total work barely changes from profile 1 (68 against 66), but 36 sets go to three muscles instead of 24. Chest, back and legs are only being maintained, and curls first may make rows harder.

### 3. Maintenance

Targets are MV: 8 + 8 + 8 + 6 + 6 + 6 + 4 + 6 = **52**.

| Day | Exercises and sets | Time |
|---|---|---|
| A | Bench 4, cable row 4, lateral raise 4, pushdown 3, calf raise 3, leg curl 2 = 20 | 5 + 6 + 8 × 3 + 12 × 2 = **59** |
| B | Leg press 3, leg curl 2, curl 3, lateral raise 4, calf raise 3 = 15 | 5 + 5 + 3 × 3 + 12 × 2 = **43** |
| C | Incline dumbbell press 4, pulldown 4, hack squat 3, curl 3, pushdown 3 = 17 | 5 + 5 + 11 × 3 + 6 × 2 = **55** |

Total 157 minutes. Two days would need at least 144 minutes (126 for sets, 10 warm-up, 8 for one exercise per muscle), against 120 available. **Trade-off:** one fewer gym day, but little expected growth. Lower maintenance values could make two days fit.

### 4. Hypertrophy during a cut

Week 1 matches profile 1: 66 sets, 196 minutes. If recent logged volume differs, start from that instead.

| | Balanced growth | Cut |
|---|---|---|
| Set changes | Added from feedback, within time | Held. User may allow additions |
| Poor recovery | Reduce | Reduce sooner, keep load and effort where possible |
| Message | "Building" | "Keep muscle, build where possible" |

**Trade-off:** steady work and easier recovery, but a lower chance of growth. Showing an identical split is honest: changing it just to look personalised would mislead.

### 5. Infeasible goal

**Input:** 2 days of 30 minutes (60 minutes a week), Grow for all eight muscles.

- Compound sets for chest, back and quads: 10 + 10 + 8 = 28 × 3 = 84 minutes.
- Isolation sets: 66 − 28 = 38 × 2 = 76 minutes.
- Two warm-ups: 10. At least eight exercises: 8.
- **Needed: 178 minutes. Available: 60. Short by 118.**

Maintenance does not fit either: 22 × 3 + 30 × 2 + 18 = 144 minutes. Even if supersets halved all set time, growth would need 80 + 18 = 98.

The app should say: "This goal needs about 3 hours a week. You have 1." Then offer:

| Option | Result | What is given up |
|---|---|---|
| Essentials | Each day: leg press 2, chest press 2, row 2. 5 + 3 + 6 × 3 = **26 min**. 12 direct sets a week, 4 per muscle | No direct side delt, arm, hamstring or calf work. Below library MV, close to RP's lower MV range |
| One focus | Each day: bench 3, incline press 2, curl 3. 5 + 3 + 5 × 3 + 3 × 2 = **29 min**. Chest 10, biceps 6 | No direct work for the other six |
| More time | 4 days of 60 minutes fits profile 1 at 196 minutes | 3 more hours reserved a week |
| Keep it anyway | The user edits freely and the overrun stays visible | Sessions run long |

No option is preselected as if the original goal had been met.

## Engine conflicts found

I ran the extracted fold function with mocked feedback. No repository code was changed.

1. **Maintain does not hold.** `computeNextMuscleSets` limits results to MEV through MRV. With neutral feedback, quads moved from 6 to 8, chest from 8 to 10 and biceps from 6 to 8. Maintain and No direct work must bypass this function.
2. **Frequency speeds up growth in volume.** Each exposure can add sets. With on-time recovery and good pumps, four exposures took side delts from 12 to 16, 20, then 24 sets. Biceps went 12, 16, 20, 20. The same feedback at two exposures adds only 2 a week. Choosing a different split therefore changes the volume ramp by accident.
3. **Week 1 fit can fail almost at once.** Using the engine as is, profile 1 grows like this:

   | Week | Sets | Minutes | Against 240 |
   |---|---:|---:|---|
   | 1 | 66 | 196 | Fits |
   | 2 | 82 | 234 | Total fits, but lower days reach 63 minutes |
   | 3 | 98 | 272 | 32 over |
   | 4 | 114 | 310 | 70 over |

   This is an optimistic-feedback case, using 3 minutes per added chest, back or quad set, 2 for others, and no new exercises.

**Proposed fix [Design]:** combine a muscle's exposures into one weekly change, limited to +2 sets, then apply phase, priority and time limits. This departs from Mezo's sequential fold, so it needs a recorded decision.

## Manual edits

- **An edit is a decision.** Mark it and never overwrite it without confirmation.
- **Recalculate, don't regenerate.** After an edit, update sets, time and warnings only. Offer "Suggest changes" as a separate preview showing what would move.
- **Warn with specifics:** "Quads now have one session and 4 sets. Your target is 8." Do not block valid edits.
- **Deleting a day:** offer to move its work, drop it or leave the gap. Show the time effect of each.
- **Removing presses or pulls:** mention the lost indirect arm work.
- **Changing goals mid-block:** default to the next block. Applying now affects only future sessions and keeps logged history.
- **Slow passes:** the queue treats one pass as a week. Three sessions a week on a 4-day plan takes about 9 days a pass, so 66 sets becomes about 50 a calendar week. Mention this only as an optional suggestion to use a 3-day plan, never as missed work.

## Recommended spec changes

| Priority | Change | Affects |
|---|---|---|
| 1 | Replace the day-count table with targets, candidate shapes and ranking | REQ-003, AC-002, T-03 |
| 1 | Separate muscle priority from phase | REQ-002 |
| 1 | Hold Maintain and No direct work outside the engine's volume step | REQ-009, T-08 |
| 1 | Limit weekly volume growth independent of frequency, and check time each week | REQ-009, T-08 |
| 2 | Change Emphasise from MEV + 1 to a real shift, provisionally MEV + 4 | Spec logic, example B |
| 2 | Use compound and isolation times, later the user's own pace | AC-002 |
| 2 | Decide which landmarks to ship | `src/library.ts` |
| 2 | Add compound/isolation and secondary-muscle data to exercises | The library has neither [Repo] |
| 3 | Suggest the next block from logged volume | After M3 |

## Questions to resolve

**For Aman**

1. Should landmarks stay as they are, or move towards RP's lower current ranges? Lower values fit more goals and give shorter sessions.
2. May the app suggest fewer days than are available? Recommended: yes, with an easy way to use them all.
3. During a cut, hold volume by default, or follow RP's all-Emphasize approach? Recommended: hold.
4. Is one combined weekly volume change acceptable, even though it departs from Mezo?
5. Should setup ask for recent weekly sets? Recommended: optional and skippable.

**For testing or later research**

6. How long do real sets, setups and warm-ups take for this user?
7. Is MEV + 4 suitable for large muscles such as back and quads?
8. How long should a specialisation run? RP's arm example uses [three mesocycles](https://rpstrength.com/blogs/video-guides/the-new-blueprint-for-massive-arms), but I found no trial that settles it.
9. What do RP's blocked help pages say about emphasis, templates and landmarks by frequency?

## Acceptance scenarios

These assume the recommendations above are accepted.

| ID | Given | Then |
|---|---|---|
| PD-01 | Profiles 1 and 2 with identical availability | Direct targets are 66 and 68, and the weekly layouts differ. Each reason names the goal |
| PD-02 | Profile 3 | A 3-day plan of 52 sets is suggested, with an option to use all 4 days |
| PD-03 | Profile 4 | Week 1 matches profile 1, and the app explains that progression, not the split, is different |
| PD-04 | Profile 4 with positive feedback and additions off | Sets stay unchanged and the reason is shown |
| PD-05 | Quads on Maintain at 6 sets with neutral feedback | Next week is still 6, not 8 |
| PD-06 | The same muscle target and feedback, trained 2 or 4 times | The weekly set change is the same and at most +2 |
| PD-07 | Profile 1 reaches a week where added sets exceed 60 minutes on a day | No silent overrun or cut. The unplaced sets are listed with choices |
| PD-08 | The infeasible example | Shows 178 minutes needed against 60, with options and named omissions. Nothing is preselected |
| PD-09 | No leg press, hack squat or barbell | Quads use another allowed exercise, or are named as unfilled |
| PD-10 | A user swaps bench for push-ups or a custom exercise, then changes days | The swap survives unless the user confirms replacing it |
| PD-11 | A user removes all presses | Direct triceps sets stay the same, indirect sets fall, and an estimate-labelled warning appears |
| PD-12 | A user deletes a day | Other days stay unchanged until a preview is accepted |
| PD-13 | A beginner emphasises four muscles | A warning suggests a balanced plan, but the choice remains possible |
| PD-14 | The same inputs twice | The suggestion is identical |
| PD-15 | Any suggestion | Estimates are labelled, and nothing is described as RP's formula |

## Limits of this research

RP's public pages explain principles but not the app's planner. Its help centre blocked direct reading. Most trials are short, many use young men, and averages do not predict one person's response. The time formula, ranking, MEV + 4, warnings and cut policy are reasoned defaults that need real use to confirm.
