import type { Profile } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER, WEEK, liftsOf } from "./support/builder";
import { expectAccess, expectReadable } from "./support/builder-access";
import { expect, test } from "./support/test";

const [, , , RAISE, CURL, PUSHDOWN] = UPPER;
const DECK = "Reverse Pec Deck";
const SWAP_AND_MOVE = `Replace ${RAISE} and move 2 lifts`;
const DONE = `${DECK} replaced ${RAISE}, 2 lifts moved`;
type Week = [name: string, lifts: [id: string, sets: number][]][];

/** Opens a copy of this week in the builder, on its Week screen. */
async function copyOf(
  app: App,
  week: Week = WEEK,
  profile: Partial<Profile> = {},
  text = "100%",
) {
  const plan = handPlan(
    Object.fromEntries(week.map(([, lifts], i) => [`${i}`, lifts])),
    { minutes: 60, ...profile },
  );
  week.forEach(([name], i) => (plan.days[i].name = name));
  await app.open();
  await app.chooseBackup({
    name: "plan.json",
    content: exportData(fresh(plan, 1000)),
  });
  await expect(app.button(/^Start /)).toBeVisible();
  await app.page.evaluate(
    (text) => (document.documentElement.style.fontSize = text),
    text,
  );
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.tap(builder.start);
  await builder.tap(app.sheet("How many days?").getByText("Copy current plan"));
  await expect(builder.save).toBeVisible();
  return builder;
}

/** Find room, from the muscle in Week to what Apply changed. */
class RoomSheet {
  constructor(readonly builder: BuilderScreen) {}

  get app() {
    return this.builder.app;
  }
  get dialog() {
    return this.app.page.getByRole("dialog");
  }
  in(name: string | RegExp) {
    return this.dialog.getByRole("button", { name, exact: true });
  }
  option(title: string) {
    return this.dialog.getByRole("button", { name: new RegExp(`^${title}`) });
  }
  group(name: "Fits" | "May fit" | "Doesn’t fit") {
    return this.dialog.getByRole("region", { name });
  }
  get slider() {
    return this.dialog.getByRole("slider", { name: "Time to fit" });
  }
  radio(group: "Day" | "Applies to", name: string) {
    return this.dialog
      .getByRole("radiogroup", { name: group })
      .locator("label")
      .filter({ hasText: new RegExp(`^${name}$`) });
  }
  async open(muscle = "Rear delts") {
    await this.builder.tap(this.builder.muscle(muscle));
    await this.builder.tap(this.in("Find room"));
    await expect(
      this.app.sheet(`Find room for ${muscle.toLowerCase()}`),
    ).toBeVisible();
  }
  async ask(minutes: number, how: { day?: number; every?: boolean } = {}) {
    await this.slider.fill(`${minutes}`);
    await expect(this.slider).toHaveAttribute(
      "aria-valuetext",
      `${minutes} minutes`,
    );
    if (how.day) await this.builder.tap(this.radio("Day", `${how.day}`));
    if (how.every)
      await this.builder.tap(this.radio("Applies to", "Every day"));
    await this.builder.tap(this.in("See options"));
    await expect(this.in("See options")).toHaveCount(0);
  }
  async closed() {
    await expect(this.dialog).toHaveCount(0);
  }
}
const paneTop = (app: App) =>
  app.page.evaluate(() => document.querySelector(".bw [data-pane]")!.scrollTop);
/** The stored split, without where someone is in it. */
const storedPlan = (app: App) =>
  app.page.evaluate(() => {
    const key = Object.keys(localStorage).find((key) =>
      key.startsWith("formline-builder:"),
    )!;
    return JSON.stringify(JSON.parse(localStorage.getItem(key)!).draft.plan);
  });
