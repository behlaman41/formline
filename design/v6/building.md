# Building on the round-one foundation

For engineers reworking a screen. The design contract is [`direction.md`](./direction.md): it says what each screen and control must be and how it will be scored. This page says what already exists to build with, and how to check your own work.

## What exists

Shared pieces live in `src/ui/`. Use them; do not make a second version of anything here.

### Frame and navigation

- **Screen:** `<Page title back={{ page, label }} action footer pinned>`. `back` is only the fallback parent; Back returns to wherever the person came from. `pinned` is for a selector that stays in view.
- **A scroller of your own:** `ref={fit}`, or `useFit(ref)` if it already has a ref, so it scrolls only when its content is taller than it. Put `data-item={id}` on list rows so Back can find the row it left.
- **Choices to remember across visits** (open sections, a selected metric): `useKept("name", initial)` instead of `useState`.
- **Moving:** `go(page, id)`, `goBack(parent)`, and `leave(page)` to exit a full-screen task. Plain `#/…` links work. Read the route with `useRoute()` or `here()`, never `location.hash`.
- **Sheet:** `<Sheet title onClose onBack? view? footer?>`. Render it to open, stop rendering it to close. For a child view inside the same sheet, change `view` and pass `onBack`.
- **Dialog:** `<Dialog title body actions onClose>`. Dismissing always means cancel.
- **Toast:** through the app context, as before. If every part of a screen is a control, add an empty `<div data-toast-slot />` where a message may sit.

### Controls

- One of a few saved values: `Segments`. An answer that can be cleared: `Choice`. Navigation between peers: `SegmentLinks`. On or off: `SwitchRow` (pass `busy` while a request is pending). All in `src/ui/Segmented.tsx` and `src/ui/marks.tsx`.
- Any number of choices: `.ui-chips` and `.ui-chip` with a `Mark`. Radio rows: `.ui-option`. Checkbox rows: `.ui-check-row`.
- Buttons: `.ui-primary`, `.ui-secondary`, `.ui-danger`, `.ui-quiet`, `.ui-icon`. Fields: `.ui-input`. Slider: `src/ui/Slider.tsx`.
- **Press feedback is automatic** on buttons, links, summaries and labels that directly contain a radio or checkbox. Put `data-press` on anything else that is tappable; tune with `--press-tint`, `--press-inset`, `--press-radius`. Never add your own `:active` style or tap highlight.
- `src/ui/press.css` and `src/ui/controls.css` load after the older screen styles, so an override needs one more class.

### Tokens

In `:root` of `src/base.css`: colours, `--edge`, `--warning`, `--danger`, `--radius-*`, `--shadow-*`, `--gutter`, type roles (`font: var(--type-…)`), spacing, and motion (`--t-press-in`, `--t-press-out`, `--t-mark`, `--t-select`, `--t-move`, `--t-enter`, `--t-exit`, `--t-peer`, `--t-snap`, `--e-out`, `--e-move`, `--e-enter`, `--e-exit`). Use these names. Do not hard-code a duration, curve, radius or colour that has a token.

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
