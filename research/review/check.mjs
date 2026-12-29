// Run from the project root: node research/review/check.mjs [part of parts]
// Reviews every week the other sweeps generate, and more with little equipment
// or other goals. Every profile here is synthetic. No offered change may make a
// week worse by the app's own measures, alone or after others in any order.
// "node research/review/check.mjs 1 4" does a quarter, so four can run at once.
import { build } from "esbuild";
import assert from "node:assert/strict";

const result = await build({
  stdin: {
    contents: `
 export * from "./src/planner";
 export * from "./src/model";
 export * from "./src/movements";
 export {applySetup} from "./src/setup/equipment";
 export {directSets} from "./src/planning/dose";
 export {observe} from "./src/builder/observations";
 export {saveProblem} from "./src/builder/model";
 export * from "./src/builder/review";
 `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  platform: "node",
  bundle: true,
  write: false,
  format: "esm",
});
const f = await import(
  "data:text/javascript;base64," +
    Buffer.from(result.outputFiles[0].contents).toString("base64")
);

const FOCUSES = [
  [],
  ["side_delts", "biceps"],
  ["side_delts", "calves"],
  ["chest"],
  ["back", "quads"],
  ["glutes", "hamstrings"],
  ["chest", "side_delts", "biceps"],
];
const SMALL = [
  ["dumbbell"],
  ["dumbbell", "bodyweight"],
  ["barbell"],
  ["cable"],
  ["machine"],
  ["bodyweight"],
];
const experiences = ["beginner", "intermediate", "advanced"];
const profiles = [];
const add = (group, focus, patch) => {
  const p = f.applySetup(
    {
      ...f.defaultProfile(),
      goal: focus.length ? "specialize" : "balanced",
      ...patch,
    },
    {},
  );
  for (const m of focus) p.priorities[m] = "emphasize";
  profiles.push([group, p]);
};
// As in research/volume/check.mjs, and with two days.
for (const splitStyle of ["focused", "flexible"])
  for (const focus of FOCUSES)
    for (const days of [2, 3, 4, 5, 6])
      for (const minutes of [45, 60, 75, 90])
        for (const experience of experiences)
          for (const volume of f.volumeLevels)
            add("volume", focus, {
              splitStyle,
              days,
              minutes,
              experience,
              volume,
            });
// As in research/programming-v3/check.mjs.
for (const days of [
  [0, 2, 4],
  [0, 1, 3, 4],
  [0, 1, 2, 4, 5],
  [0, 1, 2, 3, 4, 5],
])
  for (const times of [[30], [45], [60], [90], [30, 60, 45, 90, 45]]) {
    const dated = {
      splitStyle: "focused",
      days: days.length,
      minutes: times[0],
      schedule: days.map((weekday, i) => ({
        weekday,
        minutes: times[i % times.length],
      })),
    };
    const usual = ["side_delts", "calves"];
    for (const m of [null, ...f.muscles.filter((m) => !usual.includes(m))])
      add("weekdays", m ? [...usual, m] : usual, dated);
    for (const experience of experiences)
      add("cutting", usual, { ...dated, cutting: true, experience });
    for (const equipment of SMALL)
      add("equipment", usual, { ...dated, equipment });
  }
for (const equipment of SMALL)
  for (const days of [2, 3, 4, 5, 6])
    for (const splitStyle of ["focused", "flexible"])
      for (const volume of f.volumeLevels)
        add("equipment", [], { equipment, days, splitStyle, volume });

const [part, parts] = process.argv.slice(2).map(Number);
const mine = profiles.filter((_, i) => !parts || i % parts === part - 1);

/** The app's own measures, by what `observe` counts and says. */
function measure(draft) {
  const { plan } = draft;
  const { profile } = plan;
  const sets = f.directSets(plan.days);
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const kinds = f.observe(plan).map((x) => x.id.split(":")[0]);
  const count = (kind) => kinds.filter((x) => x === kind).length;
  return {
    short: sum(
      f.muscles.map((m) =>
        Math.max(0, f.targetSets(profile, m) - (sets[m] ?? 0)),
      ),
    ),
    over: sum(
      plan.days.map((d) => Math.max(0, f.dayMinutes(d) - f.dayLimit(plan, d))),
    ),
    crowded: count("day"),
    most: count("most"),
    order: count("order"),
    low: count("low") + count("gap"),
    equipment: count("equipment"),
  };
}
const seeded = (seed) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

const tally = {};
const plansWith = {};
const byGroup = {};
const samples = {};
let offers = 0;
let applied = 0;
let improved = 0;
const worse = [];
for (const [at, [group, profile]] of mine.entries()) {
  const plan = f.generatePlan(profile);
  const start = {
    plan,
    dayId: plan.days[0].id,
    view: "week",
    filter: "browse",
    query: "",
    scroll: 0,
    shapes: {},
    unknown: {},
    reuseWeights: false,
  };
  const step = (draft, finding) => {
    const next = f.applyFinding(draft, finding);
    applied++;
    assert.notEqual(next, draft, finding.id);
    const [was, now] = [measure(draft), measure(next)];
    const bad = Object.keys(was).filter((key) => now[key] > was[key]);
    if (bad.length || (!f.saveProblem(draft) && f.saveProblem(next)))
      worse.push([group, finding.id, bad, was, now]);
    return next;
  };
  const { findings } = f.review(start);
  const changes = findings.filter((x) => x.change);
  offers += changes.length;
  const row = (byGroup[group] ??= { plans: 0, noChange: 0, silent: 0 });
  row.plans++;
  if (!changes.length) row.noChange++;
  if (!findings.length) row.silent++;
  for (const key of new Set(
    findings.map((x) => `${x.change ? "change" : "advice"} ${x.kind}`),
  )) {
    plansWith[key] = (plansWith[key] ?? 0) + 1;
    samples[key] ??= findings.find((x) => key.endsWith(` ${x.kind}`)).text;
  }
  for (const x of findings) {
    const key = `${x.change ? "change" : "advice"} ${x.kind}`;
    tally[key] = (tally[key] ?? 0) + 1;
  }
  for (const x of changes) step(start, x);
  // In the order shown, then in two others.
  for (const random of [() => 0, seeded(at + 1), seeded(at + 9001)]) {
    let draft = start;
    for (let n = 0; ; n++) {
      assert(n < 30, "never ends");
      const open = f.review(draft).findings.filter((x) => x.change);
      if (!open.length) break;
      draft = step(draft, open[Math.floor(random() * open.length)]);
    }
    if (measure(draft).short < measure(start).short) improved++;
  }
}
console.table(byGroup);
console.log({ plans: mine.length, offers, applied, worse: worse.length });
console.log({ plansWith, tally, samples });
console.log({ runsThatFilledAShortMuscle: improved });
if (worse.length) console.log(JSON.stringify(worse.slice(0, 5), null, 1));
assert.equal(worse.length, 0);
