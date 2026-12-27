# RP Hypertrophy: documented behavior, goal selection to next block

Accessed 2026-12-24. Research only. This describes RP's product, not formline's rules.

## Bottom line

- RP publishes the **direction** of its rules, not the formulas. Set thresholds, load percentages, the RIR schedule and deload percentages are all undisclosed.
- The user logs weight and reps. RIR is a displayed target. No field for *achieved* RIR is documented.
- Sets respond to pump, soreness and workload. Load rises "a few percentage points" a week, or each set gains a rep when the next weight step is too big.
- The app does not know the user's diet phase. Cutting is handled through setup advice and feedback.
- RP's advice on Grow versus Emphasize contradicts itself (see Conflicts). Formline should not copy those labels without defining them.

## Evidence labels

- **[APP]** RP documentation describing what the app does.
- **[COACH]** RP advice to people. Not evidence that the app does it.
- **[INFER]** My reading. Not stated by RP.
- **[UNKNOWN]** Not found in the sources reviewed.

Dates in brackets are Help Center `edited_at` dates or page publication dates.

## 1. Goals, priorities and split

| Finding | Type | Source |
|---|---|---|
| A block starts from a template, a copied block, a blank plan or the meso builder. | APP | [Building a Mesocycle][build] [2026-12-04] |
| The builder takes days per week and an emphasis per muscle, then builds the structure. Emphasis slots are limited. The limit is not given. | APP | [Building][build] |
| **Emphasize** adds volume when the user responds and recovers well, moving from MEV up to MRV. **Grow** adds only when needed and stays nearer MEV. **Maintain** stays at MV. | APP | [Progressions by priority][gme] [2026-10-01] |
| A muscle's progression rate can be changed mid-block and affects volume from then on. | APP | [Long Workouts][long] [2026-09-30] |
| Recommend Exercises picks at random from exercises matching the filters. | APP | [Exercise Selection][select] [2026-12-04] |
| Choose the number of days you can repeat every week. | COACH | [Training Days][days] [2026-10-06] |
| Upper/Lower is usually the 4 and 5-day whole-body templates. Push/Pull/Legs is the 6-day one. | APP | [Template Selection][template] [2026-11-25] |

No diet-goal input appears in the documented builder steps. The mapping below is advice, not automation.

| Formline goal | RP guidance [COACH] | Source |
|---|---|---|
| Balanced growth | All muscles can be set to Emphasize if everything needs to grow. | [Training While Dieting][diet] [2026-11-25] |
| Specialization | Best during muscle gain. Emphasize top priorities, Grow others, Maintain the rest. | [Training While Dieting][diet] |
| Maintenance phase | Balanced setup, or a light priority without pushing volume as hard. | [Training While Dieting][diet] |
| Cutting | Balanced full body with **all major muscles on Emphasize**. A focused plan is allowed, with a trade-off for the other muscles. | [Training While Dieting][diet] |

"Maintenance" means two things here: a diet phase, and a per-muscle volume setting. Keep them separate in formline.

For cutting, RP says volume "will usually build more slowly" because the app follows feedback ([diet guide][diet]). RP's two apps [do not share data][together] [2026-11-13]. RP also advises cutting sets before effort if performance drops and soreness lingers ([Diet Coach guide][dietcoach], COACH, 2026-11-25).

## 2. Effort target versus logged data

- **[APP]** Rows start empty. Entering a weight fills it into the next sets, and the user can overwrite it. ([Logging][log], 2026-12-06)
- **[APP]** The reps box shows a target RIR in week 1 and for any set added later. The user then enters reps done. ([Logging][log])
- **[INFER]** Other sets in later weeks probably show a rep target. RP does not say so outright on that page.
- **[APP]** Displayed RIR is "a guide, not a rule" and cannot be edited. A user who prefers another RIR trains to it and logs actual work. The next sessions are planned from those logs. ([Missed RIR][missedrir], 2026-11-22)
- **[COACH]** Working sets start from a weight that leaves about 3 RIR. ([Starting Weights][warm], 2026-11-20)
- **[APP]** Every logged set counts as a working set, so warm-ups should not be logged. ([Starting Weights][warm])
- **[APP]** Training gets closer to failure across the block. ([Deload Week][deload], 2026-11-17)
- **[UNKNOWN]** The RIR for each week and block length, and whether it varies by exercise or experience.

