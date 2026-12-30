import type { State } from "../src/model";
import { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER, liftsOf } from "./support/builder";
import { expect, test } from "./support/test";

/** Two short days, saved as the plan in use, with one workout behind them. */
async function trained(app: App) {
  const [one, two] = await app.setup.shortPlan(1);
  await app.start(one.name);
  await app.workout.logAll(one.lifts[0], { kg: "60", rir: "2" });
  await app.workout.finish();
  await app.button("Done").click();
  await expect(app.button(`Start ${two.name}`)).toBeVisible();
  return { one, two };
}

/** Two days with a lift each, which is all a split needs. */
async function shortSplit(builder: BuilderScreen) {
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.day(2));
  await builder.shape("Lower");
  await builder.pick(LOWER.slice(0, 1));
}
const picked = async (builder: BuilderScreen, names: string[]) => {
  // After a reload neither is there for a moment.
  await expect(builder.toDay.or(builder.toLifts)).toBeVisible();
  if (await builder.toDay.isVisible()) await builder.toDay.tap();
  await builder.expectLifts(names);
};
const replacing = (app: App) => app.sheet("Replace your plan?");

test("a draft survives losing the network, a reload and a closed app", async ({
  app,
  context,
  server,
}) => {
  let builder = new BuilderScreen(app);
  await app.open();
  await app.readyOffline();
  await server.stop();
  await expect(fetch(server.url)).rejects.toThrow();
  await builder.open(4);
  await builder.shape("Upper");
  await builder.pick(UPPER);
  await builder.tap(builder.day(2));
  await builder.shape("Lower");
  await builder.pick(LOWER.slice(0, 2));
  await builder.kept();

  await app.reload();
  await expect(app.heading("Lower")).toBeVisible();
  await expect(builder.day(2)).toHaveAccessibleName(
    "Day 2, Lower, 2 exercises, selected",
  );
  await builder.expectTotals({ minutes: 25, sets: 24 });

  // Closing the app and opening it again, still offline.
  await app.saved();
  await app.page.close();
  const later = new App(await context.newPage(), server.url);
  builder = new BuilderScreen(later);
  await later.open();
  await builder.resume("2 of 4 days");
  await expect(later.heading("Lower")).toBeVisible();
  await builder.toDay.tap();
  await builder.expectLifts(LOWER.slice(0, 2));
  await builder.tap(builder.day(1));
  await builder.expectLifts(UPPER);
  for (const [day, source] of [
    [3, "Upper"],
    [4, "Lower"],
  ] as const) {
    await builder.tap(builder.day(day));
    await builder.copyFrom(source);
  }
  await builder.tap(builder.week);
  await builder.tap(builder.save);
  await expect(later.button("Start Upper A")).toBeVisible();
  await later.reload();
  await expect(later.button("Start Upper A")).toBeVisible();
  const { plan } = await builder.saved();
  expect(plan.days.map((day) => [day.name, day.slots.length])).toEqual([
    ["Upper A", 6],
    ["Lower A", 2],
    ["Upper B", 6],
    ["Lower B", 2],
  ]);
});

