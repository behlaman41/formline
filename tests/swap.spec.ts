import { mkdir } from "node:fs/promises";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { Plan, State } from "../src/model";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const HIP = "Barbell Hip Thrust";
const BRIDGE = "Barbell Glute Bridge";

/** Week 2 of a three-week block, with hip thrusts in both workouts. */
function secondWeek(change?: (plan: Plan) => void): State {
  const plan = handPlan(
    {
      A: [
        ["leg-press", 2],
        ["hip-thrust", 2],
      ],
      B: [
        ["romanian-deadlift", 2],
        ["hip-thrust", 3],
      ],
    },
    { buildingPasses: 3 },
  );
  change?.(plan);
  let state = fresh(plan, 1000);
  for (const now of [Date.now() - 4 * 864e5, Date.now() - 2 * 864e5]) {
    state = start(state, now);
    for (const entry of state.active!.entries)
      entry.sets = entry.sets.map(() => ({ kg: 60, reps: 10, rir: 2 }));
    state = finish(state, now + 30 * 60_000);
  }
  return state;
}
async function open(app: App, state: State) {
  await app.open();
  await app.chooseBackup({ name: "week.json", content: exportData(state) });
}
const saved = async (app: App) =>
  (await app.exportBackup()).data.state as unknown as State;
const lifts = (state: State) =>
  state.plan.days.map((day) => day.slots.map((slot) => slot.exerciseId));
const block = ({
  blockId,
  pass,
  buildingPasses,
  doneDayIds,
  history,
}: State) => ({
  blockId,
  pass,
  buildingPasses,
  doneDayIds,
  history,
});

test("a swap from the Plan tab lasts, keeps the block and can be undone", async ({
  app,
}) => {
  const { page, workout } = app;
  const state = secondWeek();
  await open(app, state);
  await app.tab("Plan");
  const opener = app.button(`Swap ${HIP}`);
  await opener.click();
  const sheet = app.sheet(`Swap ${HIP}`);
  await expect(sheet).toContainText("Changes Day A and Day B from now on.");
  // Without an open workout there is nothing for "today" to mean.
  await expect(
    sheet.getByRole("radiogroup", { name: "What the swap changes" }),
  ).toHaveCount(0);
  await expect(sheet.getByRole("heading", { level: 3 })).toHaveText([
    "Closest matches",
    "Same muscle, different movement",
  ]);
  await expect(
    sheet.getByRole("button", { name: /^Use / }).first(),
  ).toHaveAccessibleName(`Use ${BRIDGE} Barbell`);
  // What is seen starts with the lift and ends with the action.
  await expect(sheet.locator(".swap-choices > button").first()).toHaveText(
    new RegExp(`^${BRIDGE}.*Use$`),
  );
  await expect(
    sheet.getByRole("switch", {
      name: `Avoid ${HIP} in future plans`,
    }),
  ).not.toBeChecked();
  await expect(sheet).toContainText("Only want this once? Swap it on Today.");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();

  const use = sheet.getByRole("button", { name: new RegExp(`^Use ${BRIDGE}`) });
  await opener.press("Enter");
  await use.click();
  // Said under the lift it is about. Nothing floats over the screen.
  const said = page.locator(".pl-day-body li", { hasText: BRIDGE });
  await expect(said.getByRole("status")).toContainText(
    `Replaced ${HIP} in 2 workouts`,
  );
  await expect(page.locator(".fl-toast")).toHaveCount(0);
  await expect(app.button(`Swap ${BRIDGE}`)).toBeFocused();
  await app.button("Undo").click();
  await expect(page.getByRole("status").getByText("Undone")).toBeVisible();
  await expect(opener).toBeFocused();
  expect((await saved(app)).plan).toEqual(state.plan);

  await app.tab("Plan");
  await opener.click();
  await use.click();
  await app.reload();
  const next = await saved(app);
  expect(lifts(next)).toEqual([
    ["leg-press", "glute-bridge"],
    ["romanian-deadlift", "glute-bridge"],
  ]);
  expect(block(next)).toEqual(block(state));
  await app.tab("Plan");
  await expect(
    app.region("Block").locator('[aria-current="step"]'),
  ).toContainText("2");
  await expect(
    app.region("Block").getByRole("heading", { level: 2 }),
  ).toContainText("Week 2");

  // The next workout, and the same day a week later.
  await app.tab("Today");
  await app.start("Day A");
  await workout.logAll(
    { name: "Leg Press", sets: 2, muscle: "Quads" },
    {
      rir: "2",
    },
  );
  await workout.nextExercise();
  await expect(app.heading(BRIDGE)).toBeVisible();
  await expect(workout.weight).toHaveValue("");
  await workout.logAll(
    { name: BRIDGE, sets: 2, muscle: "Glutes" },
    {
      kg: "50",
      rir: "2",
    },
  );
  await workout.finish();
  await app.button("Done").click();
  await expect(app.region("Targets")).toContainText(BRIDGE);
  await app.start("Day B");
  await app.button("Finish").click();
  await app
    .sheet("Nothing logged yet")
    .getByRole("button", { name: "Skip this workout" })
    .click();
  await app.button("Done").click();
  await expect(page.getByText(/^Week 3 of 4/).first()).toBeAttached();
  await expect(app.region("Targets")).toContainText(BRIDGE);
  await expect(app.region("Targets")).not.toContainText(HIP);
});

