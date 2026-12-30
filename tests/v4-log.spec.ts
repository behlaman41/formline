import { fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import { expect, test } from "./support/test";

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
]) {
  test.describe(`V4 set log (${viewport.width} × ${viewport.height})`, () => {
    test.use({ viewport });

    test("renders saved, live editing, and quieter pending rows within 44px targets", async ({
      app,
    }) => {
      const { page, setup, workout } = app;
      const [day] = await setup.shortPlan(1);
      await app.start(day.name);

      // Missing weight on first session renders cleanly without pretending 0 kg.
      const set1 = workout.set(1);
      await expect(set1).toHaveAttribute("aria-current", "true");
      await expect(set1).toHaveAttribute("data-state", "open");
      await expect(set1).toContainText(/Add weight × \d+/);

      // Pending row waits without duplicating "Target ".
      const set2 = workout.set(2);
      await expect(set2).toHaveAttribute("data-state", "open");
      await expect(set2).toContainText(/^2\d+ reps$/);

      // Live draft updates appear immediately in the current row.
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

  // Tapping a pending row makes it the current one.
  await workout.set(2).click();
  await expect(workout.set(2)).toHaveAttribute("aria-current", "true");
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, planned\./);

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
  await expect(workout.set(2)).toContainText(/L \d+, R 5\s*Interrupted/);

  // Skipping set 1 marks it skipped with accessible name and visual indicator.
  await app.button("Set options").click();
  await app.button("Skip this set").click();
  await expect(workout.set(1)).toHaveAttribute("data-state", "skip");
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, skipped\./);
  await expect(workout.set(1)).toContainText("Skipped");
});

test("large text keeps a weight, its unit and the reps on one line", async ({
  app,
}) => {
  const { page, workout } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  const plan = handPlan({ Upper: [["barbell-bench-press", 3]] }, {});
  const state = start(fresh(plan, Date.now()), Date.now());
  const { target } = state.active!.entries[0]!;
  Object.assign(target, { kg: 60, tryExtra: true });
  await app.open();
  await app.chooseBackup({ name: "active.json", content: exportData(state) });
  await expect(workout.set(1)).toContainText(/60 kg × \d+\d+ optional/);
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  const load = workout.set(1).locator(".wk-log-load");
  const { lines, inside } = await load.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const boxes = [...range.getClientRects()].filter(({ width }) => width > 0);
    const row = node.closest("li")!.getBoundingClientRect();
    return {
      // Smaller type sits lower in the line, but always inside its height.
      lines:
        Math.max(...boxes.map(({ top }) => top)) <
        Math.min(...boxes.map(({ bottom }) => bottom)),
      inside: boxes.every(
        ({ left, right }) => left >= row.left && right <= row.right,
      ),
    };
  });
  expect(lines).toBe(true);
  expect(inside).toBe(true);
});

test("the way to the next exercise is whole or out of sight, never cut", async ({
  app,
}) => {
  const { page, workout } = app;
  const plan = handPlan(
    {
      Upper: [
        ["barbell-bench-press", 2],
        ["barbell-row", 3],
      ],
    },
    {},
  );
  const state = start(fresh(plan, Date.now()), Date.now());
  await app.open();
  await app.chooseBackup({ name: "active.json", content: exportData(state) });
  await expect(workout.set(1)).toBeVisible();
  const shown = () =>
    page.locator(".wk-lift-next").evaluate((card) => {
      const { top, bottom, height } = card.getBoundingClientRect();
      const edge = card.closest(".wk-top")!.getBoundingClientRect().bottom;
      const part = Math.min(bottom, edge) - top;
      return part > 0.5 && part < height - 0.5 ? `cut at ${part}` : "fine";
    });
  for (const [width, height] of [
    [390, 844],
    [375, 667],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(shown, { message: `${width}` }).toBe("fine");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (let sets = 3; sets <= 6; sets++) {
    await app.button("Add set").click();
    await expect(workout.set(sets)).toBeAttached();
    await expect.poll(shown, { message: `${sets} sets` }).toBe("fine");
  }
});
