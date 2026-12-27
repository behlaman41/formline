# Archived initial proposal · 24 December 2026

Superseded by [the build contract](build.md). Retained for the worked examples in the research reports.

## Goal-to-split logic (proposed)

This is a formline proposal, not extracted code or RP's method. The same inputs always give the same suggestion.

1. **Set muscle priorities.** The proposed default trains chest, back, side delts, biceps, triceps, quads, hamstrings and calves. The other six muscles are listed as "no direct work" and can be added.
2. **Set starting volume** from `src/library.ts`: maintain = MV, grow = MEV, emphasise = MEV + 1.
3. **Choose the shape from available days.** Each trained muscle appears at least twice a week.

   | Days | Suggested split |
   |---|---|
   | 2 | Full body A/B |
   | 3 | Full body A/B/C |
   | 4 | Upper/Lower × 2 |
   | 5 | Upper, Lower, Push, Pull, Legs |
   | 6 | Push/Pull/Legs × 2 |

4. **Place exercises.** Filter by equipment and exclusions. Put priority muscles early in the day.
5. **Check time** at a rough 3 minutes per working set. If a day is too long, move small-muscle work to a shorter day first. If it still does not fit, offer more time, another day, fewer muscles or maintenance volume. Never cut work silently.
6. **Explain and hand over.** Show the inputs used, the reason and the trade-off, then open the editor. Later changes never overwrite user edits without confirmation.

### Illustrative examples

**All inputs below are invented to demonstrate the rules. They describe no real person and are not recommendations.**

| Example | Input | Calculation | Suggestion |
|---|---|---|---|
| A: balanced growth | 3 days, 75 min, default muscles set to grow | 66 weekly sets ÷ 3 = 22 per day, about 66 min | Full body A/B/C. "Three days lets every muscle repeat without long sessions." |
| B: emphasise chest and side delts | 4 days, 60 min, other default muscles set to grow | 68 weekly sets. Upper days start at 23 sets (69 min) and lower days at 11 (33 min) | Upper/Lower × 2, with chest and side delts first. Moving 2 biceps and 2 triceps sets from each upper day to a lower day gives 19 and 15 sets (57 and 45 min). |
| C: maintain on little time | 2 days, 45 min, default muscles set to maintain | 52 weekly sets ÷ 2 = 26 per day, about 78 min | Does not fit. One option is full body A/B with chest, back, quads and hamstrings only: 26 weekly sets, 13 per day, about 39 min. The app names the muscles left out. |

Example B as an editable plan:

| Day | Possible exercises |
|---|---|
| Upper A | Incline dumbbell press, machine lateral raise, seated cable row, cable curl, triceps pushdown |
| Lower A | Leg press, seated leg curl, standing calf raise, cable curl, triceps pushdown |
| Upper B | Barbell bench press, dumbbell lateral raise, lat pulldown, dumbbell curl, overhead triceps extension |
| Lower B | Hack squat, lying leg curl, seated calf raise, dumbbell curl, overhead triceps extension |

If the user swaps lat pulldown for pull-up, only that slot changes. If they delete Lower B, the app keeps the other three days and warns that lower-body frequency has dropped.

## Training rules

- **Queue.** Finishing a session advances to the next day in order. Leaving a session keeps it resumable. A block week means one pass through the plan, however many calendar days it takes.
- **Skipped work.** Finishing with unlogged sets marks them skipped. Skipping advances the queue but is neutral for progression.
- **Feedback.** Pump, joint soreness and workload are asked once per muscle after its last exercise. Muscle soreness is asked at that muscle's next session and attached to the previous one.
- **Deload.** Aim for maintenance volume at about 60% of the last working weight and 4 to 5 RIR. The engine keeps at least 2 sets per exercise. Deload results never drive progression.

