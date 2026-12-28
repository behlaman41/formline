#!/usr/bin/env node
// How fast the split builder answers, with no camera running, and whether its
// controls stay inside a phone's safe area.
//
//   node design/builder/response.mjs
//   node design/builder/response.mjs --only toggle,editor --engine webkit
//   node design/builder/response.mjs --build <out>/build --out <other folder>
//   node design/builder/response.mjs --report --out <folder>   (from raw runs)
//
// One phone at a time. The build is kept beside the results, so a doubtful
// number can be measured again on the very same build.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildApp, getBuildInfo, REPO_ROOT } from "../v6/tools/lib/build.mjs";
import {
  analyzeRafIntervals,
  BUDGETS,
  measureIdlePeriod,
  sampleMachineLoad,
  summarizeTimings,
} from "../v6/tools/lib/gates/stats.mjs";
import { startServer } from "../v6/tools/lib/server.mjs";
import { bases, ui } from "./capture/scenes.mjs";
import { launch, Phone } from "./capture/stage.mjs";
import {
  audit,
  install,
  partlyIn,
  reachable,
  uncovered,
} from "./response/probe.mjs";

const { values: o } = parseArgs({
  options: {
    out: {
      type: "string",
      default:
        "/Users/AB/.t3/scratch/2026-12-24-what-is-a-software-factory-2e8f905a/formline-work/builder-review/round-1-response",
    },
    build: { type: "string" },
    engine: { type: "string", default: "chromium,webkit" },
    sizes: { type: "string", default: "390x844,320x568,390x844+insets" },
    only: { type: "string" },
    reps: { type: "string", default: "20" },
    report: { type: "boolean" },
  },
});
const OUT = resolve(o.out);
const REPS = Number(o.reps);
const INSETS = { top: 47, bottom: 34 };
const HOLD = 120;
/** Between the taps of a quick thumb. Without it they land all at once. */
const APART = 80;
const CONTROL = "control, blocked 130 ms";

/* Which build */

const digest = (dir, names) => {
  const hash = createHash("sha256");
  const files = names.flatMap((name) =>
    existsSync(join(dir, name))
      ? readdirSync(join(dir, name), { recursive: true, withFileTypes: true })
          .filter((f) => f.isFile())
          .map((f) => join(f.parentPath, f.name))
      : [],
  );
  for (const file of files.sort())
    hash.update(file.slice(dir.length)).update(readFileSync(file));
  return hash.digest("hex").slice(0, 12);
};
/** Others edit this checkout. A build that spans an edit is made again. */
function build() {
  const kept = join(OUT, "build");
  for (let i = 0; i < 4; i++) {
    const before = digest(REPO_ROOT, ["src", "public"]);
    const app = buildApp(REPO_ROOT);
    const same = before === digest(REPO_ROOT, ["src", "public"]);
    if (same) cpSync(app.outDir, kept, { recursive: true, force: true });
    app.cleanup();
    if (!same) continue;
    const { gitSha, gitDirty } = getBuildInfo(REPO_ROOT);
    const patch = execFileSync("git", ["diff", "HEAD", "--", "src"], {
      cwd: REPO_ROOT,
      maxBuffer: 1e8,
    });
    writeFileSync(join(OUT, "source.patch"), patch);
    const id = { gitSha, gitDirty, source: before };
    writeFileSync(join(OUT, "build.json"), JSON.stringify(id));
    return kept;
  }
  throw new Error("The source kept changing during the build");
}

/* Hands */

