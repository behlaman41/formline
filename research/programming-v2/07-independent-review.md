# 07 · Independent review

26 December 2026 · Reviewed reports 01–06, 08, 09 and the [case B control](case-b-control.md) before implementation. No production code changed.

## Verdict

**Do not implement report 03's weeks as written.** Their arithmetic is right, but they raise the dose while claiming to fix order, and several break the compound-first or focus-early goals. The order fix itself is sound and can go ahead.

1. **Fix order at V1's dose first.** B stays at 57 sets and D at 63. Report 03 adds 13 and 11 sets for muscles that are not the focus.
2. **Open with a compound whenever the day has one.** Put focus work next, unless it tires a muscle a later compound needs.
3. **Treat weekday layout as a choice with a stated cost.** The evidence does not pick a winner.
4. **Do not let general movement coverage outrank the user's focus.** In H, report 03 halves chest work to add back work.

No plan here has been trained. Checks show that a plan fits its rules, not that it grows more muscle.

## 1. What I checked

| Check | Result |
|---|---|
| Report 03, all 10 week tables (35 training days) | Day minutes, set totals, slow-day sums, rep ranges and muscle totals match `dayMinutes` and the library. No day exceeds 8 direct sets for a muscle |
| Gaps between direct sessions, including last day to first | Report 03's stated gaps are correct |
| Weeks in 01 (D), 02 (G), 03's B alternative and the case B control | Minutes and set totals match |
| Report 08, cases and full matrix | Reproduced. Fingerprints `2bb7ef224a4fda1d` and `1abcf2a68fa8bc18` match |
| Equipment by V1 type and by report 04's setup notes | No missing item in E as redesigned. H's cable fly still needs two pulleys confirmed |
| Report 03's search counts, such as "68 clean weeks" for C | **Not reproducible.** No script or fixed-lift list was included. Do not cite them |
| Report 09 and its two scripts | Read only. They arrived during this review. I did not run them |

"Slow-day" below uses report 03's formula: one extra minute per exercise plus three for warm-up sets.

## 2. Must fix before implementation

| # | Finding | Why it matters | Required change |
|---|---|---|---|
| **M1** | **Extra sets are presented as better planning.** 03 raises B from 57 to 70 sets and D from 63 to 74, partly because V1 left 64 minutes unused | The brief bars adding work to use spare time. It also makes the order fix impossible to judge. RP's arm plan holds other muscles at maintenance | Keep V1's targets by default. Offer "keep other muscles at full volume" as a choice that shows the added sets and minutes |
| **M2** | **The trade-off depends on spare time.** 03 keeps other muscles at 100% unless the week does not fit. B gets no reduction, G gets 20% | The same focus setting means different things to different users | One rule for every focus plan, plus the choice in M1 |
| **M3** | **Movement coverage outranks focus** in 03's ranking (rows 1 and 2) | H falls from V1's 12 chest sets to 6 so back can have 4 | Rank focus shortfall first. Show missing movements as a disclosed trade-off |
| **M4** | **H opens with a cable fly on days that contain a pulldown or row** | Breaks compound-first, although reordering costs nothing | Put the compound first |
| **M5** | **Focus work is still late in C and G.** C's curls start around minute 37 on both days. G places pec deck before lateral raises | Neither delay protects anything | Move focus work ahead of non-focus isolation. See section 4 |
| **M6** | **F drops the hip hinge without saying so,** and gives side delts, biceps and calves 3 sets each, once a week | V1's F keeps the hinge and 44 sets. Reordering its Friday solves the opener | Use V1's F with a new Friday order |
| **M7** | **A 5% time buffer is a hard limit** | It costs F 4 sets, yet 22 of the 28 days in 03's main weeks still fail its own slow-day estimate | Keep the user's limit hard. Mark tight days and offer a trim |
| **M8** | **"Conflict" has three meanings.** 02 uses shared muscles plus grip and trunk. 04 lists secondary muscles. 05 lists growth overlap | Under 04's tags, lateral raises and incline press share front delts, so 02's "no conflict" is wrong. Under 02's rule, a row can never precede a Romanian deadlift | Store a separate, short "tires this first" list. See section 3 |
| **M9** | **G's focus-first option is too broad and cannot be judged.** It moves two exercises, including curls before rows, then says to revert if pulling reps "stay down" | Reps are expected to fall, and report 06 says the two orders must not be compared | Move one non-conflicting exercise. Remove the revert rule. The user decides |
| **M10** | **Reordering creates false progress signals** (report 06) | Users would see gains or misses caused only by order | Ship the new-comparison rule in the same release as any reorder |

