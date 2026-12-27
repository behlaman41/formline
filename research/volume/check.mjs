// Run from the project root: node research/volume/check.mjs [path to an older copy]
// Sweeps every volume level. Every profile here is synthetic. With an older
// copy of the project, lean weeks without a focus are compared with it too.
// It should be a copy from before volume levels.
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
const inner = await build({
  stdin: {
    contents: `
 export { floorSets, planCeiling } from "./src/planning/levels";
 export { askedSets, ceilingOf } from "./src/planning/dose";
 export { volumeOption } from "./src/planning/volume";
 `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
});
const { floorSets, planCeiling, askedSets, volumeOption } = await import(
  "data:text/javascript;base64," +
    Buffer.from(inner.outputFiles[0].contents).toString("base64")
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
    lowerThanBelow: 0,
    legDaysWithGuests: 0,
    timeWouldHelp: 0,
    timeWouldNot: 0,
    doubledDays: 0,
    noCompoundDays: 0,
  };
  count[level][key] += n;
};
const LEGS = ["quads", "hamstrings", "glutes"];
const GUESTS = [
  "biceps",
  "triceps",
  "forearms",
  "side_delts",
  "rear_delts",
  "front_delts",
];
/** The one note about what does not fit. Its advice changed with the levels. */
const settled = (plan) => ({
  ...plan,
  warnings: plan.warnings.filter((w) => !w.startsWith("Below your starting")),
});
let compared = 0;
const changedLean = [];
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
                  // Focused days finish the fly before a triceps press.
                  !ids
                    .slice(i + 1)
                    .some(
                      (later) =>
                        f.mustPrecede(later, id) &&
                        !(
                          splitStyle === "focused" &&
                          f.exercise(later).muscleGroup === "triceps" &&
                          f.exercise(id).muscleGroup === "chest"
                        ),
                    ),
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

            // A higher level never gives any muscle fewer sets.
            if (volume !== "lean") {
              const below = f.generatePlan({
                ...p,
                volume: volume === "high" ? "standard" : "lean",
              });
              const worse = f.muscles.filter(
                (m) => total(plan.days, m) < total(below.days, m),
              );
              if (worse.length) add(key, "lowerThanBelow");
              assert.deepEqual(
                worse,
                [],
                `fewer than the level below ${where}`,
              );
            }
            const text = plan.warnings.join(" ");

            // Arms or shoulders on a leg day always come with a reason.
            if (splitStyle === "focused")
              for (const day of plan.days) {
                const has = (group) => group.some((m) => total([day], m));
                if (!has(LEGS) || !has(GUESTS)) continue;
                add(key, "legDaysWithGuests");
                assert(
                  text.includes(`${day.name} puts `) &&
                    text.includes("on a leg day"),
                  `unexplained leg day ${where}`,
                );
              }

            // Advice about time is given only when time is enough.
            const option = volumeOption(p, volume);
            if (option.extraMinutes) {
              add(key, "timeWouldHelp");
              assert(
                text.includes(
                  `About ${option.extraMinutes} more min per workout would fit them all`,
                ),
                `figure ${where}`,
              );
              assert(
                option.short.every((x) => x.cause === "time"),
                where,
              );
              const more = (extra) =>
                f.generatePlan({ ...p, minutes: minutes + extra });
              const short = (plan) =>
                plan.warnings.some((w) => w.startsWith("Below your starting"));
              assert(!short(more(option.extraMinutes)), `enough ${where}`);
              assert(short(more(option.extraMinutes - 5)), `least ${where}`);
            } else {
              assert(!text.includes("more min per workout"), where);
              if (option.extraMinutes === null) {
                add(key, "timeWouldNot");
                assert(
                  /limited by the days|than your equipment allows|would not fit everything/.test(
                    text,
                  ),
                  `cause ${where}`,
                );
              }
            }
            let short = false;
            for (const m of f.muscles) {
              const now = total(plan.days, m);
              const on = plan.days.filter((d) => total([d], m)).length;
              const target = askedSets(plan.profile, m, on);
              // One home day is never asked for more than a day may hold.
              if (
                splitStyle === "focused" &&
                on === 1 &&
                p.priorities[m] === "grow"
              )
                assert(target <= f.dayCap(plan.profile), `day target ${where}`);
              assert(
                now <= f.targetSets(plan.profile, m),
                `over target ${m} ${where}`,
              );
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
              assert(
                f.targetSets(plan.profile, m) >= floor,
                `target under floor ${m} ${where}`,
              );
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
              const now = settled({ ...plan, profile });
              if (JSON.stringify(now) !== JSON.stringify(settled(was)))
                changedLean.push(where);
              compared++;
            }
          }
console.table(count);
console.log({
  total: Object.values(count).reduce((n, x) => n + x.plans, 0),
  comparedWithOld: compared,
  differentFromOld: changedLean,
  savedPlansReopened: reopened,
  fullestDay: most,
});
