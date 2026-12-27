import { App } from "./support/app";
import { expect, test } from "./support/test";

test("a workout survives losing the network, reloads and a closed app", async ({
  app,
  context,
  server,
}) => {
  const { setup, workout } = app;
  const [day, nextDay] = await setup.shortPlan(1);
  const [lift] = day.lifts;
  expect(lift.sets).toBeGreaterThanOrEqual(3);
  await app.readyOffline();
  await server.stop();
  await expect(fetch(server.url)).rejects.toThrow();
  await app.reload();
  await app.tab("Settings");
  await expect(app.page.getByText(/Offline mode is active/)).toBeVisible();
  await app.tab("Today");
  await app.start(day.name);
  const target = app.page.getByText(/^Target /);
  const planned = await target.innerText();
  await workout.log(1, { kg: "70", reps: "12", rir: "3" });

  await workout.log(2, { kg: "72.5", reps: "11", rir: "2" });
  await app.reload();
  await expect(workout.set(1)).toHaveAccessibleName(
    /^Set 1, logged\. 70 kg × 12, 3 in reserve/,
  );
  await expect(workout.set(2)).toHaveAccessibleName(
    /^Set 2, logged\. 72\.5 kg × 11, 2 in reserve/,
  );
  await expect(workout.set(3)).toHaveAccessibleName(/^Set 3, current/);
  await expect(app.page.getByRole("timer")).toHaveText(/^(2:00|1:\d\d)$/);
  // What was planned is untouched by what was done. AC-006.
  await expect(target).toHaveText(planned);

  // Closing the app and opening it again, still offline.
  await app.saved();
  await app.page.close();
  const later = new App(await context.newPage(), server.url);
  await later.open();
  await expect(later.workout.set(2)).toHaveAccessibleName(/72\.5 kg × 11/);
  for (let n = 3; n <= lift.sets; n++)
    await later.workout.log(n, { reps: "11", rir: "2" });
  await later.workout.finish();
  await expect(later.workout.summary(day.name)).toBeVisible();
  await later.reload();
  await later.button("Done").click();
  await expect(later.button(`Start ${nextDay.name}`)).toBeVisible();

  await server.start();
  await later.reload();
  await later.tab("History");
  await expect(
    later.button(
      new RegExp(`${day.name} Week 1, ${lift.sets} of ${lift.sets} sets`),
    ),
  ).toBeVisible();
});

test.describe("when service workers are disabled", () => {
  test.use({ serviceWorkers: "block" });
  test("installation instructions never promise offline readiness", async ({
    app,
  }) => {
    await app.setup.shortPlan(1);
    await app.tab("Settings");
    await expect(app.page.getByText(/Offline mode isn’t ready/)).toBeVisible();
    await expect(app.button("Export backup")).toBeVisible();
  });
});
