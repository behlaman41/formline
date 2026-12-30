// The time slider, the chart and cold starts. Timed, so they run alone.
import { hitBox, r1, uncovered } from "../kit.mjs";
import { analyzeRafIntervals, BUDGETS, measureIdlePeriod, sampleMachineLoad, summarizeTimings } from "../stats.mjs";

const openTime = async (t) => {
  await t.steps();
  await t.tap("Continue", { settle: 500 });
  await t.tap("Continue", { settle: 600 });
};
/** Works on both builds: the drawn knob, else where a native range draws it. */
const place = () => {
  const input = document.querySelector('input[type="range"]');
  const knob = document.querySelector(".fl-slider-thumb");
  const lane = (document.querySelector(".fl-slider-lane") ?? input).getBoundingClientRect();
  // The new lane is already as wide as the knob’s travel. A native track is
  // not: its knob stops half a knob before each end.
  const inset = knob ? 0 : 14;
  const [left, width] = [lane.left + inset, lane.width - 2 * inset];
  const share = (input.value - input.min) / (input.max - input.min);
  const box = knob?.getBoundingClientRect();
  const hit = (document.querySelector(".fl-slider-hit, .fl-slider-control") ?? input).getBoundingClientRect();
  return { left, width, y: hit.top + hit.height / 2, x: box ? box.left + box.width / 2 : left + share * width, value: +input.value, drawn: Boolean(box) };
};
const at = (t) => t.page.evaluate(place);

const pointer = (t) => ({
  down: (x, y) => (t.cdp ? t.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] }) : t.page.mouse.move(x, y).then(() => t.page.mouse.down())),
  move: (x, y) => (t.cdp ? t.cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 1 }] }) : t.page.mouse.move(x, y)),
  up: () => (t.cdp ? t.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }) : t.page.mouse.up()),
});

/**
 * One drag through `stops` ([x, ms] pairs). In every frame, after the app had
 * its turn, the drawn centre is held against the newest finger position the
 * page had received before that frame began. `lazy` makes the knob late on
 * purpose, to show that the reader sees it.
 */
