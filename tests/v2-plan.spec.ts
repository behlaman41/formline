import { defaultProfile } from "../src/planner";
import { fresh, start, finish, revise } from "../src/session";
import {
  begin,
  Clock,
  handPlan,
  skipAll,
  trainPass,
  type Script,
} from "../src/simulation/driver";
import { exportData } from "../src/storage";
import { App } from "./support/app";
import { expect, test } from "./support/test";

function manualWeek() {
  const profile = defaultProfile();
  profile.days = 2;
  profile.goal = "specialize";
  profile.priorities.biceps = "emphasize";
  return fresh(
    {
      name: "Personal week",
      profile,
      days: [
        {
          name: "Arms and back",
          id: "a",
          slots: [
            { id: "a1", exerciseId: "cable-curl", sets: 3 },
            { id: "a2", exerciseId: "lat-pulldown", sets: 4 },
          ],
        },
        {
          name: "Lower",
          id: "b",
          slots: [{ id: "b1", exerciseId: "leg-press", sets: 4 }],
        },
      ],
      reasons: [],
      warnings: [],
    },
    1000,
  );
}

function legacyWorkout() {
  let state = manualWeek();
  for (const now of [2000, 86402000]) {
    state = start(state, now);
    state.active!.entries[0].sets[0] = { kg: 12, reps: 12, rir: 3 };
    state = finish(state, now + 1200000);
  }
  const old = start(state, 172802000);
  for (const { profile } of [old.plan, old.baseline]) {
    delete profile.schedule;
    delete profile.accessories;
    delete profile.keepOtherVolume;
  }
  old.active!.entries[0].sets[0] = { kg: 15, reps: 10, rir: 2 };
  return old;
}

// Supply extracted releases to exercise actual offline upgrades.
for (const version of ["V1", "V2", "V3"]) {
  const previousBuild = process.env[`FORMLINE_${version}_BUILD`];
  if (previousBuild)
    test(`${version} offline upgrade retains the active workout and history`, async ({
      app,
      server,
      context,
    }) => {
      const old = legacyWorkout();
      await server.stop();
      await server.start(previousBuild);
      await app.open();
      await app.readyOffline();
      const bundle = 'script[type="module"][src]';
      const previous = await app.page.locator(bundle).getAttribute("src");
      await app.chooseBackup({
        name: "existing.json",
        content: exportData(old),
      });
      await expect(app.heading("Cable Curl")).toBeVisible();
      await app.saved();
      await server.stop();
      await server.start();
      await app.page.evaluate(async () => {
        await (await navigator.serviceWorker.ready).update();
      });
      await expect(app.toast(/An update with fixes|Fixes ready/)).toBeVisible();
      await server.stop();
      await app.page.close();
      const updated = new App(await context.newPage(), server.url);
      await updated.open();
      await expect(updated.page.locator(bundle)).not.toHaveAttribute(
        "src",
        previous!,
      );
      await expect(updated.heading("Cable Curl")).toBeVisible();
      await expect(updated.workout.set(1)).toHaveAccessibleName(/15 kg × 10/);
      await updated.button(/^Today, workout/).click();
      expect((await updated.exportBackup()).data.state).toEqual(old);
    });
}

test("an earlier backup keeps the lifter’s own curl-first order mid-workout", async ({
  app,
}) => {
  const old = legacyWorkout();
  await app.open();
  await app.chooseBackup({ name: "existing.json", content: exportData(old) });
  await expect(app.heading("Cable Curl")).toBeVisible();
  await app.reload();
  await expect(app.workout.set(1)).toHaveAccessibleName(/15 kg × 10/);
  await app.button(/^Today, workout/).click();
  const copy = await app.exportBackup();
  expect(copy.data.state).toEqual(old);
});

test("weekday limits and indirect sets stay separate from direct work and the queue", async ({
  app,
}) => {
  const state = manualWeek();
  for (const { profile } of [state.plan, state.baseline]) {
    profile.schedule = [
      { weekday: 1, minutes: 35 },
      { weekday: 6, minutes: 60 },
    ];
    profile.accessories = ["pulldown_station"];
  }
  await app.open();
  await app.chooseBackup({ name: "week.json", content: exportData(state) });
  await expect(
    app.page.getByText("Next workout · planned for Tuesday", { exact: true }),
  ).toBeVisible();
  await app.reload();
  await app.tab("Plan");
  const days = app.region("Workouts").locator("h3");
  await expect(days.nth(0)).toContainText(/Tuesday.* 35 min/s);
  await expect(days.nth(1)).toContainText(/Sunday.* 60 min/s);
  const direct = app
    .region("Direct sets per week")
    .getByRole("listitem")
    .filter({ hasText: "Biceps" });
  await expect(direct).toHaveText(/Biceps\s*3$/);
  const extra = app.region("Also trained");
  await extra.getByText("Biceps", { exact: true }).click();
  await expect(extra.getByText("Lat Pulldown · 4 sets")).toBeVisible();
  await app.tab("Today");
  await app.start("Arms and back");
  await expect(app.heading("Cable Curl")).toBeVisible();
});