## 3. Decisions where the reports disagree

| Question | Decision |
|---|---|
| Can isolation open a day because time is tight? (01 R3, R9) | **No.** Compound-first is the default at every experience level. F shows that reordering costs no minutes. Exceptions: no compound that day, or a user override |
| Compound at maintenance: may arms go first automatically? (01 R2) | No. It needs the same explicit override |
| Which compound opens? | One for a focus muscle, if the day has one. Otherwise the most demanding, then the one with more sets. Exception: a triceps lift such as a dip does not precede a chest press unless the user chooses it |
| Leg press or Romanian deadlift first? | Either passes. I use the deadlift first for technique reasons. No evidence settles it, so do not test for it |
| What is a hard conflict? | Curls before a row, pulldown or pull-up. Triceps isolation before a press. Leg curls or glute isolation before a hinge. Leg extensions before a squat or leg press. Flies before a chest press. **Grip and trunk only break ties** |
| Is the day-before rule a constraint? | No. It breaks ties and adds a note. See Soares below |
| Must C differ from B? (03 WD-01 vs 08 check 7) | 08 is right. An unchanged plan passes if it gives a reason |
| Overlap counting | Adopt 05: direct sets and overlapping sets shown separately, never converted. Its ratio table, including "0.22 of a curl set", should not reach product code or copy |
| Does excluding barbell bench exclude similar lifts? (03 vs 04) | Only the named exercise. Ask once about similar ones |
| Workload questions: focus muscles only? (06) | No. Offer them for every trained muscle, or a balanced plan could never adapt its sets |
| Sessions needed after a reorder | Two valid sessions in the new order. The first is sample one, not a separate extra session |
| The 60-hour rule for set offers (06) | Do not ship it. All of A's gaps are 72 or 96 hours, so A could never qualify |

## 4. The eight programs

All sets are 2 RIR. Rep ranges come from the library. Minutes are V1 estimates that include rest. Unlisted days are rest days. These are review examples, **not templates to hard-code**.

### A · Balanced: keep V1's week

V1 is already compound-first here. Report 03 redesigns it with the same 66 sets and no fault to fix, while moving more work into the upper days.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 3 × 6–10<br>2. Lat Pulldown 3 × 10–15<br>3. Barbell Row 2 × 8–12<br>4. Pec Deck 2 × 12–20<br>5. Cable Curl 4 × 10–15 | 14 | 46 / 60 | 54 |
| **Tue** | 1. Back Squat 4 × 6–10<br>2. Seated Leg Curl 3 × 10–15<br>3. Dumbbell Lateral Raise 4 × 12–20<br>4. Triceps Pushdown 4 × 10–15<br>5. Standing Calf Raise 4 × 10–15 | 19 | 52 / 60 | 60 |
| **Thu** | 1. Incline Dumbbell Press 3 × 8–12<br>2. Seated Cable Row 3 × 10–15<br>3. Pull-Up 2 × 6–12<br>4. Cable Fly 2 × 12–20<br>5. Incline Dumbbell Curl 4 × 10–15 | 14 | 46 / 60 | 54 |
| **Fri** | 1. Leg Press 4 × 10–15<br>2. Romanian Deadlift 3 × 8–12<br>3. Machine Lateral Raise 4 × 12–20<br>4. Overhead Cable Triceps Extension 4 × 12–20<br>5. Seated Calf Raise 4 × 12–20 | 19 | 55 / 60 | 63 (over by 3) |

**Direct:** chest 10, back 10, biceps 8, quads 8, hamstrings 6, side delts 8, triceps 8, calves 8 = **66 sets, 199 min**.

