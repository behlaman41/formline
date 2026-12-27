# How RP and MacroFactor build a training week

27 December 2026 · Public behavior, source observations and Formline decisions

## What we can verify

**RP Hypertrophy.** [The official builder guide](https://help.rpstrength.com/hc/en-us/articles/43746837058583-Building-a-Mesocycle) describes choosing training days and muscles by priority, then filling in exercises. The public web client exposes enough of that process to distinguish two decisions. It assigns training opportunities to muscles and then recommends exercises for those slots. A slot is one exercise entry. It can contain several working sets.

**MacroFactor Workouts.** The [published split menu](https://macrofactor.com/mm-sept-2026/) is unusually helpful for this case. A four-day user can choose push, pull, legs and accessories, or separate hinge and squat days alongside push and pull. Three and six days support standard push/pull/legs. Five days can use push, pull, hinge, squat and accessories, or combine push/pull/legs with upper and lower. Six days also support push, pull, hinge, squat, upper and lower.

[Smart Generation](https://help.macrofactorapp.com/en/articles/285-create-a-new-program-via-smart-generation) lets the lifter allocate five priority points and deprioritize up to five groups. Training days, duration, gym equipment, experience, structure and deload preferences inform the plan. See also [generation inputs](https://help.macrofactorapp.com/en/articles/370-what-information-does-macrofactor-workouts-use-to-generate-my-program). The [progression guide](https://help.macrofactorapp.com/en/articles/305-understanding-and-using-smart-progressions) describes adjusting load and reps using performance, target effort and rep ranges. It distinguishes previous entries from suggestions and supports [custom programming](https://help.macrofactorapp.com/en/articles/387-will-smart-progression-work-with-altered-or-customized-programs).

No MacroFactor Workouts package was available in the project or local application and download locations checked. These are documented capabilities. The exact scores, constraints, training data and server behavior remain unknown.

## What the RP client revealed

I traced the calls feeding the builder and exercise recommendations in the public JavaScript linked from [RP's web app](https://training.rpstrength.com/), which RP identifies in its [access instructions](https://help.rpstrength.com/hc/en-us/articles/44870341264407-Sign-In-and-Download-the-App). This describes that one client version. There was no account access, private data, backend inspection or live account experiment.

1. **Choose frequency.** In the builder path reviewed, two to six training days and ordered groups for emphasis, growth and maintenance feed a rule table. The first half of the emphasized list, rounded down, gets a distinct higher tier. A fixed muscle category, the tier and available days affect the number of weekly exposures.
2. **Allocate slots.** The number of exercises then depends on those inputs. A muscle can occupy two slots on one day. The weekly layout favors separation around a repeating week, including the last-to-first gap. It uses differences in day size to break ties, distributes slots in rotation and flags days above nine exercises. These criteria can produce a mixed day even when total workload is well distributed.
3. **Fill slots.** The separate recommendation path filters by muscle and equipment, and uses equipment and position in the workout and week in ranking. It tries to avoid an identical same-day exercise, multiple barbell lifts for one muscle and the most recent subtype for that muscle. It relaxes filters when choices run out and samples among the highest-ranked fifth, rounded up. Repeating one set of inputs may therefore yield different lifts.
4. **Progress after training.** RP's [progression documentation](https://help.rpstrength.com/hc/en-us/articles/43549477104151--Grow-Maintain-and-Emphasize-Progressions) separately explains volume and recovery responses by priority. The two builder paths do not establish the full progression formula. [Exercise selection](https://help.rpstrength.com/hc/en-us/articles/44224213235479-Exercise-Selection) also leaves room for lifter choice.

### An order-sensitive example

Reading the table for four training days and two emphasized groups gives the following prediction. RP's shoulders category covers more than Formline's side delts. These numbers are derived from the inspected code, with no claim that they describe the user's own plan.

| Emphasis order | Shoulder sessions / exercise slots | Calf sessions / exercise slots |
| --- | --- | --- |
| Shoulders, calves | 4 / 8 | 2 / 3 |
| Calves, shoulders | 3 / 5 | 3 / 6 |

This distinction matters. Increasing the number of slots can lead to two different variants of the same movement. We can increase weekly work by spreading sets and varying exercises between days instead. Formline gives the same priority to all muscles marked Focus. Tap order has no hidden meaning.

### Evidence record

The [public client artifact](https://training.rpstrength.com/assets/index-36e2adef.js) was 3,021,265 bytes, SHA-256 `fe02fc96fd027d55461be0bad514cbffb66604e5129af3be62777adeb0dd43c6`. The artifact may change or disappear. Static source reading covered builder and selector call sites near character offsets 2488816, 2488921 and 1798800, with the ID mapping near 196300. REA parsed two contiguous excerpts at half-open character offsets [2478367, 2482608) and [1679353, 1680529). The excerpts totalled 5,417 bytes. REA reported 1,868 syntax nodes, no parse failures and 482 semantic unknowns. Isolated excerpts leave dynamic behavior and external references unresolved. The rules above are observations from manual tracing, with REA providing syntax analysis only. No third-party program code is included in Formline.

- REA evidence `ev_f45e6d2287855ca55a6f59f1d996aa71a882d56080020d5d2a3463bb7702a191`
- Summary view `ev_fa65092ff37c124a30fb497957101bb620a35e19cb07051df34214b64a2fd3f0`

## Decisions for Formline

- For specialization, choose coherent workout themes first. Aim for chest, triceps and a side-delt raise on push, back and biceps on pull, and lower-body work including calves on legs. A fourth day can absorb priority work. Time and equipment still constrain the result. An accessory session can consist entirely of isolation work.
- Limit lateral raises, curls and calf raises to one each per generated focused day. A [trained-participant trial](https://pubmed.ncbi.nlm.nih.gov/40692697/) found similar results from dumbbell and cable raises under matched conditions. It did not test doing both together. [RP's guidance](https://rpstrength.com/blogs/articles/side-delt-hypertrophy-training-tips) permits more than one. The limit reflects this user's preference. [A split versus full-body review](https://pubmed.ncbi.nlm.nih.gov/38595233/) found comparable growth at matched volume.
- Prefer complementary presses and a fly when chest volume warrants it. Pressing already contributes to anterior-delt work. Preserve an explicit request for direct front-delt work. Keep indirect work distinct from direct sets.
- Preserve logs across new plans. Offer a separate choice to use past lifts as starting points. Treat discomfort signals separately. Keep subsequent progression tied to the actual sets logged.
- To test remaining hypotheses with future opt-in examples, hold equipment, time and experience constant. Change just priority order, day count or one unavailable lift. Compare themes, per-muscle exposure, direct sets, exercise families and starting targets separately. Repeat each condition because exercise selection can vary.
