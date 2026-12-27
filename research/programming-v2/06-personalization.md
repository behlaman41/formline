# Personalization across sessions and blocks

26 December 2026 · Research only, no production changes · Answers the [brief](00-brief.md) for cases B, C and F

## Bottom line

1. **Learn loads, preferences, pacing and tolerated work. Do not claim to learn what grows this person's muscles.** Formline has no growth measurement, and changes in a personal log are confounded.
2. **V1 already adapts reps, loads and sets inside a block. It learns nothing about the program itself.** `generatePlan(profile)` never sees history. A new block copies the starting plan.
3. **Reordering lifts creates false signals.** In a V1 probe, moving pulldowns ahead of curls read as progress, and moving curls later read as a shortfall. V2 needs a "new comparison" rule before it changes any order.
4. **Keep exercises by default. Change them for a stated reason, at a block boundary.** Trials support some planned variety and do not support frequent random rotation.
5. **Ask less.** V1 can show up to 68 optional feedback questions per pass in case B. The proposal needs about 10, plus effort on first sets.
6. **Bump the backup and record versions with the first new field.** Otherwise an older copy of the app calls newer data damaged and offers to replace it.

**Labels:** **[STUDY]** published research, abstract only unless noted. **[CODE]** read in the source. **[RUN]** observed by running production modules in memory with invented logs. **[FORMLINE]** proposed policy. Every threshold is a [FORMLINE] choice, not a research finding.

## 1. What V1 can and cannot learn from

Sources: [model](../../src/model.ts), [progression](../../src/progression.ts), [session](../../src/session.ts), [storage](../../src/storage.ts), [planner](../../src/planner.ts), [workout logic](../../src/workout/logic.ts).

| Signal | What is stored | Usable for | Main weakness |
|---|---|---|---|
| Load and reps | Every set, beside its original target | Next target, next block's load | Depends on effort, order and setup |
| Effort (RIR) | 0 to 4 or "Not sure" | Gating progress | "4+" is saved as `4`, so it is a minimum, not a value |
| Stop reason | Asked when a set falls short | Separating interruption from failure | Missing when the target was met |
| Workload, recovery | One answer per muscle per session | Set offers | Recovery is not labelled with the hours since training, though timestamps allow it |
| Discomfort | A set's stop reason, or one flag per muscle | Vetoes | The muscle flag does not name the exercise |
| Pump | Optional answer | Nothing. No planning or progression code reads it | Costs a question |
| Skips | `"skip"` | Completion | A deliberate skip and an unfinished set look identical |
| Session time | Start and finish | Whole-session pacing | Includes pauses and late finishes |
| Order | Planned order of entries | Rough comparability | **Order actually performed is not stored** |
| Swaps and edits | Only the resulting plan | Little | No reason, no record of repeats |
| Set offers | ID in `resolved` | Avoiding repeats | **Accepting and declining store the same thing** |

### Findings from running V1

| Probe [RUN] | Result | Consequence |
|---|---|---|
| Pulldown moves from third to second as curls move from first to last. It goes from 55 × 10 to 55 × 12, both at 2 RIR | V1 treats the sessions as comparable and raises the baseline to 12 | An order effect looks like progress |
| In the same change, curls go from 20 × 12 to 20 × 10 | V1 carries over 12 as the target, reports a shortfall, then lowers it to 10 after the second session | An order effect looks like a setback |
| Pulldown moves one place later, behind curls, and drops from 12 to 10 twice | V1 lowers the target to 10 because "two sessions fell short" | Same problem in the other direction |
| Exclude cable curls in case B and regenerate | All three biceps exercises change days: incline curl, preacher curl and dumbbell curl replace cable, incline and preacher | One veto resets three histories |
| Biceps sore after both one-day gaps, early after the long gap, workload hard, preacher curls falling 13, 12, 11, 10 | No offer in five passes | The rule reads only the last two answers in a pass. The long gap hides the pattern |
| Same logs, but also sore after the long gap | V1 offers one set fewer from pass 3 | The rule works only when soreness is continuous |

The comparison rule accepts any session where the exercise's planned position moved by at most one place. It does not check **which** lifts came before it. That matters more than the position number.

