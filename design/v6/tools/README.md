# Formline UI Look & Motion Harness

A self-contained tool for engineers (human or AI) to see and measure how Formline looks and moves on mobile viewports, and compare any two rounds side by side.

It makes **one temporary production Vite build** (never touching `dist/`), serves it through `server/static.ts` plus an in-process mock account API, seeds realistic synthetic logs via Formline's own domain modules, and writes stills, motion filmstrips, individual frames, and machine/human-readable reports.

## How to Run

### 1. Capture a label (`look.mjs`)

```bash
# Full run against the current repo (default --app)
node design/v6/tools/look.mjs --label round-1

# Run against a specific copy / worktree
node design/v6/tools/look.mjs --app /path/to/formline --label baseline

# Quick check of one or more scenes (finishes in seconds after the build)
node design/v6/tools/look.mjs --label check --only slider,sheet-swap --browser chrome --sizes 390x844

# Chrome only at 4x CPU (still measures 1x reference unless --no-1x is passed)
node design/v6/tools/look.mjs --label fast --browser chrome --cpu 4

# Custom output folder
node design/v6/tools/look.mjs --label custom --out /tmp/my-look
```

Default output path:
`/Users/AB/.t3/scratch/2026-12-24-what-is-a-software-factory-2e8f905a/formline-work/ui-review/look/<label>/`

Flags:
- `--app <folder>` — App folder to build and measure (defaults to repo root).
- `--label <name>` — Name of this capture run.
- `--out <dir>` — Override output directory.
- `--only <pattern>` — Comma-separated substring or `/regex/` filter matched against scene `id` and `title`.
- `--browser chrome|webkit|both` — Engines to run (default `both`). WebKit uses `WEBKIT_EXECUTABLE` or `~/Library/Caches/ms-playwright/webkit-2359/pw_run.sh`.
- `--sizes 390x844,320x568` — Viewport sizes for stills (`deviceScaleFactor: 3`, mobile, touch). Motion scenes run at the first size.
- `--cpu <rate>` — Chrome CPU throttle rate (default `4`). When `> 1`, Chrome also runs an unthrottled `1x` reference metrics pass (disable with `--no-1x`).
- `--theme auto|light|dark|both` — Color schemes. `auto` (default) captures `light` and automatically adds `dark` if the built CSS contains `prefers-color-scheme: dark` or `[data-theme="dark"]`.
- `--skip-stills` / `--skip-motion` — Run only one half.
- `--resume` — Keep the scenes of this label that are done and take the rest.

### 2. Compare two labels (`compare.mjs`)

```bash
node design/v6/tools/compare.mjs baseline round-1
# Or pass explicit directories:
node design/v6/tools/compare.mjs /path/to/look/a /path/to/look/b --out /path/to/diff
```

Writes `compare.md`, `compare.json`, side-by-side Before / After / Pixel-Diff still sheets (`stills/`), and stacked Before / After filmstrip sheets (`filmstrips/`) with metric deltas and flagged regressions.

### 3. Run the acceptance gates (`gates.mjs`)

```bash
# The older build first. What fails there shows that the gates can fail.
node design/v6/tools/gates.mjs --label old-build --app /path/to/old-build

# Full sign-off run, compared with it
node design/v6/tools/gates.mjs --label round-2 --reference old-build

# Go on where a run stopped, or take one case again
node design/v6/tools/gates.mjs --label round-2 --reference old-build --resume
node design/v6/tools/gates.mjs --label round-2 --reference old-build --only time-goal

# During development
node design/v6/tools/gates.mjs --label dev --owner plan --env chrome-390,webkit-320
node design/v6/tools/gates.mjs --list
```

`--help` lists the other options. Results go to `ui-review/gates/<label>/`:

- `gates.md` — by scorecard row: what was exercised, the number against its budget, pass or fail, an image, how the state was made. Also all failures by screen, timings with the load they were taken under, proxies, and what only a phone can settle.
- `gates.json` — the same with every value and every proof.
- `cases/*.json` — one file per case and environment, written when it ends. `--resume` skips those that are there.
- `evidence/*.png` — one image per gate and environment.

**Order and load.** Timed cases run first, one at a time, and wait for a one-minute load below 0.36 per core. A timing above 0.65 per core is marked “load too high” and is never a pass. One that failed or passed narrowly in between is taken again.

**The split builder.** Its drafts are made in `lib/drafts.mjs` with the builder’s own functions. `t.seed("month", { route: "#/build", draft: "uneven" })` opens one beside a log, and a scene takes the same `draft`. Copies of the app from before the builder have no such drafts: `look.mjs` leaves the scenes out, and the `builder-…`, `screen-builder-…` and `time-builder-…` cases stop with “No drafts”. `lib/gates/words.mjs` finds words that lie on each other, are broken in the middle or are cut off. Timed cases that go there and back need an even `--reps`.

