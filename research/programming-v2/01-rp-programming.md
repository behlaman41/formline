# RP programming: what is documented, what is advice, what to use

26 December 2026 · Research only, no production changes · Answers the [brief](00-brief.md) for cases B, D and F

## Bottom line

1. **RP does not support "priority muscle always first" as a rule for every lifter.** Its Help Center says compounds first for beginners and most intermediates, with isolation-first as an option for advanced lifters. One RP blog post says the opposite, "without exception".
2. **Priority should first change how much work a muscle gets, then where that work goes in the week. Exercise position is a separate, later decision.** V1 merges them: any emphasized muscle sorts ahead of every other lift ([planner.ts:431](../../src/planner.ts)).
3. **RP does publish arm-first weeks that resemble V1's case D.** In those plans the other muscles drop to maintenance. V1 keeps them growing, so it copies the order without the trade-off that justifies it.
4. **Order is weak evidence for growth and better evidence for performance.** Do not tell users that either order builds more muscle.

**Labels:** **[APP]** documented product behavior. **[COACH]** RP advice to people. **[STUDY]** published research or guideline. **[INFER]** my reading. **[FORMLINE]** proposed policy. **[UNKNOWN]** not found. "Documented" does not mean I saw the app do it.

## 1. What RP's product documentation says

| Topic | Finding | Source (last edited) |
|---|---|---|
| Ways to start | Template, copied block, blank plan, or Meso Builder. [APP] | [Building a Mesocycle][build] (2026-12-04) |
| Meso Builder | The user picks days per week, then sets muscles to Emphasize, Grow or Maintain. Emphasis slots are limited, with no number given. The app builds a structure, and the user fills in exercises. [APP] | [Building a Mesocycle][build] |
| Templates | From 2-day full body to 6-day delt specialization. The 4 and 5-day whole-body templates are usually upper/lower, and the 6-day one is push/pull/legs. Filters cover days, gender, author and emphasis. [APP] | [Template Selection][template] (2026-11-25) |
| Priorities | Emphasize moves volume from minimum effective toward maximum recoverable. Grow stays near the minimum. Maintain holds. **The definitions mention volume only, not exercise position.** [APP] | [Progressions by priority][gme] (2026-10-01) |
| Selection | "Recommend exercises" picks **at random** from exercises matching the filters. [APP] | [Exercise Selection][select] (2026-12-04) |
| Order edits | Move an exercise for one session or all remaining weeks. [APP] | [Reorder Exercises][reorder] (2026-10-13) |
| Added exercise | Goes to the end of the workout. [APP] | [Add, Remove or Skip][add] (2026-11-20) |
| Substitution | Replace with one that trains the same muscle, once or repeating. With no history, no weight is suggested. [APP] | [Replace an Exercise][replace] (2026-11-17) |
| Day order | Days run in sequence and weekday names are labels. Order is fixed once the block is created. [APP] | [Day Order and Labels][dayorder] (2026-11-25) |
| Recovery | Pump, soreness and workload feedback change set counts. [APP] | [Progressions][prog] (2026-11-17) |
| Layout during a block | The app adjusts sets per session. It does not move training days or change the week's layout. [APP] | [Using both apps][together] (2026-11-13) |
| Diet | The training and diet apps share no data. [APP] | [Using both apps][together] |

**Selection and sequencing are separate in RP.** Selection asks whether the equipment is available, whether the lift trains the right muscle and whether it is pain-free ([Exercise Selection][select]). Sequencing has its own page and its own edit control.

## 2. What RP coaches advise

**Exercise order** ([Exercise Order][order], 2026-10-13) [COACH]
- Order by muscle priority and by stimulus relative to fatigue.
- Beginners: compounds, then any isolations. Most intermediates: "likely still" the same.
- As lifters advance and priorities shift, isolation-first "can be beneficial". RP's reasons are lighter compound loads and a possibly better feel for the muscle.
- Keep the order consistent so progress is comparable. For most people order will not have "a large impact on training results" ([Reorder Exercises][reorder]).

