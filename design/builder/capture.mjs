#!/usr/bin/env node
// Every phase 1 screen and state of the split builder, photographed, filmed
// and measured on two engines and two phones.
//
//   node design/builder/capture.mjs --round 1
//   node design/builder/capture.mjs --round 2 --only editor,week --engine webkit
//
// It builds the app into a temporary folder and serves it on a free loopback
// port. Nothing in dist and no real data is touched.

import { mkdirSync, rmSync } from "node:fs";
import { loadavg } from "node:os";
import { join, resolve } from "node:path";
import {
  buildApp,
  getBuildInfo,
  loadAppModules,
  REPO_ROOT,
} from "../v6/tools/lib/build.mjs";
import { ImageComposer } from "../v6/tools/lib/compose.mjs";
import { buildFixtures } from "../v6/tools/lib/fixtures.mjs";
import { startServer } from "../v6/tools/lib/server.mjs";
import { Film } from "./capture/film.mjs";
import { readRound, writeRound } from "./capture/report.mjs";
import { bases, scenes } from "./capture/scenes.mjs";
import { launch, Phone } from "./capture/stage.mjs";

const REVIEW =
  "/Users/AB/.t3/scratch/2026-12-24-what-is-a-software-factory-2e8f905a/formline-work/builder-review";
const HELP = `node design/builder/capture.mjs [options]
  --round <n>        Write to ${REVIEW}/round-<n> (default 1)
  --out <dir>        Write somewhere else instead
  --only <a,b>       Scenes by id, or by part of one (see --list)
  --engine <name>    chromium, webkit or both (default both)
  --sizes <WxH,…>    Default 390x844,320x568
  --workers <n>      Phones at a time, 1 to 3 (default 3)
  --app <dir>        App to build (default this checkout)
  --list             Print the scenes and stop
Needs WebKit 2359, or WEBKIT_EXECUTABLE pointing to another one.
A full run starts the round again. One with --only, --engine or a single size
replaces just what it plays and updates the sheets it is on. Exit code 1 means a scene could
not be played; findings alone do not fail a run.`;

