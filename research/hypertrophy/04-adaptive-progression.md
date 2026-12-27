# Adaptive progression

Research for Formline, 2026-12-24. Covers how logged results should change the next set, session, week and block. It proposes policy and changes no code.

**Labels**

- **[RP]** RP says this publicly. It does not show that RP's app uses the same rule internally.
- **[Study]** Supported by the cited research, within its limits.
- **[Formline]** A proposed product choice. Every threshold with this label is adjustable.
- **[Unknown]** Not established by anything found here.

## Summary

1. **Compare effort-adjusted performance, not reps alone.** 100 kg × 8 at 0 RIR and 100 kg × 8 at 2 RIR are different results. The first should not earn more weight.
2. **Let each signal change only what it informs.** Performance sets load and reps. Recovery sets the muscle's set count. Joint discomfort changes the exercise. Pump only breaks ties.
3. **Act slowly on one bad session.** Reps to failure and RIR estimates both vary by about 1 to 2 reps. Hold after one unexplained miss, and act after two comparable ones.
4. **Treat missing as unknown.** A skipped set, blank RIR or unanswered question is never evidence of weakness or good recovery.
5. **Add sets cautiously.** RP recommends feedback-led set increases. Trials do not clearly show that rising volume beats holding a productive volume.
6. **The current engine does not do the first point.** It prescribes the same increase after 8 reps at 0, 2 or 4 RIR. See [Engine gaps](#engine-gaps).

## What RP documents

RP's help centre blocked direct access, so items marked † come from search-index extracts of the linked page, not a full read. RP's blog articles were opened directly.

| Topic | RP's public position | Source |
|---|---|---|
| Load and reps | The app raises weight by a few percentage points a week. If the next increment is too large, it adds a rep per set. † | [App progressions](https://help.rpstrength.com/hc/en-us/articles/43864744488599-Hypertrophy-App-Progressions) |
| Pace | Load increases should be small, for example 5 lb a week, or heavier dumbbells every 2 to 3 weeks. | [Progressing for hypertrophy](https://rpstrength.com/blogs/articles/progressing-for-hypertrophy) |
| Effort | Hold reps roughly steady while RIR falls. One article uses 4, 3, 2, 1. The help centre describes 3 to 4 falling to 0 to 1. † | [Progressing for hypertrophy](https://rpstrength.com/blogs/articles/progressing-for-hypertrophy), [Abs](https://help.rpstrength.com/hc/en-us/articles/32433381453463-Abs) |
| Missed RIR | Estimates are hard. Keep going and the app adjusts load and rep ranges. No formula is given. † | [Missed RIR target](https://help.rpstrength.com/hc/en-us/articles/32435225484183-Missed-RIR-Target) |
| Context | 225 × 10 at 2 RIR may show improvement over 225 × 10 at 0 RIR. Changed range of motion or technique makes results less comparable. The app also asks about pump, effort, soreness and joints. | [Truth about progressive overload](https://rpstrength.com/blogs/articles/the-truth-about-progressive-overload) |
| Sets | Low pump, little soreness and easy workload push sets up. Good pump, on-time recovery and a challenging workload hold them. Extreme pump, late healing or too much volume push them down. † | [App progressions](https://help.rpstrength.com/hc/en-us/articles/43864744488599-Hypertrophy-App-Progressions) |
| Order of evidence | Declining performance means do not add sets. Still sore means adding is unwise. A mediocre pump matters only when performance and recovery are good. | [Set increases, section 13](https://rpstrength.com/blogs/articles/in-defense-of-set-increases-within-the-hypertrophy-mesocycle) |
| Performance drop | Rule out poor sleep or stress. If circumstances were unusual, repeat the week's volume to confirm. | [Volume landmarks](https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth) |
| Local limit | Failing to tie previous reps in at least two consecutive sessions suggests local MRV. Do one session at half sets, reps and load. Then resume with sets halfway between the block's start and MRV, at about 2 RIR. | [Triceps guide](https://rpstrength.com/blogs/articles/triceps-hypertrophy-training-tips) |
| Exercise change | Keep an exercise that still brings PRs without undue pain. Consider replacing one that hurts, feels stale or brings no PRs for a whole block. | [Triceps guide](https://rpstrength.com/blogs/articles/triceps-hypertrophy-training-tips) |
| Next block | Restart around MEV. For retained exercises, continue with small increases, or lighten enough to repeat similar reps at 3 to 4 RIR. | [Volume landmarks](https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth), [Triceps guide](https://rpstrength.com/blogs/articles/triceps-hypertrophy-training-tips) |
| Override | Users can add or delete sets and change weight. † | [App progressions](https://help.rpstrength.com/hc/en-us/articles/43864744488599-Hypertrophy-App-Progressions) |

RP's published weekly set guide scores soreness and performance from 1 to 4 ([source](https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth)):

| Scores | Action |
|---|---|
| 1 on both | Add 2 to 3 sets next week |
| 2s, or a mix of 1 and 2 | Add 1 set |
| "Any 3s plus 3-4 soreness" | Hold |
| 4 on performance | Recovery session or deload |

This guide is incomplete. It does not clearly cover good performance with lingering soreness, or poor performance with no soreness. It also differs in detail from the app's three-signal description. Formline should not present either as RP's algorithm.

**Not found:** RP's exact app formula, how it scores a missed RIR, how joint pain maps to load or sets (a search summary mentioned a reduction, but I could not trace it to a page), its missed-day policy, or how it carries learning between blocks.

## What research supports

| Question | Evidence | What it means here |
|---|---|---|
| Can reps replace load increases? | [Plotkin 2022](https://doi.org/10.7717/peerj.14142): 43 trained people, 8 weeks. Load and rep progression gave broadly similar growth. | Both are valid. Use reps when the next weight is too big a jump. |
| Does effort matter? | [Robinson 2024](https://doi.org/10.1007/s40279-024-02069-2): growth increased as sets ended closer to failure. The analysis was exploratory and estimated RIR from study descriptions. | Record actual effort. It does not prove a 3, 2, 1, 0 weekly ramp is best. |
| How accurate is RIR? | [Halperin 2022](https://doi.org/10.1007/s40279-021-01559-x): people underpredicted remaining reps by 0.95 on average, with very high variation. [Refalo 2024](https://doi.org/10.1519/JSC.0000000000004653): mean absolute error was 0.65 reps for trained lifters on bench at 75% 1RM. | Useful, especially near failure and in lower-rep sets. Not exact. |
| How stable are reps to failure? | [Hernández-Belmonte 2022](https://doi.org/10.1519/JSC.0000000000004060): within-person standard error up to 1.9 reps. [Bachero-Mena 2024](https://doi.org/10.5114/jhk/190387): 16% to 21% variation between tests in 16 women. | A one-rep change is weak evidence. |
| Does more volume help? | [Pelland 2026](https://doi.org/10.1007/s40279-025-02344-w): growth rises with weekly sets, with diminishing returns. | Volume matters, but this does not test adding sets every week. |
| Does adding sets over time help? | [Enes 2024](https://doi.org/10.1249/MSS.0000000000003317): possible small growth benefit, not statistically clear. [Barsuhn 2025](https://doi.org/10.1152/japplphysiol.00476.2024): 30% or 60% more sets did not beat maintaining previous volume, though only 29 of 55 finished. | Holding a productive volume is a valid outcome. |
| Should volume reflect personal history? | [Scarpelli 2022](https://doi.org/10.1519/JSC.0000000000003558): 1.2 times each person's prior sets beat a fixed 22 sets in 16 people. | Start near logged history when available. Do not turn 1.2 into a rule. |
| Can self-reports guide training? | [Saw 2016](https://doi.org/10.1136/bjsports-2015-094758): subjective measures tracked training load better than common objective ones in athletes. | Short questions are worth asking. This did not validate pump or RP's scales. |
| Does soreness equal damage or growth? | [Nosaka 2002](https://pubmed.ncbi.nlm.nih.gov/12453160/): soreness was a poor marker of eccentric muscle damage. | Use soreness to schedule work, not to score growth. |
| Does a bad night matter? | [Craven 2022](https://doi.org/10.1007/s40279-022-01706-y): sleep loss reduced performance across exercise types by about 7.6% on average, with very high variation. | One poor session after bad sleep is weak evidence of lost capacity. |
| Must training stop with discomfort? | [Silbernagel 2007](https://doi.org/10.1177/0363546506298279): in 38 people with Achilles tendinopathy, pain-monitored activity did not worsen outcomes. | Discomfort need not mean total rest. This does not set a safe pain score for lifting or for undiagnosed pain. |
| Is a deload needed for growth? | [Coleman 2024](https://doi.org/10.7717/peerj.16777): a full week off mid-way through 9 weeks did not improve growth and reduced strength gains. | Scheduled deloads are a fatigue choice, not a proven growth boost. Lighter-training deloads were not tested. |
| Do short breaks ruin progress? | [Ogasawara 2011](https://doi.org/10.1111/j.1475-097X.2011.01031.x): 3 weeks off caused no significant size or strength loss in untrained men. [Halonen 2024](https://doi.org/10.1111/sms.14739): losses over 10 weeks returned quickly. | Do not punish missed days. Recalibrate after long gaps. |
| What changes in a cut? | [Murphy 2022](https://doi.org/10.1111/sms.14075): deficits impaired lean-mass gains but not strength gains. [Roth 2023](https://doi.org/10.1111/sms.14237): 5 and 3 sets per exercise preserved lean mass similarly over 6 weeks. | Neither automatic volume cuts nor automatic increases are justified. |

**[Unknown]** No study found here tests the complete decision system proposed below, or shows that pump-led set changes improve growth.

## Core comparison: demonstrated capacity

**[Formline]** For a comparable set:

`rep capacity = completed reps + reported RIR`

Compare that with what the next target requires. At the same load, 8 reps at 1 RIR requires a capacity of 9.

To compare nearby loads, use the Epley estimate:

`strength index = load × (1 + rep capacity / 30)`

Epley is a common approximation, not an RP rule, and it was not validated in this review. Use it only for the same exercise, small load changes and moderate reps. Do not show it as a true 1RM.

**Increase load only when the estimated capacity at the new load covers the next reps and RIR.** This also explains a normal weekly step. At 100 kg, a capacity of 10 becomes about 9 at 102.5 kg. If target RIR falls from 2 to 1, the same 8 reps remain feasible.

### When results are comparable

Require the same exercise and setup, similar set position, and no reported technique, equipment or range-of-motion change. Use the first working set as the main comparison because it carries the least fatigue. Use later sets as confirmation. A swap, new machine or major order change starts a new baseline.

## Decision priorities

**[Formline]** Apply in order. A later rule cannot undo an earlier restriction.

| Priority | Question | Action |
|---|---|---|
| 1. User and safety | Did the user override, stop, or report sharp, worsening or unusual pain? | Respect the choice. Stop progressing that exercise and offer an easier option or swap. For severe, persistent or worrying symptoms, suggest professional advice. Never diagnose. |
| 2. Validity | Is the entry plausible, complete and comparable? | If not, hold and ask for one correction. |
| 3. Phase | Is this a deload, a return after a long gap, or a new exercise? | Use that phase's rule. Do not learn normal progression from it. |
| 4. Joint discomfort | Is it new or worse on this exercise? | Do not add load, reps or sets there. Adjust or swap. Leave unrelated exercises alone. |
| 5. Performance | Does capacity cover the next target? | Progress, hold or reduce load and reps. |
| 6. Recovery | Did the muscle recover, and did performance hold? | Hold, add or remove weekly sets. |
| 7. Workload and pump | Do they agree with recovery? | "Too much" blocks an increase. Pump can only support a set change already allowed. |
| 8. Goal | Is this muscle in balanced growth, specialization, maintenance or a cut? | Cap the change to fit the goal, time and total plan. |

### Which signal changes what

| Signal | Main scope | May change | Must not do alone |
|---|---|---|---|
| Reps, load, RIR | Set and exercise | Next load and reps | Prove muscle growth |
| Joint discomfort | Exercise | Load, range, variation or swap | Reduce every exercise for the muscle |
| Soreness at next session | Muscle | Today's sets, next week's sets | Trigger a load cut when performance is normal |
| Workload | Muscle and session | Block a set increase | Override good performance with an automatic cut |
| Pump | Muscle | Support adding or holding | Add sets, remove sets or predict growth |
| Sleep, illness, stress | Session | Mark a result as less representative | Excuse repeated decline forever |
| Several muscles declining | Whole plan | Offer an early deload | Diagnose overtraining |

## Decisions by time scale

### Set

- If effort is much higher than planned, keep the next set's **RIR target** and let reps or load fall.
- If the set is easier than planned, do not force junk reps. Offer a small increase for the next set.
- Do not add extra sets mid-workout because of pump.

### Exercise, from one session to the next

| Evidence | Proposed action |
|---|---|
| Capacity covers the next target at the next weight | Take **one** available increment. |
| Capacity covers more reps, but the next weight is too large | Add a rep. |
| One unexplained miss | Hold load. Set reps that fit the target RIR. |
| Two consecutive comparable misses | Reduce load, reps or local work based on recovery. |
| First set below the rep range | Use the smallest reduction expected to return it to range. |
| RIR missing | Repeat the target and ask for RIR. Do not assume it matched the plan. |

**Equipment:** store the actual available weights, not only a nominal increment. Cable stacks, dumbbells and plates can have uneven gaps. For example, moving from 12 to 14 kg is a 17% jump. From 12 kg × 10 at 1 RIR, stay at 12 and build reps. From 12 kg × 15 at 1 RIR in an 8 to 15 range, 14 kg × 8 at 1 RIR becomes plausible, with less certainty because high-rep estimates are weaker.

### Muscle, from one week to the next

Decide once per muscle per week. Do not add a separate change for every session.

| Performance | Recovery | Workload and pump | Weekly sets |
|---|---|---|---|
| Stable or better | Early | Manageable workload, modest pump | Offer +1 |
| Stable or better | On time | Any normal response | Hold |
| Stable or better | Still sore | Any | Hold. Reduce by 1 if it repeats. |
| One unexplained drop | Recovered | Any | Hold and repeat |
| Two comparable drops | Still sore, or workload too high | Any | Offer a light recovery session, then fewer sets |
| Two comparable drops | Recovered | Low effort or poor setup | Fix effort or setup first |
| Unknown | Any | Any | Hold |

RP permits +2 to 3 in its best case. Formline's **+1 default** is more conservative because the trial evidence for progression is mixed.

"Recovered early" is weaker evidence after an unusually long gap. If the planned gap was 3 days and the real gap was 8, do not add sets because soreness disappeared.

### Goal modes

| Mode | Set policy | Success |
|---|---|---|
| Balanced growth | Add only when performance and recovery agree. | Gradual performance trend, recovery on time |
| Specialization | Give the first available increase to 1 or 2 priority muscles. Hold others and check total time. | Priority muscle progresses without wider decline |
| Maintenance | Hold the lowest planned volume that preserves performance. Load may rise if easy. | Stable performance |
| Hypertrophy while cutting | Begin near recent recoverable volume. Default to holding sets. Reduce only for poor recovery, repeated decline or limited time. | Stable load, reps and effort. Growth is possible but should not be promised. |

RP lists fat loss as one use for maintenance volume ([source](https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth)). Formline should not drop there automatically when the user's stated goal is growth while cutting.

### Missed workouts

- The next unfinished workout remains next. Do not add catch-up sets.
- Partial work can inform exercises that were completed. It cannot show that unperformed work was unrecoverable.
- Keep the planned set baseline, not the lower logged count.
- **Up to about 1 week late:** continue normally if the user feels ready.
- **About 1 to 3 weeks:** repeat the last successful load with 1 extra RIR and do not add sets.
- **More than 3 weeks:** recalibrate load and restart conservative volume.

These cut-offs are **[Formline]**. The break studies do not establish exact return-to-training rules.

### Plateau

A flat week is not a plateau. Call it a **possible plateau** only after about one full block without improvement in comparable, effort-adjusted performance. Then check, in order:

1. effort, technique, rest and equipment consistency
2. sleep, illness, diet phase and missed sessions
3. joint discomfort and recovery
4. **one** change: slightly more sets if recovery is easy, fewer if poor, or a new rep range or exercise if stale or uncomfortable

During a cut, stable performance is success, not a plateau.

### Deload

Keep the planned deload, but let the user move it. Suggest an early one when at least two of these repeat across several muscles: performance decline, late recovery, excessive workload, or poor readiness. One tired muscle calls for a local reduction, not a full deload.

RP's public deload recipes vary. The triceps guide uses MEV sets, half the reps, and week 1 load followed by half that load. The landmarks article uses maintenance volume. Neither supports describing Formline's **60% load rule as RP's method**. Treat it as an inherited choice.

Never use deload performance as a new baseline.

### Across blocks

Learn slowly, and only from normal training weeks:

| After | Safe adjustment |
|---|---|
| 1 block | Carry forward working loads, available increments, dislikes and exercises that caused discomfort. |
| 2 similar blocks | Suggest moving a muscle's starting volume by 1 set if the same pattern repeated. |
| 3 or more | Show a personal working range with its evidence. Keep it editable. |

Do not announce a personal MRV from one bad week. Blocks differ in diet, sleep, exercises and training age. [Damas 2019](https://doi.org/10.1152/japplphysiol.00350.2019) found large differences between people, but almost none between two protocols within the same person. A strong response therefore does not show that the chosen program caused it.

## Conflicting, noisy and missing signals

| Conflict | Decision |
|---|---|
| Performance up, muscle still sore | Allow normal load progression if warm-up feels fine. Hold sets. |
| Performance down, great pump | Performance wins. Do not add sets. |
| Performance down, no soreness | Do not infer overtraining. Check sleep, effort, rest and setup, then repeat. |
| Easy workload, 0 RIR | Ask what "easy" meant. Do not add sets yet. |
| Good performance, joint discomfort worse | Joint signal wins for that exercise. |
| One exercise down, others for the muscle up | Treat it as an exercise issue, not a muscle recovery issue. |
| Load is double or half the usual value | Ask for confirmation before progressing. |
| Feedback unanswered | Progress load if set data is sufficient. Hold sets. |

**Abstain means "hold and explain," not "guess."** Do so when there is no comparable history, RIR is missing, an outlier is unconfirmed, the exercise or setup changed, or strong signals conflict. Give a low-confidence suggestion only when labelled as one.

## Data worth collecting

| Data | When | Need |
|---|---|---|
| Load, reps, completion | Every working set | Required |
| Actual RIR | First working set of each exercise | Required for automatic load progression |
| RIR on later sets | When different or useful | Optional |
| Recovery | Start of that muscle's next session | One tap |
| Joint discomfort | After an exercise, only if present | One tap, then "new", "same" or "worse" |
| Workload | After the last exercise for a muscle | One tap |
| Pump | Same prompt | Optional. Lowest value. |
| Unusual day | End of session | Optional: sleep, illness, stress, rushed, equipment |
| Exercise setup and available weights | Setup or when changed | Required for reliable comparisons |
| Goal phase, including cutting | Block setup or when changed | Required |

Do not collect heart-rate variability, detailed sleep scores, daily readiness questionnaires or bar speed for the first version. They add effort without a decision that depends on them.

**Never copy target RIR into actual RIR unnoticed.** A prefilled value must be visibly confirmed. Store suggested, accepted and actual values separately.

## Overrides

- The user can change any target now, for this block, or as a standing preference.
- An override is not failed performance. Judge the result against what was actually attempted.
- Keep the original suggestion and reason for review, without nagging.
- If the same override happens twice, ask whether to make it the default.
- If discomfort is worse, warn once before a heavier choice, then respect the user's decision.

Each suggestion should state the action, evidence and confidence, for example: "Hold 100 kg. You planned 2 reps in reserve and had 0. One result is not enough to reduce the weight."

## Worked scenarios

Assume bench press, 6 to 10 reps, 2.5 kg steps. The plan was **100 kg × 8 at 2 RIR**. Next target RIR is 1.

| Actual | Capacity | Next target | Reason |
|---|---:|---|---|
| **100 × 8 at 0** | 8 | **100 × 7 at 1**, sets held | Reps matched, but only by using the planned reserve. Repeating 8 at 1 would need a capacity of 9. |
| **100 × 8 at 2** | 10 | **102.5 × 8 at 1** | Planned result. Estimated capacity at 102.5 is about 9. |
| **100 × 8 at 4** | 12 | **102.5 × 9 at 1** | Easier than planned. Take one step, because a single high-RIR estimate is uncertain. |
| **100 × 10 at 0** | 10 | **102.5 × 8 at 1** | Harder effort than planned, but the same capacity as 8 at 2. Remind the user to stop at the target. |
| **100 × 6 at 2** | 8 | **100 × 7 at 1**, sets held | Same capacity as the first case, but effort was followed correctly. |
| **100 × 5 at 0** | 5 | **92.5 × 6 at 1** | Below range. Use the smallest step expected to fit. |
| **100 × 8, RIR blank** | Unknown | **100 × 8 at 1**, low confidence | Hold load and ask for RIR. |
| **100 × 8 at 2, shoulder worse** | 10 | No increase on bench | Offer an adjustment or swap. Performance does not outrank discomfort. |

### 100 kg × 8 at 0 RIR in detail

**Later sets that day:** keep the 2 RIR goal. Staying at 100 means about 6 reps before added fatigue. Dropping to about 95 is the alternative if the user wants to stay near 8.

**Next session:** hold 100 kg and aim for 7 reps at 1 RIR. If the user can do more while keeping 1 in reserve, let them.

**If the next comparable result is 100 × 7 at 0:** that is a second miss. If the following target is 0 RIR, 95 × 8 is a reasonable reset. If recovery is also poor, offer a light session and fewer sets instead.

**If sleep or illness explains the first result:** repeat the intended target once. Do not lower the baseline.

### Multiweek example

Chest is set to balanced growth, starting at 10 weekly sets. These are invented results.

| Week | Bench target | Bench actual | Muscle feedback | Next decision |
|---|---|---|---|---|
| 1 | 97.5 × 8 at 3 | 97.5 × 8 at 3 | Recovered early, modest pump, manageable | 100 × 8 at 2. Sets 10 to 11. |
| 2 | 100 × 8 at 2 | **100 × 8 at 0** | Recovered on time, poor sleep noted | Hold 100. Aim for **7 at 1**. Hold 11 sets. |
| 3 | 100 × 7 at 1 | 100 × 9 at 1 | Recovered early, modest pump, manageable | Week 2 was probably not representative. 102.5 × 9 at 0. Sets 11 to 12. |
| 4 | 102.5 × 9 at 0 | 102.5 × 8 at 0 | On time, strong pump, hard | One rep below target is within normal variation. Take the planned deload. |
| 5 | Light deload | Completed | Feels ready | Ignore its performance. |
| Next block, week 1 | **97.5 × 8 at 3** | | | Based on unflagged weeks 1, 3 and 4. Start chest at 10 sets again. |

The next block repeats the first starting load. That is intentional: the evidence does not show a change larger than normal variation. If week 3 had instead been 100 × 7 at 0 with lingering soreness, that would be a second miss. The app should then offer a light session and fewer sets rather than continue the ramp.

**Contrasting paths from week 2:**

- **Cutting:** make the same load decision, but keep 11 sets even if recovery is early.
- **Specialization:** add a set only if chest is the priority and other muscles are stable.
- **Maintenance:** hold sets throughout. Do not chase volume.
- **Week 3 missed for 10 days:** resume at 100 × 6 at 2 RIR, with no set increase and no catch-up. That asks for the same capacity shown in week 2, with 1 extra rep in reserve.

## Engine gaps

I ran the current functions without changing them. The test used a 100 kg × 8 at 2 RIR target, a 6 to 10 rep range and 2.5 kg steps.

| Current behavior | Result | Recommendation |
|---|---|---|
| RIR does not affect whether load rises. | 8 reps at 0, 2 and 4 RIR all become **102.5 × 8**. | Gate load by effort-adjusted capacity. Highest priority. |
| Missing the rep target can still increase load. | 6 at 0 becomes **102.5 × 6**. | Compare with the target, not only the bottom of the range. |
| One rep below range causes a 20% cut. | 5 at 0 becomes **80 × 6**. | Use the smallest suitable reduction. |
| Set changes stack by exposure. | Three early-recovery, good-pump sessions move 10 sets to **16**. | Make one capped change per muscle per week. |
| Joint discomfort changes volume, not load. | A high joint rating cuts 1 set, while load can still rise. | Handle discomfort at exercise level first. |
| Logged sets form the volume baseline. | Logging 5 of 10 sets can lower the plan to the floor of **8**, even with neutral feedback. | Use the planned baseline, as the MVP decisions already propose. |

[REQ-008 and AC-008](../../.specs/mvp/spec.md) also omit effort. The example 60 kg × 8 to 62.5 kg × 8 should state both actual and next RIR. The 4.2% jump costs an estimated 1.6 reps, so 8 at 2 RIR would support about 8 at 0 next time, not 8 at 1.

These changes conflict with the current decision to keep the extracted engine unchanged. The load fix can live in Formline's adapter, but that is an implementation decision for later.

## Confidence and open questions

| Conclusion | Confidence |
|---|---|
| Actual effort must affect load progression | High as product logic. Direct trial evidence is indirect. |
| Load and rep progression are both useful | Moderate |
| Hold after one ambiguous miss | Moderate. Measurement noise supports it, but the exact rule is a choice. |
| Joint discomfort outranks progression | Reasonable caution, not a proven injury-prevention rule |
| +1 weekly set cap | Low to moderate. A conservative choice. |
| Pump improves set decisions | Low |
| Personal volume limits can be learned accurately | Low for a single user |

**Decisions needed before implementation**

1. Require RIR on the first set, or allow a "not sure" choice that holds load?
2. Accept **+1 weekly set** as the default maximum?
3. Keep a fixed week 5 deload, or make it a movable recommendation?
4. Use the proposed 1-week and 3-week return bands?
