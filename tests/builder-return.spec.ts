import type { Locator, Page } from "@playwright/test";
import type { Priority } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import { expect, test } from "./support/test";

const [BENCH, ROW] = UPPER;
const [SQUAT] = LOWER;
/** Longer than either phone, so a lift can sit at the lower edge. */
const LONG_DAY = [
  ...UPPER,
  ...LOWER,
  "Incline Dumbbell Press",
  "Preacher Curl",
  "Lying Leg Curl",
];

/** Fonts are in, and two frames have been drawn since. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });
/** The places that open sheets have in the browser's history. */
const placed = (page: Page, layers: number) =>
  expect
    .poll(() => page.evaluate(() => history.state?.formline?.layer))
    .toBe(layers);
const topOf = (target: Locator) =>
  target.evaluate((node) => node.getBoundingClientRect().top);

/**
 * Two touches on one spot, 120 ms apart on the page's own clock. That clock
 * stands still while `landed` comes up, so a slow machine cannot turn the
 * second touch into a deliberate one. Needs `clock.install` before the app opens.
 */
async function doubleTap(page: Page, button: Locator, landed: Locator) {
  await settled(page);
  const box = (await button.boundingBox())!;
  // Not in the middle, which is the seam between two tabs on Today.
  const [x, y] = [box.x + box.width * 0.3, box.y + box.height / 2];
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
  await page.touchscreen.tap(x, y);
  await page.clock.runFor(120);
  await expect(landed).toBeVisible();
  // For the report: what the second touch would reach without protection.
  const under = await page.evaluate(
    ([x, y]) =>
      document
        .elementsFromPoint(x, y)
        .map((node) => node.closest("button, a, .ui-scrim"))
        .find(Boolean)
        ?.textContent?.trim() || "no control with text",
    [x, y],
  );
  test.info().annotations.push({ type: "second tap over", description: under });
  await page.touchscreen.tap(x, y);
  await page.clock.resume();
  await settled(page);
}

/** Two days with a lift each, open in Week. */
async function shortWeek(builder: BuilderScreen) {
  await builder.open(2);
  await builder.pick([BENCH]);
  await builder.tap(builder.day(2));
  await builder.pick([SQUAT]);
  await builder.tap(builder.week);
  await expect(builder.save).toBeVisible();
}

/** The same, about to replace a plan that is in use. */
async function replacement(app: App, priority?: Priority) {
  const plan = handPlan(
    { A: [["leg-press", 2]], B: [["seated-cable-row", 2]] },
    { days: 2 },
    priority,
  );
  const builder = new BuilderScreen(app);
  await app.page.clock.install();
  await app.open();
  await app.chooseBackup({
    name: "plan.json",
    content: exportData(fresh(plan, 1000)),
  });
  await expect(app.button("Start Day A")).toBeVisible();
  await builder.askForPlan();
  await shortWeek(builder);
  return { builder, question: app.sheet("Replace your plan?") };
}

