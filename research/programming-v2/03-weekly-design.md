# 03 · Weekly design and complete example weeks

26 December 2026 · Research and proposed policy. No production code, plans or backups changed.

> **Every week below is illustrative, not validated.** Nobody has trained these plans. The constraint checks prove they fit the stated rules, not that they work better.

**Question:** Can Formline plan a whole week, on real weekdays, so a focus muscle gets more useful work without taking over the main lifts?

**Answer:** Yes, on paper. Keep a main lift first by default, then place focus work on days where it neither follows heavy use of the same muscle that day nor lands the day before a lift that needs it. In case B that means curls on leg days. In case C there are no rest days between sessions, so that placement fails and curls move back after pulls. The evidence supports flexibility here. It does not prove this layout grows more muscle.

**Main decisions proposed**

1. Plan on weekdays, not list position. V1 cannot tell case B from case C.
2. Treat split names as output. Choose placements, then describe them.
3. Keep other muscles at their starting sets when the focus fits. V1 cuts them by 20% in case B while leaving 64 of 240 minutes unused.
4. Rank by an ordered list of checks, not one weighted score.
5. When something cannot fit, say what is missing and ask. Case E and case H need an answer from the user.

**Labels:** [Study] published research · [Code] read or run here · [Calc] my arithmetic · [Policy] proposed Formline rule. I read abstracts, not full papers, unless noted.

## 1. Evidence

### Frequency and split

