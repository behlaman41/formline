import type { Locator, Page } from "@playwright/test";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const phones = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
];

const middle = async (target: Locator) => {
  const box = (await target.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
};

/** Replaces a day's only exercise through the plan editor. */
async function swapDay(app: App, day: string, lift: string) {
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  const sheet = await app.editor.openDay(day);
  const old = await sheet.lifts();
  await sheet.add(lift);
  for (const { name } of old) await sheet.remove(name);
  const [added] = await sheet.lifts();
  await sheet.done();
  await app.button("Save changes").click();
  await app.tab("Today");
  return added;
}

/** Nothing cut off, pushed off screen or too small, and the set in view. */
async function expectFits(page: Page) {
  const problems = () =>
    page.evaluate(() => {
      const found: string[] = [];
      const root =
        document.querySelector("dialog[open]") ??
        document.querySelector(".workout")!;
      for (const button of root.querySelectorAll("button")) {
        const box = button.getBoundingClientRect();
        if (!box.width) continue;
        const name = button.getAttribute("aria-label") ?? button.textContent;
        if (box.width < 43.9 || box.height < 43.9) found.push(`small: ${name}`);
        if (box.left < 0 || box.right > innerWidth) found.push(`wide: ${name}`);
        const scrolls = button.closest(".wk-top, .ui-panel-body");
        if (!scrolls && box.bottom > innerHeight) found.push(`below: ${name}`);
      }
      if (document.documentElement.scrollWidth > innerWidth)
        found.push("page scrolls sideways");
      const row = document.querySelector(".wk-log-row[aria-current]");
      if (row && root.tagName !== "DIALOG") {
        const top = document.querySelector(".wk-top")!.getBoundingClientRect();
        const box = row.getBoundingClientRect();
        if (box.top < top.top - 1 || box.bottom > top.bottom + 1)
          found.push("current set is covered");
      }
      return found;
    });
  await expect.poll(problems).toEqual([]);
}

test("a double tap on Log records one set", async ({ app }) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.fill({ kg: "60", rir: "2" });
  const at = await middle(app.button("Log set 1"));
  await page.touchscreen.tap(...at);
  await page.touchscreen.tap(...at);
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, logged\./);
  await expect(workout.set(2)).toHaveAccessibleName(/^Set 2, current\./);

  // An identical set can still be logged on purpose a moment later.
  await page.waitForTimeout(600);
  await page.touchscreen.tap(...at);
  await expect(workout.set(2)).toHaveAccessibleName(/^Set 2, logged\. 60 kg/);
});

test("a double tap never answers or leaves what follows a set", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(2);
  const [lift] = day.lifts;
  await app.start(day.name);
  const doubleTap = async (n: number) => {
    const at = await middle(app.button(`Log set ${n}`));
    await page.touchscreen.tap(...at);
    await page.waitForTimeout(100);
    await page.touchscreen.tap(...at);
  };

  await workout.fill({ kg: "60", reps: "2" });
  await doubleTap(1);
  const reasons = app.sheet("What ended set 1?");
  await expect(reasons).toBeVisible();
  await expect(reasons.getByRole("button", { pressed: true })).toHaveCount(0);
  await reasons.getByRole("button", { name: "Close" }).click();
  await expect(workout.set(1)).toHaveAccessibleName(/60 kg × 2\. Last/);

  for (let n = 2; n < lift.sets; n++) await workout.log(n, { rir: "2" });
  await workout.fill({ rir: "2" });
  await doubleTap(lift.sets);
  await expect(app.heading(`${lift.name} complete`)).toBeVisible();
  await workout.answer(`${lift.muscle.toLowerCase()} workload`, "About right");
  await workout.nextExercise();
  await expect(app.heading(day.lifts[1].name)).toBeVisible();
});

test("the whole number field opens it and Done only closes it", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  for (const input of [workout.weight, workout.reps]) {
    const field = (await input.locator("..").boundingBox())!;
    for (const x of [6, field.width - 6]) {
      await page.touchscreen.tap(field.x + x, field.y + field.height / 2);
      await expect(input).toBeFocused();
      await input.press("Enter");
      await expect(input).not.toBeFocused();
    }
  }
  await workout.weight.fill("60");
  await workout.weight.press("Enter");
  await expect(workout.weight).toHaveValue("60");
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, current\. 60 kg/);

  // A number that is too large is not reported as missing.
  await workout.fill({ kg: "1000" });
  await app.button("Log set 1").click();
  await expect(page.getByRole("alert")).toHaveText("Enter 999 kg or less.");
  await workout.fill({ kg: "60", reps: "201" });
  await app.button("Log set 1").click();
  await expect(page.getByRole("alert")).toHaveText("Enter 200 reps or fewer.");
});

test("an abandoned correction never comes back", async ({ app }) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(2);
  await app.start(day.name);
  await workout.log(1, { kg: "60", rir: "2" });
  const correct = async () => {
    await workout.set(1).click();
    await expect(workout.weight).toHaveValue("60");
    await expect(page.getByText("Unsaved edit")).toBeHidden();
    await workout.fill({ kg: "100" });
    await expect(page.getByText("Unsaved edit")).toBeVisible();
  };

  await correct();
  await app.button("Next exercise").click();
  await app.button("Previous exercise").click();
  await correct();
  await app.button("Add set").click();
  await correct();
  await app.button(/^Undo/).click(); // Removes the added set.
  await correct();
  await app.button("Save set 1").click();
  await app.button(/^Undo/).click();
  await correct();
  await expect(workout.set(1)).toHaveAccessibleName(/logged\. 60 kg/);
});