/** Today with the new plan, not started, now and after a reload. */
async function expectOnToday(app: App) {
  for (const reloads of [false, true]) {
    if (reloads) await app.reload();
    await expect(app.button("Start Day 1")).toBeVisible();
    await expect(app.page).toHaveURL(/#\/today$/);
    await expect(app.workout.screen).toHaveCount(0);
    await expect(app.page.getByRole("dialog")).toHaveCount(0);
  }
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("a double tap on a day count or Done stops at the screen behind", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await page.clock.install();
      await app.open();
      await builder.start.tap();
      const two = app
        .sheet("How many days?")
        .getByRole("button", { name: "2 days", exact: true });
      await doubleTap(page, two, builder.toDay);
      await expect(builder.toDay).toBeVisible();
      await expect(builder.day(1)).toHaveAccessibleName(
        "Day 1, empty, selected",
      );

      await builder.pick([BENCH, ROW]);
      await builder.tap(builder.toDay);
      const sheet = await builder.edit(BENCH);
      await sheet.getByRole("button", { name: "More sets" }).tap();
      // Add lifts is where Done was.
      await doubleTap(
        page,
        sheet.getByRole("button", { name: "Done", exact: true }),
        builder.toLifts,
      );
      await expect(builder.toLifts).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(builder.row(BENCH)).toContainText("4 × 6–10");
      await expect(builder.week).toHaveText(/^Week 7 sets/);
    });

    test("a double tap on a first Save plan stays on Today", async ({
      app,
    }) => {
      const builder = new BuilderScreen(app);
      await app.page.clock.install();
      await app.open();
      await shortWeek(builder);
      await doubleTap(app.page, builder.save, app.button("Start Day 1"));
      await expectOnToday(app);
    });

    test("a double tap on Save plan leaves its question unanswered", async ({
      app,
    }) => {
      const { builder, question } = await replacement(app);
      await doubleTap(app.page, builder.save, question);
      await expect(question).toBeVisible();
      await question.getByRole("button", { name: "Cancel" }).tap();
      await expect(question).toBeHidden();
      await expect(builder.save).toBeVisible();
    });

    test("a double tap answers neither a missing focus nor what follows it", async ({
      app,
    }) => {
      // Back is a focus of the plan in use, and the new week has no lift for it.
      const { builder, question } = await replacement(app, "emphasize");
      const gap = app.sheet(/^Save without direct /);
      await doubleTap(app.page, builder.save, gap);
      await expect(gap).toBeVisible();
      await doubleTap(
        app.page,
        gap.getByRole("button", { name: "Save without" }),
        question,
      );
      await expect(question).toBeVisible();
    });

    test("a double tap on Replace plan stays on Today", async ({ app }) => {
      const { builder, question } = await replacement(app);
      await builder.save.tap();
      await expect(question).toBeVisible();
      await doubleTap(
        app.page,
        question.getByRole("button", { name: "Replace plan" }),
        app.button("Start Day 1"),
      );
      await expectOnToday(app);
    });

    test("the system’s Back right after a pick keeps the picks and the search", async ({
      app,
    }) => {
      const { page } = app;
      const curls = ["Cable Curl", "Preacher Curl"];
      const builder = new BuilderScreen(app);
      await app.open();
      await builder.open(3);
      await builder.tap(builder.day(2));
      await builder.find("curl");
      await builder.pick(curls);
      // At once, with the keyboard still open.
      await page.goBack();
      await expect(app.heading("Choose your goal")).toBeVisible();

      for (const way of ["Resume", "Forward"]) {
        if (way === "Resume") await builder.resume("1 of 3 days");
        else {
          await page.goBack();
          await expect(app.heading("Choose your goal")).toBeVisible();
          await page.goForward();
        }
        await expect(builder.search).toHaveValue("curl");
        await expect(builder.search).not.toBeFocused();
        await expect(builder.day(2)).toHaveAccessibleName(
          "Day 2, 2 exercises, selected",
        );
        for (const name of curls)
          await expect(builder.row(name)).toContainText("In day");
        await expect(builder.week).toHaveText(/^Week 6 sets/);
      }
      await builder.tap(builder.toDay);
      await builder.expectLifts(curls);
    });

    test("the system’s Back drops only the open preview, view by view, and then leaves", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await builder.open(2);
      await builder.pick([BENCH, ROW]);
      await builder.tap(builder.toDay);
      await builder.addSet(BENCH);
      const kept = async () => {
        await expect(builder.toLifts).toBeVisible();
        await builder.expectLifts([BENCH, ROW]);
        await expect(builder.row(BENCH)).toContainText("4 × 6–10");
        await expect(builder.row(ROW)).toContainText("3 × 10–15");
        await expect(builder.week).toHaveText(/^Week 7 sets/);
      };

      const sheet = await builder.edit(ROW);
      await sheet.getByRole("button", { name: "More sets" }).tap();
      await sheet.getByRole("button", { name: "Swap", exact: true }).tap();
      const swap = app.sheet(`Swap ${ROW}`);
      await expect(swap).toBeVisible();
      await placed(page, 2);
      await page.goBack();
      await expect(swap).toBeHidden();
      await expect(
        sheet.getByRole("group", { name: "Sets", exact: true }),
      ).toContainText("4");
      await placed(page, 1);
      await page.goBack();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await kept();

      await placed(page, 0);
      await page.goBack();
      await expect(app.heading("Choose your goal")).toBeVisible();
      await builder.resume("1 of 2 days");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await kept();
    });

    test("Undo leaves a day where someone scrolled it since", async ({
      app,
    }) => {
      const { page } = app;
      const name = "Seated Leg Curl";
      const builder = new BuilderScreen(app);
      await app.open();
      await builder.open(2);
      await builder.shape("Upper");
      await builder.pick(LONG_DAY);
      await builder.tap(builder.toDay);
      const pane = page.locator("[data-pane]");
      await builder.row(name).evaluate((node) => {
        const pane = node.closest("[data-pane]")!;
        const edge = pane.getBoundingClientRect().bottom;
        pane.scrollTop += node.getBoundingClientRect().bottom - edge + 4;
      });
      const before = await pane.evaluate((node) => node.scrollTop);
      await builder.addSet(name);
      await expect(app.button("Undo")).toBeInViewport({ ratio: 1 });
      await settled(page);
      const shown = await pane.evaluate((node) => node.scrollTop);
      expect(shown, "the message scrolled the day").toBeGreaterThan(before + 1);
      // Further on, where Undo is whole and a tap on it scrolls nothing.
      const chosen = await pane.evaluate((node) => {
        node.scrollTop += 20;
        return node.scrollTop;
      });
      expect(chosen).toBeGreaterThan(shown + 1);
      await settled(page);
      await app.button("Undo").tap();
      await expect(page.locator(".ui-status")).toHaveCount(0);
      await expect(builder.row(name)).toContainText("3 × 10–15");
      await settled(page);
      expect(await pane.evaluate((node) => node.scrollTop)).toBe(chosen);
    });

    for (const [where, name] of [
      ["midway", "Seated Leg Curl"],
      ["at the end", LONG_DAY.at(-1)!],
    ])
      test(`Undo puts a lift ${where} in a long day back where it was`, async ({
        app,
      }) => {
        const { page } = app;
        const builder = new BuilderScreen(app);
        await app.open();
        await builder.open(2);
        await builder.shape("Upper");
        await builder.pick(LONG_DAY);
        await builder.tap(builder.toDay);
        const row = builder.row(name);
        const pane = page.locator("[data-pane]");
        await settled(page);
        // Whole, and so low that what is said below it is out of view.
        await row.evaluate((node) => {
          const pane = node.closest("[data-pane]")!;
          const edge = pane.getBoundingClientRect().bottom;
          pane.scrollTop += node.getBoundingClientRect().bottom - edge + 4;
        });
        await settled(page);
        const y = await topOf(row);
        const before = await pane.evaluate((node) => node.scrollTop);

        await builder.addSet(name);
        const undo = app.button("Undo");
        await expect(undo).toBeInViewport({ ratio: 1 });
        await settled(page);
        expect(
          await pane.evaluate((node) => node.scrollTop),
          "the message scrolled the day",
        ).toBeGreaterThan(before + 1);

        await undo.tap();
        await expect(page.locator(".ui-status")).toHaveCount(0);
        await expect(row).toContainText("3 × 10–15");
        await settled(page);
        const now = await topOf(row);
        expect(
          Math.abs(now - y),
          `“${name}” was at ${y} and is at ${now}`,
        ).toBeLessThanOrEqual(1);
      });
  });