**Selection by experience** ([Exercise Selection][select]) [COACH]
- Beginners and intermediates: mostly big compounds.
- Late intermediate and advanced: keep the compounds that feel good and add isolations.

**Specialization** [COACH]
- Beginners should train everything. Intermediates can consider a focus. Advanced lifters can push lagging muscles with more frequency and effort while strong ones "take a back seat" ([Focusing on a Muscle][focus], 2026-11-25).
- Muscle gain is the best time to specialize, on one or two muscles at a time ([Template Selection][template]).
- One arm program lowers all other muscles to about 4 hard sets a week ([Massive Arms][massive], 2025-09-12).

**Shared demand between muscles** [COACH]
- Unrecovered biceps can impede back training, and back training can limit direct biceps work ([Biceps][biceps], 2025-08-15).
- Triceps have the same relationship with chest and front delts ([Triceps][triceps], 2025-08-15).
- Direct triceps volume is counted on top of chest pressing ([Triceps][triceps]).

**Dieting** [COACH]
- In fat loss, start balanced with all major muscles on Emphasize. A focused plan is allowed, at the cost of the other muscles. Volume "will usually build more slowly" ([Training While Dieting][diet], 2026-11-25).
- If performance drops and soreness lingers, cut sets before effort ([Diet Coach guide][dietcoach], 2026-11-25).

## 3. Where RP contradicts itself

| Conflict | Side one | Side two | How to treat it |
|---|---|---|---|
| Priority first? | "Without exception" ([split article][split], 2026-04-04) | Depends on experience, and compounds usually lead ([Exercise Order][order]) | Use the newer, more specific Help page. Neither proves a growth effect. |
| Specialization labels | Priority muscles on **Grow**, secondary on **Emphasize** ([Template Selection][template]) | The reverse ([Training While Dieting][diet]), which fits the [definitions][gme] | Probably a wording error [INFER]. Define Formline's labels independently. |
| Back then biceps on the next day | Warns against back Mon/Thu with biceps Tue/Fri ([split article][split]) | Its own four-day sample does this | Do not turn it into a hard ban. |
| Consecutive days for a muscle | "Generally counterproductive" ([split article][split]) | Most people can recover from 3 to 6 biceps sessions a week ([Biceps][biceps]). Five or six requires consecutive days. | Treat as a cost that depends on dose and recovery. |
| Overlap handling | Custom builders account for overlap and recovery "automatically" ([split article][split]) | The Help pages I read describe no such logic | Marketing claim, unverified. |
| Arm plan frequency | Described as 6 days a week ([Arm Specialization][armspec], 2025-06-05) | The listed week has 5 training days | Do not cite it as a 6-day plan. |
| Number of templates | "100+" and "45" on the same [product page][product] | "25+" in the [split article][split] | Do not quote a count. |

## 4. Published guidelines

| Source | What it supports | Limit |
|---|---|---|
| [ACSM 2026][acsm26] [STUDY] | Strength improved more for work done at the start of a session. Order did **not** influence hypertrophy. At least 10 weekly sets per muscle enhanced it. Frequency did not matter when total volume was equal. | Its "exercise order" category also covers aerobic versus resistance order, so it is not purely about curls versus rows. |
| [Nunes 2021][nunes] [STUDY] | Eleven studies. Compound strength favored compound-first (ES 0.32) and isolation strength favored isolation-first (ES −0.58). No detectable hypertrophy difference (ES 0.03, p = 0.862). | Abstract only. No detected difference is not proof of equivalence. |
| [ACSM 2009][acsm09] [STUDY] | Large before small muscles and multi-joint before single-joint, to preserve intensity in **strength** programs. | Abstract only. Updated by the 2026 stand. |
| [IUSCA 2021][iusca] [STUDY] | Combine multi-joint and single-joint work. Specialization can raise volume for one muscle while others drop, keeping total weekly sets fairly constant. Pre-exhaustion showed no discernible growth difference, but may reduce joint loading for advanced lifters. | I found no general exercise-order recommendation when searching the text. |
| [Vilaça-Alves 2014][vilaca] [STUDY] | Fatiguing the biceps first reduced pulldown reps and raised perceived effort in 19 people. | Abstract only. An acute effect, not growth. |

