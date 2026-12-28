# Build my own split

**Give me an empty week, a lift list that stays open, and a running count of what I’ve programmed. Ship it entirely on the phone.** Keep Formline’s suggested plan as the default for anyone who wants one. Skip the agent. For someone who knows their lifts, the best help is seeing exactly what another set costs and which day has room for it, while their thumb is still on the choice.

## The experience

On the first setup screen, keep the existing route to a suggested plan. Add a quiet **Build my own**. Returning lifters get the same choice under **Plan → New plan**. Leave **Edit plan** for changing the current block. Keep the existing restriction during a live workout.

Tap **Build my own**. A short sheet asks **How many days?** Tap 2, 3, 4, 5 or 6. That tap opens Day 1, ready to pick exercises. No Continue. Under the numbers are two shortcuts, **Use a template** and, when available, **Copy current plan**.

- A template supplies names and order only. **Upper / Lower · 4 days** opens Upper A, Lower A, Upper B, Lower B, all empty. Someone who wants the lifts chosen too can use the existing generator.
- Copying brings over the actual workouts and training settings, with independent days and lifts. Leave logged sets, temporary swaps, pending offers and the current block where they are. A change in this draft has no effect on Today.
- Start blank with the lifter’s existing training preferences where available. For a new lifter use Formline’s defaults, including balanced growth, intermediate, Standard, 60 minutes, full gym, four building weeks and 2 reps in reserve. Show **Full gym · 60 min** as an editable line. Put the rest in **Week → Training settings**, visible in summary before saving. Changing a preference recalculates advice and never regenerates a day. Start without dates unless explicitly carried over or chosen.

### Pick lifts with the week under your thumb

The builder is a full-screen task. **Lifts** and **Day** are two views of the same work. The bottom day selector changes the destination in either view. A tap on **Week** always opens the whole split. Here’s the moment just after picking the third lift, at normal text size.

```text
390 × 844                            320 × 568
‹  Upper                          ⋯  ‹  Upper                    ⋯
   Full gym · 60 min                    Full gym · 60 min
   Browse     Muscle     Search         Browse   Muscle   Search

✓  Barbell Bench Press     3 × 6–10  ✓  Barbell Bench Press
✓  Seated Cable Row       3 × 10–15     3 × 6–10
✓  Lat Pulldown           3 × 10–15  ✓  Seated Cable Row
○  Dumbbell Lateral Raise 3 × 12–20     3 × 10–15
○  Cable Curl             3 × 10–15  ✓  Lat Pulldown
○  Triceps Pushdown       3 × 10–15     3 × 10–15
   …                                 ○  Dumbbell Lateral Raise
                                        3 × 12–20
───────────────────────────────────  ────────────────────────────
   [1 •]    2      3      4             [1 •]   2    3    4
   ~35 min              Week 9 sets     ~35 min       Week 9 sets
   [           See day           ]      [       See day       ]
```

The active number has a moving underline. A small filled mark means there’s work on that day, an open mark means empty. Speak “Day 1, Upper, three exercises, selected.” The number of **weekly working sets** and the **current day’s estimate** stay in fixed-width spaces. When over, the time reads “~63 min · 3 over”. Week opens directly to day totals and direct sets by muscle. A sheet editing a lift shows the affected muscle’s week total and day minutes beside the change. No need to close it to learn the result.

On an empty day, **Upper**, **Lower**, **More** and **Copy day** sit above the list in either view. More offers Push, Pull, Legs, Full body and a name of your own. Upper both names the day and opens the upper-body shortlist. It never excludes a lift. You can start tapping lifts without naming anything. In that case the shortcuts stay in place until you leave the list. Tap the title to rename. Day numbers stay true even if a name changes.

**Browse** starts with a short, stable selection across movements, then the full eligible library grouped by muscle. For a new full-gym user, use the first six Upper and five Lower choices below as the starting rows. Put previously used lifts first on a return visit. Freeze that order while picking. **Muscle** jumps to a group. **Search** alone opens the keyboard, understands aliases like “RDL” and “DB bench”, and keeps its query after a pick. Clear it to return to the same row. Explain filtered matches separately from unknown names.

Tap anywhere on a row to add immediately in tap order. The mark fills in place. Tap again to undo that pick. For lifts already present when you opened the list, show “In day” and open the lift on tap, so an old selection can’t disappear by accident. Each lift appears once per day. It can appear on any other day. Switch days mid-list to put the same lift there, too. Keep your place and query during that switch, with marks for the new destination. Picking a new day shape deliberately takes you to its shortlist. **See day** shows the ordered lifts. **Add lifts** returns to the same list position.

### One complete four-day build

