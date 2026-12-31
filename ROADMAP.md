# Formline roadmap

Formline is in use. What works today is in the [guide](docs/GUIDE.md), and what changed is in the [changelog](CHANGELOG.md). There are no dates here: one person maintains it.

## Open

**On real phones.** Everything has been tested in desktop Chrome and WebKit at phone size, mostly with synthetic data. Still to be checked and recorded on iPhones and Android phones:

- Installing from the home screen, starting in airplane mode, and a whole workout logged with one hand
- Planned against actual workout length, and whether the targets suit
- Passkeys from different providers, and a real conflict between two phones
- Screen readers, the phone's own keyboard, and speed on older phones

**In the app**

- Rest presets, gym profiles and notes on an exercise, planned after V4

**Personalized split.** Implemented and awaiting review in a pull request. Not released. Requirements PS1 to PS4 are in the [spec](.specs/mvp/spec.md#personalized-split-extension), and the [tasks](.specs/mvp/tasks.md#personalized-split) name the tests.

| Milestone | Check | State |
|---|---|---|
| PS1 Experience and volume | Answer three questions, or I’ve never lifted, and see a level and volume without entering weekly sets | Implemented, awaiting review |
| PS2 Split options and templates | Compare two or three weeks with a reason for the recommended one, and fill a template without its layout changing | Implemented, awaiting review |
| PS3 Starts, drafts and Back | Reach the three starts from the first screen and New plan, replace a draft only after a yes, and open a suggestion in the builder | Implemented, awaiting review |
| PS4 First weight | Get a first weight for bench press or back squat from a recent set, with nothing saved | Implemented, awaiting review |
| Extra-set hold | An extra set is held when steady logged time says the day would run past its limit | Implemented, awaiting review |

**Running it**

- [Not there yet](docs/DEPLOY.md#not-there-yet) in the deploy guide: automatic backups away from Fly.io, e-mail recovery and a second machine

An idea that is not here is welcome as a [feature request](https://github.com/behlaman41/formline/issues/new?template=feature.yml).

## How it got here

The rest of this page is the plan of the first four versions, from 24 to 27 December 2026, as it was kept at the time. Later work is in the changelog.

### MVP

**Local MVP implemented.** Aman selected Neon C. The [refined prototype](design/round-4/neon.html) covers editing a plan and logging one exercise. The [build contract](.specs/mvp/build.md) carries this design through to the working app.

| Phase | Requirements | Observable outcome | Evidence | Status |
|---|---|---|---|---|
| M0 Direction | REQ-001 | Choose a visual direction and demonstrate the core workflow | [Design decision](.specs/mvp/decisions.md) | Direction selected, prototype tested |
| Research | REQ-002 to REQ-004, REQ-008 to REQ-011 | Review goal allocation, progression examples and user control over changes | [Training Methodology v1](research/hypertrophy/training-methodology-v1.md) | Six reports complete. Guided autonomy selected under delegated authority |
| M1 Plan | REQ-002 to REQ-004 | Enter goals, see a suggested split with reasons, edit and save it | AC-002 to AC-004 | Implemented |
| M2 Train | REQ-005 to REQ-007 | Log a full session offline, reload mid-session, then see the next one | AC-005 to AC-007 | Implemented |
| M3 Progress | REQ-008 to REQ-011 | Finish a block week and see explained targets, through to the deload | AC-008 to AC-012 | Implemented |
| M4 Keep | REQ-012, REQ-013 | Install on a phone, export data and restore it | AC-013, AC-014 | Backup verified. Physical installation pending |

Independent local QA is complete. The rebuilt release ZIP, which is not in the repository, matches the tested production build. The next field check is to install from a stable HTTPS address on a phone, open the app from its home-screen icon in airplane mode and complete a workout.

See [validation](.specs/mvp/validation.md) for current results.

### Programming V2

The [decision record](research/programming-v2/10-design-decisions.md) applies the [independent program review](research/programming-v2/07-independent-review.md) and [controlled comparisons](research/programming-v2/09-controlled-comparisons.md). Only new proposals and explicit edits should change training order. Continue an active block without rewriting its history.

| Phase | Requirements | User check | Status |
|---|---|---|---|
| Research | REQ-002–004, REQ-008 | Compare the same work with different placements and challenge proposed weeks | Complete |
| V2.1 | REQ-003–004, REQ-008 | Compound opener and focus order, manual control, new comparisons when earlier lifts change | Passed locally |
| V2.2 | REQ-002–003 | Per-day times, actual weekdays, setup requirements and truthful shortfalls | Passed locally |
| V2.3 | REQ-009–011 | Show contributing work separately, explain holds and protect related muscles | Passed locally |
| V2.4 | REQ-005–007, REQ-012–013 | Check old backups, workout continuity, offline updates and the final package | Passed locally |


The [V2 verification record](.specs/mvp/validation.md#v2-planner-and-integration-review) covers 978 unit and simulation checks, 104 browser checks including the V1 upgrade, and two synthetic profile sweeps. The next field check is to compare predicted and actual duration, performance and comfort on the lifter’s own schedule. Existing blocks retain their approved exercise order.

### V3 · Focused programming

| Milestone | Check | State |
|---|---|---|
| V3.1 | AC-015–016. Select Focused and verify the two named priorities, session themes, order and constraints. | Passed locally |
| V3.2 | AC-017. Replace a plan with and without using earlier loads and reopen it. | Passed locally |
| V3.3 | AC-018. Verify the quieter plan and workout screens, target details and offline upgrades. | Passed locally |
| V3.4 | Compare estimated duration and actual training experience on the phone. | Field check open |

See the [product research](research/programming-v3/02-rp-macrofactor.md) and [V3 checks](.specs/mvp/validation.md#v3-focused-planner-and-mobile-screens). The local preview serves V3. Previous plans remain intact until explicitly changed.

### V4 · Readability and workout flow

1. Carry Fable's type, spacing and quiet palette from priorities through Today and the workout summary. Check saved plans and manual edits.
2. Pair Neon's working sets with the direct numeric editor. Check draft, previous work, recovery, undo and left/right logging at phone widths.
3. Allow a same-muscle substitution for the current workout. Verify offline resume and the original lift on the next pass.
4. Validate offline upgrades and package the local production build.

All four passed locally on 27 December 2026. See the [V4 checks](.specs/mvp/validation.md#v4-readability-and-workout-flow). The local preview serves V4. The next field check is a real session on the phone, judging readability at arm's length, one-handed logging and the swap flow with gym equipment. Next in line are V4.1 (rest presets, gym profiles, exercise notes) and V4.2 (reminders).