function options(argv) {
  const o = {
    out: join(REVIEW, "round-1"),
    only: [],
    engines: ["chromium", "webkit"],
    sizes: "390x844,320x568",
    workers: 3,
    app: REPO_ROOT,
    list: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const next = () => {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${argv[i - 1]} needs a value`);
      return value;
    };
    const flag = argv[i];
    if (flag === "--round") {
      const round = next();
      if (!/^[\w-]+$/.test(round)) throw new Error("--round takes a number");
      o.out = join(REVIEW, `round-${round}`);
    } else if (flag === "--out") o.out = resolve(next());
    else if (flag === "--only") o.only = next().split(",").filter(Boolean);
    else if (flag === "--engine") {
      const engine = next();
      if (engine !== "both") o.engines = [engine];
    } else if (flag === "--sizes") o.sizes = next();
    else if (flag === "--workers") o.workers = Number(next());
    else if (flag === "--app") o.app = resolve(next());
    else if (flag === "--list") o.list = true;
    else if (flag === "--help" || flag === "-h") {
      console.log(HELP);
      process.exit(0);
    } else throw new Error(`Unknown option ${flag}\n${HELP}`);
  }
  if (o.engines.some((e) => !["chromium", "webkit"].includes(e)))
    throw new Error("--engine is chromium, webkit or both");
  if (![1, 2, 3].includes(o.workers)) throw new Error("--workers is 1 to 3");
  o.sizes = o.sizes.split(",").map((size) => {
    const [width, height] = size.split("x").map(Number);
    if (!width || !height) throw new Error(`Not a size: ${size}`);
    return { width, height };
  });
  return o;
}

const o = options(process.argv.slice(2));
// A whole id means that scene. Anything else means every id that contains it.
const matches = (id) => (part) =>
  scenes.some((s) => s.id === part) ? id === part : id.includes(part);
const wanted = scenes.filter(
  (s) => !o.only.length || o.only.some(matches(s.id)),
);
if (o.list) {
  for (const s of scenes) console.log(`${s.id.padEnd(20)} ${s.title}`);
  process.exit(0);
}
if (!wanted.length) throw new Error("No scene matches --only. Try --list.");

const started = Date.now();
const build = getBuildInfo(o.app);
const name = `${build.gitSha}${build.gitDirty ? " with local changes" : ""}`;
console.log(`Building ${name}`);
const app = buildApp(o.app);
const browsers = {};
let server;
let darkroom;
const results = [];
try {
  const fixtures = buildFixtures(await loadAppModules(o.app));
  server = await startServer(o.app, app.outDir);
  // A run of some scenes updates a round. A full one starts it again.
  const partial =
    o.only.length > 0 || o.engines.length < 2 || o.sizes.length < 2;
  const kept = partial ? readRound(o.out) : [];
  for (const part of partial
    ? ["failures"]
    : ["stills", "frames", "sheets", "films", "failures"])
    rmSync(join(o.out, part), { recursive: true, force: true });
  mkdirSync(o.out, { recursive: true });
  for (const engine of o.engines)
    browsers[engine] = await launch(o.app, engine);
  darkroom = browsers.chromium ?? (await launch(o.app, "chromium"));
  const composer = new ImageComposer(darkroom);
  await composer.init();
  const film = new Film(composer);

  // A starting point is only storage, so one phone builds it for all of them.
  const made = new Map();
  const combos = o.engines.flatMap((engine) =>
    o.sizes.map((size) => ({ engine, size })),
  );
  /** Resolves to what a new phone starts with, or to why there is nothing. */
  const make = async (from) => {
    const [{ engine, size }] = combos;
    const maker = new Phone({
      ...combos[0],
      browser: browsers[engine],
      server,
    });
    try {
      await bases[from](Object.assign(maker, { scene: from, fixtures }));
      return await maker.storage();
    } catch (e) {
      await maker.page
        ?.screenshot({
          path: failure(
            `${engine}-${size.width}x${size.height}`,
            `start-${from}`,
          ),
        })
        .catch(() => {});
      return new Error(
        `Start “${from}” failed after ${maker.trail.at(-1) ?? "opening"}: ${short(e)}`,
      );
    } finally {
      await maker.close();
    }
  };
  const play = async ({ engine, size }, scene) => {
    const phone = new Phone({
      browser: browsers[engine],
      engine,
      size,
      server,
      out: o.out,
      film,
    });
    phone.scene = scene.id;
    const since = performance.now();
    phone.fixtures = fixtures;
    let error = null;
    try {
      const { from } = scene;
      if (from && !made.has(from)) made.set(from, make(from));
      const storage = from && (await made.get(from));
      if (storage instanceof Error) throw storage;
      await scene.play(phone, storage);
    } catch (e) {
      error = `${short(e)}${phone.trail.length ? ` · last touch: ${phone.trail.at(-1)}` : ""}`;
      await phone.page
        ?.screenshot({ path: failure(phone.combo, scene.id) })
        .catch(() => {});
    }
    if (phone.errors?.length)
      phone.check(
        "no script errors",
        false,
        [...new Set(phone.errors)].join(" | "),
      );
    await phone.close();
    const played = performance.now();
    for (const f of phone.films) await film.develop(f, o.out);
    const whole = Math.round;
    results.push({
      scene: scene.id,
      title: scene.title,
      group: scene.group,
      combo: phone.combo,
      build: name,
      error,
      stills: phone.stills,
      films: phone.films,
      checks: phone.checks,
      ms: {
        all: whole(performance.now() - since),
        settling: whole(phone.spent.settle),
        stills: whole(phone.spent.still),
        developing: whole(performance.now() - played),
      },
    });
    console.log(
      `${error ? "✗" : "·"} ${phone.combo} ${scene.id}${error ? `  ${error}` : ""}`,
    );
  };
  const ms = (n) => `${(n / 1000).toFixed(1)} s`;
  const short = (e) =>
    String(e?.message ?? e)
      .split("\n")[0]
      .slice(0, 240);
  const failure = (combo, id) => {
    mkdirSync(join(o.out, "failures", combo), { recursive: true });
    return join(o.out, "failures", combo, `${id}.png`);
  };
  // Every phone takes whichever scene is next, so none waits for another.
  const waiting = wanted.flatMap((scene) =>
    combos.map((combo) => [combo, scene]),
  );
  await Promise.all(
    Array.from({ length: Math.min(o.workers, waiting.length) }, async () => {
      for (let next; (next = waiting.shift());) await play(...next);
    }),
  );

  const captured = Date.now();
  const now = new Set(results.map((r) => `${r.scene}/${r.combo}`));
  const { summary } = await writeRound({
    out: o.out,
    results: [
      ...results,
      ...kept.filter((r) => !now.has(`${r.scene}/${r.combo}`)),
    ],
    meta: {
      at: new Date(started).toISOString(),
      seconds: Math.round((Date.now() - started) / 1000),
      load: loadavg().map((n) => Math.round(n * 10) / 10),
      browsers: Object.fromEntries(
        Object.entries(browsers).map(([k, b]) => [k, b.version()]),
      ),
    },
    played: new Set(results.map((r) => r.scene)),
    browser: darkroom,
    scenes,
  });
  await composer.close();
  console.log(
    `\nBuilt in ${ms(app.buildMs)}, captured in ${ms(captured - started - app.buildMs)}, laid out in ${ms(Date.now() - captured)}\n${summary}\n${join(o.out, "index.md")}`,
  );
  if (results.some((r) => r.error)) process.exitCode = 1;
} finally {
  for (const browser of new Set([...Object.values(browsers), darkroom]))
    await browser?.close().catch(() => {});
  await server?.close();
  app.cleanup();
}
