import type { App, Lift } from "./support/app";
import { expect, test } from "./support/test";

type Days = { name: string; lifts: Lift[] }[];

/** Finishes the open workout, then logs all of the second day. */
async function returnToFirstDay(app: App, [one, two]: Days) {
  await app.workout.finish();
  await app.button("Done").click();
  await app.start(two.name);
  await app.workout.logAll(two.lifts[0], { kg: "60", rir: "2" });
  await app.workout.finish();
  await app.button("Done").click();
  await app.start(one.name);
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("shows the set to log, with explanations one tap away", async ({
      app,
    }, info) => {
      const { page, setup, workout } = app;
      const days = await setup.shortPlan(1);
      const [lift] = days[0].lifts;
      await app.start(days[0].name);
      const details = app.button(/^Target .+ Show details$/);
      const sheet = app.sheet("Target details");

      await expect(page.getByText(/^First time here\./)).toHaveCount(0);
      await details.click();
      await expect(sheet.getByText(/^First time here\./)).toBeVisible();
      await expect(sheet).toContainText("Logging it is optional");
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(details).toBeFocused();

      // The longest usual weight fits its field.
      await workout.fill({ kg: "102.5" });
      expect(
        await workout.weight.evaluate((x) => x.scrollWidth <= x.clientWidth),
      ).toBe(true);

      // Rest, undo, the next set and Log share the screen without scrolling.
      await workout.log(1, { rir: "2" });
      for (const part of [
        workout.set(1),
        workout.set(2),
        page.getByRole("timer"),
        app.button(/^Undo/),
        workout.weight,
        workout.reps,
        app.button("Log set 2"),
      ])
        await expect(part).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("active.png") });

      for (let n = 2; n <= lift.sets; n++) await workout.log(n, { rir: "2" });
      await returnToFirstDay(app, days);
      // The same numbers are in the fields already.
      await expect(page.getByText("Same as last time, at 2 RIR")).toBeVisible();
      await expect(workout.set(1)).toBeInViewport({ ratio: 1 });
      await workout.fill({ kg: "105" });
      await expect(page.getByText(/^Last time 102\.5 kg×\d+/)).toBeVisible();
      await expect(page.getByText("+2.5 kg", { exact: true })).toBeVisible();
      await details.click();
      // Equal sets are one row.
      const last = sheet.getByRole("list", { name: "Last time" });
      await expect(last.getByRole("listitem")).toHaveCount(1);
      await expect(last).toContainText(`Sets 1–${lift.sets}`);
    });

    test("a discomfort limit is never hidden behind a tap", async ({
      app,
    }, info) => {
      const { page, setup, workout } = app;
      const days = await setup.shortPlan(1);
      await app.start(days[0].name);
      await workout.log(1, { kg: "60", reps: "2" });
      const reasons = app.sheet("What ended set 1?");
      await reasons.getByRole("button", { name: "Discomfort" }).click();
      await reasons.getByRole("button", { name: "End this exercise" }).click();
      await returnToFirstDay(app, days);
      const caution = page.getByRole("note");
      await expect(caution).toContainText(/^You reported discomfort/);
      await expect(caution).toBeInViewport({ ratio: 1 });
      expect(
        await caution.evaluate((x) => x.scrollHeight <= x.clientHeight),
      ).toBe(true);
      await page.screenshot({ path: info.outputPath("caution.png") });
    });
  });
}

test("a waiting set can be chosen, and one side stays visible", async ({
  app,
}) => {
  const { setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.set(2).click();
  await expect(app.button("Log set 2")).toBeVisible();
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, planned\./);
  await workout.log(2, { kg: "50", rir: "2" });
  // The earlier open set is still next.
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, current\./);
  await expect(workout.set(2)).toContainText(/50 kg × \d+/);
  await expect(workout.set(2)).toContainText("2 RIR");
});

test("unequal and one-sided sets keep their detail in the list", async ({
  app,
}, info) => {
  const { page, setup, workout } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  const [day] = await setup.shortPlan(1);
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  const sheet = await app.editor.openDay(day.name);
  await sheet.add("One-Arm Dumbbell Row");
  for (const { name } of day.lifts) await sheet.remove(name);
  await sheet.done();
  await app.button("Save changes").click();
  await app.tab("Today");
  await app.start(day.name);

  await workout.fill({ kg: "40" });
  await app.button("Unequal").click();
  await page.getByRole("textbox", { name: "Right reps" }).fill("4");
  await page.screenshot({ path: info.outputPath("unequal.png") });
  await app.button("Log set 1").click();
  await app
    .sheet("What ended set 1?")
    .getByRole("button", { name: "Discomfort" })
    .click();
  await app.button("Continue").click();
  await expect(workout.set(1)).toContainText(/L \d+, R 4\s*Discomfort/);
  await app.button("One side").click();
  await app.button("Log set 2").click();
  await app
    .sheet("What ended set 2?")
    .getByRole("button", { name: "Not sure" })
    .click();
  await expect(workout.set(2)).toContainText("One side, Stopped early");
});