**Overlap:** 10 pulling sets for biceps, 6 pressing sets for triceps. **Gaps:** 72 and 96 hours for every muscle.

### B · Biceps focus: 57 sets, curls on leg days

**Report 03:** good placement, wrong dose. This keeps its curl days and V1's workload.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 4 × 6–10<br>2. Lat Pulldown 4 × 10–15<br>3. Triceps Pushdown 3 × 10–15<br>4. Dumbbell Lateral Raise 3 × 12–20 | 14 | 45 / 60 | 52 |
| **Tue** | 1. Back Squat 3 × 6–10<br>2. Cable Curl 3 × 10–15<br>3. Seated Leg Curl 2 × 10–15<br>4. Incline Dumbbell Curl 3 × 10–15<br>5. Standing Calf Raise 3 × 10–15 | 14 | 41 / 60 | 49 |
| **Thu** | 1. Seated Cable Row 4 × 10–15<br>2. Incline Dumbbell Press 4 × 8–12<br>3. Overhead Cable Triceps Extension 3 × 12–20<br>4. Machine Lateral Raise 3 × 12–20 | 14 | 45 / 60 | 52 |
| **Fri** | 1. Romanian Deadlift 3 × 8–12<br>2. Leg Press 3 × 10–15<br>3. Preacher Curl 3 × 10–15<br>4. Dumbbell Curl 3 × 8–15<br>5. Seated Calf Raise 3 × 12–20 | 15 | 46 / 60 | 54 |

**Direct:** chest 8, back 8, triceps 6, side delts 6, quads 6, biceps 12, hamstrings 5, calves 6 = **57 sets, 177 min**.

**Overlap:** 8 pulling, 8 pressing. **Gaps:** 72 and 96 hours. **V1 comparison:** same direct sets for every muscle, 177 vs 176 minutes, longest day 46 vs 50. Dumbbell curls replace some cable, incline and preacher sets.

- **Gain:** curls come second on Tuesday and never follow pulling on the same day.
- **Cost:** curls fall the day after pulls, so biceps work on four days.
- **Simplest alternative:** keep V1's days and move the compound first. Monday is bench 4 → pulldown 4 → cable curl 4. Tuesday starts squat 3 → incline curl 4. Thursday is incline press 4 → row 4 → preacher curl 4. Friday is unchanged. Minutes stay 40/50/40/46.
- **Middle option:** report 09's Tuesday and Thursday curls use biceps on three days.

**Answer to report 03's question:** four arm days are acceptable, not proven better. Switch if curls start weak or elbows complain.

### C · Biceps focus on four consecutive days

**Report 03:** the switch to upper-day curls is reasonable. The 5 and 7 split "for the long break" has no support, and curls wait behind every compound plus a fly or pec deck.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 4 × 6–10<br>2. Lat Pulldown 4 × 10–15<br>3. Cable Curl 4 × 10–15<br>4. Triceps Pushdown 3 × 10–15<br>5. Incline Dumbbell Curl 2 × 10–15 | 17 | 52 / 60 | 60 |
| **Tue** | 1. Back Squat 3 × 6–10<br>2. Seated Leg Curl 2 × 10–15<br>3. Dumbbell Lateral Raise 3 × 12–20<br>4. Standing Calf Raise 3 × 10–15 | 11 | 34 / 60 | 41 |
| **Wed** | 1. Seated Cable Row 4 × 10–15<br>2. Incline Dumbbell Press 4 × 8–12<br>3. Preacher Curl 4 × 10–15<br>4. Overhead Cable Triceps Extension 3 × 12–20<br>5. Incline Dumbbell Curl 2 × 10–15 | 17 | 52 / 60 | 60 |
| **Thu** | 1. Leg Press 3 × 10–15<br>2. Romanian Deadlift 3 × 8–12<br>3. Machine Lateral Raise 3 × 12–20<br>4. Seated Calf Raise 3 × 12–20 | 12 | 39 / 60 | 46 |