**A browser tab.** Cases see the app as installed. `context: { browserTab: true }` on a case shows it as a tab.

**One label, one version.** For a sign-off, measure a frozen copy, not the checkout: `mkdir <folder> && git archive <commit> | tar -x -C <folder>`, link `node_modules` into it, and pass `--app <folder>` to `gates.mjs` and `look.mjs`. `gates.mjs` refuses to add to a label whose app source has changed.

**Double-tap guard.** After a screen change the app ignores the spot of the last tap for about 300 ms (`.ui-tapped`). Steps wait until it is gone (`uncovered` in `kit.mjs`). `shell-next-tap` checks how long it lasts.

**Real accounts.** Cases `real-…`, `time-join` and `time-recover` start Formline's own server (`server/main.ts` of the judged folder) on an empty database, see `lib/gates/real-server.mjs`. Link `server/node_modules` into the frozen copy as well. Chrome uses its virtual authenticator. WebKit has none, so there the server tests' software authenticator answers `navigator.credentials`.

**Keyboard.** Cases `typing-…` use stand-ins: “over” tells the page through `visualViewport` that a keyboard covers it, “shrink” makes the window shorter. A field that is only covered on a page of its own is an “environment-limit”, because a phone scrolls to it by itself. Timed keys (`time-type-…`, `time-chart-key`) start at the native `keydown`; the character on screen is the answer, p95 ≤ 50 ms.

**The rule for a pass.** A gate has one reader and one judge. It passes only if the same two also said “wrong” in the same run about a state that is wrong. Without that it is “unproven”.

```js
// lib/gates/cases/today.mjs
add("discard-undo", "Discard, cancel, Undo", async (t) => {
  await t.today("workoutLogging");              // a state made by the app's own functions
  const undo = t.probe("undone", "S07.E I19.E", "Undo gives the whole workout back", read, (v) => v === before);
  await t.tap("Discard workout");
  await undo.wrong("before Undo");              // the judge must refuse this
  await t.tap("Undo");
  await undo.now({ within: 1000 });             // the result, with an image
});
```

- `wrong(label)` — the app is in the opposite state right now. The best proof.
- `sabotage(label, damage, mend)` — the page is damaged on purpose and mended.
- `judgeOnly(label, value)` — a made-up value. Shows only that the judge works. `gates.md` lists these.
- `t.anchors(…)` and `t.film(…)` — things that may not move, before and after, or in every frame.
- `t.observe(…)` — worth knowing, neither pass nor fail.

Whole-screen checks are in `lib/gates/audit.mjs`, timed actions in `lib/gates/interactions.mjs`. What the scorecard asks for and nobody checks here stands in `lib/gates/gaps.mjs` and is printed with the row.

## Output Layout (look.mjs)

Inside `<outDir>/`:
- `index.md` — Every motion interaction and still **sorted worst first**, with clickable image paths and a one-line summary of numbers at 4x and 1x CPU.
- `problems.md` — Concise issue list generated strictly from the thresholds below.
- `same-picture.json` — Scenes whose stills are identical. One of them does not show its state.
- `metrics.json` — Full structured results for every still, motion run, DOM audit, trace count, and drag-lag sample.
- `stills/<browser>/<size>/<theme>/<scene>.png` — High-DPI still PNGs.
- `filmstrips/<browser>/<scene>.png` — Contact sheets of motion frames.
- `frames/<browser>/<scene>/frame-NNN_<ms>ms.jpg` — Individual captured frames.

## How to Add a Scene

Edit [scenes.mjs](scenes.mjs). Prefer ARIA roles and accessible names over CSS classes so scenes survive restyling.

### Adding a still

Append to `buildStillScenes(meta)`:

```js
{
  id: "still-my-screen",
  title: "My new screen",
  fixture: "month",          // new | fresh | month | offers | deload | long | workoutFresh | workoutLogging | workoutResting | workoutLastSet | workoutComplete
  accountMode: "off",        // off | open | closed | full | signed-in
  route: "#/plan",
  setup: [
    { tap: { role: "button", name: "Edit plan and goals" } },
    { waitVisible: { role: "button", name: "Save changes" } },
  ],
}
```

Other steps: `fill`, `press`, `waitMs`, `scrollContainer`, and `{ holdWorker: 900 }`, which lets the planner answer that many ms late so that “calculating” can be seen.

### Adding a motion interaction

Append to `buildMotionScenes(meta)`:

```js
{
  id: "motion-my-interaction",
  title: "My sheet opening",
  fixture: "month",
  route: "#/today",
  setup: [
    { scrollTo: { role: "button", name: /^Deload / } },
  ],
  action: {
    kind: "tap",             // tap | press | dragSlider | dragChart | fling | focus | wait
    target: { role: "button", name: /^Deload / },
  },
  settleWaitMs: 420,
}
```

