import type { Locator, Page } from "@playwright/test";
import type { State } from "../src/model";
import { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import { expectAccess } from "./support/builder-access";
import { expect, test } from "./support/test";

/**
 * What a split can start from besides a number of days. Nothing is started, and
 * no draft is replaced, until someone chooses what to start from.
 */
const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];
/** Every template as it is written, from the title to the last day. */
const TEMPLATES: [string, string[]][] = [
  ["Full body · 2 days", ["Full body A", "Full body B"]],
  ["Push / Pull / Legs · 3 days", ["Push", "Pull", "Legs"]],
  ["Upper / Lower · 4 days", ["Upper A", "Lower A", "Upper B", "Lower B"]],
  [
    "Upper / Lower / Push / Pull / Legs · 5 days",
    ["Upper", "Lower", "Push", "Pull", "Legs"],
  ],
  [
    "Push / Pull / Legs twice · 6 days",
    ["Push A", "Pull A", "Legs A", "Push B", "Pull B", "Legs B"],
  ],
];
const [, , [FOUR, FOUR_DAYS]] = TEMPLATES;

const countSheet = (app: App) => app.sheet("How many days?");
const templateSheet = (app: App) => app.sheet("Use a template");
const useTemplate = (app: App) =>
  countSheet(app).getByRole("button", { name: "Use a template" });
const template = (app: App, title: string) =>
  templateSheet(app).getByRole("button", { name: title });

/** The draft exactly as it is stored. */
const stored = (page: Page) =>
  page.evaluate(() => localStorage.getItem("formline-builder:device"));

const settled = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });

/**
 * Two touches on one spot, 120 ms apart on the page's own clock, which has to
 * be installed before the app opens.
 */
