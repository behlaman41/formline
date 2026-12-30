// A split counts the same after it is saved as it did in the builder, also for
// the two lifts whose sets do not go to the one muscle the library names.
import type { Muscle } from "../src/model";
import { muscleNames } from "../src/setup/edit";
import type { App } from "./support/app";
import { BuilderScreen } from "./support/builder";
import { expect, test } from "./support/test";

type Counts = Record<string, number>;

/** Every muscle with direct sets on Week, under the name it has there. */
async function weekCounts(app: App): Promise<Counts> {
  const tiles = app.region("Direct sets per week").locator("[data-muscle]");
  await expect(tiles).toHaveCount(Object.keys(muscleNames).length);
  const all = await tiles.evaluateAll((nodes) =>
    nodes.map((node): [string, number] => [
      node.getAttribute("data-muscle")!,
      parseInt(node.querySelector("b")!.textContent!, 10),
    ]),
  );
  return Object.fromEntries(
    all
      .filter(([, sets]) => sets)
      .map(([muscle, sets]) => [muscleNames[muscle as Muscle], sets]),
  );
}
/** The same list on Plan, which leaves out muscles without any. */
async function planCounts(app: App): Promise<Counts> {
  const rows = app.region("Direct sets per week").getByRole("listitem");
  await expect(rows.first()).toBeVisible();
  return Object.fromEntries(
    // What is below the fold is not drawn yet, and has no inner text in WebKit.
    (await rows.allTextContents()).map((text) => {
      const [, name, sets] = text.match(/^(\D+?)\s*(\d+)/)!;
      return [name, Number(sets)];
    }),
  );
}
/** Plan notes, opened, one text for each. */
async function planNotes(app: App) {
  const fold = app.page.getByRole("group").filter({ hasText: "Plan notes" });
  const notes = fold.getByRole("listitem");
  if (!(await notes.first().isVisible())) await fold.locator("summary").click();
  await expect(notes.first()).toBeVisible();
  return notes.allInnerTexts();
}
/** What the notes say is planned for each muscle that is short of its start. */
function shortIn(notes: string[]): Counts {
  const [note, ...more] = notes.filter((x) => /^Below your starting/.test(x));
  expect(more).toEqual([]);
  return Object.fromEntries(
    [...note.matchAll(/([a-z][a-z ]*?) (\d+) of \d+/g)].map(
      ([, name, sets]) => [name[0].toUpperCase() + name.slice(1), Number(sets)],
    ),
  );
}
/** Plan shows these counts, and no note says anything else. */
async function expectPlan(app: App, counts: Counts) {
  await app.tab("Plan");
  await expect.poll(() => planCounts(app)).toEqual(counts);
  const notes = await planNotes(app);
  const short = shortIn(notes);
  for (const [name, sets] of Object.entries(short))
    expect([name, sets]).toEqual([name, counts[name] ?? 0]);
  return { short, notes: notes.join("\n") };
}

/** Two days, open in Week, with this muscle set to Focus by hand. */
async function focusedWeek(app: App, focus: string, lifts: [string, string]) {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  for (const [i, lift] of lifts.entries()) {
    if (i) await builder.tap(builder.day(i + 1));
    await builder.find(lift);
    await builder.pick([lift]);
    await builder.tap(app.button("Close search"));
  }
  await builder.tap(builder.week);
  await builder.tap(app.button(/^Training settings/));
  const settings = app.sheet("Training settings");
  await builder.tap(
    settings
      .getByRole("region", { name: "Goal", exact: true })
      .getByRole("button"),
  );
  const priorities = app.sheet("Muscle priorities");
  const level = priorities.getByRole("radiogroup", {
    name: `${focus} priority`,
  });
  await builder.tap(level.locator("label").filter({ hasText: "Focus" }));
  await expect(level.getByRole("radio", { name: "Focus" })).toBeChecked();
  await builder.tap(priorities.getByRole("button", { name: "Done" }));
  await builder.tap(settings.getByRole("button", { name: "Done" }));
  await expect(app.page.getByRole("dialog")).toHaveCount(0);
  await expect(builder.muscle(focus)).toContainText("Focus");
  await builder.kept();
  return builder;
}
/** One more set of a lift in the plan editor, saved. */
async function addSet(app: App, dayName: string, lift: string) {
  await app.button("Edit plan and goals").click();
  const day = await app.editor.openDay(dayName);
  await day.addSets(lift, 1);
  await day.done();
  await app.button("Save changes").click();
  await expect(app.button("Edit plan and goals")).toBeVisible();
}