test("a swap can keep the exercise out of new plans until it is allowed", async ({
  app,
}) => {
  const { page, setup } = app;
  const state = secondWeek((plan) => {
    plan.profile.goal = "specialize";
    plan.profile.priorities.glutes = "emphasize";
  });
  await open(app, state);
  const lift = app.region("Targets").getByRole("group").nth(1);
  await lift.locator("summary").click();
  const opener = lift.getByRole("button", { name: `Swap ${HIP}` });
  await opener.click();
  const sheet = app.sheet(`Swap ${HIP}`);
  const everywhere = sheet.getByRole("radio", { name: "Every workout" });
  await everywhere.check();
  await expect(sheet).toContainText("Changes Day A and Day B from now on.");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(opener).toBeFocused();
  await opener.click();
  await everywhere.check();
  // Only for someone who asks for it.
  await sheet
    .getByRole("switch", { name: `Avoid ${HIP} in future plans` })
    .check();
  await sheet
    .getByRole("button", { name: new RegExp(`^Use ${BRIDGE}`) })
    .click();
  await expect(app.region("Targets")).toContainText(BRIDGE);

  const build = async () => {
    await app.tab("Plan");
    await app.setup.another();
    await setup.choose("Goal", "Specialize");
    await setup.next("Specialize");
    await setup.focusTile("Glutes").click();
    await setup.next("Plan your time");
    await setup.next("Equipment and effort");
  };
  await build();
  const avoid = app.button(/^Exercises to avoid/);
  await expect(avoid).toHaveAccessibleName("Exercises to avoid 1");
  await avoid.click();
  await expect(page.getByRole("checkbox", { name: HIP })).toBeChecked();
  await app.button("Done").click();
  await setup.build();
  const without = (await app.editor.read()).flatMap((d) => d.lifts);
  expect(without.map((l) => l.name)).not.toContain(HIP);
  await app.button("Cancel").click();
  await page.getByRole("button", { name: "Discard new plan" }).click();

  await page.getByText("Exercises you avoid", { exact: false }).first().click();
  await app.button(`Allow ${HIP} again`).click();
  const back = page.getByRole("status").getByRole("button", { name: "Undo" });
  await expect(back).toBeFocused();
  await expect(page.getByText("Exercises you avoid · None")).toBeVisible();
  await back.click();
  await expect(app.button(`Allow ${HIP} again`)).toBeFocused();
  await app.button(`Allow ${HIP} again`).click();
  await expect(
    page.getByText(`${HIP} can be suggested again`).first(),
  ).toBeVisible();
  await build();
  await expect(avoid).toHaveAccessibleName("Exercises to avoid None");
  await setup.build();
  const again = (await app.editor.read()).flatMap((d) => d.lifts);
  expect(again.map((l) => l.name)).toContain(HIP);
});

