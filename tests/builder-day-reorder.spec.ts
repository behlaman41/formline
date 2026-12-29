// A day moved in Week and taken back, by touch and by keys. The days change
// places. The weekdays, and the time each one has, stay where they are.
import type { Page } from "@playwright/test";
import type { Profile } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER, doubleTap } from "./support/builder";
import { expectAccess } from "./support/builder-access";
import { expect, test } from "./support/test";

const SCHEDULE = [
  { weekday: 0, minutes: 60 },
  { weekday: 2, minutes: 30 },
  { weekday: 4, minutes: 45 },
];
const DATED = [/^Mon\s*Push\b.*Done$/s, /^Wed\s*Legs\b/, /^Fri\s*Pull\b/];
const DATED_MOVED = [/^Mon\s*Legs\b/, /^Wed\s*Pull\b/, /^Fri\s*Push\b.*Done$/s];

const rows = (page: Page) => page.locator(".bw-day[data-item]");
/** The one button of a day that opens or picks it, with all that it says. */
const days = (page: Page) => rows(page).locator(".bw-open, .bw-pick");
const picked = (page: Page) => page.locator('.bw-pick[aria-pressed="true"]');
const tops = (page: Page) =>
  rows(page).evaluateAll((all) =>
    all.map((row) => row.getBoundingClientRect().top),
  );

const THREE = ["Push", "Legs", "Pull"];
const SIX = [...THREE, "Arms", "Back", "Core"];
/** These days on Week, of which only Push, the first, is finished. */
async function weekOf(
  app: App,
  names: string[],
  profile: Partial<Profile> = {},
) {
  const lifts = ["barbell-bench-press", "back-squat", "lat-pulldown"];
  const plan = handPlan(
    Object.fromEntries(
      names.map((name, i) => [`of-${name}`, [[lifts[i % 3], 3]]]),
    ),
    { minutes: 60, ...profile },
  );
  names.forEach((name, i) => (plan.days[i].name = name));
  await app.open();
  await app.chooseBackup({
    name: "plan.json",
    content: exportData(fresh(plan, 1000)),
  });
  await expect(app.button("Start Push")).toBeVisible();
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.tap(builder.start);
  await builder.tap(app.sheet("How many days?").getByText("Copy current plan"));
  await builder.tap(builder.weekDay("Push"));
  await builder.goOn("Finish and go to Day 2");
  await builder.tap(builder.week);
  await expect(builder.save).toBeVisible();
  return builder;
}
/** Nothing travels any more, so what is in view stays there. */
const atRest = (page: Page) =>
  page.waitForFunction(
    () =>
      !document.querySelector("[data-front]") &&
      document
        .getAnimations()
        .every(
          (one) =>
            one.playState !== "running" ||
            one.effect?.getComputedTiming().endTime === Infinity,
        ),
  );
/** Reload shows what is stored, on Week and no longer in order mode. */
async function expectKept(builder: BuilderScreen, texts: RegExp[]) {
  await builder.kept();
  await builder.app.reload();
  await expect(builder.save).toBeVisible();
  await expect(days(builder.page)).toHaveText(texts);
}
const reorder = (builder: BuilderScreen) =>
  builder.tap(builder.app.button("Reorder or remove"));

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("two quick touches move a day to another weekday, and a double tap on Undo takes back just that", async ({
      app,
    }) => {
      const { page } = app;
      await page.clock.install();
      const builder = await weekOf(app, THREE, { schedule: SCHEDULE });
      await expect(days(page)).toHaveText(DATED);
      await reorder(builder);
      await builder.reach(days(page).last());
      const before = await tops(page);
      const spots = await days(page).evaluateAll((all) =>
        all.map((day) => {
          const { x, y, width, height } = day.getBoundingClientRect();
          return [x + width / 2, y + height / 2] as const;
        }),
      );

      // Nothing is waited for between the day and its place.
      await page.touchscreen.tap(...spots[0]);
      await page.touchscreen.tap(...spots[2]);
      await expect(days(page)).toHaveText(DATED_MOVED);
      await expect(picked(page)).toHaveCount(0);
      await expect(days(page).last()).toBeFocused();
      await expect(
        page.getByRole("status").filter({ hasText: "Push is now Friday" }),
      ).not.toHaveCount(0);
      const undo = app.button("Undo");
      await expect(undo).toBeInViewport({ ratio: 1 });

      // The day has the focus before the second touch, and keeps it after.
      await doubleTap(
        page,
        undo,
        rows(page)
          .first()
          .filter({ hasText: "Push" })
          .locator(".bw-pick:focus"),
      );
      await expect(undo).toHaveCount(0);
      await expect(days(page)).toHaveText(DATED);
      await expect(picked(page)).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(days(page).first()).toBeFocused();
      const after = await tops(page);
      before.forEach((top, i) =>
        expect(Math.abs(after[i] - top), `row ${i + 1}`).toBeLessThanOrEqual(1),
      );
      await expectKept(builder, DATED);

      // This time it stays, also in the plan.
      await reorder(builder);
      await builder.tap(days(page).first());
      await builder.tap(days(page).last());
      await expect(days(page)).toHaveText(DATED_MOVED);
      await expectKept(builder, DATED_MOVED);
      await builder.tap(builder.save);
      await builder.tap(
        page
          .getByRole("dialog")
          .getByRole("button", { name: "Replace plan", exact: true }),
      );
      await expect(app.button("Start Legs")).toBeVisible();
      const { plan } = await builder.saved();
      expect(plan.days.map(({ name }) => name)).toEqual([
        "Legs",
        "Pull",
        "Push",
      ]);
      expect(plan.profile.schedule).toEqual(SCHEDULE);
    });

    test("keys alone move a day without weekdays and take back the last move", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await builder.open(3);
      await builder.shape("Upper");
      await builder.pick([UPPER[0]]);
      await builder.goOn("Review day");
      await builder.goOn("Finish and go to Day 2");
      await builder.pick([UPPER[2]]);
      await builder.tap(builder.day(3));
      await builder.shape("Lower");
      await builder.pick([LOWER[0]]);
      await builder.tap(builder.week);

      const start = [/^1\s*Upper\b.*Done$/s, /^2\s*Day 2\b/, /^3\s*Lower\b/];
      // A day without a name of its own is called after its place.
      const once = [/^1\s*Day 1\b/, /^2\s*Upper\b.*Done$/s, /^3\s*Lower\b/];
      const twice = [/^1\s*Day 1\b/, /^2\s*Lower\b/, /^3\s*Upper\b.*Done$/s];
      await expect(days(page)).toHaveText(start);
      await app.button("Reorder or remove").press("Enter");

      // Escape from a choice is the same key again. Nothing has changed then.
      await days(page).nth(1).press("Enter");
      await expect(picked(page)).toHaveCount(1);
      await page.keyboard.press("Enter");
      await expect(picked(page)).toHaveCount(0);
      await expect(days(page)).toHaveText(start);
      await expect(app.button("Undo")).toHaveCount(0);

      await page.keyboard.press("Enter");
      await app.button("Move Day 2 to 1, now Upper").press("Enter");
      await expect(days(page)).toHaveText(once);
      await expect(days(page).first()).toBeFocused();
      await expect(
        page.getByRole("status").filter({ hasText: "Day 2 is now Day 1" }),
      ).not.toHaveCount(0);

      await days(page).nth(1).press("Space");
      await app.button("Move Upper to 3, now Lower").press("Space");
      await expect(days(page)).toHaveText(twice);
      await expect(days(page).last()).toBeFocused();
      // Only the last move can be taken back.
      await expect(app.button("Undo")).toHaveCount(1);
      await app.button("Undo").press("Enter");
      await expect(days(page)).toHaveText(once);
      await expect(days(page).nth(1)).toBeFocused();
      await expect(app.button("Undo")).toHaveCount(0);

      await expectKept(builder, once);
      // The bar above a day agrees with Week.
      await builder.tap(builder.weekDay("Upper"));
      await expect(builder.day(1)).toHaveAccessibleName("Day 1, 1 exercise");
      await expect(builder.day(2)).toHaveAccessibleName(
        "Day 2, Upper, 1 exercise, selected",
      );
    });
  });

