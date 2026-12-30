// Swiping between the four tabs. Timed, so it runs alone.
import { finger } from "../../finger.mjs";
import { r1 } from "../kit.mjs";
import { analyzeRafIntervals, BUDGETS, measureIdlePeriod, sampleMachineLoad, summarizeTimings } from "../stats.mjs";

const TABS = ["today", "history", "plan", "settings"];
/** Six swipes that lead through all four and back. */
const ROUND = ["next", "next", "next", "before", "before", "before"];

/** Reads every frame from before the finger goes down until all is still. */
const watch = (page, slow) =>
  page.evaluate((slow) => {
    const S = (window.__swipe = { frames: [], moves: [], long: [], down: null, up: null, on: true, main: document.querySelector("main") });
    S.stop = new AbortController();
    const options = { capture: true, passive: true, signal: S.stop.signal };
    let n = 0;
    const block = () => {
      const until = performance.now() + slow;
      while (performance.now() < until);
    };
    // On the window, so the app waits behind it when it is made slow.
    addEventListener("touchstart", (e) => (S.down = e.timeStamp), options);
    addEventListener("touchmove", (e) => {
      S.moves.push([e.timeStamp, e.changedTouches[0].clientX]);
      if (!slow) return;
      // Of every eight the first is slow, and the app never hears of the last three.
      const nth = n++ % 8;
      if (nth === 0) block();
      if (nth > 4) e.stopImmediatePropagation();
    }, options);
    addEventListener("touchend", (e) => {
      S.up = e.timeStamp;
      if (slow) block();
    }, options);
    try {
      S.watch = new PerformanceObserver((l) => { for (const e of l.getEntries()) S.long.push([e.startTime, e.duration]); });
      S.watch.observe({ type: "longtask" });
    } catch {}
    const tick = (now) => {
      if (!S.on) return;
      // The app has had its turn: touches come before animation frames.
      const x = S.main.isConnected ? S.main.getBoundingClientRect().x : null;
      S.frames.push([now, x, performance.now()]);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, slow);

async function run(t, i, { T, slow = 0, rest = 900 }) {
  const { width, height } = t.env;
  const way = ROUND[i % 6] === "next" ? -1 : 1;
  // Every other one is a flick. The rest follow the finger most of the way.
  const [far, ms] = i % 2 ? [0.42, 130] : [0.62, 520];
  const from = width / 2 - way * width * 0.33;
  await watch(t.page, slow);
  await t.page.waitForTimeout(60);
  await finger(t.page, t.cdp, [[from, 0], [from + way * width * far, ms]], height * 0.55);
  await t.page.waitForTimeout(rest);
  const S = await t.page.evaluate(() => {
    const S = window.__swipe;
    S.on = false;
    S.stop.abort();
    S.watch?.disconnect();
    return { frames: S.frames, moves: S.moves, long: S.long, down: S.down, up: S.up, canLong: PerformanceObserver.supportedEntryTypes?.includes("longtask"), page: location.hash.replace("#/", ""), mains: document.querySelectorAll("main").length };
  });
  const times = S.frames.map(([when]) => when);
  const between = (a, b) => ({ ...analyzeRafIntervals(times.filter((n) => n >= a - T && n <= b), T), longest: Math.max(0, ...S.long.filter(([s, d]) => s + d >= a && s <= b).map(([, d]) => d)) });
  const moved = S.frames.find(([when, x]) => when >= S.down && x);
  // The finger may have gone further since the frame began, never less.
  const steady = S.frames.filter(([when, x]) => moved && when > moved[0] + 2 * T && when < S.up && x !== null);
  const offs = steady.map(([when, x]) => {
    const known = S.moves.filter(([at]) => at <= when).at(-1);
    return known && known[1] - x;
  }).filter((n) => n !== undefined);
  const middle = [...offs].sort((a, b) => a - b)[offs.length >> 1] ?? 0;
  const speed = (width * far) / ms;
  return {
    drag: between(S.down, S.up),
    settle: between(S.up, S.up + 400),
    /** Beyond 2 px and what the finger goes in one frame. */
    late: offs.length ? r1(Math.max(...offs.map((n) => Math.abs(n - middle))) - 2 - speed * T) : null,
    // Shown a frame after it began, and not before the app is done. Chrome hands
    // out a touch once the frame has begun, so its beginning says nothing about
    // how long the app took.
    answer: moved && S.moves.length ? Math.max(moved[0] + T, moved[2]) - S.moves[0][0] : null,
    page: S.page, mains: S.mains, canLong: S.canLong,
  };
}

const paceOf = (runs, part) => ({
  runs: runs.length,
  clean: Math.round((runs.filter((r) => !r[part].missedIntervals).length / runs.length) * 100) / 100,
  mostMissed: Math.max(...runs.map((r) => r[part].missedIntervals)),
  widest: Math.max(...runs.map((r) => r[part].maxGapRatioT ?? 99)),
  longest: r1(Math.max(...runs.map((r) => r[part].longest))),
  longTasks: runs[0].canLong ? "measured" : "WebKit cannot report them",
});
const smooth = (v) => v.clean >= BUDGETS.zeroMissShareMin && v.mostMissed <= 1 && v.widest <= BUDGETS.maxGapRatioT && v.longest < BUDGETS.longTaskMs;

async function swipeRun(t) {
  await t.seed("month");
  const T = (await measureIdlePeriod(t.page)).periodT;
  await t.page.waitForTimeout(1200);
  for (let i = 0; i < 6; i++) await run(t, i, { T }); // warm-up
  await t.quiet();
  const load = sampleMachineLoad();
  const runs = [];
  const count = Math.ceil(t.reps / 6) * 6;
  for (let i = 0; i < count; i++) runs.push({ ...(await run(t, i, { T })), want: TABS[[1, 2, 3, 2, 1, 0][i % 6]] });
  const slow = [];
  for (let i = 0; i < 6; i++) slow.push({ ...(await run(t, i, { T, slow: 90 })), want: "nowhere" });
  const busy = Math.max(load.load1m, sampleMachineLoad().load1m) > load.quietThreshold;
  const how = t.cdp
    ? `Animation-frame gaps at ${t.cpu ?? 4}× slower CPU, real touches. What the compositor drops on its own is not seen`
    : "Animation-frame gaps. Safari’s touch events, made in the page, because nothing can move a finger in WebKit. Long tasks are invisible there";
  const image = await t.shot("swipe");
  const add = async (id, what, view, judge, budget) => {
    let current = view(slow);
    const probe = t.probe(`swipe/${id}`, "I02.D S06.D S13.D S16.D S18.D", what, async () => current, judge, { budget, proxy: how });
    await probe.wrong("page blocked for 90 ms on the first of every eight moves and on letting go, and the last three of them kept from the app");
    probe.record.witnesses.at(-1).kind = "sabotage";
    current = view(runs);
    await probe.now({ image: false });
    Object.assign(probe.record, { timing: true, reps: runs.length, busy, image });
    if (busy) probe.record.status = "invalid-load";
  };
  const frames = `≥ 95 % of runs without a miss, none over 1, no gap over ${BUDGETS.maxGapRatioT} T, no task ≥ 50 ms`;
  await add("frames-drag", "Frames from touching to letting go", (list) => paceOf(list, "drag"), smooth, frames);
  await add("frames-settle", "Frames from letting go to 400 ms later", (list) => paceOf(list, "settle"), smooth, frames);
  await add("answer", "From the first movement to the screen moving", (list) => ({ ...summarizeTimings(list.map((r) => r.answer)), lost: list.filter((r) => r.answer === null).length }), (v) => v.lost === 0 && v.p95 <= BUDGETS.releaseP95Ms && v.worst <= BUDGETS.localSilenceMaxMs, `p95 ≤ ${BUDGETS.releaseP95Ms} ms, worst ≤ ${BUDGETS.localSilenceMaxMs} ms`);
  await add("lag", "The screen stays under the finger", (list) => ({ worst: Math.max(...list.map((r) => r.late ?? 99)), over: list.filter((r) => (r.late ?? 99) > 0).length }), (v) => v.over === 0, "≤ 2 px plus one frame of travel in every frame");
  await add("lands", "Every swipe ends on its tab, alone in the page", (list) => list.filter((r) => r.page !== r.want || r.mains !== 1).length, (n) => n === 0, "none elsewhere");
}

export default [{ id: "time-swipe", owner: "timing", title: "Timed: swiping between the tabs", timed: true, run: swipeRun }];