test("the trend preserves both logs and breaks comparisons after a relevant reorder", async ({
  app,
}) => {
  let state = manualWeek();
  for (let i = 0; i < 3; i++) {
    if (i === 2) {
      const next = structuredClone(state.plan);
      next.days[0].slots.reverse();
      state = revise(state, next);
    }
    const now = Date.UTC(2026, 5, 1 + i * 3);
    state = start(state, now);
    for (const entry of state.active!.entries) {
      entry.sets = entry.sets.map(() => ({
        kg: entry.slot.exerciseId === "cable-curl" ? 15 : 50,
        reps: i === 2 ? 10 : 12,
        rir: 2,
      }));
    }
    state = finish(state, now + 35 * 60_000);
  }
  await app.open();
  await app.chooseBackup({
    name: "two-weeks.json",
    content: exportData(state),
  });
  await expect(app.heading("Lower")).toBeVisible();
  await app.tab("History");
  await app.page.getByRole("link", { name: "Exercises", exact: true }).click();
  const curl = app.button(/^Cable Curl 15 kg/);
  await expect(curl).not.toContainText("−2 reps");
  await curl.click();
  await expect(app.page.getByText(/The line breaks/)).toBeVisible();
  await expect(app.region("Every set").getByRole("listitem")).toHaveCount(2);
  await expect(app.page.getByText(/Top set went from/)).toHaveCount(0);
});

test("skipped pulls explain why extra curls are on hold", async ({ app }) => {
  const plan = handPlan(
    {
      A: [["lat-pulldown", 3]],
      B: [
        ["cable-curl", 3],
        ["back-squat", 3],
      ],
    },
    { minutes: 120, buildingPasses: 6 },
  );
  const clock = new Clock();
  const easy: Script = {
    feedback: (m) => ({ workload: m === "biceps" ? "easy" : "right" }),
    recovery: (m) => (m === "biceps" ? "early" : "ready"),
  };
  let s = begin(plan);
  for (let i = 0; i < 2; i++) s = trainPass(s, clock, easy);
  s = trainPass(s, clock, { ...easy, slots: { "A/lat-pulldown": skipAll } });
  await app.open();
  await app.chooseBackup({ name: "missed.json", content: exportData(s) });
  await app.page.getByText("Why some sets stayed the same").click();
  await expect(
    app.page.getByText(/No extra biceps set for now.*Lat Pulldown/),
  ).toBeVisible();
  await expect(app.button("Add one set")).toHaveCount(0);
});

test("replacing all workouts during a deload requires a new block and keeps history", async ({
  app,
}) => {
  let state = manualWeek();
  state.buildingPasses = 1;
  for (const now of [2000, 86402000, 172802000]) {
    state = start(state, now);
    state.active!.entries[0].sets[0] = { kg: 12, reps: 12, rir: 3 };
    state = finish(state, now + 1200000);
  }
  expect(state.history.at(-1)?.deload).toBe(true);
  await app.open();
  await app.chooseBackup({ name: "deload.json", content: exportData(state) });
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  await app.button(/^Edit goal/).click();
  await app.setup.next("Set muscle priorities");
  await app.setup.next("Plan your time");
  await app.setup.choose("Training days a week", "3");
  await app.setup.next("Equipment and effort");
  await app.button("Update plan").click();
  await app.button("Replace with a new suggestion").click();
  await app.button("Save plan").click();
  const prompt = app.sheet("Replace your plan?");
  await expect(prompt).toContainText("This ends the current block.");
  await prompt.getByRole("button", { name: "Cancel" }).click();
  await app.button("Save plan").click();
  await prompt.getByRole("button", { name: "Replace plan" }).click();
  await app.reload();
  const saved = (await app.exportBackup()).data.state;
  expect(saved.history).toEqual(state.history);
  expect(saved.blockId).not.toEqual(state.blockId);
  expect(saved.pass).toBe(1);
  expect(saved.doneDayIds).toEqual([]);
});
