import { type Page } from "@playwright/test";
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan, T0 } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, UPPER } from "./support/builder";
import { expect, test } from "./support/test";

/**
 * Every way to make or change a plan, walked from where it begins to where it
 * ends: what each step is called, where Back and Cancel lead, what is asked
 * before anything is lost, and where someone is when it is done.
 */

const plan = () =>
  handPlan(
    { Upper: [["barbell-bench-press", 3]], Lower: [["back-squat", 3]] },
    { buildingPasses: 1 },
  );
/** A block with its first workouts done, or all of them. */
function trained(workouts: number): State {
  let state = fresh(plan(), T0);
  for (let i = 0; i < workouts; i++) {
    const at = T0 + i * 86_400_000;
    state = start(state, at);
    state.active!.entries[0].sets[0] = { kg: 60, reps: 8, rir: 2 };
    state = finish(state, at + 1_800_000);
  }
  return state;
}
async function open(app: App, state: State) {
  await app.open();
  await app.chooseBackup({ name: "flows.json", content: exportData(state) });
  await app.saved();
}
const log = (app: App) =>
  app.page.evaluate(
    () =>
      new Promise<State>((resolve, reject) => {
        const open = indexedDB.open("formline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const get = db
            .transaction("snapshots")
            .objectStore("snapshots")
            .get("current");
          get.onsuccess = () => resolve(get.result.state);
          get.onerror = () => reject(get.error);
          db.close();
        };
      }),
  );
/** The phone's Back, once what was closed has left the history. */
async function back(page: Page) {
  await page.waitForTimeout(100);
  await page.goBack();
}
const steps = async (app: App) => {
  await app.setup.next("Set muscle priorities");
  await app.setup.next("Plan your time");
  await app.setup.next("Equipment and effort");
};
const replacing = (app: App) => app.sheet("Replace your plan?");
const asks = "How do you want to start your new plan?";

