import type { Page } from "@playwright/test";
import type { State } from "../src/model";
import type { App } from "./support/app";
import { BuilderScreen, UPPER } from "./support/builder";
import { expect, test } from "./support/test";

/**
 * The three starts: a personalized split, a template (picked by hand or filled
 * around priorities) and empty days. Each label leads where it says, a waiting
 * draft hides none of them and is only replaced after a yes, and someone who
 * has never lifted gets a shorter way to the same review.
 */
const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];
const FOUR = "Upper / Lower · 4 days";
const FOUR_DAYS = ["Upper A", "Lower A", "Upper B", "Lower B"];

/** The draft exactly as it is stored. */
const stored = (page: Page) =>
  page.evaluate(() => localStorage.getItem("formline-builder:device"));
const step = (app: App, at: number, of: number) =>
  app.page.getByText(`Step ${at} of ${of}`, { exact: true });

async function expectEmptyDays(builder: BuilderScreen, names: string[]) {
  for (const [i, name] of names.entries())
    await expect(builder.day(i + 1)).toHaveAccessibleName(
      `Day ${i + 1}, ${name}, empty${i ? "" : ", selected"}`,
    );
  await expect(builder.day(names.length + 1)).toHaveCount(0);
}

for (const viewport of phones)
  test.describe(`${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("each start opens what its label says, with nothing in between", async ({
      app,
    }) => {
      const { page, setup } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await expect(setup.asks).toBeVisible();

      // A template is the list itself, not a number of days first.
      await builder.tap(setup.fromTemplate);
      await expect(builder.templateList).toBeVisible();
      await expect(app.sheet("How many days?")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // Scratch is the number of days, with nothing to copy yet.
      await builder.tap(setup.fromScratch);
      const count = app.sheet("How many days?");
      await expect(count).toBeVisible();
      await expect(
        count.getByRole("button", { name: "Copy current plan" }),
      ).toHaveCount(0);
      await expect(
        count.getByRole("button", { name: /template/i }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // Personalized is the first of the four steps at once.
      await builder.tap(setup.personalized);
      await expect(app.heading("Choose your goal")).toBeVisible();
      await expect(step(app, 1, 4)).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await stored(page)).toBeNull();
    });

    test("a template picked by hand starts as its named, empty days", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await builder.openTemplate(FOUR);
      const detail = app.sheet(FOUR);
      await expect(detail).toContainText(FOUR_DAYS.join(" · "));
      expect(await stored(page)).toBeNull();

      // Back goes to the list, not out of it.
      await builder.tap(detail.getByRole("button", { name: /^Back/ }));
      await expect(builder.templateList).toBeVisible();
      await builder.tap(builder.template(FOUR));
      await builder.tap(builder.pickMyself);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(app.heading("Upper A")).toBeVisible();
      await expectEmptyDays(builder, FOUR_DAYS);
      await builder.pick(UPPER.slice(0, 1));
      await builder.kept();
      await builder.back.click();
      await expect(app.setup.asks).toBeVisible();
      await expect(app.button("Resume split · 1 of 4 days")).toBeVisible();
    });

    test("a template filled around priorities keeps its days through the same steps", async ({
      app,
    }) => {
      const { page, setup, editor } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await builder.openTemplate(FOUR);
      await builder.tap(builder.fillAround);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(app.heading("Choose your goal")).toBeVisible();
      await expect(step(app, 1, 4)).toBeVisible();
      // It says which template it keeps, and how many days that is.
      const kept = page.locator(".fs-field").filter({
        has: page.getByRole("heading", { name: "Upper / Lower", exact: true }),
      });
      await expect(kept).toContainText("4 days");
      await expect(
        kept.getByRole("button", { name: "Use a different split" }),
      ).toBeVisible();

      await setup.next("Muscle priorities");
      await setup.next("Plan your time");
      await setup.next("Equipment and effort");
      await setup.build();
      expect(await editor.dayNames()).toEqual(FOUR_DAYS);
      // Filling makes no builder draft of its own.
      expect(await stored(page)).toBeNull();

      await app.button("Save plan").click();
      await expect(app.button("Start Upper A")).toBeVisible();
      const { data } = await app.exportBackup();
      const { plan } = data.state as unknown as State;
      expect(plan.days.map((d) => d.name)).toEqual(FOUR_DAYS);
      expect(plan.days.every((d) => d.slots.length > 0)).toBe(true);
    });

    test("scratch from New plan still offers a copy of the plan in use", async ({
      app,
    }) => {
      await app.setup.shortPlan(1);
      const builder = new BuilderScreen(app);
      const before = await builder.saved();
      await builder.askForPlan();
      await builder.tap(app.setup.fromScratch);
      const count = app.sheet("How many days?");
      await expect(
        count.getByRole("button", { name: "Copy current plan" }),
      ).toBeVisible();
      await builder.tap(
        count.getByRole("button", { name: "2 days", exact: true }),
      );
      await expect(builder.day(1)).toHaveAccessibleName(
        /^Day 1, empty, selected$/,
      );
      await expect(builder.day(3)).toHaveCount(0);
      await builder.kept();
      await builder.leave();
      expect(await builder.saved()).toEqual(before);
    });

    test("a waiting draft hides no start, and is replaced only after a yes", async ({
      app,
    }) => {
      const { page, setup } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await builder.open(4);
      await builder.pick(UPPER.slice(0, 1));
      await builder.kept();
      await builder.back.click();
      await expect(setup.asks).toBeVisible();
      const resume = app.button("Resume split · 1 of 4 days");
      await expect(resume).toBeVisible();
      for (const way of [
        setup.personalized,
        setup.fromTemplate,
        setup.fromScratch,
      ]) {
        await way.scrollIntoViewIfNeeded();
        await expect(way).toBeEnabled();
      }
      const before = await stored(page);
      expect(before).toContain("barbell-bench-press");
      const replace = app.sheet("Replace your draft?");

      // A number of days asks first, and Keep draft goes back to the numbers.
      await builder.tap(setup.fromScratch);
      const count = app.sheet("How many days?");
      await builder.tap(
        count.getByRole("button", { name: "2 days", exact: true }),
      );
      await expect(replace).toContainText("4 days and 1 exercise");
      expect(await stored(page)).toBe(before);
      await builder.tap(replace.getByRole("button", { name: "Keep draft" }));
      await expect(replace).toHaveCount(0);
      await expect(count).toBeVisible();
      expect(await stored(page)).toBe(before);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(resume).toBeVisible();

      // So does a template, and Keep draft goes back to that template.
      await builder.openTemplate(FOUR);
      expect(await stored(page)).toBe(before);
      await builder.tap(builder.pickMyself);
      await expect(replace).toContainText("4 days and 1 exercise");
      await builder.tap(replace.getByRole("button", { name: "Keep draft" }));
      await expect(builder.pickMyself).toBeVisible();
      expect(await stored(page)).toBe(before);

      // A personalized split leaves it alone altogether.
      await page.keyboard.press("Escape");
      await expect(builder.templateList).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await builder.tap(setup.personalized);
      await expect(app.heading("Choose your goal")).toBeVisible();
      await app.button("Back").click();
      await expect(setup.asks).toBeVisible();
      await expect(resume).toBeVisible();
      expect(await stored(page)).toBe(before);

      // Only Replace draft puts the template in its place.
      await builder.openTemplate(FOUR);
      await builder.tap(builder.pickMyself);
      await builder.tap(replace.getByRole("button", { name: "Replace draft" }));
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expectEmptyDays(builder, FOUR_DAYS);
      expect(await stored(page)).not.toBe(before);
      await builder.back.click();
      await expect(app.button("Resume split · 0 of 4 days")).toBeVisible();
    });

    test("someone who has never lifted gets three steps to the same review", async ({
      app,
    }) => {
      const { page, setup } = app;
      await app.open();
      await setup.suggest();
      await expect(step(app, 1, 4)).toBeVisible();
      await expect(
        page.getByRole("radio", { name: /^Balanced/ }),
      ).toBeChecked();
      const never = page
        .getByRole("group", { name: "How long have you been lifting?" })
        .getByRole("button", { name: "I’ve never lifted" });
      await never.click();
      await expect(never).toHaveAttribute("aria-pressed", "true");
      await expect(
        page.getByText(
          "Beginner. Formline starts you with fewer sets and builds from there.",
        ),
      ).toBeVisible();
      // Nothing else is asked about experience.
      await expect(
        page.getByRole("group", { name: "Lately, how often do you train?" }),
      ).toHaveCount(0);
      await expect(step(app, 1, 3)).toBeVisible();

      // A goal that needs priorities brings the step back, and Balanced drops it.
      await setup.choose("Goal", "Specialize");
      await expect(step(app, 1, 4)).toBeVisible();
      await setup.choose("Goal", "Balanced growth");
      await expect(step(app, 1, 3)).toBeVisible();

      await setup.next("Plan your time");
      await expect(step(app, 2, 3)).toBeVisible();
      await setup.next("Equipment and effort");
      await expect(step(app, 3, 3)).toBeVisible();
      await expect(app.heading("Muscle priorities")).toHaveCount(0);

      // Back retraces the same three steps.
      await app.button(/^(Back|Time)$/).click();
      await expect(app.heading("Plan your time")).toBeVisible();
      await app.button(/^(Back|Goal)$/).click();
      await expect(app.heading("Choose your goal")).toBeVisible();
      await expect(never).toHaveAttribute("aria-pressed", "true");
      await setup.next("Plan your time");
      await setup.next("Equipment and effort");

      await setup.build();
      await app.button("Save plan").click();
      await expect(app.startWorkout).toBeVisible();
      const { data } = await app.exportBackup();
      const { plan } = data.state as unknown as State;
      expect(plan.profile.experience).toBe("beginner");
      expect(plan.profile.goal).toBe("balanced");
    });
  });
