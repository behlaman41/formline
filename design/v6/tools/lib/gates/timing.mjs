// Response and frames (§7 steps 3 and 4).
//
// Inside the page, every animation frame asks two questions: is the pressed
// tint there, is the accepted state there. Both clocks start at the native
// timeStamp of the event, so time spent queueing counts.
//   Chrome: the frame that first had the answer is looked up in a trace, and
//           the time is when that very frame was drawn. A frame that is never
//           found falls back to the next animation frame and is counted.
//   WebKit: there is no trace. The next animation frame stands in (proxy).
// Every series ends with three repetitions in which the page is made slow on
// purpose. The same reader and judge must call those slow.

import { comparePngs, hitBox, r1, uncovered } from "./kit.mjs";
import { analyzeRafIntervals, BUDGETS, measureIdlePeriod, sampleMachineLoad, summarizeTimings } from "./stats.mjs";

const TAPPABLE = 'button, summary, a[href], [data-press], label:has(> input:is([type="radio"], [type="checkbox"]))';

/** Puts the measuring code in the page once per document. */
const install = (page) =>
  page.evaluate((tappable) => {
    if (window.__time) return;
    const T = (window.__time = { long: [], slow: 0 });
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) T.long.push([e.startTime, e.duration]);
      }).observe({ type: "longtask" });
      T.canLong = PerformanceObserver.supportedEntryTypes.includes("longtask");
    } catch {
      T.canLong = false;
    }
    const block = (ms) => {
      const until = performance.now() + ms;
      while (performance.now() < until);
    };
    // Registered first and on the window: the app waits behind it.
    for (const type of ["pointerdown", "click"]) addEventListener(type, () => T.slow && block(T.slow), true);
    const look = (el) => {
      const read = (node, pseudo) => {
        const c = getComputedStyle(node, pseudo);
        if (pseudo && (c.content === "none" || c.display === "none")) return "";
        return [c.backgroundColor, c.color, c.opacity, c.transform, c.scale, c.filter, c.boxShadow, c.borderColor].join("|");
      };
      return [read(el), read(el, "::after"), read(el, "::before")].join("¦");
    };
    addEventListener("keydown", () => T.slow && block(T.slow), true);
    T.arm = ({ index, x, y, key }) => {
      const run = { index, frames: [], down: null, up: null, tintAt: null, doneAt: null, tint: false, on: true };
      T.run = run;
      const target = document.elementFromPoint(x, y)?.closest(tappable) ?? document.elementFromPoint(x, y);
      const calm = target ? look(target) : "";
      const down = (e) => (run.down ??= e.timeStamp);
      const up = (e) => (run.up ??= e.timeStamp);
      if (key) addEventListener("keydown", (e) => { down(e); up(e); }, { capture: true, once: true });
      else {
        addEventListener("pointerdown", down, { capture: true, once: true });
        addEventListener("pointerup", up, { capture: true, once: true });
      }
      const tick = (t) => {
        if (!run.on) return;
        run.frames.push(t);
        const now = performance.now();
        if (run.tintSeen && !run.tintAt) run.tintAt = t;
        if (run.doneSeen && !run.doneAt) run.doneAt = t;
        if (run.down !== null && !run.tintSeen && target?.isConnected && look(target) !== calm) {
          run.tintSeen = now;
          performance.mark(`gate-tint-${index}`);
        }
        if (run.up !== null && !run.doneSeen && T.test()) {
          run.doneSeen = now;
          performance.mark(`gate-done-${index}`);
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    T.stop = () => {
      const { run } = T;
      run.on = false;
      return { ...run, canLong: T.canLong, long: T.long.filter(([s, d]) => s + d >= (run.down ?? 0) && s <= (run.doneAt ?? Infinity) + 400) };
    };
  }, TAPPABLE);

async function press(t, x, y, hold) {
  if (t.cdp) {
    await t.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    if (hold) await t.page.waitForTimeout(hold);
    await t.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else if (hold) {
    await t.page.mouse.move(x, y);
    await t.page.mouse.down();
    await t.page.waitForTimeout(hold);
    await t.page.mouse.up();
  } else await t.page.touchscreen.tap(x, y);
}

/**
 * When each marked frame was presented, from a Chrome trace. ms after the mark.
 * Mark → the commit that carries it → the draw of that or a later frame →
 * Chrome's own note that the frame was presented. After a blocked page a commit
 * can carry the number of a frame that was drawn before the mark. That one does
 * not count, else a slow answer would read as a fast one.
 */
function shownAfterMarks(events) {
  const marks = events.filter((e) => /^gate-(tint|done)-/.test(e.name));
  const by = (name) => events.filter((e) => e.name === name).sort((a, b) => a.ts - b.ts);
  const [commits, draws, shown] = [by("Commit").filter((e) => e.args?.frameSeqId), by("DrawFrame"), by("AnimationFrame::Presentation")];
  const out = {};
  for (const mark of marks) {
    const commit = commits.find((e) => e.pid === mark.pid && e.ts + (e.dur ?? 0) >= mark.ts);
    const draw = commit && draws.find((e) => e.pid === mark.pid && e.ts >= mark.ts && e.args.layerTreeId === commit.args.layerTreeId && e.args.frameSeqId >= commit.args.frameSeqId);
    const light = draw && shown.find((e) => e.pid === mark.pid && e.ts >= draw.ts);
    if (light && light.ts - mark.ts < 500_000) out[mark.name] = (light.ts - mark.ts) / 1000;
  }
  return out;
}

export async function trace(t, work) {
  if (!t.cdp) return { result: await work(), events: null };
  const events = [];
  const take = ({ value }) => events.push(...value);
  t.cdp.on("Tracing.dataCollected", take);
  await t.cdp.send("Tracing.start", {
    transferMode: "ReportEvents",
    traceConfig: { includedCategories: ["blink.user_timing", "devtools.timeline", "disabled-by-default-devtools.timeline", "devtools.timeline.frame", "disabled-by-default-devtools.timeline.frame"], excludedCategories: ["*"] },
  });
  let result;
  try {
    result = await work();
  } finally {
    const complete = new Promise((r) => t.cdp.once("Tracing.tracingComplete", r));
    await t.cdp.send("Tracing.end");
    await complete;
    t.cdp.off("Tracing.dataCollected", take);
  }
  return { result, events };
}

async function series(t, action, { count, hold, T, from = 0, slow = 0 }) {
  const { result: runs, events } = await trace(t, async () => {
    const list = [];
    for (let i = 0; i < count; i++) {
      const n = from + i;
      if (action.each) await action.each(t, n);
      const step = action.step(t, n);
      await install(t.page);
      await uncovered(t.page);
      const box = step.key ? { x: 0, y: 0, width: 2, height: 2 } : await hitBox(step.target.first());
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      const index = `${hold ? "h" : "t"}${slow ? "s" : ""}${n}`;
      // As a script, because the app’s security policy forbids eval in the page.
      const { read, test, arg = null, differs = "(was, now) => was !== now" } = step.accept;
      await t.page.evaluate(
        read
          ? `{ const read = ${read}; const was = read(); window.__time.test = () => (${differs})(was, read()); }`
          : `{ const test = ${test}; window.__time.test = () => test(${JSON.stringify(arg)}); }`,
      );
      await t.page.evaluate(([a, slow]) => {
        window.__time.slow = slow;
        window.__time.arm(a);
      }, [{ index, x, y, key: Boolean(step.key) }, slow]);
      await t.page.waitForTimeout(34);
      if (step.key) await t.page.keyboard.press(step.key);
      else await press(t, x, y, hold);
      let late = false;
      await t.page
        .waitForFunction(() => window.__time?.run.doneAt, undefined, { timeout: 3000, polling: 50 })
        .catch(() => (late = true));
      await t.page.waitForTimeout(action.rest ?? 320);
      const run = await t.page.evaluate(() => {
        window.__time.slow = 0;
        return window.__time.stop();
      });
      list.push({ ...run, lost: late });
      if (action.after) await action.after(t, n);
    }
    return list;
  });
  const drawn = events ? shownAfterMarks(events) : {};
  for (const run of runs) {
    const when = (kind, seen, next) => {
      if (!seen) return null;
      const extra = drawn[`gate-${kind}-${run.index}`];
      if (extra !== undefined) return seen + extra;
      if (events) run.untraced = (run.untraced ?? 0) + 1;
      return next;
    };
    const tint = when("tint", run.tintSeen, run.tintAt);
    const done = when("done", run.doneSeen, run.doneAt);
    run.contact = tint !== null && run.down !== null ? tint - run.down : null;
    run.release = done !== null && run.up !== null ? done - run.up : null;
    const moving = run.frames.filter((f) => f >= (run.down ?? 0) - T && f <= (run.doneAt ?? 0) + 300);
    run.pace = analyzeRafIntervals(moving, T);
    run.longest = Math.max(0, ...run.long.map(([, d]) => d));
  }
  return runs;
}

const judgeContact = (v) => v.lost === 0 && v.p95 !== null && v.p95 <= BUDGETS.contactP95Ms && v.untinted === 0;
const judgeRelease = (v) => v.lost === 0 && v.p95 !== null && v.p95 <= BUDGETS.releaseP95Ms && v.worst <= BUDGETS.localSilenceMaxMs;
const judgeKey = (v) => v.lost === 0 && v.p95 !== null && v.p95 <= BUDGETS.contactP95Ms && v.worst <= BUDGETS.localSilenceMaxMs;
const judgeFrames = (v) => v.clean >= 0.95 && v.mostMissed <= 1 && v.widest <= BUDGETS.maxGapRatioT && v.longest < BUDGETS.longTaskMs;

const contactOf = (runs) => ({ ...summarizeTimings(runs.map((r) => r.contact)), untinted: runs.filter((r) => r.contact === null).length, lost: runs.filter((r) => r.down === null).length });
const releaseOf = (runs) => ({ ...summarizeTimings(runs.map((r) => r.release)), lost: runs.filter((r) => r.release === null).length });
const framesOf = (runs) => ({
  runs: runs.length,
  clean: Math.round((runs.filter((r) => !r.pace.missedIntervals).length / runs.length) * 100) / 100,
  mostMissed: Math.max(...runs.map((r) => r.pace.missedIntervals)),
  widest: Math.max(...runs.map((r) => r.pace.maxGapRatioT ?? 99)),
  longest: r1(Math.max(...runs.map((r) => r.longest))),
  longTasks: runs[0].canLong ? "measured" : "WebKit cannot report them",
});

/** Runs one line of the table in interactions.mjs. */
export async function timeAction(t, action) {
  await action.open(t);
  await install(t.page);
  const idle = await measureIdlePeriod(t.page);
  const T = idle.periodT;
  const chrome = Boolean(t.cdp);
  await series(t, action, { count: 2, hold: 0, T }); // warm-up, an even number so that toggles return
  await t.quiet();
  const before = sampleMachineLoad();
  const count = action.reps ? Math.min(t.reps, action.reps) : t.reps;
  const quick = await series(t, action, { count: action.keys ? count * 2 : count, hold: 0, T });
  const held = action.keys ? [] : await series(t, action, { count, hold: 120, T });
  const slowRuns = await series(t, action, { count: 4, hold: 0, T, slow: 130 });
  const after = sampleMachineLoad();
  const busy = Math.max(before.load1m, after.load1m) > before.quietThreshold;

  let proof = null;
  const rows = (dim) => action.rows.split(" ").map((r) => `${r}.${dim}`).join(" ");
  const untraced = [...quick, ...held].reduce((n, r) => n + (r.untraced ?? 0), 0);
  const clock = chrome
    ? `${untraced > (quick.length + held.length) * 0.4 ? "Proxy: mostly the next animation frame, because the trace did not show the frames" : "Presented frame, from a Chrome trace"} at 4× slower CPU${untraced ? ` (${untraced} of ${2 * (quick.length + held.length)} readings use the next animation frame instead)` : ""}. Presented by a desktop without a phone’s touch layer or glass`
    : "Proxy: next animation frame. WebKit offers no presentation trace";
  const how = action.passkey ? `${clock}. ${action.passkey(t)}` : clock;
  const add = async (id, what, runs, view, judge, budget, more = {}) => {
    const probe = t.probe(`${action.id}/${id}`, rows("D"), what, async () => current, judge, { budget, proxy: how, ...more });
    let current = view(slowRuns);
    await probe.wrong("page blocked for 130 ms on every press and click");
    probe.record.witnesses.at(-1).kind = "sabotage";
    current = view(runs);
    await probe.now({ image: false });
    Object.assign(probe.record, { timing: true, reps: runs.length, busy, load: Math.max(before.load1m, after.load1m) });
    if (busy) probe.record.status = "invalid-load";
    probe.record.image = proof;
    return probe;
  };

  // A key has no tint and is not held: the character itself is the answer.
  if (action.keys) {
    proof = await t.shot(`${action.id}-typed`);
    await add("key", "From pressing a key to its result on screen", quick, releaseOf, judgeKey, `p95 ≤ ${BUDGETS.contactP95Ms} ms, worst ≤ ${BUDGETS.localSilenceMaxMs} ms, for every key`, { proxy: `${how}. ${action.keys}` });
    await add("frames", "Frames from the key to 300 ms after its result", quick, framesOf, judgeFrames, `≥ 95 % of runs without a miss, none over 1, no gap over ${BUDGETS.maxGapRatioT} T, no task ≥ 50 ms`, { proxy: `Animation-frame gaps${chrome ? ", which show a blocked page but not a dropped compositor frame" : ". Long tasks are invisible in WebKit"}. T = ${r1(T)} ms` });
    return;
  }

  // The tint, as pixels: hold, photograph, slide away so that nothing happens.
  let pixels = null;
  if (action.each) await action.each(t, 0);
  const step = action.step(t, 0);
  const box = await hitBox(step.target.first());
  const clip = { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.min(box.width, t.env.width - Math.max(0, box.x)), height: Math.min(box.height, t.env.height - Math.max(0, box.y)) };
  await t.page.mouse.move(1, 1).catch(() => {});
  const calm = await t.page.screenshot({ clip });
  const still = await t.page.screenshot({ clip });
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  if (t.cdp) await t.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
  else {
    await t.page.mouse.move(x, y);
    await t.page.mouse.down();
  }
  await t.page.waitForTimeout(110);
  const pressed = await t.page.screenshot({ clip });
  proof = await t.shot(`${action.id}-pressed`);
  if (t.cdp) await t.cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  else {
    await t.page.mouse.move(x, y > 400 ? 3 : t.env.height - 3, { steps: 3 });
    await t.page.mouse.up();
  }
  pixels = { untouched: comparePngs(calm, still), pressed: comparePngs(calm, pressed) };

  if (!action.noTint) {
    await add("contact", "From touching to the pressed tint", held, contactOf, judgeContact, `p95 ≤ ${BUDGETS.contactP95Ms} ms, tint in every repetition`);
    let value = pixels.untouched;
    const seen = t.probe(`${action.id}/tint`, `${rows("D")} I01.D`, "Holding changes real pixels, without the browser’s blue flash", async () => value, (v) => v.changed >= 0.2 && v.blue < 0.05, {
      budget: "≥ 20 % of the control’s pixels, < 5 % turning blue",
    });
    await seen.wrong("the same control, not held");
    value = pixels.pressed;
    await seen.now({ image: false });
    seen.record.image = proof;
  }
  await add("release", "From letting go to the accepted state on screen", quick, releaseOf, judgeRelease, `p95 ≤ ${BUDGETS.releaseP95Ms} ms, worst ≤ ${BUDGETS.localSilenceMaxMs} ms`);
  await add("release-held", "The same after holding for 120 ms", held, releaseOf, judgeRelease, `p95 ≤ ${BUDGETS.releaseP95Ms} ms, worst ≤ ${BUDGETS.localSilenceMaxMs} ms`);
  await add("frames", "Frames from touching to 300 ms after the accepted state", [...quick, ...held], framesOf, judgeFrames, `≥ 95 % of runs without a miss, none over 1, no gap over ${BUDGETS.maxGapRatioT} T, no task ≥ 50 ms`, {
    proxy: `${chrome ? "Animation-frame gaps, which show a blocked page but not a dropped compositor frame" : "Animation-frame gaps. Long tasks are invisible in WebKit"}. T = ${r1(T)} ms`,
  });
}