test("Resume opens the same day, list and place, without a keyboard", async ({
  app,
  context,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(3);
  await builder.tap(builder.day(2));
  const row = builder.row("Preacher Curl");
  await builder.reach(row);
  await builder.pick(["Preacher Curl"]);
  const place = (builder: BuilderScreen) =>
    builder.row("Preacher Curl").evaluate((node) => {
      const pane = node.closest("[data-pane]")!;
      return node.getBoundingClientRect().y - pane.getBoundingClientRect().y;
    });
  const before = await place(builder);
  await builder.kept();
  await builder.back.click();
  await expect(app.heading("How do you want to start?")).toBeVisible();
  await app.saved();
  await app.page.close();

  const later = new App(await context.newPage(), app.url);
  const again = new BuilderScreen(later);
  await later.open();
  await again.resume("1 of 3 days");
  await expect(again.day(2)).toHaveAccessibleName(/, selected$/);
  await expect(again.row("Preacher Curl")).toBeInViewport({ ratio: 1 });
  const shift = Math.abs((await place(again)) - before);
  expect(shift).toBeLessThanOrEqual(1);

  // A search comes back with its words, and waits for a tap to type.
  await again.find("curl");
  await again.kept();
  await later.reload();
  await expect(again.search).toHaveValue("curl");
  await expect(again.search).not.toBeFocused();
});

test("a draft changes nothing on Today, in the plan or in a backup", async ({
  app,
}) => {
  const { two } = await trained(app);
  const before = await app.exportBackup();
  const plan = await app.savedPlan();
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await shortSplit(builder);
  await builder.kept();
  await builder.back.click();

  await app.tab("Today");
  await expect(app.button(`Start ${two.name}`)).toBeVisible();
  expect(await app.savedPlan()).toEqual(plan);
  expect((await app.exportBackup()).data).toEqual(before.data);
  await app.reload();
  expect((await app.exportBackup()).data).toEqual(before.data);

  // Training the plan in use leaves the draft alone too.
  await app.tab("Today");
  await app.start(two.name);
  await app.button(/^Today, workout/).click();
  await app.tab("Plan");
  await expect(app.button("New plan")).toBeDisabled();
  await app.tab("Today");
  await app.button("Resume workout").click();
  await app.workout.logAll(two.lifts[0], { kg: "80", rir: "2" });
  await app.workout.finish();
  await app.button("Done").click();
  await builder.askForPlan();
  await builder.resume("2 of 2 days");
  await expect(app.heading("Lower")).toBeVisible();
  await picked(builder, LOWER.slice(0, 1));
});

test("an address does not open the builder during a workout", async ({
  app,
}) => {
  const { two } = await trained(app);
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await shortSplit(builder);
  await builder.kept();
  await builder.back.click();
  await app.tab("Today");
  await app.start(two.name);
  await app.saved();
  await app.page.evaluate(() => (location.hash = "#/build"));
  await expect(builder.week).toHaveCount(0);
  await expect(builder.save).toHaveCount(0);
  await app.reload();
  await expect(app.workout.screen).toBeVisible();
});

test("replacing a block asks once, in red, and Cancel keeps both", async ({
  app,
}) => {
  const { one, two } = await trained(app);
  const before = await app.exportBackup();
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await shortSplit(builder);
  await builder.tap(builder.week);
  await expect(app.page.getByRole("dialog")).toHaveCount(0);
  await builder.tap(builder.save);
  const question = replacing(app);
  await expect(question).toContainText(
    "Your next workout will be Upper. This ends the current block. Past workouts stay in History.",
  );
  const confirm = question.getByRole("button", { name: "Replace plan" });
  await expect(confirm).toHaveClass(/\bui-danger\b/);
  await expect(confirm).not.toBeFocused();
  // Red is what someone sees, whatever the class is called.
  const [red, green, blue] = await confirm.evaluate((node) => {
    const { color, backgroundColor } = getComputedStyle(node);
    const parts = (text: string) => (text.match(/[\d.]+/g) ?? []).map(Number);
    const fill = parts(backgroundColor);
    return fill[3] === 0 ? parts(color) : fill;
  });
  expect(red).toBeGreaterThan(Math.max(green, blue) + 40);

  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toBeHidden();
  await expect(builder.save).toBeVisible();
  await app.page.keyboard.press("Escape");
  await app.button(/^(Back to )?Day \d$/).click();
  await builder.back.click();
  expect((await app.exportBackup()).data).toEqual(before.data);

  await builder.askForPlan();
  await builder.resume("2 of 2 days");
  await builder.week.click();
  await builder.save.click();
  await confirm.click();
  await expect(app.button("Start Upper")).toBeVisible();
  await expect(app.workout.screen).toBeHidden();
  const old = before.data.state as unknown as State;
  const state = await builder.saved();
  expect(state.history).toEqual(old.history);
  expect(state.blockId).not.toBe(old.blockId);
  expect(state).toMatchObject({ pass: 1, doneDayIds: [], active: null });
  expect(liftsOf(state.plan)).toEqual([
    ["Upper", [["barbell-bench-press", 3]]],
    ["Lower", [["back-squat", 3]]],
  ]);
  await app.tab("History");
  await expect(app.page.getByRole("main")).toContainText(one.name);
  await expect(app.button(`Start ${two.name}`)).toHaveCount(0);

  // The draft has become the plan, so there is nothing to resume.
  await builder.askForPlan();
  await expect(app.button(/^Resume split/)).toHaveCount(0);
  await expect(builder.start).toBeVisible();
});

test("a draft is replaced only when someone says so", async ({ app }) => {
  const builder = new BuilderScreen(app);
  const resume = app.button("Resume split · 1 of 2 days");
  await app.open();
  await builder.open(2);
  await builder.pick(UPPER.slice(0, 1));
  await builder.back.click();
  const question = app.sheet("Start the draft over?");
  await app.button("Start the draft over").click();
  await question.getByRole("button", { name: "Keep draft" }).click();
  await expect(resume).toBeVisible();

  // Choosing to replace it and then closing the sheet has replaced nothing.
  await app.button("Start the draft over").click();
  await question.getByRole("button", { name: "Start over" }).click();
  await expect(app.sheet("How many days?")).toBeVisible();
  await app
    .sheet("How many days?")
    .getByRole("button", { name: "Close" })
    .click();
  await expect(resume).toBeVisible();

  await app.button("Start the draft over").click();
  await question.getByRole("button", { name: "Start over" }).click();
  await app
    .sheet("How many days?")
    .getByRole("button", { name: "3 days", exact: true })
    .click();
  await expect(builder.day(3)).toHaveAccessibleName("Day 3, empty");
  await builder.back.click();
  await app.reload();
  await expect(app.button("Resume split · 0 of 3 days")).toBeVisible();
  await expect(resume).toHaveCount(0);
});

test("a draft that cannot be stored says so, and Retry keeps it", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  const storage = await builder.breaks("draft");
  await builder.pick(UPPER.slice(1, 2));
  await expect(builder.unsaved).toBeVisible();
  const retry = builder.unsaved.getByRole("button", { name: "Retry" });
  await retry.click();
  await expect(builder.unsaved).toBeVisible();
  // Closing the app now would lose something, so the browser asks first.
  const asks = () =>
    app.page.evaluate(
      () => !dispatchEvent(new Event("beforeunload", { cancelable: true })),
    );
  expect(await asks()).toBe(true);
  // Nothing on screen is lost, and more can be added.
  await builder.pick(UPPER.slice(2, 3));
  await builder.expectTotals({ minutes: 35, sets: 9 });
  await storage.mend();
  await retry.click();
  await expect(builder.unsaved).toBeHidden();
  expect(await asks()).toBe(false);
  await app.reload();
  await picked(builder, UPPER.slice(0, 3));
});