/** The plan in use, from outside the builder. */
async function livePlan(builder: BuilderScreen) {
  await builder.tap(builder.app.button(/^Back to Day/));
  await builder.leave();
  return (await builder.saved()).plan;
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("the walkthrough makes room for rear delts, as one change", async ({
      app,
    }) => {
      await app.open();
      const builder = new BuilderScreen(app);
      await builder.open(4);
      await builder.shape("Upper");
      await builder.pick(UPPER);
      await builder.tap(builder.day(2));
      await builder.shape("Lower");
      await builder.pick(LOWER);
      await builder.tap(builder.day(3));
      await builder.copyFrom("Upper");
      await builder.swap(UPPER[0], "Incline Dumbbell Press");
      await builder.tap(builder.day(4));
      await builder.copyFrom("Lower");
      await builder.swap("Seated Leg Curl", "Lying Leg Curl");
      await builder.moveTo(LOWER[1], 1);
      await builder.addSet(LOWER[1]);
      await builder.expectTotals({ minutes: 49, sets: 67 });
      await builder.tap(builder.week);

      const room = new RoomSheet(builder);
      const muscle = builder.muscle("Rear delts");
      await builder.reach(muscle);
      await expect(muscle).toContainText("0");
      await builder.kept();
      const [top, before] = [await paneTop(app), await storedPlan(app)];
      expect(before).toContain("Lower B");
      await room.open();
      await room.ask(45);
      await expect(app.sheet("45 min on Upper A")).toBeVisible();
      const alone = room
        .group("Doesn’t fit")
        .getByRole("button", { name: new RegExp(`^Replace ${RAISE}`) });
      await expect(alone).toContainText(
        "Saves no time. Upper A would still be 11 min over.",
      );
      const fits = room
        .group("Fits")
        .getByRole("button", { name: new RegExp(`^${SWAP_AND_MOVE}`) });
      await expect(fits).toContainText("Upper A ~56 → ~42 min");
      await expect(fits).toContainText("Lower A ~46 → ~60 min");
      await expect(fits).toContainText("Side delts −3, Rear delts +3");

      await builder.tap(fits);
      const sheet = app.sheet(SWAP_AND_MOVE);
      const lines = sheet.getByRole("listitem");
      await expect(sheet).toContainText("Fits 45 min on Upper A.");
      await expect(lines).toHaveText([
        new RegExp(`^${DECK}Takes the place of ${RAISE}, number 4.*Upper A`),
        new RegExp(`^${CURL}From Upper A to number 6 on Lower A. Keeps 3`),
        new RegExp(`^${PUSHDOWN}From Upper A to number 7.*Lower A. Keeps 3`),
        "Upper A~56 → ~42 min45 here, 60 in your settings",
        "Lower A~46 → ~60 min60 limit",
        "Side delts6 → 3 · Set to Grow−3",
        "Rear delts0 → 3 · Set to Off+3",
      ]);
      expect(await storedPlan(app)).toBe(before);

      await builder.tap(room.in("Apply"));
      await room.closed();
      await expect(app.page.getByText(DONE)).toBeInViewport({ ratio: 1 });
      await expect(app.button("Undo")).toBeInViewport({ ratio: 1 });
      await expect(muscle).toBeFocused();
      await expect(muscle).toContainText("3");
      await expect(builder.muscle("Side delts")).toContainText("3");
      await expect(builder.weekDay("Upper A")).toContainText("~42 min");
      await expect(builder.weekDay("Lower A")).toContainText("~60 min");
      await expect(builder.weekDay("Upper B")).toContainText("~56 min");
      await builder.kept();
      expect(await storedPlan(app)).not.toBe(before);

      // All of it goes back at once, with the place and the focus.
      await builder.tap(app.button("Undo"));
      await expect(muscle).toBeFocused();
      await expect(muscle).toContainText("0");
      await expect(builder.weekDay("Upper A")).toContainText("~56 min");
      await expect(builder.weekDay("Lower A")).toContainText("~46 min");
      await expect(app.page.getByText(DONE)).toHaveCount(0);
      await builder.kept();
      expect(await storedPlan(app)).toBe(before);
      await expect
        .poll(async () => Math.abs((await paneTop(app)) - top))
        .toBeLessThanOrEqual(1);
    });

    test("every day in 45 minutes is no fit, and says which days are over", async ({
      app,
    }) => {
      const builder = await copyOf(app);
      const room = new RoomSheet(builder);
      await room.open();
      await room.ask(45, { every: true });
      await expect(app.sheet("45 min on every day")).toBeVisible();
      await expect(
        room.group("Fits").getByRole("button", { name: /move/ }),
      ).toHaveCount(0);
      const option = room
        .group("Doesn’t fit")
        .getByRole("button", { name: new RegExp(`^${SWAP_AND_MOVE}`) });
      const why =
        "Lower A would still be 15 min over. Also over: Upper B by 11 and Lower B by 4.";
      await expect(option).toContainText(why);
      await builder.tap(option);
      const sheet = app.sheet(SWAP_AND_MOVE);
      await expect(sheet).toContainText(
        `Doesn’t fit 45 min on every day. ${why}`,
      );
      // Days that do not change are there too.
      const line = (name: string) =>
        sheet.getByRole("listitem").filter({ hasText: new RegExp(`^${name}`) });
      await expect(line("Upper B")).toHaveText(/~56 min, as now11 over/);
      await expect(line("Lower B")).toHaveText(/~49 min, as now4 over/);
      await expect(room.in("Apply")).toHaveCount(0);
      await expect(room.in("Apply anyway")).toBeVisible();
    });

    test("Cancel, Back and looking around change nothing", async ({ app }) => {
      const builder = await copyOf(app);
      const room = new RoomSheet(builder);
      await builder.kept();
      const before = await storedPlan(app);
      const muscle = builder.muscle("Rear delts");
      await room.open();
      await room.ask(45);
      await builder.tap(room.option(SWAP_AND_MOVE));
      await expect(room.in("Apply")).toBeVisible();
      await builder.tap(room.in("Back"));
      await expect(
        app.sheet("45 min on Upper A").getByRole("heading", { level: 2 }),
      ).toBeFocused();
      await builder.tap(room.in("Back"));
      // The answers are still there.
      await expect(room.slider).toHaveValue("45");
      await builder.tap(room.in("Back"));
      await expect(app.sheet("Rear delts")).toBeVisible();
      await expect(room.in("Add to Upper A")).toBeVisible();
      await builder.tap(room.in("Find room"));
      await room.ask(45);
      await builder.tap(room.option(SWAP_AND_MOVE));
      await builder.tap(room.in("Cancel"));
      await room.closed();
      await expect(muscle).toBeFocused();
      await expect(app.button("Undo")).toHaveCount(0);
      await builder.kept();
      expect(await storedPlan(app)).toBe(before);
      expect(liftsOf(await livePlan(builder))).toEqual(WEEK);
    });
  });

