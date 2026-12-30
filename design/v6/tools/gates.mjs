#!/usr/bin/env node
// Formline acceptance gates (design/v6/direction.md §7, steps 1–6).
//
//   node design/v6/tools/gates.mjs --label round-3
//
// Timed cases run first, one at a time, on a quiet machine. Everything else
// runs next to each other afterwards. Each case is saved when it ends, so
// --resume carries on where a run stopped. Results: gates.md and gates.json.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildApp, DEFAULT_GATES_ROOT, getBuildInfo, loadAppModules, REPO_ROOT } from "./lib/build.mjs";
import { buildFixtures } from "./lib/fixtures.mjs";
import { ENVS, launch, openPage } from "./lib/gates/browser.mjs";
import { allCases } from "./lib/gates/cases/index.mjs";
import { sleep, Tester } from "./lib/gates/kit.mjs";
import { writeReport } from "./lib/gates/report.mjs";
import { sampleMachineLoad } from "./lib/gates/stats.mjs";
import { startServer } from "./lib/server.mjs";

const args = { app: REPO_ROOT, label: "", out: "", browser: "both", env: "", only: "", owner: "", cpu: 4, reps: 20, workers: 4, wait: 15, resume: false, reportOnly: false, reference: "", anyLoad: false, list: false };
const HELP = `node design/v6/tools/gates.mjs [options]
  --label <name>       Name of the run. Results go to ${DEFAULT_GATES_ROOT}/<name>/
  --app <folder>       The app to build and judge (default: this repository)
  --out <folder>       Another place for the results
  --only a,b           Cases whose id starts with one of these
  --owner a,b          Cases of these screens: today workout plan builder setup history account shell timing
  --browser chrome|webkit|both
  --env a,b            Environments, for example chrome-390,webkit-320-text200
  --reps <n>           Measured repetitions of each timed action (20, after one warm-up)
  --cpu <n>            Slow Chrome down this many times for timed cases (4)
  --workers <n>        Cases next to each other in the untimed part (4)
  --wait <minutes>     How long to wait for a quiet machine before timing (15)
  --any-load           Time without waiting. Results under load are marked invalid
  --resume             Keep finished cases of this label, run the rest
  --report-only        Write the report again from saved cases
  --reference <run>    An older run whose failures count as proof that a gate can fail
  --list               Print the cases and stop`;
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i].replace(/^--/, "").replace(/-(\w)/g, (_, c) => c.toUpperCase());
  if (key === "help" || key === "h") {
    console.log(HELP);
    process.exit(0);
  }
  if (!(key in args)) throw new Error(`Unknown option ${process.argv[i]}\n\n${HELP}`);
  if (typeof args[key] === "boolean") args[key] = true;
  else args[key] = typeof args[key] === "number" ? Number(process.argv[++i]) : process.argv[++i];
}
args.app = resolve(args.app);
args.label ||= `gates-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
const out = args.out ? resolve(args.out) : join(DEFAULT_GATES_ROOT, args.label);
const saved = join(out, "cases");

const split = (text) => text.split(",").map((s) => s.trim()).filter(Boolean);
const cases = allCases.filter(
  (c) => (!args.only || split(args.only).some((s) => c.id.startsWith(s))) && (!args.owner || split(args.owner).includes(c.timed ? "timing" : c.owner)),
);
const jobs = cases.flatMap((c) =>
  ENVS.filter(
    (e) =>
      (args.browser === "both" || e.engine === args.browser) &&
      (!args.env || split(args.env).includes(e.key)) &&
      (c.envs ? c.envs(e) : e.kind === "plain"),
  ).map((env) => ({ case: c, env, file: join(saved, `${c.id}--${env.key}.json`) })),
);
if (args.list) {
  for (const c of cases) console.log(`${c.timed ? "timed  " : "       "}${c.owner.padEnd(8)} ${c.id.padEnd(34)} ${jobs.filter((j) => j.case === c).map((j) => j.env.key).join(" ")}`);
  process.exit(0);
}

const began = Date.now();
const minutes = () => `${((Date.now() - began) / 60000).toFixed(1)} min`;
mkdirSync(saved, { recursive: true });
const metaFile = join(out, "run.json");
const earlier = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, "utf8")) : null;

function report() {
  const wanted = readdirSync(saved).filter((f) => f.endsWith(".json"));
  const results = wanted.map((f) => JSON.parse(readFileSync(join(saved, f), "utf8")));
  const meta = JSON.parse(readFileSync(metaFile, "utf8"));
  let reference = null;
  if (args.reference || meta.reference) {
    const file = join(resolve(DEFAULT_GATES_ROOT, args.reference || meta.reference), "gates.json");
    if (existsSync(file)) reference = JSON.parse(readFileSync(file, "utf8"));
  }
  return writeReport(out, { meta, results, reference });
}

if (args.reportOnly) {
  console.log(report().line);
  process.exit(0);
}

/** One label speaks for one version of the app. A changed tree needs a new label. */
const source = (() => {
  const hash = createHash("sha256");
  for (const part of ["index.html", "package-lock.json", "vite.config.ts", "public", "pwa", "src"]) {
    const at = join(args.app, part);
    if (!existsSync(at)) continue;
    const files = statSync(at).isDirectory() ? readdirSync(at, { recursive: true }).map((f) => join(at, f)).filter((f) => statSync(f).isFile()) : [at];
    for (const f of files.sort()) if (!/\.test\.tsx?$|\.DS_Store$/.test(f)) hash.update(f.slice(args.app.length)).update(readFileSync(f));
  }
  return hash.digest("hex").slice(0, 12);
})();
if (earlier?.source && earlier.source !== source && readdirSync(saved).length) {
  console.error(`[gates] The app has changed since the results of “${args.label}” were taken (${earlier.source} → ${source}). Take a new --label, else two versions would share one report.`);
  process.exit(1);
}

const load = () => sampleMachineLoad();
/** Waits for a quiet machine. Between cases a little more is allowed, because the last case still counts in the one-minute load. */
async function quiet(limitMinutes, limit = load().startThreshold) {
  if (args.anyLoad) return;
  const until = Date.now() + limitMinutes * 60000;
  let said = false;
  while (load().load1m > limit && Date.now() < until) {
    if (!said) console.log(`[gates] Load ${load().load1m} is over ${limit}. Waiting for a quiet machine…`);
    said = true;
    await sleep(5000);
  }
}

console.log(`[gates] ${jobs.length} runs of ${cases.length} cases → ${out}`);
const build = buildApp(args.app);
const mod = await loadAppModules(args.app);
const fx = { ...buildFixtures(mod), mod };
const info = getBuildInfo(args.app);
const meta = {
  label: args.label,
  app: args.app,
  sha: info.gitSha,
  source,
  dirty: info.gitDirty,
  buildSeconds: build.buildMs / 1000,
  command: `node design/v6/tools/gates.mjs ${process.argv.slice(2).join(" ")}`,
  startedAt: args.resume && earlier ? earlier.startedAt : new Date().toISOString(),
  minutes: args.resume && earlier ? earlier.minutes : 0,
  reference: args.reference || (args.resume && earlier?.reference) || "",
  cpu: args.cpu,
  reps: args.reps,
  machine: load(),
  loads: args.resume && earlier ? earlier.loads : [],
  browsers: earlier?.browsers ?? {},
};
const keep = () => writeFileSync(metaFile, JSON.stringify({ ...meta, minutes: meta.minutes + (Date.now() - began) / 60000 }, null, 1));

let failed = 0;
let done = 0;
const todo = jobs.filter((job) => {
  if (args.resume && existsSync(job.file)) {
    // A run that stopped or failed on a very busy machine is worth another try.
    const old = JSON.parse(readFileSync(job.file, "utf8"));
    const busy = Math.max(...old.load) > load().quietThreshold;
    if (!busy || !(old.error || old.probes.some((p) => p.status === "fail"))) return false;
  }
  rmSync(job.file, { force: true });
  return true;
});
if (todo.length < jobs.length) console.log(`[gates] ${jobs.length - todo.length} already done`);

const browsers = {};
const open = async (engine) => {
  if (!browsers[engine]?.isConnected()) browsers[engine] = await launch(args.app, engine);
  meta.browsers[engine] = browsers[engine].version();
  return browsers[engine];
};

const LIMIT = { contact: 50, key: 50, release: 80, "release-held": 80 };
const narrow = (r) => {
  const limit = LIMIT[r.id.split("/").at(-1)];
  return Boolean(limit) && (JSON.parse(r.value).p95 ?? 0) > limit * 0.9;
};

async function run(job, server, attempts = []) {
  const { case: c, env, file } = job;
  const results = [];
  const at = Date.now();
  const before = load();
  let error = null;
  let session;
  const cleanups = [];
  try {
    session = await openPage(await open(env.engine), env, { cpu: c.timed && env.engine === "chrome" ? args.cpu : 1, context: c.context });
    server.clearApiOverrides();
    const t = new Tester({ ...session, env, server, fx, caseId: c.id, owner: c.owner, evidenceDir: join(out, "evidence"), results });
    Object.assign(t, { cleanups, appDir: args.app, dist: build.outDir, reps: args.reps, quiet: () => quiet(2, load().quietThreshold * 0.77), browser: browsers[env.engine] });
    const limit = c.timed ? 900_000 : 150_000;
    let timer;
    await Promise.race([
      c.run(t),
      new Promise((_, fail) => (timer = setTimeout(() => fail(new Error(`Took longer than ${limit / 1000} s`)), limit))),
    ]).finally(() => clearTimeout(timer));
  } catch (e) {
    error = String(e?.message ?? e).split("\n").slice(0, 4).join(" ").replace(/\u001b\[\d+m/g, "");
    if (session)
      await session.page.screenshot({ path: join(out, "evidence", `stopped-${c.id}-${env.key}.png`) }).catch(() => {});
  }
  await session?.context.close().catch(() => {});
  for (const clean of cleanups) await clean().catch(() => {});
  const after = load();
  meta.loads.push([Math.round((Date.now() - Date.parse(meta.startedAt)) / 1000), after.load1m]);
  writeFileSync(
    file,
    JSON.stringify({ case: c.id, owner: c.owner, title: c.title, rows: c.rows ?? "", env: env.key, timed: Boolean(c.timed), seconds: (Date.now() - at) / 1000, load: [before.load1m, after.load1m], attempts, error, probes: results }, null, 1),
  );
  keep();
  // A timing that failed, or passed by less than a tenth of its budget, while
  // something else was running is taken once or twice more, when it is quiet.
  const shaky = c.timed && !args.anyLoad && after.load1m > after.startThreshold && results.some((r) => r.timing && (r.busy || r.status === "fail" || narrow(r)));
  if (shaky && attempts.length < 2) {
    console.log(`[gates] ${c.id} ${env.key}: load ${after.load1m}, taken again when it is quiet`);
    await quiet(10);
    return run(job, server, [...attempts, { load: [before.load1m, after.load1m], results: results.filter((r) => r.timing).map((r) => ({ id: r.id, status: r.status, value: r.value })) }]);
  }
  done++;
  const bad = results.filter((r) => r.status === "fail").length;
  const weak = results.filter((r) => r.status === "unproven").length;
  if (bad || error) failed++;
  console.log(`[gates] ${done}/${todo.length} ${minutes()} ${c.id} ${env.key}: ${results.length} probes${bad ? `, ${bad} FAIL` : ""}${weak ? `, ${weak} unproven` : ""}${error ? ` · STOPPED: ${error}` : ""}`);
}

try {
  mkdirSync(join(out, "evidence"), { recursive: true });
  const timed = todo.filter((j) => j.case.timed);
  if (timed.length) {
    await quiet(args.wait);
    const server = await startServer(args.app, build.outDir);
    for (const job of timed) await run(job, server);
    await server.close();
  }
  const rest = todo.filter((j) => !j.case.timed);
  await Promise.all(
    Array.from({ length: Math.min(args.workers, rest.length) }, async () => {
      const server = await startServer(args.app, build.outDir);
      for (let job; (job = rest.shift()); ) await run(job, server);
      await server.close();
    }),
  );
} finally {
  for (const browser of Object.values(browsers)) await browser.close().catch(() => {});
  build.cleanup();
}
keep();
console.log(`[gates] ${report().line} · ${minutes()}`);
process.exit(0);
