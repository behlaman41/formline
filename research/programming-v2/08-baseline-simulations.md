# Baseline simulations and adversarial checks

26 December 2026 · Report 08 · V1 behaviour only, no production changes

**V1 respects its modelled limits, but it opens with isolation work whenever none of that day's focus muscles has a compound.** Sorting compounds first removes every such opener. It cannot fix which days train what, hidden equipment, real weekdays, unequal time budgets or missing movements, and it sometimes pushes the focus late into the session.

Observed runs come from the real [planner](../../src/planner.ts), bundled in memory. Audit labels, such as "shares a muscle", are my assumptions and are marked. Nothing here predicts growth, fatigue or injury.

## Key findings

| Finding | Evidence | Does order-only fix it? |
|---|---|---|
| Focus work opens ahead of compounds | 13,269 of 47,152 days containing a compound (28.1%). All are in focus plans, where the rate is 13,269 of 37,562 (35.3%) | Yes, 0 left |
| Most of those openers do not use a muscle the later compounds need | Only 3,778 of 13,269 (28.5%) share a mapped muscle | Order-only moves the other 71.5% as well |
| Order-only delays the focus | Other work takes 20+ min before the first focus set on 3,848 of 30,409 focus days (12.7%), against 0 in V1 | It causes this |
| Weekdays are invisible | B and C produce byte-identical plans | No |
| One time limit applies to every day | G at 60 min overruns the real budgets by 16 min in total. The best of all 120 day orders still overruns by 12 | No |
| Equipment types hide benches, bars and dip stations | 2,492 of 2,520 dumbbell and bodyweight plans (98.9%) use at least one | No |
| Movement gaps go unmentioned | No hip hinge in 2,007 of 7,560 feasible plans (26.5%). No plan's reasons or warnings mention a hinge, pattern or movement | No |
| A blocked focus still names the plan | H is called "Chest + quads focus" with zero quad sets. A warning does say why | No |
| Time estimates have little slack | One more minute per changeover puts 23,111 of 58,745 days (39.3%) over budget | No |

**What V1 gets right.** Across 15,120 profiles there were no modelled time overruns, unavailable equipment types, repeated exercises within a day, unnamed set shortfalls, input mutations or differences between repeated runs. Adding five minutes never reduced total or focus sets in 2,800 steps. Without a focus, V1 is already compound-first: 0 isolation openers in 9,590 days containing a compound.

## Inputs V1 cannot represent

