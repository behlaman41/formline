import { expect, test } from "./support/test";

test("a focused week survives an offline substitution and returns to the planned lift", async ({
  app,
  server,
}, info) => {
  const { page, setup, editor, workout } = app;
  const capture = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath(name + ".png") });
  };
  await app.open();
  await app.readyOffline();
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await setup.next("Specialize");
  await setup.focusTile("Side delts").click();
  await setup.focusTile("Calves").click();
  await capture("priorities");
  await setup.next("Plan your time");
  await setup.choose("Workout style", "Focused");
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  await setup.next("Equipment and effort");
  await setup.build();
  await capture("review");
  const [day] = await editor.read();
  expect(day.name).toBe("Push");
  expect(day.lifts).toHaveLength(5);
  await app.button("Save plan").click();
  await expect(app.button("Start Push")).toBeVisible();
  await capture("today");
  await app.start(day.name);
  await workout.log(1, { kg: "25", reps: "8", rir: "2" });
  await expect(workout.set(1)).toHaveAccessibleName(/logged/);
  await expect(workout.set(2)).toBeInViewport({ ratio: 1 });
  await expect(app.button("Log set 2")).toBeInViewport({ ratio: 1 });
  for (const option of ["0", "1", "2", "3", "4+", "Not sure"] as const) {
    const box = await workout.effort(option).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  await capture("workout");
  await app.button("Set options").click();
  await expect(app.button(/^Swap exercise/)).toHaveCount(0);
  await app.button("Close").click();
  await workout.weight.fill("27.5");
  await app.button("Next exercise").click();
  const second = day.lifts[1].name;
  await expect(app.heading(second)).toBeVisible();
  await workout.weight.fill("62.5");
  await app.button("Set options").click();
  await app.button(/^Swap exercise/).click();
  const sheet = app.sheet(`Swap ${second}`);
  await expect(
    sheet.getByRole("radio", { name: "This workout" }),
  ).toBeChecked();
  const replacement = sheet.getByRole("button", { name: /^Use / }).first();
  const name = (await replacement.locator(".swap-choice-name").textContent())!;
  await capture("swap");
  await replacement.click();
  await expect(app.heading(name)).toBeVisible();
  await expect(workout.weight).toHaveValue("");
  await server.stop();
  await expect(fetch(server.url)).rejects.toThrow();
  await app.reload();
  await expect(app.heading(name)).toBeVisible();
  await expect(page.getByText("Swapped for this workout")).toBeVisible();
  await app.button(/Show all exercises$/).click();
  await app.button(new RegExp(`^Swap ${name}`)).click();
  await app
    .sheet(`Swap ${name}`)
    .getByRole("button", { name: /Restore/ })
    .click();
  await expect(app.heading(second)).toBeVisible();
  await app.button("Previous exercise").click();
  await workout.set(2).click();
  await expect(workout.weight).toHaveValue("27.5");
  await expect(workout.set(1)).toHaveAccessibleName(/logged.*25 kg/);
  for (let i = 2; i <= day.lifts[0].sets; i++)
    await workout.log(i, { rir: "2" });
  for (const lift of day.lifts.slice(1)) {
    await workout.nextExercise();
    await workout.logAll(lift, { kg: "20", rir: "2" });
  }
  await workout.finish();
  await expect(workout.summary(day.name)).toBeVisible();
  await capture("summary");
  await app.button("Done").click();
  const { data } = await app.exportBackup();
  expect(data.state.history).toHaveLength(1);
  expect(data.state.active).toBeNull();
});

test("a bodyweight substitution keeps added kilos separate from the planned lift", async ({
  app,
}, info) => {
  const { setup, workout, page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  await app.open();
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await setup.next("Specialize");
  await setup.focusTile("Side delts").click();
  await setup.focusTile("Calves").click();
  await setup.next("Plan your time");
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  await setup.next("Equipment and effort");
  await setup.build();
  await app.button("Save plan").click();
  await app.start("Push");
  // Beside the number, and again where the set is committed once it has one.
  const each = page.getByText("kg each", { exact: true });
  await expect(each).toHaveCount(1);
  await workout.fill({ kg: "20" });
  await expect(each).toHaveCount(2);
  await workout.fill({ kg: "" });
  await expect(each).toHaveCount(1);
  await app.button("Set options").click();
  await app.button(/^Swap exercise/).click();
  await app
    .sheet(/^Swap /)
    .getByRole("button", { name: /^Use Push-Up/ })
    .click();
  await expect(app.heading("Push-Up")).toBeVisible();
  await expect(workout.weight).toHaveValue("0");
  await expect(workout.set(1)).toHaveAccessibleName(/current\. BW × 8/);
  await workout.log(1, { rir: "2" });
  await workout.fill({ kg: "2.5", reps: "10", rir: "1" });
  await expect(workout.set(2)).toHaveAccessibleName(/BW\+2.5 kg × 10/);
  await expect(workout.set(2)).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("bodyweight.png") });
  await app.button("Log set 2").click();
  await app.reload();
  await expect(workout.set(1)).toHaveAccessibleName(/logged\. BW × 8/);
  await expect(workout.set(2)).toHaveAccessibleName(/logged\. BW\+2.5 kg × 10/);
  await app.button(/^Today, workout/).click();
  await expect(app.region("Targets")).toContainText("Push-Up");
  const { data } = await app.exportBackup();
  expect(data.state.active).toMatchObject({
    entries: expect.arrayContaining([
      expect.objectContaining({
        slot: expect.objectContaining({ exerciseId: "push-up" }),
      }),
    ]),
  });
  expect(JSON.stringify(data.state.plan)).not.toContain('"push-up"');
});
