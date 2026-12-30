import { App } from "./support/app";
import { expect, test } from "./support/test";

test("restoring from a stale setup window cannot replace a newer workout", async ({
  app,
  context,
  server,
}) => {
  const stale = new App(await context.newPage(), server.url);
  await stale.open();
  await expect(stale.heading("How do you want to start?")).toBeVisible();
  const [day] = await app.setup.shortPlan(1);
  const backup = await app.exportBackup();
  await app.tab("Today");
  await app.start(day.name);
  await app.workout.log(1, { kg: "60", reps: "10", rir: "2" });
  await app.saved();

  await stale.chooseBackup(backup.path);
  await expect(stale.page.getByRole("alert")).toContainText("another window");
  await expect(stale.toast("Backup restored")).toBeHidden();
  await app.reload();
  await expect(app.workout.set(1)).toHaveAccessibleName(/60 kg × 10/);
});

test("a temporary read failure allows retry, not replacing an unseen workout", async ({
  app,
  context,
  server,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.workout.log(1, { kg: "55", reps: "10", rir: "2" });
  await app.saved();

  const other = new App(await context.newPage(), server.url);
  await other.page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = () => {
      IDBFactory.prototype.open = open;
      throw new DOMException("Temporary storage failure", "UnknownError");
    };
  });
  await other.open();
  await expect(other.heading("Your data didn’t open")).toBeVisible();
  await expect(other.button("Restore a backup")).toHaveCount(0);
  await expect(other.button("Start with a new plan")).toHaveCount(0);
  await other.button("Try again").click();
  await expect(other.workout.set(1)).toHaveAccessibleName(/55 kg × 10/);
});

test("a stale workout is never described as saved on Today", async ({
  app,
  context,
  server,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.saved();
  const stale = new App(await context.newPage(), server.url);
  await stale.page.setViewportSize({ width: 320, height: 568 });
  await stale.open();
  await expect(stale.workout.screen).toBeVisible();
  await app.workout.log(1, { kg: "60", reps: "10", rir: "2" });
  await app.saved();
  await stale.workout.log(1, { kg: "50", reps: "8", rir: "2" });
  await expect(stale.page.getByRole("alert")).toContainText("another window");
  await stale.button(/^Today, workout/).click();
  await expect(stale.button("Resume workout")).toBeVisible();
  await expect(stale.page.getByText(/Your workout is saved/)).toHaveCount(0);
  await expect(stale.page.getByRole("alert")).toContainText("Not saved");
  await expect(stale.button("Resume workout")).toBeInViewport({ ratio: 1 });
  await expect(
    stale.page.getByRole("navigation", { name: "Main" }),
  ).toBeInViewport({ ratio: 1 });
});
