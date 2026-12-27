# Formline V4 · Visual studies

[Open the interactive comparison](compare.html) in a browser. The comparison is one portable file. It can run without a network connection. The three studies are isolated from the training log.

- Select **Priorities**, **Plan**, **Today**, **Workout** or **Summary** to start each design at the same moment.
- Select a designer to enlarge just that version. **Compare** shows all three on wider screens. On a phone, use the designer buttons.
- Change the phone size to see the same controls at 390 × 844 or 320 × 568. The displayed frame scales down if space is limited.
- Each study responds independently. Selecting a screen again or using **Reset** restores the starting example in every study.

## What to try

1. Check that you can tell which muscles are prioritized before scrolling. Open the plan and find the day that nearly fills its time allowance.
2. Start Push. Find the saved set, the live draft and the next exercise without opening another screen.
3. Change the second set from 25 kg × 8 to another weight and rep count. Choose your effort, log the set, then try Undo.
4. Finish and look for the one thing you need to remember before the next Push session.

These are short prototypes with synthetic data. The first set is already saved on entry. The summary demonstrates a complete 20-set workout even when you skip ahead. The exercise planner, progression engine and saved state in Formline are unchanged. Supporting controls outside the five-screen demonstration may be illustrative only.

## Files

[Brief](BRIEF.md) · [Neon](neon/index.html) · [Fable](fable/index.html) · [Opus](opus/index.html)

To regenerate the comparison from the three studies, run `node build.mjs` here. `node capture.mjs` makes the mobile screenshots, `node verify.mjs` checks the comparison, and `node flow.mjs` exercises the sample journey. The checks use the project's installed Playwright dependency. Set `WEBKIT_EXECUTABLE` to the WebKit launcher to include WebKit in the journey check. Use `ENGINE=webkit` with the capture and viewer checks to exercise WebKit separately.


## Review notes

- **Neon** retains the most of the original screen. The Today view shows real training days separately from the block. Its compact workout includes Add set and the exercise menu. Secondary text and stepper controls are smaller here.
- **Fable** makes the set sequence easiest to scan. The highlighted row and connected markers separate what is saved, what is being edited and what remains. The demonstration uses step buttons for numerical input.
- **Opus** gives weight and reps the most space, supports direct entry, and shows the next exercise clearly. Consider a shorter status label and the Fable marker treatment for a production version.

The agents created their studies independently. The comparison pass aligned mockup copy with Formline by dropping the two-muscle limit in Neon and Fable, restoring two missing focus choices in Fable and removing an unsupported progression claim from its summary. Other days and details outside the shared brief are examples. This is a design review, not a source of training recommendations.

The five states of each study were checked at both sizes in Chrome and WebKit. The main path in the viewer passed in both engines, including a weight and rep edit, effort selection, Log set, Undo and Finish. Physical devices, software keyboards, VoiceOver and large text have not been validated. Run `node stills.mjs` after capturing to update the [screen comparison](screens.html).