test("it is there after an offline reload, and the live plan is as it was", async ({
  app,
  server,
}) => {
  const builder = await copyOf(app);
  await app.readyOffline();
  await expect(builder.save).toBeVisible();
  const room = new RoomSheet(builder);
  await room.open();
  await room.ask(45);
  await builder.tap(room.option(SWAP_AND_MOVE));
  await builder.tap(room.in("Apply"));
  await room.closed();
  await builder.kept();
  const after = await storedPlan(app);
  await server.stop();
  await expect(fetch(server.url)).rejects.toThrow();
  await app.reload();
  await expect(builder.weekDay("Upper A")).toContainText("~42 min");
  await expect(builder.weekDay("Lower A")).toContainText("~60 min");
  expect(await storedPlan(app)).toBe(after);
  expect(liftsOf(await livePlan(builder))).toEqual(WEEK);
  await builder.askForPlan();
  await builder.resume("4 of 4 days");
  await builder.tap(builder.day(2));
  await builder.expectLifts([...LOWER, CURL, PUSHDOWN]);
});

test("a day tells of it too, and can take all of it back", async ({ app }) => {
  const builder = await copyOf(app);
  const room = new RoomSheet(builder);
  await room.open();
  await room.ask(45);
  await builder.tap(room.option(SWAP_AND_MOVE));
  await builder.tap(room.in("Apply"));
  await room.closed();
  await builder.tap(builder.weekDay("Upper A"));
  await expect(app.page.getByText(DONE)).toBeVisible();
  await builder.tap(app.button("Undo"));
  await builder.expectLifts(UPPER);
  await builder.tap(builder.day(2));
  await builder.expectLifts(LOWER);
});

test("a replaced lift’s own weight step is told, reset and brought back", async ({
  app,
}) => {
  const builder = await copyOf(app);
  const step = () => app.page.getByLabel("Smallest weight increase");
  await builder.tap(builder.weekDay("Upper A"));
  await builder.edit(RAISE);
  await step().fill("1.25");
  await builder.tap(app.button("Done"));
  await builder.tap(builder.week);
  await builder.kept();
  const before = await storedPlan(app);
  expect(before).toContain('"increment":1.25');

  const room = new RoomSheet(builder);
  await room.open();
  await room.ask(45);
  await builder.tap(room.option(SWAP_AND_MOVE));
  await expect(room.dialog.getByRole("listitem").first()).toContainText(
    `Takes the place of ${RAISE}, number 4, the last on Upper A. 3 sets of 12–20. Weight step 1.25 kg → 2.5 kg.`,
  );
  expect(await storedPlan(app)).toBe(before);
  await builder.tap(room.in("Apply"));
  await room.closed();
  await builder.kept();
  expect(await storedPlan(app)).not.toContain("increment");

  await builder.tap(builder.weekDay("Upper A"));
  await builder.edit(DECK);
  await expect(step()).toHaveValue("2.5");
  await app.page.keyboard.press("Escape");
  await builder.tap(app.button("Undo"));
  await builder.edit(RAISE);
  await expect(step()).toHaveValue("1.25");
  await app.page.keyboard.press("Escape");
  await builder.kept();
  expect(await storedPlan(app)).toBe(before);
});