test("a workout follows a lasting swap, offline, and the original can come back", async ({
  app,
  server,
}) => {
  const { page, workout } = app;
  const state = secondWeek();
  await app.open();
  await app.readyOffline();
  await app.chooseBackup({ name: "week.json", content: exportData(state) });
  await app.start("Day A");
  await server.stop();
  await workout.weight.fill("72.5");
  await app.button("Next exercise").click();
  await workout.weight.fill("99");
  await app.button("Set options").click();
  await app.button(/^Swap exercise/).click();
  const sheet = app.sheet(`Swap ${HIP}`);
  const lasting = sheet.getByRole("radio", { name: "Every workout" });
  await expect(sheet.getByRole("switch")).toHaveCount(0);
  await lasting.check();
  await expect(lasting).toBeChecked();
  await sheet
    .getByRole("button", { name: new RegExp(`^Use ${BRIDGE}`) })
    .click();
  await expect(app.heading(BRIDGE)).toBeVisible();
  await expect(app.heading(BRIDGE)).toBeFocused();
  await expect(page.getByText("Swapped for this workout")).toHaveCount(0);
  await expect(workout.weight).toHaveValue("");

  // The message leaves the header free, and its undo survives other work.
  const undo = app.button("Undo");
  await expect(undo).toBeVisible();
  const message = (await page.locator(".ui-status").boundingBox())!;
  const header = (await page.locator(".wk-finish").boundingBox())!;
  expect(message.y).toBeGreaterThanOrEqual(header.y + header.height);
  await app.button("Previous exercise").click();
  await expect(workout.weight).toHaveValue("72.5");
  await workout.log(1, { rir: "2" });
  await page
    .locator(".ui-status")
    .getByRole("button", { name: "Undo" })
    .click();
  await app.button("Next exercise").click();
  await expect(app.heading(HIP)).toBeVisible();
  await expect(workout.weight).not.toHaveValue("99");

  await app.button("Set options").click();
  await app.button(/^Swap exercise/).click();
  await lasting.check();
  await sheet
    .getByRole("button", { name: new RegExp(`^Use ${BRIDGE}`) })
    .click();
  await app.reload();
  await expect(app.heading(BRIDGE)).toBeVisible();
  await app.button(/^Today, workout/).click();
  await app.tab("Plan");
  await expect(app.button("Edit plan and goals")).toBeDisabled();
  await app.button(`Swap ${BRIDGE}`).click();
  const back = app.sheet(`Swap ${BRIDGE}`);
  // The Plan tab starts with the lasting choice.
  await expect(
    back.getByRole("radio", { name: "Every workout" }),
  ).toBeChecked();
  // Nobody said to avoid it, so it is offered like any other.
  await expect(back.getByText("Exercises you avoid")).toHaveCount(0);
  await back.getByRole("button", { name: new RegExp(`^Use ${HIP}`) }).click();
  const after = await saved(app);
  expect(lifts(after)).toEqual(lifts(state));
  expect(after.plan.profile.excluded).toEqual([]);
  expect(after.active!.entries[1].slot.exerciseId).toBe("hip-thrust");
  expect(after.active!.entries[0].sets[0]).toMatchObject({ kg: 72.5 });
});

test("Today can swap the open workout only, and keeps logged sets", async ({
  app,
}) => {
  const state = secondWeek();
  await open(app, state);
  await app.start("Day A");
  await app.workout.log(1, { rir: "2" });
  await app.button(/^Today, workout/).click();
  const lineup = app.region("Targets").getByRole("group");
  await lineup.nth(1).locator("summary").click();
  await lineup
    .nth(1)
    .getByRole("button", { name: `Swap ${HIP}` })
    .click();
  const sheet = app.sheet(`Swap ${HIP}`);
  await expect(
    sheet.getByRole("radio", { name: "This workout" }),
  ).toBeChecked();
  await sheet
    .getByRole("button", { name: new RegExp(`^Use ${BRIDGE}`) })
    .click();
  await expect(
    app.page.getByText(`Replaced ${HIP} in this workout`).first(),
  ).toBeVisible();
  await expect(app.region("Targets")).toContainText(BRIDGE);
  await app.button("Undo").click();
  await expect(app.region("Targets")).toContainText(HIP);

  // A lift with logged sets can only change from now on.
  await lineup.first().locator("summary").click();
  await app.button("Swap Leg Press").click();
  const press = app.sheet("Swap Leg Press");
  await expect(press).toContainText(
    "This workout stays as it is, because you logged a set.",
  );
  await expect(
    press.getByRole("radiogroup", { name: "What the swap changes" }),
  ).toHaveCount(0);
  await press.getByRole("button", { name: /^Use Hack Squat/ }).click();
  await expect(app.region("Targets")).toContainText("Leg Press");
  const after = await saved(app);
  expect(lifts(after)[0]).toEqual(["hack-squat", "hip-thrust"]);
  expect(after.active!.entries[0].slot.exerciseId).toBe("leg-press");
});