RP's older chest guide starts at 3 to 4 RIR and ends at 0, or 1 where a bar could fall on the lifter ([Chest][chest], COACH, 2025-08-15). That is not a published app schedule.

## 3. Feedback: timing and granularity

| Question | Answer | Status |
|---|---|---|
| Which signals? | Pump, soreness and workload | APP: [Progressions][prog] [2026-11-17], [product page][product] |
| When is feedback asked? | After the last set of an exercise is skipped, the app asks for feedback. The same page says the prompt triggers on the last set for a muscle that day. | APP: [Changing Set Number][sets] [2026-11-20] |
| Per exercise or per muscle? | The page mentions both and does not say which question belongs to which. | UNKNOWN |
| When is soreness asked? | Not stated. The "healing on time" wording implies it follows recovery from earlier work. | INFER |
| Is joint pain asked, and what does it do? | An RP article says reporting hurting joints or extreme soreness reduces volume **or** load next session. The current progression page does not mention joints. | APP claim, weakly documented: [RP article][joint] [2025-12-15] |
| Exact options and scores? | Not published | UNKNOWN |

Formline's plan to ask soreness at the muscle's next session is reasonable, but is not confirmed RP behavior.

## 4. Progression

**Load and reps [APP], from [Progressions][prog]:**
- Weight rises by "a few percentage points each week".
- If the next increment falls outside that range, the app adds one rep to each set instead.

**Sets [APP], from [Progressions][prog]:**

| Feedback pattern | Set change |
|---|---|
| Low pump, barely sore, workload easy | More |
| Good pump, soreness healing just in time, workload near the limit | None |
| Amazing pump, not healed in time, too much volume | Fewer |

RP says volume rises only if the user signals they can handle more ([Long Workouts][long]). Mid-block set cuts are likely the result of feedback ([Training Got Too Easy][easy], 2026-11-17).

**[UNKNOWN]**
- Percentages, rounding, rep caps and range resets.
- How many sets are added or removed, and to which exercise.
- How mixed signals resolve, such as low pump with high soreness.
- What happens to load after missed reps.
- Whether performance directly affects set count.

**[COACH] General rules that must not be presented as the app's algorithm:**
- The [volume landmarks article][landmarks] [2017-01-04] scores soreness and performance from 1 to 4. Both at 1 adds 2 to 3 sets. Scores of 2, or a mix of 1 and 2, add 1. A performance score of 4 calls for recovery or a deload. The article says the app automates "much of" this progression, not that it uses this table.
- The [chest guide][chest] says to add reps when load steps are too large, but stay within the rep range. When reps would leave the range, take the larger step.
- The same guide treats two consecutive sessions of failing to match reps as a likely local MRV. It then suggests one session at half sets, half reps and half load.

## 5. Equipment steps

All [APP].

- Custom weights restrict recommendations to weights the user has. Per-exercise lists override equipment-type lists. ([Custom Weights][custom], 2026-12-04)
- Type-wide lists cover barbell, Smith machine, dumbbell and Freemotion. Machines and cables are set per exercise. ([Custom Weights][custom])
- Lists hold 1 to 100 values in multiples of 0.25, separately for lb and kg. ([Custom Weights][custom])
- For weighted bodyweight work, enter only the added load. For assisted work, enter only the assistance. ([Custom Weights][custom])
- For dumbbells, RP recommends entering the weight of one. For unilateral work, log one side's reps, starting with the weaker side. ([Dumbbells][db], 2026-09-30)
- Units are locked for the block. ([Changing Units][units], 2026-10-06)

This feature is new: [release 1.4.0][releases] is dated 2026-12-03. Older reviews may describe different behavior.

**[UNKNOWN]** How the "few percent" test treats custom lists, and whether assisted exercises progress by lowering assistance.

## 6. Edits during a block

| Edit | Documented result [APP] | Source |
|---|---|---|
| Add or delete a set | Future workouts build from the new total. | [Changing Set Number][sets] |
| Overwrite a weight | Allowed at any time. Later sessions use logged work. | [Progressions][prog], [Missed RIR][missedrir] |
| Add, remove or replace an exercise | "Repeat" applies it to future weeks. Otherwise it is for this workout only. | [Add/Remove][exercise] [2026-11-20], [Replace][replace] [2026-11-17] |
| Use an exercise with no history | No suggested weight. Pick a load by RIR and log it. | [Replace][replace] |
| Reorder exercises | One session, or all remaining weeks. | [Reorder][reorder] [2026-10-13] |
| Add, delete or reorder days | Only before the block is created. Days can be skipped afterwards. | [Training Days][editdays], [Day Order][order] [both 2026-11-25] |
| Change block length | Allowed mid-block, up to 8 weeks including the deload. | [Change Length][length] [2026-09-30] |
| Reset a workout | Only while it is active. | [Reset][reset] [2026-11-20] |