test.describe("at 320 × 568 with 200% text", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("a moved day and its Undo can be read and hit", async ({ app }) => {
    const { page } = app;
    const builder = await weekOf(app, THREE, { schedule: SCHEDULE });
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    await reorder(builder);
    await builder.tap(days(page).first());
    await builder.tap(days(page).last());
    await expect(app.button("Undo")).toBeInViewport({ ratio: 1 });
    await expectAccess(page, "Week with a moved day");
    await builder.tap(app.button("Undo"));
    await expect(days(page)).toHaveText(DATED);
    await expect(days(page).first()).toBeFocused();
    await expect(days(page).first()).toBeInViewport();
  });
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("Undo before a move has ended still puts every day back", async ({
    app,
  }) => {
    const { page } = app;
    const builder = await weekOf(app, THREE, { schedule: SCHEDULE });
    await reorder(builder);
    const before = await tops(page);
    await days(page).first().tap();
    // In the frame after the move, so that no day can have arrived.
    const moving = await days(page)
      .last()
      .evaluate(async (day: HTMLElement) => {
        const list = day.closest(".bw-days")!;
        day.click();
        await new Promise((done) => requestAnimationFrame(done));
        const moving = !!list.querySelector("[data-front]");
        [...list.querySelectorAll("button")]
          .find(({ textContent }) => textContent === "Undo")!
          .click();
        return moving;
      });
    expect(moving, "the day was on its way").toBe(true);
    await expect(days(page)).toHaveText(DATED);
    await expect(days(page).first()).toBeFocused();
    await expect(page.locator("[data-front]")).toHaveCount(0);
    await expect
      .poll(async () => {
        const now = await tops(page);
        return Math.max(...before.map((top, i) => Math.abs(now[i] - top)));
      })
      .toBeLessThanOrEqual(1);
    await expectKept(builder, DATED);
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ])
    test.describe(`at ${viewport.width} × ${viewport.height} with 200% text`, () => {
      test.use({ viewport });

      test("the last of six days stays in view with its Undo, both ways", async ({
        app,
      }) => {
        const { page } = app;
        const builder = await weekOf(app, SIX);
        await page.evaluate(
          () => (document.documentElement.style.fontSize = "200%"),
        );
        await reorder(builder);
        await builder.tap(days(page).last());
        await builder.tap(days(page).first());
        await expect(days(page).first()).toContainText("Core");
        await expect(days(page).first()).toBeFocused();
        await atRest(page);
        await expect(app.button("Undo")).toBeInViewport({ ratio: 1 });
        // With its line, a day can be taller than the room there is.
        await expect(days(page).first()).toBeInViewport();

        await app.button("Undo").tap();
        await expect(days(page).last()).toContainText("Core");
        await expect(days(page).last()).toBeFocused();
        await atRest(page);
        await expect(days(page).last()).toBeInViewport();
      });
    });
});