async function drag(t, stops, y, { lazy = false } = {}) {
  await t.page.evaluate(
    ({ lazy }) => {
      const S = (window.__drag = { samples: [], frames: [], values: [], long: [], on: true, finger: null, upAt: null, settledAt: null });
      const input = document.querySelector('input[type="range"]');
      const knob = document.querySelector(".fl-slider-thumb");
      const lane = (document.querySelector(".fl-slider-lane") ?? input).getBoundingClientRect();
      const inset = knob ? 0 : 14;
      const [left, width] = [lane.left + inset, lane.width - 2 * inset];
      const centre = () => {
        if (!knob?.isConnected) return left + ((input.value - input.min) / (input.max - input.min)) * width;
        const b = knob.getBoundingClientRect();
        return b.left + b.width / 2;
      };
      const seen = [];
      S.stop = new AbortController();
      const { signal } = S.stop;
      addEventListener("pointermove", (e) => { for (const c of e.getCoalescedEvents?.() ?? [e]) seen.push([c.timeStamp, c.clientX]); }, { capture: true, passive: true, signal });
      addEventListener("pointerdown", (e) => seen.push([e.timeStamp, e.clientX]), { capture: true, passive: true, signal });
      addEventListener("pointerup", (e) => (S.upAt = e.timeStamp), { capture: true, passive: true, signal });
      try {
        S.watch = new PerformanceObserver((l) => { for (const e of l.getEntries()) S.long.push(e.duration); });
        S.watch.observe({ type: "longtask" });
      } catch {}
      if (lazy) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(".fl-slider-thumb-wrap, .fl-slider-thumb, input[type=range] { translate: -9px 0 !important }");
        S.sheet = sheet;
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }
      const channel = new MessageChannel();
      let start = 0;
      channel.port1.onmessage = () => {
        // The frame is laid out and on its way.
        const x = centre();
        const known = seen.filter(([when]) => when <= start);
        const last = known.at(-1);
        S.values.push(+input.value);
        if (last && S.upAt === null) {
          const earlier = known.findLast(([when]) => when <= last[0] - 12) ?? known[0];
          const speed = last[0] > earlier[0] ? Math.abs(last[1] - earlier[1]) / (last[0] - earlier[0]) : 0;
          S.samples.push({ finger: Math.min(left + width, Math.max(left, last[1])), x, speed });
        } else if (S.upAt !== null && S.settledAt === null) {
          const home = left + ((input.value - input.min) / (input.max - input.min)) * width;
          if (Math.abs(x - home) <= 0.6 && +input.value % 5 === 0) S.settledAt = performance.now();
        }
      };
      const tick = (now) => {
        if (!S.on) return;
        S.frames.push(now);
        start = now;
        channel.port2.postMessage(0);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { lazy },
  );
  const p = pointer(t);
  await p.down(stops[0][0], y);
  const began = performance.now();
  const total = stops.at(-1)[1];
  for (;;) {
    const now = Math.min(total, performance.now() - began);
    const i = Math.max(1, stops.findIndex(([, ms]) => ms >= now));
    const [[x0, a], [x1, b]] = [stops[i - 1], stops[i]];
    await p.move(x0 + ((x1 - x0) * (now - a)) / (b - a), y);
    if (now >= total) break;
    await new Promise((r) => setTimeout(r, 8));
  }
  await p.up();
  await t.page.waitForTimeout(420);
  return t.page.evaluate(() => {
    const S = window.__drag;
    S.on = false;
    S.stop.abort();
    S.watch?.disconnect();
    if (S.sheet) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== S.sheet);
    return { samples: S.samples, frames: S.frames, values: S.values, long: S.long, settle: S.settledAt && S.upAt ? S.settledAt - S.upAt : null, final: S.values.at(-1) };
  });
}

const lagOf = (run, T) => {
  // The first few frames decide between a scroll and a drag.
  const steady = run.samples.slice(6);
  const over = steady.map((s) => Math.abs(s.x - s.finger) - (2 + s.speed * T));
  let stuck = 0;
  for (let i = 3; i < steady.length; i++)
    if (Math.abs(steady[i].finger - steady[i - 3].finger) > 5 && Math.abs(steady[i].x - steady[i - 3].x) < 0.4) stuck++;
  return {
    frames: steady.length,
    furthest: r1(Math.max(0, ...steady.map((s) => Math.abs(s.x - s.finger)))),
    overBy: r1(Math.max(...over, -99)),
    stuckFrames: stuck,
  };
};

