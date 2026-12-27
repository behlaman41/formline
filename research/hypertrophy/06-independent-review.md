# 06. Independent review of reports 01–05

Date: 2026-12-24. Research only: no code, spec or other report was changed. Not medical or training advice.

## Verdict

**The direction serves the brief, but the combined rules are not ready to build.** The five reports agree on the important things: an editable plan, muscle priority kept separate from diet phase, effort-aware load, skipped work treated as neutral, and one volume decision per muscle.

Three problems block implementation:

1. **Reports 02 and 04 stall when combined.** With steady effort (02) and 04's load gate, a user who hits every target exactly is never progressed.
2. **No volume cap fixes time or specialization by itself.** Balanced growth outgrows its lower days in week 3 even at +1 set. Emphasised chest still falls behind biceps at +1 or +2.
3. **The rules act on noise more often than they suggest.** Under plausible assumptions, "two misses" is triggered by chance about 10–16% of the time per lift.

I found no fabricated citation among those I checked, and no retracted study used as support. The most important evidence corrections are in [Citation audit](#citation-audit).

## How to read this

| Label | Meaning |
|---|---|
| **RP app** | RP documentation of what its app does |
| **RP coaching** | RP advice to people, not proof of app behaviour |
| **Study** | Independent research |
| **Inference** | My reasoning or arithmetic |
| **Formline choice** | A product decision that no source settles |

**Severity:** *Blocker* = resolve before building that rule. *Major* = likely wrong or misleading result. *Minor* = wording or completeness.

References such as `04:88` mean report 04, line 88.

## Prioritized findings

| # | Severity | Finding | Remedy | Confidence |
|---|---|---|---|---|
| F1 | Blocker | Steady RIR plus 04's gate stalls progression | Add an explicit way to earn a rep | High |
| F2 | Blocker | Time breaks even at +1 set | Check time per day, every week | High |
| F3 | Blocker | A cap does not make specialization work | Budget sets and exercise slots together | High |
| F4 | Major | Epley gate is sharper than its inputs | Tolerance band, no extrapolation | High on arithmetic, moderate on remedy |
| F5 | Major | Two-miss rule has a high false-alarm rate | Require corroboration before cutting | Moderate |
| F6 | Major | "Miss" merges failure with stopping early | Classify the cause first | High |
| F7 | Major | Later-set collapse is noted but has no rule | Hold and flag | High |
| F8 | Major | Partial work can still earn sets | Partial exposure cannot support an increase | High |
| F9 | Major | Cold start is underspecified | Separate calibration state | Moderate |
| F10 | Major | Frequency changes break comparisons | New baseline, no automatic change | Moderate |
| F11 | Major | Feedback, emphasis, cut and deload rules conflict | See [Reconciliation](#reconciliation) | Moderate |
| F12 | Major | Pause and block-start rules conflict with the spec | Amend AC-007 and AC-012 | High |
| F13 | Minor | Some evidence is overstated or incomplete | See [Citation audit](#citation-audit) | High |
| F14 | Minor | Indirect sets shift totals by assumption, and unequal sides are undefined | Inform only, and mark one-sided sets partial | High |

### F1. The load gate stalls under steady effort

04:88 raises load only when estimated capacity covers the next target. 02:157 proposes about 1–3 RIR instead of a ramp to 0. Take 100 kg × 8 at 2 RIR, completed exactly, with 2 RIR again next time:

| Next option | Capacity needed | Capacity shown | Result |
|---|---:|---:|---|
| 102.5 × 8 at 2 | 10 | 9.02 | Blocked |
| 100 × 9 at 2 | 11 | 10 | Blocked |
| 100 × 8 at 2 | 10 | 10 | Repeats |

Perfect compliance shows only the capacity already prescribed. The user must beat the target to progress, and the app never says so.

Under a 3 → 0 ramp the gate moves, but mostly by spending reserve. 100 × 8 at 3, 102.5 × 8 at 2, 105 × 8 at 1 and 107.5 × 8 at 0 all give an Epley index of about 136–137. **That is rising effort, not evidence of improvement.** 04 should not count it as a performance trend.

**Remedy (Formline choice):** treat reps as a prediction and RIR as the stopping rule, so a user may exceed the rep target. After repeated on-target sessions, offer one extra rep at the same RIR. Label it a test, not earned capacity.

### F2. Weekly time fails with either cap

03's balanced example uses at most 4 days × 60 minutes. The two lower days share 120 minutes. I used 03's own time formula and added sets evenly.

| Growth per muscle | Week | Sets | Lower days (limit 120) | Total (limit 240) |
|---|---:|---:|---:|---:|
| Hold | 1–4 | 66 | 104 | 196 |
| +1 | 2 | 74 | 115 | 215 |
| +1 | 3 | 82 | **126** | 234 |
| +1 | 4 | 90 | **137** | **253** |
| +2 | 2 | 82 | **126** | 234 |
| +2 | 4 | 114 | **170** | **310** |

At +1 in week 3, the weekly total fits but the days do not. 03:153 rightly calls for growth only into available time, but 04 has no matching step. This assumes every muscle earns every increase, so it is a stress case, not a forecast.

The formula also leaves out ramp-up sets for each exercise and extra unilateral time from the worked examples. [RP's warm-up guide](https://help.rpstrength.com/hc/en-us/articles/43549480893591-Warm-ups-and-Starting-Weights) describes up to three warm-up sets before some lifts (RP coaching).

**Remedy:** allocate time per day before offering a set. Show 03's "earned but not added" message when it does not fit. Use the user's logged pace once available.

### F3. A smaller cap does not fix specialization

05:8 correctly shows emphasis inverting. Its proposed bounded weekly change (05:174) does not cure that. Spec Example B over three increases:

| Weekly cap | Emphasised chest | Growing biceps |
|---|---|---|
| +1 | 11 → 12 (+9%) | 8 → 11 (+38%) |
| +2 | 11 → 12 (+9%) | 8 → 14 (+75%) |

Chest has two exercises, and the engine allows six sets each. 03's MEV + 4 also does not fit: 14 chest sets need at least three slots. Side delts at 12 would start at the ceiling of their two slots.

**Remedy:** plan sets, slots, day time and growth room together. When the user specializes, name which muscles hold or drop. The trade-off is a sound allocation choice, but 02 is right that no trial it found tests it directly.

### F4. The Epley gate is falsely precise

The arithmetic in 04 is mostly correct. The problem is treating close estimates as decisions.

- **04 breaks its own rule.** Its week 1 step from 97.5 × 8 at 3 to 100 × 8 at 2 needs a capacity of 10. The formula gives **9.975** (04:288). With strict comparison, the documented example fails.
- **Load alone changes the answer.** With 2.5 kg steps, holding 8 reps while RIR falls from 3 to 2 fails at 60 kg (9.36) and 80 kg (9.76), and passes at 120 kg (10.16).
- **AC-008 fails even from 3 RIR.** 60 × 8 at 3 supports 62.5 × 8 at about 1.4 RIR, not 2. 04:317 covers only the 2 RIR case.
- **It is stricter than RP's own coaching example.** RP moves 100 lb × 10 at 2 RIR to 105 × 10 at 1 RIR ([Chest guide](https://help.rpstrength.com/hc/en-us/articles/32433153518359-Chest)). Epley gives a capacity of 10 at 105, one short.
- **Formulas diverge at high reps.** For 04's 12 → 14 kg example at capacity 16, Epley predicts 9.4 reps and Brzycki 12.5.

[Nuzzo et al., 2024](https://pubmed.ncbi.nlm.nih.gov/37792272/) pooled 952 rep tests. People varied at the same relative load, and leg press allowed more reps than bench press. One fixed curve for every exercise is therefore a rough aid.

RIR error passes straight through. If the user reports 8 at 2 RIR and has misjudged by two reps, true capacity is anywhere from 8 to 12. The proposed 102.5 × 8 could then be about one rep beyond failure or leave 3 in reserve.

**Remedy:** keep the index internal and use it only for one adjacent step on the same exercise. Define a tolerance, and let the user stop at the target RIR. Prefer rep progression when the step is coarse, reps are high or RIR is uncertain. No source sets the right tolerance.

### F5. Two misses can easily be noise

04:135–136 holds after one miss and may reduce after two. The studies it cites report intrasubject error of up to 1.9 reps ([Hernández-Belmonte et al.](https://pubmed.ncbi.nlm.nih.gov/34027915/)) and an average RIR error of 0.65 reps with an SD of 0.78 ([Refalo et al., 2024](https://pubmed.ncbi.nlm.nih.gov/37967832/)).

I simulated a lifter whose true capacity exactly meets the target:

| Assumed combined SD | One false miss | Two in a row | At least one of 8 lifts |
|---:|---:|---:|---:|
| 1.0 rep | 31% | 10% | 55% |
| 1.5 reps | 37% | 14% | 69% |
| 2.0 reps | 40% | 16% | 75% |

This assumes normal, independent errors, a one-rep threshold and one two-session check per lift. It illustrates risk and does not estimate a real user's rate.

**Remedy:** ignore shortfalls smaller than the chosen tolerance. Before cutting sets, require a second signal, such as another exercise for that muscle, later sets or poor recovery. A repeated single-lift miss should first prompt a check or a small load change.

### F6. Failure is not the same as missing effort

From 100 × 8 at 2 RIR, these all miss the rep target:

| Log | Meaning | Appropriate response |
|---|---|---|
| 6 at 0 | Could not do more | Capacity shortfall |
| 6 at 2 | Followed RIR, lower capacity | Capacity shortfall, good compliance |
| 6 at 4 | Stopped early | Not a shortfall. Capacity is 10 |
| 6, RIR blank | Unknown | Hold and ask |
| 6, stopped for pain | Exercise problem | Do not progress it |

04's table covers the first two and blank RIR. Its formula would *increase* load after 6 at 4, despite missed work and a less reliable estimate. RIR predictions were less accurate further from failure ([Halperin et al., 2022](https://pubmed.ncbi.nlm.nih.gov/34542869/)).

**Remedy:** store a stop reason only when reps are missed. Hold after an early stop.

### F7. Later-set collapse has no decision

05:64 shows reps of 8, 4, 3 and 2 earning 62.5 × 8. I reproduced it. 04:92 uses later sets "as confirmation" but never says what happens when they disconfirm.

Some drop is expected, especially near failure. [Refalo et al., 2024](https://pubmed.ncbi.nlm.nih.gov/38393985/) found greater rep loss when training to failure. Collapse should therefore not automatically mean poor recovery.

**Remedy:** compare later sets with the user's usual drop-off at similar rest. An unusual collapse holds load and sets, and asks about rest or effort. With no history, hold without diagnosing.

### F8. Skipped work can still produce an increase

The reports rightly stop skipped sets from *reducing* the plan. None clearly stops them from *raising* it. If 12 sets are planned, 6 are done and the user recovers early, 04:148 can offer +1 to reach 13. Easy recovery from half the work says little about 12 or 13.

I also reproduced a floor effect: a baseline of 5 logged sets with a neutral signal returns 10 for chest, its MEV.

**Remedy:** partial work may update the load of completed exercises. It cannot support a set increase. An unperformed first set must not make set 2 the new comparison set.

### F9. Cold start needs its own state

[RP](https://help.rpstrength.com/hc/en-us/articles/43864744488599-Hypertrophy-App-Progressions) gives no suggested weight without history and lets the user choose by RIR. The reports adopt the blank weight but not what follows.

- Early change mixes learning, load finding and calibration. [Wiedenmann et al., 2026](https://pubmed.ncbi.nlm.nih.gov/42632893/) found RIR error fell by up to 2.3 reps over six sessions.
- Plateau, two-miss and personal-volume rules all need history the user lacks.
- 03's recent-weekly-sets question is optional, so a table value will often be the starting point.

**Remedy:** mark a new exercise as calibrating. Allow load correction, but no plateau, miss or volume inference. How many sessions this lasts is a Formline choice.

### F10. Changing frequency changes the evidence

One capped change per muscle per week correctly stops four sessions from adding four times. It does not cover a mid-block change in days.

- Moving 12 sets from two sessions to four halves each dose and shortens recovery. "Recovered on time" no longer means the same thing.
- Set position and fatigue change, so first-set comparisons may reset.
- One queue pass is not a calendar week. 03's 66 sets at three sessions a week on a 4-day plan is about 50 per seven days.
- RP's [chest guide](https://help.rpstrength.com/hc/en-us/articles/32433153518359-Chest) gives different average MRVs by frequency: about 20 sets at two sessions, 25 at three and 30 at four (RP coaching). One fixed library MRV cannot represent that.

**Remedy:** decide once per muscle per pass, never per session. A frequency edit preserves planned sets, starts a new recovery comparison and makes no automatic volume change. Show both sets per pass and actual sets over seven days.

### F14. Indirect and unilateral work

- **Indirect:** 03 is right to show it separately. RP says its landmarks [already include indirect pressing volume](https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth), so subtracting it again would double count. The 0.5 weight fits group data and is not a personal conversion.
- **Example:** 10 direct triceps sets plus 10 pressing sets are 10, 15 or 20 sets at weights of 0, 0.5 and 1. That can move a muscle across a landmark, so indirect sets should inform, not trigger changes.
- **Unilateral:** 05's unit error is real. I reproduced 4 + 4 sets becoming 16 on input and 6 + 6 on output. One set should mean both sides for volume, with extra time counted separately.
- **Gap:** no report defines unequal sides. RP says to start with the weaker side and match its reps ([Dumbbells](https://help.rpstrength.com/hc/en-us/articles/43549592737175-Logging-Dumbbell-Movements)). If only one side is completed, the set should be partial.

## Reconciliation

### Set changes: 02 hold, 03 +2, 04 +1, RP feedback

These answer different questions and need not be averaged.

| Source | What it says | Type |
|---|---|---|
| RP app | Pump, soreness and workload adjust sets. Amounts are not published | RP app |
| RP landmarks article | Up to +2–3 in its best case | RP coaching |
| 02 | Hold by default | Inference from mixed trials |
| 03 | At most +2 a week | Formline choice |
| 04 | At most +1 a week | Formline choice |

**Recommended rule:** hold is the default *state*. For a growing or emphasised muscle, +1 is the largest *offer*. It needs complete comparable work, stable performance, on-time or early recovery and available time. Retire +2 for now.

This keeps RP-inspired feedback without claiming that rising volume is proven. Holding is not proven better either: mixed trials do not show that additions are ineffective. A pure-hold app would be simpler, but would drop a feature central to the brief.

**Pump:** never let it add sets by itself. **Soreness:** one late recovery blocks an increase, and a repeat may reduce sets. This is gentler than RP's direction, and should be labelled as Formline's.

### Fixed landmarks

Keep them editable and call them starting estimates. Do not simply replace the library with "RP's numbers", because RP publishes several:

| Chest | MV | MEV | MRV |
|---|---|---|---|
| `src/library.ts` | 8 | 10 | 22 |
| [RP blog guide](https://rpstrength.com/blogs/articles/chest-hypertrophy-training-tips) | 2–4 | 4–6 | 16–24 |
| [RP help guide](https://help.rpstrength.com/hc/en-us/articles/32433153518359-Chest) | About 4 | At least 6 | About 20–35 by frequency |

03:48 cites only the blog. Lower defaults would fit more users' time, but that is a product reason, not proof they are more accurate. Prefer recent logged sets when known.

### Emphasis

RP describes Emphasize as *progressing* from MEV toward MRV, and Grow as staying closer to MEV ([definitions](https://help.rpstrength.com/hc/en-us/articles/43549477104151--Grow-Maintain-and-Emphasize-Progressions)). 03's MEV + 4 changes the *starting amount*. Both are valid designs, but MEV + 4 is not RP's definition.

If hold is the default, the starting amount must carry most of the emphasis. Use a visible share of the time budget plus first claim on +1 offers. Treat +4 as an adjustable example, subject to slots and recent volume.

### Cutting

RP suggests setting all major muscles to Emphasize and letting feedback slow the build ([diet guide](https://help.rpstrength.com/hc/en-us/articles/45290372340759-Training-While-Dieting-with-the-RP-Hypertrophy-App)). Reports 02–04 prefer holding.

- [Roth et al., 2023](https://pubmed.ncbi.nlm.nih.gov/36114738/) found no detected difference between three and five sets per exercise over six weeks.
- [Roth et al., 2022](https://pubmed.ncbi.nlm.nih.gov/35146569/) called the evidence insufficient, but noted that studies *increasing* volume appeared to spare more lean mass than those reducing it. 02 and 03 mention the lean toward higher volume, but not this point about increases.

**Recommendation:** start from recent tolerated volume and hold, with additions off unless the user enables them. Do not cut sets because a cut was selected. Explain that this differs from RP. "Keep muscle, build where possible" is suitable wording. Stable logged performance is encouraging but does not measure muscle retention.

### Deload timing

- Keep a planned deload the user can move, skip or start early.
- 01:142 found no *automatic* early deload. RP does document a **manual** one: users can shorten or extend the block if they "need to deload early" ([length guide](https://help.rpstrength.com/hc/en-us/articles/43549555189399-Change-the-Length-of-Your-Mesocycle)). 01:126 lists the length change but misses this purpose.
- 04:195 needs a definition of "several muscles". Shared causes such as poor sleep can make many signals move together.
- The 60% load rule remains an inherited choice. RP's app page says "around your week 1 numbers".
- Deload sets must not exceed the last building week. I reproduced forearms going from 1 + 1 to 2 + 2.

### Carryover

AC-012 says the next block starts "from the last building week" without saying what carries over. Separate four things:

| Item | Recommendation |
|---|---|
| Exercises and equipment | Carry over |
| Load | Reset from recent comparable normal sessions to suit the new RIR |
| Sets | Return to the chosen starting allocation, not the final peak |
| Deload and flagged sessions | Exclude from the baseline |

RP says weights and targets transfer when a block is copied unchanged, but not which week supplies them ([Finished Mesocycle](https://help.rpstrength.com/hc/en-us/articles/44019834219543-Finished-Mesocycle)). RP coaching says to restart near MEV. 04's changes to starting volume after two similar blocks should be deferred, because two blocks cannot separate volume from diet, sleep or learning.

### Pauses

04:177 changes the target after about 1–3 weeks. AC-007 expects the next session unchanged after 10 days. Both can hold if AC-007 means the *workout and its order* stay the same while load may be recalibrated. RP is stricter: after a week or more away early or mid-block, it advises starting a new block ([Missing a Day](https://help.rpstrength.com/hc/en-us/articles/43864772559383-Missing-A-Day-of-Training)). The 1 and 3-week bands are conventions.

## Citation audit

I checked abstracts for the main load, volume, effort, deload, maintenance and cutting studies, the full text of one, and RP help articles through RP's public API. RP blog pages were read through a summarizing tool, so check wording there before quoting it.

| Reference | Finding | Action |
|---|---|---|
| 02:95, Bartolomei 2024 | Groups were **not randomly assigned**, which the authors list as a limitation ([full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC11343444/)). 02 omits this | Add it. Weak evidence against recovery-based set changes |
| 04:70, Murphy 2022 | "Not strength gains" is too firm. The controlled comparison was not significant (ES −0.31, p = 0.28) ([abstract](https://pubmed.ncbi.nlm.nih.gov/34623696/)) | Use 02's "not clearly strength" |
| 02:44 and 04:62, Enes 2024 | Both omit that adding sets **improved squat strength** ([abstract](https://pubmed.ncbi.nlm.nih.gov/37796222/)) | Add it. Growth remains uncertain |
| 02 and 04, Barsuhn 2025 | Reported fairly. With 29 of 55 finishing, it cannot show equivalence | Keep the caveat |
| 02:51, Barbalho | [Retraction confirmed](https://pubmed.ncbi.nlm.nih.gov/31188644/) | Keep excluded |
| 04, Coleman 2024 | Tested a week of **no training** ([abstract](https://pubmed.ncbi.nlm.nih.gov/38274324/)) | Do not apply it to lighter deloads. 04 already says so |
| 02 and 03, Remmert 2026 | About 11 sets is a detectability point, not a ceiling ([abstract](https://pubmed.ncbi.nlm.nih.gov/43155272/)) | Keep as a soft warning |
| 02 and 03, Bickel 2011 | Maintenance followed only 16 weeks of training ([abstract](https://pubmed.ncbi.nlm.nih.gov/21131862/)) | Do not turn it into a dose for trained lifters |
| 03 and 04, "blocked" RP pages | I could read the help articles through the public API, as 01 did | Replace excerpt labels after a direct check |

**Unverifiable:** RP's set amounts, load percentages, RIR schedule, joint-feedback effect and next-block seeding remain unpublished in the pages I read. The joint claim in 01 rests on one RP article that I did not recheck.

## Is report 05 scoped accurately?

**Mostly yes.** I reproduced its main Formline results: RIR ignored, the ~20% cut from 60 to 47.5 kg, exposure stacking (12, 14, 16), order-dependent soreness (11 or 10), unilateral doubling, the maintain bypass and the deload increase. I also read the Mezo code behind target write-back, default feedback and delayed soreness.

| Point | Clarification |
|---|---|
| "Volume rises by default" (05:9) | This is **Mezo's service** behaviour. Formline has no adapter, and its plan already uses one record per muscle per session |
| Double soreness penalty, defeated typo guard | Mezo service issues. Useful regression cases, not current Formline bugs |
| Example B reaching 20 biceps sets | Correct for repeated +1 at every session. It is a stress case, as 05's limits say |
| Feedback order effect | Comes from clamping at MEV. Starting at 12 chest sets, both orders return 12 |
| "One bounded change per week" | Right scope, but it does not say how to combine conflicting sessions and does not fix F2 or F3 |
| "Use RIR error and later sets" | Right need, no rule. 04 supplies the first part only |

I did not rerun the three full test suites or 05's workout-app and Mezo builder examples.

## Retain, change, defer

**Retain**
- Editable suggestions, stable IDs, planned and actual values stored separately, and the no-backlog queue.
- Priority separate from diet phase. The same split may suit both growth and a cut.
- Actual RIR on the first set, with "not sure" allowed and treated as hold.
- One feedback decision per muscle, reasons for every change, and uncertainty shown.

**Change before building**
- Load rule: F1 and F4–F7.
- Volume rule: hold by default, +1 offer, complete work only, time and slot checks.
- Maintain: bypass growth, and choose separate load and effort rules.
- AC-007, AC-008 and AC-012, plus the 0 RIR default in REQ-010.
- The accepted decision to use Mezo's volume and load rules. An adapter that replaces them is a changed decision, not a detail.

**Defer**
- Learned personal volume limits, plateau diagnosis and automatic early deloads.
- Indirect-set conversion as a decision input.
- A general optimiser and automatic exercise rotation.
- Any claim to measure muscle growth or retention.

## Minimal acceptance cases

Each should fail if the stated rule is absent. Cases with thresholds need the decisions below first.

| ID | Given | Expected |
|---|---|---|
| R-01 | 100 × 8 at 2 RIR hit exactly in repeated sessions, target RIR steady | A rep test is offered by the chosen session. It never repeats forever without explanation |
| R-02 | 100 × 8 at 0, 2 and 4 RIR | Results are not all the same. 0 RIR does not earn load |
| R-03 | 97.5 × 8 at 3, next target 2 RIR | The result matches the documented tolerance, including the 9.975 boundary |
| R-04 | 6 at 0, 6 at 4 and 6 with blank RIR | Shortfall, early stop and unknown are distinct. None raises load |
| R-05 | Sets of 8, 4, 3 and 2 against a target of 8 each | No load or set increase, and no recovery diagnosis |
| R-06 | 12 sets planned, 6 done, early recovery | Plan stays at 12 |
| R-07 | One muscle, same total work and feedback, 2 or 4 sessions | Same weekly change, at most +1 |
| R-08 | Balanced example, all muscles earn +1 through week 3 | No day exceeds 60 minutes without consent. Unplaced sets are listed |
| R-09 | Emphasised chest in two slots | Planner adds a slot or shows the limit. It does not silently favour biceps |
| R-10 | A cut with additions off and good feedback | Sets hold. Load may still progress |
| R-11 | 5 unilateral sets, then one set with only one side done | 5 sets count as 5. The one-sided set is partial |
| R-12 | Two sessions changed to four mid-block | Total sets unchanged, recovery comparison restarted |
| R-13 | 10-day pause | Same workout is next. Any load change is explained |
| R-14 | New block after a peak and deload | Sets return to the starting allocation. Deload loads are ignored |
| R-15 | New exercise with no history | Weight is blank. No miss, plateau or volume conclusion |
| R-16 | Same feedback, all inputs shifted by ±1 RIR | Any target changes by no more than one step |

## Remaining decisions

These need Aman. My recommendation comes first.

1. **How do sets grow?** Offer +1 for approval. Alternatives: automatic +1, or hold only.
2. **Steady effort or a ramp?** Steady 1–3 RIR with optional failure on suitable exercises. The alternative is the current ramp to 0.
3. **What during a cut?** Hold, with an opt-in for additions. The alternative is RP's all-Emphasize approach.
4. **How is emphasis expressed?** A larger starting share plus first claim on additions. The alternative is the same start with faster growth.
5. **Which starting volumes?** Recent logged sets first, then an editable default. The default values remain open.
6. **What tolerance and rep-test timing should the load rule use?** Evidence does not settle this. Choose simple values, then replay real logs.

## Limits

- The counterexamples test logic, not training outcomes.
- The noise model is illustrative, and the time results depend on 03's untested formula.
- This was a targeted citation check, not a new systematic review. Most studies were read as abstracts.
- I did not use the RP app. Documentation is not observed behaviour.