## 7. Missed days

- **[APP]** Days run in order, not by date. Weekday names are only labels. ([Day Order][order])
- **[APP]** A user can do the missed session later, or skip it. Skipping marks unfinished sets as skipped and cannot be undone. ([Missing a Day][missed], 2026-11-25)
- **[COACH]** After a week or more away late in a block, go to the deload or count the time off as one. Early or mid-block, start a new block. ([Missing a Day][missed])
- **[UNKNOWN]** How skipped sets affect later load or volume, and whether a long gap triggers any automatic change.

## 8. Deload and next block

- **[APP]** The final week is always the deload. A 5-week block is 4 training weeks plus the deload. ([Deload Week][deload])
- **[APP]** It has fewer sets and lighter weights, "generally around your week 1 numbers". ([Deload Week][deload])
- **[APP]** To skip it, the user ends the block and builds a new one. RP advises against this. ([Training Got Too Easy][easy])
- **[APP]** Copying a finished block carries over weights and targets if everything is copied unchanged. A changed exercise has no data in that slot. Units cannot change in a copy. ([Finished Mesocycle][finished], 2026-10-05)
- **[UNKNOWN]** Deload set count, rep and RIR targets. I found no documentation of an automatic early deload.
- **[UNKNOWN]** Which week's weights seed the copied block, and whether set counts or feedback history carry over.

## Conflicts between RP sources

1. **Specialization labels.** [Template Selection][template] says priority muscles go on **Grow** and secondary ones on **Emphasize**. [Training While Dieting][diet] says the reverse, and the [definitions][gme] support that reverse. Template Selection is probably a wording error [INFER].
2. **Deload volume.** The [chest guide][chest] says MEV. The [landmarks article][landmarks] says MV. The app page gives only "fewer sets".
3. **Deload load.** The app page says around week 1 weights. The [chest guide][chest] uses week 1 load for half the week, then half that load.
4. **Block length.** The app caps at 8 weeks including the deload. The [chest guide][chest] allows up to 12 weeks of accumulation for beginners.
5. **Template count.** The [product page][product] says both "over 100" and "45".

## Testable scenarios

Expected results marked **RP** are documented. Those marked **formline** are choices this project must make.

1. **Coarse step.** Given only 10 and 15 lb dumbbells and a completed 10 lb week, the next target stays at 10 lb with one more rep per set. (RP)
2. **Clear feedback.** Low pump, barely sore and easy gives more sets. Good pump, healed just in time and near-limit gives no change. Very high pump, not healed and too much gives fewer. (RP for direction, formline for amount)
3. **Mixed feedback.** Low pump but not healed must give a fixed, explained result. (formline)
4. **Effort versus log.** Target is 3 RIR and the user logs different reps. The target stays unchanged and the next session uses the log. (RP for using the log, formline for storing both)
5. **One-time swap.** Replacing an exercise without Repeat changes this workout only, and shows no suggested weight if it has no history. (RP)
6. **Missed Wednesday.** Training on Friday opens the missed session with no penalty. (RP)
7. **Skipped versus deleted set.** Deleting a set lowers the future total. (RP) Skipping one leaves planned volume unchanged. (formline)
8. **Next block.** A copied plan with one replaced exercise keeps data for unchanged exercises only. (RP) Seeding from the last training week, not the deload, is a formline choice.
9. **Cutting.** Choosing a cut suggests a balanced plan and does not cut sets by an invented percentage. (RP guidance, formline implementation)

## Implications for the current formline spec

I did not edit the [spec](../../.specs/mvp/spec.md). Points to review:

- Its deload at about 60% of the last working weight differs from RP's "around week 1" description. Label it as formline or Mezo policy.
- Its 3, 2, 1, 0 RIR schedule fits RP coaching but is not a confirmed app schedule.
- Its goal-to-split table has no cutting entry. RP's advice supports a balanced default.
- Letting users change days mid-block goes beyond RP, so progression after such an edit needs its own rule.

## Method and limits

