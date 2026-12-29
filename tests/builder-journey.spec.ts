import type { Plan, State } from "../src/model";
import { fresh } from "../src/session";
import { Clock, T0, straight, trainPass } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER, WEEK, liftsOf } from "./support/builder";
import { expect, test } from "./support/test";

/** The proposal's four-day build, tap for tap. Leaves Today on screen. */
async function buildWeek(builder: BuilderScreen) {
  await builder.open(4);
  await builder.shape("Upper");
  await builder.pick(UPPER);
  await expect(builder.day(1)).toHaveAccessibleName(
    "Day 1, Upper, 6 exercises, selected",
  );
  await builder.expectTotals({ minutes: 56, sets: 18 });
  await builder.tap(builder.day(2));
  await builder.shape("Lower");
  await builder.pick(LOWER);
  await builder.expectTotals({ minutes: 46, sets: 33 });

  await builder.tap(builder.day(3));
  await builder.copyFrom("Upper");
  await builder.expectLifts(UPPER);
  await builder.expectTotals({ minutes: 56, sets: 51 });
  await builder.swap("Barbell Bench Press", "Incline Dumbbell Press");
  await builder.expectLifts(["Incline Dumbbell Press", ...UPPER.slice(1)]);

  await builder.tap(builder.day(4));
  await builder.copyFrom("Lower");
  await builder.expectTotals({ minutes: 46, sets: 66 });
  await builder.swap("Seated Leg Curl", "Lying Leg Curl");
  await builder.moveTo("Romanian Deadlift", 1);
  await builder.expectLifts([
    "Romanian Deadlift",
    "Back Squat",
    "Leg Extension",
    "Lying Leg Curl",
    "Standing Calf Raise",
  ]);
  await builder.addSet("Romanian Deadlift");
  await builder.expectTotals({ minutes: 49, sets: 67 });
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("four days, 22 lifts and 67 sets take the taps that were promised", async ({
      app,
      newDevice,
    }, info) => {
      const builder = new BuilderScreen(app);
      await builder.watchHands();
      await app.open();
      await buildWeek(builder);

      await builder.tap(builder.week);
      for (const [name, sets, minutes] of [
        ["Upper A", 18, 56],
        ["Lower A", 15, 46],
        ["Upper B", 18, 56],
        ["Lower B", 16, 49],
      ] as const)
        await expect(builder.weekDay(name)).toHaveText(
          new RegExp(`${name}\\s*${sets} sets\\s*~${minutes} min`),
        );
      for (const [muscle, sets] of [
        ["Back", 12],
        ["Quads", 12],
        ["Hamstrings", 13],
        ["Chest", 6],
        ["Side delts", 6],
        ["Biceps", 6],
        ["Triceps", 6],
        ["Calves", 6],
      ] as const)
        await expect(builder.muscle(muscle)).toHaveText(
          new RegExp(`^${muscle}\\s*${sets} direct sets`),
        );
      // Save stays where it is however far the totals are scrolled.
      await expect(builder.save).toBeInViewport({ ratio: 1 });
      await builder.tap(builder.save);
      await expect(app.button("Start Upper A")).toBeVisible();

      const hands = await builder.received();
      info.annotations.push({
        type: "taps",
        description: `${viewport.width} px: ${hands.taps} taps, ${builder.reaches} after scrolling, ${hands.keys} keys, ${hands.drags} drags`,
      });
      console.log(info.annotations.at(-1)!.description);
      expect(hands).toEqual({ taps: builder.taps, keys: 0, drags: 0 });
      expect(hands.taps).toBe(36);

      const backup = await app.exportBackup();
      const state = backup.data.state as unknown as State;
      expect(liftsOf(state.plan)).toEqual(WEEK);
      expect(state).toMatchObject({ active: null, history: [], pass: 1 });
      const ids = state.plan.days.flatMap((day) => [
        day.id,
        ...day.slots.map((slot) => slot.id),
      ]);
      expect(new Set(ids).size).toBe(4 + 22);

      const other = await newDevice();
      await other.open();
      await other.chooseBackup(backup.path);
      await expect(other.button("Start Upper A")).toBeVisible();
      expect(await other.savedPlan()).toEqual(await app.savedPlan());
      expect((await other.exportBackup()).data).toEqual(backup.data);
    });
  });