async function doubleTap(page: Page, button: Locator, landed: Locator) {
  await settled(page);
  const box = (await button.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
  await page.touchscreen.tap(x, y);
  await page.clock.runFor(120);
  await expect(landed).toBeVisible();
  await page.touchscreen.tap(x, y);
  await page.clock.resume();
  await settled(page);
}

/** Each day by its number, with nothing in it. */
async function expectEmptyDays(builder: BuilderScreen, names: string[]) {
  for (const [i, name] of names.entries())
    await expect(builder.day(i + 1)).toHaveAccessibleName(
      `Day ${i + 1}, ${name}, empty${i ? "" : ", selected"}`,
    );
  await expect(builder.day(names.length + 1)).toHaveCount(0);
  await expect(builder.week).toHaveText(/^Week 0 sets/);
}

for (const viewport of phones)
  test.describe(`templates at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("each one says what it gives, and gives exactly that", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      for (const [title, days] of TEMPLATES) {
        await page.evaluate(() => localStorage.clear());
        await app.reload();
        await builder.start.tap();
        await useTemplate(app).tap();
        await expect(
          templateSheet(app).locator(".be-templates").getByRole("button"),
        ).toHaveText(
          TEMPLATES.map(([title, days]) => `${title} ${days.join(", ")}`),
        );
        await template(app, title).tap();
        await expect(app.heading(days[0])).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expectEmptyDays(builder, days);
        await expect(
          page.locator('[data-item][aria-pressed="true"]'),
        ).toHaveCount(0);
      }
    });

    test("four named days become the plan, with only the lifts that were picked", async ({
      app,
    }) => {
      const builder = new BuilderScreen(app);
      await builder.watchHands();
      await app.open();
      await builder.tap(builder.start);
      await builder.tap(useTemplate(app));
      await builder.tap(template(app, FOUR));
      // The first day’s own shortlist is open already.
      await expect(app.button("Upper")).toHaveAttribute("aria-pressed", "true");
      await expect(builder.row(UPPER[0])).toBeInViewport({ ratio: 1 });
      await builder.pick(UPPER.slice(0, 2));
      for (const [n, lift] of [
        [2, LOWER[0]],
        [3, UPPER[2]],
        [4, LOWER[1]],
      ] as const) {
        await builder.tap(builder.day(n));
        await expect(app.heading(FOUR_DAYS[n - 1])).toBeVisible();
        await builder.pick([lift]);
      }
      await builder.tap(builder.week);
      for (const name of FOUR_DAYS)
        await expect(builder.weekDay(name)).toBeVisible();
      await builder.tap(builder.save);
      await expect(app.button("Start Upper A")).toBeVisible();
      expect(await builder.received()).toEqual({
        taps: builder.taps,
        keys: 0,
        drags: 0,
      });
      const { plan } = await builder.saved();
      expect(
        plan.days.map((day) => [day.name, day.slots.map((s) => s.exerciseId)]),
      ).toEqual([
        ["Upper A", ["barbell-bench-press", "seated-cable-row"]],
        ["Lower A", ["back-squat"]],
        ["Upper B", ["lat-pulldown"]],
        ["Lower B", ["romanian-deadlift"]],
      ]);
    });

    test("a double tap starts nothing, and Back goes one view at a time", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await page.clock.install();
      await app.open();
      await builder.start.tap();
      await doubleTap(page, useTemplate(app), templateSheet(app));
      await expect(templateSheet(app)).toBeVisible();
      expect(await stored(page)).toBeNull();
      const back = templateSheet(app).getByRole("button", { name: "Back" });
      await doubleTap(page, back, countSheet(app));
      await expect(countSheet(app)).toBeVisible();

      await useTemplate(app).tap();
      await expect(templateSheet(app)).toBeVisible();
      // The place of the second view is in the history before Back is pressed.
      await expect
        .poll(() => page.evaluate(() => history.state?.formline?.layer))
        .toBe(2);
      await page.goBack();
      await expect(countSheet(app)).toBeVisible();
      await page.goBack();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(builder.start).toBeFocused();
      expect(await stored(page)).toBeNull();

      await builder.start.tap();
      await useTemplate(app).tap();
      await doubleTap(page, template(app, FOUR), builder.toDay);
      await expect(app.heading("Upper A")).toBeVisible();
      await expectEmptyDays(builder, FOUR_DAYS);
    });

    test("keys reach every template and leave the same way", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await builder.start.focus();
      await page.keyboard.press("Enter");
      await expect(countSheet(app)).toBeVisible();
      await useTemplate(app).focus();
      await page.keyboard.press("Enter");
      const sheet = templateSheet(app);
      await expect(
        sheet.getByRole("heading", { name: "Use a template" }),
      ).toBeFocused();
      await sheet.getByRole("button", { name: "Close" }).focus();
      for (const [title] of TEMPLATES) {
        await page.keyboard.press("Tab");
        await expect(template(app, title)).toBeFocused();
        await expect(template(app, title)).toBeInViewport({ ratio: 1 });
      }
      await page.keyboard.press("Escape");
      await expect(
        countSheet(app).getByRole("heading", { name: "How many days?" }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(builder.start).toBeFocused();
      expect(await stored(page)).toBeNull();
    });

    for (const text of ["100%", "200%"])
      test(`every start can be read and hit at ${text} text`, async ({
        app,
      }) => {
        const { page } = app;
        const builder = new BuilderScreen(app);
        await app.open();
        await page.evaluate(
          (text) => (document.documentElement.style.fontSize = text),
          text,
        );
        await builder.tap(builder.start);
        await expect(countSheet(app)).toBeVisible();
        await expectAccess(page, "How many days, with templates");
        await builder.tap(useTemplate(app));
        await expect(templateSheet(app)).toBeVisible();
        await expectAccess(page, "Use a template");
        const words = templateSheet(app).getByText(/^It names the days/);
        await expect(words).toHaveCSS(
          "font-size",
          text === "200%" ? "32px" : "16px",
        );
        const last = template(app, TEMPLATES.at(-1)![0]);
        await builder.tap(last);
        await expect(app.heading("Push A")).toBeVisible();
      });
  });

test("a draft stays until a template is chosen in its place", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(3);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  await builder.back.click();
  const before = await stored(page);
  expect(before).toContain("barbell-bench-press");
  const open = async () => {
    await app.button("Start over").tap();
    await app
      .sheet("Start over?")
      .getByRole("button", { name: "Replace draft" })
      .tap();
    await useTemplate(app).tap();
    await expect(templateSheet(app)).toContainText(
      "Choosing one replaces your draft.",
    );
    expect(await stored(page)).toBe(before);
  };
  await open();
  await templateSheet(app).getByRole("button", { name: "Back" }).tap();
  await expect(countSheet(app)).toContainText(
    "Choosing a number replaces your draft.",
  );
  await countSheet(app).getByRole("button", { name: "Close" }).tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await open();
  await templateSheet(app).getByRole("button", { name: "Close" }).tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await stored(page)).toBe(before);
  await expect(app.button("Resume split · 1 of 3 days")).toBeVisible();

  await open();
  await template(app, FOUR).tap();
  await expectEmptyDays(builder, FOUR_DAYS);
  expect(await stored(page)).not.toContain("barbell-bench-press");
});

test("a template keeps training preferences, and the plan in use as it is", async ({
  app,
}) => {
  const { page } = app;
  await app.setup.shortPlan(1);
  const builder = new BuilderScreen(app);
  const before = await builder.saved();
  await builder.askForPlan();
  await builder.start.tap();
  await useTemplate(app).tap();
  await expect(templateSheet(app)).not.toContainText("replaces");
  await template(app, FOUR).tap();
  await expectEmptyDays(builder, FOUR_DAYS);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  // Bodyweight was left out in Setup, and still is.
  const { draft } = JSON.parse((await stored(page))!);
  expect(draft.plan.profile).toEqual({
    ...before.plan.profile,
    days: 4,
  } satisfies State["plan"]["profile"]);
  await builder.back.click();
  expect(await builder.saved()).toEqual(before);
});

test("a template is there offline, and resumes after the app was closed", async ({
  app,
  context,
  server,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await app.readyOffline();
  await server.stop();
  await expect(fetch(server.url)).rejects.toThrow();
  await builder.start.tap();
  await useTemplate(app).tap();
  await template(app, FOUR).tap();
  await builder.tap(builder.day(2));
  await builder.pick(LOWER.slice(0, 1));
  await builder.kept();
  await app.page.close();

  const later = new App(await context.newPage(), server.url);
  const again = new BuilderScreen(later);
  await later.open();
  await again.resume("1 of 4 days");
  await expect(later.heading("Lower A")).toBeVisible();
  for (const [i, name] of FOUR_DAYS.entries())
    await expect(again.day(i + 1)).toHaveAccessibleName(
      `Day ${i + 1}, ${name}, ${i === 1 ? "1 exercise, selected" : "empty"}`,
    );
});