async function touch(t, points, hold = 0, apart = 0) {
  const { page, cdp } = t;
  if (!cdp && hold) {
    // WebKit can only be tapped, not held. A mouse stands in.
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    await page.waitForTimeout(hold);
    return page.mouse.up();
  }
  // Sent without waiting for an answer, so quick taps can really queue up.
  const sent = [];
  for (const { x, y } of points) {
    if (apart && sent.length) await page.waitForTimeout(apart);
    if (!cdp) {
      sent.push(page.touchscreen.tap(x, y));
      continue;
    }
    const send = (type, touchPoints) =>
      sent.push(cdp.send("Input.dispatchTouchEvent", { type, touchPoints }));
    send("touchStart", [{ x, y, id: 1 }]);
    if (hold) await page.waitForTimeout(hold);
    send("touchEnd", []);
  }
  await Promise.all(sent);
}
async function aim(loc) {
  await loc.scrollIntoViewIfNeeded();
  return loc.evaluate(reachable);
}
const tap = async (t, loc) => touch(t, [await aim(loc)]);
const read = (t, state, arg) =>
  t.page.evaluate(([s, a]) => window.__probe.read(s, a), [state, arg]);

/** Taps, waits until the screen rests, and returns what the page saw. */
async function measure(t, targets, how, hold, apart) {
  const list = [targets].flat();
  const points = [];
  for (const loc of list) points.push(await aim(loc));
  const { act, ...rest } = how;
  const spec = { taps: points.length, target: points[0], ...rest };
  await t.page.evaluate((s) => window.__probe.arm(s), spec);
  await (act ? act(points) : touch(t, points, hold, apart));
  return judge(await t.page.evaluate(() => window.__probe.finished), spec);
}
function judge(run, { want, taps, via }) {
  // Every state in between has to have been there, or a tap did nothing.
  const steps = via ?? [want];
  return {
    ...run,
    want,
    contact: run.tint === null ? null : run.tint - run.downs[0],
    dom: run.dom === null ? null : run.dom - run.ups.at(-1),
    release: run.done === null ? null : run.done - run.ups.at(-1),
    lost: run.clicks !== taps || `${run.seen}` !== `${steps}`,
    kept: run.final === want,
    longest: Math.max(0, ...run.long),
  };
}

/* What is tapped. `take` measures one tap or one burst of them. */

const row = (t, i) => t.page.locator(".bd-lift").nth(i);
const dayTab = (t, n) => t.page.locator(".sb-days button").nth(n - 1);
const inSheet = (t, name) =>
  t.page.locator("dialog[open]").getByRole("button", { name });
const closeSheet = async (t) => {
  await tap(t, inSheet(t, "Close"));
  await t.settle();
};

const actions = [
  {
    id: "toggle",
    view: "lifts",
    async before(t) {
      const free = t.page.locator('.sb-row[data-standing="off"]').first();
      t.lift = await free.getAttribute("data-item");
      t.row = t.page.locator(`.sb-row[data-item="${t.lift}"]`);
    },
    rep: (t, i, take) =>
      take("Pick or unpick a lift", t.row, {
        ...{ state: "standing", arg: t.lift },
        want: i % 2 ? "off" : "picked",
      }),
    async burst(t, i, take) {
      const [a, b] = ["picked", "off"];
      await take(
        "Pick, unpick, pick or back, no pause",
        [t.row, t.row, t.row],
        {
          ...{ state: "standing", arg: t.lift },
          ...(i % 2
            ? { want: b, via: [b, a, b] }
            : { want: a, via: [a, b, a] }),
        },
      );
    },
  },
  {
    id: "day",
    view: "lifts",
    async rep(t, i, take) {
      const want = [3, 2, 4, 1][i % 4];
      await take("Switch day", dayTab(t, want), { state: "day", want });
    },
    burst: (t, i, take) =>
      take("Switch day and straight back", [dayTab(t, 4), dayTab(t, 1)], {
        ...{ state: "day", want: 1, via: [4, 1] },
      }),
  },
  {
    id: "editor",
    view: "day",
    async rep(t, i, take) {
      const want = await row(t, 1).locator("b").textContent();
      await take("Open the lift editor", row(t, 1), { state: "sheet", want });
      await take("Close it", inSheet(t, "Close"), { state: "sheet", want: "" });
    },
    async burst(t, i, take) {
      const name = (n) => row(t, n).locator("b").textContent();
      const [first, second] = [await name(1), await name(0)];
      const act = async ([a, b]) => {
        await touch(t, [a]);
        await t.page.evaluate(partlyIn);
        // On the dimmed screen above the sheet, as a thumb would.
        await touch(t, [{ x: t.size.width / 2, y: t.insets ? 56 : 20 }]);
        await row(t, 0).evaluate(uncovered, b);
        await touch(t, [b]);
      };
      await take(
        "Open, dismiss on the way in, open another on the way out",
        [row(t, 1), row(t, 0)],
        {
          ...{ state: "sheet", want: second, via: [first, "", second] },
          ...{ taps: 3, track: true, act },
        },
      );
      await closeSheet(t);
    },
  },
  {
    id: "stepper",
    view: "day",
    async before(t) {
      await tap(t, row(t, 1));
      await t.find(ui.anySheet);
    },
    after: closeSheet,
    async rep(t, i, take) {
      const want = `${Number(await read(t, "sets")) + (i % 2 ? -1 : 1)}`;
      const button = inSheet(t, i % 2 ? "Fewer sets" : "More sets");
      await take("One set more or fewer", button, { state: "sets", want });
    },
    async burst(t, i, take) {
      const by = i % 2 ? -1 : 1;
      const button = inSheet(t, by < 0 ? "Fewer sets" : "More sets");
      const was = Number(await read(t, "sets"));
      const via = [`${was + by}`, `${was + 2 * by}`];
      await take("Two sets, no pause", [button, button], {
        ...{ state: "sets", want: via[1], via },
      });
    },
  },
  {
    id: "reorder",
    view: "day",
    async rep(t, i, take) {
      const was = await read(t, "order");
      const [a, b, c, ...rest] = was.split(" | ");
      await tap(t, t.page.getByRole("button", { name: "Reorder" }));
      await tap(t, row(t, 0));
      const want = [b, c, a, ...rest].join(" | ");
      await take("Place a lift third", row(t, 2), { state: "order", want });
      const undo = t.page.getByRole("button", { name: /^Undo/ });
      await take("Undo it", undo, { state: "order", want: was });
    },
  },
];