| Brief asks for | V1 has | Proxy used here |
|---|---|---|
| Weekdays | A [day count](../../src/model.ts#L24) and queue order | Generated days assigned to the listed weekdays in order |
| Budget per day (G) | [One number](../../src/model.ts#L25) | Three runs: 60 (longest), 48 (mean), 35 (shortest) |
| No bench, no pull-up bar (E) | [Equipment types](../../src/model.ts#L26) only | E-raw selects dumbbell and bodyweight. E-proxy also excludes seven exercises by hand |
| Locked exercises or days | No lock field on [slots or days](../../src/model.ts#L33) | Not tested |
| Discomfort, performance, elapsed recovery | Outside `generatePlan` | Not tested |

Other fixed values: at most 8 direct sets per muscle per day and 6 per slot, a [5-minute warm-up](../../src/planner.ts#L14), 1 minute per exercise, 3 minutes per compound set, 2 per isolation set, and 1 more per set for one-sided work. The planner accepts 2–6 days and 20–120 minutes.

## The eight cases

Sets are per exercise. Ranges are library rep ranges, all at **2 RIR**. Running the 167 case slots through the real `fresh()` and `start()` gives a first target at the bottom of the range, with load left blank (0 kg added for bodyweight). Numbers in brackets are minutes on V1's clock, after a warm-up from 0 to 5. Unlisted weekdays are rest days.

"Order-only control" is a stable sort: compounds first, everything else unchanged. Sets, exercises, days and estimated minutes stay equal by construction. "Indirect exposures" counts compound sets that use a muscle under the audit map. They are not equivalent to direct sets.

| Case | What order-only changes | What it leaves unsolved |
|---|---|---|
| A | Nothing. V1 is already compound-first | Chest opens both upper days. Two leg days carry arm and shoulder work, taking them to 52 and 55 min |
| B | Three curl openers move. Two curl-before-pull pairs go | Curls stay on Mon and Tue. Both upper days now train curls after pulling |
| C | Same as B | Mon, Tue and Wed are now three consecutive curl days. No response to the shorter week |
| D | Four openers move. Curl-before-pulldown and pushdown-before-bench go | Direct arm work on all four days. Biceps or triceps work still follows a compound that uses it twice |
| E | Nothing | E-raw needs a bench for three of its eight slots. The proxy fits, but every muscle remains short |
| F | Friday's pec deck moves from first to fourth, starting at minute 29 instead of 5 | No mapped conflict existed, so the focus is delayed for no measured benefit |
| G | Five openers move in the 60-minute proxy | Tuesday and Saturday exceed their real budgets by 10 and 6 min |
| H | Nothing. There is no compound to move | Quads are impossible with cables. Both days are six sets of cable fly |

### Case A

Balanced growth. 4 days, 46/52/46/55 min, 66 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Mon<br>Upper A<br>46 min | 1. Barbell Bench Press 3 × 6–10 (5–15)<br>2. Lat Pulldown 3 × 10–15 (15–25)<br>3. Barbell Row 2 × 8–12 (25–32)<br>4. Pec Deck 2 × 12–20 (32–37)<br>5. Cable Curl 4 × 10–15 (37–46) | Unchanged |
| Tue<br>Lower + arms A<br>52 min | 1. Back Squat 4 × 6–10 (5–18)<br>2. Seated Leg Curl 3 × 10–15 (18–25)<br>3. Dumbbell Lateral Raise 4 × 12–20 (25–34)<br>4. Triceps Pushdown 4 × 10–15 (34–43)<br>5. Standing Calf Raise 4 × 10–15 (43–52) | Unchanged |
| Thu<br>Upper B<br>46 min | 1. Incline Dumbbell Press 3 × 8–12 (5–15)<br>2. Seated Cable Row 3 × 10–15 (15–25)<br>3. Pull-Up 2 × 6–12 (25–32)<br>4. Cable Fly 2 × 12–20 (32–37)<br>5. Incline Dumbbell Curl 4 × 10–15 (37–46) | Unchanged |
| Fri<br>Lower + arms B<br>55 min | 1. Leg Press 4 × 10–15 (5–18)<br>2. Romanian Deadlift 3 × 8–12 (18–28)<br>3. Machine Lateral Raise 4 × 12–20 (28–37)<br>4. Overhead Cable Triceps Extension 4 × 12–20 (37–46)<br>5. Seated Calf Raise 4 × 12–20 (46–55) | Unchanged |

- V1: isolation openers 0/4, interference pairs 0, focus isolation after a compound using it 0
- Order-only: isolation openers 0/4, interference pairs 0, focus isolation after a compound using it 0
- Direct: chest 10, back 10, biceps 8, quads 8, hamstrings 6, side delts 8, triceps 8, calves 8
- Indirect exposures: triceps 6, front delts 6, biceps 10, rear delts 5, glutes 11, back 3
- Reasons: Upper/lower with small muscles spread out over 4 days. Full body would work about as well. 66 sets are shared across your growth muscles. Workouts take about 46–55 min with warm-up and rest. Starting sets are estimates for an intermediate lifter. Everything is editable.
- Warnings: none

### Case B

Biceps focus. 4 days, 40/50/40/46 min, 57 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Mon<br>Upper A<br>40 min | 1. Cable Curl 4 × 10–15 (5–14)<br>2. Barbell Bench Press 4 × 6–10 (14–27)<br>3. Lat Pulldown 4 × 10–15 (27–40) | 1. Barbell Bench Press 4 × 6–10 (5–18)<br>2. Lat Pulldown 4 × 10–15 (18–31)<br>3. Cable Curl 4 × 10–15 (31–40) |
| Tue<br>Lower + arms A<br>50 min | 1. Incline Dumbbell Curl 4 × 10–15 (5–14)<br>2. Back Squat 3 × 6–10 (14–24)<br>3. Seated Leg Curl 2 × 10–15 (24–29)<br>4. Dumbbell Lateral Raise 3 × 12–20 (29–36)<br>5. Triceps Pushdown 3 × 10–15 (36–43)<br>6. Standing Calf Raise 3 × 10–15 (43–50) | 1. Back Squat 3 × 6–10 (5–15)<br>2. Incline Dumbbell Curl 4 × 10–15 (15–24)<br>3. Seated Leg Curl 2 × 10–15 (24–29)<br>4. Dumbbell Lateral Raise 3 × 12–20 (29–36)<br>5. Triceps Pushdown 3 × 10–15 (36–43)<br>6. Standing Calf Raise 3 × 10–15 (43–50) |
| Thu<br>Upper B<br>40 min | 1. Preacher Curl 4 × 10–15 (5–14)<br>2. Incline Dumbbell Press 4 × 8–12 (14–27)<br>3. Seated Cable Row 4 × 10–15 (27–40) | 1. Incline Dumbbell Press 4 × 8–12 (5–18)<br>2. Seated Cable Row 4 × 10–15 (18–31)<br>3. Preacher Curl 4 × 10–15 (31–40) |
| Fri<br>Lower + arms B<br>46 min | 1. Leg Press 3 × 10–15 (5–15)<br>2. Romanian Deadlift 3 × 8–12 (15–25)<br>3. Machine Lateral Raise 3 × 12–20 (25–32)<br>4. Overhead Cable Triceps Extension 3 × 12–20 (32–39)<br>5. Seated Calf Raise 3 × 12–20 (39–46) | Unchanged |

- V1: isolation openers 3/4, interference pairs 2, focus isolation after a compound using it 0
- Order-only: isolation openers 0/4, interference pairs 0, focus isolation after a compound using it 2
- Direct: biceps 12, chest 8, back 8, quads 6, hamstrings 5, side delts 6, triceps 6, calves 6
- Indirect exposures: triceps 8, front delts 8, biceps 8, glutes 9, rear delts 4, back 3
- Reasons: Upper/lower with focus muscles repeated over 4 days. It uses your days better than full body. Biceps gets 12 of 57 sets and comes first in the workout. Workouts take about 40–50 min with warm-up and rest. Starting sets are estimates for an intermediate lifter. Everything is editable.
- Warnings: none

### Case C

Biceps focus. 4 days, 40/50/40/46 min, 57 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Mon<br>Upper A<br>40 min | 1. Cable Curl 4 × 10–15 (5–14)<br>2. Barbell Bench Press 4 × 6–10 (14–27)<br>3. Lat Pulldown 4 × 10–15 (27–40) | 1. Barbell Bench Press 4 × 6–10 (5–18)<br>2. Lat Pulldown 4 × 10–15 (18–31)<br>3. Cable Curl 4 × 10–15 (31–40) |
| Tue<br>Lower + arms A<br>50 min | 1. Incline Dumbbell Curl 4 × 10–15 (5–14)<br>2. Back Squat 3 × 6–10 (14–24)<br>3. Seated Leg Curl 2 × 10–15 (24–29)<br>4. Dumbbell Lateral Raise 3 × 12–20 (29–36)<br>5. Triceps Pushdown 3 × 10–15 (36–43)<br>6. Standing Calf Raise 3 × 10–15 (43–50) | 1. Back Squat 3 × 6–10 (5–15)<br>2. Incline Dumbbell Curl 4 × 10–15 (15–24)<br>3. Seated Leg Curl 2 × 10–15 (24–29)<br>4. Dumbbell Lateral Raise 3 × 12–20 (29–36)<br>5. Triceps Pushdown 3 × 10–15 (36–43)<br>6. Standing Calf Raise 3 × 10–15 (43–50) |
| Wed<br>Upper B<br>40 min | 1. Preacher Curl 4 × 10–15 (5–14)<br>2. Incline Dumbbell Press 4 × 8–12 (14–27)<br>3. Seated Cable Row 4 × 10–15 (27–40) | 1. Incline Dumbbell Press 4 × 8–12 (5–18)<br>2. Seated Cable Row 4 × 10–15 (18–31)<br>3. Preacher Curl 4 × 10–15 (31–40) |
| Thu<br>Lower + arms B<br>46 min | 1. Leg Press 3 × 10–15 (5–15)<br>2. Romanian Deadlift 3 × 8–12 (15–25)<br>3. Machine Lateral Raise 3 × 12–20 (25–32)<br>4. Overhead Cable Triceps Extension 3 × 12–20 (32–39)<br>5. Seated Calf Raise 3 × 12–20 (39–46) | Unchanged |

- V1: isolation openers 3/4, interference pairs 2, focus isolation after a compound using it 0
- Order-only: isolation openers 0/4, interference pairs 0, focus isolation after a compound using it 2
- Direct: biceps 12, chest 8, back 8, quads 6, hamstrings 5, side delts 6, triceps 6, calves 6
- Indirect exposures: triceps 8, front delts 8, biceps 8, glutes 9, rear delts 4, back 3
- Reasons: Upper/lower with focus muscles repeated over 4 days. It uses your days better than full body. Biceps gets 12 of 57 sets and comes first in the workout. Workouts take about 40–50 min with warm-up and rest. Starting sets are estimates for an intermediate lifter. Everything is editable.
- Warnings: none

### Case D

Biceps + triceps focus. 4 days, 53/48/44/44 min, 63 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Mon<br>Full body A<br>53 min | 1. Cable Curl 4 × 10–15 (5–14)<br>2. Triceps Pushdown 4 × 10–15 (14–23)<br>3. Barbell Bench Press 4 × 6–10 (23–36)<br>4. Back Squat 3 × 6–10 (36–46)<br>5. Dumbbell Lateral Raise 3 × 12–20 (46–53) | 1. Barbell Bench Press 4 × 6–10 (5–18)<br>2. Back Squat 3 × 6–10 (18–28)<br>3. Cable Curl 4 × 10–15 (28–37)<br>4. Triceps Pushdown 4 × 10–15 (37–46)<br>5. Dumbbell Lateral Raise 3 × 12–20 (46–53) |
| Tue<br>Full body B<br>48 min | 1. Incline Dumbbell Curl 4 × 10–15 (5–14)<br>2. Overhead Cable Triceps Extension 4 × 12–20 (14–23)<br>3. Lat Pulldown 4 × 10–15 (23–36)<br>4. Seated Leg Curl 2 × 10–15 (36–41)<br>5. Standing Calf Raise 3 × 10–15 (41–48) | 1. Lat Pulldown 4 × 10–15 (5–18)<br>2. Incline Dumbbell Curl 4 × 10–15 (18–27)<br>3. Overhead Cable Triceps Extension 4 × 12–20 (27–36)<br>4. Seated Leg Curl 2 × 10–15 (36–41)<br>5. Standing Calf Raise 3 × 10–15 (41–48) |
| Thu<br>Full body C<br>44 min | 1. Preacher Curl 4 × 10–15 (5–14)<br>2. Incline Dumbbell Press 4 × 8–12 (14–27)<br>3. Leg Press 3 × 10–15 (27–37)<br>4. Machine Lateral Raise 3 × 12–20 (37–44) | 1. Incline Dumbbell Press 4 × 8–12 (5–18)<br>2. Leg Press 3 × 10–15 (18–28)<br>3. Preacher Curl 4 × 10–15 (28–37)<br>4. Machine Lateral Raise 3 × 12–20 (37–44) |
| Fri<br>Full body D<br>44 min | 1. EZ-Bar Skullcrusher 4 × 8–12 (5–14)<br>2. Seated Cable Row 4 × 10–15 (14–27)<br>3. Romanian Deadlift 3 × 8–12 (27–37)<br>4. Seated Calf Raise 3 × 12–20 (37–44) | 1. Seated Cable Row 4 × 10–15 (5–18)<br>2. Romanian Deadlift 3 × 8–12 (18–28)<br>3. EZ-Bar Skullcrusher 4 × 8–12 (28–37)<br>4. Seated Calf Raise 3 × 12–20 (37–44) |

- V1: isolation openers 4/4, interference pairs 2, focus isolation after a compound using it 0
- Order-only: isolation openers 0/4, interference pairs 0, focus isolation after a compound using it 2
- Direct: biceps 12, triceps 12, chest 8, quads 6, side delts 6, back 8, hamstrings 5, calves 6
- Indirect exposures: triceps 8, front delts 8, glutes 9, biceps 8, rear delts 4, back 3
- Reasons: Full body over 4 days. It leaves more spare time each day than upper/lower with focus muscles repeated. Biceps and triceps get 24 of 63 sets and come first in the workout. Workouts take about 44–53 min with warm-up and rest. Starting sets are estimates for an intermediate lifter. Everything is editable.
- Warnings: none

### Case E-raw (bench and bar not expressible)

Balanced growth. 2 days, 34/34 min, 21 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Tue<br>Upper<br>34 min | 1. Incline Dumbbell Press 3 × 8–12 (5–15)<br>2. Dumbbell Pullover 3 × 10–15 (15–22)<br>3. Dumbbell Lateral Raise 3 × 12–20 (22–29)<br>4. Dumbbell Overhead Triceps Extension 2 × 10–15 (29–34) | Unchanged |
| Sat<br>Lower + arms<br>34 min | 1. Goblet Squat 3 × 8–15 (5–15)<br>2. Dumbbell Romanian Deadlift 2 × 8–12 (15–22)<br>3. Incline Dumbbell Curl 3 × 10–15 (22–29)<br>4. Dumbbell Calf Raise 2 × 12–20 (29–34) | Unchanged |

- V1: isolation openers 0/2, interference pairs 0, focus isolation after a compound using it 0
- Order-only: isolation openers 0/2, interference pairs 0, focus isolation after a compound using it 0
- Direct: chest 3, back 3, side delts 3, triceps 2, quads 3, hamstrings 2, biceps 3, calves 2
- Indirect exposures: triceps 3, front delts 3, glutes 5, back 2
- Reasons: Upper/lower with small muscles spread out over 2 days. Upper/lower would work about as well. 21 sets are shared across your growth muscles. Workouts take about 34 min with warm-up and rest. Starting sets are estimates for a beginner. Everything is editable.
- Warnings: Below your starting sets: chest 3 of 7, back 3 of 7, quads 3 of 6, hamstrings 2 of 4, side delts 3 of 6, biceps 3 of 6, triceps 2 of 6, calves 2 of 6. The rest needs about 63 more min. Add time or a day, lower a goal, or keep this plan.

### Case E-proxy (seven exercises excluded by hand)

Balanced growth. 2 days, 35/35 min, 19 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Tue<br>Full body A<br>35 min | 1. Dumbbell Floor Press 3 × 8–12 (5–15)<br>2. Goblet Squat 3 × 8–15 (15–25)<br>3. Dumbbell Lateral Raise 2 × 12–20 (25–30)<br>4. Dumbbell Overhead Triceps Extension 2 × 10–15 (30–35) | Unchanged |
| Sat<br>Full body B<br>35 min | 1. One-Arm Dumbbell Row 3 × 8–12 each side (5–18)<br>2. Dumbbell Romanian Deadlift 2 × 8–12 (18–25)<br>3. Dumbbell Curl 2 × 8–15 (25–30)<br>4. Dumbbell Calf Raise 2 × 12–20 (30–35) | Unchanged |

- V1: isolation openers 0/2, interference pairs 0, focus isolation after a compound using it 0
- Order-only: isolation openers 0/2, interference pairs 0, focus isolation after a compound using it 0
- Direct: chest 3, quads 3, side delts 2, triceps 2, back 3, hamstrings 2, biceps 2, calves 2
- Indirect exposures: triceps 3, front delts 3, glutes 5, biceps 3, rear delts 3, back 2
- Reasons: Full body over 2 days. Upper/lower with small muscles spread out would work about as well. 19 sets are shared across your growth muscles. Workouts take about 35 min with warm-up and rest. Starting sets are estimates for a beginner. Everything is editable.
- Warnings: Below your starting sets: chest 3 of 7, back 3 of 7, quads 3 of 6, hamstrings 2 of 4, side delts 2 of 6, biceps 2 of 6, triceps 2 of 6, calves 2 of 6. The rest needs about 75 more min. Add time or a day, lower a goal, or keep this plan.

### Case F

Chest focus · cut. 3 days, 45/45/45 min, 44 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Mon<br>Upper<br>45 min | 1. Incline Dumbbell Press 4 × 8–12 (5–18)<br>2. Lat Pulldown 3 × 10–15 (18–28)<br>3. Dumbbell Lateral Raise 2 × 12–20 (28–33)<br>4. Cable Curl 3 × 10–15 (33–40)<br>5. Triceps Pushdown 2 × 10–15 (40–45) | Unchanged |
| Wed<br>Lower + arms<br>45 min | 1. Back Squat 3 × 6–10 (5–15)<br>2. Seated Leg Curl 3 × 10–15 (15–22)<br>3. Machine Lateral Raise 4 × 12–20 (22–31)<br>4. Incline Dumbbell Curl 2 × 10–15 (31–36)<br>5. Standing Calf Raise 4 × 10–15 (36–45) | Unchanged |
| Fri<br>Full body<br>45 min | 1. Pec Deck 4 × 12–20 (5–14)<br>2. Seated Cable Row 3 × 10–15 (14–24)<br>3. Leg Press 2 × 10–15 (24–31)<br>4. Romanian Deadlift 2 × 8–12 (31–38)<br>5. Overhead Cable Triceps Extension 3 × 12–20 (38–45) | 1. Seated Cable Row 3 × 10–15 (5–15)<br>2. Leg Press 2 × 10–15 (15–22)<br>3. Romanian Deadlift 2 × 8–12 (22–29)<br>4. Pec Deck 4 × 12–20 (29–38)<br>5. Overhead Cable Triceps Extension 3 × 12–20 (38–45) |

- V1: isolation openers 1/3, interference pairs 0, focus isolation after a compound using it 0
- Order-only: isolation openers 0/3, interference pairs 0, focus isolation after a compound using it 0
- Direct: chest 8, back 6, side delts 6, biceps 5, triceps 5, quads 5, hamstrings 5, calves 4
- Indirect exposures: triceps 4, front delts 4, biceps 6, glutes 7, rear delts 3, back 2
- Reasons: Upper/lower with small muscles spread out over 3 days. It trains your growth muscles more often than upper/lower. Chest gets 8 of 44 sets and comes first in the workout. Sets hold steady during your cut. Progress comes from reps or weight. Workouts take about 45 min with warm-up and rest. Recent training sets the start where you entered it. The rest are estimates for an intermediate lifter. Everything is editable.
- Warnings: Below your starting sets: back 6 of 8, quads 5 of 6, biceps 5 of 6, triceps 5 of 6, calves 4 of 6. The rest needs about 17 more min. Add time or a day, lower a goal, or keep this plan.

### Case G-60 (longest day used for all)

Side delts + biceps focus. 5 days, 45/45/44/43/46 min, 73 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Mon<br>Upper A<br>45 min | 1. Dumbbell Lateral Raise 4 × 12–20 (5–14)<br>2. Cable Curl 3 × 10–15 (14–21)<br>3. Barbell Bench Press 3 × 6–10 (21–31)<br>4. Pec Deck 2 × 12–20 (31–36)<br>5. Triceps Pushdown 4 × 10–15 (36–45) | 1. Barbell Bench Press 3 × 6–10 (5–15)<br>2. Dumbbell Lateral Raise 4 × 12–20 (15–24)<br>3. Cable Curl 3 × 10–15 (24–31)<br>4. Pec Deck 2 × 12–20 (31–36)<br>5. Triceps Pushdown 4 × 10–15 (36–45) |
| Tue<br>Lower + arms A<br>45 min | 1. Machine Lateral Raise 3 × 12–20 (5–12)<br>2. Incline Dumbbell Curl 4 × 10–15 (12–21)<br>3. Back Squat 3 × 6–10 (21–31)<br>4. Seated Leg Curl 3 × 10–15 (31–38)<br>5. Standing Calf Raise 3 × 10–15 (38–45) | 1. Back Squat 3 × 6–10 (5–15)<br>2. Machine Lateral Raise 3 × 12–20 (15–22)<br>3. Incline Dumbbell Curl 4 × 10–15 (22–31)<br>4. Seated Leg Curl 3 × 10–15 (31–38)<br>5. Standing Calf Raise 3 × 10–15 (38–45) |
| Thu<br>Upper B<br>44 min | 1. Cable Lateral Raise 4 × 12–20 each side (5–18)<br>2. Incline Dumbbell Press 4 × 8–12 (18–31)<br>3. Lat Pulldown 4 × 10–15 (31–44) | 1. Incline Dumbbell Press 4 × 8–12 (5–18)<br>2. Lat Pulldown 4 × 10–15 (18–31)<br>3. Cable Lateral Raise 4 × 12–20 each side (31–44) |
| Fri<br>Lower + arms B<br>43 min | 1. Preacher Curl 4 × 10–15 (5–14)<br>2. Leg Press 4 × 10–15 (14–27)<br>3. Overhead Cable Triceps Extension 3 × 12–20 (27–34)<br>4. Seated Calf Raise 4 × 12–20 (34–43) | 1. Leg Press 4 × 10–15 (5–18)<br>2. Preacher Curl 4 × 10–15 (18–27)<br>3. Overhead Cable Triceps Extension 3 × 12–20 (27–34)<br>4. Seated Calf Raise 4 × 12–20 (34–43) |
| Sat<br>Full body<br>46 min | 1. Dumbbell Lateral Raise 3 × 12–20 (5–12)<br>2. Cable Curl 3 × 10–15 (12–19)<br>3. Seated Cable Row 3 × 10–15 (19–29)<br>4. Barbell Row 2 × 8–12 (29–36)<br>5. Romanian Deadlift 3 × 8–12 (36–46) | 1. Seated Cable Row 3 × 10–15 (5–15)<br>2. Barbell Row 2 × 8–12 (15–22)<br>3. Romanian Deadlift 3 × 8–12 (22–32)<br>4. Dumbbell Lateral Raise 3 × 12–20 (32–39)<br>5. Cable Curl 3 × 10–15 (39–46) |

- V1: isolation openers 5/5, interference pairs 2, focus isolation after a compound using it 0
- Order-only: isolation openers 0/5, interference pairs 0, focus isolation after a compound using it 2
- Direct: side delts 14, biceps 14, chest 9, triceps 7, quads 7, hamstrings 6, calves 7, back 9
- Indirect exposures: triceps 7, front delts 7, glutes 10, biceps 9, rear delts 5, back 3
- Reasons: Upper/lower with focus muscles repeated over 5 days. It uses your days better than upper/lower with small muscles spread out. Side delts and biceps get 28 of 73 sets and come first in the workout. Workouts take about 43–46 min with warm-up and rest. Starting sets are estimates for an advanced lifter. Everything is editable.
- Warnings: none

### Case G-48 (mean)

Identical days, exercises, sets and order to G-60. Only the explanation comparing it with another layout differs.

### Case G-35 (shortest)

Side delts + biceps focus. 5 days, 35/33/35/35/35 min, 57 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Mon<br>Arms + shoulders<br>35 min | 1. Dumbbell Lateral Raise 4 × 12–20 (5–14)<br>2. Upright Row 3 × 10–15 (14–21)<br>3. Cable Curl 3 × 10–15 (21–28)<br>4. Preacher Curl 3 × 10–15 (28–35) | Unchanged |
| Tue<br>Lower<br>33 min | 1. Back Squat 3 × 6–10 (5–15)<br>2. Seated Leg Curl 4 × 10–15 (15–24)<br>3. Standing Calf Raise 4 × 10–15 (24–33) | Unchanged |
| Thu<br>Push<br>35 min | 1. Machine Lateral Raise 4 × 12–20 (5–14)<br>2. Dumbbell Lateral Raise 3 × 12–20 (14–21)<br>3. Barbell Bench Press 2 × 6–10 (21–28)<br>4. Triceps Pushdown 3 × 10–15 (28–35) | 1. Barbell Bench Press 2 × 6–10 (5–12)<br>2. Machine Lateral Raise 4 × 12–20 (12–21)<br>3. Dumbbell Lateral Raise 3 × 12–20 (21–28)<br>4. Triceps Pushdown 3 × 10–15 (28–35) |
| Fri<br>Lower + arms<br>35 min | 1. Incline Dumbbell Curl 4 × 10–15 (5–14)<br>2. Cable Curl 4 × 10–15 (14–23)<br>3. Romanian Deadlift 2 × 8–12 (23–30)<br>4. Seated Calf Raise 2 × 12–20 (30–35) | 1. Romanian Deadlift 2 × 8–12 (5–12)<br>2. Incline Dumbbell Curl 4 × 10–15 (12–21)<br>3. Cable Curl 4 × 10–15 (21–30)<br>4. Seated Calf Raise 2 × 12–20 (30–35) |
| Sat<br>Full body<br>35 min | 1. Incline Dumbbell Press 2 × 8–12 (5–12)<br>2. Lat Pulldown 3 × 10–15 (12–22)<br>3. Leg Press 4 × 10–15 (22–35) | Unchanged |

- V1: isolation openers 2/5, interference pairs 0, focus isolation after a compound using it 0
- Order-only: isolation openers 0/5, interference pairs 0, focus isolation after a compound using it 0
- Direct: side delts 14, biceps 14, quads 7, hamstrings 6, calves 6, chest 4, triceps 3, back 3
- Indirect exposures: glutes 9, triceps 4, front delts 4, back 2, biceps 3
- Reasons: Upper/lower over 5 days. It fits 1 more set than upper/lower with focus muscles repeated. Side delts and biceps get 28 of 57 sets and come first in the workout. Workouts take about 33–35 min with warm-up and rest. Starting sets are estimates for an advanced lifter. Everything is editable.
- Warnings: Below your starting sets: chest 4 of 9, back 3 of 9, triceps 3 of 7, calves 6 of 7. The rest needs about 43 more min. Add time or a day, lower a goal, or keep this plan.

### Case H

Chest + quads focus. 2 days, 18/18 min, 12 direct sets.

| Day | V1 order: sets × reps, clock | Order-only control |
|---|---|---|
| Day 1<br>Chest A<br>18 min | 1. Cable Fly 6 × 12–20 (5–18) | Unchanged |
| Day 2<br>Chest B<br>18 min | 1. Cable Fly 6 × 12–20 (5–18) | Unchanged |

- V1: isolation openers 0/2, interference pairs 0, focus isolation after a compound using it 0
- Order-only: isolation openers 0/2, interference pairs 0, focus isolation after a compound using it 0
- Direct: chest 12
- Indirect exposures: none
- Reasons: 2 days for chest. Chest gets 12 of 12 sets and comes first in the workout. Workouts take about 18 min with warm-up and rest. Starting sets are estimates for an intermediate lifter. Everything is editable.
- Warnings: No available exercise for quads, hamstrings and calves. Add equipment, allow an exercise, or choose no direct work. Below your starting sets: chest 12 of 15, back 0 of 8, side delts 0 of 6, biceps 0 of 6, triceps 0 of 6. The rest needs about 72 more min. Add time or a day, lower a goal, or keep this plan.

### Matching G to its real budgets

| Proxy | Generated days | Against 60/35/60/45/40 | Direct sets |
|---|---|---|---:|
| 60 or 48 min | 45/45/44/43/46 | Tue +10, Sat +6. Best of 120 orders: 12 min over | 73 |
| 35 min | 35/33/35/35/35 | Fits, leaving 67 of 240 available minutes unused | 57 |

The safe proxy costs 16 sets and leaves chest, back, triceps and calves below their starting amounts. Any V2 comparison should use the real budgets, not either proxy.

## Broad matrix

**15,120 profiles** = 14 priority groups × 6 equipment kits × 3 experience levels × cut on/off × 2–6 days × 20/35/45/60/75/90 minutes. They produced 58,745 days and 211,883 exercise slots. This is a grid, not a sample of users, so percentages describe coverage of the planner, not how often people would see a problem.

Excluded: recent-set history, exercise exclusions, more than two focus muscles, unusual equipment combinations, edited plans and values outside the supported limits. F and E-proxy cover exclusions, and F covers recent sets, once each.

### Isolation openers and interference pairs

- **Opener:** the first slot is isolation and the day contains a compound. Days without a compound are excluded.
- **Interference pair:** an isolation slot placed before a compound that uses the same muscle under the audit map. One day can contain several.

| Priority group, 1,080 plans each | Days with a compound | Isolation opener | Openers sharing a later compound's muscle | Interference pairs |
|---|---:|---:|---:|---:|
| Balanced, maintain, or all 14 grow | 9,590 total | 0 | – | 0 |
| Biceps | 3,341 | 1,696 (50.8%) | 1,032 | 1,252 |
| Triceps | 3,392 | 1,376 (40.6%) | 547 | 715 |
| Biceps + triceps | 3,182 | 1,888 (59.3%) | 1,089 | 1,748 |
| Side delts + biceps | 3,085 | 2,123 (68.8%) | 168 | 844 |
| Side delts | 3,315 | 1,621 (48.9%) | 0 | 0 |
| Side delts, all others grow | 3,426 | 1,667 (48.7%) | 569 | 646 |
| Hamstrings | 3,449 | 1,095 (31.7%) | 0 | 0 |
| Glutes | 3,527 | 808 (22.9%) | 324 | 393 |
| Chest | 3,579 | 682 (19.1%) | 0 | 0 |
| Back | 3,741 | 188 (5.0%) | 49 | 96 |
| Quads | 3,525 | 125 (3.5%) | 0 | 0 |

Curls and triceps isolation account for 4,559 of 5,694 pairs (80.1%). When isolation opens, the first compound waits a median of 9 minutes after the warm-up.

**Cause.** The [slot sort](../../src/planner.ts#L431) puts every focus muscle ahead of all other work, then compounds ahead of isolation, then a fixed muscle order. The planner's [suggested movements](../../src/planner.ts#L98) for biceps contain no compound, so a biceps focus always opens with a curl on the days it is trained.

**What the evidence supports.** The abstract of [Nunes et al., 2021](https://pubmed.ncbi.nlm.nih.gov/32077380/) reports larger strength gains in whichever exercise type came first, and no significant order effect on hypertrophy. In 19 people, [Vilaça-Alves et al., 2014](https://pubmed.ncbi.nlm.nih.gov/25414749/) found fewer pulldown reps and higher effort after biceps pre-exhaustion. I read both as abstracts only. They support treating curl-before-pulldown as a real trade-off for the pulldown. They do not show that V1 grows less muscle.

### What order-only costs

| Measure | V1 | Order-only |
|---|---:|---:|
| Longest wait for the first focus set, after warm-up | 0 min | 66 min |
| Focus days waiting 20+ min | 0 of 30,409 | 3,848 (12.7%) |
| Focus isolation placed after a compound using that muscle | 1,058 | 6,752 |

It also does not guarantee a sensible first lift:

- **Triceps before chest:** 656 reordered days still open with a triceps compound before a chest press. Example: triceps focus with free weights, 2×35, gives dip → bench → row → skullcrusher.
- **Chest always wins without a focus:** chest opens all 1,938 no-focus days that contain chest and back compounds. Back never does.
- **Nothing to promote:** 11,593 of 58,745 days (19.7%) contain no compound. In 4,487 of these, the user's equipment allowed one for a muscle trained that day. Example: balanced beginner, full gym, 3×45, day three is seven isolation exercises.

### Movement gaps

A plan is "feasible" when its equipment includes a matching exercise and that exercise's muscle is not set to off. A gap means no matching slot all week. The last column excludes plans short of sets for a relevant muscle, so time or set shortage does not explain the gap.

| Movement | Feasible plans | Missing | Missing despite full sets |
|---|---:|---:|---:|
| Knee flexion | 12,600 | 4,017 (31.9%) | 2,146 (17.0%) |
| Hip hinge | 7,560 | 2,007 (26.5%) | 687 (9.1%) |
| Row | 12,600 | 3,231 (25.6%) | 361 (2.9%) |
| Horizontal press | 12,600 | 2,270 (18.0%) | 989 (7.8%) |
| Vertical pull | 15,120 | 2,539 (16.8%) | 952 (6.3%) |
| Vertical press | 1,440 | 240 (16.7%) | 0 |
| Squat or leg press | 12,600 | 654 (5.2%) | 0 |

- **Beginners miss hinges most:** 38.2%, against 20.2% for intermediates and 21.2% for advanced lifters.
- **Counterexample:** a gap is not automatically a fault. A leg curl can cover direct hamstring work, and a two-day plan cannot fit everything. Among full-gym intermediates not cutting and meeting every set target, I found no plan missing a row, horizontal press or leg curl. A 2×60 maintenance plan did miss the hinge.
- **Vertical press is off by default,** because front delts start at "off". Only the two all-muscle groups test it.

### Setup and time assumptions

| Kit, 2,520 plans each | Bench | Pull-up bar | Dip bars | Any |
|---|---:|---:|---:|---:|
| Dumbbell + bodyweight | 98.7% | 74.8% | 65.0% | 98.9% |
| Barbell + dumbbell + bodyweight | 95.6% | 54.8% | 11.1% | 96.3% |
| Bodyweight | 0% | 96.1% | 93.9% | 98.3% |

"Bench" covers four exercises: incline and flat dumbbell press, incline curl and dumbbell pullover. Substitutes exist for some, so this counts undisclosed needs, not impossible workouts. Barbell benches, squat racks and separate cable stations are not counted, making the free-weight figures conservative.

| Timing change, plans held fixed | Days over budget, of 58,745 | Worst overrun |
|---|---:|---:|
| 2-minute changeovers instead of 1 | 23,111 (39.3%) | 13 min |
| Isolation sets take 2.5 minutes instead of 2 | 21,215 (36.1%) | 16 min |
| 2 ramp-up minutes for the first compound | 17,067 (29.1%) | 2 min |
| 1 ramp-up minute per compound exercise | 14,437 (24.6%) | 7 min |

These are sensitivity tests, not measured gym times. V1 fills days close to the limit when sets are short, so small errors matter most for short sessions.

### Other observations

- **Shortfalls are common in this deliberately harsh grid.** 9,721 plans (64.3%) miss at least one starting target, and each one is named. The focus is short in 1,751 of 11,880 focus plans (14.7%). In 1,260 of those, a focus muscle has no available exercise.
- **Focus on neighbouring days:** 6,239 of 9,504 focus plans with three or more days (65.6%) train a focus muscle on adjacent queue days, including last to first. Rest days may separate them. V1 cannot tell, and its [spacing score](../../src/planner.ts#L580) covers only five large muscles.
- **Indirect work is never explained.** No reason or warning uses the word. B gives biceps 12 direct sets plus 8 pulling sets.

## Adversarial acceptance checks

Each check reads only the inputs, optional calendar and finished plan. None requires a particular split, score or exercise. "Fail" means V1 breaks the proposed rule, not that it violated its original spec.

| # | Check | V1 | Allowed exception or trap |
|---|---|---|---|
| 1 | Every day fits its own budget, with exact sums for both sides of one-sided work | Pass for one shared limit. **Fail** on G | A user-made overrun is allowed if shown |
| 2 | Every apparatus an exercise needs is declared available | **Fail** on E-raw | Listing a floor or other substitute is valid |
| 3 | No excluded exercise appears, and the plan says what replaced or kept that muscle's work | Exclusion passes on F. Explanation is missing | A blank slot with an explanation is valid |
| 4 | Isolation precedes a compound using its muscle only with a recorded user choice or a specific reason for that slot | **Fail** on B and D | Lateral raises before squats pass |
| 5 | Any fix for check 4 keeps focus sets, or states the loss, and reports when focus work begins | Not applicable | F shows a reorder that only adds delay |
| 6 | An order-only change preserves sets per exercise, days and minutes | Control passes by construction | Moving work across days is a redesign and must be labelled |
| 7 | Changing Mon/Tue/Thu/Fri to Mon/Tue/Wed/Thu changes the plan or explains why it should not | **Fail** on C | An unchanged plan is acceptable with a reason |
| 8 | Consecutive-day work for the same focus muscle is listed, including last day to first | **Fail** on B and C | Disclosure is required, avoidance is not |
| 9 | A focus with zero direct sets never appears as achieved in the name or reasons | **Fail** on H's name | "Quads unavailable" is valid |
| 10 | Every priority short of its target appears with the amount and cause | Named in all 15,120 plans. The time-or-equipment cause is broad | Stopping early is valid if explained |
| 11 | A feasible main movement absent all week is disclosed | **Fail**, 687 hinge gaps despite full sets | A deliberate leg-curl choice passes |
| 12 | A day with no compound says so when one was available | **Fail**, 4,487 days | A chosen arm day passes |
| 13 | Direct and indirect work appear separately, with one-sided pairs counted once | **Fail**, indirect work is absent | Do not add them into one total |
| 14 | Days that exceed budget after one extra minute per changeover are marked tight | **Fail** | The plan may stay unchanged |
| 15 | Same input gives the same plan and leaves the input untouched. Five more minutes never lose sets | Pass | An explained redesign may trade sets |
| 16 | Excluding an exercise the plan does not use leaves the plan unchanged | Untested | Exempt if the reason explains a pool change |
| 17 | Locked work survives regeneration, or the conflict is shown | Untested, no lock input | Never drop a lock silently |
| 18 | Active and completed sessions stay byte-identical when future days are replanned | Untested here | Belongs with session tests |

**Traps for V2.** A planner could pass check 4 by deleting curls, check 1 by cutting sets, or check 11 by adding work the user did not request. Always compare total sets, focus sets and unused minutes with V1. Hold out a few profiles before tuning so the examples above do not become the target.

**Needs a personal trial:** real changeover and rest times, whether curls first noticeably reduce pulling performance, how consecutive arm days feel, and whether the user prefers focus work early. A simulation cannot answer these.

## Limits of this audit

- The helper map assigns each compound a short list of muscles without weighting. It ignores grip, lower-back fatigue and exercise variation. Changing it changes the pair counts and how many openers share a muscle, but not the number of openers.
- "Compound" follows V1's own list, so upright rows and face pulls count as isolation.
- A stable compound-first sort is one simple control, not the best possible ordering.
- The script checks its own metrics on small hand-made days and confirms the compound list against the source. I did not run the repository's test suite, a browser or a phone.

## Reproduce

From the repository root, with dependencies installed. The script reads `src/`, writes nothing to the repository, and prints all case tables and matrix figures.

```sh
awk '/^```js$/{f=1;next} /^```$/{f=0} f' research/programming-v2/08-baseline-simulations.md > /tmp/formline-08.mjs
node /tmp/formline-08.mjs cases    # eight cases, under a second
node /tmp/formline-08.mjs matrix   # full matrix, about a minute on 11 cores
```

Runs on this machine used Node 24.16.0 and up to eight worker threads. Expected fingerprints: source `2bb7ef224a4fda1d`, matrix plans `1abcf2a68fa8bc18`. A different source fingerprint means the planner or library has changed and these figures are out of date.

<details>
<summary>Simulation script</summary>

```js
// Run from the formline repo root. Reads src/, writes nothing.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const root = process.cwd();
const { build } = createRequire(resolve(root, "package.json"))("esbuild");
const bundle = await build({
  stdin: {
    contents: `export * from "./src/planner"; export * from "./src/model";
      export { fresh, start } from "./src/session";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
});
const f = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
const lib = new Map(f.exercises.map((x) => [x.id, x]));
const mode = process.argv[2] ?? "all";
const started = performance.now();
const sum = (a) => a.reduce((x, y) => x + y, 0);
const pct = (n, d) => (d ? `${n}/${d} (${((100 * n) / d).toFixed(1)}%)` : "0/0");
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null;
};

// --- Audit labels. Only `compound` comes from production behaviour. --------
const perSet = (id) => f.dayMinutes({ id: "", name: "", slots: [{ id: "", exerciseId: id, sets: 1 }] }) - 6;
/** The planner's own 3-minute class, read through dayMinutes. */
const compound = (id) => perSet(id) - (lib.get(id).isUnilateral ? 1 : 0) === 3;
const ids = (s) => s.split(" ");
const PATTERN = {
  "horizontal press": ids("barbell-bench-press incline-barbell-press incline-dumbbell-press dumbbell-bench-press machine-chest-press dumbbell-floor-press push-up close-grip-bench dip"),
  "vertical press": ids("overhead-press db-shoulder-press machine-shoulder-press"),
  "row": ids("barbell-row seated-cable-row dumbbell-row"),
  "vertical pull": ids("pull-up lat-pulldown"),
  "squat or leg press": ids("back-squat front-squat leg-press hack-squat goblet-squat bodyweight-squat bulgarian-split-squat"),
  "hip hinge": ids("deadlift romanian-deadlift stiff-leg-deadlift db-romanian-deadlift"),
  "knee flexion": ids("seated-leg-curl lying-leg-curl hamstring-walkout"),
};
const patternOf = (id) => Object.keys(PATTERN).find((p) => PATTERN[p].includes(id));
/** Muscles a compound visibly relies on besides its library muscle. Audit assumption. */
const HELPERS = {
  "horizontal press": ["chest", "triceps", "front_delts"],
  "vertical press": ["front_delts", "side_delts", "triceps"],
  row: ["back", "biceps", "rear_delts"],
  "vertical pull": ["back", "biceps"],
  "squat or leg press": ["quads", "glutes"],
  "hip hinge": ["hamstrings", "glutes", "back"],
};
const uses = (id) =>
  compound(id) ? [...new Set([lib.get(id).muscleGroup, ...(HELPERS[patternOf(id)] ?? ["glutes", "hamstrings"])])] : [];
/** Apparatus the library `type` does not mention. "~" means a substitute is common. */
const NEEDS = {
  bench: ids("incline-dumbbell-press dumbbell-bench-press incline-db-curl dumbbell-pullover"),
  "pull-up bar": ids("pull-up hanging-leg-raise"),
  "dip bars": ["dip"],
};
const needOf = (id) => Object.keys(NEEDS).find((k) => NEEDS[k].includes(id));

// --- Metrics ----------------------------------------------------------------
const muscle = (s) => lib.get(s.exerciseId).muscleGroup;
const reorder = (plan) => ({
  ...plan,
  days: plan.days.map((d) => ({
    ...d,
    slots: [...d.slots.filter((s) => compound(s.exerciseId)), ...d.slots.filter((s) => !compound(s.exerciseId))],
  })),
});
/** Isolation slot before a later same-day compound that uses the same muscle. */
const pairs = (day) =>
  day.slots.flatMap((a, i) =>
    compound(a.exerciseId) ? [] : day.slots.slice(i + 1).filter((b) => uses(b.exerciseId).includes(muscle(a))).map((b) => [a, b]));
/** Focus isolation slot after an earlier compound that uses the same muscle. */
const reverse = (day, focus) =>
  day.slots.flatMap((b, i) =>
    compound(b.exerciseId) || !focus.includes(muscle(b)) ? []
      : day.slots.slice(0, i).filter((a) => uses(a.exerciseId).includes(muscle(b))).map((a) => [a, b]));
const hasCompound = (d) => d.slots.some((s) => compound(s.exerciseId));
const opener = (d) => hasCompound(d) && !compound(d.slots[0].exerciseId);
const openerShared = (d) => opener(d) && d.slots.some((b) => uses(b.exerciseId).includes(muscle(d.slots[0])));
const focusOf = (p) => f.muscles.filter((m) => p.priorities[m] === "emphasize" && p.goal !== "maintain");
const minutesBefore = (d) => {
  const i = d.slots.findIndex((s) => compound(s.exerciseId));
  return sum(d.slots.slice(0, i).map((s) => 1 + s.sets * perSet(s.exerciseId)));
};
const direct = (days) => {
  const t = {};
  for (const s of days.flatMap((d) => d.slots)) t[muscle(s)] = (t[muscle(s)] ?? 0) + s.sets;
  return t;
};
const indirect = (days) => {
  const t = {};
  for (const s of days.flatMap((d) => d.slots))
    for (const m of uses(s.exerciseId)) if (m !== muscle(s)) t[m] = (t[m] ?? 0) + s.sets;
  return t;
};
const show = (t) => Object.entries(t).map(([m, n]) => `${m.replace("_", " ")} ${n}`).join(", ") || "none";

// --- Profiles ----------------------------------------------------------------
const profile = (over = {}, focus = []) => {
  const p = { ...f.defaultProfile(), ...over };
  if (focus.length) {
    p.goal = "specialize";
    p.priorities = { ...p.priorities, ...Object.fromEntries(focus.map((m) => [m, "emphasize"])) };
  }
  return p;
};
const HOME = { experience: "beginner", days: 2, minutes: 35, equipment: ["dumbbell", "bodyweight"] };
const CASES = [
  ["A", "Mon Tue Thu Fri", profile()],
  ["B", "Mon Tue Thu Fri", profile({}, ["biceps"])],
  ["C", "Mon Tue Wed Thu", profile({}, ["biceps"])],
  ["D", "Mon Tue Thu Fri", profile({}, ["biceps", "triceps"])],
  ["E-raw (bench and bar not expressible)", "Tue Sat", profile(HOME)],
  ["E-proxy (seven exercises excluded by hand)", "Tue Sat", profile({ ...HOME, excluded: Object.values(NEEDS).flat() })],
  ["F", "Mon Wed Fri", profile({ days: 3, minutes: 45, cutting: true, recent: { chest: 8 }, excluded: ["barbell-bench-press"] }, ["chest"])],
  ["G-60 (longest day used for all)", "Mon Tue Thu Fri Sat", profile({ experience: "advanced", days: 5, minutes: 60 }, ["side_delts", "biceps"])],
  ["G-48 (mean)", "Mon Tue Thu Fri Sat", profile({ experience: "advanced", days: 5, minutes: 48 }, ["side_delts", "biceps"])],
  ["G-35 (shortest)", "Mon Tue Thu Fri Sat", profile({ experience: "advanced", days: 5, minutes: 35 }, ["side_delts", "biceps"])],
  ["H", "two unspecified days", profile({ days: 2, minutes: 20, equipment: ["cable"] }, ["quads", "chest"])],
];

function cases() {
  const out = [];
  for (const [id, week, p] of CASES) {
    const plan = f.generatePlan(p);
    const alt = reorder(plan);
    const names = week.startsWith("two") ? ["Day 1", "Day 2"] : week.split(" ");
    const focus = focusOf(p);
    out.push(`#### ${id}`, "", `${plan.name}. ${plan.days.length} days, ${plan.days.map(f.dayMinutes).join("/")} min, ${sum(Object.values(direct(plan.days)))} direct sets.`, "",
      "| Day | V1 order: sets × reps, clock | Order-only control |", "|---|---|---|");
    const cell = (d) => {
      let t = 5;
      return d.slots.map((s, i) => {
        const x = lib.get(s.exerciseId);
        const from = t;
        t += 1 + s.sets * perSet(s.exerciseId);
        return `${i + 1}. ${x.name} ${s.sets} × ${x.repLow}–${x.repHigh}${x.isUnilateral ? " each side" : ""} (${from}–${t})`;
      }).join("<br>");
    };
    plan.days.forEach((d, i) => {
      const same = JSON.stringify(d) === JSON.stringify(alt.days[i]);
      out.push(`| ${names[i]}<br>${d.name}<br>${f.dayMinutes(d)} min | ${cell(d)} | ${same ? "Unchanged" : cell(alt.days[i])} |`);
    });
    const line = (q) => `isolation openers ${q.days.filter(opener).length}/${q.days.length}, interference pairs ${sum(q.days.map((d) => pairs(d).length))}, focus isolation after a compound using it ${sum(q.days.map((d) => reverse(d, focus).length))}`;
    out.push("", `- V1: ${line(plan)}`, `- Order-only: ${line(alt)}`,
      `- Direct: ${show(direct(plan.days))}`, `- Indirect exposures: ${show(indirect(plan.days))}`,
      `- Reasons: ${plan.reasons.join(" ")}`, `- Warnings: ${plan.warnings.join(" ") || "none"}`, "");
  }
  // Real first-pass targets, all exercises used above.
  let checked = 0;
  for (const [, , p] of CASES) {
    const plan = f.generatePlan(p);
    for (const d of plan.days) {
      const s = f.start({ ...f.fresh(plan, 0), nextDayId: d.id }, 0);
      for (const e of s.active.entries) {
        const x = lib.get(e.slot.exerciseId);
        if (e.target.reps !== x.repLow || e.target.rir !== 2 || e.target.sets !== e.slot.sets) throw Error("target");
        if (e.target.kg !== (x.type === "bodyweight" ? 0 : null)) throw Error("load");
        checked++;
      }
    }
  }
  out.push(`First-pass targets checked through fresh() and start(): ${checked} slots, all repLow at 2 RIR, load blank (0 added kg for bodyweight).`, "");
  // G: can any assignment of generated days to real budgets fit?
  const budgets = [60, 35, 60, 45, 40];
  const perms = (a) => (a.length ? a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])) : [[]]);
  for (const [id, , p] of CASES.filter(([x]) => x.startsWith("G"))) {
    const m = f.generatePlan(p).days.map(f.dayMinutes);
    const over = (o) => sum(o.map((x, i) => Math.max(0, x - budgets[i])));
    const inOrder = budgets.map((b, i) => (m[i] ?? 0) - b);
    const best = Math.min(...perms([...m, ...Array(5 - m.length).fill(0)]).map(over));
    out.push(`${id}: days ${m.join("/")} vs 60/35/60/45/40, differences ${inOrder.join("/")}, total overrun ${over(m)} min, best of 120 orders ${best} min`);
  }
  const b = CASES.find(([x]) => x === "B")[2], c = CASES.find(([x]) => x === "C")[2];
  out.push(`B and C identical: ${JSON.stringify(f.generatePlan(b)) === JSON.stringify(f.generatePlan(c))}`);
  return out.join("\n");
}

// --- Matrix -------------------------------------------------------------------
const PRIORITY = {
  balanced: [], biceps: ["biceps"], triceps: ["triceps"], "biceps+triceps": ["biceps", "triceps"],
  chest: ["chest"], back: ["back"], quads: ["quads"], hamstrings: ["hamstrings"], glutes: ["glutes"],
  side_delts: ["side_delts"], "side_delts+biceps": ["side_delts", "biceps"], maintain: null,
  "all 14 grow": [], "all 14 grow, side_delts focus": ["side_delts"],
};
const ALL_ON = Object.fromEntries(f.muscles.map((m) => [m, "grow"]));
const EQUIPMENT = {
  full: f.equipment,
  "machine+cable": ["machine", "cable"],
  "barbell+dumbbell+bodyweight": ["barbell", "dumbbell", "bodyweight"],
  "dumbbell+bodyweight": ["dumbbell", "bodyweight"],
  cable: ["cable"],
  bodyweight: ["bodyweight"],
};
const MINUTES = [20, 35, 45, 60, 75, 90];
function* matrix() {
  for (const [who, focus] of Object.entries(PRIORITY))
    for (const [kit, equipment] of Object.entries(EQUIPMENT))
      for (const experience of ["beginner", "intermediate", "advanced"])
        for (const cutting of [false, true])
          for (const days of [2, 3, 4, 5, 6])
            for (const minutes of MINUTES)
              yield { who, kit, experience, cutting, days, minutes,
                p: profile({ equipment: [...equipment], experience, cutting, days, minutes, ...(focus ? {} : { goal: "maintain" }), ...(who.startsWith("all") ? { priorities: ALL_ON } : {}) }, focus ?? []) };
}

function* ladder() {
  for (const [who, focus] of Object.entries(PRIORITY))
    for (const kit of ["full", "dumbbell+bodyweight"])
      for (const days of [2, 3, 4, 5, 6])
        for (let minutes = 20; minutes <= 120; minutes += 5)
          yield { who, kit, days, minutes, focus: focus ?? [],
            p: profile({ equipment: [...EQUIPMENT[kit]], days, minutes, ...(focus ? {} : { goal: "maintain" }), ...(who.startsWith("all") ? { priorities: ALL_ON } : {}) }, focus ?? []) };
}
/** Plans one profile twice, so every run also checks determinism and purity. */
function planTwice(p) {
  const before = JSON.stringify(p);
  const text = JSON.stringify(f.generatePlan(p));
  return { text, impure: JSON.stringify(p) !== before, unstable: JSON.stringify(f.generatePlan(p)) !== text };
}
/** Workers rebuild the same profile list and take every nth one. Results return in list order. */
async function planAll(count) {
  const n = Math.max(1, Math.min(8, availableParallelism() - 2));
  const out = Array(count);
  await Promise.all(Array.from({ length: n }, (_, k) => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { k, n } });
    w.on("message", (rs) => rs.forEach(([i, r]) => (out[i] = r)));
    w.on("error", no);
    w.on("exit", (code) => (code ? no(Error(`worker ${code}`)) : ok()));
  })));
  if (out.includes(undefined) || Object.keys(out).length !== count) throw Error("missing results");
  return out;
}

