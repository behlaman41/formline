import type { Locator, Page } from "@playwright/test";
import type { Plan, State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan, T0 } from "../src/simulation/driver";
import { exportData } from "../src/storage";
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
/** “Start with a template” opens the list itself, with no count before it. */
const templateSheet = (app: App) => app.sheet("Choose a template");
const useTemplate = (app: App) => app.setup.fromTemplate;
const template = (app: App, title: string) =>
  templateSheet(app).getByRole("button", { name: title });
const pickMyself = (app: App) => app.button("Pick exercises myself");
/** A row of the list, then its page, then the empty named days. */
async function chooseTemplate(app: App, title: string, tap = true) {
  const press = (target: Locator) => (tap ? target.tap() : target.click());
  await press(template(app, title));
  await expect(pickMyself(app)).toBeVisible();
  await expect(app.button("Fill around my priorities")).toBeVisible();
  await press(pickMyself(app));
}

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
  await expect(builder.week).toHaveText(/^View week\D*0 sets/);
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
        await useTemplate(app).tap();
        await expect(countSheet(app)).toHaveCount(0);
        // Every template, in order, with its title and then each day's name.
        await expect(
          templateSheet(app).getByRole("button", { name: / · \d days/ }),
        ).toHaveText(TEMPLATES.map(([t, d]) => `${t} ${d.join(", ")}`));
        await chooseTemplate(app, title);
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
      await builder.tap(useTemplate(app));
      await builder.tap(template(app, FOUR));
      await builder.tap(pickMyself(app));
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
      await doubleTap(page, useTemplate(app), templateSheet(app));
      await expect(templateSheet(app)).toBeVisible();
      expect(await stored(page)).toBeNull();
      // A double tap on a row opens its page, and starts nothing yet.
      await doubleTap(page, template(app, FOUR), pickMyself(app));
      await expect(pickMyself(app)).toBeVisible();
      expect(await stored(page)).toBeNull();
      const back = page.getByRole("dialog").getByRole("button", {
        name: /^Back/,
      });
      await doubleTap(page, back, template(app, FOUR));
      await expect(templateSheet(app)).toBeVisible();

      await template(app, FOUR).tap();
      await expect(pickMyself(app)).toBeVisible();
      // The place of the second view is in the history before Back is pressed.
      await expect
        .poll(() => page.evaluate(() => history.state?.formline?.layer))
        .toBe(2);
      await page.goBack();
      await expect(templateSheet(app)).toBeVisible();
      await page.goBack();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(useTemplate(app)).toBeFocused();
      expect(await stored(page)).toBeNull();

      await useTemplate(app).tap();
      await template(app, FOUR).tap();
      await doubleTap(page, pickMyself(app), builder.toDay);
      await expect(app.heading("Upper A")).toBeVisible();
      await expectEmptyDays(builder, FOUR_DAYS);
    });

    test("keys reach every template and leave the same way", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await useTemplate(app).focus();
      await page.keyboard.press("Enter");
      const sheet = templateSheet(app);
      await expect(
        sheet.getByRole("heading", { name: "Choose a template" }),
      ).toBeFocused();
      await sheet.getByRole("button", { name: "Close" }).focus();
      for (const [title] of TEMPLATES) {
        await page.keyboard.press("Tab");
        await expect(template(app, title)).toBeFocused();
        await expect(template(app, title)).toBeInViewport({ ratio: 1 });
      }
      // Into a template's page and out again, one view at a time.
      await page.keyboard.press("Enter");
      await expect(pickMyself(app)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(
        sheet.getByRole("heading", { name: "Choose a template" }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(useTemplate(app)).toBeFocused();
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
        await expectAccess(page, "How many days");
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await builder.tap(useTemplate(app));
        await expect(templateSheet(app)).toBeVisible();
        await expectAccess(page, "Choose a template");
        const words = templateSheet(app).locator("p").first();
        await expect(words).toHaveCSS(
          "font-size",
          text === "200%" ? "32px" : "16px",
        );
        const last = template(app, TEMPLATES.at(-1)![0]);
        await builder.tap(last);
        await expect(pickMyself(app)).toBeVisible();
        await expectAccess(page, "A template's page");
        await builder.tap(pickMyself(app));
        await expect(app.heading("Push A")).toBeVisible();
      });
  });