| Source | Finding | What it does not show |
|---|---|---|
| [Ramos-Campo 2024](https://pubmed.ncbi.nlm.nih.gov/38595233/), 14 studies, 392 people | Split and full-body gave similar growth at equal volume. Elbow flexors: mean difference 0.17 (95% CI −2.54 to 2.88), from 5 comparisons | The authors call this "solid evidence", but few comparisons sit behind each muscle and the intervals are wide |
| [Schoenfeld 2019](https://pubmed.ncbi.nlm.nih.gov/30558493/), 25 studies | No significant difference between higher and lower frequency at equal volume | More frequent training won when volume was not matched. Extra volume is the likely reason, in my reading |
| [Pelland 2026](https://pubmed.ncbi.nlm.nih.gov/41343037/), 67 studies, 2,058 people | More weekly volume means more growth, with diminishing returns. Frequency's effect on growth was compatible with negligible. Its effect on strength was positive | Causes for one person. Average age was 25 and 79% were male |
| [Boutagy and McKean, preprint v4, November 2026](https://doi.org/10.64898/2026.10.07.26365015), 16 trials, 380 people | One to three sessions per muscle: g = −0.06 (95% CI −0.24 to 0.13), certainty low to very low | **Not peer reviewed.** The authors say the data cannot distinguish one, two or three sessions. That is not proof they are equal |
| Trained men, five sessions vs one per muscle | [Zaroni 2019](https://pubmed.ncbi.nlm.nih.gov/31260419/) (n = 18) favoured five for elbow flexor and vastus lateralis thickness. [Gomes 2019](https://pubmed.ncbi.nlm.nih.gov/29489727/) (n = 23) found no difference in lean mass | Two small eight-week trials that disagree, with different measures |
| [Johnsen 2021](https://pubmed.ncbi.nlm.nih.gov/33643706/), 21 trained men | Two vs four weekly sessions at equal volume: similar strength gains. Spreading squats may feel easier | Growth was not measured |
| [Remmert 2026](https://pubmed.ncbi.nlm.nih.gov/43155272/) | Extra sets stopped being likely to add a detectable benefit at about 11 fractional sets per session | A limit. The authors urge caution, and their half-set weighting is not empirically derived |

**Use:** frequency is a way to distribute work. Two exposures is a practical default, not a growth claim.

### Consecutive days

| Source | Finding | What it does not show |
|---|---|---|
| [Yang 2018](https://pubmed.ncbi.nlm.nih.gov/29967584/), 30 recreationally active men, 12 weeks | Three consecutive or spaced days: similar gains in strength and lean mass | Muscle-level growth. The men were untrained at the start |
| [Carvalho 2018](https://pubmed.ncbi.nlm.nih.gov/27682004/), 21 recreationally trained men, 7 weeks | No significant difference between consecutive and spaced full-body days | Small and short, with girths rather than imaging |
| [Monteiro 2019](https://pubmed.ncbi.nlm.nih.gov/31523350/), 12 trained men | Retesting a 10RM after 24 h: bench −9.2%, squat −12.6%, leg press −16.6%. No significant change was reported at 48 and 72 h | Long-term effect. This was repeated maximal testing, and scores rose at 96 h, so learning may contribute |
| [Paz 2021](https://doi.org/10.1016/j.scispo.2020.02.011), 15 recreationally trained men | Repeating bench and incline bench after 24 h affected session volume. The authors advise more than 24 h when volume matters | **Search extract only.** The abstract page blocked access |

**Use:** consecutive days are allowed. Repeating the same hard lift a day later will probably cost some reps or load that day. No study found shows that this reduces growth over months.

### Overlap and recovery

| Source | Finding | Use |
|---|---|---|
| [Soares 2015](https://pubmed.ncbi.nlm.nih.gov/25807025/), 16 highly trained men | After 8 sets of 10RM rows, elbow flexor strength was back to baseline at 24 h. After 8 sets of 10RM preacher curls it was still 8.4% down, with more soreness through 72 h | **The key asymmetry.** Pulls then curls the next day looks easier to absorb than curls then pulls. One small acute study |
| [Refalo 2023](https://pubmed.ncbi.nlm.nih.gov/36752989/), 24 trained men and women | 24 h after 6 bench sets, velocity was −3% after failure or 1 RIR and +2% after 3 RIR. Differences shrank by 48 h | 2 RIR was not tested. Effort changes recovery, so spacing cannot be judged by days alone |
| [Morán-Navarro 2017](https://pubmed.ncbi.nlm.nih.gov/28965198/) (n = 10), [Pareja-Blanco 2020](https://pubmed.ncbi.nlm.nih.gov/30036284/) (n = 10) | Training to failure slowed recovery up to 24–48 h | Avoid failure before a dependent lift |
| [Bartolomei 2017](https://pubmed.ncbi.nlm.nih.gov/28447186/), 12 trained men | Some strength was still reduced 72 h after 8 sets of 10. Not after 8 sets of 3 | Dose matters. 48 h is not a guarantee |
| [Dourado 2023](https://pubmed.ncbi.nlm.nih.gov/37398959/), 14 untrained men | Knee strength recovered 24 h after leg extensions but 48 h after leg press | **Counterexample.** Single-joint work is not always slower to recover from |

I found no trial testing overlap from the last training day of one week to the first of the next. Muscles do not know about calendar weeks, so the same rule applies across that gap [Policy]. A Saturday session followed by Monday is 48 hours, not a new start.

## 2. Proposed weekly planner

### Hard limits: reject any week that breaks one

| ID | Rule |
|---|---|
| H1 | Only available equipment and setup. "Dumbbells" does not imply a bench. No excluded movements |
| H2 | Estimated time stays within each day's own limit, with about 5% spare (3 of 60 minutes). The user can choose to use the spare time |
| H3 | Only chosen weekdays. Never add a day |
| H4 | User locks survive unchanged |
| H5 | At most 6 sets per slot and 8 direct sets per muscle per day. These are V1's product limits, not physiology |
| H6 | No sets above the starting target just to fill time |
| H7 | Every muscle with a target is placed or listed as short, with the reason |

### Ranking: compare in this order and stop at the first difference

| Rank | Check | Counterexample that keeps it a preference |
|---|---|---|
| 1 | Fewest wanted large movement areas (squat or leg press, press or fly, pull) below 4 weekly sets | A user who wants chest only. They can set the others to No direct work |
| 2 | Least focus shortfall | A focus muscle with no available exercise. Do not discard the plan, explain the gap |
| 3 | Least shortfall for other growth muscles, then maintenance | In H, spreading 10 sets over seven muscles would leave each with a token dose |
| 4 | Each session opens with a suitable main lift | A small-muscle day, such as G Saturday, or a chosen exception |
| 5 | Fewest direct isolation exposures the day before a lift that depends on the same muscle | Two or three easy sets may not matter. Real logs should overrule this |
| 6 | Fewest direct exposures of the same muscle on consecutive days | Yang and Carvalho found similar results with consecutive training |
| 7 | Two or more exposures for targets of 6 or more sets | One exposure may be the only fit. Evidence for two is weak |
| 8 | Fewer exercises and two-set fragments, then closer to even exposures | Two curl types may suit comfort better than one |
| 9 | Fixed layout order, then exercise ID | None. This only guarantees the same input gives the same week |

The 4-set floor in row 1 borrows a minimum from one [narrative review](https://pubmed.ncbi.nlm.nih.gov/34125411/). It is a starting policy, not a growth threshold.

Rows 5 and 6 use weekday gaps, including last day to first day. They need only "does this lift use that muscle, yes or no", so no half-set weighting affects the result. That matches [report 05](05-workload.md), which asks that overlap only break ties between plans that already meet their targets.

### Steps

1. Calculate starting targets. Other muscles start at 100%. Step all of them to 80% only if the week does not fit. Name anything still short after that.
2. Place main lifts from a small set of templates for the chosen weekdays, longest budgets first.
3. List every way to place each smaller muscle in one or two exposures, three for a focus on five or more days. Drop those that break H1–H7.
4. Rank, order each session, then rebuild the time and set totals from the final slots.
5. Keep the winner and one alternative that differs in a way worth explaining.

**This is feasible to search.** I ran a full search for small-muscle placement around fixed main lifts, requiring three spare minutes and allowing up to two exposures. "Clean" means no problem under ranks 5, 6 or 7. [Calc]

| Case | Weeks that fit | Clean weeks |
|---|---:|---:|
| A | 127,518 | 19,602 |
| B | 31,607 | 5,789 |
| C | 31,607 | **68** |
| D | 3,366 | 628 |

Cases B and C have the same time and work, but far fewer clean options exist on consecutive days. Before running this I assumed C could not avoid a consecutive pair. That was wrong, which is a reason to search rather than rely on templates.

### Alternatives considered

| Approach | Strength | Weakness | Verdict |
|---|---|---|---|
| Fixed split by day count | Simple | Ignores weekdays, time differences and focus | Fallback only |
| V1 plus compound-first sorting | Smallest change. Fixes the opening lift | Cannot fix overlap between days | Good first release step. See the [case B control](case-b-control.md) |
| **Templates, limited search, ordered ranking** | Repeatable and explainable | Needs movement tags and weekday inputs | **Recommended** |
| One weighted score | Flexible | Weights would be invented and could hide a lost priority | Reject |
| General optimiser | Finds unusual fits | Hard to explain. Small edits could reshuffle the week | Reject for now |

### When it does not fit

| Status | Behavior |
|---|---|
| **Fits** | Show the week and one trade-off |
| **Fits with reductions** | Name each reduced muscle, planned against starting sets |
| **Needs your choice** | A focus or large movement has no option. Show a provisional week and two or three real choices. Require confirmation |
| **Locks conflict** | Name the lock and the overrun. Never remove it |

**Missed days:** weekdays shape the plan, then the completion queue takes over. If Tuesday's session happens on Wednesday, keep the order and create no debt. Show a note such as "Curls were yesterday. Expect fewer pulldown reps." Never reorder a live workout.

## 3. How to read the weeks

- **Minutes** come from V1's own `dayMinutes`: 5 warm-up, 1 per exercise, 3 per compound set, 2 per isolation set, 1 more per set for one-arm work. Rest is included. These constants are assumptions, not gym measurements.
- **Slow-day estimate** adds 1 minute per exercise and 3 for warm-up sets. Most full days go over their limit under it. Offer to trim the last exercise, with consent.
- **Effort** is 2 RIR on every set unless stated. Rep ranges come from the library.
- **Overlap** counts compound sets that also use a muscle, unconverted. A set of rows is one direct back set and one overlapping biceps set. Tags are provisional, see [report 04](04-movement-library.md).
- One-arm sets count once for work and both sides for time.

| Case | Sets | Minutes / limit | Status |
|---|---:|---:|---|
| A Balanced | 66 | 199 / 240 | Fits |
| B Biceps focus | 70 | 209 / 240 | Fits |
| C B on consecutive days | 70 | 208 / 240 | Fits |
| D Biceps and triceps focus | 74 | 219 / 240 | Fits |
| E Beginner, no bench | 18 | 64 / 70 | Needs your choice |
| F Chest focus, cutting | 40 | 128 / 135 | Fits with reductions |
| G Side delt and biceps focus | 73 | 217 / 240 | Fits with reductions |
| H Two short cable days | 10 | 38 / 40 | Needs your choice |

## 4. Example weeks (illustrative, not validated)

### A · Balanced, Mon/Tue/Thu/Fri

Purpose: Mon press-led upper, Tue squat-led lower, Thu pull-led upper, Fri hinge and leg press. Rest Wed, Sat, Sun.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 3 × 6–10<br>2. Lat Pulldown 3 × 10–15<br>3. Seated Cable Row 2 × 10–15<br>4. Pec Deck 2 × 12–20<br>5. Triceps Pushdown 4 × 10–15<br>6. Cable Curl 4 × 10–15 | 18 | 55 / 60 | 64 (over by 4) |
| **Tue** | 1. Back Squat 4 × 6–10<br>2. Seated Leg Curl 3 × 10–15<br>3. Dumbbell Lateral Raise 4 × 12–20<br>4. Standing Calf Raise 4 × 10–15 | 15 | 43 / 60 | 50 |
| **Thu** | 1. Seated Cable Row 3 × 10–15<br>2. Incline Dumbbell Press 3 × 8–12<br>3. Pull-Up 2 × 6–12<br>4. Cable Fly 2 × 12–20<br>5. Incline Dumbbell Curl 4 × 10–15<br>6. Overhead Cable Triceps Extension 4 × 12–20 | 18 | 55 / 60 | 64 (over by 4) |
| **Fri** | 1. Leg Press 4 × 10–15<br>2. Romanian Deadlift 3 × 8–12<br>3. Machine Lateral Raise 4 × 12–20<br>4. Seated Calf Raise 4 × 12–20 | 15 | 46 / 60 | 53 |

**Direct sets:** chest 10, back 10, quads 8, hamstrings 6, side delts 8, biceps 8, triceps 8, calves 8 = **66**. **Overlap:** 10 pulling sets for biceps, 6 pressing sets for triceps.
**Spacing:** every muscle's direct work is 72 or 96 hours apart. No conflicts under ranks 5 or 6. Thursday's row is seated so it asks less of the lower back before Friday's Romanian deadlift.
**Trade-off:** arms come last on long upper days, so they are the first work lost if time runs out.
**Explanation text:** "Two upper and two lower days. Each opens with a main lift, and every muscle gets at least two days between direct sessions."

### B · Biceps focus, Mon/Tue/Thu/Fri

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 3 × 6–10<br>2. Lat Pulldown 3 × 10–15<br>3. Seated Cable Row 2 × 10–15<br>4. Pec Deck 2 × 12–20<br>5. Triceps Pushdown 4 × 10–15<br>6. Dumbbell Lateral Raise 4 × 12–20 | 18 | 55 / 60 | 64 (over by 4) |
| **Tue** | 1. Back Squat 4 × 6–10<br>2. Cable Curl 3 × 10–15<br>3. Seated Leg Curl 3 × 10–15<br>4. Incline Dumbbell Curl 3 × 10–15<br>5. Standing Calf Raise 4 × 10–15 | 17 | 48 / 60 | 56 |
| **Thu** | 1. Seated Cable Row 3 × 10–15<br>2. Incline Dumbbell Press 3 × 8–12<br>3. Pull-Up 2 × 6–12<br>4. Cable Fly 2 × 12–20<br>5. Overhead Cable Triceps Extension 4 × 12–20<br>6. Machine Lateral Raise 4 × 12–20 | 18 | 55 / 60 | 64 (over by 4) |
| **Fri** | 1. Leg Press 4 × 10–15<br>2. Romanian Deadlift 3 × 8–12<br>3. Preacher Curl 3 × 10–15<br>4. Dumbbell Curl 3 × 8–15<br>5. Seated Calf Raise 4 × 12–20 | 17 | 51 / 60 | 59 |

**Direct sets:** biceps **12**, all other muscles as in A = **70**. **Overlap:** 10 pulling sets for biceps, 6 pressing sets for triceps.
**Spacing:** curls are 72 and 96 hours apart, and at least 48 hours before the next pull. They do fall the day after pulls. Soares suggests rows are the easier half of that pair, but elbow flexors now work on four days.
**Trade-off:** the least rest for biceps as a whole. If curls start weak or elbows complain, use the alternative.
**Explanation text:** "Biceps goes from 8 to 12 direct sets. Curls move to leg days, so you do them without tired arms from pulling, and your pulls never follow a curl day. Squats and leg presses still come first."

**Alternative with fewer arm days:** curls 3 + 3 after pulls on Mon and Thu, triceps and side delts on Tue and Fri. Same 70 sets and 209 minutes (51, 52, 51, 55). Biceps gets full days off, but all six curl sets follow five pulling sets.

#### A vs B

| | A | B | Why |
|---|---|---|---|
| Biceps | 8, after pulls Mon/Thu | 12, after leg work Tue/Fri | More direct work without adding fatigue to upper days |
| Side delts | Tue/Fri | Mon/Thu | Swaps places with curls so upper days stay at 55 minutes |
| Back and pull order | 10 sets, before arm work | Unchanged | Protects pulling |
| Main lifts | Bench, squat, row, leg press | Unchanged | Focus changes the week, not the opening lift |
| Time | 199 min | 209 min | 4 sets (8 min) and 2 more exercises (2 min) |

V1 answers the same request with 57 sets by cutting everything else, and opens three of four days with curls [Code]. V2 raises biceps by 4 sets with no cuts. The cost is 13 more sets than V1. A user who recovers poorly may prefer the smaller version.

### C · Biceps focus, Mon/Tue/Wed/Thu

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 3 × 6–10<br>2. Lat Pulldown 3 × 10–15<br>3. Seated Cable Row 2 × 10–15<br>4. Pec Deck 2 × 12–20<br>5. Cable Curl 5 × 10–15<br>6. Triceps Pushdown 3 × 10–15 | 18 | 55 / 60 | 64 (over by 4) |
| **Tue** | 1. Back Squat 4 × 6–10<br>2. Seated Leg Curl 3 × 10–15<br>3. Dumbbell Lateral Raise 4 × 12–20<br>4. Standing Calf Raise 5 × 10–15 | 16 | 45 / 60 | 52 |
| **Wed** | 1. Seated Cable Row 3 × 10–15<br>2. Incline Dumbbell Press 3 × 8–12<br>3. Pull-Up 2 × 6–12<br>4. Cable Fly 2 × 12–20<br>5. Incline Dumbbell Curl 4 × 10–15<br>6. Preacher Curl 3 × 10–15 | 17 | 53 / 60 | 62 (over by 2) |
| **Thu** | 1. Leg Press 4 × 10–15<br>2. Romanian Deadlift 3 × 8–12<br>3. Overhead Cable Triceps Extension 5 × 12–20<br>4. Machine Lateral Raise 4 × 12–20<br>5. Seated Calf Raise 3 × 12–20 | 19 | 55 / 60 | 63 (over by 3) |

**Direct sets:** same as B = **70**. **Overlap:** same as B.
**Spacing:** direct curls Mon→Wed 48 h, then five days. Triceps Mon→Thu. Leg, side delt and calf work Tue→Thu 48 h, then five days. No muscle has direct work on consecutive days and no curl or pushdown day comes right before a lift that needs it.
**Trade-off:** Wednesday has 7 curl sets after 5 pulls, near the daily limit of 8. Every main lift gets 48 hours once a week, not 72. Friday to Sunday is a long gap that the user may prefer.
**Explanation text:** "With four days in a row, Tuesday's leg day is followed directly by Wednesday's pulls. Curls move back after your pulls so they never land the day before one. The bigger curl day comes before your long break."

#### B vs C

| | B | C | Why |
|---|---|---|---|
| Biceps | Tue 6, Fri 6 | Mon 5, Wed 7 | B's Tuesday curls would land the day before Wednesday's pulls |
| Triceps | Mon 4, Thu 4 | Mon 3, Thu 5 | Makes room for curls. Avoids Tuesday, the day before pressing |
| Side delts | Mon/Thu | Tue/Thu | Upper days are now full |
| Dose per day | Even | Larger before the long break, for biceps and triceps | Uses the only long recovery period |
| Weekly sets | 70 | 70 | The schedule changed, not the goal |

This is a real change, not new day labels. Checked directly: putting B's exact sessions on C's weekdays creates one curls-before-pulls conflict. The fix is small because all evidence here is acute, and a user could reasonably keep B's order.

### D · Biceps and triceps focus, Mon/Tue/Thu/Fri

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 3 × 6–10<br>2. Lat Pulldown 3 × 10–15<br>3. Seated Cable Row 2 × 10–15<br>4. Pec Deck 2 × 12–20<br>5. Dumbbell Lateral Raise 4 × 12–20<br>6. Standing Calf Raise 4 × 10–15 | 18 | 55 / 60 | 64 (over by 4) |
| **Tue** | 1. Back Squat 4 × 6–10<br>2. Cable Curl 3 × 10–15<br>3. Triceps Pushdown 3 × 10–15<br>4. Seated Leg Curl 3 × 10–15<br>5. Incline Dumbbell Curl 3 × 10–15<br>6. Overhead Cable Triceps Extension 3 × 12–20 | 19 | 53 / 60 | 62 (over by 2) |
| **Thu** | 1. Seated Cable Row 3 × 10–15<br>2. Incline Dumbbell Press 3 × 8–12<br>3. Pull-Up 2 × 6–12<br>4. Cable Fly 2 × 12–20<br>5. Machine Lateral Raise 4 × 12–20<br>6. Seated Calf Raise 4 × 12–20 | 18 | 55 / 60 | 64 (over by 4) |
| **Fri** | 1. Leg Press 4 × 10–15<br>2. Romanian Deadlift 3 × 8–12<br>3. Preacher Curl 3 × 10–15<br>4. EZ-Bar Skullcrusher 3 × 8–12<br>5. Dumbbell Curl 3 × 8–15<br>6. Dumbbell Overhead Triceps Extension 3 × 10–15 | 19 | 56 / 60 | 65 (over by 5) |

**Direct sets:** biceps 12, triceps 12, chest 10, back 10, quads 8, hamstrings 6, side delts 8, calves 8 = **74**. **Overlap:** 10 pulling, 6 pressing.
**Spacing:** direct arm work 72 and 96 hours apart, 48 or more before the next upper day. Arms are used on all four days.
**Trade-off:** leg days carry 12 arm sets and only 4–7 spare minutes. Calves move to upper days.
**Explanation text:** "Both arm muscles go to 12 sets, on the days without pressing or pulling. Curls and triceps work alternate so each gets a break."

| Layout | Minutes by day | Benefit | Cost |
|---|---|---|---|
| **Arms on leg days (above)** | 55, 53, 55, 56 | No pressing or pulling fatigue that day | Two dense days |
| Spread: biceps on upper days, triceps on leg days | 51, 57, 51, 60 | One arm muscle per day | Friday breaks the spare-time limit |
| One arm-only day | Not built | Simple purpose | Uses a quarter of the week. Placed Thu, it falls the day before Friday's work. All 24 sets in one day would break the daily limit |

### E · Beginner, Tue/Sat, 35 min, dumbbells and bodyweight, no bench or bar

**Status: needs your choice.** The library's one-arm row needs a bench or support ([report 04](04-movement-library.md)), and pull-ups need a bar. No available exercise trains the back directly.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Tue** | 1. Goblet Squat 3 × 8–15<br>2. Dumbbell Floor Press 2 × 8–12<br>3. Hamstring Walkout 2 × 8–15<br>4. Dumbbell Curl 2 × 8–15 | 9 | 32 / 35 | 39 (over by 4) |
| **Sat** | 1. Goblet Squat 3 × 8–15<br>2. Push-Up 2 × 8–20<br>3. Hamstring Walkout 2 × 8–15<br>4. Dumbbell Curl 2 × 8–15 | 9 | 32 / 35 | 39 (over by 4) |

**Direct sets:** quads 6, chest 4, hamstrings 4, biceps 4 = **18**. **Overlap:** 4 pressing sets for triceps.
**Short:** back 0 of 7, chest 4 of 7, biceps 4 of 6, side delts 0 of 6, triceps 0 of 6, calves 0 of 6. Quads and hamstrings meet their starting sets.
**First pass:** aim for 3 RIR while learning, then 2 [Policy]. Three of the four lifts repeat so there is less to learn. The walkout has no load to adjust, so shorten the range if 8 reps is too hard.
**Spacing:** Tue→Sat 96 h, Sat→Tue 72 h.
**Explanation text:** "Two short full-body days. **There is no back exercise you can do with this equipment.** Do you have a sturdy waist-high support to lean on?"

**If the user confirms a stable support,** this week becomes the better option:

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Tue** | 1. Goblet Squat 2 × 8–15<br>2. Dumbbell Floor Press 2 × 8–12<br>3. One-Arm Dumbbell Row 2 × 8–12 per side<br>4. Hamstring Walkout 2 × 8–15 | 8 | 33 / 35 | 40 (over by 5) |
| **Sat** | 1. Goblet Squat 2 × 8–15<br>2. Push-Up 2 × 8–20<br>3. One-Arm Dumbbell Row 2 × 8–12 per side<br>4. Hamstring Walkout 2 × 8–15 | 8 | 33 / 35 | 40 (over by 5) |

Direct: quads 4, chest 4, back 4, hamstrings 4 = **16** in 66 minutes. It meets the four weekly sets per muscle suggested in one [time-efficiency review](https://pubmed.ncbi.nlm.nih.gov/34125411/), but leaves 2 spare minutes a day. V1 fits 21 sets only by using a bench for 9 of them [Code].

### F · Chest focus, Mon/Wed/Fri, 45 min, cutting

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Incline Dumbbell Press 3 × 8–12<br>2. Lat Pulldown 3 × 10–15<br>3. Leg Press 3 × 10–15<br>4. Dumbbell Lateral Raise 3 × 12–20 | 12 | 42 / 45 | 49 (over by 4) |
| **Wed** | 1. Back Squat 3 × 6–10<br>2. Dumbbell Bench Press 2 × 8–12<br>3. Seated Cable Row 2 × 10–15<br>4. Seated Leg Curl 3 × 10–15<br>5. Standing Calf Raise 3 × 10–15 | 13 | 43 / 45 | 51 (over by 6) |
| **Fri** | 1. Seated Cable Row 3 × 10–15<br>2. Pec Deck 3 × 12–20<br>3. Lying Leg Curl 2 × 10–15<br>4. Cable Curl 3 × 10–15<br>5. Triceps Pushdown 4 × 10–15 | 15 | 43 / 45 | 51 (over by 6) |

**Direct sets:** chest 8, back 8, quads 6, hamstrings 5, side delts 3, biceps 3, triceps 4, calves 3 = **40**. **Overlap:** 8 pulling, 5 pressing.
**Short of V1's starting sets:** side delts 3 of 6, biceps 3 of 6, calves 3 of 6, triceps 4 of 6. Triceps gets the last set that fits because it has less overlapping work than biceps.
**Respected:** barbell bench is absent. Incline barbell and close-grip bench are also left out until the user says whether the exclusion covers similar lifts.
**Spacing:** chest every 48, 48 and 72 hours. The middle dose is smaller. Friday uses pec deck, which spares triceps before pushdowns.
**Trade-off:** V1 fits 44 sets by filling all 45 minutes every day. This plan gives up 4 sets for 2–3 spare minutes a day. A user who trains fast may prefer V1's total.
**Explanation text:** "Chest stays at your recent 8 sets, spread over three days. Focus here means protecting chest while you cut, not adding work. Arms, side delts and calves drop to 3 or 4 sets each to fit 45 minutes."

### G · Side delt and biceps focus, advanced, five unequal days

Limits: Mon 60, Tue 35, Thu 60, Fri 45, Sat 40. Rest Wed and Sun.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 4 × 6–10<br>2. Lat Pulldown 4 × 10–15<br>3. Pec Deck 2 × 12–20<br>4. Dumbbell Lateral Raise 5 × 12–20<br>5. Cable Curl 4 × 10–15 | 19 | 56 / 60 | 64 (over by 4) |
| **Tue** | 1. Back Squat 4 × 6–10<br>2. Seated Leg Curl 3 × 10–15<br>3. Standing Calf Raise 3 × 10–15 | 10 | 32 / 35 | 38 (over by 3) |
| **Thu** | 1. Seated Cable Row 3 × 10–15<br>2. Incline Dumbbell Press 3 × 8–12<br>3. Lat Pulldown 2 × 10–15<br>4. Machine Lateral Raise 3 × 12–20<br>5. Incline Dumbbell Curl 4 × 10–15<br>6. Triceps Pushdown 4 × 10–15 | 19 | 57 / 60 | 66 (over by 6) |
| **Fri** | 1. Leg Press 3 × 10–15<br>2. Romanian Deadlift 3 × 8–12<br>3. Seated Calf Raise 4 × 12–20 | 10 | 34 / 45 | 40 |
| **Sat** | 1. Machine Lateral Raise 6 × 12–20<br>2. Preacher Curl 6 × 10–15<br>3. Overhead Cable Triceps Extension 3 × 12–20 | 15 | 38 / 40 | 44 (over by 4) |

**Direct sets:** side delts 14, biceps 14, chest 9, back 9, quads 7, hamstrings 6, triceps 7, calves 7 = **73**. **Overlap:** 9 pulling, 7 pressing.
**Reduced:** other muscles sit at 80% of the advanced starting sets. At 100% the week needs 13 more sets and about 250 minutes, over the 240 available.
**Spacing:** focus work Mon→Thu 72 h, Thu→Sat 48 h, Sat→Mon 48 h. The week boundary matters: Saturday's curls come 48 hours before Monday's pulldowns. Saturday opens with raises because it has no main lift.
**Trade-off:** Sat→Mon is the tightest link. Friday keeps 11 spare minutes, since no nearby work needs them.
**Explanation text:** "Your longest days hold the main lifts. Saturday is a short delt and arm day. Other muscles drop about 20% to make room."

#### G · Advanced alternative: focus first on Thursday

**This is an explicit user choice, never automatic.** Only Thursday's order changes. Sets, exercises and minutes stay the same.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 4 × 6–10<br>2. Lat Pulldown 4 × 10–15<br>3. Pec Deck 2 × 12–20<br>4. Dumbbell Lateral Raise 5 × 12–20<br>5. Cable Curl 4 × 10–15 | 19 | 56 / 60 | 64 (over by 4) |
| **Tue** | 1. Back Squat 4 × 6–10<br>2. Seated Leg Curl 3 × 10–15<br>3. Standing Calf Raise 3 × 10–15 | 10 | 32 / 35 | 38 (over by 3) |
| **Thu** | 1. Machine Lateral Raise 3 × 12–20<br>2. Incline Dumbbell Curl 4 × 10–15<br>3. Seated Cable Row 3 × 10–15<br>4. Incline Dumbbell Press 3 × 8–12<br>5. Lat Pulldown 2 × 10–15<br>6. Triceps Pushdown 4 × 10–15 | 19 | 57 / 60 | 66 (over by 6) |
| **Fri** | 1. Leg Press 3 × 10–15<br>2. Romanian Deadlift 3 × 8–12<br>3. Seated Calf Raise 4 × 12–20 | 10 | 34 / 45 | 40 |
| **Sat** | 1. Machine Lateral Raise 6 × 12–20<br>2. Preacher Curl 6 × 10–15<br>3. Overhead Cable Triceps Extension 3 × 12–20 | 15 | 38 / 40 | 44 (over by 4) |

| | Default | Focus first |
|---|---|---|
| Thursday opens with | Seated row | Lateral raise, then curls |
| Likely gain | Better row and pulldown performance | Fresher raises and curls |
| Likely cost | Later focus sets | Fewer row and pulldown reps |
| Evidence | [Nunes 2021](https://pubmed.ncbi.nlm.nih.gov/32077380/): lifts done first gain more strength. No clear growth difference between orders | Same |

Monday stays compound-first to protect one heavy pull. Thursday is chosen because focus muscles have had 72 hours. Compare Thursday's rows only with other focus-first Thursdays. Return to the default if pulling reps stay down for two comparable passes [Policy].
**Prompt text:** "Start Thursday with raises and curls? Your rows will probably feel harder. This changes the order, not the amount of work."

### H · Two 20-minute cable days, quads and chest focus

**Status: needs your choice.** The brief gives no weekdays, so Mon/Thu is my assumption. After the warm-up there are 15 minutes per day. The library has **no cable quad exercise**, so half the stated focus is impossible. The usual cable fly also needs two pulleys. With one pulley, chest has no option either.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Cable Fly 3 × 12–20<br>2. Lat Pulldown 2 × 10–15 | 5 | 19 / 20 | 24 (over by 4) |
| **Thu** | 1. Cable Fly 3 × 12–20<br>2. Seated Cable Row 2 × 10–15 | 5 | 19 / 20 | 24 (over by 4) |

**Direct sets:** chest 6 of 15, back 4 of 8 = **10**. Back gets the 4-set floor, then chest gets the rest. **Overlap:** 4 pulling sets for biceps.
**Not trained:** quads 0 of 12, hamstrings, calves, side delts, biceps and triceps.
**Explanation text:** "This is not the plan you asked for. **Quads need equipment you have not listed.** Chest gets 6 sets and back gets 4. Choose what to change."

| Choice | Week | Result |
|---|---|---|
| Allow bodyweight exercises | Each day: bodyweight squat 2, cable fly 3 = 19 min | Quads 4, chest 6. Both priorities covered, but squats may become too easy |
| Put everything into chest | Each day: cable fly 6 = 18 min | Chest 12. This is V1's plan. Nothing else is trained |
| Add time or a day | Rebuild | More muscles covered. Still no quads without equipment |

A cable squat exists as an exercise but not in this library. Adding one is a separate product decision, not something to invent here.

## 5. Checks and acceptance cases

**How the weeks were made:** I designed them by hand to follow the policy, using the search to choose small-muscle placement. They are not output from a finished planner, and I have not shown that each is the top-ranked option.

**Checked by script against the repo's library and `dayMinutes` [Calc]:** exercise IDs, equipment type, exclusions, no repeats within a day, daily limits, set totals and consecutive-day links. All weeks passed. Bench, pulley and support needs are not in the library, so I checked those by hand. This does not test real session length or results.

| ID | Given | Then |
|---|---|---|
| WD-01 | B's inputs on Mon/Tue/Thu/Fri and Mon/Tue/Wed/Thu | Weekly sets match. Placement differs, with a stated reason |
| WD-02 | A changed to B | Biceps rises by 4. No other muscle falls. Main lifts still open each day |
| WD-03 | Any automatic week | No direct curls the day before a pull when a layout ranked equal on checks 1–4 avoids it |
| WD-04 | G's five limits | Each day stays within its own limit |
| WD-05 | Sat and Mon training days | The gap counts as 48 hours |
| WD-06 | E's equipment | No bench, bar or support exercise appears. Back is named as untrained |
| WD-07 | F | Chest is 8. Barbell bench is absent. Every reduced muscle is named |
| WD-08 | H | Quads are named as impossible. The plan needs confirmation |
| WD-09 | Spare time with all targets met | No sets are added |
| WD-10 | The same input twice | Identical week and text |
| WD-11 | G's focus-first option turned off | The default order returns. Sets are unchanged |
| WD-12 | A session done a day late | Queue order holds, with no debt or live reordering |

**Needs a personal trial:** actual minutes, whether leg-day curls feel better than curls after pulls, pull performance after each layout, elbow comfort, and whether the explanations help.

## 6. Limits

- Most sources were read as abstracts. Recovery studies are small, acute and mostly in young men.
- The curl and pull asymmetry rests mainly on one 16-person study. The same logic for triceps is my extrapolation.
- Starting sets are V1 defaults, not personal needs. Keeping other muscles at 100% is a judgment. RP suggests reducing them for a serious specialisation phase, as [report 01](01-rp-programming.md) discusses.
- The search fixed the main lifts and covered cases A to D only. It shows feasibility, not the best possible week.
- These weeks cover the first building pass only, not progression or a lighter week.

**Open for the independent review:** Is B's four-day arm use better than the alternative with full arm rest days? Should a plan with a time buffer beat one with more sets, as in F? Is a provisional week in E and H more helpful than showing choices first?