test("another lift, another day, and a lift that is there already", async ({
  app,
}) => {
  const builder = await copyOf(app);
  const room = new RoomSheet(builder);
  await room.open("Side delts");
  await builder.tap(room.in(/Change$/));
  const lifts = app.sheet("Lifts for side delts");
  await expect(
    lifts.getByRole("button", { name: new RegExp(`^${RAISE}`) }),
  ).toContainText("3 sets on Upper A already");
  await builder.tap(
    lifts.getByRole("button", { name: new RegExp(`^${RAISE}`) }),
  );
  await expect(room.in(/Change$/)).toContainText("3 sets on Upper A already");
  await room.ask(65);
  await expect(room.option(`Add 3 sets of ${RAISE}`)).toContainText(
    "Side delts +3",
  );
  await builder.tap(room.in("Back"));
  await room.ask(55, { day: 2 });
  await expect(app.sheet("55 min on Lower A")).toBeVisible();
  await expect(room.option(`Add ${RAISE}`).first()).toContainText(
    "Lower A ~46 → ~53 min",
  );
});

test("lifts without their equipment are named and cannot be chosen", async ({
  app,
}) => {
  const builder = await copyOf(app, WEEK, {
    equipment: ["cable", "barbell", "bodyweight"],
    excluded: ["face-pull"],
  });
  const room = new RoomSheet(builder);
  await room.open();
  await builder.tap(room.in(/Change$/));
  const out = room.dialog.getByRole("region", { name: "Not available" });
  await expect(out.getByRole("button", { name: /^Face Pull/ })).toBeDisabled();
  await expect(out).toContainText("On your avoid list");
  await expect(out).toContainText("Needs machines");
});

test("a muscle without any usable lift leads to the settings", async ({
  app,
}) => {
  const builder = await copyOf(app, WEEK, { equipment: ["barbell"] });
  const room = new RoomSheet(builder);
  await room.open();
  await expect(room.dialog).toContainText(
    "No lift you can use trains rear delts directly.",
  );
  await expect(room.in("See options")).toHaveCount(0);
  await builder.tap(room.in("Open settings"));
  await expect(app.sheet("Training settings")).toBeVisible();
});

test("nothing is said to fit while a lift has no match", async ({ app }) => {
  await app.open();
  const builder = new BuilderScreen(app);
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick(UPPER);
  await builder.find("belt squat");
  await builder.tap(app.button(/^Keep/));
  await app.page.keyboard.press("Escape");
  await builder.tap(builder.week);
  const room = new RoomSheet(builder);
  await room.open();
  // The second day is empty, which makes it the first choice.
  await room.ask(60, { day: 1 });
  await expect(room.dialog).toContainText(
    "1 lift in this week isn’t counted yet, so no time here is certain.",
  );
  await expect(room.dialog).toContainText(
    "Day 2 has no lifts yet, so there is less room than it looks.",
  );
  await expect(room.group("Fits")).toHaveCount(0);
  await builder.tap(room.group("May fit").getByRole("button").first());
  await expect(room.dialog).toContainText("Can’t say if it fits.");
  await expect(room.dialog).not.toContainText(/Fits \d/);
  await builder.tap(room.in("Apply"));
  await room.closed();
  await builder.tap(builder.weekDay("Upper"));
  await expect(builder.lifts).toContainText("Belt squat");
});

