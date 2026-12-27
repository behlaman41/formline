# What actually fixes the curl opener?

26 December 2026 · Formline programming research · Synthetic plans only

## Why compare at the same dose?

[Report 03](03-weekly-design.md) offers a useful redesign, but its B week has 70 sets, compared with 57 in V1. Both have 12 direct biceps sets. The extra 13 sets are for other muscles. That makes it hard to separate the effect of order and placement from a change in workload. A spare minute is evidence of capacity in the time model alone. It tells us nothing about a particular lifter's recovery.

Use the controlled conditions below to evaluate the engine. Keep separate the later question of which dose a lifter wants or tolerates. Do not turn the proposals into hard-coded templates.

## Direct work on two days

[The replay](placement-check.mjs) used the exact exercise counts from [V1 case B](case-b-control.md) and put triceps on pressing days in every comparison. Effort stays at two reps in reserve. Leg press and the hinge both precede curls on the last day. On curl days, four cable or preacher sets and two incline curl sets are split around another exercise. Each variation has 57 working sets and takes an estimated 177 minutes across four sessions, one extra minute for the split slot. All six placements fit the 60-minute daily limit.

| Curl days in a Mon/Tue/Thu/Fri week | Minutes by day | First curl starts including warm-up | Days with curls after same-day pulling | Days with curls a day after pulling | Days using biceps directly or via pulls |
|---|---|---|---|---|---|
| Mon and Thu | 52 / 34 / 52 / 39 | 31 / 31 | 2 | 0 | 2 |
| Tue and Thu | 38 / 48 / 52 / 39 | 15 / 31 | 1 | 1 | 3 |
| Tue and Fri | 38 / 48 / 38 / 53 | 15 / 25 | 0 | 2 | 4 |

This reveals a middle option. Tuesday can put curls second after squats while Thursday keeps them after pulling. That protects the main lifts, provides one early slot and concentrates all biceps exposure into three days. The cost is that Tuesday follows Monday pulls, and Thursday involves six direct sets after four pulling sets. The alternatives trade same-day fatigue for next-day exposure. There is no evidence here that one arrangement produces more growth.

### One possible mixed week

| Day | Order and working sets | Estimated min |
|---|---|---|
| Mon | Barbell bench 4 → lat pulldown 4 → triceps pushdown 3 | 38 |
| Tue | Back squat 3 → cable curl 4 → seated leg curl 2 → incline dumbbell curl 2 → dumbbell lateral raise 3 → standing calf raise 3 | 48 |
| Thu | Seated cable row 4 → incline dumbbell press 4 → preacher curl 4 → overhead triceps extension 3 → incline dumbbell curl 2 | 52 |
| Fri | Leg press 3 → Romanian deadlift 3 → machine lateral raise 3 → seated calf raise 3 | 39 |

Each upper day has four contributing pulling sets for biceps. Report eight of those and twelve direct sets separately. Rest on Wednesday, Saturday and Sunday. The example uses the same rep ranges as [report 08, case B](08-baseline-simulations.md#case-b).

### Change just the calendar

On Mon/Tue/Wed/Thu the same Tuesday and third-session arrangement puts curls on consecutive days and immediately before Wednesday pulls. Monday and Wednesday after pulling avoids both. Monday and Thursday is another option. Of six two-day placements, four avoid consecutive curls and next-day pulling in B, only two in C. On Mon/Wed/Fri/Sun, every placement with Sunday curls precedes Monday pulling. A calculation that stops at Sunday will miss it.

These are calendar opportunities. Actual start times, missed days and subjective recovery are unknown. A calendar change can alter the recommendation without advancing a workout queue.

## Evidence boundaries

[RP's exercise order guidance](https://help.rpstrength.com/hc/en-us/articles/43549578923415-Exercise-Order) supports a compound-first default and allows exceptions. [RP's exercise selection page](https://help.rpstrength.com/hc/en-us/articles/44224213235479-Exercise-Selection) describes filtering and random recommendations. Formline should choose repeatably and show the relevant reason. The [exercise order review](https://pubmed.ncbi.nlm.nih.gov/32077380/) supports prioritizing a lift for its performance. The [split versus full-body review](https://pubmed.ncbi.nlm.nih.gov/38595233/) gives no basis for declaring one layout universally better at equal volume. Both papers were checked at abstract level. The controls measure scheduling properties only.

## Ordering experiment across 15,120 synthetic profiles

I replayed [report 08](08-baseline-simulations.md) and reproduced the source fingerprint `2bb7ef224a4fda1d` and plan fingerprint `1abcf2a68fa8bc18`. The grid contains 58,745 training days, including 47,152 with a compound and 30,409 with a direct focus exercise. The distribution was chosen for exercising the code. These are not estimates of how often real users see a problem.

The second control opens with a compound when available. Thereafter an isolation is eligible as soon as no remaining compound needs its primary muscle under the audit map. Choose the earliest eligible focus lift, otherwise a compound, keeping the original order within ties. The third control adds one precedence rule for a chest press and a triceps compound. The chest press goes earlier. This is a test of a default preference. A dip can be the intentional primary lift.

| Approach | Isolation opener on a day with a compound | Isolation before a compound sharing its muscle, pairs | Focus days with ≥20 min of prior work | Triceps compound opening ahead of chest press, focus plans |
|---|---:|---:|---:|---:|
| V1 | 13,269 | 5,694 | 0 | Not counted |
| Stable compounds-first sort | 0 | 0 | 3,848 | 656 |
| Earliest eligible focus | 0 | 0 | 985 | 656 |
| Earliest eligible focus with primary press protected | 0 | 0 | 993 | 0 |

Protecting the chest press added eight long waits on net. This version had 2,855 fewer long waits than the blanket sort. Every exercise, day, set count and modeled duration was preserved. The wait excludes warm-up, unlike the start clock in the placement table. It measures only the first focus lift, so two-focus plans need separate checks for both. Twenty minutes is a diagnostic cutoff, not a biological threshold. All three sorts still have days with up to 66 minutes before the first focus lift. Order alone cannot resolve overloaded sessions.

On case F's Friday the selective control puts the seated row first and the pec deck second. That places chest at minute 15 instead of 29 under the blanket sort. All 45 minutes remain allocated. This control has no special rule for a hinge after a row, and the audit helper map omits grip and trunk demand. Use the movement review before deciding the final order. Treat the zero flags as checks against the same map used to order lifts, not independent evidence of zero fatigue.

### Reproduce on the pre-V2 checkout

Run from the Formline repository with dependencies installed. The ordering experiment uses the embedded simulation in report 08, including its synthetic profiles and overlap labels. The printed column called “order-only” represents whichever control was selected. No backups or live plans are read or changed.

```sh
node research/programming-v2/placement-check.mjs
node research/programming-v2/early-focus.mjs cases
node research/programming-v2/early-focus.mjs matrix
node research/programming-v2/early-focus.mjs matrix --protect-press
```
