// The fixed journey of §7 step 2: the same inputs on every build, then the log
// that is left behind. Two builds are compared by --reference.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { differences, normalizeExportedState } from "../stats.mjs";

const cases = [];
const visible = (t, loc) => loc.filter({ visible: true }).first();
/** Works on the builds before and after the redesign. */
async function logSet(t, n) {
  await t.tap(visible(t, t.page.getByRole("button", { name: new RegExp(`^Log set ${n}\\b`) })), { settle: 800 });
}

for (const name of ["round0Fresh", "round0Main", "round0Long", "round0Single", "round0Full", "round0Deload", "round0Complete"])
  cases.push({
    id: `journey-open-${name.slice(6).toLowerCase()}`,
    owner: "today",
    title: `Round-0 fixture ${name.slice(6)}`,
    async run(t) {
      const want = t.fx.states[name];
      if (!want) throw new Error(`No fixture ${name}`);
      await t.seed(name);
      const kept = t.probe("unchanged", "S06.E S07.E I24.E", "The old log opens, on every tab, and opening it changes nothing in it", async () => ({ h1: await t.page.locator("main h1").count(), differences: differences(normalizeExportedState(want), normalizeExportedState((await t.db()).state)).slice(0, 5) }), (v) => v.h1 === 1 && !v.differences.length);
      for (const tab of ["History", "Plan", "Settings", "Today"]) await t.tab(tab).catch(() => {});
      await kept.now();
      kept.judgeOnly("one set more in the log", { h1: 1, differences: ["history.0.entries.0.sets.0.reps: 6 → 7"] });
    },
  });

cases.push({
  id: "journey-export",
  owner: "workout",
  title: "The same inputs leave the same log",
  async run(t) {
    await t.seed("month");
    const before = normalizeExportedState(await t.state());
    await t.tap(t.page.getByRole("button", { name: /^Start / }), { settle: 900 });
    await t.tap(t.page.getByRole("button", { name: /^Increase reps/ }));
    await logSet(t, 1);
    await logSet(t, 2);
    await t.tap(visible(t, t.page.getByRole("button", { name: /^Undo/ })), { settle: 800 });
    await logSet(t, 2);
    const save = async (id) => {
      const state = normalizeExportedState(await t.state());
      mkdirSync(t.evidenceDir, { recursive: true });
      writeFileSync(join(t.evidenceDir, `${id}-${t.env.key}.json`), JSON.stringify(state, null, 1));
      return state;
    };
    const active = await save("export-active");
    const sets = (s) => s.active?.entries[0].sets.filter(Boolean).length ?? 0;
    const mine = t.probe("export-active", "S08.E I17.E I09.E", "Reps + 1, two sets, Undo, one set: the log holds exactly two sets. Compared with the build of reference where there is one", async () => ({ changed: differences(before, active).length, sets: sets(active) }), (v) => v.sets === 2);
    mine.judgeOnly("three sets", { sets: 3 });
    await mine.now();
    await t.tap(visible(t, t.page.getByRole("button", { name: /^Finish/ })), { settle: 700 });
    await t.tap(t.page.getByRole("dialog").getByRole("button", { name: /^Finish/ }).last(), { settle: 1200 });
    const end = await save("export-finished");
    const done = t.probe("export-finished", "S10.E S11.E I23.E", "Finished early: one workout more, with those two sets, and nothing in progress", async () => ({ more: end.history.length - before.history.length, sets: end.history.at(-1).entries.flatMap((e) => e.sets).filter((s) => s?.reps).length, active: end.active === null }), (v) => v.more === 1 && v.sets === 2 && v.active);
    done.judgeOnly("two workouts more", { more: 2, sets: 2, active: true });
    await done.now();
  },
});
export default cases;