test("the sheet says what the equipment setup hides", async ({ app }) => {
  const state = secondWeek((plan) => {
    plan.profile.accessories = ["bench"];
  });
  await open(app, state);
  await app.tab("Plan");
  await app.button(`Swap ${HIP}`).click();
  const sheet = app.sheet(`Swap ${HIP}`);
  await expect(sheet).toContainText(
    "1 close match hidden by your equipment setup.",
  );
  await sheet.getByRole("button", { name: "Change equipment" }).click();
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await app.page.getByRole("button", { name: "Back to plan" }).first().click();
  await app.button("Cancel").click();
  await expect(app.region("Workouts")).toBeVisible();
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
])
  test(`swapping fits ${width} × ${height}`, async ({ app }, info) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    const state = secondWeek((plan) => {
      plan.days[0].slots.push(
        { id: "long", exerciseId: "db-overhead-triceps-ext", sets: 2 },
        { id: "alone", exerciseId: "leg-extension", sets: 2 },
        { id: "many", exerciseId: "barbell-bench-press", sets: 2 },
      );
      plan.profile.excluded = ["overhead-triceps-ext"];
      plan.profile.accessories = ["bench"];
    });
    await open(app, state);
    await expect(app.toast("Backup restored")).toBeVisible();
    await app.reload();
    const check = async (name: string) => {
      await page.screenshot({ path: info.outputPath(`${name}.png`) });
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll(".fl-scroll, .ui-panel-body")].every(
              (node) => node.scrollWidth <= node.clientWidth,
            ),
        ),
        name,
      ).toBe(true);
      const small = await page
        .locator(
          "dialog button, dialog summary, .ui-switch-row, .fl-day .fl-icon, .fl-avoided button, .ui-status button",
        )
        .evaluateAll((nodes) =>
          nodes
            .map((node) => ({
              box: node.getBoundingClientRect(),
              text: node.textContent,
            }))
            .filter(
              ({ box }) =>
                box.height && (box.height < 43.9 || box.width < 43.9),
            )
            .map(({ box, text }) => `${text} ${box.width}×${box.height}`),
        );
      expect(small, name).toEqual([]);
    };

    const long = "Dumbbell Overhead Triceps Extension";
    const lift = app
      .region("Targets")
      .getByRole("group")
      .filter({ hasText: long });
    await lift.locator("summary").click();
    await check("today");

    await app.tab("Plan");
    await page.getByText("Exercises you avoid").click();
    await check("plan");

    // From Plan: long name with avoided fold, no close match, close matches + hidden equipment + switch on/off.
    for (const name of [long, "Leg Extension", HIP]) {
      await app.button(`Swap ${name}`).click();
      await check(name);
      if (name === HIP) {
        const toggle = page.getByRole("dialog").getByRole("switch");
        await expect(toggle).not.toBeChecked();
        await toggle.click();
        await expect(toggle).toBeChecked();
        await check(`${name} switch on`);
        await toggle.click();
        await expect(toggle).not.toBeChecked();
      }
      const fold = page.getByRole("dialog").locator("summary");
      if (await fold.count()) {
        await fold.click();
        await fold.scrollIntoViewIfNeeded();
        await check(`${name} avoided`);
      }
      await app.button("Close").click();
    }

    // Open workout: both durations, switch on/off, scrolled reachability, and unobstructed Undo toast.
    await app.tab("Today");
    await app.start("Day A");
    await app.button("Next exercise").click();
    await app.button("Set options").click();
    await app.button(/^Swap exercise/).click();
    await check("workout today");
    await page.getByRole("radio", { name: "Every workout" }).check();
    await check("workout always");
    const workoutSwitch = page.getByRole("dialog").getByRole("switch");
    await workoutSwitch.click();
    await expect(workoutSwitch).toBeChecked();
    await check("workout always switch on");
    await workoutSwitch.click();
    await expect(workoutSwitch).not.toBeChecked();
    await app.button("Close").click();

    // Many alternatives: scroll to bottom and confirm the duration stays reachable.
    await page.getByRole("button", { name: /Show all exercises/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Barbell Bench Press/ })
      .click();
    await app.button("Set options").click();
    await app.button(/^Swap exercise/).click();
    await page.getByRole("radio", { name: "Every workout" }).check();
    const dialog = page.getByRole("dialog");
    await dialog.locator(".ui-panel-body").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const dialogBox = (await dialog.boundingBox())!;
    const durationBox = (await dialog
      .getByRole("radiogroup", { name: "What the swap changes" })
      .boundingBox())!;
    expect(durationBox.y).toBeGreaterThanOrEqual(dialogBox.y);
    expect(durationBox.y + durationBox.height).toBeLessThanOrEqual(
      dialogBox.y + dialogBox.height,
    );
    await check("workout many scrolled");
    await app.button("Close").click();

    // Permanent swap in workout: Undo sits under the exercise heading.
    await page.getByRole("button", { name: /Show all exercises/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(HIP) })
      .click();
    await app.button("Set options").click();
    await app.button(/^Swap exercise/).click();
    await page.getByRole("radio", { name: "Every workout" }).check();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Use / })
      .first()
      .click();
    await expect(page.locator(".ui-status")).toBeVisible();
    const headerBox = (await page.locator(".wk-nav").boundingBox())!;
    const toastBox = (await page.locator(".ui-status").boundingBox())!;
    const headingBox = (await page
      .locator(".workout [data-heading]")
      .boundingBox())!;
    expect(toastBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height);
    expect(toastBox.y).toBeGreaterThanOrEqual(
      headingBox.y + headingBox.height - 1,
    );
    await check("workout message");
  });