async function sliderRun(t) {
  await openTime(t);
  const T = (await measureIdlePeriod(t.page)).periodT;
  await t.quiet();
  const load = sampleMachineLoad();
  const s = await at(t);
  const x = (minutes) => s.left + ((minutes - 20) / 100) * s.width;
  const rows = "S03.D I07.D";
  let current;
  const read = async () => current;
  const drags = {
    right: () => at(t).then((p) => drag(t, [[p.x, 0], [x(20) - 6, 400], [x(120) + 8, 2400]], s.y)),
    left: () => at(t).then((p) => drag(t, [[p.x, 0], [x(20) - 8, 2000]], s.y)),
    reverse: () => at(t).then((p) => drag(t, [[p.x, 0], [x(60), 300], [x(95), 1000], [x(65), 1700]], s.y)),
  };
  await drags.right();
  const slow = await at(t).then((p) => drag(t, [[p.x, 0], [x(40), 900]], s.y, { lazy: true }));
  await drags.right();
  const runs = {};
  for (const [name, go] of [["left", drags.left], ["right", drags.right], ["left2", drags.left], ["reverse", drags.reverse]]) runs[name] = await go();
  const busy = Math.max(load.load1m, sampleMachineLoad().load1m) > load.quietThreshold;
  const mark = (p) => {
    p.record.timing = true;
    p.record.busy = busy;
    if (busy && p.record.status !== "environment-limit") p.record.status = "invalid-load";
  };
  const proxy = s.drawn
    ? "Layout position of the drawn knob after each animation frame, at the native time of each pointer event. Not light on glass"
    : "This build has no knob of its own: the place a native range draws it is worked out from its value";
  for (const [name, words] of [["left", "Two-second sweep to 20"], ["right", "Two-second sweep to 120"], ["reverse", "60 → 95 → 65 in one drag"]]) {
    const lag = t.probe(`slider/lag-${name}`, `${rows} S03.C I07.C`, `${words}: the knob stays under the finger`, read, (v) => v.frames > 20 && v.overBy <= 0 && v.stuckFrames === 0, {
      budget: "≤ 2 px plus one frame of travel in every frame, never stuck while the finger moves",
      proxy,
    });
    current = lagOf(slow, T);
    await lag.wrong("knob drawn 9 px behind on purpose");
    lag.record.witnesses.at(-1).kind = "sabotage";
    current = lagOf(runs[name], T);
    await lag.now({ image: name === "reverse" });
    mark(lag);
  }
  const pace = t.probe("slider/frames", rows, "Frames and long tasks while dragging", read, (v) => v.missed <= 1 && v.widest <= BUDGETS.maxGapRatioT && v.longest < 50, { budget: "≤ 1 miss per sweep, no gap over 2.1 T, no task ≥ 50 ms", proxy: "Animation-frame gaps. WebKit cannot report long tasks" });
  const paceOf = (list) => {
    const all = list.map((r) => analyzeRafIntervals(r.frames, T));
    return { missed: Math.max(...all.map((a) => a.missedIntervals)), widest: Math.max(...all.map((a) => a.maxGapRatioT)), longest: Math.max(0, ...list.flatMap((r) => r.long)) };
  };
  await t.page.evaluate(() => {
    window.__heavy = new AbortController();
    let n = 0;
    addEventListener("pointermove", () => { if (n++ % 12 === 0) { const u = performance.now() + 90; while (performance.now() < u); } }, { capture: true, signal: window.__heavy.signal });
  });
  current = paceOf([await at(t).then((p) => drag(t, [[p.x, 0], [x(100), 900]], s.y))]);
  await pace.wrong("the page blocked for 90 ms on every twelfth move");
  pace.record.witnesses.at(-1).kind = "sabotage";
  await t.page.evaluate(() => window.__heavy.abort());
  current = paceOf([runs.left, runs.right, runs.reverse]);
  await pace.now({ image: false });
  mark(pace);

  const ends = t.probe("slider/ends", `${rows} S03.E`, "Sweeps end at exactly 20 and 120, the reversal at 65", read, (v) => v.left === 20 && v.right === 120 && v.reverse === 65, { budget: "exactly 20, 120 and 65" });
  current = { left: runs.right.final, right: runs.left.final, reverse: runs.left.final };
  await ends.wrong("the ends of the opposite sweeps");
  current = { left: runs.left.final, right: runs.right.final, reverse: runs.reverse.final };
  await ends.now({ image: false });
  const fives = t.probe("slider/fives", rows, "Every value on the way is a multiple of five", read, (v) => v.length > 1 && v.every((n) => n % 5 === 0));
  fives.judgeOnly("a value of 63", [60, 63, 65]);
  current = [...new Set(Object.values(runs).flatMap((r) => r.values))];
  await fives.now({ image: false });
  const settle = t.probe("slider/settle", rows, "After letting go the knob rests on its stop", read, (v) => v.every((n) => n !== null && n <= BUDGETS.sliderSettleMs + T), { budget: `≤ 100 ms, read once per frame (+${r1(T)} ms)`, proxy });
  settle.judgeOnly("a knob that takes 250 ms", [40, 250]);
  current = Object.values(runs).map((r) => r.settle && r1(r.settle));
  await settle.now({ image: false });
  mark(settle);

  // Tap, vertical pan, keys. One page, each read before and after.
  const value = () => t.page.evaluate(() => +document.querySelector('input[type="range"]').value);
  const tap = t.probe("slider/tap", "S03.E I07.E", "A tap on the track goes there, and only once let go", value, (v) => v === 90);
  await tap.wrong("before the tap");
  const p = pointer(t);
  await p.down(x(90), s.y);
  await t.page.waitForTimeout(90);
  await tap.wrong("finger down, not yet let go");
  await p.up();
  await tap.now({ within: 400 });
  const pan = t.probe("slider/vertical", "S03.E I07.E", "Scrolling that starts on the slider changes nothing", value, (v) => v === 90);
  await p.down(x(40), s.y);
  await p.move(x(40) + 1, s.y - 9);
  await p.move(x(40) + 2, s.y - 30);
  await p.up();
  await t.settle(300);
  await pan.now();
  await t.page.touchscreen.tap(x(40), s.y);
  await t.settle(300);
  await pan.wrong("after a real tap at the same place");
  const keys = t.probe("slider/keys", "S03.E I07.E", "Arrow, Page, Home and End keys work", async () => {
    const input = t.page.getByRole("slider");
    await input.focus();
    const out = [];
    for (const key of ["Home", "ArrowRight", "PageUp", "End", "ArrowLeft"]) {
      await input.press(key);
      out.push(await value());
    }
    return out;
  }, (v) => v.join() === "20,25,35,120,115");
  keys.judgeOnly("keys that do nothing", [60, 60, 60, 60, 60]);
  await keys.now();
}