**Agreement:** specialization is a reallocation of work, and both exercise types have a place. **Disagreement:** the split article's claim that late work guarantees "mediocre results" goes well beyond this evidence.

## 5. Applying this to B, D and F

V1 outputs below come from running the current planner. Minutes are its estimates, not measured gym time.

### B: intermediate, biceps focus

V1 puts curls first on three of four days. RP's order advice for most intermediates points the other way, and the lift most exposed is the pulldown or row that needs the biceps.

| Option, all with 57 sets and 40/50/40/46 min | Monday | Thursday | Trade-off |
|---|---|---|---|
| V1 | Curl → bench → pulldown | Curl → incline press → row | Curls are fresh, pulling is pre-fatigued |
| Compound-first | Bench → pulldown → curl | Row → incline press → curl | Pulling is protected, curls come last |
| **Pull, curl, press** | Pulldown → curl → bench | Row → curl → incline press | Pulling is protected and biceps still come second. Pressing moves later. |

- On Tuesday, squats and leg curls should precede incline curls in either alternative.
- **Suggested default:** compound-first. Offer pull, curl, press when the user wants biceps earlier. [FORMLINE]
- Focus is still real: 12 direct biceps sets versus 8 in case A, in every option.
- The [case B control](case-b-control.md) covers moving Tuesday's curls.

**Counterexample to compound-first:** if someone keeps cutting sessions short, curls at the end get lost. Moving them earlier is then reasonable, and the reason is completion rather than superior growth.

### D: intermediate, biceps and triceps focus

V1 opens every day with arm work. This is the hardest case, because RP's own [arm program][armspec] opens with a skullcrusher, then dumbbell press, curl and underhand pulldown.

The context differs. RP's plan trains non-arm muscles at **maintenance**. V1 still assigns chest and back 8 growth sets each. If those muscles are meant to grow, fatiguing their helpers first works against the stated goal. [INFER]

V1 also loads the elbow flexors and the triceps on all four days, once pulling and pressing are included. This redistribution keeps every exercise's weekly set count the same:

| Day | Order and working sets | Sets | Min |
|---|---|---:|---:|
| Mon | Bench 4 → pulldown 4 → cable curl 4 → pushdown 4 | 16 | 49 |
| Tue | Squat 3 → leg curl 2 → lateral raise 3 → standing calf raise 3 | 11 | 34 |
| Thu | Row 4 → incline press 4 → preacher curl 4 → skullcrusher 4 | 16 | 49 |
| Fri | Leg press 3 → Romanian deadlift 3 → incline curl 4 → overhead extension 4 → lateral raise 3 → seated calf raise 3 | 20 | 57 |

- **Gain:** arm-loading days fall from four to three, and pressing and pulling come before arm isolation.
- **Cost:** Thursday and Friday arm work is consecutive, and Friday has only 3 spare minutes. This is an illustration to challenge, not a winner.
- **Dedicated arm emphasis:** offer arm-first only if the user agrees to put chest and back at maintenance. Show the sets they lose.

**Counterexample to "arms last":** with chest and back at maintenance and the user choosing arm specialization, V1's opening order is close to what RP publishes.

### F: chest focus, three days, cutting

V1 gives chest 8 sets, matching the recent 8, and leaves out barbell bench. Monday opens with incline dumbbell press. Friday opens with pec deck, then row, leg press, Romanian deadlift and overhead extension. All three days are estimated at exactly 45 minutes.

- **Keep the held volume.** It fits RP's advice that dieting limits recovery. Do not copy RP's "all muscles on Emphasize": that label carries RP's own volume logic.
- **Friday's pec deck opener is defensible.** It shares little limiting musculature with the row or leg press, and the day has no slack, so going first protects the priority from being cut. [INFER]
- **Do not swap it for a press just to have a compound first.** Four sets of dumbbell or machine press would take Friday to 49 minutes.
- **Explain the trade-offs.** Back, quads, biceps, triceps and calves fall below their starting targets. V1 already warns about this.
- RP documents equipment filters, but I found no saved list of excluded exercises. Formline's exclusion is its own promise and must also cover substitutions.

