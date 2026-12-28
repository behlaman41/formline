import type { App } from "./support/app";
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

test("logging still works when tab storage is blocked", async ({ app }) => {
  await app.page.addInitScript(() =>
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    }),
  );
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.workout.log(1, typed);
  await expect(app.workout.set(1)).toHaveAccessibleName(/^Set 1, logged\./);
});
