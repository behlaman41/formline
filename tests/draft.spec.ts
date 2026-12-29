import { App } from "./support/app";
import { expect, test } from "./support/test";

const typed = { kg: "62.5", reps: "9", rir: "1" } as const;

async function expectTyped({ workout }: App, n: number) {
  await expect(workout.set(n)).toHaveAccessibleName(
    new RegExp(`^Set ${n}, current\\. 62\\.5 kg × 9, 1 in reserve`),
  );
  await expect(workout.weight).toHaveValue("62.5");
  await expect(workout.reps).toHaveValue("9");
  await expect(workout.effort("1")).toHaveAttribute("aria-pressed", "true");
}

test("a typed set survives leaving and reloading without being logged", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.fill(typed);

  await app.button(/^Today, workout/).click();
  await expect(page.getByText(/^0 of \d+ sets? · Started /)).toBeVisible();
  await app.button("Resume workout").click();
  await expectTyped(app, 1);
  await app.reload();
  await expectTyped(app, 1);

  // Undoing a logged set gives back what was typed, and that survives too.
  await app.button("Log set 1").click();
  await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, logged\./);
  await app.button(/^Undo/).click();
  await app.reload();
  await expectTyped(app, 1);

  // Once logged, the entry is spent. The next set starts without an effort.
  await app.button("Log set 1").click();
  await app.reload();
  await expect(workout.set(1)).toHaveAccessibleName(
    /^Set 1, logged\. 62\.5 kg × 9, 1 in reserve/,
  );
  await expect(workout.effort("1")).toHaveAttribute("aria-pressed", "false");

  // An unsaved correction to a logged set is still dropped.
  await workout.set(1).click();
  await workout.fill({ kg: "100" });
  await expect(page.getByText("Unsaved edit")).toBeVisible();
  await app.reload();
  await workout.set(1).click();
  await expect(workout.weight).toHaveValue("62.5");
});

test("a discarded workout takes its typed entries with it", async ({ app }) => {
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.workout.fill(typed);
  await app.button(/^Today, workout/).click();
  await app.button("Discard workout").click();
  await app
    .sheet("Discard this workout?")
    .getByRole("button", { name: "Discard workout" })
    .click();
  await app.start(day.name);
  await expect(app.workout.weight).toHaveValue("");
  await expect(app.workout.effort("1")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

/** The phone closes the app, and someone opens it again later. */
async function reopened(app: App) {
  await app.saved();
  const { origin } = new URL(app.page.url());
  const context = app.page.context();
  await app.page.close();
  const again = new App(await context.newPage(), `${origin}/`);
  await again.page.goto(`${origin}/#/workout`);
  return again;
}
const stored = (app: App) =>
  app.page.evaluate(() => localStorage.getItem("formline-workout-draft"));

test("a typed set is still there after the phone closes the app", async ({
  app,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  // Typed for a set further on, which is the one that is chosen again later.
  await app.workout.set(2).click();
  await app.workout.fill(typed);
  let now = await reopened(app);
  await expect(now.workout.set(1)).toHaveAccessibleName(
    /^Set 1, current\. Add weight/,
  );
  await expect(now.workout.set(2)).toHaveAccessibleName(
    /^Set 2, planned\. 62\.5 kg × 9/,
  );
  await now.workout.set(2).click();
  await expectTyped(now, 2);
  // It never leaves the device.
  await now.button(/^Today, workout/).click();
  const { data } = await now.exportBackup();
  expect(JSON.stringify(data)).not.toContain("62.5");

  // Logging it uses it up, for good.
  await now.page.goto(now.page.url().replace(/#.*/, "#/workout"));
  await now.workout.set(2).click();
  await now.button("Log set 2").click();
  await expect(now.workout.set(2)).toHaveAccessibleName(/^Set 2, logged\./);
  expect(await stored(now)).toBeNull();
  now = await reopened(now);
  await expect(now.workout.set(1)).toHaveAccessibleName(
    /^Set 1, current\. Add weight/,
  );
  await expect(now.workout.set(3)).toHaveAccessibleName(
    /^Set 3, planned\. 62\.5 kg × (?!9)/,
  );
  await expect(now.workout.effort("1")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("a discard takes what was typed, and its undo gives it back", async ({
  app,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.workout.fill(typed);
  const discard = async (now: App) => {
    await now.button(/^Today, workout/).click();
    await now.button("Discard workout").click();
    await now
      .sheet("Discard this workout?")
      .getByRole("button", { name: "Discard workout" })
      .click();
    await expect(now.button(`Start ${day.name}`)).toBeVisible();
  };
  await discard(app);
  expect(await stored(app)).toBeNull();
  await app.button("Undo").click();
  await app.button("Resume workout").click();
  await expectTyped(app, 1);

  await discard(app);
  const now = await reopened(app);
  await now.start(day.name);
  await expect(now.workout.weight).toHaveValue("");
  await expect(now.workout.reps).not.toHaveValue("9");
});

test("two windows on one workout leave each other's entries alone", async ({
  app,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.saved();
  const { origin } = new URL(app.page.url());
  const other = new App(await app.page.context().newPage(), `${origin}/`);
  await other.page.goto(`${origin}/#/workout`);
  await other.workout.set(2).click();
  await other.workout.fill({ kg: "70", reps: "5" });
  await app.workout.fill(typed);
  // Neither changes under the other's hands, and neither keeps writing.
  await expect(other.workout.weight).toHaveValue("70");
  const writes = () =>
    [app, other].map(({ page }) =>
      page.evaluate(
        () =>
          new Promise<number>((done) => {
            let count = 0;
            addEventListener("storage", () => count++);
            setTimeout(() => done(count), 600);
          }),
      ),
    );
  expect(await Promise.all(writes())).toEqual([0, 0]);
  await other.page.close();
  await app.reload();
  await expectTyped(app, 1);
  await app.workout.set(2).click();
  await expect(app.workout.weight).toHaveValue("70");
  await expect(app.workout.reps).toHaveValue("5");
});

test("logging still works when storage is blocked", async ({ app }) => {
  await app.page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException("Blocked", "SecurityError");
        },
      });
  });
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.workout.log(1, typed);
  await expect(app.workout.set(1)).toHaveAccessibleName(/^Set 1, logged\./);
});