async function matrixReport() {
  const list = [...matrix()], rungs = [...ladder()];
  const planned = await planAll(list.length + rungs.length);
  const hash = createHash("sha256");
  const rows = [];
  const bad = { overBudget: 0, badKit: 0, silentShort: 0, impure: 0, nondeterministic: 0, dupDay: 0 };
  for (const [i, c] of list.entries()) {
    const { text, impure, unstable } = planned[i];
    const plan = JSON.parse(text);
    if (impure) bad.impure++;
    if (unstable) bad.nondeterministic++;
    hash.update(text);
    const got = direct(plan.days);
    if (plan.days.some((d) => f.dayMinutes(d) > c.minutes)) bad.overBudget++;
    if (plan.days.some((d) => d.slots.some((s) => !c.p.equipment.includes(lib.get(s.exerciseId).type)))) bad.badKit++;
    if (plan.days.some((d) => new Set(d.slots.map((s) => s.exerciseId)).size < d.slots.length)) bad.dupDay++;
    const want = f.muscles.map((m) => [m, f.targetSets(c.p, m)]).filter(([, n]) => n);
    const short = want.filter(([m, n]) => (got[m] ?? 0) < n);
    if (short.some(([m]) => !plan.warnings.join(" ").includes(m.replace("_", " ")))) bad.silentShort++;
    rows.push({ ...c, plan, alt: reorder(plan), got, want, short, focus: focusOf(c.p) });
  }
  const out = [`${rows.length} profiles, plan hash ${hash.digest("hex").slice(0, 16)}`,
    `Invariant violations: ${JSON.stringify(bad)}`, ""];
  const live = rows.filter((r) => r.plan.days.length);
  out.push(`Empty plans: ${rows.length - live.length} (${[...new Set(rows.filter((r) => !r.plan.days.length).map((r) => r.who + "/" + r.kit))].join(", ") || "none"})`);
  const days = (rs, k = "plan") => rs.flatMap((r) => r[k].days);
  const cd = (rs, k) => days(rs, k).filter(hasCompound);
  const openers = (rs, k) => cd(rs, k).filter(opener);

  out.push("", "| Group | Plans | Days with a compound | Isolation opener V1 | of those, shares a muscle with a later compound | Order-only openers | Interference pairs V1 → order-only | Plans with a pair | Median min before first compound on those days |", "|---|---:|---:|---:|---:|---:|---:|---:|---:|");
  const row = (name, rs) => {
    const o = openers(rs);
    const n = (k) => sum(days(rs, k).map((d) => pairs(d).length));
    out.push(`| ${name} | ${rs.length} | ${cd(rs).length} | ${pct(o.length, cd(rs).length)} | ${pct(o.filter(openerShared).length, o.length)} | ${openers(rs, "alt").length} | ${n("plan")} → ${n("alt")} | ${pct(rs.filter((r) => r.plan.days.some((d) => pairs(d).length)).length, rs.length)} | ${median(o.map(minutesBefore)) ?? "–"} |`);
  };
  row("All", live);
  for (const who of Object.keys(PRIORITY)) row(who, live.filter((r) => r.who === who));
  for (const kit of Object.keys(EQUIPMENT)) row("kit: " + kit, live.filter((r) => r.kit === kit));
  for (const m of MINUTES) row(`${m} min`, live.filter((r) => r.minutes === m));

  // Cost of the reorder for the focus.
  const foc = live.filter((r) => r.focus.length);
  const wait = (k) => foc.flatMap((r) => r[k].days.flatMap((d) => {
    const i = d.slots.findIndex((s) => r.focus.includes(muscle(s)));
    return i < 0 ? [] : [sum(d.slots.slice(0, i).map((s) => 1 + s.sets * perSet(s.exerciseId)))];
  }));
  const rev = (k) => sum(foc.flatMap((r) => r[k].days.map((d) => reverse(d, r.focus).length)));
  const w1 = wait("plan"), w2 = wait("alt");
  out.push("", `Focus days: ${w1.length}. Minutes of other work before first focus set, V1 median ${median(w1)} max ${Math.max(...w1)}; order-only median ${median(w2)} max ${Math.max(...w2)}. Days where focus waits 20+ min: V1 ${pct(w1.filter((x) => x >= 20).length, w1.length)}, order-only ${pct(w2.filter((x) => x >= 20).length, w2.length)}.`,
    `Focus isolation after a compound using that muscle: V1 ${rev("plan")}, order-only ${rev("alt")}.`);

  // Who opens when several big compounds share a day (nobody emphasized).
  const calm = live.filter((r) => !r.focus.length);
  const both = days(calm).filter((d) => ["chest", "back"].every((m) => d.slots.some((s) => muscle(s) === m && compound(s.exerciseId))));
  const three = both.filter((d) => d.slots.some((s) => muscle(s) === "quads" && compound(s.exerciseId)));
  const starts = (ds, m) => ds.filter((d) => muscle(d.slots[0]) === m).length;
  out.push("", `No-focus days with chest and back compounds: chest opens ${pct(starts(both, "chest"), both.length)}, back ${starts(both, "back")}. With a quad compound too: chest ${pct(starts(three, "chest"), three.length)}, quads ${starts(three, "quads")}.`);

  // Movement gaps.
  out.push("", "| Pattern | Feasible plans | Missing in V1 | Missing, no set shortfall for its muscles |", "|---|---:|---:|---:|");
  for (const [p, list] of Object.entries(PATTERN)) {
    const ok = live.filter((r) => list.some((id) => r.p.equipment.includes(lib.get(id).type) && r.p.priorities[lib.get(id).muscleGroup] !== "off"));
    const gone = ok.filter((r) => !r.plan.days.some((d) => d.slots.some((s) => list.includes(s.exerciseId))));
    const free = gone.filter((r) => !r.short.some(([m]) => list.some((id) => lib.get(id).muscleGroup === m)));
    out.push(`| ${p} | ${ok.length} | ${pct(gone.length, ok.length)} | ${pct(free.length, ok.length)} |`);
  }
  for (const p of ["horizontal press", "row", "hip hinge", "knee flexion"]) {
    const r = live.find((r) => r.kit === "full" && r.experience === "intermediate" && !r.cutting && !r.short.length && PATTERN[p].some((id) => r.p.priorities[lib.get(id).muscleGroup] !== "off") && !r.plan.days.some((d) => d.slots.some((s) => PATTERN[p].includes(s.exerciseId))));
    out.push(`${p === "horizontal press" ? "\n" : ""}Full-gym intermediate example, all sets met, no ${p}: ${r ? `${r.who}, ${r.days}×${r.minutes}` : "none"}.`);
  }
  const hingeBy = ["beginner", "intermediate", "advanced"].map((e) => {
    const ok = live.filter((r) => r.experience === e && r.p.equipment.some((x) => x === "barbell" || x === "dumbbell"));
    return `${e} ${pct(ok.filter((r) => !r.plan.days.some((d) => d.slots.some((s) => PATTERN["hip hinge"].includes(s.exerciseId)))).length, ok.length)}`;
  });
  out.push("", `No hinge, barbell or dumbbells available: ${hingeBy.join(", ")}.`);
  const mentions = live.filter((r) => /hinge|pattern|movement/i.test([...r.plan.warnings, ...r.plan.reasons].join(" "))).length;
  out.push(`Plans whose reasons or warnings mention a hinge, pattern or movement: ${mentions}.`);

  // Hidden setup.
  out.push("", "| Kit | Plans | Needs a bench | Pull-up bar | Dip bars | Any |", "|---|---:|---:|---:|---:|---:|");
  for (const kit of ["barbell+dumbbell+bodyweight", "dumbbell+bodyweight", "bodyweight"]) {
    const rs = live.filter((r) => r.kit === kit);
    const n = (k) => rs.filter((r) => r.plan.days.some((d) => d.slots.some((s) => (k ? needOf(s.exerciseId) === k : needOf(s.exerciseId))))).length;
    out.push(`| ${kit} | ${rs.length} | ${pct(n("bench"), rs.length)} | ${pct(n("pull-up bar"), rs.length)} | ${pct(n("dip bars"), rs.length)} | ${pct(n(), rs.length)} |`);
  }

  // Time sensitivity.
  out.push("", "| Timing change, plans held fixed | Days over budget | Plans affected | Worst overrun |", "|---|---:|---:|---:|");
  const all = live.flatMap((r) => r.plan.days.map((d) => ({ r, d })));
  for (const [name, extra] of [
    ["Changeover 2 min instead of 1", (d) => d.slots.length],
    ["Two extra ramp-up min for the first compound", (d) => (hasCompound(d) ? 2 : 0)],
    ["One ramp-up min per compound slot", (d) => d.slots.filter((s) => compound(s.exerciseId)).length],
    ["Isolation sets 2.5 min instead of 2", (d) => sum(d.slots.filter((s) => !compound(s.exerciseId)).map((s) => s.sets * 0.5))],
  ]) {
    const over = all.map(({ r, d }) => ({ r, x: f.dayMinutes(d) + extra(d) - r.minutes })).filter((o) => o.x > 0);
    out.push(`| ${name} | ${pct(over.length, all.length)} | ${pct(new Set(over.map((o) => o.r)).size, live.length)} | ${Math.max(...over.map((o) => o.x))} min |`);
  }

  // Volume, spread, fragments.
  const slots = days(live).flatMap((d) => d.slots);
  const spread = live.filter((r) => r.plan.days.length > 1).map((r) => { const m = r.plan.days.map(f.dayMinutes); return Math.max(...m) - Math.min(...m); });
  const focusShort = foc.filter((r) => r.short.some(([m]) => r.focus.includes(m)));
  const blocked = foc.filter((r) => r.focus.some((m) => !f.eligibleExercises(r.p, m).length));
  const consecutive = foc.filter((r) => r.plan.days.length > 2);
  const adj = consecutive.filter((r) => r.focus.some((m) => r.plan.days.some((d, i) => { const n = r.plan.days[(i + 1) % r.plan.days.length]; return d.slots.some((s) => muscle(s) === m) && n.slots.some((s) => muscle(s) === m); })));
  out.push("", `One-set slots: ${pct(slots.filter((s) => s.sets === 1).length, slots.length)}. Isolation slots of 5 or 6 sets: ${slots.filter((s) => !compound(s.exerciseId) && s.sets >= 5).length}.`,
    `Longest minus shortest day: median ${median(spread)}, 20+ min in ${pct(spread.filter((x) => x >= 20).length, spread.length)} multi-day plans.`,
    `Any target short: ${pct(live.filter((r) => r.short.length).length, live.length)}. Focus short: ${pct(focusShort.length, foc.length)}, including ${blocked.length} with no exercise for a focus muscle.`,
    `Fewer days than requested: ${pct(live.filter((r) => r.plan.days.length < r.days).length, live.length)}.`,
    `Focus muscle trained on two neighbouring queue days, 3+ day plans: ${pct(adj.length, consecutive.length)}.`,
    `Indirect work mentioned in reasons or warnings: ${live.filter((r) => /indirect/i.test([...r.plan.warnings, ...r.plan.reasons].join(" "))).length}.`);

  // Monotonicity: five more minutes should not lose work.
  let steps = 0, prev; const fewer = [], lost = [];
  for (const [i, c] of rungs.entries()) {
    const got = direct(JSON.parse(planned[list.length + i].text).days);
    const now = { key: `${c.who}, ${c.kit}, ${c.days} days`, minutes: c.minutes, total: sum(Object.values(got)), focus: sum(c.focus.map((m) => got[m] ?? 0)) };
    if (prev?.key === now.key) {
      steps++;
      const at = `${now.key}, ${prev.minutes}→${now.minutes} min`;
      if (now.total < prev.total) fewer.push(`${at}: ${prev.total}→${now.total}`);
      if (now.focus < prev.focus) lost.push(`${at}: ${prev.focus}→${now.focus}`);
    }
    prev = now;
  }
  out.push("", `Five extra minutes: ${steps} steps, total sets fall in ${fewer.length}, focus sets fall in ${lost.length}.`, ...fewer.slice(0, 5), ...lost.slice(0, 5));

  // Counterexamples: openers that share nothing, and compound-first collisions.
  const harmless = foc.flatMap((r) => r.plan.days.filter((d) => opener(d) && !openerShared(d)).map((d) => ({ r, d })))[0];
  const tag = ({ r, d }) => `${r.who}, ${r.kit}, ${r.experience}, cut ${r.cutting}, ${r.days}×${r.minutes}, ${d.name}: ${d.slots.map((s) => `${s.exerciseId} ${s.sets}`).join(" → ")}`;
  if (harmless) out.push("", `Isolation opener with no shared muscle: ${tag(harmless)}`);
  const none = live.flatMap((r) => r.plan.days.filter((d) => !hasCompound(d)).map((d) => ({ r, d })));
  out.push(`Days with no compound at all: ${pct(none.length, days(live).length)}. Example: ${none[0] ? tag(none[0]) : "none"}`);
  const could = none.filter(({ r, d }) => d.slots.some((s) => f.eligibleExercises(r.p, muscle(s)).some((x) => compound(x.id))));
  out.push(`Of those, a compound was eligible for a muscle trained that day: ${pct(could.length, none.length)}. In no-focus plans: ${pct(could.filter(({ r }) => !r.focus.length).length, days(calm).length)} of all days. Example: ${could[0] ? tag(could[0]) : "none"}`);
  const arms = (k) => sum(days(live, k).flatMap((d) => pairs(d)).map(([a]) => (["biceps", "triceps"].includes(muscle(a)) ? 1 : 0)));
  out.push(`Interference pairs from curls or triceps isolation only: ${arms("plan")}.`);
  const triFirst = foc.flatMap((r) => r.alt.days.filter((d) => compound(d.slots[0].exerciseId) && muscle(d.slots[0]) === "triceps" && d.slots.some((s) => muscle(s) === "chest" && compound(s.exerciseId))).map((d) => ({ r, d })));
  out.push(`Order-only days still opening with a triceps compound before a chest press: ${triFirst.length}. ${triFirst[0] ? tag(triFirst[0]) : ""}`);
  return out.join("\n");
}
function selfTest() {
  const day = (...x) => ({ id: "", name: "", slots: x.map((id) => ({ id, exerciseId: id, sets: 3 })) });
  const is = (got, want, what) => { if (got !== want) throw Error(`self-test: ${what}: ${got} not ${want}`); };
  const literal = new Set(readFileSync("src/planner.ts", "utf8").match(/const COMPOUND = new Set\(\[([\s\S]*?)\]\)/)[1].match(/[a-z-]+/g));
  for (const x of f.exercises) is(compound(x.id), literal.has(x.id), `compound class of ${x.id}`);
  for (const id of Object.values(PATTERN).concat(Object.values(NEEDS)).flat()) is(lib.has(id), true, id);
  is(pairs(day("cable-curl", "lat-pulldown")).length, 1, "curl before pulldown");
  is(pairs(day("lat-pulldown", "cable-curl")).length, 0, "curl after pulldown");
  is(pairs(day("cable-curl", "back-squat")).length, 0, "curl before squat");
  is(pairs(day("triceps-pushdown", "barbell-bench-press", "overhead-press")).length, 2, "pushdown before two presses");
  is(opener(day("cable-curl", "back-squat")), true, "isolation opener");
  is(opener(day("cable-curl")), false, "no compound, so not an opener");
  is(reverse(day("lat-pulldown", "cable-curl"), ["biceps"]).length, 1, "focus after compound");
}
if (!isMainThread) {
  const { k, n } = workerData;
  const mine = [...matrix(), ...ladder()].flatMap((c, i) => (i % n === k ? [[i, planTwice(c.p)]] : []));
  parentPort.postMessage(mine);
} else {
  const src = createHash("sha256").update(readFileSync("src/planner.ts")).update(readFileSync("src/library.ts")).digest("hex").slice(0, 16);
  console.log(`planner.ts + library.ts sha256 ${src}, node ${process.version}\n`);
  selfTest();
  if (mode !== "matrix") console.log(cases());
  if (mode !== "cases") console.log("\n" + (await matrixReport()));
  console.error(`${((performance.now() - started) / 1000).toFixed(1)} s`);
}
```

</details>