Start on the first setup screen, no history, no weekdays, full gym. I want two similar upper days, a squat-led lower day and a hinge-led one. I’m happy with the library rep ranges. These are proposed tap counts, calculated from the flow. Scrolling is called out separately. No typing, dragging, search, hidden confirmations or preselected template.

| My thumb does this | At 390 | At 320 | Taps |
|---|---|---|---:|
| Build my own → 4 | The five day counts fit in one row. Day 1 opens in Lifts. | Same five targets across 292 px. Shortcuts stack beneath. | 2 |
| Upper → Barbell Bench Press → Seated Cable Row → Lat Pulldown → Dumbbell Lateral Raise → Cable Curl → Triceps Pushdown | Six checked rows. The day reaches ~56 min and the week reaches 18 sets. | Scroll the list once for arms. The day selector, minutes and Week stay put. | 7 |
| 2 → Lower → Back Squat → Romanian Deadlift → Leg Extension → Seated Leg Curl → Standing Calf Raise | Five lifts, ~46 min. Two days filled, 33 sets. | A short scroll reaches calves. The week count stays visible. | 7 |
| 3 → Copy day → Upper | Day view opens with all six lifts. The pair becomes Upper A and Upper B. Week reaches 51. | Source rows show day number, name and minutes. The copy opens at the first lift. | 3 |
| Barbell Bench Press → Swap → Incline Dumbbell Press | Same slot, 3 × 8–12. Upper A still opens with bench at 6–10. | One sheet changes view. Scroll among same-movement options if needed. Return to the changed row. | 3 |
| 4 → Copy day → Lower | Lower B opens at ~46 min. Week reaches 66. | Three source rows fit. Lower A stays intact. | 3 |
| Seated Leg Curl → Swap → Lying Leg Curl | 3 × 10–15 in the same position. | Scroll to the fourth lift if needed. Swap returns there. | 3 |
| Reorder → Romanian Deadlift → position 1 | The hinge moves above the squat. Reorder ends. | Numbered destinations replace the rows in place. The moved lift keeps focus. | 3 |
| Romanian Deadlift → + → Done | 4 × 8–12. Lower B goes from ~46 to ~49 min. Hamstrings go from 12 to 13 direct sets. | Stepper and Done stay above the safe area. The numbers change in place. | 3 |
| Week → Save plan | Four day rows and the first muscle totals. Scan the rest, then save. | Four compact rows, then scroll through direct sets and settings. Save stays fixed. | 2 |
| **Total** | **22 lift entries, 67 sets, ~207 min** | **Same taps, more vertical scrolling** | **36** |

Eight different lifts spread over four blank days can take **15 taps** if all are in Browse. Two to enter, eight picks, three day changes, Week and Save. Add one per optional day label. Count scrolling and reach separately when testing. A long hunt through a list would defeat that number.

**Day details.** A numbered line connects lifts in training order. Tap the lift for sets (1–10), the library rep range, weight step, Swap, Move to day and Remove. Additions start at three sets, two for maintenance priority. Above six, keep the existing suggestion to split the work. Plus and minus preview the totals. Done commits, Back cancels an unfinished adjustment. A swap keeps sets and takes the new lift’s range and increment. The builder changes only this occurrence. Move to day offers the other days with their resulting minutes. A day that already contains the lift says so and can’t receive it twice.

In a later release, put common ranges, custom whole-number bounds and **Use library range** in that same sheet. Tap **6–10** instead of accepting **8–12** on Lower B’s RDL during the open edit above, one extra tap with visible presets. Lower A stays at 8–12. Until targets can honor that choice everywhere, show the range as plain text.

**Week details.** The four rows read “Upper A · 18 sets · ~56 min”, “Lower A · 15 · ~46”, “Upper B · 18 · ~56”, “Lower B · 16 · ~49”. At 320, put sets and minutes together below long names. Tap any day to return. Reorder days with the same source and destination taps. Time limits stay with calendar positions. Add an empty day up to six, or remove down to two with Undo. Copy only into an empty day. Give copied lifts fresh identities and copy their prescriptions. Auto-letter only names Formline supplied. Let the lifter rename the split here.

Under **Direct sets per week**, back has 12, quads 12, hamstrings 13, chest 6, side delts 6, biceps 6, triceps 6 and calves 6. Show the other muscles too, with **Also trained** separate. Tap chest to see “Upper A 3 · Upper B 3” and jump straight to either press. The lifter sees where those six came from and can deliberately leave them there.

**Save once.** Require populated days, valid prescriptions and known lifts. Preserve the explicit choice to accept a missing focus muscle. Show training settings, equipment conflicts and any time overrun before commitment. With history, surface **Choose myself** or **Use past lifts** for starting weights. When replacing an existing block, confirm once at the point of replacement, in red, with “Your next workout will be Upper A. This ends the current block. Past workouts stay in History.” Cancel keeps the draft. Save through the usual new-plan path. Land on Today with **Start Upper A**. No automatic workout start. A missed Monday changes nothing about which workout is next.