**Direct:** chest 8, back 8, biceps 12, triceps 6, quads 6, hamstrings 5, side delts 6, calves 6 = **57 sets, 177 min**.

**Overlap:** 8 pulling, 8 pressing. **Gaps:** 48 and 120 hours for every muscle, with no direct work on consecutive days. **Cost:** six curl sets follow four pulls each upper day. If late sets collapse, spread them out again.

### D · Biceps and triceps focus

**Report 03:** good idea, but 74 sets and up to 56 minutes. **Report 01:** its version puts 8 arm sets on Thursday and 8 more on Friday, so I would not use it.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 4 × 6–10<br>2. Lat Pulldown 4 × 10–15<br>3. Dumbbell Lateral Raise 3 × 12–20<br>4. Standing Calf Raise 3 × 10–15 | 14 | 45 / 60 | 52 |
| **Tue** | 1. Back Squat 3 × 6–10<br>2. Cable Curl 3 × 10–15<br>3. Triceps Pushdown 3 × 10–15<br>4. Incline Dumbbell Curl 3 × 10–15<br>5. Overhead Cable Triceps Extension 3 × 12–20<br>6. Seated Leg Curl 2 × 10–15 | 17 | 48 / 60 | 57 |
| **Thu** | 1. Seated Cable Row 4 × 10–15<br>2. Incline Dumbbell Press 4 × 8–12<br>3. Machine Lateral Raise 3 × 12–20<br>4. Seated Calf Raise 3 × 12–20 | 14 | 45 / 60 | 52 |
| **Fri** | 1. Romanian Deadlift 3 × 8–12<br>2. Leg Press 3 × 10–15<br>3. Preacher Curl 3 × 10–15<br>4. EZ-Bar Skullcrusher 3 × 8–12<br>5. Dumbbell Curl 3 × 8–15<br>6. Dumbbell Overhead Triceps Extension 3 × 10–15 | 18 | 53 / 60 | 62 (over by 2) |

**Direct:** chest 8, back 8, side delts 6, calves 6, quads 6, biceps 12, triceps 12, hamstrings 5 = **63 sets, 191 min**.

**Overlap:** 8 pulling, 8 pressing. **Gaps:** 72 and 96 hours. **Cost:** arms work on four days, and Friday is slightly tight. **Arm-first is legitimate if chosen.** RP's own arm plan opens each arm day that way, is written for intermediates, and holds other muscles at maintenance.

### E · Beginner, two 35-minute days, no bench or bar

**Status: needs an answer.** Report 03 correctly says back cannot be trained with the current library. Its week relies only on hamstring walkouts, which cannot be loaded, although a dumbbell hinge is available.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Tue** | 1. Goblet Squat 3 × 8–15<br>2. Dumbbell Floor Press 2 × 8–12<br>3. Dumbbell Romanian Deadlift 2 × 8–12<br>4. Dumbbell Curl 2 × 8–15 | 9 | 34 / 35 | 41 (over by 6) |
| **Sat** | 1. Goblet Squat 3 × 8–15<br>2. Push-Up 2 × 8–20<br>3. Hamstring Walkout 2 × 8–15<br>4. Dumbbell Curl 2 × 8–15 | 9 | 32 / 35 | 39 (over by 4) |

**Direct:** quads 6, chest 4, hamstrings 4, biceps 4 = **18 sets, 66 min**.

**Untrained:** back, side delts, triceps and calves get no direct work. Name each one. If the user confirms a stable support for rows, use this instead:

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Tue** | 1. Goblet Squat 2 × 8–15<br>2. One-Arm Dumbbell Row 2 × 8–12 per side<br>3. Dumbbell Floor Press 2 × 8–12<br>4. Dumbbell Romanian Deadlift 2 × 8–12 | 8 | 35 / 35 | 42 (over by 7) |
| **Sat** | 1. Goblet Squat 2 × 8–15<br>2. One-Arm Dumbbell Row 2 × 8–12 per side<br>3. Push-Up 2 × 8–20<br>4. Hamstring Walkout 2 × 8–15 | 8 | 33 / 35 | 40 (over by 5) |