/* One phone */

async function openPhone(combo, storage) {
  const t = new Phone({ ...combo, out: OUT });
  t.insets = combo.insets;
  if (t.insets) t.combo += "-insets";
  await t.open({ storage });
  await t.context.addInitScript(install);
  if (combo.engine === "chromium") {
    t.cdp = await t.context.newCDPSession(t.page);
    const { top, bottom } = t.insets ?? {};
    if (t.insets)
      await t.cdp.send("Emulation.setSafeAreaInsetsOverride", {
        insets: { top, topMax: top, bottom, bottomMax: bottom },
      });
    await t.cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  } else if (t.insets)
    // WebKit has no override, so the served styles say the numbers instead.
    await t.page.route("**/*.css", async (route) => {
      const response = await route.fetch();
      const body = (await response.text())
        .replace(/env\(\s*safe-area-inset-top[^)]*\)/g, `${INSETS.top}px`)
        .replace(
          /env\(\s*safe-area-inset-bottom[^)]*\)/g,
          `${INSETS.bottom}px`,
        );
      await route.fulfill({ response, body });
    });
  await t.page.reload({ waitUntil: "load" });
  await t.tap(ui.resume, "Resume split");
  await t.find([ui.seeDay, ui.addLifts, ui.save]);
  return t;
}
async function show(t, view) {
  await t.tap(ui.day(1), "Day 1");
  const [here, there] =
    view === "lifts" ? [ui.seeDay, ui.addLifts] : [ui.addLifts, ui.seeDay];
  if (!(await t.shows(here, [there]))) await t.tap(there, view);
  await t.find(here);
  await t.settle();
}

