# Design

How Formline came to look the way it does: every direction that was tried, and the screens that ship today.

**The app follows [v6/direction.md](v6/direction.md).** It says what each screen and control must be, and has the scorecard they are judged by. It builds on the combined V4 study, which itself goes back to the third design of round two. For work on a screen, read the direction and then [Building on the foundation](v6/building.md).

[From mock-up to app](#from-mock-up-to-app) · [History](#history) · [Folders](#folders) · [Looking at the prototypes](#looking-at-the-prototypes)

## From mock-up to app

On the left the combined study of 27 December ([prototype](v4/combined/index.html)), on the right the app at 0.8.0. All training data is made up. The app has a light theme only.

|                                                                                                                             | Mock-up                                                                                                                       | The app today                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Priorities.** The tiles stayed, and now say which muscles are off. One instruction is left                                | <img src="v4/combined/priorities.png" width="260" alt="Mock-up of the priorities step, with side delts and calves selected."> | <img src="../docs/images/app/setup-priorities.webp" width="260" alt="The priorities step in the app, with chest and rear delts selected.">                  |
| **Plan.** Each day still shows its minutes. A line above the button says what did not fit, and leads to a remedy            | <img src="v4/combined/plan.png" width="260" alt="Mock-up of a proposed plan with four training days.">                        | <img src="../docs/images/app/setup-review.webp" width="260" alt="The proposed plan in the app, with four training days and a note that 81 of 82 sets fit."> |
| **Today.** The Start button is lower and the week takes one line. Weights stand beside the lifts                            | <img src="v4/combined/today.png" width="260" alt="Mock-up of Today with a Push workout.">                                     | <img src="../docs/images/app/today.webp" width="260" alt="Today in the app, with an Upper workout of five exercises.">                                      |
| **Workout.** Large figures over their controls and a button that says what it records are as drawn. The set list is plainer | <img src="v4/combined/workout.png" width="260" alt="Mock-up of a workout, with set 1 saved and set 2 being edited.">          | <img src="../docs/images/app/workout.webp" width="260" alt="A workout in the app, with set 1 saved, the rest timer running and set 2 being edited.">        |
| **Summary.** What comes next moved up, and best sets say what was gained                                                    | <img src="v4/combined/summary.png" width="260" alt="Mock-up of the summary of a finished workout.">                           | <img src="../docs/images/app/summary.webp" width="260" alt="The summary in the app, with best sets and the reps gained.">                                   |

### Screens that were designed in the app

These had no mock-up of their own. They follow the direction, and the builder a [written proposal](builder/proposal.md).

| Pick lifts                                                                                                                                  | A day                                                                                                   | The week                                                                                                                           | Review my week                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="../docs/images/app/builder-lifts.webp" width="200" alt="Picking lifts in the builder, with time and weekly sets below the list."> | <img src="../docs/images/app/builder-day.webp" width="200" alt="One day of a split in training order."> | <img src="../docs/images/app/builder-week.webp" width="200" alt="The week of a split, with four days and direct sets per muscle."> | <img src="../docs/images/app/builder-review.webp" width="200" alt="The review of a week, with one thing to consider, and links for why and to keep it as it is."> |

| Plan                                                                                          | Swap                                                                                                    | Trend                                                                                                               | Welcome                                                                                                 |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| <img src="../docs/images/app/plan.webp" width="200" alt="The Plan tab in week 4 of a block."> | <img src="../docs/images/app/swap.webp" width="200" alt="Swapping an exercise, closest matches first."> | <img src="../docs/images/app/history-trend.webp" width="200" alt="Total work of one exercise over three workouts."> | <img src="../docs/images/app/welcome.webp" width="200" alt="The first screen on a site with accounts."> |

## History

Three AI agents, called Opus, Fable and Neon here, made competing designs from the same brief, and the owner chose. For V4 they worked without seeing each other's.

### 1. Three first ideas

24 December · [round-1](round-1/) · [side by side](round-1/comparison.html)

| Opus                                                                                                                                            | Fable                                                                                                                             | Neon                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| <img src="../docs/images/design/round-1-opus-plan.webp" width="200" alt="Blue and white plan screen with very large type and a drawn barbell."> | <img src="../docs/images/design/round-1-fable-plan.webp" width="200" alt="Dark plan screen with serif type and orange.">          | <img src="../docs/images/design/round-1-neon-plan.webp" width="200" alt="Pale plan screen with body diagrams and a chart."> |
| <img src="../docs/images/design/round-1-opus-workout.webp" width="200" alt="Blue workout screen with a loaded barbell.">                        | <img src="../docs/images/design/round-1-fable-workout.webp" width="200" alt="Dark workout screen with large numbers and orange."> | <img src="../docs/images/design/round-1-neon-workout.webp" width="200" alt="Pale workout screen with a barbell diagram.">   |

Strong characters, and more decoration than someone between two sets needs.

### 2. The same brief, quieter

24 December · [round-2](round-2/) · [side by side](round-2/comparison.html)

| Opus                                                                                                                                | Fable                                                                                                                      | Neon, chosen                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="../docs/images/design/round-2-opus-plan.webp" width="200" alt="Light plan screen with soft blue bands.">                  | <img src="../docs/images/design/round-2-fable-plan.webp" width="200" alt="Dark, quiet plan screen.">                       | <img src="../docs/images/design/round-2-neon-plan.webp" width="200" alt="Pearl plan screen with moss green.">                                       |
| <img src="../docs/images/design/round-2-opus-workout.webp" width="200" alt="Light workout screen with a table of sets and a dial."> | <img src="../docs/images/design/round-2-fable-workout.webp" width="200" alt="Dark workout screen with a dial for weight."> | <img src="../docs/images/design/round-2-neon-workout.webp" width="200" alt="Pearl workout screen with a list of sets and an editor at the bottom."> |

The owner [chose Neon's](../.specs/mvp/decisions.md): moss on pearl, the list of sets, and an editor at the bottom where a thumb reaches. The colours and that arrangement are still there.

### 3. The chosen design, refined

24 December · [round-3](round-3/neon.html), then [round-4](round-4/neon.html) with its [checks](round-4/verify.mjs)

| Plan                                                                                       | Workout                                                                                          |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| <img src="../docs/images/design/round-4-plan.webp" width="200" alt="Refined plan screen."> | <img src="../docs/images/design/round-4-workout.webp" width="200" alt="Refined workout screen."> |

An interactive prototype: change a plan, log an exercise, finish. The first three versions of the app were built from round 4. Their screens are in the [experience review](../research/experience-review/recommendations.md).

### 4. Three studies for V4

27 December · [v4](v4/README.md) · [brief](v4/BRIEF.md) · [interactive comparison](v4/compare.html) · [all stills](v4/screens.html)

| Opus                                                                                   | Fable                                                                                                | Neon                                                                                           | Combined, chosen                                                                                               |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| <img src="v4/screens/opus/workout.png" width="200" alt="Opus: large weight and reps."> | <img src="v4/screens/fable/workout.png" width="200" alt="Fable: connected markers beside the sets."> | <img src="v4/screens/neon/workout.png" width="200" alt="Neon: closest to the earlier screen."> | <img src="v4/combined/workout.png" width="200" alt="Combined: Fable's type and sequence, large direct entry."> |

The combined study takes Fable's type, spacing and set sequence, Neon's working sets, and direct entry of large numbers. `v4/qa` has the app as it was built from it.

### 5. New parts in the same language

27 December · [v5/accounts](v5/accounts/), [v5/swap](v5/swap/), [v5/volume](v5/volume/)

Captures of accounts, swapping and volume levels as they were first built, at 320 and 390 pixels. There were no separate mock-ups. V6 has since changed these screens.

### 6. Touch, motion and every screen again

27–29 December · [v6](v6/direction.md)

The app worked but did not feel like one made with care. A [critique](v6/round-0/critique.md) scored it 5.0 out of 10 and the direction was written from it, with a fixed scorecard. Then came [the brief for the screens](v6/round-1-screens.md), a [review at 6.0](v6/round-1/review.md), and [round two](v6/round-2.md). The second review gave 8.3 and led to round three. It was not kept as a document. [The tools](v6/tools/README.md) photograph, film and measure the app for these reviews.

### 7. Build my own split

28–30 December · [builder](builder/proposal.md)

A written proposal with the exact taps, then the [build log](builder/build-log.md), [how it joins the app](builder/integration.md) and [its checks](builder/validation.md). The day-by-day flow and the review of the week came after these documents. Their screens are above.

## Folders

| Folder                                   | What it is                                               | State                                    |
| ---------------------------------------- | -------------------------------------------------------- | ---------------------------------------- |
| [round-1](round-1/), [round-2](round-2/) | Three designs each, and a page to compare them           | History                                  |
| [round-3](round-3/), [round-4](round-4/) | The chosen design as a prototype                         | History                                  |
| [v4](v4/README.md)                       | Three studies and the combined one                       | History, and the root of today's look    |
| [v5](v5/)                                | Captures of accounts, swap and volume as first built     | History                                  |
| [builder](builder/proposal.md)           | Proposal, log and checks of the split builder            | The proposal describes the first version |
| [v6](v6/direction.md)                    | Direction, scorecard, shared controls, tools and reviews | **Current**                              |

Records are not rewritten. Where one refers to captures that were too large to keep, it says so at the top.

## Looking at the prototypes

GitHub shows the source of an HTML file, not the page. Clone or download the repository and open the file in a browser. Each prototype is one file and needs no server and no connection. They were drawn for a phone, 390 pixels wide.

The prototypes contain the fonts Fraunces, DM Sans, Manrope and Barlow Condensed, which are under the [SIL Open Font License](https://openfontlicense.org), not Formline's MIT licence.
