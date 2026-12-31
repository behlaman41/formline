import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan, T0 } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

/** Which weeks a block has, on Plan and on Today, once its deload is ended. */

/** A block of one building week and a deload, with its first workouts done. */
function trained(workouts: number): State {
  let state = fresh(
    handPlan(
      { Upper: [["barbell-bench-press", 3]], Lower: [["back-squat", 3]] },
      { buildingPasses: 1 },
    ),
    T0,
  );
  for (let i = 0; i < workouts; i++) {
    const at = T0 + i * 86_400_000;
    state = start(state, at);
    state.active!.entries[0].sets[0] = { kg: 60, reps: 8, rir: 2 };
    state = finish(state, at + 1_800_000);
  }
  return state;
}
const file = (state: State) => ({
  name: "review.json",
  content: exportData(state),
});
async function open(app: App, state: State) {
  await app.open();
  await app.chooseBackup(file(state));
  await app.saved();
}
test("a deload that was trained in stays a week of the block when it is ended early", async ({
  app,
}) => {
  const { page } = app;
  await open(app, trained(3));
  await app.tab("Plan");
  const block = app.region("Block");
  const weeks = block.getByRole("listitem");
  await expect(block.getByRole("heading")).toHaveText("2-week block · Week 2");
  const end = async () => {
    await app.button(/^Deload timing/).click();
    await app
      .sheet("Deload timing")
      .getByRole("button", { name: /^End the block now/ })
      .click();
  };
  await end();
  await expect(block.getByRole("heading")).toHaveText("2-week block");
  await expect(weeks).toHaveCount(2);
  await expect(
    block.getByText("Deload (lighter week) ended early"),
  ).toBeVisible();
  // Undo opens the week again.
  await block.getByRole("button", { name: "Undo" }).click();
  await expect(block.getByRole("heading")).toHaveText("2-week block · Week 2");
  await expect(
    block.getByText("Deload (lighter week) ended early"),
  ).toHaveCount(0);
  await end();
  await app.tab("Today");
  await expect(
    page.getByText(/^1 week and a deload \(lighter week\), ended early · .+ to .+$/),
  ).toBeVisible();
});

test("a deload that never began is no week of the block, on Plan or on Today", async ({
  app,
}) => {
  await open(app, trained(2));
  await app.tab("Plan");
  const block = app.region("Block");
  await app.button(/^Deload timing/).click();
  await app
    .sheet("Deload timing")
    .getByRole("button", { name: /^End the block now/ })
    .click();
  await expect(block.getByRole("heading")).toHaveText("1-week block");
  await expect(
    block.getByText("Deload (lighter week) ended early"),
  ).toHaveCount(0);
  await app.tab("Today");
  await expect(app.page.getByText(/^1 week · .+ to .+$/)).toBeVisible();
});