async function time(t, action, results) {
  await show(t, action.view);
  await action.before?.(t);
  const passes = [
    { pass: "tap", rep: action.rep },
    // With insets only the places differ, so the quick passes are enough.
    ...(t.insets
      ? []
      : [{ pass: `held ${HOLD} ms`, rep: action.rep, hold: HOLD }]),
    ...(action.burst ? [{ pass: "burst", rep: action.burst }] : []),
    // The editor paces itself by where the sheet is.
    ...(action.burst && action.id !== "editor" && !t.insets
      ? [{ pass: `burst, ${APART} ms apart`, rep: action.burst, apart: APART }]
      : []),
    // The reader has to call these slow, or it cannot be believed.
    ...(action.id === "toggle" && !t.insets
      ? [{ pass: CONTROL, rep: action.rep, slow: 130 }]
      : []),
  ];
  for (const { pass, rep, hold = 0, slow = 0, apart = 0 } of passes) {
    const reps = slow ? 4 : t.insets ? Math.min(REPS, 6) : REPS;
    const load = sampleMachineLoad();
    const idle = await measureIdlePeriod(t.page);
    const series = new Map();
    await t.page.evaluate((ms) => (window.__probe.slow = ms), slow);
    // Two to warm up, an even number so that what toggles is back. The same
    // taps held, or slowed, come right after and are still warm.
    const warm = hold || slow ? 0 : 2;
    for (let i = -warm; i < reps; i++)
      await rep(t, i + warm, async (title, targets, how) => {
        const run = await measure(t, targets, how, hold, apart);
        if (i < 0) return;
        if (!series.has(title)) series.set(title, []);
        series.get(title).push(run);
      });
    await t.page.evaluate(() => (window.__probe.slow = 0));
    for (const [title, runs] of series) {
      const s = summary(runs, { load, idle, control: pass === CONTROL });
      const { id } = action;
      results.push({ combo: t.combo, id, title, pass, ...s, runs });
      console.log(
        `${t.combo} · ${title} · ${pass} · release ${s.release.median}/${s.release.p95}/${s.release.worst} · lost ${s.lost} · ${s.verdict}`,
      );
    }
  }
  await action.after?.(t);
}
function summary(runs, { load, idle, control }) {
  for (const run of runs) {
    // From the last frame before the finger, so the gap it falls in counts.
    // Without one it counts from the finger, which makes the gap look shorter.
    const [down] = run.downs;
    const start = run.frames.findLast((f) => f <= down) ?? down;
    run.pace = analyzeRafIntervals(
      [start, ...run.frames.filter((f) => f > start)],
      idle.periodT,
    );
  }
  const of = (key) => summarizeTimings(runs.map((r) => r[key]));
  const [contact, dom, release] = ["contact", "dom", "release"].map(of);
  const count = (test) => runs.filter(test).length;
  const s = {
    ...{ n: runs.length, contact, dom, release, load, idle },
    lost: count((r) => r.lost),
    wrong: count((r) => !r.kept),
    missed: count((r) => r.pace.missedIntervals > 0),
    mostMissed: Math.max(...runs.map((r) => r.pace.missedIntervals)),
    widest: Math.max(...runs.map((r) => r.pace.maxGapMs)),
    longest: runs[0].canLong ? Math.max(...runs.map((r) => r.longest)) : null,
    span: summarizeTimings(runs.map((r) => r.ups.at(-1) - r.downs[0])).median,
    drift: Math.max(...runs.map((r) => r.drift ?? 0)),
  };
  if (runs[0].track) {
    const mid = (a) => a !== null && a !== undefined && a > 0.02 && a < 0.98;
    s.midway = count((r) => mid(r.away[1]) && mid(r.away[2]));
    s.overshoot = Math.max(
      ...runs.map((r) => r.tops.at(-1) - Math.min(...r.tops)),
    );
  }
  const over = [
    s.lost + s.wrong > 0 && "input lost",
    contact.p95 > BUDGETS.contactP95Ms && "contact",
    (release.p95 > BUDGETS.releaseP95Ms ||
      release.worst > BUDGETS.localSilenceMaxMs) &&
      "release",
    (s.missed > runs.length * 0.05 ||
      s.mostMissed > 1 ||
      s.widest > BUDGETS.maxGapRatioT * idle.periodT) &&
      "frames",
    s.longest >= BUDGETS.longTaskMs && "long task",
  ].filter(Boolean);
  s.over = over;
  if (control)
    s.verdict =
      release.min >= 130 && s.missed === runs.length
        ? "caught"
        : "NOT CAUGHT, do not believe this phone";
  else s.verdict = over.length ? `over: ${over.join(", ")}` : "within";
  return s;
}