test("six Hammer Curl sets are six for a biceps focus, in Week and in Plan", async ({
  app,
}) => {
  const curl = "Hammer Curl";
  const builder = await focusedWeek(app, "Biceps", [curl, curl]);
  const counts = await weekCounts(app);
  expect(counts).toEqual({ Biceps: 6, Forearms: 6 });

  await builder.tap(builder.save);
  await expect(app.button("Start Day 1")).toBeVisible();
  for (const again of [false, true]) {
    if (again) await app.reload();
    const { short, notes } = await expectPlan(app, counts);
    expect(short.Biceps).toBe(6);
    expect(notes).not.toMatch(/biceps 0 of|direct work for forearms/i);
    // They are in the totals, so they are not listed as help as well.
    await expect(
      app.region("Also trained").getByText("Biceps", { exact: true }),
    ).toHaveCount(0);
  }

  // It is still their own week after an edit.
  await addSet(app, "Day 1", curl);
  const { short } = await expectPlan(app, { Biceps: 7, Forearms: 7 });
  expect(short.Biceps).toBe(7);
});

test("three Deadlift sets are none for a back focus, in Week and in Plan", async ({
  app,
}) => {
  const builder = await focusedWeek(app, "Back", ["Deadlift", "Back Squat"]);
  const counts = await weekCounts(app);
  expect(counts).toEqual({ Quads: 3 });
  await expect(builder.muscle("Back")).toHaveText(/\b0 direct sets$/);

  // The builder asks before it saves a focus that nothing trains directly.
  await builder.tap(builder.save);
  const gap = app.sheet("Save without direct back?");
  await expect(gap).toContainText("no lift in this week trains it directly");
  await builder.tap(gap.getByRole("button", { name: "Save without" }));
  await expect(app.button("Start Day 1")).toBeVisible();
  for (const again of [false, true]) {
    if (again) await app.reload();
    const { short, notes } = await expectPlan(app, counts);
    expect(short.Back).toBe(0);
    expect(notes).not.toMatch(/back [1-9]\d* of|direct back work|trains back/i);
    // The deadlift is said to help, and that its sets are in no total.
    const also = app.region("Also trained");
    await expect(
      also.getByText("Their sets are not in the totals above."),
    ).toBeVisible();
    const back = also
      .getByRole("group")
      .filter({ has: app.page.getByText("Back", { exact: true }) });
    await back.locator("summary").click();
    await expect(back.getByRole("listitem")).toHaveText(["Deadlift · 3 sets"]);
  }

  await addSet(app, "Day 1", "Deadlift");
  const { short } = await expectPlan(app, counts);
  expect(short.Back).toBe(0);
});

test("a new focus is only asked about when no lift trains it directly", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  for (const [i, lift] of ["Hammer Curl", "Deadlift"].entries()) {
    if (i) await builder.tap(builder.day(i + 1));
    await builder.find(lift);
    await builder.pick([lift]);
    await builder.tap(app.button("Close search"));
  }
  await builder.tap(builder.week);
  await builder.tap(builder.save);
  await expect(app.button("Start Day 1")).toBeVisible();

  const { setup } = app;
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  await app.button(/^Edit goal/).click();
  await setup.next("Set muscle priorities");
  await setup.choose("Biceps priority", "Focus");
  await setup.choose("Back priority", "Focus");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await app.button("Update plan").click();
  await app.button("Keep my workouts").click();
  await app.button("Save changes").click();
  // Hammer Curl is direct biceps work. A deadlift is none for the back.
  const gap = app.sheet(/^No direct work for/);
  await expect(gap).toContainText("Your focus includes back.");
  await expect(gap).not.toContainText(/biceps/i);
  await gap.getByRole("button", { name: "Continue without back" }).click();
  await expect(app.button("Edit plan and goals")).toBeVisible();
});