**Orchestrator check — order is not selection.** F does not establish that an isolation opener is necessary or harmless. In the current planner, replacing the pec deck with a machine chest press raises Friday's estimate to 49 minutes. But I enumerated all 120 permutations of the original five slots through `dayMinutes`: all still cost 45 minutes, and 18 put a compound first and the pec deck second. For example: Romanian deadlift 2 → pec deck 4 → seated cable row 3 → leg press 2 → overhead triceps extension 3. Chest still gets eight sets for the week. This is a feasibility example, not a ranking: check lower-back fatigue, setup and actual rest. V1 assumes fixed transition time regardless of order.

**For independent review:** Try reordering before replacing a movement. R3 and R9 below are proposals, not conclusions: a full time budget alone cannot justify overriding the user's compound-first preference. For R4, test whether one arm-first session can coexist with growth work on other days; an example RP program at maintenance does not make maintenance compulsory.

## 6. Adopt and avoid

**Adopt** [FORMLINE]
- Separate controls for priority, exercise choice and order.
- An explicit trade-off for specialization: name what gets less work.
- Compound-first as the default for beginners and intermediates, with explained exceptions.
- One-time versus repeating swaps and reorders.
- Stable order within a block. Mark a reordered lift as a new comparison context.
- A blank weight for a new substitute.

**Avoid**
- "Emphasized means first" as a sort rule or as user-facing copy. V1's reason text currently says focus muscles come "first in the workout" ([planner.ts:881](../../src/planner.ts)).
- Random exercise picks. Formline should give the same plan for the same inputs and explain it.
- RP's label names as if their meaning were settled, or its volume numbers as personal limits.
- Fixed bans on consecutive days, or claims that an order prevents injury or adds muscle.
- Copying RP's templates. Those cited here are evidence, not source material.

## 7. Testable rules

All are Formline proposals. "Shared limiter" means an earlier isolation targets a muscle that a later compound relies on, such as curls before rows. It needs exercise metadata from assignment 04.

| # | Rule | Check | Exception or counterexample |
|---|---|---|---|
| R1 | Changing a priority changes sets or placement before order | B has more direct biceps sets than A, even with compound-first order | Time or equipment prevents it, and the plan says so |
| R2 | By default, no isolation precedes a compound that shares its limiter, unless that compound is at maintenance | B: no curl before a pulldown or row. D: no pushdown before bench | User lock, or an accepted specialization |
| R3 | An isolation opener is allowed with no shared limiter | F: pec deck before row passes | A user preference for compounds first |
| R4 | Arm-first specialization needs consent and names the muscles moved to maintenance | D: declining leaves chest and back targets unchanged | Advanced users still see the trade-off |
| R5 | Reordering alone keeps every exercise, set count and time estimate | B: 57 sets and 40/50/40/46 min in all three orders | A changed exercise is a selection change and reported separately |
| R6 | Report direct sets and local-demand days separately | D: V1 has four arm-loading days, the redistribution has three | Fewer days is not automatically better |
| R7 | Cutting does not raise a known recent volume by default | F: chest stays at 8 | User opts in to additions |
| R8 | A swap respects exclusions, equipment and time, and starts with a blank weight | F: barbell bench is never offered; a 49-minute Friday is flagged | User override stays, with a warning |
| R9 | Every order exception shows a reason | F: "Chest goes first because this day is full" | None |
| R10 | The same input gives the same plan | Two runs match | None |

Tests can verify these rules. They cannot show that a plan grows more muscle, feels better or takes the estimated time. That needs a field trial.

## 8. Unknown or not accessible