- Help Center web pages returned a bot check (HTTP 403) to `curl`. I read the article text through the site's public, unauthenticated [articles API](https://help.rpstrength.com/api/v2/help_center/en-us/articles.json?per_page=100). Links here go to the matching public pages.
- RP Strength website and release pages were read through a fetch tool that summarizes with a model. Check exact wording there before quoting it.
- I did not use the app or an account, or watch the embedded videos. "Documented" does not mean observed.
- The prior source maps in `research/mezo/docs/research` were not found in the formline checkout or elsewhere under `Projects/Repos/Personal`, so they were not used.
- Of RP's muscle guides, I read only parts of the chest guide. Its volume numbers are omitted because they are muscle-specific coaching.
- RP's claims about physiology were not checked against independent studies.

[build]: https://help.rpstrength.com/hc/en-us/articles/43746837058583-Building-a-Mesocycle
[gme]: https://help.rpstrength.com/hc/en-us/articles/43549477104151--Grow-Maintain-and-Emphasize-Progressions
[long]: https://help.rpstrength.com/hc/en-us/articles/43864739113239-Long-Workouts
[select]: https://help.rpstrength.com/hc/en-us/articles/44224213235479-Exercise-Selection
[days]: https://help.rpstrength.com/hc/en-us/articles/43549423985303-Selecting-Number-of-Training-Days
[template]: https://help.rpstrength.com/hc/en-us/articles/43549415338007-Template-Selection
[diet]: https://help.rpstrength.com/hc/en-us/articles/45290372340759-Training-While-Dieting-with-the-RP-Hypertrophy-App
[dietcoach]: https://help.rpstrength.com/hc/en-us/articles/45290151192855-Training-While-Dieting-with-the-RP-Diet-Coach-App
[together]: https://help.rpstrength.com/hc/en-us/articles/44992466821911-Use-RP-Hypertrophy-and-RP-Diet-Coach-Together
[log]: https://help.rpstrength.com/hc/en-us/articles/43828601644055-Logging-Weights-Reps-Sets
[missedrir]: https://help.rpstrength.com/hc/en-us/articles/32435225484183-Missed-RIR-Target
[warm]: https://help.rpstrength.com/hc/en-us/articles/43549480893591-Warm-ups-and-Starting-Weights
[deload]: https://help.rpstrength.com/hc/en-us/articles/45081499825175-Deload-Week
[chest]: https://help.rpstrength.com/hc/en-us/articles/32433153518359-Chest
[prog]: https://help.rpstrength.com/hc/en-us/articles/43864744488599-Hypertrophy-App-Progressions
[product]: https://rpstrength.com/pages/hypertrophy-app
[sets]: https://help.rpstrength.com/hc/en-us/articles/43864695258903-Changing-Set-Number
[joint]: https://rpstrength.com/blogs/podcasts/high-frequency-training-without-joint-pain-the-expert-guide
[easy]: https://help.rpstrength.com/hc/en-us/articles/43864718052887-Training-Got-Too-Easy
[landmarks]: https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth
[custom]: https://help.rpstrength.com/hc/en-us/articles/45544225706391-Custom-Weights
[db]: https://help.rpstrength.com/hc/en-us/articles/43549592737175-Logging-Dumbbell-Movements
[units]: https://help.rpstrength.com/hc/en-us/articles/43549562501015-Changing-Units
[releases]: https://releases.rpstrength.com/hypertrophy
[exercise]: https://help.rpstrength.com/hc/en-us/articles/45169693800599-Add-Remove-or-Skip-Exercises
[replace]: https://help.rpstrength.com/hc/en-us/articles/45081825280535-Replace-an-Exercise
[reorder]: https://help.rpstrength.com/hc/en-us/articles/44223958025623-Reorder-Exercises
[editdays]: https://help.rpstrength.com/hc/en-us/articles/45291316827927-Adding-Removing-and-Skipping-Training-Days
[order]: https://help.rpstrength.com/hc/en-us/articles/43549581542679-Training-Day-Order-and-Labels
[length]: https://help.rpstrength.com/hc/en-us/articles/43549555189399-Change-the-Length-of-Your-Mesocycle
[reset]: https://help.rpstrength.com/hc/en-us/articles/45170037562263-Resetting-a-Workout
[missed]: https://help.rpstrength.com/hc/en-us/articles/43864772559383-Missing-A-Day-of-Training
[finished]: https://help.rpstrength.com/hc/en-us/articles/44019834219543-Finished-Mesocycle