test("a second tap in the same spot never opens or applies anything", async ({
  app,
}) => {
  const builder = await copyOf(app);
  const room = new RoomSheet(builder);
  await builder.kept();
  const before = await storedPlan(app);
  /** Two real taps, as close together as a thumb makes them. */
  const twice = async (name: string | RegExp) => {
    const target = room.in(name);
    await expect(target).toBeVisible();
    await expect(app.page.locator(".ui-tapped")).toHaveCount(0);
    const { x, y, width, height } = (await target.boundingBox())!;
    const at = [x + width / 2, y + height / 2] as const;
    await app.page.touchscreen.tap(...at);
    await app.page.touchscreen.tap(...at);
  };
  await builder.tap(builder.muscle("Rear delts"));
  await twice("Find room");
  await expect(room.slider).toBeVisible();
  await room.slider.fill("45");
  await twice("See options");
  await expect(app.sheet("45 min on Upper A")).toBeVisible();
  // Rows can be where Apply comes up.
  const row = room.option(SWAP_AND_MOVE);
  await row.scrollIntoViewIfNeeded();
  await twice(new RegExp(`^${SWAP_AND_MOVE}`));
  await expect(room.in("Apply")).toBeVisible();
  expect(await storedPlan(app)).toBe(before);
  await twice("Apply");
  await room.closed();
  await expect(builder.save).toBeVisible();
  await expect(app.page.getByText(DONE)).toBeVisible();
});

test("all of it works with keys", async ({ app }) => {
  const builder = await copyOf(app);
  const room = new RoomSheet(builder);
  const { keyboard } = app.page;
  const muscle = builder.muscle("Rear delts");
  await muscle.focus();
  await keyboard.press("Enter");
  await room.in("Find room").press("Enter");
  await room.slider.focus();
  for (let i = 0; i < 3; i++) await keyboard.press("ArrowLeft");
  await expect(room.slider).toHaveValue("45");
  const day = room.dialog.getByRole("radio", { name: "Day 1, Upper A" });
  await expect(day).toBeChecked();
  await day.press("ArrowRight");
  await expect(
    room.dialog.getByRole("radio", { name: "Day 2, Lower A" }),
  ).toBeChecked();
  await keyboard.press("ArrowLeft");
  await room.in("See options").press("Enter");
  await room.option(SWAP_AND_MOVE).press("Enter");
  // Escape goes one step back at a time.
  await expect(room.in("Apply")).toBeVisible();
  await keyboard.press("Escape");
  await expect(app.sheet("45 min on Upper A")).toBeVisible();
  await room.option(SWAP_AND_MOVE).press("Enter");
  await room.in("Apply").press("Enter");
  await room.closed();
  await expect(muscle).toBeFocused();
  await app.button("Undo").press("Enter");
  await expect(muscle).toBeFocused();
  await expect(muscle).toContainText("0");
});

for (const width of [390, 320])
  for (const text of ["100%", "200%"])
    test.describe(`${width} px at ${text} text`, () => {
      test.use({ viewport: { width, height: width === 320 ? 568 : 844 } });

      test("every step can be read and hit, with six long names", async ({
        app,
      }) => {
        const long: Week = [...WEEK, ...WEEK.slice(0, 2)].map(
          ([, lifts], i) => [
            [
              "Heavy upper body and arms with shoulders",
              "Long legs before the weekend",
            ][i % 2] + ` ${i + 1}`,
            lifts,
          ],
        );
        const builder = await copyOf(
          app,
          long,
          { schedule: long.map((_, weekday) => ({ weekday, minutes: 60 })) },
          text,
        );
        const room = new RoomSheet(builder);
        await builder.tap(builder.muscle("Rear delts"));
        await expect(room.in("Find room")).toBeVisible();
        const before = await paneTop(app);
        await expectAccess(app.page, "Muscle with Find room");
        await builder.tap(room.in("Find room"));
        await expectAccess(app.page, "What to find room for");
        await builder.tap(room.in(/Change$/));
        await expectAccess(app.page, "Lifts to choose from");
        await builder.tap(room.in("Back"));
        await room.ask(45, { every: true });
        await expectAccess(app.page, "Options for every day");
        await builder.tap(
          room.group("Doesn’t fit").getByRole("button").first(),
        );
        await expect(room.in("Apply anyway")).toBeVisible();
        await expectAccess(app.page, "A whole change that does not fit");
        // In WebKit the checks leave the page behind the sheet scrolled, which no
        // person can do.
        await app.page.evaluate(
          (top) => (document.querySelector(".bw [data-pane]")!.scrollTop = top),
          before,
        );
        await builder.tap(room.in("Apply anyway"));
        await room.closed();
        await expect(app.button("Undo")).toBeInViewport({ ratio: 1 });
        await expectAccess(app.page, "Week after Find room");
      });
    });