test("eight lifts over four blank days take 15 taps", async ({ app }) => {
  const builder = new BuilderScreen(app);
  await builder.watchHands();
  await app.open();
  await builder.open(4);
  const lifts = [...UPPER.slice(0, 4), ...LOWER.slice(0, 4)];
  for (let n = 1; n <= 4; n++) {
    if (n > 1) await builder.tap(builder.day(n));
    await builder.pick([lifts[2 * n - 2], lifts[2 * n - 1]]);
  }
  await builder.tap(builder.week);
  await builder.tap(builder.save);
  await expect(app.button("Start Day 1")).toBeVisible();
  expect(await builder.received()).toEqual({ taps: 15, keys: 0, drags: 0 });
});

/** What Today asks for, down to the reason behind each target. */
async function targets(app: App) {
  await app.tab("Today");
  const region = app.region("Targets");
  await expect(region).toBeVisible();
  const folds = region.locator("summary");
  for (const fold of await folds.all())
    if (
      !(await fold.evaluate(
        (node) => (node.parentElement as any).open === true,
      ))
    )
      await fold.click();
  return region.innerText();
}

/** The same week with its own ids, as any other plan would hold it. */
const ordinary = (plan: Plan): Plan => ({
  ...plan,
  days: WEEK.map(([name, lifts], i) => ({
    id: `day-${i}`,
    name,
    slots: lifts.map(([exerciseId, sets], j) => ({
      id: `slot-${i}-${j}`,
      exerciseId,
      sets,
    })),
  })),
});

test("a built week asks for the same as an ordinary plan, now and a week on", async ({
  app,
  newDevice,
}) => {
  test.slow();
  const builder = new BuilderScreen(app);
  await app.open();
  await buildWeek(builder);
  await builder.tap(builder.week);
  await builder.tap(builder.save);
  await expect(app.button("Start Upper A")).toBeVisible();
  const mine = await builder.saved();
  const theirs = fresh(ordinary(mine.plan), T0);

  const other = await newDevice();
  await other.open();
  await other.chooseBackup({ name: "a.json", content: exportData(theirs) });
  await expect(other.button("Start Upper A")).toBeVisible();
  expect(await targets(app)).toEqual(await targets(other));

  // One finished week, then what each of them asks for next.
  const week = (state: State) =>
    exportData(
      trainPass(state, new Clock(Date.now() - 9 * 864e5), {
        log: straight(60, 12),
      }),
    );
  await app.tab("Settings");
  await app.chooseBackup({ name: "b.json", content: week(mine) });
  await app.button("Replace log").click();
  await other.tab("Settings");
  await other.chooseBackup({ name: "b.json", content: week(theirs) });
  await other.button("Replace log").click();
  for (const phone of [app, other])
    await expect(phone.button(/^Week 2 of /)).toBeVisible();
  const next = await targets(app);
  expect(next).toContain("60");
  expect(next).toEqual(await targets(other));

  // A swap from now on works on it as on any plan, and only where it is.
  for (const phone of [app, other]) {
    await phone.savedPlan();
    await phone.button("Swap Barbell Bench Press").first().click();
    await phone
      .sheet("Swap Barbell Bench Press")
      .getByRole("button", { name: /^Use Machine Chest Press/ })
      .click();
    await expect(phone.button("Swap Machine Chest Press")).toBeVisible();
  }
  expect(await targets(app)).toEqual(await targets(other));
  const swapped = await builder.saved();
  expect(liftsOf(swapped.plan)[2]).toEqual(WEEK[2]);
  expect(swapped.plan.days[0].slots[0]).toMatchObject({
    id: mine.plan.days[0].slots[0].id,
    exerciseId: "machine-chest-press",
    sets: 3,
  });
});
