import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { LoggedSet, State } from "../src/model";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

/* From one screen of training to the next: a workout that is left and found
   again, one that ends without a set, one that is corrected afterwards. */

const HOUR = 3_600_000;
const set = (kg: number): LoggedSet => ({ kg, reps: 8, rir: 2 });

/** Upper is done, two days ago unless said otherwise. Lower is next. */
function week(ago = 48 * HOUR): State {
  const state = start(
    fresh(
      handPlan(
        {
          Upper: [
            ["barbell-bench-press", 2],
            ["barbell-row", 2],
          ],
          Lower: [
            ["back-squat", 2],
            ["romanian-deadlift", 1],
          ],
          Arms: [["barbell-row", 2]],
        },
        { buildingPasses: 3 },
      ),
      1000,
    ),
    Date.now() - ago,
  );
  for (const entry of state.active!.entries)
    entry.sets = entry.sets.map(() => set(60));
  return finish(state, Date.now() - ago + 40 * 60_000);
}
/** Lower is open, with one set logged. */
function open(ago = HOUR): State {
  const state = start(week(), Date.now() - ago);
  state.active!.entries[0].sets[0] = set(80);
  return state;
}
async function load(app: App, state: State) {
  await app.open();
  await app.chooseBackup({ name: "log.json", content: exportData(state) });
  await app.saved();
}
const saved = async (app: App) =>
  (await app.exportBackup()).data.state as unknown as State;
const strip = (app: App) => app.button(/^Day Lower In progress/);

test("an open workout is in sight on every tab, and Back returns to the one it was resumed from", async ({
  app,
}) => {
  const { page, workout } = app;
  await load(app, open());
  await expect(workout.screen).toBeVisible();
  await app.button("Today, workout stays open").click();
  // Today has its own way back into it.
  await expect(app.button("Resume workout")).toBeVisible();
  await expect(strip(app)).toHaveCount(0);

  for (const tab of ["History", "Plan", "Settings"] as const) {
    await app.tab(tab);
    await expect(strip(app)).toContainText("1 of 3 sets");
    await strip(app).click();
    await expect(workout.screen).toBeVisible();
    // On screen and in the browser, Back is the same place.
    await app.button(`${tab}, workout stays open`).click();
    await expect(strip(app)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#/${tab.toLowerCase()}$`));
    await strip(app).click();
    await expect(workout.screen).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`#/${tab.toLowerCase()}$`));
  }

  await app.tab("History");
  await app.button(/Day Upper/).click();
  await expect(app.heading("Day Upper")).toBeVisible();
  await strip(app).click();
  await app.button("Back, workout stays open").click();
  await expect(app.heading("Day Upper")).toBeVisible();
});