test("a template keeps training preferences, and the plan in use as it is", async ({
  app,
}) => {
  const { page } = app;
  await app.setup.shortPlan(1);
  const builder = new BuilderScreen(app);
  const before = await builder.saved();
  await builder.askForPlan();
  await useTemplate(app).tap();
  await expect(templateSheet(app)).not.toContainText("replaces");
  await chooseTemplate(app, FOUR);
  await expectEmptyDays(builder, FOUR_DAYS);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  // Bodyweight was left out in Setup, and still is.
  const { draft } = JSON.parse((await stored(page))!);
  expect(draft.plan.profile).toEqual({
    ...before.plan.profile,
    days: 4,
  } satisfies State["plan"]["profile"]);
  await builder.leave();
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
  await useTemplate(app).tap();
  await chooseTemplate(app, FOUR);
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

/* A copy of the plan in use */

const copyPlan = (app: App) =>
  countSheet(app).getByRole("button", { name: "Copy current plan" });

/** Three named days on chosen weekdays, with a workout behind them. */
function inUse(change?: (plan: Plan) => void): State {
  const plan = handPlan(
    {
      A: [
        ["leg-press", 4],
        ["cable-curl", 2],
      ],
      B: [["seated-cable-row", 3]],
      C: [["lat-pulldown", 1]],
    },
    {
      minutes: 50,
      rir: 3,
      excluded: ["dip"],
      schedule: [1, 3, 6].map((weekday, i) => ({
        weekday,
        minutes: 40 + 5 * i,
      })),
      volume: "high",
    },
  );
  plan.name = "Winter block";
  ["Legs and arms", "Day 3", "Upper B"].forEach(
    (name, i) => (plan.days[i].name = name),
  );
  plan.days[0].slots[0].increment = 7.5;
  change?.(plan);
  const state = start(fresh(plan, T0), T0);
  const active = structuredClone(state.active!);
  for (const entry of active.entries)
    entry.sets = entry.sets.map(() => ({ kg: 40, reps: 10, rir: 2 }));
  return finish({ ...state, active }, T0 + 3_600_000);
}
async function restore(app: App, state: State) {
  await app.open();
  await app.chooseBackup({ name: "plan.json", content: exportData(state) });
  await expect(app.startWorkout).toBeVisible();
}
/** Plan → New plan → Build from scratch. */
async function askForStart(app: App) {
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.start.tap();
  await expect(countSheet(app)).toBeVisible();
  return builder;
}
const chosen = ({ name, profile, days }: Plan) => ({
  name,
  profile,
  days: days.map((day) => ({
    name: day.name,
    slots: day.slots.map(({ id: _, ...slot }) => slot),
  })),
});
const idsOf = (plan: Plan) =>
  plan.days.flatMap((day) => [day.id, ...day.slots.map((slot) => slot.id)]);

for (const viewport of phones)
  test.describe(`a copy at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("it is edited offline, resumed and saved, and the plan stays until then", async ({
      app,
      context,
      server,
    }) => {
      await restore(app, inUse());
      let builder = new BuilderScreen(app);
      const before = await builder.saved();
      await askForStart(app);
      await builder.tap(copyPlan(app));

      // The whole split, as it was, with nothing to answer yet.
      await expect(app.heading("Winter block")).toBeVisible();
      await expect(app.page.getByRole("dialog")).toHaveCount(0);
      for (const [day, name, sets] of [
        ["Tue", "Legs and arms", 6],
        ["Thu", "Day 3", 3],
        ["Sun", "Upper B", 1],
      ] as const)
        await expect(builder.weekDay(name)).toHaveText(
          new RegExp(`^${day}\\s*${name}\\s*${sets} sets?`),
        );
      await builder.kept();
      const { draft } = JSON.parse((await stored(app.page))!);
      expect(chosen(draft.plan)).toEqual(chosen(before.plan));

      await app.readyOffline();
      await server.stop();
      await expect(fetch(server.url)).rejects.toThrow();
      await builder.tap(builder.weekDay("Legs and arms"));
      await builder.expectLifts(["Leg Press", "Cable Curl"]);
      await builder.addSet("Cable Curl");
      await builder.swap("Leg Press", "Back Squat");
      await builder.kept();
      await app.page.close();

      const later = new App(await context.newPage(), server.url);
      builder = new BuilderScreen(later);
      await later.open();
      // Neither the copy nor its changes have reached the plan.
      expect(await builder.saved()).toEqual(before);
      await builder.askForPlan();
      await builder.resume("3 of 3 days");
      await builder.expectLifts(["Back Squat", "Cable Curl"]);
      await builder.tap(builder.week);
      const question = later.sheet("Replace your plan?");
      await builder.tap(builder.save);
      await expect(question).toContainText(
        "Your next workout will be Legs and arms.",
      );
      await question.getByRole("button", { name: "Cancel" }).tap();
      await expect(question).toBeHidden();
      await builder.tap(builder.save);
      await question.getByRole("button", { name: "Replace plan" }).tap();
      await expect(later.button("Start Legs and arms")).toBeVisible();

      const after = await builder.saved();
      const expected = structuredClone(before.plan);
      expected.days[0].slots = [
        { id: "", exerciseId: "back-squat", sets: 4 },
        { id: "", exerciseId: "cable-curl", sets: 3 },
      ];
      expect(chosen(after.plan)).toEqual(chosen(expected));
      expect(new Set([...idsOf(after.plan), ...idsOf(before.plan)]).size).toBe(
        14,
      );
      expect(after.history).toEqual(before.history);
      expect(after).toMatchObject({
        pass: 1,
        active: null,
        nextDayId: after.plan.days[0].id,
        loadStart: 1,
      });
      expect(after.blockId).not.toBe(before.blockId);
      expect(await stored(later.page)).toBeNull();
    });

    test("a double tap on it leaves the plan and Save alone", async ({
      app,
    }) => {
      const { page } = app;
      await page.clock.install();
      await restore(app, inUse());
      const builder = await askForStart(app);
      await doubleTap(page, copyPlan(app), builder.save);
      await expect(builder.save).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      // Back leads to its first day, and from there out of the builder.
      await app.button(/^(Back to )?Day 1$/).tap();
      await builder.expectLifts(["Leg Press", "Cable Curl"]);
      await builder.leave();
      await expect(app.heading("Winter block")).toBeVisible();
      await expect(app.button("New plan")).toBeVisible();
    });

    for (const text of ["100%", "200%"])
      test(`it can be read and hit at ${text} text`, async ({ app }) => {
        const { page } = app;
        await restore(app, inUse());
        await page.evaluate(
          (text) => (document.documentElement.style.fontSize = text),
          text,
        );
        const builder = await askForStart(app);
        await expectAccess(page, "How many days, with a plan");
        await copyPlan(app).focus();
        await page.keyboard.press("Enter");
        await expect(builder.save).toBeVisible();
        await expect(app.heading("Winter block")).toBeFocused();
        await expectAccess(page, "Week of a copied plan");
      });

    for (const text of ["100%", "200%"])
      test(`a plan it cannot hold says why at ${text} text`, async ({
        app,
      }) => {
        const { page } = app;
        await restore(
          app,
          inUse((plan) => (plan.days[0].slots[0].sets = 12)),
        );
        await page.evaluate(
          (text) => (document.documentElement.style.fontSize = text),
          text,
        );
        const builder = await askForStart(app);
        await expect(countSheet(app)).toContainText(
          "Your current plan can’t be copied yet. Leg Press on Legs and arms has 12 sets, and a split has up to 10. Change that in Edit plan first.",
        );
        await expect(copyPlan(app)).toHaveCount(0);
        await expectAccess(page, "How many days, with a plan that stays");
        expect(await stored(page)).toBeNull();
        await countSheet(app)
          .getByRole("button", { name: "3 days", exact: true })
          .tap();
        await expect(builder.day(3)).toHaveAccessibleName("Day 3, empty");
      });
  });

test("a copy asks again about a focus without direct work", async ({ app }) => {
  await restore(
    app,
    inUse((plan) => {
      plan.profile.goal = "specialize";
      plan.profile.priorities.calves = "emphasize";
    }),
  );
  const builder = await askForStart(app);
  await copyPlan(app).tap();
  await builder.save.tap();
  await expect(app.sheet(/^Save without direct /)).toBeVisible();
  await expect(app.sheet("Replace your plan?")).toHaveCount(0);
  await app
    .sheet(/^Save without direct /)
    .getByRole("button", { name: "Save without" })
    .tap();
  await expect(app.sheet("Replace your plan?")).toBeVisible();
});

test("nothing can be copied before there is a plan", async ({ app }) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.start.tap();
  await expect(countSheet(app)).toBeVisible();
  await expect(copyPlan(app)).toHaveCount(0);
  await expect(countSheet(app)).not.toContainText("copied");
});

/** A split from a version that this one cannot read. */
const unreadable = (page: Page) =>
  page.evaluate(() =>
    localStorage.setItem("formline-builder:device", '{"version":99}'),
  );

for (const from of ["template", "copy"] as const)
  test(`a draft that cannot be opened stays until a ${from} is chosen in its place`, async ({
    app,
  }) => {
    const { page } = app;
    await restore(app, inUse());
    await unreadable(page);
    await app.reload();
    const builder = new BuilderScreen(app);
    await builder.askForPlan();
    const before = await stored(page);
    // The sheet the choice is made on, which Keep draft leads back to.
    const open = async () => {
      if (from === "template") {
        await useTemplate(app).tap();
        await template(app, FOUR).tap();
        await expect(pickMyself(app)).toBeVisible();
      } else {
        await builder.start.tap();
        await expect(copyPlan(app)).toBeVisible();
      }
      expect(await stored(page)).toBe(before);
    };
    const choice = () =>
      from === "template" ? pickMyself(app) : copyPlan(app);
    // Looking writes nothing, and closing keeps it.
    await open();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await stored(page)).toBe(before);

    // Choosing asks first, at the moment it would be written over.
    await open();
    await choice().tap();
    const replace = app.sheet("Replace your draft?");
    await expect(replace).toContainText(
      "There is a split here that can’t be opened in this version of Formline.",
    );
    await expect(replace).toContainText("Your plan and History stay.");
    expect(await stored(page)).toBe(before);
    await replace.getByRole("button", { name: "Keep draft" }).tap();
    await expect(replace).toHaveCount(0);
    await expect(choice()).toBeVisible();
    expect(await stored(page)).toBe(before);

    await choice().tap();
    await replace.getByRole("button", { name: "Replace draft" }).tap();
    if (from === "template") await expectEmptyDays(builder, FOUR_DAYS);
    else await expect(app.heading("Winter block")).toBeVisible();
    expect(await stored(page)).not.toBe(before);
  });