test("Edit plan leads back to Plan, and each fact to its step and back", async ({
  app,
}) => {
  await open(app, trained(1));
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  for (const [fact, title] of [
    [/^Edit goal/, "Choose your goal"],
    [/^Edit time/, "Plan your time"],
    [/^Edit equipment/, "Equipment and effort"],
  ] as const) {
    for (const phone of [false, true]) {
      await app.button(fact).click();
      await expect(app.heading(title)).toBeVisible();
      await expect(
        app.page.getByText("Your plan changes only when you save it."),
      ).toBeVisible();
      if (phone) await back(app.page);
      else await app.button("Edit plan").click();
      await expect(app.button("Save changes")).toBeVisible();
    }
  }
  // Nothing was changed, so nothing is asked.
  await app.button("Plan").click();
  await expect(app.button("Edit plan and goals")).toBeVisible();
  await expect(app.page).toHaveURL(/#\/plan$/);
});

test("goals that the plan does not follow yet are never saved over or lost in silence", async ({
  app,
}) => {
  const { page, setup } = app;
  await open(app, trained(1));
  const before = await log(app);
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  await app.button(/^Edit goal/).click();
  await setup.choose("Goal", "Maintain");
  await app.button("Edit plan").click();
  const waits = page.getByText(
    "This plan doesn’t follow your new choices yet.",
  );
  await expect(waits).toBeInViewport({ ratio: 1 });
  await expect(app.button("Save changes")).toHaveCount(0);

  // Leaving asks, by the button and by the phone.
  const lost = app.sheet("Discard your changes?");
  await app.button("Plan").click();
  await lost.getByRole("button", { name: "Keep editing" }).click();
  await back(page);
  await lost.getByRole("button", { name: "Keep editing" }).click();

  await app.button("Undo choices").click();
  await expect(waits).toHaveCount(0);
  await expect(app.button("Save changes")).toBeVisible();
  await app.button(/^Edit goal/).click();
  await expect(page.getByRole("radio", { name: /^Balanced/ })).toBeChecked();
  await setup.choose("Goal", "Maintain");
  await app.button("Edit plan").click();
  await app.button("Update plan").click();
  await app.button("Keep my workouts").click();
  await expect(app.button("Edit goal: Maintain")).toBeVisible();
  await app.button("Save changes").click();
  await expect(app.button("Edit plan and goals")).toBeVisible();
  await app.saved();
  const after = await log(app);
  expect(after.plan.profile.goal).toBe("maintain");
  expect(after.plan.days).toEqual(before.plan.days);
  expect(after.blockId).toBe(before.blockId);
});

test("a new suggestion in Edit plan ends in the same question as any new plan", async ({
  app,
}) => {
  const { page } = app;
  await open(app, trained(1));
  const before = await log(app);
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  await app.button(/^Edit time/).click();
  await app.setup.choose("Training days a week", "3");
  await app.setup.next("Equipment and effort");
  await app.button("Update plan").click();
  await app.button("Replace with a new suggestion").click();
  await expect(page.locator(".fs-nav-mid")).toHaveText("Review");
  await app.button("Plan").click();
  const discard = app.sheet("Discard this new plan?");
  await expect(discard).toContainText("Your current plan stays as it is.");
  await discard.getByRole("button", { name: "Keep reviewing" }).click();

  const [first] = await app.editor.dayNames();
  await app.button("Save plan").click();
  await expect(replacing(app)).toContainText(
    `Your next workout will be ${first}. This ends the current block. Past workouts stay in History.`,
  );
  await replacing(app).getByRole("button", { name: "Cancel" }).click();
  expect(await log(app)).toEqual(before);
  await app.setup.replace();
  await expect(app.button(`Start ${first}`)).toBeVisible();
  await app.saved();
  const after = await log(app);
  expect(after.blockId).not.toBe(before.blockId);
  expect(after.pass).toBe(1);
  expect(after.history).toEqual(before.history);
  await back(page);
  await expect(app.button("New plan")).toBeVisible();
});

test("Block complete leads to a new plan, and Cancel back to it", async ({
  app,
}) => {
  const { page } = app;
  await open(app, trained(4));
  await expect(app.heading("Block complete")).toBeVisible();
  for (const phone of [false, true]) {
    await app.button("Make a new plan instead").click();
    await expect(app.heading(asks)).toBeVisible();
    if (phone) await back(page);
    else await app.button("Cancel").click();
    await expect(app.heading("Block complete")).toBeVisible();
    await expect(page).toHaveURL(/#\/today$/);
  }
  // Edit plan names the same place on its way back.
  await app.button("Edit the plan first").click();
  await app.button("Today").click();
  await expect(app.heading("Block complete")).toBeVisible();
  // And Plan leads to what follows a finished block.
  await app.tab("Plan");
  await app.button("Block complete").click();
  await expect(app.button("Start next block")).toBeVisible();

  await app.button("Make a new plan instead").click();
  await app.setup.suggest();
  await steps(app);
  await app.setup.build();
  await app.button("Save plan").click();
  // The block is over already, so nothing ends it.
  await expect(replacing(app)).not.toContainText("ends the current block");
  await replacing(app).getByRole("button", { name: "Replace plan" }).click();
  await expect(app.button(/^Start /)).toBeVisible();
  await app.saved();
  expect((await log(app)).blockComplete).toBe(false);
});

test("a half-made plan is not lost without a question", async ({ app }) => {
  const { page, setup } = app;
  await open(app, trained(1));
  await app.tab("Plan");
  // Nothing chosen yet, so nothing to ask.
  await setup.another();
  await app.button("Cancel").click();
  await expect(app.button("New plan")).toBeVisible();

  await setup.another();
  await setup.choose("Goal", "Maintain");
  const choices = app.sheet("Discard your choices?");
  await app.button("Cancel").click();
  await expect(choices).toContainText("Your current plan stays as it is.");
  await choices.getByRole("button", { name: "Keep going" }).click();
  await back(page);
  await expect(app.heading(asks)).toBeVisible();
  await back(page);
  await choices.getByRole("button", { name: "Keep going" }).click();
  await setup.suggest();
  await expect(page.getByRole("radio", { name: /^Maintain/ })).toBeChecked();
  await steps(app);
  await setup.build();
  // Back is the step before, on screen and on the phone, plan in hand.
  await app.button("Equipment").click();
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await app.button("Back to review").first().click();
  await back(page);
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await app.button("Back to review").first().click();
  await app.button("Cancel").click();
  await app
    .sheet("Discard this new plan?")
    .getByRole("button", { name: "Discard new plan" })
    .click();
  await expect(app.button("New plan")).toBeVisible();
  await setup.another();
  await expect(page.getByRole("radio", { name: /^Balanced/ })).toBeChecked();
});

test("a split leads back to where it was opened, and Plan says it waits", async ({
  app,
}) => {
  const { page } = app;
  await open(app, trained(1));
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.open(2);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  // Week and Search are inside the builder. Back closes them like the screen.
  await builder.week.click();
  await expect(builder.save).toBeVisible();
  await back(page);
  await expect(builder.day(1)).toBeVisible();
  await builder.filter("Search").tap();
  await expect(builder.search).toBeVisible();
  await back(page);
  await expect(builder.search).toBeHidden();
  await back(page);
  await expect(app.heading(asks)).toBeVisible();

  const resume = app.button(/^Resume split · 1 of 2 days/);
  await app.button("Cancel").click();
  await expect(page).toHaveURL(/#\/plan$/);
  for (const phone of [false, true]) {
    await resume.click();
    await expect(builder.day(1)).toHaveAccessibleName(/, 1 exercise/);
    if (phone) await back(page);
    else await builder.back.click();
    await expect(app.button("New plan")).toBeVisible();
  }

  // Deleted from the week, it is gone from Plan as well.
  await resume.click();
  await builder.week.click();
  await app.button("Delete draft").click();
  const gone = app.sheet("Delete this draft?");
  await expect(gone).toContainText(
    "A split of 2 days with 1 lift. Once deleted, it can’t be brought back. Your plan and History stay.",
  );
  await gone.getByRole("button", { name: "Keep draft" }).click();
  await expect(builder.save).toBeVisible();
  await app.button("Delete draft").click();
  await gone.getByRole("button", { name: "Delete draft" }).click();
  await expect(app.button("New plan")).toBeVisible();
  await expect(resume).toHaveCount(0);
});

test("a split waits while a workout is open", async ({ app }) => {
  await open(app, trained(1));
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.open(2);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  await builder.back.click();
  await app.button("Cancel").click();
  await app.tab("Today");
  await app.button(/^Start /).click();
  await expect(app.workout.screen).toBeVisible();
  await app.button(/^Today, workout/).click();
  await app.tab("Plan");
  await expect(app.button(/^Resume split/)).toBeDisabled();
  await expect(
    app.page.getByText("Finish this workout to edit or replace your plan."),
  ).toBeVisible();
});