async function chartRun(t) {
  await t.seed("month", { route: `#/exercise/${t.fx.meta.firstTrendExerciseId}` });
  const plot = t.page.locator(".fl-plot svg, svg[role=slider], [role=slider] svg").first();
  await t.visible(plot);
  const T = (await measureIdlePeriod(t.page)).periodT;
  await t.quiet();
  const load = sampleMachineLoad();
  const box = await plot.boundingBox();
  const y = box.y + box.height / 2;
  const read = () => t.page.evaluate(() => ({ value: document.querySelector(".fl-chart-value")?.innerText, date: document.querySelector(".fl-chart-date")?.innerText }));
  const start = await read();
  const p = pointer(t);
  const words = async () => JSON.stringify(await read());
  const scrub = t.probe("chart/scrub", "S15.E I08.E", "Dragging to the left end shows the first workout there", words, (v) => v !== JSON.stringify(start) && !v.includes("undefined"));
  await scrub.wrong("before touching");
  await t.page.evaluate(() => {
    window.__f = { frames: [], long: [], on: true };
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__f.long.push(e.duration); }).observe({ type: "longtask" }); } catch {}
    const tick = (n) => { if (!window.__f.on) return; window.__f.frames.push(n); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await p.down(box.x + box.width - 8, y);
  for (let i = 0; i <= 60; i++) {
    await p.move(box.x + box.width - 8 - ((box.width - 16) * i) / 60, y);
    await t.page.waitForTimeout(8);
  }
  await scrub.now();
  const f = await t.page.evaluate(() => { window.__f.on = false; return window.__f; });
  const a = analyzeRafIntervals(f.frames, T);
  let v = { missed: 6, widest: 7 };
  const pace = t.probe("chart/frames", "S15.D I08.D", "Frames while dragging over the chart", async () => v, (r) => r.missed <= 1 && r.widest <= 2.1 && (r.longest ?? 0) < 50, { budget: "≤ 1 miss, no gap over 2.1 T, no task ≥ 50 ms", proxy: "Animation-frame gaps. The proof is the same reader and judge as slider/frames" });
  pace.judgeOnly("a page blocked for 100 ms", v);
  v = { missed: a.missedIntervals, widest: a.maxGapRatioT, longest: Math.max(0, ...f.long) };
  await pace.now({ image: false });
  pace.record.timing = true;
  if (Math.max(load.load1m, sampleMachineLoad().load1m) > load.quietThreshold) pace.record.status = "invalid-load";
  // The finger leaves the chart while still down, then lets go outside.
  const away = t.probe("chart/leave", "S15.E I08.E S15.C I08.C", "Leaving the chart and letting go outside ends the drag, and later moves change nothing", async () => {
    const before = await words();
    await t.page.mouse.move(box.x + box.width * 0.7, y);
    await t.settle(120);
    return { engaged: await t.page.locator(".fl-cross.is-engaged").count(), before, after: await words() };
  }, (r) => r.engaged === 0 && r.before === r.after);
  const engaged = await t.page.locator(".fl-cross.is-engaged").count();
  away.judgeOnly("still engaged while the finger is down (read live)", { engaged, before: "a", after: "a" });
  await p.move(box.x + 8, box.y - 60);
  await p.up();
  await t.settle(200);
  await away.now();
  // Turning the phone.
  const fits = t.probe("chart/resize", "S15.C I08.C", "After the window changes width the drawing still fits its card and its dot sits on the line’s box", () =>
    t.page.evaluate(() => {
      const svg = document.querySelector(".fl-plot svg")?.getBoundingClientRect();
      const card = document.querySelector(".fl-chart")?.getBoundingClientRect();
      const dot = document.querySelector(".fl-selected-dot")?.getBoundingClientRect();
      return svg && card && { over: Math.round(Math.max(svg.right - card.right, card.left - svg.left)), wide: Math.round(svg.width / card.width * 100), dotOut: dot ? Math.round(Math.max(dot.right - svg.right, svg.left - dot.left, 0)) : null };
    }), (r) => r && r.over <= 1 && r.wide >= 80 && (r.dotOut ?? 0) <= 6);
  await fits.sabotage("the drawing kept at the old width plus 90 px", () => plot.evaluate((el) => (el.style.minWidth = `${el.getBoundingClientRect().width + 90}px`)), () => plot.evaluate((el) => (el.style.minWidth = "")));
  await t.page.setViewportSize({ width: t.env.width === 390 ? 700 : 480, height: 390 });
  await t.settle(400);
  await fits.now();
  await t.page.setViewportSize({ width: t.env.width, height: t.env.height });
}