**Not documented in the pages I read** [UNKNOWN]
- How the Meso Builder orders exercises, spaces muscles or handles overlap.
- Whether setting Emphasize moves a muscle earlier.
- The number of emphasis slots, starting sets and set-change formulas.
- Whether reordering changes later weight or volume suggestions.

**Access limits**
- Help Center pages returned HTTP 403 to `curl`. I read the article text through the site's public [articles API][api]. Links point to the matching pages.
- An older [Exercise Order page][oldorder] still appears in search, but the API returns 404. I used the current one.
- The [video][video] embedded in Exercise Order returned only its title, so its longer explanation is **not reviewed**. It may resolve the conflict in section 3.
- I read RP website articles from their page HTML. Some are written summaries of videos, and I did not check them against the videos.
- ACSM 2026 was read in part through PubMed Central, and IUSCA in part from the PDF. NSCA guidance was not reviewed.
- No RP account or app was used. The earlier [RP report](../hypertrophy/01-rp-methodology.md) covers progression, deloads and logging.

**Most useful next check:** have a person watch the Exercise Order video, then have the independent reviewer test R2 and R4 against D.

[build]: https://help.rpstrength.com/hc/en-us/articles/43746837058583-Building-a-Mesocycle
[template]: https://help.rpstrength.com/hc/en-us/articles/43549415338007-Template-Selection
[gme]: https://help.rpstrength.com/hc/en-us/articles/43549477104151--Grow-Maintain-and-Emphasize-Progressions
[select]: https://help.rpstrength.com/hc/en-us/articles/44224213235479-Exercise-Selection
[order]: https://help.rpstrength.com/hc/en-us/articles/43549578923415-Exercise-Order
[oldorder]: https://help.rpstrength.com/hc/en-us/articles/31644098611351-Exercise-Order
[reorder]: https://help.rpstrength.com/hc/en-us/articles/44223958025623-Reorder-Exercises
[add]: https://help.rpstrength.com/hc/en-us/articles/45169693800599-Add-Remove-or-Skip-Exercises
[replace]: https://help.rpstrength.com/hc/en-us/articles/45081825280535-Replace-an-Exercise
[dayorder]: https://help.rpstrength.com/hc/en-us/articles/43549581542679-Training-Day-Order-and-Labels
[prog]: https://help.rpstrength.com/hc/en-us/articles/43864744488599-Hypertrophy-App-Progressions
[together]: https://help.rpstrength.com/hc/en-us/articles/44992466821911-Use-RP-Hypertrophy-and-RP-Diet-Coach-Together
[focus]: https://help.rpstrength.com/hc/en-us/articles/30807184781335-Focusing-on-a-Specific-Muscle-Group
[diet]: https://help.rpstrength.com/hc/en-us/articles/45290372340759-Training-While-Dieting-with-the-RP-Hypertrophy-App
[dietcoach]: https://help.rpstrength.com/hc/en-us/articles/45290151192855-Training-While-Dieting-with-the-RP-Diet-Coach-App
[biceps]: https://help.rpstrength.com/hc/en-us/articles/32433083158295-Biceps
[triceps]: https://help.rpstrength.com/hc/en-us/articles/32433338498967-Triceps
[split]: https://rpstrength.com/blogs/video-guides/how-to-build-a-training-split-that-actually-works
[armspec]: https://rpstrength.com/blogs/video-guides/the-ultimate-arm-growth-specialization-program
[massive]: https://rpstrength.com/blogs/video-guides/the-new-blueprint-for-massive-arms
[product]: https://rpstrength.com/pages/hypertrophy-app
[video]: https://www.youtube.com/watch?v=t-IuHvSJ2AU
[api]: https://help.rpstrength.com/api/v2/help_center/en-us/articles.json?per_page=100
[acsm26]: https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823/
[nunes]: https://pubmed.ncbi.nlm.nih.gov/32077380/
[acsm09]: https://pubmed.ncbi.nlm.nih.gov/19204579/
[iusca]: https://journal.iusca.org/index.php/Journal/article/view/81
[vilaca]: https://pubmed.ncbi.nlm.nih.gov/25414749/