/** Without insets the same audit has to find controls outside, as a control. */
async function safeArea(t, found) {
  const look = async (screen) => {
    await t.settle();
    const path = join(OUT, "stills", `${t.combo}-${screen}.png`);
    mkdirSync(join(OUT, "stills"), { recursive: true });
    await t.page.screenshot({ path });
    const result = await t.page.evaluate(audit, INSETS);
    found.push({ combo: t.combo, insets: !!t.insets, screen, path, ...result });
  };
  const toEnd = () =>
    t.page.evaluate(() => {
      for (const el of document.querySelectorAll("main, main *"))
        if (/auto|scroll/.test(getComputedStyle(el).overflowY))
          el.scrollTop = el.scrollHeight;
    });
  await show(t, "lifts");
  await look("lifts");
  await toEnd();
  await look("lifts-end");
  await show(t, "day");
  await look("day");
  await tap(t, row(t, 1));
  await t.find(ui.anySheet);
  await look("editor");
  await closeSheet(t);
  await t.tap(ui.menu, "Day options");
  await t.find(ui.anySheet);
  await look("options");
  await closeSheet(t);
  await t.tap(ui.week, "Week");
  await t.find(ui.save);
  await look("week");
  await toEnd();
  await look("week-end");
}

/* Report */

function report({ results, found, failures, meta }) {
  const t3 = (s) => `${s.median} / ${s.p95} / ${s.worst}`;
  const lines = [
    `# Split builder response and safe area, not filmed`,
    ``,
    `Build ${meta.build.gitSha}${meta.build.gitDirty ? " with local changes" : ""}, source ${meta.build.source}, bundle ${meta.bundle}. ${meta.at}. Chrome ${meta.browsers.chromium ?? "not run"} at 4× slower CPU, WebKit ${meta.browsers.webkit ?? "not run"} at full speed. One phone at a time, two warm-ups before the quick and burst series.`,
    ``,
    `Times are ms, median / p95 / worst, and proxies: from the event’s own timestamp to the animation frame after the first one that found the state. Not drawn frames, not hardware. “DOM” is when the page had the state. “Idle gap” is the widest gap over 60 frames with nothing touched right before the series, “load” the 1-minute average on ${sampleMachineLoad().cpuCount} cores. “Held” in WebKit is a mouse. “Touch lasts” is the median from the first contact to the last release. A burst of 0 ms is quicker than any finger and only shows that nothing gets lost.`,
    ``,
    `Budgets: contact p95 ≤ 50, release p95 ≤ 80 and worst ≤ 100, at least 95 % of runs without a missed frame, none over one, no gap over 2.1 frames, no task ≥ 50.`,
    ``,
    `| Phone | Action | Pass | Touch lasts | n | Contact | DOM | Release | Runs with a miss, most | Widest gap | Idle gap | Longest task | Lost, wrong end | Load | Result |`,
    `|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|`,
    ...results.map((r) =>
      [
        ...["", r.combo, r.title, r.pass, r.span, r.n],
        ...[t3(r.contact), t3(r.dom), t3(r.release)],
        ...[`${r.missed}, ${r.mostMissed}`, r.widest, r.idle.maxGapMs],
        ...[r.longest === null ? "not in WebKit" : Math.round(r.longest)],
        ...[`${r.lost}, ${r.wrong}`, r.load.load1m, r.verdict, ""],
      ]
        .join(" | ")
        .trim(),
    ),
    ``,
    `## Interrupted editor`,
    ``,
    ...results
      .filter((r) => r.midway !== undefined)
      .map(
        (r) =>
          `- ${r.combo}: ${r.n - r.wrong} of ${r.n} ended on the lift tapped last. Both interruptions landed while the sheet was moving in ${r.midway}. Highest above its rest ${r.overshoot.toFixed(1)} px.`,
      ),
    ``,
    `## Safe area ${INSETS.top} / ${INSETS.bottom} at 390`,
    ``,
    `Chrome uses its own override. For WebKit the served styles have the numbers in place of env(). Phones without insets are the control and have to show controls outside.`,
    ``,
    `| Phone | Screen | Controls | Highest | Lowest | Outside | Under 44 px | Sheet |`,
    `|---|---|---|---|---|---|---|---|`,
    ...found.map(
      (f) =>
        `| ${f.combo} | [${f.screen}](${f.path}) | ${f.controls} | ${f.highest.toFixed(1)} | ${f.lowest.toFixed(1)} | ${f.outside.map((x) => x.name).join(", ") || "none"} | ${f.small.map((x) => x.name).join(", ") || "none"} | ${f.sheet ? `${f.sheet.top.toFixed(1)} to ${f.sheet.bottom.toFixed(1)}` : ""} |`,
    ),
    ``,
    `## Could not be played`,
    ``,
    ...(failures.length ? failures.map((f) => `- ${f}`) : ["Nothing."]),
    ``,
  ];
  writeFileSync(join(OUT, "index.md"), lines.join("\n"));
  writeFileSync(
    join(OUT, "response.json"),
    JSON.stringify({ meta, results, safeArea: found, failures }),
  );
}