**Direct:** quads 4, back 4, chest 4, hamstrings 4 = **16 sets, 68 min**.

- Tuesday has no spare minutes, so mark it tight.
- Four sets each covers **four** muscles. Do not describe it as meeting a minimum for "every muscle".
- Keep the profile's 2 RIR. Starting at 3 RIR is sensible coaching, but ask first.
- Adding `db-bent-over-row` is the best library fix. It needs its own ID and timing.

### F · Chest focus, cutting, three 45-minute days

**Use V1's work and change only Friday's order.** V1 opens Friday with pec deck.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Incline Dumbbell Press 4 × 8–12<br>2. Lat Pulldown 3 × 10–15<br>3. Dumbbell Lateral Raise 2 × 12–20<br>4. Cable Curl 3 × 10–15<br>5. Triceps Pushdown 2 × 10–15 | 14 | 45 / 45 | 53 (over by 8) |
| **Wed** | 1. Back Squat 3 × 6–10<br>2. Seated Leg Curl 3 × 10–15<br>3. Machine Lateral Raise 4 × 12–20<br>4. Incline Dumbbell Curl 2 × 10–15<br>5. Standing Calf Raise 4 × 10–15 | 16 | 45 / 45 | 53 (over by 8) |
| **Fri** | 1. Romanian Deadlift 2 × 8–12<br>2. Pec Deck 4 × 12–20<br>3. Seated Cable Row 3 × 10–15<br>4. Leg Press 2 × 10–15<br>5. Overhead Cable Triceps Extension 3 × 12–20 | 14 | 45 / 45 | 53 (over by 8) |

**Direct:** chest 8, back 6, side delts 6, biceps 5, triceps 5, quads 5, hamstrings 5, calves 4 = **44 sets, 135 min**.

**Overlap:** 6 pulling, 4 pressing. **Short of starting sets:** back 6 of 8, quads 5 of 6, biceps 5 of 6, triceps 5 of 6, calves 4 of 6. Chest stays at 8, and barbell bench is absent.

- **Gain:** compound first, focus second, hinge kept, same 135 minutes.
- **Cost:** no slack. To create some, offer to drop Monday's pushdowns, which takes that day to 40 minutes and triceps to 3 direct sets.

### G · Side delt and biceps focus, five unequal days

**Report 03's sets and days are sound.** Only the order changes. Prefer it to report 02's version, which has a 35-of-35-minute Tuesday and curls the day before rows.

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Barbell Bench Press 4 × 6–10<br>2. Dumbbell Lateral Raise 5 × 12–20<br>3. Lat Pulldown 4 × 10–15<br>4. Cable Curl 4 × 10–15<br>5. Pec Deck 2 × 12–20 | 19 | 56 / 60 | 64 (over by 4) |
| **Tue** | 1. Back Squat 4 × 6–10<br>2. Seated Leg Curl 3 × 10–15<br>3. Standing Calf Raise 3 × 10–15 | 10 | 32 / 35 | 38 (over by 3) |
| **Thu** | 1. Seated Cable Row 3 × 10–15<br>2. Incline Dumbbell Press 3 × 8–12<br>3. Machine Lateral Raise 3 × 12–20<br>4. Lat Pulldown 2 × 10–15<br>5. Incline Dumbbell Curl 4 × 10–15<br>6. Triceps Pushdown 4 × 10–15 | 19 | 57 / 60 | 66 (over by 6) |
| **Fri** | 1. Romanian Deadlift 3 × 8–12<br>2. Leg Press 3 × 10–15<br>3. Seated Calf Raise 4 × 12–20 | 10 | 34 / 45 | 40 |
| **Sat** | 1. Machine Lateral Raise 6 × 12–20<br>2. Preacher Curl 6 × 10–15<br>3. Overhead Cable Triceps Extension 3 × 12–20 | 15 | 38 / 40 | 44 (over by 4) |

**Direct:** chest 9, side delts 14, back 9, biceps 14, quads 7, hamstrings 6, calves 7, triceps 7 = **73 sets, 217 min**.