### If the gym interrupts

Keep one auto-saved draft per local profile on this device, apart from the live plan. Persist each committed pick, position, view and filter. Back leaves safely. **Resume split · 2 of 4 days** returns to the last destination and scroll anchor without reopening a keyboard. Discard or replace a draft only by explicit choice. If storage fails, say “Draft hasn’t saved. Keep this open and retry.” Never clear it until the plan save succeeds. If another device changed the active block, show the newer block before replacing it. A draft stays local. Accepted plans use normal backup and account sync.

**“I can’t find my lift.”** First distinguish “Needs an incline bench” and “On your avoid list” from a genuine miss. Offer an explicit equipment change or Allow again. For “belt squat”, offer **Keep ‘Belt squat’ in draft**. This puts an unresolved line where it belongs, excluded from sets and time, with “1 lift uncounted” beside Week. Tap it to choose an actual library lift or remove it before activation. Never log a belt squat as a back squat by default. A future custom lift needs its own stable identity, primary muscle, equipment, loading and increment, range, side handling and timing assumption. Preserve it in History, restore and sync. Withhold close-match and overlap claims until there’s movement data.

## What help earns its place

Show one relevant observation at a time, beside the choice it affects. Finish the week before calling out omissions. Open Week early and see counts, including zeroes, without a wall of warnings. Put all remaining observations under the affected day or muscle. Each suggestion opens a preview with a specific action and a way to keep the original. No grade for the split.

| Question | What the phone can tell me | How far to trust it |
|---|---|---|
| Did I miss something? | “Hamstrings have no direct sets. Add to Lower B.” | Exact for primary muscles. Surface gaps only for intended work. Show indirect work separately. |
| Is that enough? | “Chest · 6 direct sets. Standard starts at 12.” Expand for “Planning range 4–24. Three sets on each upper day.” | Exact count, approximate guidance. Use current goals, experience, recent sets, cut and focus rules. The example uses the intermediate chest guardrails. A starting target differs from a floor. |
| Will it fit? | “~49 min · 4 over. One fewer RDL set saves ~3 min.” | Recalculate the actual edit, including warm-up, changes, rest and both sides. No prediction of a queue for a rack. |
| Am I repeating myself? | “Three chest presses, 9 sets on Upper A. See other chest lifts.” | New rule over the same primary muscle and movement pattern. Show the names. Three variants can be intentional. |
| What goes first? | “Curls come before rows. You may get fewer reps on rows. See suggested order.” | Use the existing precedence and order rules. Preview the whole sequence. Apply only on request. |
| Could another day take this? | “Move Cable Curl to Lower A? Upper A 56 → 49 min. Lower A 46 → 53. Biceps stay at 6.” | New comparison of valid moves. Prefer a compatible day with room. Show any change to the day’s focus. Respect duplicates. |
| Will I recover? | “Quads on Sunday and Monday. Review spacing.” Without dates, “Days 2 and 3 both train quads. Rest days unknown.” | Check the wrap into the next week. Only explicit weekdays establish adjacency on a calendar. Actual readiness comes from training feedback. |
| Can I do it here? | “Lat Pulldown needs a pulldown station. See alternatives.” | Use equipment, stations and exclusions. Rank same-muscle, same-movement swaps first. Say when only different movements remain. |

Use the same [time and set calculations](../../src/planning/dose.ts), [volume assumptions](../../research/volume/01-volume-levels.md), [movement data](../../src/movements.ts), [order advice](../../src/setup/order.ts) and [swap ranking](../../src/setup/equipment.ts) as Plan. Show the week actually picked. Running the generator to judge a different week would give misleading totals. Count immediately. Use the existing worker for more expensive checks, discard stale replies and fall back to local calculation. If advice is unavailable, retain the draft, counts and editing. Never show an old result as current.

### Why I’d leave out the agent

An agent’s strongest case is understanding an imprecise request. It could ask which lift is untouchable, unpack “bring up rear delts but keep it to 45 minutes”, or recognize “the one where I face the pad and open my arms”. It could explain why someone might prefer a third press over a fly. A short alias list won’t cover everyone’s vocabulary.

The phone can get surprisingly close where the answer affects the plan.

- **Intent.** Tap Rear delts → Find room, set 45 minutes, choose a day. Compare a small set of additions, moves and reductions. On Upper A above, replacing raises with Reverse Pec Deck saves no time. Moving curls and pushdowns to Lower A as well gives **42 and 60 minutes**. Show “Side delts −3, rear delts +3”. If 45 applies to *every* day, reject that option as a fit. Say “Lower A would still be 15 min over.” Never quietly sacrifice another priority.
- **Explanation.** A sentence with the exact before and after, the exercise lost and the reason is enough for most decisions. Conversation becomes useful when the constraint is personal, ambiguous or outside the data.
- **Recall.** Aliases, equipment and muscle narrowing plus short movement descriptions can suggest Reverse Pec Deck. A model may interpret a stranger description better. Either way, the lifter must identify the actual lift before it enters progression.

