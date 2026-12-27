# 05 · Direct and indirect workload

26 December 2026 · Research and proposed policy. No production code changed.

**Question:** When a bench press also trains triceps, or a row also trains biceps, how should Formline count it?

**Recommendation:** Keep direct sets as the only number that drives targets. Show overlapping work beside it as a plain count, with no conversion: `Biceps · 12 direct · 8 pulling sets also work it`. Do not store, total or act on a 0.5 weight. Overlap may add an explanation, hold an uncertain offer or break a tie. It may never fill a target, remove direct work or trigger a set change by itself.

The test for any overlap rule: **it must never reverse a decision at any weight from 0 to 1.** If the answer depends on whether a row is worth 0.3 or 0.7 of a curl, Formline does not know enough to automate it.

**Labels:** [Study] published research · [Product] vendor statement · [Code] inspected or run in this repo · [Calc] my arithmetic · [Policy] proposed Formline rule

## 1. What the evidence says

### Group-level dose-response

| Source | Finding | Read | Limits |
|---|---|---|---|
| [Pelland et al., 2026](https://pubmed.ncbi.nlm.nih.gov/41343037/), 67 studies, 2,058 people across all outcomes | Counting indirect sets as 0.5 fitted better than 0 or 1. For weekly volume and hypertrophy, 2×log Bayes factor was 10.29 against direct-only and 9.48 against counting them fully. Slope was +0.24% muscle size per extra fractional set (95% CrI 0.15 to 0.33) at a mean of 12.25 sets, with diminishing returns. | Published abstract. Statistics come from the [preprint full text](https://sportrxiv.org/index.php/server/preprint/view/460), so published values may differ. | The hypertrophy volume model used 35 studies and 1,032 people. Only three weights were compared. Fixed effects explained 22.3% of variance. Mean duration was about 10 weeks. The authors call the classification "not wholly objective". |
| [Remmert et al., 2026](https://pubmed.ncbi.nlm.nih.gov/43155272/), per-session volume | Fractional counting again fitted hypertrophy best. Extra sets stopped being likely to add a *detectable* benefit at about 11 fractional sets per session. | Abstract only | The authors say 0.5 "is not empirically derived" and another value could move the threshold. High-volume data are sparse. This is not a ceiling. |
| [Rosa et al., 2023](https://doi.org/10.1519/ssc.0000000000000720), 7 trials, 10 comparisons | Trivial average difference between single- and multi-joint exercise for whole limb muscles | Abstract only | Few trials. The authors note that regional differences may be hidden. |

Pelland supports "overlap matters on average, and probably less than direct work". It does not show that a row equals half a curl. The preprint names the uniform 0.5 as a limitation and calls for research into what changes it.

### Trials by movement

| Muscle | Trial | Result | Read |
|---|---|---|---|
| Biceps | [Mannarino et al., 2021](https://pubmed.ncbi.nlm.nih.gov/31268995/). 10 untrained men, one arm each, 8 weeks to failure | Elbow flexor thickness: curl +11.06%, supinated dumbbell row +5.16% (p = 0.009) | [Full text](https://paulogentil.com/pdf/Single-Joint%20Exercise%20Results%20in%20Higher%20Hypertrophy%20of%20Elbow%20Flexors%20Than%20Multijoint%20Exercise.pdf) |
| Biceps | [Gentil et al., 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4592763/). 29 untrained men, 10 weeks | Pronated wide pulldown +6.10%, barbell curl +5.83%, no group difference | Abstract, plus methods from the full text |
| Biceps | [Gentil et al., 2013](https://pubmed.ncbi.nlm.nih.gov/23537028/). 29 untrained men, 10 weeks | Pulldown and bench +6.5%. The same plus arm isolation +7.04%. No group difference | Abstract only |
| Arms | [de França et al., 2015](https://pubmed.ncbi.nlm.nih.gov/26244600/). 20 trained men, 8 weeks | Arm muscle circumference +1.33% without isolation, +3.17% with it, not significantly different | Abstract only. Circumference is a coarse measure. |
| Triceps | [Brandão et al., 2020](https://pubmed.ncbi.nlm.nih.gov/32149887/). 43 young men, four groups | Long head grew more with triceps extensions, alone or combined, than with bench alone. Lateral head grew more in every bench group than with extensions alone. Whole-triceps growth was not significant for bench alone, but groups did not differ. | Abstract only, no effect sizes given |
| Triceps | [Ogasawara et al., 2012](https://pubmed.ncbi.nlm.nih.gov/24265879/). 7 untrained men, bench 3×/week for 24 weeks | Thickness rose from week 1 in the chest and week 5 in the triceps. Biceps did not change. | Abstract only, no control group mentioned |
| Quads, glutes | [Kinoshita et al., 2026](https://pubmed.ncbi.nlm.nih.gov/41630124/). 17 untrained adults, one leg each, MRI, 12 weeks | Whole quads: extension +7.1%, leg press +4.9%, no significant difference. Rectus femoris: +13.2% vs +1.1%. Only leg press grew gluteus maximus (+15.4%) and adductor magnus (+6.2%). | Abstract only |
| Quads | [Kassiano et al., 2026](https://pubmed.ncbi.nlm.nih.gov/41379528/). 63 untrained women, 8 weeks | Rectus femoris grew more with extension at all three sites (for example, middle +12.3% vs +5.7%). Distal vastus lateralis grew more with Smith squat (+18.2% vs +11.2%). | Abstract only |
| Legs | [Kubo et al., 2019](https://pubmed.ncbi.nlm.nih.gov/31230110/). 17 men, squats for 10 weeks, MRI | Full squats: knee extensors +4.9%, adductors +6.2%, gluteus maximus +6.7%. Rectus femoris and hamstrings did not change. | Abstract only |
| Glutes, quads | [Plotkin et al., 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10593473/). 34 untrained, squat vs hip thrust, 9 weeks, MRI | Similar glute growth. Squat added more quads (+3.6 cm², 95% CI 0.7 to 6.4) and adductors (+2.5 cm², 1.2 to 3.9). Little hamstring growth in either group. | Abstract, plus protocol from the full text. A [2026 correction](https://doi.org/10.3389/fphys.2026.1987823) covers funding and conflict disclosures. |

Two trials from the Barbalho group, in [untrained men](https://pubmed.ncbi.nlm.nih.gov/30662699/) and [trained women](https://pubmed.ncbi.nlm.nih.gov/32252103/), also address this question. I gave them no weight. Other papers by that lead author were [retracted over data concerns](https://retractionwatch.com/2021/12/17/exercise-researcher-earns-more-retractions-as-investigations-mount/). I did not find a retraction of these two.

### Why one coefficient is false precision

These are ratios of reported group mean percentage changes at matched sets. They are **not** estimates of how many isolation sets a compound replaces. [Calc]

| Comparison | Ratio |
|---|---:|
| Leg press vs extension, rectus femoris (Kinoshita) | 0.08 |
| Squat vs extension, rectus femoris, middle site (Kassiano) | 0.46 |
| Dumbbell row vs curl (Mannarino) | 0.47 |
| Leg press vs extension, whole quads (Kinoshita) | 0.69 |
| Pulldown vs curl (Gentil 2015) | 1.05 |
| Squat vs extension, distal vastus lateralis (Kassiano) | 1.62 |

These ratios are illustrative, not weights to use. They ignore uncertainty, and growth is not proportional to sets. Under a pure square-root curve, Mannarino's 0.47 growth ratio would mean a row set was worth about 0.22 of a curl set, not half. The two pulling trials also disagree with each other. The answer varies by exercise, muscle region, grip and measurement.

### Group averages are not personal forecasts

- Pelland describes average differences between studied programs. The preprint says individual application depends on many factors and calls for studies of individual responses.
- A [2026 conference summary](https://pubmed.ncbi.nlm.nih.gov/42172438/) (abstract) says true individual differences remain hard to separate from random variation.
- Trial participants were mostly young, often untrained, and in several trials trained to failure. Formline starts at 2 RIR. In a compound, the overlapping muscle's own reserve is unknown.
- **Formline must not say** "worth 4 triceps sets", "you will grow X%" or "you have reached your maximum".

## 2. Separate ledger or fractional total?

| | Separate ledger (recommended) | Fractional total |
|---|---|---|
| Example | 12 direct · 8 overlapping | 16 sets |
| Matches existing targets | Yes. V1 starter values are direct sets. | No. Every target would need redefining. |
| Traceable | Each number maps to logged sets | Hides an assumption inside a total |
| Fit to group data | Does not claim one | Best of the three weights tested |
| Main risk | The user must interpret two numbers | A guess looks measured and starts driving decisions |
| Good use | Planning, explanations, history | Offline sensitivity checks |

RP takes a similar line. It counts sets where the muscle is the prime mover or isolated, and says its landmarks [already factor in indirect pressing volume](https://rpstrength.com/blogs/articles/training-volume-landmarks-muscle-growth) [Product]. Subtracting overlap from targets like those would count it twice.

## 3. Sensitivity on actual V1 plans

**Method.** I ran the current `generatePlan()` in memory for the [brief's profiles](00-brief.md), without changing any state. Overlap here means chest presses for triceps, and rows, pulldowns and pull-ups for biceps. C uses B's profile because V1 has no weekday input.

### Weekly totals

Columns 0 to 1 are direct sets plus overlap at that weight. [Code, Calc]

| Case | Muscle | V1 target | Direct | Overlap | 0 | 0.25 | 0.5 | 0.75 | 1 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A balanced | Biceps | 8 | 8 | 10 | 8 | 10.5 | 13 | 15.5 | 18 |
| A | Triceps | 8 | 8 | 6 | 8 | 9.5 | 11 | 12.5 | 14 |
| B, C biceps focus | Biceps | 12 | 12 | 8 | 12 | 14 | 16 | 18 | 20 |
| B, C | Triceps | 6 | 6 | 8 | 6 | 8 | 10 | 12 | 14 |
| D arm focus | Biceps | 12 | 12 | 8 | 12 | 14 | 16 | 18 | 20 |
| D | Triceps | 12 | 12 | 8 | 12 | 14 | 16 | 18 | 20 |
| F chest focus, cut | Biceps | 6 | 5 | 6 | 5 | 6.5 | 8 | 9.5 | 11 |
| F | Triceps | 6 | 5 | 4 | 5 | 6 | 7 | 8 | 9 |

1. **The size of a "focus" depends on the counting method.** From A to B, biceps rises 50% in direct sets, 23% at 0.5 and 11% at full credit, because B also drops two pulling sets. The direction holds at every weight. The size does not.
2. **B's cost to triceps is ambiguous.** Direct sets fall from 8 to 6 while presses rise from 6 to 8. The total falls at every weight below 1 and ties at 1. Say "2 fewer direct, 2 more pressing", not "maintained".
3. **F's shortfall can be argued away.** V1 correctly reports biceps and triceps at 5 of 6. At 0.25, both appear to reach 6. The app should still say 5 of 6 direct and list the overlap.

### What subtracting overlap would do

Direct sets left if overlap were credited against the V1 target: [Calc]

| Case | Muscle | 0 | 0.25 | 0.5 | 0.75 | 1 |
|---|---|---:|---:|---:|---:|---:|
| A | Biceps | 8 | 5.5 | 3 | 0.5 | 0 |
| A | Triceps | 8 | 6.5 | 5 | 3.5 | 2 |
| B | Biceps | 12 | 10 | 8 | 6 | 4 |
| B | Triceps | 6 | 4 | 2 | 0 | 0 |
| D | Biceps or triceps | 12 | 10 | 8 | 6 | 4 |
| F | Biceps | 6 | 4.5 | 3 | 1.5 | 0 |
| F | Triceps | 6 | 5 | 4 | 3 | 2 |

In A, an unmeasured setting alone moves curls from eight sets to none. **Reject automatic subtraction.**

### Repeated days

Each cell is direct + overlapping sets.

| Case | Muscle | Day 1 | Day 2 | Day 3 | Day 4 | What V1's direct count misses |
|---|---|---|---|---|---|---|
| A Mon/Tue/Thu/Fri | Biceps | 4+5 | 0 | 4+5 | 0 | Nothing about spacing |
| A | Triceps | 0+3 | 4+0 | 0+3 | 4+0 | Two direct days, but some triceps work every day |
| B Mon/Tue/Thu/Fri | Biceps | 4+4 | 4+0 | 4+4 | 0 | Mon–Tue holds 8 direct + 4 overlapping |
| C Mon/Tue/Wed/Thu | Biceps | 4+4 | 4+0 | 4+4 | 0 | Three days running, then four without |
| D Mon/Tue/Thu/Fri | Biceps | 4+0 | 4+4 | 4+0 | 0+4 | Work on all four days |
| D | Triceps | 4+4 | 4+0 | 0+4 | 4+0 | Work on all four days |
| F Mon/Wed/Fri | Biceps | 3+3 | 2+0 | 0+3 | – | Work on every day |
| F | Triceps | 2+4 | 0 | 3+0 | – | One pressing day, because day 3 uses pec deck |

- **C cannot be told apart from B.** V1 returns the same plan. The weekly ledger is also identical, so totals cannot reveal compressed recovery time. The view needs dates.
- **Repeated days are information, not an error.** Pelland found frequency's effect on hypertrophy compatible with negligible. Daily triceps work in A is not evidence of harm or benefit.
- **No case gets near 11 fractional sets for arms in one session.** The highest arm value in A, B, D or F is 6.5, for A's biceps. The threshold gives no reason to change these plans.
- **A pass is not a week.** Trained on seven consecutive days, D's queue could contain 24 direct biceps sets, although one pass contains 12. Show logged work from the last seven days separately.

### What V1 set offers currently do

I ran case B through V1's session and offer functions with synthetic logs. [Code]

| Scenario | V1 result | Problem |
|---|---|---|
| Curls complete, easy and recovered early, pulling complete | Offers curls 4 → 5 | None by itself |
| Same curls, but **all back work skipped in passes 2 and 3** | The same offer | Easy recovery may reflect the missing pulling |
| Chest easy, others ordinary | Offers bench 4 → 5, 43 min | Triceps overlap also rises from 8 to 9, unmentioned |

## 4. Proposed rules

All of these are [Policy].

### Counting

**W1. One direct muscle per set.** Each working set counts once, for its library muscle. The same set may appear as overlap for other muscles, never as both for one muscle. Muscle rows are not added together, and the plan total counts each set once.

**W2. Overlap is a yes/no label.** Use a small reviewed map with a confidence note. Leave unclear cases out.

| Movement | Overlap label | Basis |
|---|---|---|
| Chest presses, push-up | Triceps, front delts | Triceps: trials above. Front delts: Pelland's classification only. |
| Shoulder presses | Triceps | Pelland's classification |
| Rows, pulldowns, pull-up | Biceps | Trials above. Grip and exercise matter. |
| Squats, leg press | Glutes | Kubo, Kinoshita, Plotkin |
| Rows for rear delts, Romanian deadlift for glutes | Provisional | Plausible anatomy. I did not verify growth trials. |
| Squats, leg press for hamstrings | **None** | Kubo and Plotkin found little or no growth |
| Flyes, pec deck, pullovers, leg extension, leg curl | **None** | Add only after review |

Squats and leg press stay direct for quads. Add an exercise note that leg extension appears to train the rectus femoris better. Do not create a separate rectus femoris target.

**W3. Unilateral work.** One completed left and right pair is one direct set and one overlapping set. Time counts both sides. In B, swapping four seated cable row sets for four dumbbell row pairs keeps back at 4 and biceps overlap at 4, and adds 4 minutes (40 → 44).

**W4. Partial and skipped sets.** Only completed working sets enter the completed ledger. Show one-sided or partial sets as "partial", never as 0.5, which would look like a fractional weight. A skipped compound removes its overlap from completed work but not from the plan.

### Planning

**W5. Overlap never fills a target.** F stays "5 of 6 direct". Overlap appears next to it.

**W6. No automatic subtraction.** Never remove curls because rows exist. If the user wants less arm work, show the exact sets and let them choose.

**W7. "No direct work" means zero direct sets.** It does not mean zero training. In A, glutes are off but 11 squat, leg press and Romanian deadlift sets are labelled as overlap. Show "No direct work · 11 sets also work it", with no warning and no minimum. To avoid loading an area, the user should exclude the movement.

**W8. Recent sets need a definition.** Ask for "sets where this was the main muscle". Otherwise a user may enter presses under triceps, and Formline would count them again as overlap.

**W9. Use overlap in spacing notes only.** When direct work follows overlap on consecutive calendar days, show both counts. Do not score it as a fault. It may break a tie between layouts that are otherwise equal.

### Cuts and time pressure

**W10. A calorie deficit does not change the ledger.** Keep recent tolerated direct work and leave additions off by default. Do not use overlap to justify silent cuts or to compensate for them.

**W11. Show the full cost of a trim.** In F's 45-minute upper day, removing two pushdown sets saves 5 minutes and takes triceps from 5 to 3 direct, with 4 overlapping sets left. Removing two incline press sets saves 6 minutes but costs the focus muscle 2 direct sets and triceps 2 overlapping sets. Respect priorities first. Between equal priorities, prefer trimming a muscle that keeps some overlap.

### Offers and edits

**W12. Hold an addition when overlap changed.** Offer a direct set for a muscle only if its planned overlapping sets were also completed and unchanged in the evidence pass. Otherwise explain: "Pulldowns were skipped, so we can't tell how your biceps handle the full plan."

**W13. State side effects before approval.** "Bench 4 → 5. Chest +1 direct. Also works triceps and front delts." Hold the offer if an overlapped muscle has unresolved discomfort. If it has been repeatedly sore, look for a suitable chest slot without that overlap, or hold.

**W14. One change at a time.** After a compound addition is accepted, do not also add direct sets for its overlapped muscles in that pass. This keeps the next recovery answer interpretable.

**W15. Reductions stay explicit.** Overlap alone never triggers a reduction. When the existing recovery rule does, offer the direct set first and mention relevant compounds. Never cut a compound for its secondary muscle without the user choosing it.

**W16. Swaps and removals.** Show both ledgers before and after. In A, replacing Monday's bench with a cable fly keeps chest at 10 direct and lowers triceps overlap from 6 to 3. Direct triceps work does not change automatically.

### History

**W17. Logs are permanent, overlap is derived.** Never write overlap or weighted totals into past sessions. Calculate them from logged sets and a versioned map, and pin the map version for the current block. A new map may relabel a historical view, but it must not change logs, reopen offers or alter a live workout. Older backups use the first map version.

**W18. Keep views separate.** Show planned pass, completed pass and last seven days as different figures. Label deload work and exclude it from offer evidence.

### Suggested wording

> **Biceps · 12 direct sets**
> 8 pulling sets also work your biceps. We show them separately because their effect varies by exercise and person.

Avoid "effective sets", "volume score", decimals and progress rings for overlap.

## 5. Counterexamples and trade-offs

| Rule | Where it could be wrong | Response |
|---|---|---|
| W5, W6 | A time-limited user may do well with compounds alone. Three of the trials above found no significant advantage from isolation or from adding it. | Offer "no direct arm work" as an explicit choice |
| W2 yes/no label | A supinated row and a wide pulldown probably differ for biceps | Accept the lost detail. Do not invent finer weights. |
| W11 tie-break | A user may care more about triceps than calves at the same priority | The user can choose another trim |
| W12 | Someone who always skips rows would never receive a biceps offer | After two such passes, ask whether to remove the rows, then reassess the new plan |
| W14 | Chest and triceps may both tolerate more | It delays one addition by a pass. Manual edits stay available. |

## 6. Acceptance cases

| ID | Setup | Expected |
|---|---|---|
| WL-01 | V1 plan A | Biceps 8 direct, 10 overlap. Triceps 8 and 6. Plan total stays 66 sets. |
| WL-02 | V1 plan D | Biceps and triceps each 12 direct, 8 overlap. No decimals shown. |
| WL-03 | V1 plan F | Biceps and triceps still 5 of 6 direct, with 6 and 4 overlap |
| WL-04 | Run overlap decisions at weights 0, 0.25, 0.5, 0.75 and 1 | Same targets, holds and offers. The trim tie-break may be neutral at 0 but never reverses. |
| WL-05 | Glutes off in A | 0 direct, 11 overlap (8 if provisional labels are hidden), no shortfall warning |
| WL-06 | Four completed dumbbell row pairs | Back 4 direct, biceps 4 overlap, both sides timed |
| WL-07 | One side of a pair missing | One partial. Not 0.5 and not complete. |
| WL-08 | Case B, curls easy, back work skipped | No biceps addition, reason shown. V1 currently fails this. |
| WL-09 | Case B, chest addition available | Triceps and front-delt overlap shown before approval |
| WL-10 | That chest addition is accepted | No triceps or front-delt addition in the same pass |
| WL-11 | A, Monday bench swapped for a cable fly | Triceps overlap 6 → 3, direct stays 8, no automatic change |
| WL-12 | Same plan on B and C calendars | Same weekly ledger, different consecutive-day notes |
| WL-13 | D completed on seven consecutive days | Pass and seven-day totals shown separately |
| WL-14 | Map version changes mid-block | Logs, resolved offers and the active session are unchanged |
| WL-15 | Old backup restored | Loads without new fields. Export and restore preserve results. |

**Tests can verify** counting, consistency, explanations and stable history. **They cannot verify** the map's biological accuracy or better growth. A field trial can check whether the two counts are understood, how often W12 holds an offer, and whether users find those holds reasonable.

## 7. Open questions

- **Rear delts, front delts, glutes from hinges and traps** have weaker support here than arms or squat patterns. Review those labels with the [exercise metadata work](00-brief.md#assignments).
- **Effort is a major gap.** No source here gives the overlapping muscle's reserve during a compound stopped at 2 RIR.
- **The review was targeted, not systematic.** Follow-up: the [university-hosted abstract of Leitão et al., 2025](https://ro.ecu.edu.au/ecuworks2022-2026/6832/) reports an eight-week within-person comparison in nine untrained men. Proximal elbow flexor thickness rose 5% in both arms; distal changes were 11% for dumbbell curls and 1% for dumbbell rows. These are descriptive results, not a per-set conversion. The abstract's p = 0.024 refers to immediate swelling in a different experiment, not the eight-week outcome.
- **Next check:** read the published Pelland and Remmert papers and their open data. Refitting several weights would show how sharply the data favor 0.5. A better fit would still not make it a personal conversion.

## 8. Independent replay and questions for review

Using the [simulation driver](../../src/simulation/driver.ts) and case B, train nine sessions on repeating Mon/Tue/Thu/Fri dates. Use `compliant()` for performed sets, easy workload and early recovery for biceps, right workload and ready recovery for the rest. From session five onward, use `skipAll` and omit feedback and recovery for one muscle. Compare `volumeOffers` after session nine:

- V1 offered Cable Curl 4 → 5 both with all work performed and with all back work skipped from session five. It also offered 4 → 5 with only quads skipped. Skipping biceps instead produced no offer. The missing distinction is between related and unrelated work, not whether the user completed every exercise in the gym.
- With all muscles easy and recovered early for ten sessions, V1 still offered a triceps increase after accepting chest and vice versa. W14 as written only addresses the first direction. Test both approval orders, including delayed decisions for different evidence passes that affect the same future week. Neither click order should silently stack changes. A chest fly without triceps overlap is a negative control.
- Check W12 against **when** an omission occurred. Skipping a row during the assessed week is different from skipping a row after reporting recovery from that week. Don't retroactively discard sound evidence, but recheck the workload the lifter is about to receive. Distinguish a missed pull from a user-approved equivalent substitution, and don't block unrelated recommendations.
- Keep two questions separate: an exercise may interfere with another during a workout without providing a reliable amount of growth stimulus. Ask the metadata reviewer to distinguish these relationships. No new rule here has been validated on a real lifter.
