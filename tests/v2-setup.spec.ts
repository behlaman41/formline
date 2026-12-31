import type { Page } from "@playwright/test";
import type { App, Backup } from "./support/app";
import { expect, test } from "./support/test";

interface SavedProfile {
  days: number;
  accessories?: string[];
  schedule?: { weekday: number; minutes: number }[];
  keepOtherVolume?: boolean;
}
interface SavedPlan {
  name: string;
  profile: SavedProfile;
  days: { name: string; slots: { exerciseId: string; sets: number }[] }[];
}
const planIn = (data: Backup) => data.state.plan as SavedPlan;

const weekdaySwitch = (page: Page) =>
  page.getByRole("switch", { name: /Choose weekdays/ });

async function toTime(app: App) {
  await app.open();
  await app.setup.suggest();
  await app.setup.next("Set muscle priorities");
  await app.setup.next("Plan your time");
}
const setTime = (page: Page, minutes: number) =>
  page.getByRole("slider", { name: "Time per session" }).fill(`${minutes}`);

/** Reads the exercise names in one day sheet, in order. */
const order = async (day: { lifts(): Promise<{ name: string }[]> }) =>
  (await day.lifts()).map((lift) => lift.name);

test("real weekdays carry their own limits into the editor and survive a reload", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await toTime(app);
  await weekdaySwitch(page).check();
  const days = page.getByRole("group", { name: "Training weekdays" });
  await expect(days.getByRole("checkbox", { checked: true })).toHaveCount(4);

  // A new day count says what happened to the weekdays.
  await setup.choose("Days per week", "3");
  await expect(weekdaySwitch(page)).not.toBeChecked();
  await expect(
    page.getByText("Weekdays cleared. Choose them again for 3 days."),
  ).toBeVisible();

  await weekdaySwitch(page).check();
  await days.getByRole("checkbox", { name: "Saturday" }).check();
  await days.getByRole("checkbox", { name: "Friday" }).uncheck();
  await expect(
    page
      .getByRole("radiogroup", { name: "Days per week" })
      .getByRole("radio", { name: "3 days" }),
  ).toBeChecked();
  await page.getByLabel("Wednesday time limit").selectOption("35");
  await setup.next("Equipment and effort");
  await setup.build();

  const names = await editor.dayNames();
  const rows = page.locator(".fs-session");
  await expect(rows.locator(".fs-session-day")).toHaveText([
    "Mon",
    "Wed",
    "Sat",
  ]);
  await expect(rows.nth(1)).toContainText("of 35 min");
  let day = await editor.openDay(names[1]);
  await expect(day.dialog.locator(".fs-time")).toContainText("35 min limit");

  // A free weekday moves the workout with its limit.
  await day.dialog.getByRole("radio", { name: "Sunday", exact: true }).check();
  await day.dialog.getByLabel("Time limit").selectOption("50");
  await day.done();
  await expect(rows.locator(".fs-session-day")).toHaveText([
    "Mon",
    "Sat",
    "Sun",
  ]);
  expect(await editor.dayNames()).toEqual([names[0], names[2], names[1]]);
  await app.button("Save plan").click();
  await app.reload();
  const { data } = await app.exportBackup();
  expect(planIn(data).profile).toMatchObject({
    days: 3,
    schedule: [
      { weekday: 0, minutes: 60 },
      { weekday: 5, minutes: 60 },
      { weekday: 6, minutes: 50 },
    ],
  });

  // Keeping workouts keeps their days, and the choice says so.
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  await app.button(/^Edit goal/).click();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.choose("Training days a week", "4");
  await setup.next("Equipment and effort");
  await app.button("Update plan").click();
  await expect(app.sheet("Update your plan")).toContainText(
    "keeps your 3 training days and their current weekdays. Only a new suggestion changes to 4.",
  );
  await app.button("Keep my workouts").click();
  await expect(rows.locator(".fs-session-day")).toHaveText([
    "Mon",
    "Sat",
    "Sun",
  ]);
});

test("a gym is a visible assumption and dumbbells alone claim nothing", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await toTime(app);
  await setup.next("Equipment and effort");
  const row = app.button(/^Benches, racks and stations/);
  await expect(row).toContainText(/\d+ assumed/);
  for (const name of ["Barbell", "Machines", "Cables"])
    await setup.toggleEquipment(name, false);
  await expect(row).toContainText("None");
  await expect(page.getByText(/^Back: add .*sturdy support/)).toBeVisible();

  await row.click();
  const sheet = app.sheet("Benches, racks and stations");
  await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await sheet.getByRole("checkbox", { name: "Sturdy support" }).check();
  await sheet.getByRole("button", { name: "This is what I have" }).click();
  await expect(row).toContainText("1 confirmed");
  await expect(row).toBeFocused();
  await expect(page.getByText(/^Back: add/)).toBeHidden();
  await setup.build();
  const lifts = (await editor.read()).flatMap((d) =>
    d.lifts.map((l) => l.name),
  );
  expect(lifts.join()).not.toMatch(
    /Bench|Incline|Pullover|Pull-Up|Dip|Ab Wheel/,
  );

  await app.button("Save plan").click();
  const { data } = await app.exportBackup();
  expect(planIn(data).profile.accessories).toEqual(["support"]);
});