**Incremental inference cost is zero per plan for all accounts.** No model, key, inference server, download or budget cutoff. No prompt, search or draft leaves the device. The installed offline app has the same builder. A hosted assistant would add a paid, online path for the least frequent part of this task. A bundled model would spend phone storage and startup time to interpret a small catalog.

Revisit only if observed builds repeatedly stall on describing a lift or expressing several competing constraints after these controls exist, and a trial beats the controls on completed, correct plans. Require either a capable offline model proven on the smallest supported phone or explicit approval for a capped service and opt-in data sharing. Even then, let it translate intent into a proposed edit. Keep arithmetic, validation and acceptance local.

## What should feel exceptional

1. **The list stays still.** Tap bench, row and pulldown in rhythm. Three marks appear, the estimate reaches 35, and the next lift is exactly where your eye left it. No sheet closes. No recommendation inserts itself under a finger.
2. **The second half of the week appears in two copies.** Switch to an empty destination, copy, change one press. See A and B diverge without wondering whether A changed.
3. **The numbers answer back.** One extra RDL set changes 46 to 49 and 12 to 13 together. Undo returns both numbers and focus to the lift.

Use the [shared foundation](../v6/building.md). Stone canvas, one paper list, Manrope names, Barlow Condensed numbers and one moss action. **See day** in Lifts, **Add lifts** in Day, **Done** in an adjustment, **Save plan** in Week. The day count itself is the opening action. Use Page, peer selectors, a single opaque Sheet with Back, and InlineStatus in the vacated row for removal or under the affected row for Undo. No floating obstruction. Put the name, limit and count each in one place. Keep the navigation, day targets and 48 px action fixed within each view.

At 320 use 14 px gutters, at 390 use 20. Six day targets fit at 48 px each even in 292 px. Use a 4 + 3 layout for seven weekdays. Wrap names and move numbers below them before shrinking anything. Keep every target at least 44 × 44. With the keyboard up, the query replaces the title and filter rows. Keep the destination and Week above the keyboard. At enlarged text let the list yield space and keep the active field and action reachable. Only overflow scrolls.

Contact tint immediately, mark in 100 ms, selector in 160 ms, anchored reorder in 180 ms. Use the shared sheet motion. Only transform and opacity move. A second tap redirects motion immediately. Reduced motion keeps instant marks and spoken results. Restore focus and position on Back. No moving controls, stacked arrows, progress steps or chat transcript. The lift list is the work.

Treat **9/10 as a release test**, not a score for this proposal. Repeat the build on both sizes in WebKit and Chrome and one-handed on a real phone. Include rapid toggles, six days, long names, 200% text, keyboard return, reduced motion, offline reload, failed save and Undo. Check for accidental taps, lost focus and drift above 1 px. Compare the saved week, first targets, next-week progression, swaps and restored backup with an equivalent edited plan. Follow the [full scoring gates](../v6/direction.md) before claiming a pass.

## What to ship

**First release.** Blank 2–6 day week, quick naming, persistent multi-pick, filters and aliases, day copy, reorder, sets and increments, library ranges, swaps, unresolved draft lines, local resume, live time and muscle totals, existing checks and safe activation. Keep the current Plan format, training queue and progression. Use a plain reason such as “You chose these workouts.” Remove inherited generator explanations. Preserve IDs while editing a day, issue new IDs for copies, count one completed pair once and require approval for later set changes as today.

**Next.** Named templates and copying the current plan, richer movement descriptions, redundancy and move comparisons, then Find room. Personal rep ranges need a separate change. Today a [slot](../../src/model.ts) has no range and [progression](../../src/progression.ts) reads the library at multiple points. Carry an optional range through the editor, targets, history snapshots, swaps, deloads, backup and sync. Preserve existing progression exceptions and defaults on old plans. Test the same lift with two different ranges before shipping the control. Add true custom lifts only once their entire training history can travel with them.

### Decisions for Aman

| Decision | My vote |
|---|---|
| Would you actually run your split for a block with the library rep ranges? | Ship with those ranges first. If heavy and light versions of the same lift are essential to your own split, bring per-day ranges into the first release. |
| Which missing lifts would stop you using the builder? | Add your must-haves to the curated library first. Keep unknown names in drafts until they have real training data. |
| Should Formline ever change a hand-built week to make it fit? | Only after you see and accept the exact change. Keep shortfalls advisory and retain explicit acceptance for missing focus work. |
