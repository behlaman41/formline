import { devices } from "@playwright/test";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

test.use({
  hasTouch: true,
  isMobile: true,
  viewport: devices["iPhone 13"].viewport,
});

/** A workout whose first set starts from 60 kg. */
async function open(app: App) {
  const plan = handPlan({ Upper: [["barbell-bench-press", 3]] }, {});
  const before = Date.now() - 48 * 3_600_000;
  let state = start(fresh(plan, before), before);
  // Something for the next one to be compared with, above the fields.
  for (const entry of state.active!.entries)
    entry.sets = entry.sets.map(() => ({ kg: 60, reps: 8, rir: 2 }));
  state = start(finish(state, before + 3_600_000), Date.now());
  Object.assign(state.active!.entries[0]!.target, { kg: 60, tryExtra: true });
  await app.open();
  await app.chooseBackup({ name: "active.json", content: exportData(state) });
  await expect(app.workout.weight).toHaveValue("60");
  await expect(app.page.locator(".ui-tapped")).toHaveCount(0);
}

test("the first thing typed after a tap replaces the number", async ({
  app,
}) => {
  const { page, workout } = app;
  await open(app);
  const { weight, reps } = workout;
  await weight.tap();
  // And it is seen that it will.
  const selected = (el: HTMLInputElement) =>
    `${el.selectionStart}-${el.selectionEnd}`;
  await page.waitForTimeout(100);
  expect(await weight.evaluate(selected)).toBe("0-2");
  await page.keyboard.type("82.5");
  await expect(weight).toHaveValue("82.5");
  await reps.tap();
  await page.keyboard.type("8");
  await expect(reps).toHaveValue("8");

  // Even in a browser that leaves the caret in the number after a tap.
  await weight.tap();
  await weight.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 1));
  await page.keyboard.type("100");
  await expect(weight).toHaveValue("100");
  await reps.tap();
  await reps.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 1));
  await page.keyboard.press("Backspace");
  await expect(reps).toHaveValue("");
  await page.keyboard.type("12");
  await expect(reps).toHaveValue("12");

  // The longest number there is leaves room for the key that replaces it.
  await weight.fill("102.25");
  await page.keyboard.press("Enter");
  await weight.tap();
  await weight.evaluate((el: HTMLInputElement) => el.setSelectionRange(6, 6));
  await page.keyboard.type("9");
  await expect(weight).toHaveValue("9");
});

test("a caret put into the number edits it there", async ({ app }) => {
  const { page, workout } = app;
  await open(app);
  const { weight } = workout;
  await weight.tap();
  await page.keyboard.type("82.5");
  await page.keyboard.press("Enter");

  // With the keys.
  await weight.tap();
  await page.keyboard.press("ArrowRight");
  // Where a selection ends up after an arrow differs between browsers.
  await weight.evaluate((el: HTMLInputElement) => el.setSelectionRange(4, 4));
  await page.keyboard.press("Backspace");
  await expect(weight).toHaveValue("82.");
  await page.keyboard.type("25");
  await expect(weight).toHaveValue("82.25");
  await page.keyboard.press("Enter");

  // With a second tap.
  await weight.tap();
  await expect(page.locator(".ui-tapped")).toHaveCount(0);
  await weight.tap();
  await weight.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 1));
  await page.keyboard.type("0");
  await expect(weight).toHaveValue("802.25");
  await page.keyboard.press("Enter");

  // By dragging it, which only shows as a selection that changes later on.
  await weight.tap();
  await page.waitForTimeout(700);
  await weight.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 2));
  await page.waitForTimeout(50);
  await page.keyboard.press("Backspace");
  await expect(weight).toHaveValue("82.25");
});

test("nothing moves under a field while a number is typed at 200% text", async ({
  app,
}) => {
  const { page, workout } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  await open(app);
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  for (const [field, keys] of [
    [workout.weight, "82.5"],
    [workout.reps, "8"],
  ] as const) {
    await field.tap();
    // As short as a keyboard leaves it.
    await page.setViewportSize({ width: 320, height: 308 });
    await page.waitForTimeout(400);
    const before = (await field.boundingBox())!.y;
    for (const key of keys) {
      await page.keyboard.press(key);
      await page.waitForTimeout(50);
      expect(
        Math.abs((await field.boundingBox())!.y - before),
      ).toBeLessThanOrEqual(1);
    }
    await page.screenshot({
      path: test.info().outputPath(`typing-${keys}.png`),
    });
    await page.keyboard.press("Enter");
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(300);
  }
});
