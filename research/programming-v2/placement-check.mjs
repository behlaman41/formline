// Reproduce from the repository root with node research/programming-v2/placement-check.mjs
// Compare the same lifts and same dose. No saves, personal data or runtime changes.
import assert from "node:assert/strict";
import { build } from "esbuild";
const { outputFiles } = await build({
  entryPoints: ["src/planner.ts"],
  bundle: true,
  write: false,
  format: "esm",
});
const { dayMinutes } = await import(
  "data:text/javascript;base64," +
    Buffer.from(outputFiles[0].contents).toString("base64")
);
const slot = (exerciseId, sets) => ({ exerciseId, sets });
// Fixed skeleton from the two-exposure control. Triceps work stays with presses.
const base = [
  [
    slot("barbell-bench-press", 4),
    slot("lat-pulldown", 4),
    slot("triceps-pushdown", 3),
  ],
  [
    slot("back-squat", 3),
    slot("seated-leg-curl", 2),
    slot("db-lateral-raise", 3),
    slot("standing-calf-raise", 3),
  ],
  [
    slot("seated-cable-row", 4),
    slot("incline-dumbbell-press", 4),
    slot("overhead-triceps-ext", 3),
  ],
  [
    slot("leg-press", 3),
    slot("romanian-deadlift", 3),
    slot("machine-lateral-raise", 3),
    slot("seated-calf-raise", 3),
  ],
];
const totals = (days) => {
  const result = {};
  for (const { exerciseId, sets } of days.flat())
    result[exerciseId] = (result[exerciseId] ?? 0) + sets;
  return result;
};
const expected = {
  ...totals(base),
  "cable-curl": 4,
  "preacher-curl": 4,
  "incline-db-curl": 4,
};
assert.equal(
  Object.values(expected).reduce((a, b) => a + b, 0),
  57,
);
const pulls = [0, 2];
const before = [2, 1, 2, 2];
const label = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const next = (a, b) => (b - a + 7) % 7 === 1;
for (const [name, week] of Object.entries({
  B: [0, 1, 3, 4],
  C: [0, 1, 2, 3],
  wrap: [0, 2, 4, 6],
})) {
  console.log(
    name,
    "curl days | minutes | start mins | same day pulls | pull then curl +1d | curl then pull +1d | adjacent curls | arm days",
  );
  for (let i = 0; i < 3; i++)
    for (let j = i + 1; j < 4; j++) {
      const days = structuredClone(base);
      const pair = [i, j];
      const starts = pair.map((d) =>
        dayMinutes({ slots: days[d].slice(0, before[d]) }),
      );
      days[i].splice(before[i], 0, slot("cable-curl", 4));
      days[j].splice(before[j], 0, slot("preacher-curl", 4));
      for (const d of pair)
        days[d].splice(before[d] + 2, 0, slot("incline-db-curl", 2));
      assert.deepEqual(totals(days), expected);
      const mins = days.map((slots) => dayMinutes({ slots }));
      assert.ok(Math.max(...mins) <= 60);
      const adjacent = (a, b) =>
        a.flatMap((x) => b.filter((y) => next(week[x], week[y]))).length;
      console.log(
        [
          pair.map((d) => label[week[d]]).join("/"),
          mins.join("/"),
          starts.join("/"),
          pair.filter((d) => pulls.includes(d)).length,
          adjacent(pulls, pair),
          adjacent(pair, pulls),
          adjacent(pair, pair),
          new Set([...pair, ...pulls]).size,
        ].join(" | "),
      );
    }
}