for (const [width, height] of [
  [320, 568],
  [390, 844],
] as const)
  test(`capture swap screenshots at ${width} × ${height}`, async ({
    app,
    browserName,
  }) => {
    test.skip(
      process.env.CAPTURE_SWAP_SHOTS !== "1" || browserName !== "chromium",
      "only runs when CAPTURE_SWAP_SHOTS=1 on Chrome",
    );
    const dir = "design/v5/swap";
    await mkdir(dir, { recursive: true });
    const { page } = app;
    const long = "Dumbbell Overhead Triceps Extension";

    await page.setViewportSize({ width, height });
    const state = secondWeek((plan) => {
      plan.days[0].slots.push(
        { id: "long", exerciseId: "db-overhead-triceps-ext", sets: 2 },
        { id: "alone", exerciseId: "leg-extension", sets: 2 },
        { id: "many", exerciseId: "barbell-bench-press", sets: 2 },
      );
      plan.profile.excluded = ["overhead-triceps-ext"];
      plan.profile.accessories = ["bench"];
    });
    await open(app, state);
    await expect(app.toast("Backup restored")).toBeVisible();
    await app.reload();

    // 1. Today with an expanded row showing the Swap exercise control.
    const lift = app
      .region("Targets")
      .getByRole("group")
      .filter({ hasText: long });
    await lift.locator("summary").click();
    await lift.getByRole("button", { name: /^Swap/ }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${dir}/today-expanded-${width}.png` });

    // 2. Plan tab with swap icons + Exercises you avoid expanded.
    await app.tab("Plan");
    const avoidedSummary = page.getByText("Exercises you avoid");
    await avoidedSummary.click();
    await page.locator(".fl-avoided button").first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${dir}/plan-avoided-${width}.png` });

    // 3. Sheet from Plan: close matches + hidden by equipment + switch off, as it starts.
    await app.button(`Swap ${HIP}`).click();
    await page.screenshot({
      path: `${dir}/sheet-plan-close-matches-${width}.png`,
    });

    // 4. Switch turned on.
    await page.getByRole("dialog").getByRole("switch").click();
    await page.screenshot({
      path: `${dir}/sheet-plan-switch-on-${width}.png`,
    });
    await app.button("Close").click();

    // 5. Sheet from Plan: no close match.
    await app.button("Swap Leg Extension").click();
    await page.screenshot({
      path: `${dir}/sheet-plan-no-close-match-${width}.png`,
    });
    await app.button("Close").click();

    // 6. Sheet from Plan: long exercise name + Exercises you avoid expanded.
    await app.button(`Swap ${long}`).click();
    const fold = page.getByRole("dialog").locator("summary");
    await fold.click();
    await page
      .getByRole("dialog")
      .locator(".swap-avoided button")
      .first()
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${dir}/sheet-plan-long-avoided-${width}.png`,
    });
    await app.button("Close").click();

    // 7. Open workout: both durations ("This workout" and "Every workout").
    await app.tab("Today");
    await app.start("Day A");
    await app.button("Next exercise").click();
    await app.button("Set options").click();
    await app.button(/^Swap exercise/).click();
    await page.screenshot({
      path: `${dir}/sheet-workout-today-${width}.png`,
    });
    await page.getByRole("radio", { name: "Every workout" }).check();
    await page.screenshot({
      path: `${dir}/sheet-workout-always-${width}.png`,
    });
    await app.button("Close").click();

    // 8. Open workout: many alternatives scrolled down, controls reachable.
    await page.getByRole("button", { name: /Show all exercises/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Barbell Bench Press/ })
      .click();
    await app.button("Set options").click();
    await app.button(/^Swap exercise/).click();
    await page.getByRole("radio", { name: "Every workout" }).check();
    await page
      .getByRole("dialog")
      .locator(".ui-panel-body")
      .evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
    await page.screenshot({
      path: `${dir}/sheet-workout-many-scrolled-${width}.png`,
    });
    await app.button("Close").click();

    // 9. Permanent swap in open workout: Undo toast leaving header + heading clear.
    await page.getByRole("button", { name: /Show all exercises/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(HIP) })
      .click();
    await app.button("Set options").click();
    await app.button(/^Swap exercise/).click();
    await page.getByRole("radio", { name: "Every workout" }).check();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Use / })
      .first()
      .click();
    await expect(page.locator(".ui-status")).toBeVisible();
    await page.screenshot({
      path: `${dir}/workout-toast-undo-${width}.png`,
    });
  });

test("an undo leaves with its change, and after ten seconds", async ({
  app,
}) => {
  const { page } = app;
  await page.clock.install();
  await open(app, secondWeek());
  await app.tab("Plan");
  const undo = page.getByRole("status").getByRole("button", { name: "Undo" });
  /** The sheets that the browser's history has a place for. */
  const layer = () =>
    page.evaluate(() => history.state?.formline?.layer as number);
  const pick = async (from: string, to: string) => {
    await app.button(`Swap ${from}`).click();
    const row = page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(`^Use ${to}`) });
    // The browser steps back in its own time, not the test's. A jump before it
    // has done so would tell the app that the step got lost.
    await expect.poll(layer).toBe(1);
    await row.click();
    await expect.poll(layer).toBe(0);
    await page.clock.runFor(1000);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await pick(HIP, BRIDGE);
  await expect(undo).toBeVisible();
  await page.clock.runFor(8000);
  await expect(undo).toBeVisible();
  await page.clock.runFor(3000);
  await expect(undo).toHaveCount(0);

  // Another change says its own, and only one is ever offered.
  await pick(BRIDGE, "Bodyweight Glute Bridge");
  await pick("Leg Press", "Hack Squat");
  await expect(undo).toHaveCount(1);
  await undo.click();
  await page.clock.runFor(500);
  const now = await saved(app);
  expect(lifts(now)[0]).toEqual(["leg-press", "bodyweight-glute-bridge"]);
});

test("applying a swap moves nothing behind the sheet, and only one counts", async ({
  app,
}) => {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(app, secondWeek());
  await app.tab("Plan");
  await app.button(`Swap ${HIP}`).click();
  const rows = page.getByRole("dialog").getByRole("button", { name: /^Use / });
  await expect(rows.first()).toBeVisible();
  // Rows that make room where nobody sees it cost the frame of the answer.
  const moved = await rows.first().evaluate(async (first: HTMLElement) => {
    const seen: string[] = [];
    const { animate } = Element.prototype;
    Element.prototype.animate = function (...args) {
      if (this.matches(".fl-day, .pl-day-body li, .fl-section, .pl-fold"))
        seen.push(this.className || this.tagName);
      return animate.apply(this, args);
    };
    const second = first.nextElementSibling as HTMLElement;
    first.click();
    // The sheet is still there for a moment. A choice has been made.
    second.click();
    await new Promise((resolve) => setTimeout(resolve, 600));
    Element.prototype.animate = animate;
    return seen;
  });
  expect(moved).toEqual([]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page
      .locator(".pl-day-body li", { hasText: BRIDGE })
      .first()
      .getByRole("button", { name: "Undo" }),
  ).toBeVisible();
  await expect(app.button(`Swap ${BRIDGE}`)).toBeFocused();
  await expect
    .poll(async () => lifts(await saved(app)))
    .toEqual([
      ["leg-press", "glute-bridge"],
      ["romanian-deadlift", "glute-bridge"],
    ]);
});

test("a swap is on its way to storage before it is drawn", async ({ app }) => {
  const { page } = app;
  await open(app, secondWeek());
  await app.tab("Plan");
  await app.button(`Swap ${HIP}`).click();
  const row = page
    .getByRole("dialog")
    .getByRole("button", { name: new RegExp(`^Use ${BRIDGE}`) });
  await expect(row).toBeVisible();
  // The app can be closed right after the tap, before another frame.
  const writes = await row.evaluate((button: HTMLElement) => {
    const { transaction } = IDBDatabase.prototype;
    return new Promise<string[]>((resolve) => {
      const seen: string[] = [];
      IDBDatabase.prototype.transaction = function (...args) {
        seen.push(document.querySelector("dialog[open]") ? "open" : "gone");
        return transaction.apply(this, args);
      };
      button.click();
      setTimeout(() => {
        IDBDatabase.prototype.transaction = transaction;
        resolve(seen);
      }, 500);
    });
  });
  expect(writes[0]).toBe("open");
  await app.reload();
  expect(lifts(await saved(app))[0]).toEqual(["leg-press", "glute-bridge"]);
});

test("at twice the text size, Undo leaves the lift where it was", async ({
  app,
}) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  await open(app, secondWeek());
  await app.tab("Plan");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const opener = app.button(`Swap ${HIP}`);
  const undo = page.getByRole("status").getByRole("button", { name: "Undo" });
  const pane = page.locator(".fl-scroll");
  const top = async () => (await opener.boundingBox())!.y;
  const swap = async () => {
    await opener.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(`^Use ${BRIDGE}`) })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // All of the way back can be seen, for which the screen has to move.
    await expect(undo).toBeInViewport({ ratio: 1 });
  };
  await opener.evaluate((el) => el.scrollIntoView({ block: "end" }));
  const was = await top();
  const scrolled = await pane.evaluate((el) => el.scrollTop);
  await swap();
  expect(await pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(scrolled);
  await undo.click();
  await expect(opener).toBeVisible();
  // WebKit tells its place in whole pixels only.
  await expect
    .poll(async () => Math.abs((await top()) - was))
    .toBeLessThan(1.5);

  // Someone who has scrolled since stays where they went.
  await swap();
  await pane.evaluate((el) => (el.scrollTop -= 30));
  const chosen = await pane.evaluate((el) => el.scrollTop);
  await undo.click();
  await expect(opener).toBeVisible();
  expect(await pane.evaluate((el) => el.scrollTop)).toBeCloseTo(chosen, 0);
});

test("a swap while editing says that other workouts keep the lift", async ({
  app,
}) => {
  const { editor } = app;
  await open(app, secondWeek());
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  const said = app.sheet("Swap exercise").getByText(/^Changes only /);
  const swap = async (lift: string) => {
    await editor.openDay("Day B");
    const sheet = app.sheet("Day B");
    await sheet.getByRole("button", { name: new RegExp(`^${lift}`) }).click();
    await sheet.getByRole("button", { name: "Swap", exact: true }).click();
    await expect(app.sheet("Swap exercise")).toBeVisible();
  };
  await swap(HIP);
  await expect(said).toHaveText(
    `Changes only Day B. Your other workouts keep ${HIP}.`,
  );
  await app.button("Close").click();
  // A lift that is only here needs no such line.
  await swap("Romanian Deadlift");
  await expect(said).toHaveCount(0);
});