One stale input also matters. `profile.recent` never updates. In case F, turning off the cut and regenerating raises chest from 8 to 10 sets because of a number typed at setup, whatever the log shows. [RUN]

## 2. What the evidence supports

### Do people differ, and can one log reveal how?

- [Räntilä 2025](https://pubmed.ncbi.nlm.nih.gov/41307987/) repeated the same 10-week program after a 10-week break. Individual size gains correlated between rounds (r = 0.70 and 0.76). People do differ. *Limits: 20 untrained trainees, one program, so it does not show anyone needed a different one.*
- [Damas 2019](https://pubmed.ncbi.nlm.nih.gov/31268828/) trained each leg differently in 20 trained men. People varied far more than their two legs did, and nobody clearly benefited from a specific protocol. *Limits: 8 weeks, one muscle.*
- [Chaves 2025](https://pubmed.ncbi.nlm.nih.gov/39958513/) argues that separating a true individual response from natural variation and measurement error needs special within-person designs. *A methods paper, not a trial.*

**Implication:** a training log cannot support "you respond best to 14 sets" or "curls first suits your biceps".

### Does using personal history help?

- [Scarpelli 2022](https://pubmed.ncbi.nlm.nih.gov/32108724/): 1.2 times each person's logged sets produced more quadriceps growth than a fixed 22 weekly sets. *Limits: 16 people, 8 weeks, wide interval (0.04 to 2.11 cm²). It supports starting from history, not the 1.2 figure.*
- [Bartolomei 2024](https://pubmed.ncbi.nlm.nih.gov/38814694/): adjusting volume by perceived recovery raised volume but did not improve size or strength over 10 weeks in 24 trained men. *Limits: small, and its scale differs from Formline's.*
- [Hickmott 2022](https://pubmed.ncbi.nlm.nih.gov/35038063/): adjusting load by effort or bar speed gave strength gains similar to percentage-based plans.
- [Enes 2024](https://pubmed.ncbi.nlm.nih.gov/37796222/): adding sets over 12 weeks improved squat strength. Size differences were not significant (P = 0.067 and 0.076).

**Implication:** personalization is justified by fit, tolerance and adherence. Superior growth is unproven. Holding is a legitimate result.

### Consistency or variation?

- [Kassiano 2022](https://pubmed.ncbi.nlm.nih.gov/35438660/) reviewed eight studies with 241 young men. Some systematic variation may help regional growth and strength. Redundant exercises and frequent random changes may hinder them.
- [Baz-Valle 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6934277/) picked exercises at random each session from a pool of 80. Size and strength gains did not differ from a fixed plan, and motivation improved. *Read through an extracted summary of the full text. 19 finished, 15 answered the motivation survey, and only the quadriceps were scanned. The authors note it may have been too short to show differences.*
- [Fonseca 2014](https://pubmed.ncbi.nlm.nih.gov/24832974/) and [Costa 2021](https://pubmed.ncbi.nlm.nih.gov/33440446/) found growth at more measured sites with varied exercises. Total quadriceps growth was similar in Fonseca. *Participants were physically active and detrained, respectively.*

**Implication:** use two or three complementary exercises across the week, then keep them long enough to compare.

### Does preference matter?

- [Rauch 2020](https://pubmed.ncbi.nlm.nih.gov/29016481/) let trained men choose exercises each session. Results hinted at a small lean-mass advantage. *Limits: 17 men, and the choosers also did about 23% more volume load, so choice itself is not isolated.*
- [Watson 2020](https://pubmed.ncbi.nlm.nih.gov/33240664/): choosing exercise order made trivial to small differences to power, fatigue and enjoyment in 17 youth athletes.
- [Dietvorst 2018](https://econpapers.repec.org/RePEc:inm:ormnsc:v:64:y:2018:i:3:p:1155-1170): people used an imperfect algorithm more when they could adjust it, even slightly. *Forecasting tasks, not training.*

**Implication:** honor stated preferences because the user values them. Do not promise better results.

### How noisy are effort and performance?

- [Halperin 2022](https://pubmed.ncbi.nlm.nih.gov/34542869/): people underpredicted remaining reps by 0.95 on average, with large differences between studies. Error was greater in sets above 12 reps.
- [Refalo 2024](https://pubmed.ncbi.nlm.nih.gov/37967832/): the average absolute error was 0.65 reps on bench at 1 to 3 RIR in 24 trained lifters.
- [Remmert 2023](https://pubmed.ncbi.nlm.nih.gov/37436724/): accuracy did not significantly improve over six weeks, and underestimation grew. *Nine men, one lift.*
- [Hernández-Belmonte 2022](https://pubmed.ncbi.nlm.nih.gov/34027915/): repetitions to failure varied within a person by a standard error of up to 1.9.

Illustrative arithmetic for a lifter with **no real change**, assuming independent, normally distributed session noise:

| Session noise (SD) | Chance that two 2-session averages differ by 2+ reps | With 4 sessions each |
|---:|---:|---:|
| 1.0 rep | 5% | under 1% |
| 1.5 reps | 18% | 6% |
| 1.9 reps | 29% | 14% |

The plans in cases B and F have 17 and 15 exercise slots, so chance "discoveries" are likely. Two sessions can justify a small, reversible rep change. They cannot identify a best order or exercise. Typical logs also contain no check on RIR accuracy, so do not estimate a personal correction.

### Order, recovery, pacing and discomfort

- **Order:** [Simão 2005](https://pubmed.ncbi.nlm.nih.gov/15705026/) and [Simão 2007](https://pubmed.ncbi.nlm.nih.gov/17313265/) found fewer reps for exercises done later. [Vilaça-Alves 2014](https://pubmed.ncbi.nlm.nih.gov/25414749/) found fewer pulldown reps after biceps pre-exhaustion. [Nunes 2021](https://pubmed.ncbi.nlm.nih.gov/32077380/) found strength gains favored whatever came first, with no clear growth difference. Early gains after a reorder are therefore expected and uninformative.
- **Recovery:** [Morán-Navarro 2017](https://pubmed.ncbi.nlm.nih.gov/28965198/) found recovery slower by 24 to 48 hours after sets to failure. *Ten men.* Recovery answers need both the gap and the effort beside them. [Nosaka 2002](https://pubmed.ncbi.nlm.nih.gov/12453160/) found soreness a poor marker of muscle damage. [Saw 2016](https://pubmed.ncbi.nlm.nih.gov/26423706/) still supports self-reports for tracking training load in athletes.
- **Pacing:** [Mohan 2026](https://pubmed.ncbi.nlm.nih.gov/42994440/) compared self-chosen rest with about two minutes. Results were similar, but sessions took 78.5 ± 15.4 against 56.0 ± 4.5 minutes. One fixed time estimate cannot fit everyone.
- **Discomfort:** [Smith 2017](https://pubmed.ncbi.nlm.nih.gov/28596288/) found that pain during therapeutic exercise need not prevent good outcomes in chronic musculoskeletal pain. That is a treatment setting. Formline's veto is a cautious product choice, not a claim that discomfort means harm.
- **Burden:** in [Saw 2015](https://pubmed.ncbi.nlm.nih.gov/26664269/), self-directed athletes completed a monitoring tool only 28 ± 40% (individual sports) and 8 ± 18% (team sports) of the intended times. Design for missing answers.

## 3. Proposed policy [FORMLINE]

**Four kinds of knowledge, handled differently:**

| Kind | Examples | Who decides | How long it lasts |
|---|---|---|---|
| Rule | Excluded, keep this exercise, keep this order | User only | Until the user changes it |
| Fact | Loads used, dates, completed work | Log | Permanent |
| Estimate | Usual session time, tolerated starting sets | App calculates, user confirms any plan change | Recalculated from recent sessions |
| Unknown | Growth response, best order, injury cause | Nobody | Never shown as learned |

### 3.1 Decision order

Stop at the first rule that applies. Later rules cannot override earlier ones.

1. **User rules.** Exclusions, locks and manual edits win. Mid-workout plans never change.
2. **Discomfort.** Veto any increase, or earlier placement, for that exercise.
3. **Valid evidence.** Drop deloads, partial, interrupted, outlying and unknown-effort work. If too little remains, hold.
4. **Same comparison.** If the context changed, start a new baseline and hold everything else for that exercise.
5. **Conflict.** If the remaining signals disagree, hold and say which ones.
6. **Time and equipment.** Discard options that do not fit.
7. **One change.** Offer at most one structural change per muscle per pass, and one across the plan at a time. Rank by discomfort, then time overrun, then recovery, then growth. Break ties by user priority, then plan order, then ID.

Every result is **Hold**, **Remember** or **Offer**. Each names the sessions behind it. The same state must always give the same result. No clock, network or random choice is involved.

### 3.2 When two sessions are comparable

Require all of:

- same exercise, and same slot or an unchanged replacement for it
- same target RIR and set count, or the existing hold rules apply
- the same **earlier overlapping lifts**, with their combined sets within one. A lift overlaps if it trains this exercise's main or supporting muscles
- no reported setup or equipment change

If muscle-overlap data is missing, treat any change in the preceding lifts as a new context. If performed order is known, use it. Otherwise use planned order and mark the evidence as "planned order".

**After a context change:** keep the last load as a starting suggestion. Say that reps may differ. Take the first session as calibration. Require two comparable sessions before progress. Never count the first result as a gain or a miss. Mark the change on the trend chart and do not calculate a difference across it.

### 3.3 What each area may learn

| Area | Act when | Hold when |
|---|---|---|
| **Load** | Two comparable sessions support it (V1 rule) | New context, unknown effort, discomfort |
| **Pace** | Three complete, non-deload sessions of the same day. Use the median of the latest five. Show it beside the estimate | Fewer than three, or the spread exceeds a third of the median |
| **Time overrun** | Median exceeds the limit by 5+ min. Offer: accept longer, shorten rest, move work, or trim | User has accepted the longer time |
| **Exercise preference** | User sets Keep, Prefer or Avoid | Inferred only. After three skips while the rest of the workout was done, ask once and act on the answer |
| **Variation** | Block boundary, plus discomfort, dislike, lost equipment, or no progress across a full block with 4+ comparable sessions | Everything else. "It has been a while" is not a reason |
| **Order** | User choice or the planner's stated structural rule | Always, for inferred performance. Never learn a "best order" from reps |
| **Spacing** | Three answers in the same gap band and layout, at least two sore, plus a performance drop or hard workload | Soreness alone, mixed gap bands, or a changed layout |
| **Sets inside a block** | V1's rule, plus stable context and measured time. "Early" counts only after gaps under 60 hours, and longer gaps must not be sore | Any missing or conflicting answer |
| **Next block's starting sets** | User accepted +1, then completed two passes without soreness or decline. Offer to keep it | Default. The original count returns |

**Gap bands:** under 36 hours, 36 to 60 hours, over 60 hours, measured from session start to session start. "Ready after four days" says nothing about one day.

**Limits on change between blocks:** at most one new exercise per muscle and one third of all slots, unless the user edits more. Excluding one exercise must replace only its own slots. When regenerating, seed `recent` from the last complete normal pass, show the number, and let the user correct it.

**Faster pace never adds work.** It only creates spare time.

### 3.4 Sparse, missing and conflicting data

| Situation | Behavior |
|---|---|
| New user | Use the plain planner. Say "based on your setup, not your history" |
| 1 or 2 sessions | Remember loads. No plan suggestions |
| One full pass | Show measured time. Not yet a pattern |
| One full block | Offer load carryover, time fixes and exercise questions |
| Two or more similar blocks | May show repeated patterns, with dates and exceptions |
| Return after 10+ days | Keep V1's load check. Exclude that gap from recovery patterns |
| Never answers questions | Everything still works. Loads need effort on the first set. Sets stay fixed |
| "Not sure" three times | Offer to set reps and load manually. Stop repeating the request |
| Performance up, still sore | Allow load progress, hold sets |
| Easy workload, 0 RIR | Hold. The answers conflict |
| Favorite exercise, repeated discomfort | Discomfort wins. Ask at the block boundary |

### 3.5 Overrides

- An edit takes effect immediately, is never scored as failure, and gets no counter-suggestion in that block.
- Making the same edit twice prompts one question: "Make this your default?"
- Declining an offer silences that kind of offer for that muscle until the next block. After declines in two blocks, ask whether to stop offering it.
- Each remembered item has **Why**, **Change** and **Forget**. Forgetting removes the setting, never the workout log.

### 3.6 Feedback budget

Case B has 17 muscle-sessions per pass. V1 can ask workload, discomfort, pump and recovery for each, up to 68 questions.

| Question | Proposed frequency | Case B per pass |
|---|---|---:|
| Effort | First working set of each exercise | 17 taps beside logging |
| Workload and recovery | Focus muscles, plus any muscle the user opts in | 6 |
| "Any discomfort today?" | Once per workout. If yes, choose the exercise | 4 |
| Pump | Stop asking. Keep old answers | 0 |
| Preference or time question | At most one, on the home screen or at a block boundary | 0 to 1 |

**Trade-off:** muscles without these answers will not receive set offers. Tell the user. A visible discomfort action must remain available during every set.

## 4. Confounders when the order changes

| What changed with the order | False conclusion | Protection |
|---|---|---|
| Fresher or more tired at that lift | "You got stronger" or "weaker" | New comparison context |
| Different exercises or set counts | "The new order works" | Compare individual lifts only, never the whole plan |
| Different rest days | "This order recovers better" | Record gap bands, restart the pattern |
| Practice, diet, sleep, block phase | "V2 is better than V1" | No before-and-after score |
| Longer rest for the first lift | "Compound-first improves performance" | Show measured time, avoid a causal claim |
| More effort because the plan is new | "Breakthrough" | Calibration session plus two comparable sessions |

Going back to the old order would not settle it either, because fitness and fatigue have moved on. A personal comparison would need several planned switches and still would not measure growth. That is out of scope.

## 5. Worked examples

All logs are invented. Sets, times and V1 behavior come from the production planner unless noted. Effort is 2 RIR. These examples test decision rules and do not choose the final V2 week.

### Case B: biceps focus, Mon/Tue/Thu/Fri, 60 minutes

Starting point is the order-only version from the [control](case-b-control.md): the same 57 sets, compounds first.

| Day | Exercises and sets | Estimate |
|---|---|---:|
| Mon | Bench 4, pulldown 4, cable curl 4 | 40 min |
| Tue | Squat 3, incline curl 4, leg curl 2, lateral raise 3, pushdown 3, calf raise 3 | 50 min |
| Wed | Rest | |
| Thu | Incline press 4, row 4, preacher curl 4 | 40 min |
| Fri | Leg press 3, Romanian deadlift 3, lateral raise 3, overhead extension 3, calf raise 3 | 46 min |
| Sat, Sun | Rest | |

Before V2, with curls first: pulldown 55 × 10 and cable curl 20 × 12, twice each.

| Pass | Log | Proposed decision | Why, and what V1 did |
|---|---|---|---|
| 1 | Pulldown 55 × 12. Curl 20 × 10 | **Hold both.** "New spot in your workout. This sets a fresh starting point." | V1 raised pulldown's baseline and reported a curl shortfall [RUN] |
| 2 | Same results. Biceps recovery: ready after Mon, early after Tue and Thu. Tuesday has taken 58 and 61 min | **Offer** optional 13th pulldown rep and 11th curl rep. **Hold 12 sets** | Two comparable sessions each, but recovery is mixed. V1 also reached 13 for pulldown, but called curls a repeated shortfall [RUN] |
| 3 | Biceps complete, stable and easy all week. Early after every gap, with the last answer given on Monday of pass 4. Tuesday 59 min, Thursday's median 45 min | Show Tuesday as about 59 min. **Offer** one preacher-curl set for Thursday of pass 4, about 47 min | Evidence agrees. Tuesday has no room for a 2-min set, Thursday does. Approval required |
| 4 | User accepted. Completed once at 13 sets | **Hold** weight and reps on that exercise | Change one thing at a time |
| Deload | Lighter work | **Remember** normal loads only | Deloads do not count as evidence |
| Next block | | Start at **12 sets** with the same exercises and order | One pass at 13 is too little. Two good passes and the user's choice are needed |

**Override:** the user moves cable curls first on Monday and taps "Keep this order". Formline keeps it, resets the comparison for curls and pulldown, and leaves bench alone if the overlap data shows no shared muscle. It does not argue again in later blocks. This is also the counterexample to compound-first: a stated preference is enough.

### Case C: the same week on Mon/Tue/Wed/Thu

Upper days are Monday and Wednesday. Biceps are trained Mon, Tue and Wed, then rest until Monday.

| Pass | Recovery by gap | Preacher curl, 25 kg | Proposed decision |
|---|---|---|---|
| 1 | Mon to Tue: sore. Tue to Wed: sore. Wed to Mon: early | 13 | Hold. Two answers in the short band |
| 2 | Same pattern, Wednesday workload hard | 12 | **Offer a layout change**, not a set cut. Four sore answers under 36 hours plus a hard workload. The one-rep drop alone would be noise |
| 3 | If accepted, the new layout applies | New comparison | Hold loads and sets. Restart recovery evidence |
| 4 | Mon to Wed: ready. Wed to Mon: ready | Stable | Keep the layout |

**The offer:** remove Tuesday's four incline-curl sets and add two to each upper day. The total stays at 12.

| | Mon | Tue | Wed | Thu |
|---|---:|---:|---:|---:|
| Before | 40 min | 50 | 40 | 46 |
| After | 45 min | 41 | 45 | 46 |

- **V1 comparison [RUN]:** no offer in five passes with these signals, because each pass ends with the long gap.
- **What can be said afterward:** "Biceps felt ready after two days in the new layout." Not "the old layout was wrong". The curls also moved.
- **Cost:** six direct biceps sets now follow pulling on each upper day. If reps collapse there, offer to undo it.
- **Hold instead if** soreness appears once, performance and workload are normal, or gaps varied because days were delayed. In the last case, show the actual gaps.
- **Four consecutive days cannot give every muscle ideal spacing.** Also check quads and hamstrings (Tue/Thu) and pressing muscles before accepting the move.

### Case F: chest focus on a cut, Mon/Wed/Fri, 45 minutes

Barbell bench is excluded. Chest starts at 8 sets. V1's week is used unchanged. Friday's pec deck can stay first because it does not pre-fatigue another press that day.

| Day | Exercises and sets | Estimate |
|---|---|---:|
| Mon | Incline dumbbell press 4, pulldown 3, lateral raise 2, cable curl 3, pushdown 2 | 45 min |
| Wed | Squat 3, leg curl 3, lateral raise 4, incline curl 2, calf raise 4 | 45 min |
| Fri | Pec deck 4, row 3, leg press 2, Romanian deadlift 2, overhead extension 3 | 45 min |

| Pass | Log | Proposed decision | Why |
|---|---|---|---|
| 1 | Press 24 × 10. Pec deck 40 × 15. Monday 52 min | Hold | First sessions |
| 2 | Press 24 × 10. Pec deck uncomfortable. Monday 51 min | Offer an optional 11th press rep. **Veto pec-deck increases** and offer skip, adjust or swap | The press has its own clean evidence. V1 also separates these [RUN] |
| 3 | User swaps to cable fly, load blank. Press 24 × 9. Monday 53 min | Hold the press. Calibrate the fly. **Offer time choices** | One shortfall is noise. Monday's median is 52 against 45 |
| 4 | Press 24 × 9 again | Ease the press target to 9 reps. **Keep 8 chest sets** | Two comparable shortfalls. V1 gives the same target [RUN] |
| Next block | | Chest 8 sets, fly instead of pec deck, barbell bench still excluded | No set increase on a cut unless enabled |

**Time choices shown:** accept about 52 minutes, shorten rest, or cut a named amount of non-focus work. Never remove chest or anything else silently.

**Do not say** that two lower sessions mean muscle loss. [Murphy 2022](https://pubmed.ncbi.nlm.nih.gov/34623696/) found that energy deficits impaired lean-mass gains while strength gains did not differ significantly, so gym performance is a weak guide to muscle size.

**Leaving the cut:** V1 would jump from 8 to 10 sets. Instead show "Your last complete week had 8. Add more?" and leave 8 selected.

## 6. Acceptance checks

Each rule needs a case where it acts and a nearby case where it holds.

| ID | Must act | Must hold |
|---|---|---|
| P-01 Context | Pulldown moves ahead of curls: new baseline, marker on trend | An unrelated calf exercise moves: comparison continues |
| P-02 Calibration | Two sessions in the new spot: normal rep offer | First session is higher or lower: no gain, miss or target cut |
| P-03 Pace | 52, 51, 53 min against 45: time choices | Two sessions, or 45, 80, 50: no conclusion |
| P-04 Fast pace | Shows spare minutes | Never adds sets |
| P-05 Preference | "Avoid" replaces only that exercise's slots | Three skips alone change nothing. They ask once |
| P-06 Variation | Discomfort or a stated dislike at block end: offer one swap | Steady progress: same exercises next block |
| P-07 Spacing | Case C, pass 2 | Soreness only, or answers from mixed gap bands |
| P-08 Conflict | None | Easy but sore, or easy at 0 RIR: no set change |
| P-09 Discomfort | Vetoes that lift across days and blocks | Does not lower another lift the user marked comfortable |
| P-10 Unknown location | Discomfort without an exercise: caution for all that muscle's lifts that day | Never picks one by guessing |
| P-11 Carryover | +1 completed for two good passes: offer to keep it | Accepted but untested: original count returns |
| P-12 Cut | Rep and load changes allowed | No set offers without opt-in. Ending the cut adds nothing by itself |
| P-13 Decline | Same offer stays silent for the block | A discomfort action still appears |
| P-14 Lock | A locked order survives regeneration | No repeated warning |
| P-15 No feedback | A full block completes and loads can progress | No set changes |
| P-16 Repeatable | Same state gives byte-identical output offline | Changing the device clock alone changes nothing |
| P-17 Explanation | Every offer lists its sessions, reason and undo | No "optimal", "responder", injury or growth claims |

**Tests can verify** rules, limits, determinism, explanations and migration. **Only field use can verify** whether time estimates feel right, questions are tolerable, and suggestions are understood. Neither will prove extra growth.

**Suggested field check:** one block. Count offers accepted, declined and undone, questions skipped, and time error before and after pacing. Decide in advance to remove any question answered less than half the time.

## 7. Storage, old backups and comparability

**Calculate patterns from history each time. Do not store conclusions.** Old logs then benefit without rewriting, and corrected rules apply everywhere.

New optional data, in order of value:

| Field | Reason |
|---|---|
| Time each set was first logged | Gives performed order, rest and pace with no extra taps. Late or batch logging makes it approximate, and edits must not change it |
| Offer response and date | Separates accept from decline |
| Discomfort exercise ID | Prevents blaming every lift for that muscle |
| Exercise preference and order lock | Records user rules explicitly |
| Skip type: chosen or unfinished | Prevents false preference signals |

| Risk | Observed or inferred | Safeguard |
|---|---|---|
| A new field in a version 1 backup | Current app rejects it as "damaged" [RUN] | Bump backup version. Accept 1 and 2. A version 2 file already gives a clear "different version" message [RUN] |
| Older open tab reads newer local data | Unversioned additions would be "corrupt", which leads to the replace-data flow [CODE] | Bump the stored record version too. The old tab then asks the user to reload |
| Reclassifying an exercise's muscle | Moving curls out of biceps made an existing backup unreadable, because its feedback named a muscle "not trained" [RUN] | Do not change `muscleGroup` for existing IDs, or validate old sessions against their original labels |
| Changing an exercise to bilateral | Old sets with left and right counts would fail validation [CODE] | Same protection |
| Removing or renaming exercise IDs | Validation rejects unknown IDs [CODE] | Retire exercises from suggestions, but keep their IDs |
| Changing rep ranges | Old sessions are re-judged against today's range [CODE] | Start a new comparison or save the range with the session |
| Filling gaps in old logs | Would invent evidence | Missing stays missing. Label old order "planned" and old declines "unknown" |
| New IDs or regenerated days | Slot histories restart | Preserve IDs for unchanged exercise slots |

**Migration check:** import a real version 1 export, save, export and import again. Sessions, targets, reasons and next workout must be unchanged. Test with an active workout, a deload, unequal sides and old feedback. Downgrading should fail clearly without overwriting anything.

## 8. Recommendation and open decisions

**Include in V2**
1. Comparison contexts (3.2). Required before any reorder ships.
2. Targeted replacement, so one exclusion does not reshuffle other days.
3. Exercise preferences, order locks and stable exercises between blocks.
4. Measured session time, using timestamps already stored.
5. Version bumps, set timestamps and recorded offer responses.

**Add after a field block:** gap-aware spacing offers, starting-set carryover and the reduced question set.

**Leave out:** learned growth response, automatic exercise rotation, learned best order, personal RIR corrections, readiness scores, injury prediction and any single "fit" score.

**Decisions for the synthesis**
- Should non-focus muscles lose feedback prompts, and therefore set offers, by default? I recommend yes, with an opt-in.
- [Report 04](04-movement-library.md) proposes secondary muscles but calls the tags provisional. Use them only to restart comparisons, never to trigger progress. [Report 05](05-workload.md) also treats overlap as a yes/no label. My "sets within one" test needs agreement with it.
- If report 03 changes exercises as well as order, load history should carry over only for exercises that remain.

**Confidence**

| Conclusion | Confidence |
|---|---|
| Order changes need a new comparison | High as logic, with consistent acute evidence |
| Keep exercises stable, with planned variety | Moderate. Small, short trials, mostly young men |
| Use measured time | High for feasibility, untested here |
| Spacing rule and gap bands | Low to moderate. A practical choice |
| Any of this increases growth | Unknown |

**Limits of this review:** targeted search, mostly abstracts, and no user data. The proposed rules were not implemented or simulated. Only the V1 results marked [RUN] were observed.

## 9. Orchestrator replay and decisions to challenge

**Matched reorder control.** Used the [simulation driver](../../src/simulation/driver.ts) on case B with six building passes to avoid a deload during the comparison. After two normal passes at 2 RIR, kept the same slot IDs via `revise`, either retaining curl → bench → pulldown or changing it to bench → pulldown → curl. In both branches, logged the same invented shift for two more passes: pulldowns 55 kg × 10 → 12, curls 20 kg × 12 → 10, everything else as prescribed.

- Immediately after the reorder V1 still offered an 11th pulldown rep based on the old order. It noticed the curl moved two positions but carried the old 12-rep target into the new context. After one new exposure it reported a curl shortfall. After two, both branches offered a 13th pulldown rep and eased the curl target to 10 with the same shortfall explanation.
- This demonstrates a comparison problem, **not** that the reorder caused either change. A "new baseline" message alone is insufficient. In V2, start a new comparison for both affected lifts, suppress inherited progress offers, and avoid grading the first new result against the old target. Keep the old history and any discomfort limits. Treat the first valid performance as sample one, the second as confirmation; no third session is implied. Check a negative control where bench alone moves ahead of curls without changing the curl–pull relationship.

**Recovery cutoff.** The proposed 60-hour test is underspecified. Using V1 plans and the brief's repeating weekdays at a fixed local time, each of A's eight trained muscles has gaps of 72 and 96 hours. B's biceps gaps are 24/48/96 and C's are 24/24/120. Requiring *every* gap to be short blocks all additions in these examples. Even requiring *one* short gap rules out all of balanced A. A short-band failure should not be cancelled by a long-band success, but a lifter who never trains a muscle on short gaps need not prove readiness on that schedule. Compare evidence for the intended interval, distinguish ordinary rest from an actual interruption, and test these cases before fixing thresholds. Do not prescribe extra training days to unlock an offer.

**Feedback and cuts.** A focus-only default would ask no workload or recovery questions in balanced A, silently disabling every feedback-driven set decision. Keep concise feedback available for every trained muscle, make optional details collapsible, and separate “not asked” from a positive response. Explicitly test balanced, maintenance, and focus modes. P-12's opt-in applies to **additions**, not to proposing fewer sets after repeated poor recovery with corroborating evidence. A user lock preserves choice but never authorizes a progression through discomfort.
