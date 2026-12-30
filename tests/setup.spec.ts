import type { Lift } from "./support/app";
import { expect, test } from "./support/test";

const setsFor = (plan: { lifts: Lift[] }[], muscle: string) =>
  plan
    .flatMap((day) => day.lifts)
    .filter((lift) => lift.muscle === muscle)
    .reduce((sum, lift) => sum + lift.sets, 0);

test("changed priorities reshape the suggested plan", async ({ app }) => {
  const { page, setup, editor } = app;
  await app.open();
  await expect(setup.asks).toBeVisible();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await setup.build();
  const balanced = await editor.read();
  expect(balanced).toHaveLength(4);
  expect(setsFor(balanced, "Calves")).toBeGreaterThan(0);

  // Same days, time and equipment. Only the goal and muscles change.
  await app.button("Goals").click();
  await setup.choose("Goal", "Specialize");
  await app.button("Continue").click();
  await expect(page.getByRole("alert")).toHaveText(
    "Set at least one muscle to Focus.",
  );
  await expect(app.button("Continue")).toBeDisabled();
  await setup.choose("Chest priority", "Focus");
  await setup.choose("Calves priority", "Off");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await app.button("Update plan").click();
  await expect(app.button("Accept plan")).toBeVisible();
  const focused = await editor.read();
  expect(setsFor(focused, "Chest")).toBeGreaterThan(setsFor(balanced, "Chest"));
  expect(setsFor(focused, "Calves")).toBe(0);

  await app.button("Accept plan").click();
  await expect(app.heading(focused[0].name)).toBeVisible();
  const plan = await app.savedPlan();
  expect(plan.days).toEqual(focused.map((day) => day.name));
  await expect(app.region("Direct sets per week")).toBeVisible();
  await expect(
    app.region("Direct sets per week").getByRole("listitem").filter({
      hasText: "Calves",
    }),
  ).toHaveCount(0);
});

test("time, days and equipment choices are respected", async ({ app }) => {
  const { page, setup, editor } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.choose("Training days a week", "3");
  const time = page.getByRole("slider", { name: "Time per session" });
  await time.press("ArrowLeft");
  await time.press("ArrowLeft");
  await time.press("ArrowLeft");
  await expect(time).toHaveAttribute("aria-valuetext", "45 minutes");
  await setup.next("Equipment and effort");
  for (const name of ["Barbell", "Machines", "Cables", "Bodyweight"])
    await setup.toggleEquipment(name, false);
  await setup.build();
  await expect(page.getByText(/^3 days · 45 min limit$/)).toBeVisible();

  for (const name of await editor.dayNames()) {
    const day = await editor.openDay(name);
    const [minutes] = (await day.dialog.locator(".fs-time").innerText()).match(
      /^\d+/,
    )!;
    expect(Number(minutes), `${name} length`).toBeLessThanOrEqual(45);
    await day.done();
  }

  // The picker only offers what the chosen equipment allows.
  const [first] = await editor.dayNames();
  const day = await editor.openDay(first);
  await day.dialog.getByRole("button", { name: "Add exercise" }).click();
  const offered = await app
    .sheet("Add exercise")
    .getByRole("button", { name: / reps$/ })
    .allInnerTexts();
  expect(offered.length).toBeGreaterThan(0);
  expect(offered.filter((text) => !text.includes("Dumbbells"))).toEqual([]);
});