**Overlap:** 9 pulling, 7 pressing. **Gaps for focus muscles:** 72, 48 and 48 hours, including Saturday to Monday. **Reduced:** other muscles are at 80%. Say so.

- Saturday has no compound. Explain that it is a short focus day.
- Raises follow the incline press on Thursday because both may use the front delts.
- **Chosen exception:** move only the raises first on Thursday. Raise 3 → row 3 → incline press 3 → pulldown 2 → incline curl 4 → pushdown 4. Still 19 sets and 57 minutes. Curls stay behind both pulls.

### H · Two 20-minute cable days, quads and chest focus

**Status: needs a choice, with nothing preselected.** Quads cannot be trained with this equipment and library. First confirm two pulleys. With one, the chest work below is impossible too.

| Option | Each day | Result |
|---|---|---|
| **Allow bodyweight** (closest to the request) | Bodyweight squat 2 → cable fly 3 | 19 min. Quads 4 of 12, chest 6 of 15. Squats may be too easy to load |
| **Chest only** | Cable fly 6 | 18 min. Chest 12 of 15. Quads and everything else 0 |
| **Chest and back** | Compound 2 → cable fly 3 | Shown below. Chest 6 of 15, back 4 of 8, quads 0 |

Mon/Thu is an assumed schedule:

| Day | Lifts in order: sets × reps | Sets | Est. min / limit | Slow-day est. |
|---|---|---:|---:|---:|
| **Mon** | 1. Lat Pulldown 2 × 10–15<br>2. Cable Fly 3 × 12–20 | 5 | 19 / 20 | 24 (over by 4) |
| **Thu** | 1. Seated Cable Row 2 × 10–15<br>2. Cable Fly 3 × 12–20 | 5 | 19 / 20 | 24 (over by 4) |

**Direct:** back 4, chest 6 = **10 sets, 38 min**.

Never call any of these a "Chest + quads focus" unless quads receive work.

## 5. Source check

