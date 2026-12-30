# Research

Where Formline's training rules come from. Each question was researched and reviewed before the rules changed. The reports say what is supported by a study, what is a company's published advice, and what is Formline's own judgment.

Three things to know when reading them:

- **They are dated records**, not current documentation. Code they quote may have changed. The rules as they are now are in the code, and [decisions.md](../.specs/mvp/decisions.md) and the [guide](../docs/GUIDE.md#how-plans-and-targets-are-made) describe them.
- **Every training log in them is synthetic.** No plan here was tested on people, and no report predicts anyone's results.
- **They are not medical advice.** Formline is independent. It takes ideas from published RP Hypertrophy principles and has no affiliation with RP or MacroFactor.

## Training

| Folder                                                                   | Question                                                                                                                                                         | What it led to                                                                                                          |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [hypertrophy](hypertrophy/training-methodology-v1.md) · 24 December      | How should goals, volume, effort and logged results become a plan? Five reports, an [independent review](hypertrophy/06-independent-review.md) and a methodology | Reps before weight, set changes only when accepted, no missed-day debt, a movable lighter week                          |
| [programming-v2](programming-v2/00-brief.md) · 26 December               | Can a priority muscle get more work without its isolation exercise opening every workout?                                                                        | Compound lift first, real weekdays and equipment, honest shortfalls: [decisions](programming-v2/10-design-decisions.md) |
| [programming-v3](programming-v3/01-focused-sessions.md) · 26–27 December | What does a coherent push, pull or legs day look like with priorities? What do [RP and MacroFactor](programming-v3/02-rp-macrofactor.md) do?                     | **Focused** weeks                                                                                                       |
| [volume](volume/01-volume-levels.md) · 27 December                       | How many weekly sets should a plan start from, and up to where?                                                                                                  | Lean, standard and high, with each number and its source                                                                |

## The app

| Folder                                                                  | Question                                                                  | What it led to                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------ |
| [experience-review](experience-review/recommendations.md) · 27 December | What gets in the way on the screens of V3? With screenshots of every step | The [V4 studies](../design/README.md#4-three-studies-for-v4) |
| [performance](performance/results.md) · 28 December                     | Why does a long log open slowly on a phone?                               | Work done once instead of repeatedly, and one script file    |

## Checks you can run

These generate weeks with the app's own code and compare them with the rules. Run them from the project folder after `npm ci`.

| Command                                        | Checks                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `node research/programming-v2/check-plans.mjs` | Eight example lifters. `--scheduled` and `--matrix` sweep many more                         |
| `node research/programming-v3/check.mjs`       | Focused weeks                                                                               |
| `node research/volume/check.mjs`               | Volume levels                                                                               |
| `node research/review/check.mjs`               | That no change the builder's review offers makes a week worse. `1 4` runs the first quarter |
| `node research/swaps/check.mjs`                | Prints the closest alternatives for every exercise, to read                                 |
| `node research/performance/measure.mjs`        | Speed in Chrome, slowed four times. Needs a quiet machine                                   |

`placement-check.mjs` and `early-focus.mjs` in `programming-v2` belong to reports 08 and 09 and are kept with them.
