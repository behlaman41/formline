import { expect, test } from "./support/test";

test("specialization builds a focused week, restores the grouped order and keeps the saved plan compact", async ({
  app,
}, info) => {
  const { page, setup, editor } = app;
  await app.open();
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await setup.next("Specialize");
  await setup.choose("Side delts priority", "Focus");
  await setup.choose("Calves priority", "Focus");
  await setup.next("Plan your time");
  await expect(
    page.getByRole("radio", { name: "Focused", exact: true }),
  ).toBeChecked();
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  await setup.next("Equipment and effort");
  await setup.build();
  await page.screenshot({ path: info.outputPath("preview.png") });
  const days = await editor.read();
  expect(days).toHaveLength(4);
  const [push] = days;
  expect(push.name).toBe("Push");
  expect(push.lifts.map((x) => x.muscle)).toEqual([
    "Chest",
    "Chest",
    "Chest",
    "Triceps",
    "Side delts",
  ]);
  expect(push.lifts[0].name).toMatch(/Incline/);
  for (const day of days) {
    for (const movement of [/Lateral Raise/, /Calf Raise/, /Curl/]) {
      const same = day.lifts.filter(
        (l) => l.muscle !== "Hamstrings" && movement.test(l.name),
      );
      // A second one is only for more than the six sets one lift may hold.
      if (same.length > 1)
        expect(same.reduce((n, l) => n + l.sets, 0)).toBeGreaterThan(6);
    }
  }
  const sheet = await editor.openDay(push.name);
  const reset = sheet.dialog.getByRole("button", {
    name: "Use suggested order",
  });
  await expect(reset).toBeHidden();
  const raise = push.lifts.at(-1)!.name;
  await sheet.dialog.getByRole("button", { name: "Reorder" }).click();
  await sheet.dialog
    .getByRole("button", { name: "Move " + raise + " up", exact: true })
    .click();
  await sheet.dialog.getByRole("button", { name: "Done reordering" }).click();
  await reset.click();
  expect(await sheet.lifts()).toEqual(push.lifts);
  await sheet.done();
  await app.button("Accept plan").click();
  await app.tab("Plan");
  const workouts = app.region("Workouts");
  await expect(workouts.getByRole("button", { expanded: true })).toHaveCount(1);
  await expect(workouts.getByRole("button", { expanded: false })).toHaveCount(
    3,
  );
  await page.screenshot({ path: info.outputPath("saved.png") });
  await page.reload();
  const saved = await app.savedPlan();
  expect(saved.days).toEqual(days.map((x) => x.name));
  expect(saved.lifts.length).toBe(days.flatMap((d) => d.lifts).length);
});

for (const reuse of [false, true]) {
  test(`a replacement plan ${reuse ? "uses" : "does not use"} old starting weights after reopening`, async ({
    app,
  }) => {
    const { setup, page } = app;
    const [first] = await setup.shortPlan(1);
    await app.start(first.name);
    await app.workout.logAll(first.lifts[0], { kg: "60", rir: "2" });
    await app.workout.finish();
    await app.tab("Plan");
    await app.button("New plan").click();
    await app
      .sheet("Build a new plan?")
      .getByRole("button", { name: "Build a new plan" })
      .click();
    if (reuse) await setup.choose("Starting weights", "Use past lifts");
    await setup.next("Set muscle priorities");
    await setup.next("Plan your time");
    await setup.choose("Training days a week", "2");
    await setup.next("Equipment and effort");
    await setup.toggleEquipment("Bodyweight", false);
    await setup.build();
    await app.button("Accept plan").click();
    await app.expectNotice(
      "New plan started. Your history is still here.",
      app.button(/^Start /),
    );
    await app.saved();
    await page.reload();
    const target = app
      .region("Targets")
      .getByRole("group")
      .filter({ hasText: first.lifts[0].name })
      .first()
      .locator("summary");
    await expect(target).toBeVisible();
    if (reuse) await expect(target).toContainText("60 kg");
    else await expect(target).not.toContainText("kg");
    await app.tab("History");
    await expect(page.getByText("1 workout", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: new RegExp(first.name) }),
    ).toBeVisible();
  });
}