test("a focus the equipment cannot train needs an explicit yes", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await app.open();
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await setup.next("Specialize");
  await setup.choose("Chest priority", "Focus");
  await setup.choose("Quads priority", "Focus");
  await setup.next("Plan your time");
  await setup.choose("Training days a week", "2");
  await setTime(page, 20);
  await setup.next("Equipment and effort");
  for (const name of ["Barbell", "Dumbbells", "Machines", "Bodyweight"])
    await setup.toggleEquipment(name, false);
  const row = app.button(/^Benches, racks and stations/);
  await expect(row).toContainText("None");
  await expect(
    page.getByText("Chest: add a second cable pulley"),
  ).toBeVisible();
  await row.click();
  const list = app.sheet("Benches, racks and stations");
  await list.getByRole("checkbox", { name: "Two cable pulleys" }).check();
  await list.getByRole("button", { name: "This is what I have" }).click();

  await app.button("Build my plan").click();
  const question = app.sheet("No direct work for quads");
  await expect(question).toContainText("0 direct sets");
  await expect(question).toContainText("bodyweight");
  await question.getByRole("button", { name: "Change my choices" }).click();
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await app.button("Build my plan").click();
  await question
    .getByRole("button", { name: "Continue without quads" })
    .click();
  await expect(app.button("Save plan")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText(
    /quads/i,
  );
  const lifts = (await editor.read()).flatMap((d) => d.lifts);
  expect(lifts.some((l) => l.muscle === "Quads")).toBe(false);
  expect(lifts.some((l) => l.muscle === "Chest")).toBe(true);
  // The answer was given once and is not asked again.
  await app.button("Save plan").click();
  await expect(question).toBeHidden();
  await expect(app.button(/^Start /)).toBeVisible();
});

test("a chosen isolation opener stays until that day is reset", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await toTime(app);
  await setup.next("Equipment and effort");
  await setup.build();
  const plan = await editor.read();
  const target = plan.find((d) =>
    d.lifts.some((l) => l.muscle === "Biceps" || l.muscle === "Triceps"),
  )!;
  const arm = target.lifts.find(
    (l) => l.muscle === "Biceps" || l.muscle === "Triceps",
  )!.name;
  const reset = page.getByRole("button", { name: "Use suggested order" });
  let day = await editor.openDay(target.name);
  await expect(reset).toBeHidden();
  const suggested = await order(day);
  await day.dialog.getByRole("button", { name: "Reorder" }).click();
  for (let i = suggested.indexOf(arm); i > 0; i--)
    await day.dialog
      .getByRole("button", { name: `Move ${arm} up`, exact: true })
      .click();
  await day.dialog.getByRole("button", { name: "Done reordering" }).click();
  const chosen = [arm, ...suggested.filter((n) => n !== arm)];
  expect(await order(day)).toEqual(chosen);
  await expect(reset).toBeVisible();
  await day.done();
  await app.button("Save plan").click();
  await app.reload();

  // New goals around the same workouts leave the order alone.
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  day = await editor.openDay(target.name);
  expect(await order(day)).toEqual(chosen);
  await day.done();
  await app.button(/^Edit goal/).click();
  await page.getByRole("switch", { name: /calorie deficit/ }).check();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await app.button("Update plan").click();
  await expect(app.sheet("Update your plan")).toContainText(
    "This plan has your own changes. A new suggestion replaces your exercise order",
  );
  await app.button("Keep my workouts").click();
  day = await editor.openDay(target.name);
  expect(await order(day)).toEqual(chosen);

  await reset.click();
  expect(await order(day)).toEqual(suggested);
  await day.undo();
  expect(await order(day)).toEqual(chosen);
  await reset.click();
  await day.done();
  const after = await editor.read();
  expect(after.map((d) => d.lifts)).toEqual(plan.map((d) => d.lifts));
});

test("swaps list the same movement before a different one", async ({ app }) => {
  const { setup, editor } = app;
  await toTime(app);
  await setup.next("Equipment and effort");
  await setup.build();
  const plan = await editor.read();
  const target = plan.find((d) => d.lifts.some((l) => /Squat/.test(l.name)))!;
  const squat = target.lifts.find((l) => /Squat/.test(l.name))!.name;
  const day = await editor.openDay(target.name);
  await day.dialog
    .getByRole("button", { name: new RegExp(`^${squat}`) })
    .click();
  await day.dialog.getByRole("button", { name: "Swap", exact: true }).click();
  const picker = app.sheet("Swap exercise");
  await expect(picker.getByRole("heading", { level: 3 })).toHaveText([
    "Same movement",
    "Different movement",
  ]);
  const names = await picker.locator(".fs-pick b").allInnerTexts();
  expect(names[0]).toMatch(/Squat/);
  expect(names.at(-1)).toBe("Leg Extension");
  expect(names).not.toContain(squat);
});