/* All of it */

mkdirSync(OUT, { recursive: true });
if (o.report) {
  const raw = JSON.parse(readFileSync(join(OUT, "response.json"), "utf8"));
  for (const r of raw.results)
    Object.assign(r, summary(r.runs, { ...r, control: r.pass === CONTROL }));
  report({ ...raw, found: raw.safeArea });
  process.exit(0);
}
const dist = o.build ? resolve(o.build) : build();
const info = JSON.parse(readFileSync(join(dist, "../build.json"), "utf8"));
const server = await startServer(REPO_ROOT, dist);
const browsers = {};
const state = {
  ...{ results: [], found: [], failures: [] },
  meta: {
    at: new Date().toISOString(),
    build: info,
    bundle: digest(dist, ["."]),
    reps: REPS,
    browsers: {},
  },
};
try {
  const engines = o.engine.split(",");
  for (const engine of engines) {
    browsers[engine] = await launch(REPO_ROOT, engine);
    state.meta.browsers[engine] = browsers[engine].version();
  }
  const combos = o.sizes.split(",").flatMap((text) => {
    const [size, insets] = text.split("+");
    const [width, height] = size.split("x").map(Number);
    return engines.map((engine) => ({
      ...{ engine, browser: browsers[engine], server, size: { width, height } },
      insets: insets && INSETS,
    }));
  });
  const maker = new Phone(combos[0]);
  await bases.week(maker);
  const storage = await maker.storage();
  await maker.close();
  const wanted = o.only?.split(",");
  for (const combo of combos) {
    const list = actions.filter((a) => !wanted || wanted.includes(a.id));
    const area =
      combo.size.width === 390 && (!wanted || wanted.includes("safe-area"));
    const jobs = [
      ...list.map((a) => [a.id, (t) => time(t, a, state.results)]),
      ...(area ? [["safe-area", (t) => safeArea(t, state.found)]] : []),
    ];
    for (const [id, job] of jobs) {
      let t;
      const since = performance.now();
      try {
        t = await openPhone(combo, storage);
        await job(t);
        if (t.errors.length) throw new Error(t.errors.join(" | "));
      } catch (e) {
        const why = String(e?.message ?? e).split("\n")[0];
        state.failures.push(`${t?.combo ?? combo.engine} ${id}: ${why}`);
        console.log(`✗ ${state.failures.at(-1)}`);
        mkdirSync(join(OUT, "failures"), { recursive: true });
        await t?.page
          .screenshot({ path: join(OUT, "failures", `${t.combo}-${id}.png`) })
          .catch(() => {});
      }
      await t?.close();
      const seconds = Math.round((performance.now() - since) / 1000);
      console.log(`  ${id} took ${seconds} s`);
      report(state);
    }
  }
  if (state.failures.length) process.exitCode = 1;
} finally {
  for (const browser of Object.values(browsers)) await browser.close();
  await server.close();
}
console.log(join(OUT, "index.md"));
