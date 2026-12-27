import { expect, test } from "./support/test";

test("logs and corrects a set with the real weight and reps", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(2);
  const [lift] = day.lifts;
  await app.start(day.name);
  await expect(app.heading(lift.name)).toBeVisible();

  // Nothing is invented for a first load, and a blank one is not logged.
  await expect(workout.weight).toHaveValue("");
  await app.button("Log set 1").click();
  await expect(page.getByRole("alert")).toHaveText(
    "Enter the weight you used.",
  );
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, current\./);

  await workout.log(1, { kg: "62.5", reps: "11", rir: "2" });
  await expect(workout.set(1)).toHaveAccessibleName(
    /^Set 1, logged\. 62\.5 kg × 11, 2 in reserve\./,
  );
  await expect(page.getByRole("timer")).toHaveText(/^(2:00|1:\d\d)$/);
  // The same load carries on, but effort is never filled in.
  await expect(workout.weight).toHaveValue("62.5");
  await expect(workout.effort("2")).toHaveAttribute("aria-pressed", "false");

  // Leaving an unsaved correction does not change the log.
  await workout.set(1).click();
  await expect(app.button("Save set 1")).toBeVisible();
  await workout.fill({ kg: "100" });
  await expect(page.getByText("Unsaved edit")).toBeVisible();
  await workout.set(2).click();
  await expect(workout.set(1)).toHaveAccessibleName(/62\.5 kg × 11/);

  // A saved one replaces the set, with a comma accepted as the decimal point.
  await workout.set(1).click();
  await workout.fill({ kg: "57,5", reps: "12", rir: "1" });
  await app.button("Save set 1").click();
  const corrected = /^Set 1, logged\. 57\.5 kg × 12, 1 in reserve\./;
  await expect(workout.set(1)).toHaveAccessibleName(corrected);
  await expect(workout.set(2)).toHaveAccessibleName(/^Set 2, current\./);

  await app.button(/^Undo/).click();
  await expect(workout.set(1)).toHaveAccessibleName(/62\.5 kg × 11/);
  await workout.set(1).click();
  await workout.fill({ kg: "57.5", reps: "12", rir: "1" });
  await app.button("Save set 1").click();

  await app.reload();
  await expect(workout.set(1)).toHaveAccessibleName(corrected);
  await expect(
    page.getByRole("list", { name: "Working sets" }).getByRole("listitem"),
  ).toHaveCount(lift.sets);
});

test("a workout can be left, resumed, and discarded only on purpose", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.log(1, { kg: "40", rir: "2" });

  await app.button(/^Home/).click();
  await expect(page.getByText(/1 of \d+ sets? logged\./)).toBeVisible();
  // The plan is locked while a workout depends on it.
  await app.tab("Plan");
  await expect(app.button("Edit plan and goals")).toBeDisabled();
  await app.tab("Today");
  await app.button("Resume workout").click();
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, logged\. 40 kg/);

  await app.button(/^Home/).click();
  await app.button("Discard workout").click();
  const confirm = app.sheet("Discard this workout?");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(app.button("Resume workout")).toBeVisible();
  await app.button("Discard workout").click();
  await confirm.getByRole("button", { name: "Discard workout" }).click();
  await expect(app.button(`Start ${day.name}`)).toBeVisible();
  await app.reload();
  await expect(app.button(`Start ${day.name}`)).toBeVisible();
  await app.tab("History");
  await expect(app.button("Go to today’s workout")).toBeVisible();
});

test("feedback and an early finish are recorded honestly", async ({ app }) => {
  const { page, setup, workout } = app;
  const [day, nextDay] = await setup.shortPlan(3);
  const [first, second, third] = day.lifts;
  const planned = day.lifts.reduce((sum, lift) => sum + lift.sets, 0);
  expect(day.lifts).toHaveLength(3);
  const muscle = first.muscle.toLowerCase();

  await app.start(day.name);
  await workout.logAll(first, { kg: "60", rir: "2" });
  await workout.answer(`${muscle} workload`, "About right");
  await workout.answer(`${muscle} discomfort`, "No");
  await workout.answer(`${muscle} pump`, "Good");
  await workout.nextExercise();

  // A short set asks why, after it is already saved.
  await expect(app.heading(second.name)).toBeVisible();
  await workout.log(1, { kg: "30", reps: "2", rir: "Not sure" });
  await app
    .sheet("What ended set 1?")
    .getByRole("button", { name: "Got interrupted" })
    .click();
  await expect(workout.set(1)).toHaveAccessibleName(/30 kg × 2, Interrupted/);

  await app.button("Finish").click();
  const early = app.sheet("Finish early?");
  await expect(early).toContainText(
    `${first.sets + 1} of ${planned} sets logged. ${planned - first.sets - 1} open sets will be marked skipped.`,
  );
  await expect(early.getByRole("listitem")).toHaveText([
    `${second.name}${second.sets - 1} open`,
    `${third.name}${third.sets} open`,
  ]);
  await early.getByRole("button", { name: "Keep training" }).click();
  await expect(workout.set(2)).toHaveAccessibleName(/^Set 2, current\./);
  await app.button("Finish").click();
  await early.getByRole("button", { name: "Finish and skip the rest" }).click();

  await expect(app.workout.summary(day.name)).toBeVisible();
  await expect(
    page.getByText(`${nextDay.name} is next, whenever you’re ready.`),
  ).toBeVisible();
  const change = (name: string) =>
    app
      .region(`Next time you do ${day.name}`)
      .locator(".fl-change")
      .filter({ has: page.getByText(name, { exact: true }) });
  // Missing work keeps its target and its sets. AC-010.
  await expect(change(third.name)).toContainText(`${third.sets} × `);
  await expect(change(third.name)).toContainText("choose a weight");
  await expect(change(second.name)).toContainText(
    "Last session was incomplete or interrupted, so the target stays.",
  );

  await app.button("See every set").click();
  await expect(
    page.getByText(`${first.sets + 1} of ${planned} sets logged`),
  ).toBeVisible();
  await expect(
    app.region(first.name).getByRole("row", { name: /^\d 60 kg \d+ 2$/ }),
  ).toHaveCount(first.sets);
  await expect(
    app.region(second.name).getByRole("row", { name: /30 kg.*Interrupted/ }),
  ).toHaveCount(1);
  await expect(
    app.region(third.name).getByRole("row", { name: /Skipped/ }),
  ).toHaveCount(third.sets);
  await expect(app.region("How it felt")).toContainText(
    "Workload about right, Good pump",
  );
});