for (const width of [390, 1000])
  test(`the address of a deleted workout shows Today with one way to resume at ${width}`, async ({
    app,
  }) => {
    const { page, workout } = app;
    await page.setViewportSize({ width, height: 844 });
    await load(app, week());
    await app.tab("History");
    await app.button(/Day Upper/).click();
    await expect(app.heading("Day Upper")).toBeVisible();
    await app.tab("Today");
    await app.start("Day Lower");
    await expect(workout.screen).toBeVisible();
    await app.button("Today, workout stays open").click();
    await app.tab("History");
    await expect(strip(app)).toBeVisible();
    await app.button(/Day Upper/).click();
    await app.button("Edit").click();
    await app.button("Delete workout").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete workout" })
      .click();
    await expect(page).toHaveURL(/#\/history$/);

    // Back leads past everything that was open, also what is gone by now.
    const gone = /#\/session\//;
    for (let i = 0; i < 6 && !gone.test(page.url()); i++) {
      const from = page.url();
      await page.goBack();
      await expect.poll(() => page.url()).not.toBe(from);
    }
    await expect(page).toHaveURL(gone);
    await expect(app.button("Resume workout")).toBeVisible();
    await expect(strip(app)).toHaveCount(0);
    await app.tab("Plan");
    await expect(strip(app)).toHaveCount(1);
  });

test("a workout left open since yesterday waits on Today", async ({ app }) => {
  const { page, workout } = app;
  await load(app, open(24 * HOUR));
  await expect(workout.screen).toBeVisible();
  await app.button(/^Exercise|^Day Lower, week 1/).click();
  await expect(app.sheet("Exercises")).toContainText("Started yesterday.");
  await page.keyboard.press("Escape");
  // Where someone reloads it, it stays.
  await app.reload();
  await expect(workout.screen).toBeVisible();
  // Opened anew the next day, the app offers both ways on.
  await page.goto("about:blank");
  await page.goto(app.url);
  await expect(app.heading("Day Lower")).toBeVisible();
  await expect(page.getByText("Started yesterday")).toBeVisible();
  await expect(app.button("Resume workout")).toBeVisible();
  await expect(app.button("Discard workout")).toBeVisible();
});

test("a workout of an hour ago opens where it was", async ({ app }) => {
  const { page, workout } = app;
  await load(app, open());
  await expect(workout.screen).toBeVisible();
  await app.saved();
  await page.goto("about:blank");
  await page.goto(app.url);
  await expect(workout.screen).toBeVisible();
});

test("Save for later lands on Today, wherever the workout was opened", async ({
  app,
}) => {
  const { workout } = app;
  await load(app, open());
  await app.button("Today, workout stays open").click();
  await app.tab("Plan");
  await strip(app).click();
  await app.button("Finish").click();
  const sheet = app.sheet("Finish early?");
  await expect(sheet).toContainText("It stays open on Today, as it is now.");
  await sheet.getByRole("button", { name: "Save for later" }).click();
  await expect(app.button("Resume workout")).toBeVisible();
  await expect(app.heading("Day Lower")).toBeVisible();
  await app.button("Resume workout").click();
  await expect(workout.set(1)).toHaveAccessibleName(/logged/);
});

test("Finish with nothing logged offers to discard or to skip, and says what each does", async ({
  app,
}) => {
  const { page, workout } = app;
  await load(app, week());
  await app.start("Day Lower");
  await app.button("Finish").click();
  const sheet = app.sheet("Nothing logged yet");
  await expect(sheet).toContainText("Discard it and Day Lower stays next.");
  await sheet.getByRole("button", { name: "Keep training" }).click();
  await expect(sheet).toBeHidden();
  await expect(workout.screen).toBeVisible();

  // Discarded, it leaves no trace, and can come back.
  await app.button("Finish").click();
  await sheet.getByRole("button", { name: "Discard workout" }).click();
  await expect(app.button("Start Day Lower")).toBeVisible();
  await expect(page.getByText("Workout discarded")).toBeVisible();
  await app.button("Undo").click();
  await expect(app.button("Resume workout")).toBeVisible();
  await app.button("Resume workout").click();

  // Skipped, it is called that everywhere.
  await app.button("Finish").click();
  await sheet.getByRole("button", { name: "Skip this workout" }).click();
  await expect(app.heading("Day Lower skipped")).toBeVisible();
  await expect(app.region("Best sets")).toHaveCount(0);
  await app.button("Done").click();
  await expect(app.heading("Day Arms")).toBeVisible();
  await app.button("Day Lower · Skipped today").click();
  await expect(app.heading("Day Lower")).toBeVisible();
  await expect(page.locator(".fl-meta")).toContainText("Skipped");
  await app.button("Today").click();
  await app.tab("History");
  await expect(app.button(/Day Lower.*Week 1 · Skipped/s)).toBeVisible();
});

test("what was done today shows on Today, and leads to its log and back", async ({
  app,
}) => {
  await load(app, week(0));
  const done = app.button("Day Upper · Done today");
  await done.click();
  await expect(app.heading("Day Upper")).toBeVisible();
  await app.button("Today").click();
  await expect(done).toBeVisible();
  await expect(app.button("Start Day Lower")).toBeVisible();
});

test("a caution’s “Swap or skip” opens a sheet of that name", async ({
  app,
}) => {
  const state = start(week(), Date.now());
  state.active!.entries[0].target.reason =
    "You reported discomfort last time. Keep it light.";
  await load(app, state);
  await app.button("Swap or skip").click();
  await expect(app.sheet("Swap or skip")).toBeVisible();
  await app.page.keyboard.press("Escape");
  await app.button("Set options").click();
  await expect(app.sheet("Set 1 options")).toBeVisible();
});

test("a swap on Today is for this workout unless every workout is chosen", async ({
  app,
}) => {
  const { page, workout } = app;
  const state = week();
  await load(app, state);
  const row = page.locator(".td-lineup summary", { hasText: "Back Squat" });
  await row.click();
  await app.button("Swap Back Squat").click();
  const sheet = app.sheet("Swap Back Squat");
  const scope = (name: string) => sheet.getByRole("radio", { name });
  await expect(scope("This workout")).toBeChecked();
  await expect(sheet).toContainText(
    "Starts Day Lower now, with this swap. Your plan stays the same.",
  );
  await expect(sheet.getByRole("switch")).toHaveCount(0);

  // The other scope says so, and leaves future plans alone until asked.
  await scope("Every workout").check();
  await expect(sheet).toContainText("Changes Day Lower from now on.");
  await expect(
    sheet.getByRole("switch", { name: "Avoid Back Squat in future plans" }),
  ).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(app.button("Start Day Lower")).toBeVisible();

  await app.button("Swap Back Squat").click();
  await sheet.getByRole("button", { name: /^Start with Front Squat/ }).click();
  await expect(workout.screen).toBeVisible();
  await expect(app.heading("Front Squat")).toBeVisible();
  await expect(page.getByText("Swapped for this workout")).toBeVisible();
  // Back is Today, with nothing of the sheet in between.
  await page.goBack();
  await expect(app.button("Resume workout")).toBeVisible();
  const now = await saved(app);
  expect(now.plan).toEqual(state.plan);
  expect(now.active!.entries[0].slot.exerciseId).toBe("front-squat");
});

test("a past workout is corrected set by set, and the next target follows", async ({
  app,
}) => {
  const { page } = app;
  await load(app, week());
  await app.tab("History");
  await app.button(/Day Upper/).click();
  await app.button("Edit").click();
  await expect(page.getByText(/next targets and trends follow/)).toBeVisible();
  const bench = app.region("Barbell Bench Press");
  await bench.getByRole("button", { name: /^Edit set 1/ }).click();
  const sheet = app.sheet("Edit set 1");
  await expect(sheet).toContainText("Barbell Bench Press");

  // Closing it changes nothing.
  await sheet.getByRole("textbox", { name: "Weight" }).fill("6");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(
    bench.getByRole("button", { name: /^Edit set 1/ }),
  ).toContainText("60 kg × 8");

  await bench.getByRole("button", { name: /^Edit set 1/ }).click();
  await sheet.getByRole("textbox", { name: "Weight" }).fill("");
  await sheet.getByRole("button", { name: "Save set 1" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Enter a weight");
  await sheet.getByRole("textbox", { name: "Weight" }).fill("50");
  await sheet.getByRole("button", { name: "Save set 1" }).click();
  await expect(sheet).toBeHidden();
  await expect(bench).toContainText("Set 1 saved");
  await expect(
    bench.getByRole("button", { name: /^Edit set 1/ }),
  ).toContainText("50 kg × 8");
  await app.button("Undo").click();
  await expect(
    bench.getByRole("button", { name: /^Edit set 1/ }),
  ).toContainText("60 kg × 8");

  await bench.getByRole("button", { name: /^Edit set 2/ }).click();
  await app
    .sheet("Edit set 2")
    .getByRole("button", { name: "Mark as skipped" })
    .click();
  await app.button("Done").click();
  await expect(bench.getByRole("table")).toContainText("Skipped");
  await app.button("History").click();
  await expect(app.button(/Day Upper/)).toContainText("3 of 4 sets");
  const now = await saved(app);
  expect(now.history[0].entries[0].sets).toEqual([set(60), "skip"]);
});

test("deleting a workout says what goes and what follows, and can be undone", async ({
  app,
}) => {
  const { page } = app;
  const state = week();
  await load(app, state);
  await app.tab("History");
  await app.button(/Day Upper/).click();
  await expect(app.button("Delete workout")).toHaveCount(0);
  await app.button("Edit").click();
  await app.button("Delete workout").click();
  const question = app.sheet("Delete this workout?");
  await expect(question).toContainText("The 4 sets you logged on");
  await expect(question).toContainText("next targets are worked out without");
  await expect(question).toContainText("then to do again this week");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(app.heading("Day Upper")).toBeVisible();
  await app.button("Delete workout").click();
  await question.getByRole("button", { name: "Delete workout" }).click();
  await expect(app.heading("History")).toBeVisible();
  await expect(app.heading("No workouts yet")).toHaveCount(0);
  await expect(page.getByText("No workouts yet")).toBeVisible();
  await expect(page.getByText("Workout deleted")).toBeVisible();
  await app.button("Undo").click();
  await expect(app.button(/Day Upper/)).toBeVisible();
  expect(await saved(app)).toEqual(state);

  // Straight after a workout, its summary goes with it.
  await app.tab("Today");
  await app.start("Day Lower");
  await app.workout.log(1, { kg: "80", reps: "8" });
  await app.button("Finish").click();
  await app.button(/^Finish and skip/).click();
  await app.button("See every set").click();
  await app.button("Edit").click();
  await app.button("Delete workout").click();
  await question.getByRole("button", { name: "Delete workout" }).click();
  await expect(app.heading("History")).toBeVisible();
  await expect(app.button(/Day Lower/)).toHaveCount(0);
  await app.tab("Today");
  await expect(app.heading("Day Arms")).toBeVisible();
  const now = await saved(app);
  expect(now.doneDayIds).toEqual(state.doneDayIds);
});