/** Fresh loads: how long until the screen is there, and what blocked it. */
async function coldRun(t, kind) {
  await t.quiet();
  const load = sampleMachineLoad();
  const values = [];
  const once = async () => {
    if (kind === "today") await t.seed("month");
    else if (kind === "welcome") await t.seed(null);
    else await t.steps();
    if (kind === "today" || kind === "welcome") {
      await t.page.goto("about:blank");
      await t.page.goto(`${t.server.url}#/today`, { waitUntil: "commit" });
      return t.page.evaluate(
        () =>
          new Promise((done) => {
            const long = [];
            let blank = 0;
            try { new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); }).observe({ type: "longtask", buffered: true }); } catch {}
            const look = () => {
              const words = document.querySelector("main")?.innerText ?? "";
              if (/Start |How do you want to start|Choose your goal|Continue/.test(words + (document.querySelector("#root")?.innerText ?? ""))) requestAnimationFrame((n) => done({ ms: Math.round(n), blank, longest: Math.round(Math.max(0, ...long)) }));
              else { blank++; requestAnimationFrame(look); }
            };
            look();
          }),
      );
    }
    for (let i = 0; i < 3; i++) await t.tap("Continue", { settle: i === 2 ? 0 : 500 });
    if (kind === "estimate")
      return t.page.evaluate(
        () =>
          new Promise((done) => {
            const from = performance.now();
            const look = () => {
              const text = document.querySelector(".fs-vol-option")?.closest("section, fieldset, [role=radiogroup]")?.innerText ?? "";
              if (/\d+ (of \d+ )?sets/.test(text) || performance.now() - from > 20000) requestAnimationFrame((n) => done({ ms: Math.round(n - from), busyShown: true, text: text.slice(0, 80) }));
              else requestAnimationFrame(look);
            };
            look();
          }),
      );
    // Pressed as soon as Step 4 is there, with its estimates still to come.
    await t.visible(t.button("Build my plan"));
    // It lies where Continue was: the app ignores a second tap there for 300 ms.
    await uncovered(t.page);
    const box = await hitBox(t.button("Build my plan"));
    await t.page.evaluate(() => {
      const B = (window.__b = { up: null, busy: null, done: null, long: [], widest: 0, last: 0 });
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) B.long.push(e.duration); }).observe({ type: "longtask" }); } catch {}
      const foot = () => document.querySelector(".fs-foot")?.innerText ?? "";
      const was = foot();
      addEventListener("pointerup", (e) => (B.up = e.timeStamp), { capture: true, once: true });
      const look = (n) => {
        if (B.up) {
          B.widest = Math.max(B.widest, B.last ? n - B.last : 0);
          B.last = n;
          if (B.busy === null && (foot() !== was || document.querySelector("[aria-busy=true]"))) B.busy = n;
          if (/Accept plan/.test(document.querySelector("#root").innerText)) { B.done = n; return; }
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await t.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await t.page.waitForFunction(() => window.__b.done, undefined, { timeout: 25000 });
    await t.page.waitForTimeout(100);
    return t.page.evaluate(() => { const b = window.__b; return { ms: Math.round(b.done - b.up), firstSign: Math.round((b.busy ?? b.done) - b.up), widestGap: Math.round(b.widest), longest: Math.round(Math.max(0, ...b.long)) }; });
  };
  for (let i = 0; i < 5; i++) values.push(await once());
  const busy = Math.max(load.load1m, sampleMachineLoad().load1m) > load.quietThreshold;
  const summary = { ...summarizeTimings(values.map((v) => v.ms)), runs: values };
  const rows = { today: "S06 S07 I24", welcome: "S01 S19 I24", estimate: "S04 I04", build: "S05 I04" }[kind];
  if (kind === "build") {
    let current = { p95: 400, gap: 400 };
    const sign = t.probe("cold/build-sign", "S05.D I04.D", "“Build my plan” answers at once, even while it works", async () => current, (v) => v.p95 <= BUDGETS.releaseP95Ms + 17 && v.gap <= 100, { budget: "first sign p95 ≤ 80 ms (+1 frame), no frame gap over 100 ms", proxy: "Animation frames, not presented frames" });
    sign.judgeOnly("no sign for 400 ms", current);
    current = { p95: summarizeTimings(values.map((v) => v.firstSign)).p95, gap: Math.max(...values.map((v) => v.widestGap)), runs: values };
    await sign.now();
    sign.record.timing = true;
    if (busy) sign.record.status = "invalid-load";
  }
  // §7 asks for these numbers and sets no budget for them, so none is made up.
  await t.observe(`cold/${kind}`, rows.split(" ").map((r) => `${r}.D`).join(" "), `Five fresh loads: ${{ today: "until Today can be used", welcome: "until setup can be used", estimate: "from Step 4 until the set counts are there", build: "from “Build my plan” until the plan is there" }[kind]}. No budget in §7`, { ...summary, busy });
}

const timed = (id, title, run) => ({ id, owner: "timing", title, timed: true, run });
export default [
  timed("time-slider", "Time slider: sweeps, reversal, ends, tap, pan, keys", sliderRun),
  timed("time-chart", "Chart: drag, leaving, resize", chartRun),
  timed("cold-today", "Cold start with a log", (t) => coldRun(t, "today")),
  timed("cold-welcome", "Cold start on a new device", (t) => coldRun(t, "welcome")),
  timed("cold-estimate", "Step 4 estimate after a fresh load", (t) => coldRun(t, "estimate")),
  timed("cold-build", "“Build my plan” after a fresh load", (t) => coldRun(t, "build")),
];