test("full volume for other muscles shows its cost before it is chosen", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await app.open();
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await setup.next("Specialize");
  await setup.choose("Biceps priority", "Focus");
  await setup.next("Plan your time");
  await setup.choose("Workout style", "Flexible");
  await setup.next("Equipment and effort");
  const full = page.getByRole("switch", {
    name: /Keep other muscles at full volume/,
  });
  await expect(full).not.toBeChecked();
  const cost = page.getByText(/^Full volume: \+\d+ sets? and about/);
  const added = Number((await cost.innerText()).match(/\+(\d+)/)![1]);
  const total = async () =>
    (await editor.read())
      .flatMap((d) => d.lifts)
      .reduce((sum, l) => sum + l.sets, 0);
  await setup.build();
  const suggested = await editor.read();
  expect(suggested[0].name).toBe("Upper A");
  expect(suggested[0].lifts.map((lift) => lift.name)).toEqual([
    "Barbell Row",
    "Lat Pulldown",
    "Cable Curl",
    "Barbell Bench Press",
    "Triceps Pushdown",
    "Pec Deck",
  ]);
  const lifts = suggested.flatMap((day) => day.lifts);
  // An intermediate lifter starts at the standard volume level.
  const usual = lifts.reduce((sum, lift) => sum + lift.sets, 0);
  expect(usual).toBe(74);
  expect(
    lifts
      .filter((lift) => lift.muscle === "Biceps")
      .reduce((sum, lift) => sum + lift.sets, 0),
  ).toBe(16);
  await app.button(/^Edit goal/).click();
  await setup.next("Specialize");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await full.check();
  await app.button("Update plan").click();
  await expect(app.button("Save plan")).toBeVisible();
  expect(await total()).toBe(usual + added);
});

test("a plan from before the new questions opens unchanged", async ({
  app,
  newDevice,
}) => {
  const { setup } = app;
  await toTime(app);
  await setup.next("Equipment and effort");
  await setup.build();
  await app.button("Save plan").click();
  const { data } = await app.exportBackup();
  for (const plan of [data.state.plan, data.state.baseline] as SavedPlan[])
    delete plan.profile.accessories;
  const old = await newDevice();
  await old.open();
  await old.chooseBackup({
    name: "formline-old.json",
    content: JSON.stringify(data),
  });
  await old.tab("Plan");
  await old.button("Edit plan and goals").click();
  await old.button(/^Edit goal/).click();
  await old.setup.next("Set muscle priorities");
  await old.setup.next("Plan your time");
  await old.setup.next("Equipment and effort");
  const row = old.button(/^Benches, racks and stations/);
  await expect(row).toContainText("Not set");
  await row.click();
  const stationsSheet = old.sheet("Benches, racks and stations");
  await expect(stationsSheet).toContainText("nothing is ruled out");
  await stationsSheet.getByRole("button", { name: "Close" }).click();
  // Looking is not answering.
  await expect(row).toContainText("Not set");
  await old.page
    .getByRole("button", { name: "Back to editing" })
    .first()
    .click();
  await old.button("Plan").click();
  expect(planIn((await old.exportBackup()).data)).toEqual(data.state.plan);
});

test("changing a weekday without reordering updates the spacing and limits", async ({
  app,
}) => {
  await toTime(app);
  await app.setup.choose("Training days a week", "3");
  await weekdaySwitch(app.page).check();
  await app.setup.next("Equipment and effort");
  await app.setup.build();
  const names = await app.editor.dayNames();
  const day = await app.editor.openDay(names[1]);
  await day.dialog.getByRole("radio", { name: "Tuesday", exact: true }).check();
  await day.dialog.getByLabel("Time limit").selectOption("45");
  await day.done();
  expect(await app.editor.dayNames()).toEqual(names);
  await app.button("Plan notes").click();
  const why = app.sheet("Plan notes");
  await expect(why.getByText(/Tue \d+ of 45 min/)).toBeVisible();
  await expect(why.getByText(/Every workout has at least/)).toBeHidden();
  await why.getByRole("button", { name: "Done" }).click();
  await app.button("Save plan").click();
  await app.reload();
  await app.tab("Plan");
  await app.page.getByText("Why this plan?").click();
  await expect(app.page.getByText(/Tue \d+ of 45 min/)).toBeVisible();
  await expect(app.page.getByText(/Every workout has at least/)).toBeHidden();
  await app.page.getByText("Original suggestion before your edits").click();
  await expect(app.page.getByText(/Every workout has at least/)).toBeVisible();
});
