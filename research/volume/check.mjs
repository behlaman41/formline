// Run from the project root: node research/volume/check.mjs [path to an older copy]
// Sweeps every volume level. Every profile here is synthetic. With an older
// copy of the project, lean weeks without a focus are compared with it too.
import { build } from "esbuild";
import assert from "node:assert/strict";

const load = async (root) => {
  const result = await build({
    stdin: {
      contents: `
 export * from "./src/planner";
 export * from "./src/model";
 export * from "./src/movements";
 export {applySetup} from "./src/setup/equipment";
 `,
      resolveDir: root,
      loader: "ts",
    },
    platform: "node",
    bundle: true,
    write: false,
    format: "esm",
  });
  return import(
    "data:text/javascript;base64," +
      Buffer.from(result.outputFiles[0].contents).toString("base64")
  );
};
const f = await load(process.cwd());
const old = process.argv[2] ? await load(process.argv[2]) : null;
const levels = await build({
  entryPoints: ["src/planning/levels.ts"],
  bundle: true,
  write: false,
  format: "esm",
});
const { floorSets, planCeiling } = await import(
  "data:text/javascript;base64," +
    Buffer.from(levels.outputFiles[0].contents).toString("base64")
);

const focuses = [
  [],
  ["side_delts", "biceps"],
  ["side_delts", "calves"],
  ["chest"],
  ["back", "quads"],
  ["glutes", "hamstrings"],
  ["chest", "side_delts", "biceps"],
];
const singles = ["lateral_raise", "elbow_flexion", "calf_raise"];
const count = {};
const add = (level, key, n = 1) => {
  count[level] ??= {
    plans: 0,
    short: 0,
    belowFloor: 0,
    belowLean: 0,
    doubledDays: 0,
    noCompoundDays: 0,
  };
  count[level][key] += n;
};
let compared = 0;
let reopened = 0;
let most = 0;

for (const splitStyle of ["focused", "flexible"])
  for (const focus of focuses)
    for (const days of [3, 4, 5, 6])
      for (const minutes of [45, 60, 75, 90])
        for (const experience of ["beginner", "intermediate", "advanced"])
          for (const volume of f.volumeLevels) {
            const p = f.applySetup(
              {
                ...f.defaultProfile(),
                goal: focus.length ? "specialize" : "balanced",
                splitStyle,
                days,
                minutes,
                experience,
                volume,
              },
              {},
            );
            for (const m of focus) p.priorities[m] = "emphasize";
            const plan = f.generatePlan(p);
            const where = JSON.stringify({
              splitStyle,
              focus,
              days,
              minutes,
              experience,
              volume,
            });
            const muscle = (s) => f.exercise(s.exerciseId).muscleGroup;
            const total = (list, m) =>
              list
                .flatMap((d) => d.slots)
                .filter((s) => muscle(s) === m)
                .reduce((n, s) => n + s.sets, 0);
            const key = `${splitStyle} ${volume}`;
            add(key, "plans");
            assert(plan.days.length > 0, where);

            for (const day of plan.days) {
              const long = f.dayMinutes(day);
              most = Math.max(most, long / minutes);
              assert(long <= minutes, `over time ${where}`);
              const ids = day.slots.map((s) => s.exerciseId);
              assert.equal(new Set(ids).size, ids.length, where);
              if (ids.some(f.isCompound))
                assert(f.isCompound(ids[0]), `opener ${where}`);
              else add(key, "noCompoundDays");
              for (const [i, id] of ids.entries())
                assert(
                  !ids.slice(i + 1).some((later) => f.mustPrecede(later, id)),
                  `order ${where}`,
                );
              for (const s of day.slots)
                assert(s.sets >= 1 && s.sets <= f.MAX_SLOT_SETS, where);
              for (const m of f.muscles)
                assert(
                  total([day], m) <= f.dayCap(plan.profile),
                  `day cap ${m} ${where}`,
                );
              // Flexible days never had the one-per-day rule.
              if (splitStyle === "focused")
                for (const kind of singles) {
                  const same = day.slots.filter(
                    (s) => f.pattern(s.exerciseId) === kind,
                  );
                  if (same.length < 2) continue;
                  add(key, "doubledDays");
                  const m = muscle(same[0]);
                  const on = plan.days.filter((d) => total([d], m)).length;
                  assert(volume !== "lean", `lean double ${where}`);
                  assert.equal(same.length, 2, where);
                  assert(total([day], m) > f.MAX_SLOT_SETS, `double ${where}`);
                  assert(
                    f.targetSets(plan.profile, m) > f.MAX_SLOT_SETS * on,
                    `needless double ${where}`,
                  );
                }
            }

            if (volume !== "lean") {
              // Not a rule. Counts plans where a level that does not fit leaves
              // another growing muscle with less than a lean week would.
              const lean = f.generatePlan({ ...p, volume: "lean" });
              const worse = f.muscles.some(
                (m) =>
                  p.priorities[m] === "grow" &&
                  total(plan.days, m) < total(lean.days, m) - 1,
              );
              if (worse) add(key, "belowLean");
            }
            const text = plan.warnings.join(" ");
            let short = false;
            for (const m of f.muscles) {
              const now = total(plan.days, m);
              const target = f.targetSets(plan.profile, m);
              assert(now <= target, `over target ${m} ${where}`);
              assert(now <= planCeiling(m), `ceiling ${m} ${where}`);
              if (now < target) {
                short = true;
                assert(
                  text.includes(
                    `${m.replaceAll("_", " ")} ${now} of ${target}`,
                  ),
                  `hidden shortfall ${m} ${where}`,
                );
              }
              if (p.priorities[m] !== "grow") continue;
              const { volume: _, ...untrimmed } = {
                ...p,
                keepOtherVolume: true,
              };
              const floor = Math.min(
                floorSets(m, experience),
                f.targetSets({ ...untrimmed, volume }, m),
              );
              assert(target >= floor, `target under floor ${m} ${where}`);
              if (now < floor) add(key, "belowFloor");
            }
            if (short) add(key, "short");

            // A plan saved by the older copy must read the same today.
            if (old && volume === "lean") {
              const { volume: _, ...before } = p;
              const saved = old.generatePlan(before);
              assert.deepEqual(f.planWarnings(saved), saved.warnings, where);
              assert.deepEqual(
                f.keepWorkouts(saved, saved.profile),
                old.keepWorkouts(saved, saved.profile),
                where,
              );
              for (const m of f.muscles)
                assert.equal(
                  f.targetSets(saved.profile, m),
                  old.targetSets(saved.profile, m),
                  where,
                );
              reopened++;
            }
            if (old && volume === "lean" && !focus.length) {
              const { volume: _, ...before } = p;
              const was = old.generatePlan(before);
              const { volume: __, ...profile } = plan.profile;
              assert.deepEqual({ ...plan, profile }, was, `lean ${where}`);
              compared++;
            }
          }
console.table(count);
console.log({
  total: Object.values(count).reduce((n, x) => n + x.plans, 0),
  comparedWithOld: compared,
  savedPlansReopened: reopened,
  fullestDay: most,
});