| Claim | What I found | Access |
|---|---|---|
| Order changes strength, not clearly growth ([Nunes 2021](https://pubmed.ncbi.nlm.nih.gov/32077380/)) | **Supported.** Compound strength 0.32, isolation strength −0.58, growth 0.03 (p = 0.862) | Abstract |
| Triceps first may cost chest growth ([Brandão 2020](https://pubmed.ncbi.nlm.nih.gov/32149887/)) | **Too weak to use.** Both orders grew the chest more than triceps work alone. The abstract reports no difference between the two orders. I could not verify 02's 10.6% and 5.6% | Abstract |
| Curls reduce pulldown reps ([Vilaça-Alves 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC4234755/)) | **Supported as a short-term effect.** The curls were 3 × 10 at 70% of max with 90 seconds' rest. 02's "to exhaustion" is too strong, and I did not recheck its percentages | Full-text sections |
| Curls the day before pulls are worse than the reverse ([Soares 2015](https://pubmed.ncbi.nlm.nih.gov/25807025/)) | **An extrapolation.** It measured elbow strength after 8 hard sets, not later rows or curls. Soreness after rows also lasted until about 72 hours, which 03 omits | Abstract |
| Half-credit for indirect sets ([Pelland 2026](https://pubmed.ncbi.nlm.nih.gov/41343037/), [Remmert 2026](https://pubmed.ncbi.nlm.nih.gov/43155272/)) | **Supported as a group model only.** Remmert says 0.5 "is not empirically derived" | Abstracts |
| Split and full-body are similar at equal volume ([Ramos-Campo 2024](https://pubmed.ncbi.nlm.nih.gov/38595233/)) | **Supported.** It does not favour any layout here | Abstract |
| Four weekly sets as a floor ([Iversen 2021](https://pubmed.ncbi.nlm.nih.gov/34125411/)) | **Real recommendation, narrative review.** It is time-saving advice, not a threshold for rejecting plans | Abstract |
| RP: compounds first for most intermediates ([Help Center](https://help.rpstrength.com/hc/en-us/articles/43549578923415-Exercise-Order)) | **Supported,** with isolation-first described for more advanced lifters | Text through the public API. Video not reviewed |
| RP: priority first "without exception" ([split article](https://rpstrength.com/blogs/video-guides/how-to-build-a-training-split-that-actually-works)) | **Quote is accurate** and conflicts with the Help page | Page text |
| RP publishes arm-first plans ([arm plan](https://rpstrength.com/blogs/video-guides/the-ultimate-arm-growth-specialization-program)) | **Supported.** It is aimed at intermediates, so arm-first is not only for advanced lifters | Page text |

"RP-inspired" is fair for priorities, user control and feedback. Do not claim to reproduce RP's planner. Its layout and ordering logic is not documented in the pages reviewed.

## 6. Rules and tests to soften

| Item | Problem | Replace with |
|---|---|---|
| 02 SQ-02 | Requires one exact order | No hard conflict, and a compound opens |
| 02 R1 | Makes any shared grip or trunk demand a ban | The short conflict list in section 3 |
| 03 WD-01 | Requires C to differ from B | A change or a stated reason |
| 03 WD-02 | Requires biceps +4 with no other muscle reduced | The chosen dose policy is applied and shown |
| 03 WD-03 | Turns one small acute study into a pass/fail rule | A note when curls fall the day before pulling |
| 03 ranking row 8 | Penalises every extra exercise | Keep as a late tie-break. Two curl types can be sensible |
| 08 check 11 | Could push hinges into every plan | Disclosure only. Never add work automatically |

## 7. Acceptance checks

These are measurable and do not require one particular split.

| ID | Check | Pass |
|---|---|---|
| IR-01 | Report 08's 15,120 profiles, no override | 0 isolation openers on days containing a compound |
| IR-02 | Same matrix | 0 hard conflicts from section 3's list |
| IR-03 | Order-only change | Sets per exercise, days and minutes identical |
| IR-04 | Focus timing | Every focus exercise after the opener is either placed at its earliest conflict-free position or has a recorded reason |
| IR-05 | B and D at the default dose | 57 and 63 sets, with biceps at 12 in both and triceps at 12 in D |
| IR-06 | "Keep other muscles at full volume" selected | Added sets and minutes shown before approval |
| IR-07 | B on Mon/Tue/Thu/Fri vs Mon/Tue/Wed/Thu | Same weekly sets. Layout changes or a reason is shown |
| IR-08 | G's limits | 60/35/60/45/40 each respected, and Sat to Mon counted as 48 hours |
| IR-09 | E with no bench, bar or support | None of report 04's ten hidden-setup exercises. Back named as untrained |
| IR-10 | F | Compound opens Friday, chest 8, barbell bench absent, every shortfall listed |
| IR-11 | H | Quads 0 stated, no quad claim in the name, confirmation required |
| IR-12 | One extra minute per exercise exceeds the limit | Day marked tight. Sets unchanged |
| IR-13 | Override on, then off | Only the chosen exercise and day move, then the default returns |
| IR-14 | Curls and pulldown swap order | Both start a new comparison. Bench does not if it only changes position relative to curls |
| IR-15 | Manual order, live workout, history, old backup | Unchanged after update and regeneration |

IR-01, IR-02 and IR-04 can be passed by deleting focus work. Always check them together with IR-03 and IR-05.

**Tests cannot show** real session length, elbow comfort, pull performance or growth. For a field trial, use one block and record actual minutes, skipped focus sets, reps on the first pull and first curl, discomfort, and manual reorders. Do not compare reps across a reorder.

## 8. Recommended release order

1. **First:** compound opener, short conflict list, earliest safe focus slot, manual order lock, corrected "comes first" text and new-comparison handling.
2. **Next:** bench, bar, support and pulley questions, honest names for partial plans, and tight-day labels.
3. **Then:** real weekdays, per-day limits and a small set of explained layout choices.
4. **Later:** dose choice, recovery-gap rules and overlap-based set offers, after a personal trial.

## 9. Limits

Most studies were checked as abstracts. My conflict list, opener rules and choice of weeks are coaching judgments. I did not audit every citation in the reports, inspect the RP app or use personal data.
