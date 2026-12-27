// Run from the project root. Every profile and workout here is synthetic.
import { build } from "esbuild";
import assert from "node:assert/strict";
const result = await build({
  stdin: {
    contents: `
 export * from "./src/planner";
 export * from "./src/model";
 export * from "./src/movements";
 export {applySetup} from "./src/setup/equipment";
 export {fresh} from "./src/session";
 export {importData,exportData} from "./src/storage";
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
let plans = 0,
  workouts = 0,
  short = 0;
function check(extra, days, times, options = {}) {
  const p = f.applySetup(
    {
      ...f.defaultProfile(),
      goal: "specialize",
      splitStyle: "focused",
      days: days.length,
      minutes: times[0],
      schedule: days.map((weekday, i) => ({
        weekday,
        minutes: times[i % times.length],
      })),
      ...options,
    },
    {},
  );
  const focus = ["side_delts", "calves", ...extra];
  for (const m of focus) p.priorities[m] = "emphasize";
  const plan = f.generatePlan(p);
  assert(plan.days.length > 0);
  const state = f.fresh(plan, 1700000000000);
  assert.deepEqual(
    f.importData(f.exportData(state)),
    JSON.parse(JSON.stringify(state)),
  );
  plans++;
  for (const [i, day] of plan.days.entries()) {
    workouts++;
    assert(f.dayMinutes(day) <= plan.profile.schedule[i].minutes);
    const ids = day.slots.map((s) => s.exerciseId);
    assert(ids.every((id) => f.available(p, id)));
    assert.equal(new Set(ids).size, ids.length);
    if (ids.some(f.isCompound)) assert(f.isCompound(ids[0]));
    for (const kind of ["lateral_raise", "elbow_flexion", "calf_raise"]) {
      const same = day.slots.filter((s) => f.pattern(s.exerciseId) === kind);
      // Above lean a second one is allowed, but only to hold more than six sets.
      // research/volume/check.mjs tests the full rule.
      if (same.length > 1) {
        assert.notEqual(plan.profile.volume, "lean");
        assert.equal(same.length, 2);
        assert(same[0].sets + same[1].sets > f.MAX_SLOT_SETS);
      }
    }
    for (const [i, id] of ids.entries())
      assert(
        !ids.slice(i + 1).some(
          (later) =>
            f.mustPrecede(later, id) &&
            // Chest finishes, fly included, before a triceps press.
            !(
              f.exercise(later).muscleGroup === "triceps" &&
              f.exercise(id).muscleGroup === "chest"
            ),
        ),
      );
  }
  const missed = focus.filter(
    (m) =>
      plan.days
        .flatMap((d) => d.slots)
        .filter((s) => f.exercise(s.exerciseId).muscleGroup === m)
        .reduce((n, s) => n + s.sets, 0) < f.targetSets(plan.profile, m),
  );
  if (missed.length) {
    short++;
    assert.match(
      plan.warnings.join(" "),
      /Below your starting sets|No available exercise/,
    );
  }
  return plan;
}
const main = check([], [0, 1, 3, 4], [60]);
for (const day of main.days)
  console.log(
    day.name,
    f.dayMinutes(day),
    day.slots
      .map((s) => f.exercise(s.exerciseId).name + " × " + s.sets)
      .join(", "),
  );
console.log(main.warnings);
const schedules = [
  [0, 2, 4],
  [0, 1, 3, 4],
  [0, 1, 2, 4, 5],
  [0, 1, 2, 3, 4, 5],
];
for (const days of schedules) {
  for (const times of [[30], [45], [60], [90], [30, 60, 45, 90, 45]]) {
    for (const m of [
      null,
      ...f.muscles.filter((m) => !["side_delts", "calves"].includes(m)),
    ])
      check(m ? [m] : [], days, times);
    for (const equipment of [
      ["dumbbell"],
      ["dumbbell", "bodyweight"],
      ["cable"],
      ["machine"],
      ["bodyweight"],
    ])
      check([], days, times, { equipment });
    for (const experience of ["beginner", "intermediate", "advanced"])
      check([], days, times, { cutting: true, experience });
  }
}
console.log({ plans, workouts, short });