/* A week from the library whose own options have about the longest titles that
   Find room makes, on a day with the widest name that can be typed. */
const WIDE = "W".repeat(40);
const OVERHEAD = "Dumbbell Overhead Triceps Extension";
const LONGEST = `Add 3 sets of ${OVERHEAD}, move Overhead Cable Triceps Extension and do 2 fewer sets`;
const HEAVY: Week = [
  [
    WIDE,
    [
      ["barbell-row", 5],
      ["leg-press-calf-raise", 3],
      ["overhead-triceps-ext", 4],
      ["barbell-bench-press", 3],
      ["db-overhead-triceps-ext", 3],
    ],
  ],
  [
    "Pull",
    [
      ["seated-leg-curl", 4],
      ["cable-fly", 4],
      ["seated-cable-row", 4],
      ["dip", 4],
    ],
  ],
  [
    "Arms",
    [
      ["dumbbell-curl", 4],
      ["dumbbell-floor-press", 4],
      ["standing-calf-raise", 3],
      ["reverse-pec-deck", 3],
    ],
  ],
];

for (const grows of [false, true])
  test.describe(`320 px, text ${grows ? "made twice as large while it is open" : "twice as large"}`, () => {
    test.use({ viewport: { width: 320, height: 568 } });

    test("long names leave room to read a change and to answer it", async ({
      app,
    }) => {
      const { page } = app;
      const size = (text: string) =>
        page.evaluate(
          (text) => (document.documentElement.style.fontSize = text),
          text,
        );
      const builder = await copyOf(app, HEAVY, {}, grows ? "100%" : "200%");
      const room = new RoomSheet(builder);
      const muscle = builder.muscle("Triceps");
      await builder.kept();
      const before = await storedPlan(app);
      /** Opens the options, and reads their sheet at 200%. */
      const compare = async (every = false) => {
        await room.open("Triceps");
        await builder.tap(room.radio("Day", "1"));
        await builder.tap(room.in(/Change$/));
        await builder.tap(room.in(new RegExp(`^${OVERHEAD}`)));
        await room.ask(45, { every });
      };
      const exact = (name: string) =>
        page.getByRole("dialog", { name, exact: true });
      const options = exact(`45 min on ${WIDE}`);
      const change = exact(LONGEST);

      await compare();
      if (grows) await size("200%");
      await expectReadable(options, `45 min on ${WIDE}`);
      const row = room.group("Fits").getByRole("button", { name: LONGEST });
      await row.focus();
      if (grows) await size("100%");
      await builder.tap(row);
      await expect(change).toBeVisible();
      if (grows) await size("200%");
      await expect(change.getByRole("heading", { level: 2 })).toBeFocused();
      await expectReadable(change, LONGEST);
      await expect(change).toContainText(`Fits 45 min on ${WIDE}.`);
      expect(await storedPlan(app)).toBe(before);

      // One step at a time, by Back, the system's Back and Escape.
      for (const back of [
        () => builder.tap(room.in("Back")),
        () => page.goBack(),
        () => page.keyboard.press("Escape"),
      ]) {
        await expect(change).toBeVisible();
        await back();
        await expect(options).toBeVisible();
        await expect(options.getByRole("heading", { level: 2 })).toBeFocused();
        await builder.tap(row);
      }
      await builder.tap(room.in("Cancel"));
      await room.closed();
      await expect(muscle).toBeFocused();
      expect(await storedPlan(app)).toBe(before);

      if (grows) await size("100%");
      await compare(true);
      const misses = room.group("Doesn’t fit").getByRole("button", {
        name: new RegExp(`^Add 3 sets of ${OVERHEAD}, move .* fewer sets`),
      });
      const title = await misses.first().locator("b").innerText();
      await builder.tap(misses.first());
      if (grows) await size("200%");
      await expectReadable(exact(title), title);
      await builder.tap(room.in("Apply anyway"));
      await room.closed();
      await expect(muscle).toBeFocused();
      await builder.kept();
      expect(await storedPlan(app)).not.toBe(before);
      await builder.tap(app.button("Undo"));
      await builder.kept();
      expect(await storedPlan(app)).toBe(before);
      // No step of a sheet is left behind.
      await page.goBack();
      await expect(builder.save).toBeHidden();
      await expect(builder.week).toBeVisible();
      await page.goBack();
      await expect(app.setup.asksAgain).toBeVisible();
    });
  });