Each scene runs in isolation: if a selector breaks during a refactor, that scene logs an error in `metrics.json` / `problems.md` without stopping the run.

## How to Read a Filmstrip and the Numbers

Each filmstrip shows frames left-to-right, top-to-bottom:
- **`BEFORE (-Xms)`** (grey border): The exact screen just before the input event.
- **`FIRST (+Xms)`** (green border): The first frame whose pixels changed relative to `BEFORE`.
- **Intermediate frames**: Every painted frame during the motion (for animations longer than 18 frames, 18 frames are sampled evenly and the yellow banner says so explicitly). Look at spacing between frames to judge easing, jitter, and whether elements slide smoothly or teleport.
- **`SETTLED (+Xms)`** (blue border): The last frame that differed from its predecessor.
- **Instant jump (`instant`)**: Only 1 changed frame appeared (`FIRST === SETTLED`). There is no intermediate animation — the UI snapped in one frame.

### Key Metrics

- **`firstResponseMs`**: Time from raw input dispatch (`Input.dispatchTouchEvent` release for taps, start for drags/flings/presses) to the first visually changed frame.
- **`settledMs`**: Time from input to the last visually changed frame.
- **`framesPainted` / `uniqueChangedFrames`**: Total frames composited during `[first, settled]` vs frames with distinct pixel changes.
- **`longestGapMs`**, **`gapsOver20ms`**, **`gapsOver34ms`**: Frame-to-frame gaps during active motion. At 60 Hz (16.7 ms/frame), a gap > 20 ms means a missed frame; > 34 ms means 2+ dropped frames (visible stutter).
- **`longTaskCount` / `maxLongTaskMs` / `tbtMs`**: Main-thread tasks > 50 ms and Total Blocking Time during the interaction.
- **`cls`**: Unexpected Cumulative Layout Shift (`!hadRecentInput`) during the interaction (`clsAll` also records shifts with `hadRecentInput: true`).
- **`trace.layoutCount` / `trace.paintCount`**: Count of Blink `Layout` and `Paint` events strictly inside `[look-input, settled + 40ms]`.
  - `compositorOnly: true` — animated motion with `<= 1` Layout and `<= 2` Paints (runs on compositor thread).
  - `forcedLayoutPerFrame: true` — `Layout` fired on `>= 50%` of painted frames (min 3), meaning the animation forces main-thread layout every frame.
- **`dragLag`**: For slider/chart touch drags, pixel distance between dispatched finger X and DOM/SVG thumb X immediately after each move step (`meanLagPx`, `maxLagPx`).

## Thresholds (`problems.md`)

- First response **> 100 ms**
- Any frame gap **> 34 ms** during motion
- Layout shift (`cls`) **> 0.01**
- **Forced layout** every frame
- **Scroll without overflow** (document scrolls despite internal app scroll shell, or a scroll container scrolls even though its visible content fits inside `clientHeight`)
- **Touch targets < 44 px** (width or height, with selector and accessible name)
- **Horizontal overflow** (> 1.5 px past viewport or dialog width)

## Known Limits (Do Not Over-Trust Headless Numbers)

1. **Chrome CDP Screencast**: Captures up to ~60 fps JPEG frames from headless Chrome's compositor (`everyNthFrame: 1`). Very brief sub-16 ms visual states or compositor frames dropped during JPEG encode can occasionally stretch a reported gap by 1 frame. CPU throttling (`Emulation.setCPUThrottlingRate`) slows JS/main-thread execution, not GPU rasterization or macOS host compositor latency.
2. **WebKit lacks CDP**: WebKit cannot run `Page.startScreencast`, `Tracing`, or CPU throttling. It runs at 1x CPU, produces full-DPI stills and DOM audits identically to Chrome, and records motion sequences via rapid `page.screenshot()` loops (~10–25 fps) plus in-page `requestAnimationFrame` cadence. Treat WebKit motion frame gaps as screenshot-rate limited; check WebKit's `rafCadence` and visual filmstrips rather than comparing screenshot FPS directly to Chrome's 60 fps screencast.
3. **Service workers are blocked during capture**: Keeps background SW precaching from adding random CPU jitter during motion runs, while still serving exact production Vite bundles through `server/static.ts`.
4. **Things this tool CANNOT measure at all**:
   - **Real phone touch digitizer & OS input pipeline latency** (finger-to-glass latency on iOS/Android hardware).
   - **120 Hz ProMotion / LTPO displays** (headless Chrome ticks at 60 Hz / 16.67 ms).
   - **iOS standalone-mode PWA physics** (real Safari rubber-band overscroll, dynamic safe-area insets, software keyboard resize/push behavior, iOS WebKit compositor quirks, and haptic feedback).
   - **Mobile thermal throttling and real mobile GPU tile/texture upload costs** (especially backdrop-filter blur, large box-shadows, and SVG repaints on phone GPUs).