test("skipped sets can be brought back, undone and finished", async ({
  app,
}) => {
  const { setup, workout } = app;
  const [day] = await setup.shortPlan(2);
  const [lift] = day.lifts;
  await app.start(day.name);
  // Typed work for a set survives skipping it by mistake.
  await workout.fill({ kg: "60", reps: "9", rir: "1" });
  await app.button("Set options").click();
  await app.button("Skip this set").click();
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, skipped\./);
  await expect(workout.set(2)).toHaveAccessibleName(/^Set 2, current\./);
  await app.button(/^Undo/).click();
  await expect(workout.weight).toHaveValue("60");
  await expect(workout.reps).toHaveValue("9");

  await app.button("Set options").click();
  await app.button(/^Skip this exercise/).click();
  await expect(app.heading(`${lift.name} skipped`)).toBeVisible();
  await app.reload();
  await workout.set(1).click();
  await app.button("Set options").click();
  await app.button("Bring this set back").click();
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, current\./);
  await workout.log(1, { kg: "55", rir: "2" });
  await expect(app.heading(`${lift.name} ended early`)).toBeVisible();
});

test("rest keeps time across a reload and can be changed", async ({ app }) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await page.clock.install();
  await app.start(day.name);
  await workout.log(1, { kg: "60", rir: "2" });
  const timer = page.getByRole("timer");
  await app.button("Extend rest by 15 seconds").click();
  await expect(timer).toHaveText(/^2:1\d$/);
  await page.clock.fastForward(60_000);
  await expect(timer).toHaveText(/^1:1\d$/);
  await app.button("Shorten rest by 15 seconds").click();
  await expect(timer).toHaveText(/^(1:00|0:5\d)$/);
  await app.reload();
  await expect(timer).toHaveText(/^(1:00|0:5\d)$/);

  // Typing during rest is untouched when the time runs out.
  await workout.fill({ kg: "62.5" });
  await page.clock.fastForward(61_000);
  await expect(page.getByText("Rest done", { exact: true })).toBeVisible();
  await expect(timer).toBeHidden();
  await expect(workout.weight).toHaveValue("62.5");
  await app.button("Dismiss").click();
  await expect(page.getByText("Rest done", { exact: true })).toBeHidden();
});

for (const viewport of phones) {
  test.describe(`${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("a one-arm lift fits through rest, errors and recovery", async ({
      app,
    }) => {
      const { page, setup, workout } = app;
      const [one, two] = await setup.shortPlan(1);
      const lift = await swapDay(app, one.name, "One-Arm Dumbbell Row");
      const right = page.getByRole("textbox", { name: "Right reps" });

      await app.start(one.name);
      await workout.log(1, { kg: "42.5", rir: "2" });
      await expectFits(page);
      await app.button("Unequal").click();
      await expectFits(page);
      await right.fill("");
      await app.button("Log set 2").click();
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(right).toBeFocused();
      await expectFits(page);

      // An unfinished pair is kept through a reload, and is still not logged.
      await right.fill("3");
      await app.reload();
      await expect(right).toHaveValue("3");
      await expect(workout.set(2)).toHaveAccessibleName(/^Set 2, current\./);
      await app.button("Log set 2").click();
      await app
        .sheet("What ended set 2?")
        .getByRole("button", { name: "Got interrupted" })
        .click();
      await expect(workout.set(2)).toHaveAccessibleName(
        /^Set 2, logged\. 42\.5 kg × 3, L \d+, R 3, Interrupted/,
      );
      await expectFits(page);

      for (let n = 3; n <= lift.sets; n++) await workout.log(n, { rir: "2" });
      await workout.finish();
      await app.button("Done").click();
      await app.start(two.name);
      await workout.logAll(two.lifts[0], { kg: "60", rir: "2" });
      await workout.finish();
      await app.button("Done").click();

      await app.start(one.name);
      const recovery = page.getByRole("group", { name: "back recovery" });
      // Folded, so it never pushes the set or Log away by itself.
      await expect(recovery).toBeHidden();
      await expectFits(page);
      await workout.answer("back recovery", "Ready");
      await workout.log(1, { rir: "2" });
      await expectFits(page);
    });

    test("discomfort advice shows without scrolling", async ({ app }) => {
      const { page, setup, workout } = app;
      const [day] = await setup.shortPlan(1);
      await app.start(day.name);
      await workout.log(1, { kg: "60", reps: "2" });
      const sheet = app.sheet("What ended set 1?");
      await expectFits(page);
      await sheet.getByRole("button", { name: "Discomfort" }).click();
      const advice = sheet.getByText(/^Stop if it’s new or getting worse\./);
      await expect(advice).toBeInViewport({ ratio: 1 });
      await expect(
        sheet.getByRole("button", { name: "Discomfort", pressed: true }),
      ).toBeInViewport({ ratio: 1 });
      await expectFits(page);
      await sheet.getByRole("button", { name: "End this exercise" }).click();
      await expect(
        app.heading(`${day.lifts[0].name} ended early`),
      ).toBeVisible();
      await expectFits(page);
    });
  });
}