test("plan edits are accepted exactly and survive a reload", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.choose("Training days a week", "3");
  await setup.next("Equipment and effort");
  await setup.build();
  const plan = await editor.read();
  const [one, two] = plan;

  let day = await editor.openDay(one.name);
  await day.remove(one.lifts[0].name);
  await day.undo();
  expect(await day.lifts()).toEqual(one.lifts);
  await day.addSets(one.lifts[0].name, 1);
  one.lifts[0].sets++;
  await day.addSets(one.lifts[1].name, -1);
  one.lifts[1].sets--;
  await day.moveDown(one.lifts[0].name);
  [one.lifts[0], one.lifts[1]] = [one.lifts[1], one.lifts[0]];
  one.lifts[2].name = await day.swap(one.lifts[2].name);
  await day.remove(one.lifts.pop()!.name);
  day = await day.rename("Heavy day");
  one.name = "Heavy day";
  expect(await day.lifts()).toEqual(one.lifts);
  await day.done();

  // Move the second workout to the front.
  await app.button("Reorder").click();
  const second = two.name.replace(/[+]/g, "\\+");
  await app.button(new RegExp(`^Day 2, ${second}$`)).click();
  await app.button(/^Move .* to Day 1$/).click();
  [plan[0], plan[1]] = [two, one];
  await app.button("Done").click();

  // An empty day cannot be accepted, and the app says which one.
  await app.button("Add day").click();
  await app.sheet("Day 4").getByRole("button", { name: "Done" }).click();
  await app.button("Accept plan").click();
  await expect(app.sheet("Day 4").getByRole("alert")).toHaveText(
    "Add an exercise to Day 4, or remove the day.",
  );
  day = editor.openSheet("Day 4");
  const added = await day.add("curl");
  plan.push({ name: "Day 4", lifts: await day.lifts() });
  expect(plan[3].lifts.map((lift) => lift.name)).toEqual([added]);
  await day.done();

  await app.button("Rename plan").click();
  const name = page.getByRole("textbox", { name: "Plan name" });
  await name.fill("Winter block");
  await app.sheet("Rename plan").getByRole("button", { name: "Done" }).click();
  expect(await editor.read()).toEqual(plan);

  await app.button("Accept plan").click();
  await expect(app.heading(two.name)).toBeVisible();
  const expected = {
    name: "Winter block",
    days: plan.map((d) => d.name),
    lifts: plan.flatMap((d) =>
      d.lifts.map(
        (l) => `${l.name}, ${l.sets} ${l.sets === 1 ? "set" : "sets"}`,
      ),
    ),
  };
  expect(await app.savedPlan()).toEqual(expected);
  await app.reload();
  expect(await app.savedPlan()).toEqual(expected);

  // Later edits can be abandoned or saved.
  await app.button("Edit plan and goals").click();
  day = await editor.openDay("Day 4");
  await day.addSets(added, 2);
  await day.done();
  await app.button("Cancel").click();
  await app
    .sheet("Discard your changes?")
    .getByRole("button", { name: "Discard changes" })
    .click();
  expect(await app.savedPlan()).toEqual(expected);

  await app.button("Edit plan and goals").click();
  day = await editor.openDay("Day 4");
  await day.addSets(added, 1);
  await day.done();
  await app.button("Save changes").click();
  await expect(app.heading("Winter block")).toBeVisible();
  await expect(app.button("Edit plan and goals")).toBeVisible();
  await app.reload();
  expected.lifts[expected.lifts.length - 1] =
    `${added}, ${plan[3].lifts[0].sets + 1} sets`;
  expect(await app.savedPlan()).toEqual(expected);
});

test("a replacement suggestion starts at its first workout and preserves past logs", async ({
  app,
}) => {
  const [first] = await app.setup.shortPlan(1);
  await app.start(first.name);
  await app.workout.logAll(first.lifts[0], { kg: "60", rir: "2" });
  await app.workout.finish();
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  await app.button("Goals").click();
  await app.setup.next("Set muscle priorities");
  await app.setup.next("Plan your time");
  await app.setup.choose("Training days a week", "3");
  await app.setup.next("Equipment and effort");
  await app.button("Update plan").click();
  await app.button("Replace with a new suggestion").click();
  await expect(app.button("Save changes")).toBeVisible();
  const days = await app.editor.dayNames();
  expect(days).toHaveLength(3);
  await app.button("Save changes").click();
  await expect(app.button("Edit plan and goals")).toBeVisible();
  await app.reload();
  await app.tab("Today");
  await expect(app.heading(days[0])).toBeVisible();
  await expect(
    app.page.getByRole("list", { name: "Workouts, 0 of 3 done" }),
  ).toBeVisible();
  await app.start(days[0]);
  await app.button(/^Today, workout/).click();
  const { data } = await app.exportBackup();
  expect(data.state.history).toHaveLength(1);
  expect(data.state.history[0]).toMatchObject({ name: first.name });
  expect(data.state.active).toMatchObject({ name: days[0].trim() });
});

test("keeping workouts updates the cut guidance without renaming a custom plan", async ({
  app,
}) => {
  const deficit = app.page.getByRole("switch", { name: /calorie deficit/ });
  const build = async () => {
    await deficit.click();
    await app.setup.next("Set muscle priorities");
    await app.setup.next("Plan your time");
    await app.setup.next("Equipment and effort");
  };
  await app.open();
  await app.setup.suggest();
  await build();
  await app.setup.build();
  await app.button("Accept plan").click();
  const original = await app.savedPlan();
  expect(original.name).toMatch(/ · cut$/);
  for (const custom of [false, true]) {
    await app.button("Edit plan and goals").click();
    if (custom) {
      await app.button("Rename plan").click();
      await app.page.getByRole("textbox", { name: "Plan name" }).fill("Winter");
      await app
        .sheet("Rename plan")
        .getByRole("button", { name: "Done" })
        .click();
    }
    await app.button("Goals").click();
    await build();
    await app.button("Update plan").click();
    await app.button("Keep my workouts").click();
    await app.button("Save changes").click();
    await expect(app.button("Edit plan and goals")).toBeVisible();
    await app.reload();
    expect(await app.savedPlan()).toEqual({
      ...original,
      name: custom ? "Winter" : original.name.replace(/ · cut$/, ""),
    });
    await expect(app.page.getByText(/during your cut/)).toHaveCount(
      custom ? 1 : 0,
    );
  }
});
