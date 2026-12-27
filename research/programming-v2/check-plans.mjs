// Executable acceptance checks. No user data, browser or network.
// node research/programming-v2/check-plans.mjs [--matrix | --scheduled]
// Lean by default, the level these cases were written for. The two grids also
// run at VOLUME=standard or VOLUME=high.
import { build } from "esbuild";
import { strict as assert } from "node:assert";
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";
import { availableParallelism } from "node:os";

const bundle = await build({
  stdin: {
    contents:
      'export * from "./src/planner";export * from "./src/model";export * from "./src/movements";',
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
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
function profile(focus, over = {}) {
  const p = Object.assign(
    f.defaultProfile(),
    { volume: process.env.VOLUME ?? "lean" },
    over,
  );
  if (focus.length) p.goal = "specialize";
  for (const muscle of focus) p.priorities[muscle] = "emphasize";
  return p;
}

function run(p) {
  const original = JSON.stringify(p);
  const plan = f.generatePlan(p);
  assert.equal(JSON.stringify(p), original, "mutated profile");
  assert.deepEqual(f.generatePlan(p), plan, "unstable plan");
  if (p.schedule) {
    const actual = plan.profile.schedule;
    assert.ok(
      actual && actual.length >= 1 && actual.length === plan.profile.days,
      "schedule cannot be saved",
    );
    assert.ok(plan.days.length <= actual.length, "workout without a weekday");
    for (const [i, date] of actual.entries()) {
      assert.deepEqual(
        date,
        p.schedule.find((d) => d.weekday === date.weekday),
        "changed availability",
      );
      if (i)
        assert.ok(
          date.weekday > actual[i - 1].weekday,
          "out-of-order schedule",
        );
    }
  }
  const totals = {};
  let count = 0;
  const days = plan.days.map((day, i) => {
    const ids = day.slots.map((s) => s.exerciseId);
    const minutes = f.dayMinutes(day);
    const limit = plan.profile.schedule?.[i]?.minutes ?? p.minutes;
    assert.ok(minutes <= limit, `${day.name} took ${minutes}/${limit}`);
    assert.equal(new Set(ids).size, ids.length, "repeated exercise");
    if (ids.some(f.isCompound))
      assert.ok(f.isCompound(ids[0]), "isolation opener: " + ids);
    for (const [j, id] of ids.entries()) {
      assert.ok(f.available(p, id), "unavailable: " + id);
      assert.ok(!p.excluded.includes(id), "excluded: " + id);
      for (const earlier of ids.slice(0, j))
        assert.ok(
          !f.mustPrecede(id, earlier),
          id + " should precede " + earlier,
        );
      const muscle = f.exercise(id).muscleGroup;
      const n = day.slots[j].sets;
      totals[muscle] = (totals[muscle] ?? 0) + n;
      count += n;
    }
    return (
      `${minutes}/${limit} min  ` +
      day.slots.map((s) => s.exerciseId + " × " + s.sets).join(" → ")
    );
  });
  return { count, totals, days, plan };
}

function examples() {
  const standard = [0, 1, 3, 4];
  const make = (week, focus = [], extra = {}, budget = week.map(() => 60)) =>
    profile(focus, {
      days: week.length,
      minutes: Math.max(...budget),
      accessories: [...f.accessories],
      schedule: week.map((weekday, i) => ({ weekday, minutes: budget[i] })),
      ...extra,
    });
  const all = {
    A: make(standard),
    B: make(standard, ["biceps"]),
    C: make([0, 1, 2, 3], ["biceps"]),
    D: make(standard, ["biceps", "triceps"]),
    E: make(
      [1, 5],
      [],
      {
        experience: "beginner",
        equipment: ["dumbbell", "bodyweight"],
        accessories: [],
      },
      [35, 35],
    ),
    F: make(
      [0, 2, 4],
      ["chest"],
      {
        cutting: true,
        recent: { chest: 8 },
        excluded: ["barbell-bench-press"],
      },
      [45, 45, 45],
    ),
    G: make(
      [0, 1, 3, 4, 5],
      ["side_delts", "biceps"],
      { experience: "advanced" },
      [60, 35, 60, 45, 40],
    ),
    H: make(
      [0, 3],
      ["quads", "chest"],
      {
        equipment: ["cable"],
        accessories: ["two_pulleys", "pulldown_station", "row_station"],
      },
      [20, 20],
    ),
  };
  let failed = false;
  for (const [key, p] of Object.entries(all)) {
    try {
      const { days, count, totals, plan } = run(p);
      console.log(key, count, JSON.stringify(totals), plan.name);
      for (const day of days) console.log(day);
      console.log(...plan.reasons, ...plan.warnings);
      if ("BCD".includes(key)) {
        assert.equal(count, key === "D" ? 65 : 59);
        assert.equal(totals.biceps, 12);
        if (key === "D") assert.equal(totals.triceps, 12);
      }
      if (key === "E") {
        assert.equal(totals.back ?? 0, 0);
        assert.match(plan.warnings.join(" "), /back/i);
      }
      if (key === "F") assert.equal(totals.chest, 8);
      if (key === "G") assert.equal(days.length, 5);
      if (key === "H") {
        assert.equal(totals.quads ?? 0, 0);
        assert.doesNotMatch(plan.name, /quad/i);
        assert.match(plan.warnings.join(" "), /quad/i);
      }
    } catch (e) {
      console.error(key, e.message);
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
}

function* grid() {
  // Same 14 priority groups and 6 kit groups as report 08. Legacy profile shape.
  for (const goal of [
    "balanced",
    "biceps",
    "triceps",
    "biceps triceps",
    "chest",
    "back",
    "quads",
    "hamstrings",
    "glutes",
    "side_delts",
    "side_delts biceps",
    "maintain",
    "grow",
    "grow side_delts",
  ])
    for (const kit of [
      f.equipment,
      ["machine", "cable"],
      ["barbell", "dumbbell", "bodyweight"],
      ["dumbbell", "bodyweight"],
      ["cable"],
      ["bodyweight"],
    ])
      for (const experience of ["beginner", "intermediate", "advanced"])
        for (const cutting of [false, true])
          for (const days of [2, 3, 4, 5, 6])
            for (const minutes of [20, 35, 45, 60, 75, 90]) {
              const focus = goal
                .split(" ")
                .filter((m) => f.muscles.includes(m));
              const p = profile(focus, {
                days,
                minutes,
                experience,
                cutting,
                equipment: [...kit],
              });
              if (goal.startsWith("grow"))
                for (const m of f.muscles)
                  if (!focus.includes(m)) p.priorities[m] = "grow";
              if (goal === "maintain") p.goal = "maintain";
              yield p;
            }
}
// Uneven limits and restricted kit, including schedules that wrap across Sunday.
function* scheduledGrid() {
  for (const m of f.muscles)
    for (const priority of ["maintain", "grow", "emphasize"]) {
      for (const minutes of [
        [20, 90],
        [90, 20],
      ]) {
        const p = profile([], {
          days: 2,
          schedule: minutes.map((minutes, i) => ({ weekday: i * 6, minutes })),
        });
        p.goal =
          priority === "maintain"
            ? "maintain"
            : priority === "emphasize"
              ? "specialize"
              : "balanced";
        for (const k of f.muscles) p.priorities[k] = k === m ? priority : "off";
        yield p;
      }
    }
  for (const focus of f.muscles) {
    for (const kit of [["dumbbell", "bodyweight"], ["cable"], f.equipment]) {
      for (const days of [2, 4, 6]) {
        for (const only of [false, true]) {
          for (const reverse of [false, true]) {
            const limits = [20, 65, 35, 50, 30, 90].slice(0, days);
            if (reverse) limits.reverse();
            const p = profile([focus], {
              days,
              equipment: [...kit],
              accessories: [],
              schedule: limits.map((minutes, i) => ({
                weekday: i === days - 1 ? 6 : i,
                minutes,
              })),
              excluded: ["barbell-bench-press", "lat-pulldown", "leg-press"],
            });
            if (only)
              for (const m of f.muscles)
                if (m !== focus) p.priorities[m] = "off";
            yield p;
          }
        }
      }
    }
  }
}
if (!isMainThread) {
  let index = 0,
    profiles = 0,
    days = 0,
    failed = 0;
  for (const p of grid()) {
    if (index++ % workerData.n !== workerData.k) continue;
    profiles++;
    try {
      days += run(p).days.length;
    } catch (e) {
      if (failed++ < 2) console.error(index, e.message, JSON.stringify(p));
    }
  }
  parentPort.postMessage({ profiles, days, failed });
} else if (process.argv.includes("--matrix")) {
  const n = Math.min(6, availableParallelism());
  const results = await Promise.all(
    Array.from(
      { length: n },
      (_, k) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), {
            workerData: { k, n },
          });
          worker.on("message", resolve);
          worker.on("error", reject);
        }),
    ),
  );
  const sum = (key) => results.reduce((s, r) => s + r[key], 0);
  console.log(
    "profiles",
    sum("profiles"),
    "days passing",
    sum("days"),
    "failed profiles",
    sum("failed"),
  );
  assert.equal(sum("profiles"), 15120);
  assert.equal(sum("failed"), 0);
} else if (process.argv.includes("--scheduled")) {
  let count = 0,
    failed = 0;
  for (const p of scheduledGrid()) {
    count++;
    try {
      run(p);
    } catch (e) {
      if (failed++ < 3) console.error(e.message, JSON.stringify(p));
    }
  }
  console.log("scheduled profiles", count, "failed", failed);
  assert.equal(failed, 0);
} else examples();