test("a plan that cannot be stored keeps the block and the draft", async ({
  app,
}) => {
  const { two } = await trained(app);
  const before = await app.exportBackup();
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await shortSplit(builder);
  await builder.kept();
  await builder.tap(builder.week);
  const storage = await builder.breaks("log");
  await builder.save.click();
  const confirm = replacing(app).getByRole("button", { name: "Replace plan" });
  await confirm.click();
  const alert = app.page.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(builder.save).toBeVisible();
  await expect(app.toast(/New plan started/)).toHaveCount(0);

  // The app is opened again before it could be stored. Both are still there.
  await storage.mend();
  await app.reload();
  await expect(builder.save).toBeVisible();
  await app.button(/^(Back to )?Day \d$/).click();
  await builder.back.click();
  await app.tab("Today");
  await expect(app.button(`Start ${two.name}`)).toBeVisible();
  expect((await app.exportBackup()).data).toEqual(before.data);

  await builder.askForPlan();
  await builder.resume("2 of 2 days");
  await builder.week.click();
  const again = await builder.breaks("log");
  await builder.save.click();
  await confirm.click();
  await expect(alert).toBeVisible();
  await again.mend();
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(app.button("Start Upper")).toBeVisible();
  await app.reload();
  await expect(app.button("Start Upper")).toBeVisible();
  expect((await builder.saved()).history).toHaveLength(1);
});

test("a first plan that cannot be stored can be saved again", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await shortSplit(builder);
  await builder.kept();
  await builder.tap(builder.week);
  const storage = await builder.breaks("log");
  await builder.save.click();
  const alert = app.page.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(app.button("Start Upper")).toHaveCount(0);
  await storage.mend();
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(app.button("Start Upper")).toBeVisible();
  await app.reload();
  await expect(app.button("Start Upper")).toBeVisible();
});

test("a plan changed in another window is shown before it is replaced", async ({
  app,
  context,
}) => {
  const { two } = await trained(app);
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await shortSplit(builder);
  await builder.tap(builder.week);

  const other = new App(await context.newPage(), app.url);
  await other.open();
  await other.start(two.name);
  await other.workout.logAll(two.lifts[0], { kg: "80", rir: "2" });
  await other.workout.finish();
  await other.button("Done").click();
  await other.tab("Plan");
  await other.button("Edit plan and goals").click();
  const day = await other.editor.openDay(two.name);
  await day.addSets(two.lifts[0].name, 1);
  await day.done();
  await other.button("Save changes").click();
  const newest = await other.exportBackup();

  // The first answer was about the older plan, so it is asked again.
  await builder.save.click();
  const question = replacing(app);
  await question.getByRole("button", { name: "Replace plan" }).click();
  await expect(question).toContainText("Your plan has changed since you");
  await expect(question).toContainText("Week 2 of 5");
  expect((await other.exportBackup()).data).toEqual(newest.data);
  await question.getByRole("button", { name: "Replace plan" }).click();
  await expect(app.button("Start Upper")).toBeVisible();
  const { history } = await builder.saved();
  expect(history).toEqual((newest.data.state as unknown as State).history);
});
