# Building on the round-one foundation

For engineers reworking a screen. The design contract is [`direction.md`](./direction.md): it says what each screen and control must be and how it will be scored. This page says what already exists to build with, and how to check your own work.

## What exists

Shared pieces live in `src/ui/`. Use them; do not make a second version of anything here.

### Frame and navigation

- **Screen:** `<Page title back={{ page, label }} action footer pinned>`. `back` is only the fallback parent; Back returns to wherever the person came from. `pinned` is for a selector that stays in view.
- **A scroller of your own:** `ref={fit}`, or `useFit(ref)` if it already has a ref, so it scrolls only when its content is taller than it. Put `data-item={id}` on list rows so Back can find the row it left.
- **Choices to remember across visits** (open sections, a selected metric): `useKept("name", initial)` instead of `useState`.
- **Moving:** `go(page, id)`, `goBack(parent)`, and `leave(page)` to exit a full-screen task. Plain `#/…` links work. Read the route with `useRoute()` or `here()`, never `location.hash`.
- **Swiping between the four tabs** is in `src/app/Deck.tsx` (the screens) and `src/ui/swipe.ts` (the finger). A tab is drawn ahead while the app is idle and kept out of the page until a finger drags it in or its tab is tapped. Until then none of its effects have run, so a screen must not count on an effect to look right in its first frame. The next visit gets a new copy, as before. Anything on a tab that wants a sideways finger for itself keeps it if it is an `input`, a `role="slider"`, a row that scrolls sideways, or has a `touch-action` of its own (a handle to drag by has `none`). For anything else, put `data-own-swipe` on it. If the log changes meanwhile, a tab that is in sight beside this one is drawn again, and if the log becomes someone else's, everything drawn goes at once (`key={hands}` in `App.tsx`). On an iPhone the finger has to be stopped before Safari starts to scroll, which no test engine does: `MUST_STOP` in `swipe.ts` says how, and `tests/swipe.spec.ts` turns it on.
- **A new screen is laid out at the start of the next frame**, not in the tap that opens it (`usePane` in `src/ui/pane.ts`, with `atFrame`). Reading or setting a scroll position, `focus()`, `getAnimations()`, `getComputedStyle()` or a size in a layout effect of a new screen lays out all of it in the middle of a frame, and Safari then misses one. Use `atFrame` for these: it still runs before the screen is first seen. A finger that goes down on a tab or on Back already puts the tab it leads to in the page (`expect` in `Deck.tsx`), beside the screen and marked `data-aside`, so letting go only moves it. For that moment there can be two screens in the page: look for the one that is not in `[data-aside]`.
- **Sheet:** `<Sheet title onClose onBack? view? footer?>`. Render it to open, stop rendering it to close. It slides in from the bottom edge and out again, opaque all the way, and turns around where it is when it is opened again. Never fade a sheet or animate its panel yourself.
- **Views in one sheet:** change `view` and pass `onBack`, or replace the sheet with another one in the same commit. Each `view` (the title, if you give none) must have its own name: that is how the sheet knows Back from forward. A view that follows one at least half the screen tall gets the same height, so the top edge, Back and Close stay put, and longer content scrolls. A shorter one grows and shrinks back. Scroll positions come back by themselves; open folds are yours to keep.
- **Dialog:** `<Dialog title body actions onClose>`. Dismissing always means cancel, and focus starts on the heading. If the action destroys or replaces something, its button is `.ui-danger` (`danger: true` with `ask`), never the green primary.
- **A second tap** never reaches what the first one opened. Screens, sheets, dialogs and views in a sheet do this by themselves: the spot that was tapped is covered until 300 ms after the tap, and for at least 150 ms once the new screen is there. A tap anywhere else counts at once. If you swap a whole screen without a route, as the steps of Setup do, add `useLayoutEffect(coverTap, [step])` from `src/ui/tap.ts`.
- **Text size:** every font size and line height is in rem or relative, never px, and so is any width that only exists to hold text. Boxes around text get a `min-height`, not a `height`. When the text is so large that the four tab names no longer fit, the bar takes two rows of two. `Segments`, `Choice` and `.ui-chips` do the same by themselves: they take more rows before a word breaks.
- **A message about a change:** in its place, see [Inline status](#inline-status).

### Inline status

What changed, with **Undo** beside it, in the row that changed or the place it left. It is part of the page, so it covers nothing and scrolls with its row. From `src/ui/InlineStatus.tsx`.

**A change made with `act`** (saved in the log). Name the place in `act`, and put a `StatusAt` of the same name on the screen, rendered all the time. It shows nothing until its message comes.

```tsx
act("Added one chest set", change, undefined, "offer:chest");
// where it happened
<StatusAt at="offer:chest" />;
```

Names: `slot:<slotId>`, `offer:<muscle>`, `day:<dayId>`, `avoid:<exerciseId>`, or a plain word such as `deload`. The third argument is the undo that also works during a workout, as before.

- **No place on screen:** the old floating message says it, so an Undo is never lost. Treat that as a missing place, not as a choice.
- **The row itself goes away** (an answered offer): put the `StatusAt` in something that stays, or keep one line for it. `useStatusPlace()` returns the name of the message being shown, so a section can stay for as long as it is needed: `const said = useStatusPlace()` at the top of the component, then `if (!offers.length && !said?.startsWith("offer:")) return null`.
- **Swaps** already name their place: `slot:<slotId>`. In a workout, where the lift on screen changes and the Undo must stay reachable, one place can follow the message: ``<StatusAt at={said?.startsWith("slot:") ? said : `slot:${slot.id}`} />``.
- **In a sheet that stays open or comes back**, a place inside the sheet wins over one behind it.

**A change the screen keeps to itself** (the unsaved plan in the editor). Keep the message in state, not in an object made on every render, and render the component all the time.

```tsx
const [said, setSaid] = useState<Message | null>(null); // { text, undo }
<InlineStatus
  message={said}
  onDone={() => setSaid(null)}
  vacated
  returnTo={`[data-item="${id}"] button`}
/>;
```

| Prop        | For                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| `vacated`   | It stands where a removed row stood. It then does not make room for itself: your own reorder motion moves the rows. |
| `returnTo`  | A selector that gets focus after Undo when the control that led here is gone, such as the restored row.             |
| `className` | Margins. The line is at least 48 px high, on the wash green, with Undo at its right edge.                           |

It does this by itself: its words are readable in the first frame and only the colour behind them fades in, it is uncovered by what makes room below it, waits 10 seconds (6 without Undo) and longer while touched, focused by keyboard or hidden, and closes up without moving anything while a finger is down. An Undo that can no longer work goes away. After Undo, focus returns to the control that led there. If the row that had focus is gone, focus goes to Undo.

- Rows below it pass over it for a moment, so on a card they need the card's background, as with `unfold`.
- Put it directly **below** the row or in the place the row left. Never between a control and the thumb that just used it, and never in a footer.
- One place per change. Write what changed, not "Done": "Lat Pulldown removed".
- It leaves with its screen. If someone comes back in time, it is still there. It never follows them to another screen.

**The floating message** remains for what has no row: "Backup restored", "Plan saved" after leaving the editor, an error that names no control. Use it without `at`. Do not use it for anything with an Undo.

### Controls

- One of a few saved values: `Segments`. An answer that can be cleared: `Choice`. Navigation between peers: `SegmentLinks`. On or off: `SwitchRow` (pass `busy` while a request is pending). All in `src/ui/Segmented.tsx` and `src/ui/marks.tsx`.
- Any number of choices: `.ui-chips` and `.ui-chip` with a `Mark`. Radio rows: `.ui-option`. Checkbox rows: `.ui-check-row`.
- Buttons: `.ui-primary`, `.ui-secondary`, `.ui-danger`, `.ui-quiet`, `.ui-icon`. Fields: `.ui-input`. Slider: `src/ui/Slider.tsx`.
- **Press feedback is automatic** on buttons, links, summaries and labels that directly contain a radio or checkbox. Put `data-press` on anything else that is tappable; tune with `--press-tint`, `--press-inset`, `--press-radius`. Never add your own `:active` style or tap highlight. Holding Enter presses once.
- `src/ui/press.css` and `src/ui/controls.css` load after the older screen styles, so an override needs one more class.

### Tokens

In `:root` of `src/base.css`: colours, `--edge`, `--warning`, `--danger`, `--radius-*`, `--shadow-*`, `--gutter`, type roles (`font: var(--type-…)`), spacing, and motion (`--t-press-in`, `--t-press-out`, `--t-mark`, `--t-select`, `--t-move`, `--t-enter`, `--t-exit`, `--t-sheet-in`, `--t-sheet-out`, `--t-peer`, `--t-snap`, `--e-out`, `--e-move`, `--e-enter`, `--e-exit`, `--e-sheet-out`). Use these names. Do not hard-code a duration, curve, radius or colour that has a token.

## Rules that hold everywhere

- Animate only `transform` and `opacity`. Never height, padding, width, shadow or scroll position.
- Nothing moves under the thumb: a control stays where it was touched, and the primary action stays where it is.
- Each fact is written once on a screen. Cut words before adding any.
- A screen whose content fits does not scroll.
- Every target is at least 44 × 44 px. Text contrast is at least 4.5:1. 320 px wide must work.
- Reduced motion is respected. A second tap mid-animation retargets; nothing queues.
- What the app does, and what it saves, does not change. No new npm dependencies.

## Check your own work by looking at it

`design/v6/tools/` builds the app, plays interactions and writes **filmstrips**: one image holding the frames of an interaction in order, each labelled in milliseconds, plus stills of every screen and numbers (first response, settled, missed frames, layout shift, scroll without overflow, small targets). Read its `README.md`.

```bash
# one scene, a few seconds after the build
node design/v6/tools/look.mjs --label mine --only today --browser chrome --sizes 390x844,320x568
# everything, about six minutes
node design/v6/tools/look.mjs --label mine
# before and after, side by side, with regressions flagged
node design/v6/tools/compare.mjs baseline mine
```

Captures to compare against, under the tool's default output folder: `baseline` (the build before any of this) and `round-1a` (the foundation, when present).

Then open the images and look. Ask of each: would this pass in an app people pay for? Is anything cramped, misaligned, repeated, jumping, or unexplained? Look at the frames between the first and the last, not only the ends. Change, capture again, compare, and repeat until you would show it to the owner without excuses. The numbers catch stalls; only looking catches ugly.

The tool cannot feel a real finger, a 120 Hz screen, the iPhone keyboard or real safe areas. Say what you could not check.

Add a scene when the tool lacks one you need: put it in your own file next to `scenes.mjs` if the tool allows it, otherwise write a small Playwright capture in your evidence folder that lays frames out as one image.
