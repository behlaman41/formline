import { expect, test } from "./support/test";

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
]) {
  test.describe(`V4 set log (${viewport.width} × ${viewport.height})`, () => {
    test.use({ viewport });

    test("renders saved, live editing, and dashed pending rows within 44px targets", async ({
      app,
    }) => {
      const { page, setup, workout } = app;
      const [day] = await setup.shortPlan(1);
      await app.start(day.name);

      // Missing weight on first session renders cleanly without pretending 0 kg.
      const set1 = workout.set(1);
      await expect(set1).toHaveAttribute("aria-current", "true");
      await expect(set1).toHaveAttribute("data-state", "open");
      await expect(set1).toContainText("Editing");
      await expect(set1).toContainText(/– kg × \d+/);

      // Pending row shows dashed waiting state without duplicating "Target ".
      const set2 = workout.set(2);
      await expect(set2).toHaveAttribute("data-state", "open");
      await expect(set2).toContainText("Pending");
      await expect(set2).not.toContainText(/^Target /);

      // Live draft updates appear immediately in the tinted Editing row.
      await workout.fill({ kg: "62.5", reps: "9", rir: "2" });
      await expect(set1).toContainText("62.5 kg × 9");
      await expect(set1).toContainText("2 RIR");

      // Logging set 1 turns it into a saved row with visible tick and advances to set 2.
      await app.button("Log set 1").click();
      await expect(set1).toHaveAttribute("data-state", "logged");
      await expect(set1).toContainText("62.5 kg × 9");
      await expect(set1).toContainText("2 RIR");
      await expect(set1.locator(".wk-log-tick")).toBeVisible();

      await expect(set2).toHaveAttribute("aria-current", "true");
      await expect(set2).toContainText("Editing");
      await expect(set2).toContainText(/62\.5 kg × \d+/);

      // Both saved set 1 and active set 2 remain fully visible alongside the editor.
      await expect(set1).toBeInViewport({ ratio: 1 });
      await expect(set2).toBeInViewport({ ratio: 1 });

      // Every row button satisfies 44px touch targets and stays within the viewport width.
      const rows = page
        .getByRole("list", { name: "Working sets" })
        .getByRole("button");
      const count = await rows.count();
      expect(count).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < count; i++) {
        const box = (await rows.nth(i).boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(43.9);
        expect(box.width).toBeGreaterThanOrEqual(43.9);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
      }
    });
  });
}

test("supports unilateral details, skipped sets, and selecting rows", async ({
  app,
}) => {
  const { page, setup, workout } = app;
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

  // Tapping a pending row switches the Editing row to it.
  await workout.set(2).click();
  await expect(workout.set(2)).toHaveAttribute("aria-current", "true");
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, planned\./);
  await expect(workout.set(1)).toContainText("Pending");

  // Live unilateral draft detail appears while editing, then persists on save.
  await workout.fill({ kg: "40" });
  await app.button("Unequal").click();
  await page.getByRole("textbox", { name: "Right reps" }).fill("5");
  await expect(workout.set(2)).toContainText(/L \d+, R 5/);
  await app.button("Log set 2").click();
  await app
    .sheet("What ended set 2?")
    .getByRole("button", { name: "Got interrupted" })
    .click();
  await expect(workout.set(2)).toContainText(/L \d+, R 5, Interrupted/);

  // Skipping set 1 marks it skipped with accessible name and visual indicator.
  await app.button("Set options").click();
  await app.button("Skip this set").click();
  await expect(workout.set(1)).toHaveAttribute("data-state", "skip");
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, skipped\./);
  await expect(workout.set(1)).toContainText("Skipped");
});
