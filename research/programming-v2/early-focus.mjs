// Research control for report 08. Run from the repository root with Node.
// The baseline script supplies the audit labels and the comparison profiles.
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

function early(plan) {
  const focus = focusOf(plan.profile);
  const protectPress = process.argv.includes("--protect-press");
  const days = plan.days.map((day) => {
    const pending = [...day.slots];
    const slots = [];
    while (pending.length) {
      const ready = pending.filter((a) =>
        compound(a.exerciseId)
          ? !(
              protectPress &&
              muscle(a) === "triceps" &&
              pending.some(
                (b) => muscle(b) === "chest" && compound(b.exerciseId),
              )
            )
          : (slots.length || !pending.some((b) => compound(b.exerciseId))) &&
            !pending.some((b) => uses(b.exerciseId).includes(muscle(a))),
      );
      // Prefer an available focus, otherwise advance to the next compound.
      const next =
        ready.find((a) => focus.includes(muscle(a))) ??
        ready.find((a) => compound(a.exerciseId)) ??
        ready[0];
      if (!next) throw Error("no eligible slot");
      slots.push(...pending.splice(pending.indexOf(next), 1));
    }
    const result = { ...day, slots };
    if (
      f.dayMinutes(day) !== f.dayMinutes(result) ||
      pairs(result).length ||
      opener(result)
    )
      throw Error("constraint violated");
    return result;
  });
  return { ...plan, days };
}

const baseline = readFileSync(
  new URL("./08-baseline-simulations.md", import.meta.url),
  "utf8",
)
  .split("\n```js\n")[1]
  .split("\n```")[0];
const folder = mkdtempSync(join(tmpdir(), "formline-order-"));
try {
  const file = join(folder, "control.mjs");
  const patched = baseline.replace(
    "const reorder = (plan) => ({",
    "const reorder = " + early.toString() + ";\nconst unused = (plan) => ({",
  );
  if (patched === baseline) throw Error("report 08 changed");
  writeFileSync(file, patched);
  execFileSync(
    process.execPath,
    [file, process.argv[2] ?? "matrix", ...process.argv.slice(3)],
    {
      stdio: "inherit",
    },
  );
} finally {
  rmSync(folder, { recursive: true, force: true });
}
