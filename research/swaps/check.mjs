// Run from the project root: node research/swaps/check.mjs
// Prints the top three alternatives for every exercise, as the swap sheet
// ranks them, and flags exercises with no close match. "=" is a close match:
// the same movement for the same muscle. Read it with a lifter's eye.
import { build } from "esbuild";

const result = await build({
  stdin: {
    contents: `
 export { exercises, muscles, equipment, accessories } from "./src/model";
 export { available } from "./src/movements";
 export { defaultProfile } from "./src/planner";
 export { rankSwaps } from "./src/setup/equipment";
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

const setups = [
  ["Full equipment", [...f.equipment], [...f.accessories]],
  [
    "Home: dumbbells, bodyweight, flat bench",
    ["dumbbell", "bodyweight"],
    ["bench"],
  ],
];
for (const [title, equipment, accessories] of setups) {
  const profile = {
    ...f.defaultProfile(),
    equipment,
    accessories,
    excluded: [],
  };
  console.log(`\n## ${title}\n`);
  const alone = [];
  const none = [];
  for (const muscle of f.muscles) {
    console.log(muscle);
    for (const x of f.exercises.filter((x) => x.muscleGroup === muscle)) {
      const swaps = f.rankSwaps(
        x.id,
        f.exercises.filter(
          (y) => y.muscleGroup === muscle && f.available(profile, y.id),
        ),
      );
      if (!swaps.length) none.push(x.name);
      else if (!swaps.some((s) => s.close)) alone.push(x.name);
      const top = swaps
        .slice(0, 3)
        .map((s) => `${s.close ? "=" : "~"} ${s.exercise.name}`);
      console.log(`  ${x.name}: ${top.join(", ") || "nothing"}`);
    }
  }
  console.log(`\nNo close match (${alone.length}): ${alone.join(", ")}`);
  console.log(`Nothing at all (${none.length}): ${none.join(", ") || "none"}`);
}
