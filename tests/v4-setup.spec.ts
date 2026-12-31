import type { Page } from "@playwright/test";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const muscles = [
  "Chest",
  "Back",
  "Side delts",
  "Rear delts",
  "Front delts",
  "Traps",
  "Biceps",
  "Triceps",
  "Quads",
  "Hamstrings",
  "Glutes",
  "Calves",
  "Abs",
  "Forearms",
];

/** Nothing on screen may be wider than the phone. */
const sideways = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".fs *")]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          box.width > 1 &&
          !el.closest(".fs-sr") &&
          (box.right > innerWidth + 0.5 || box.left < -0.5)
        );
      })
      .map((el) => `${el.className} ${el.textContent?.slice(0, 40)}`),
  );

test("the quick grid sets focus and the detail sheet keeps every level", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await setup.next("Specialize");
  await expect(page.getByText("Step 2 of 4")).toBeVisible();
  const detail = app.button(/^Adjust all muscles/);
  await expect(detail).toContainText("8 grow, 6 off");
  await expect(app.button("Continue")).toBeDisabled();

  await setup.focusTile("Side delts").click();
  await setup.focusTile("Calves").press("Space");
  await expect(setup.focusTile("Calves")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByRole("status").getByText("2 selected: Side delts and Calves."),
  ).toBeAttached();
  await expect(page.getByText("2 selected", { exact: true })).toBeVisible();
  await expect(detail).toContainText("2 focus, 6 grow, 6 off");

  // The grid and the detail describe the same choice.
  await setup.choose("Quads priority", "Hold");
  await setup.choose("Traps priority", "Grow");
  await setup.choose("Traps priority", "Off");
  await expect(detail).toContainText("2 focus, 5 grow, 1 hold, 6 off");
  await expect(detail).toBeFocused();
  await expect(setup.focusTile("Quads")).toContainText("Hold");

  // A second tap returns a muscle to the level it had.
  await setup.focusTile("Traps").click();
  await expect(detail).toContainText("3 focus, 5 grow, 1 hold, 5 off");
  await setup.focusTile("Traps").click();
  await expect(setup.focusTile("Traps")).toContainText("Off");
  await setup.focusTile("Calves").click();
  await detail.click();
  const levels = page.getByRole("radiogroup", { name: "Calves priority" });
  await expect(levels.getByRole("radio", { name: "Grow" })).toBeChecked();
  await expect(levels.getByRole("radio")).toHaveCount(4);
  await page.keyboard.press("Escape");

  // There is no cap.
  for (const name of muscles) {
    const tile = setup.focusTile(name);
    if ((await tile.getAttribute("aria-pressed")) === "false")
      await tile.click();
  }
  await expect(page.getByText("14 selected", { exact: true })).toBeVisible();
  await expect(app.button("Continue")).toBeEnabled();
});

test("reordering is separate from opening a day and keeps weekday limits", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.choose("Training days a week", "3");
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  await page.getByLabel("Wednesday time limit").selectOption("90");
  await setup.next("Equipment and effort");
  await setup.build();
  await expect(page.getByText("3 days · 60–90 min limit")).toBeVisible();
  const [one, two, three] = await editor.dayNames();
  const rows = page.locator(".fs-session");
  await expect(app.button(/^Move /)).toHaveCount(0);

  await app.button("Reorder").click();
  await rows.first().getByText(one, { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(app.button(`Move ${one} earlier`)).toBeDisabled();
  await expect(app.button(`Move ${three} later`)).toBeDisabled();

  // The keyboard follows the workout it is moving.
  await app.button(`Move ${one} later`).press("Enter");
  expect(await editor.dayNames()).toEqual([two, one, three]);
  await expect(page.getByText(`${one} moved to Wednesday.`)).toBeVisible();
  await expect(app.button(`Move ${one} later`)).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await editor.dayNames()).toEqual([two, three, one]);
  await expect(app.button(`Move ${one} earlier`)).toBeFocused();
  await expect(rows.locator(".fs-session-day")).toHaveText([
    "Mon",
    "Wed",
    "Fri",
  ]);

  await app.button("Done").click();
  await expect(app.button(/^Move /)).toHaveCount(0);
  await expect(rows.nth(1)).toContainText("of 90 min");
  await expect(rows.nth(2)).toContainText("of 60 min");
  const day = await editor.openDay(one);
  await day.done();

  // The block and the schedule each open their own settings.
  await app.button(/^5-week block/).click();
  await app.sheet("Training block").getByLabel("5 weeks").check();
  await app
    .sheet("Training block")
    .getByRole("button", { name: "Done" })
    .click();
  await expect(app.button(/^6-week block, 5 building/)).toBeVisible();
  await app.button(/^Edit time/).click();
  await expect(app.heading("Plan your time")).toBeVisible();
  await app.button("Review").click();
  expect(await editor.dayNames()).toEqual([two, three, one]);
});

test("days close to the limit say so, and the notes match the Plan tab", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await app.open();
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await setup.next("Specialize");
  await setup.focusTile("Side delts").click();
  await setup.focusTile("Calves").click();
  await setup.next("Plan your time");
  await setup.choose("Workout style", "Focused");
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  await setup.next("Equipment and effort");
  await setup.build();
  const rows = page.locator(".fs-session");
  const names = await editor.dayNames();
  await expect(rows.nth(names.indexOf("Push"))).toContainText(
    /At limit|\d min left/,
  );
  await app.button("Plan notes").click();
  const sheet = app.sheet("Plan notes");
  await expect(sheet.getByText(/ is tight\./)).toHaveCount(0);
  const notes = await sheet
    .getByRole("list")
    .first()
    .getByRole("listitem")
    .allInnerTexts();
  await sheet.getByRole("button", { name: "Done" }).click();
  await app.button("Save plan").click();
  await app.tab("Plan");
  const fold = page.getByRole("group").filter({ hasText: /^Plan notes/ });
  await expect(fold).toContainText(`Plan notes · ${notes.length}`);
  await fold.locator("summary").click();
  expect(await fold.getByRole("listitem").allInnerTexts()).toEqual(notes);
});

for (const [width, height] of [
  [390, 844],
  [360, 740],
  [320, 568],
  [1280, 800],
])
  test(`setup and review fit ${width} by ${height}`, async ({ app }, info) => {
    const { page, setup } = app;
    await page.setViewportSize({ width, height });
    const check = async (name: string) => {
      await page.screenshot({ path: info.outputPath(`${name}.png`) });
      expect(await sideways(page), name).toEqual([]);
    };
    await app.open();
    await setup.suggest();
    await setup.choose("Goal", "Specialize");
    await check("goal");
    await setup.next("Specialize");
    await setup.focusTile("Side delts").click();
    await setup.focusTile("Calves").click();
    await check("priorities");
    await app.button(/^Adjust all muscles/).click();
    await check("levels");
    await app
      .sheet("All muscles")
      .getByRole("button", { name: "Done" })
      .click();
    await setup.next("Plan your time");
    await page.getByRole("switch", { name: /Choose weekdays/ }).check();
    await check("time");
    await setup.next("Equipment and effort");
    await check("equipment");
    await setup.build();
    await check("plan");
    await app.button("Reorder").click();
    for (const button of await app.button(/^Move /).all()) {
      const box = (await button.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    await check("reorder");
  });

/**
 * Waits until the step that was just taken is in the browser's history. That
 * follows the screen by a moment, which only a script is fast enough to hit.
 */
const settled = (page: Page) =>
  page.evaluate(() => new Promise((done) => setTimeout(done, 50)));
const back = async (page: Page) => {
  await settled(page);
  await page.goBack();
};
/** Chrome mixes up two places when a reload comes within a few milliseconds. */
const reload = async (page: Page) => {
  await settled(page);
  await page.reload();
};

test("browser Back and Forward preserve every choice across Setup steps and review", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();

  // Step 0: Goal & calorie deficit.
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await page.getByRole("switch", { name: /calorie deficit/ }).check();

  // Step 1: Priorities (including closing "All muscles" via system Back).
  await setup.next("Choose your focus");
  await setup.focusTile("Chest").click();
  await app.button(/^Adjust all muscles/).click();
  const sheet = app.sheet("All muscles");
  await sheet
    .getByRole("radiogroup", { name: "Calves priority" })
    .getByRole("radio", { name: "Off" })
    .click();
  await back(page);
  await expect(sheet).toHaveCount(0);
  await expect(app.heading("Choose your focus")).toBeVisible();
  await expect(setup.focusTile("Chest")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Step 2: Days, time slider, workout style, and experience.
  await setup.next("Plan your time");
  await setup.choose("Days per week", "3");
  const slider = page.getByRole("slider", { name: "Time per session" });
  await slider.fill("95");
  await expect(slider).toHaveAttribute("aria-valuetext", "95 minutes");
  await setup.choose("Workout style", "Focused");
  await setup.choose("Lifting experience", "Advanced");

  // System Back from Time -> Priorities, then Forward -> Time.
  await back(page);
  await expect(app.heading("Choose your focus")).toBeVisible();
  await expect(setup.focusTile("Chest")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(setup.focusTile("Calves")).toContainText("Off");

  await page.goForward();
  await expect(app.heading("Plan your time")).toBeVisible();
  await expect(slider).toHaveValue("95");
  await expect(slider).toHaveAttribute("aria-valuetext", "95 minutes");
  await expect(
    page
      .getByRole("radiogroup", { name: "Days per week" })
      .getByRole("radio", { name: /^3/ }),
  ).toBeChecked();
  await expect(
    page
      .getByRole("radiogroup", { name: "Workout style" })
      .getByRole("radio", { name: "Focused" }),
  ).toBeChecked();
  await expect(
    page
      .getByRole("radiogroup", { name: "Lifting experience" })
      .getByRole("radio", { name: "Advanced" }),
  ).toBeChecked();

  // Enable weekdays with a custom Monday limit, then advance to Step 4.
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  await page.getByLabel("Monday time limit").selectOption("45");
  await setup.next("Equipment and effort");

  // Step 3: Equipment and volume level.
  await setup.toggleEquipment("Barbell", false);
  await setup.choose("Training volume", "Lean");
  const leanRadio = page
    .getByRole("radiogroup", { name: "Training volume" })
    .getByRole("radio", { name: /^Lean\b/ });
  await expect(leanRadio).toBeChecked();

  // Walk all the way back through browser history: Step 3 -> 2 -> 1 -> 0.
  await back(page);
  await expect(app.heading("Plan your time")).toBeVisible();
  await expect(
    page.getByRole("switch", { name: /Choose weekdays/ }),
  ).toBeChecked();
  await expect(page.getByLabel("Monday time limit")).toHaveValue("45");

  await back(page);
  await expect(app.heading("Choose your focus")).toBeVisible();
  await expect(setup.focusTile("Chest")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await back(page);
  await expect(app.heading("Choose your goal")).toBeVisible();
  await expect(
    page
      .getByRole("radiogroup", { name: "Goal" })
      .getByRole("radio", { name: /^Specialize/ }),
  ).toBeChecked();
  await expect(
    page.getByRole("switch", { name: /calorie deficit/ }),
  ).toBeChecked();

  // Walk forward through browser history: Step 0 -> 1 -> 2 -> 3.
  await page.goForward();
  await expect(app.heading("Choose your focus")).toBeVisible();
  await page.goForward();
  await expect(app.heading("Plan your time")).toBeVisible();
  await expect(page.getByLabel("Monday time limit")).toHaveValue("45");
  await page.goForward();
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Barbell" }),
  ).not.toBeChecked();
  await expect(leanRadio).toBeChecked();

  // On-screen Back followed by browser Forward returns to Step 4 with state intact.
  await app.button("Time").click();
  await expect(app.heading("Plan your time")).toBeVisible();
  // Wait for route.ts's async history sync (balance -> history.go(-1)) to finish.
  await expect
    .poll(() => page.evaluate(() => history.state?.formline?.layer))
    .toBe(3);
  await page.goForward();
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Barbell" }),
  ).not.toBeChecked();
  await expect(leanRadio).toBeChecked();

  // Build -> Review -> system Back -> Step 4 -> system Forward -> Review.
  await setup.build();
  await expect(app.button("Save plan")).toBeVisible();
  await back(page);
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await expect(leanRadio).toBeChecked();
  await page.goForward();
  await expect(app.button("Save plan")).toBeVisible();
});

test("New plan setup preserves choices across system Back/Forward and cancels cleanly", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.setup.shortPlan(1);
  await app.tab("Plan");
  await app.setup.another();
  await expect(app.heading("Choose your goal")).toBeVisible();

  await setup.choose("Goal", "Specialize");
  await setup.next("Choose your focus");
  await setup.focusTile("Chest").click();
  await setup.next("Plan your time");
  const slider = page.getByRole("slider", { name: "Time per session" });
  await slider.fill("85");
  await expect(slider).toHaveAttribute("aria-valuetext", "85 minutes");

  // Back through every step, then Forward all the way back.
  await back(page);
  await expect(app.heading("Choose your focus")).toBeVisible();
  await back(page);
  await expect(app.heading("Choose your goal")).toBeVisible();
  await expect(
    page
      .getByRole("radiogroup", { name: "Goal" })
      .getByRole("radio", { name: /^Specialize/ }),
  ).toBeChecked();
  await page.goForward();
  await expect(app.heading("Choose your focus")).toBeVisible();
  await expect(setup.focusTile("Chest")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.goForward();
  await expect(app.heading("Plan your time")).toBeVisible();
  await expect(slider).toHaveValue("85");

  // Back out of the question would lose the answers, so it asks and keeps them.
  const discard = app.sheet("Discard your choices?");
  for (const title of ["Choose your focus", "Choose your goal"]) {
    await back(page);
    await expect(app.heading(title)).toBeVisible();
  }
  await back(page);
  await expect(setup.asksAgain).toBeVisible();
  await back(page);
  await discard.getByRole("button", { name: "Keep going" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await app.setup.personalized.click();
  await expect(
    page
      .getByRole("radiogroup", { name: "Goal" })
      .getByRole("radio", { name: /^Specialize/ }),
  ).toBeChecked();
  await setup.next("Choose your focus");
  await expect(setup.focusTile("Chest")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Cancel from deep inside Setup unwinds cleanly back to Plan.
  await setup.next("Plan your time");
  await app.button("Cancel").click();
  await discard.getByRole("button", { name: "Discard choices" }).click();
  await expect(app.button("New plan")).toBeVisible();
  await page.goBack();
  await expect(app.button("New plan")).toHaveCount(0);
  await expect(setup.asksAgain).toHaveCount(0);
});

test("Restore link aligns left and Priorities Off tiles center name and Off together", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();

  // First screen: Restore a backup text aligns left with the page heading.
  const headingBox = (await setup.asks.boundingBox())!;
  const restoreTextLeft = await app
    .button("Restore a backup")
    .evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().left;
    });
  expect(Math.abs(restoreTextLeft - headingBox.x)).toBeLessThanOrEqual(2);

  // Priorities: name and "Off" sit centered as a pair with equal space above and below.
  await setup.suggest();
  await setup.next("Muscle priorities");
  const offTile = setup.focusTile("Front delts");
  const gaps = await offTile.evaluate((el) => {
    const tile = el.getBoundingClientRect();
    const pair = el.querySelector(".ui-chip-text")!.getBoundingClientRect();
    return {
      top: pair.top - tile.top,
      bottom: tile.bottom - pair.bottom,
    };
  });
  expect(Math.abs(gaps.top - gaps.bottom)).toBeLessThanOrEqual(2);

  // Toggling an Off tile to Focus keeps the tile box fixed in place.
  const tile = setup.focusTile("Rear delts");
  const before = (await tile.boundingBox())!;
  await tile.click();
  await expect(tile).toHaveAttribute("aria-pressed", "true");
  expect(await tile.boundingBox()).toEqual(before);
});

test("Back leaves the review of a new plan, one step at a time", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await setup.shortPlan(1);
  await app.tab("Plan");
  await app.setup.another();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await setup.build();
  // A sheet on top closes first.
  await app.button("Rename plan").click();
  await back(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const days = await editor.dayNames();

  await back(page);
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await settled(page);
  await page.goForward();
  await expect(app.button("Save plan")).toBeVisible();
  expect(await editor.dayNames()).toEqual(days);
  for (const title of [
    "Equipment and effort",
    "Plan your time",
    "Muscle priorities",
    "Choose your goal",
  ]) {
    await back(page);
    await expect(app.heading(title)).toBeVisible();
  }
  await back(page);
  await expect(setup.asksAgain).toBeVisible();
  // The built plan waits until here, and goes only when someone says so.
  await back(page);
  await app
    .sheet("Discard this new plan?")
    .getByRole("button", { name: "Discard new plan" })
    .click();
  await expect(app.button("New plan")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

/** Opens Setup for another plan, up to its last question. */
async function anotherPlan(app: App) {
  const { setup } = app;
  await app.tab("Plan");
  await app.setup.another();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
}

for (const [what, title] of [
  ["going a step back", "Plan your time"],
  ["changing an answer", "Equipment and effort"],
])
  test(`${what} while a plan is being built calls it off`, async ({ app }) => {
    const { page, setup } = app;
    await setup.shortPlan(1);
    await anotherPlan(app);
    const barbell = page.getByRole("checkbox", { name: "Barbell" });
    await expect(barbell).toBeChecked();
    // In one go, because the plan is there within moments on a computer.
    await page.evaluate((back) => {
      const button = (name: string) =>
        [...document.querySelectorAll("button")].find(
          (node) => node.textContent === name,
        )!;
      button("Build my plan").click();
      return new Promise<void>((done) =>
        queueMicrotask(() => {
          if (back) button("Time").click();
          else
            document
              .querySelector<HTMLElement>('.ui-chip input[type="checkbox"]')!
              .click();
          done();
        }),
      );
    }, what === "going a step back");
    await page.waitForTimeout(1500);
    await expect(app.heading(title)).toBeVisible();
    await expect(app.button("Save plan")).toHaveCount(0);
    if (title === "Plan your time") await setup.next("Equipment and effort");
    else await expect(barbell).not.toBeChecked();
    await expect(app.button("Build my plan")).toBeEnabled();
  });

test("two steps back at once from the review are two steps", async ({
  app,
}) => {
  const { page, setup } = app;
  await setup.shortPlan(1);
  await anotherPlan(app);
  await setup.build();
  await settled(page);
  // Not two calls of back(): WebKit takes those for one within the same task.
  await page.evaluate(() => history.go(-2));
  await expect(app.heading("Plan your time")).toBeVisible();
  await settled(page);
  await expect(app.heading("Plan your time")).toBeVisible();
  await back(page);
  await expect(app.heading("Muscle priorities")).toBeVisible();
});

const kept = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem("formline.setup"));

/** Choices that differ from the defaults on every step, ending on the last. */
async function choose(app: App) {
  const { page, setup } = app;
  await setup.choose("Goal", "Specialize");
  await setup.next("Choose your focus");
  await setup.focusTile("Chest").click();
  await setup.next("Plan your time");
  await setup.choose("Days per week", "3");
  await page.getByRole("slider", { name: "Time per session" }).fill("95");
  await setup.next("Equipment and effort");
  await setup.toggleEquipment("Barbell", false);
  await expect(app.heading("Equipment and effort")).toBeVisible();
}
/** From the last step to the first, with everything as it was chosen. */
async function expectChosen(app: App) {
  const { page, setup } = app;
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Barbell" }),
  ).not.toBeChecked();
  await back(page);
  await expect(app.heading("Plan your time")).toBeVisible();
  await expect(
    page.getByRole("slider", { name: "Time per session" }),
  ).toHaveValue("95");
  await back(page);
  await expect(setup.focusTile("Chest")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await back(page);
  await expect(app.heading("Choose your goal")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Specialize/ })).toBeChecked();
}

test("choices on a fresh device are there after leaving the app and coming back", async ({
  app,
}) => {
  const { page } = app;
  await app.open();
  const address = page.url();
  await app.setup.suggest();
  await choose(app);
  await expectChosen(app);
  await back(page);
  await expect(app.setup.asks).toBeVisible();
  // Nothing is left to go back to here, so this leaves the app.
  await back(page);
  await expect(page).toHaveURL("about:blank");
  await page.goForward();
  await app.setup.suggest();
  await expect(page.getByRole("radio", { name: /^Specialize/ })).toBeChecked();
  for (const title of [
    "Choose your focus",
    "Plan your time",
    "Equipment and effort",
  ])
    await app.setup.next(title);

  // Left from the last step, and opened again by its address.
  await page.goto("about:blank");
  await page.goto(address);
  await expectChosen(app);
});

test("a reload in the middle of Setup keeps the choices and the step", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await choose(app);
  await reload(page);
  await expectChosen(app);

  // Finished, so nothing of it is kept, nor in a later plan.
  for (const title of [
    "Choose your focus",
    "Plan your time",
    "Equipment and effort",
  ])
    await setup.next(title);
  await setup.build();
  await app.button("Save plan").click();
  await expect(app.startWorkout).toBeVisible();
  expect(await kept(page)).toBeNull();

  const another = async () => {
    await app.setup.another();
    await expect(app.heading("Choose your goal")).toBeVisible();
  };
  const balanced = page.getByRole("radio", { name: /^Balanced/ });
  await app.tab("Plan");
  await another();
  await expect(balanced).toBeChecked();
  // The same for a new plan, until it is cancelled.
  await setup.choose("Goal", "Maintain");
  await setup.next("Set muscle priorities");
  await reload(page);
  await expect(app.heading("Muscle priorities")).toBeVisible();
  await back(page);
  await expect(page.getByRole("radio", { name: /^Maintain/ })).toBeChecked();
  await app.button("Cancel").click();
  await app
    .sheet("Discard your choices?")
    .getByRole("button", { name: "Discard choices" })
    .click();
  await expect(app.button("New plan")).toBeVisible();
  expect(await kept(page)).toBeNull();
  await another();
  await expect(balanced).toBeChecked();
});

test("Save leaves nothing of the editor behind in the history", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await setup.shortPlan(1);
  await app.tab("Plan");
  const place = () =>
    page.evaluate(() => {
      const { index, layer } = (
        history.state as { formline: { index: number; layer: number } }
      ).formline;
      return `${location.hash} ${index} ${layer}`;
    });
  const before = await place();
  await app.button("Edit plan and goals").click();
  // Through the goals and back, so there were steps above the editor.
  await app.button(/^Edit time/).click();
  await expect(app.heading("Plan your time")).toBeVisible();
  await back(page);
  const [first] = await editor.dayNames();
  let day = await editor.openDay(first);
  day = await day.rename("Heavy day");
  await day.done();
  await app.button("Save changes").click();
  await expect(app.button("Edit plan and goals")).toBeVisible();
  await expect.poll(place).toBe(before);
  expect(await kept(page)).toBeNull();
  // One press, and it is where Plan was opened from.
  await back(page);
  await expect(app.button(/^Start Heavy day/)).toBeVisible();
  expect(await place()).toMatch(/^#\/today 0 0$/);
});

/**
 * Where each control on the page really answers, and what a thumb would miss.
 * Text can lie a pixel outside its own row and take the tap of the row beside
 * it, so this asks the browser what is at each point, not how big a box is.
 */
const answers = (page: Page) =>
  page.evaluate(() => {
    const controls = [
      ...document.querySelectorAll<HTMLElement>(".fs-page button"),
    ].filter((el) => el.checkVisibility());
    const wrong: string[] = [];
    const heights: Record<string, number> = {};
    for (const el of controls) {
      const name = el.getAttribute("aria-label") ?? el.textContent!;
      el.scrollIntoView({ block: "center" });
      const box = el.getBoundingClientRect();
      const { left, right } = box;
      // The pane cuts off the first pixels of what lies at its very top.
      const pane = el.closest(".fs-scroll")?.getBoundingClientRect();
      const top = Math.max(box.top, pane?.top ?? 0);
      const bottom = Math.min(box.bottom, pane?.bottom ?? innerHeight);
      const mine = (x: number, y: number) =>
        el.contains(document.elementFromPoint(x, y));
      const middle = [(left + right) / 2, (top + bottom) / 2] as const;
      const reach = (x: number, y: number, dx: number, dy: number) => {
        let n = 0;
        while (n < 400 && mine(x + dx * (n + 0.25), y + dy * (n + 0.25)))
          n += 0.25;
        return n;
      };
      // Down the start, where the text is, as well as down the middle.
      const tall = Math.min(
        ...[left + 12, middle[0]].map(
          (x) => reach(x, middle[1], 0, -1) + reach(x, middle[1], 0, 1),
        ),
      );
      const wide = reach(...middle, -1, 0) + reach(...middle, 1, 0);
      heights[name] = tall;
      if (tall < 43.5 || wide < 43.5) wrong.push(`${name}: ${wide} × ${tall}`);
      for (const x of [left + 12, middle[0], right - 12])
        for (const [edge, y] of [
          ["top", top + 1],
          ["bottom", bottom - 1],
        ] as const)
          if (!mine(x, y))
            wrong.push(
              `${name}: ${edge} edge at ${x - left}, ${document.elementFromPoint(x, y)?.outerHTML.slice(0, 80)}`,
            );
    }
    return { heights, wrong };
  });

/** Broken words, and numbers on another line than their unit or their "of". */
const brokenWords = (page: Page, root = ".fs-page") =>
  page.evaluate((root) => {
    const broken: string[] = [];
    let count = 0;
    const walk = document.createTreeWalker(
      document.querySelector(root)!,
      NodeFilter.SHOW_TEXT,
    );
    while (walk.nextNode()) {
      const node = walk.currentNode;
      if (node.parentElement!.closest("[class*='-sr']")) continue;
      // A line may end at a space, a dash or a slash.
      for (const { 0: word, index } of node.textContent!.matchAll(
        /\d+\sof\s\d+|\d+\s(sets?|min|days?)\b|[^\s–/-]+/g,
      )) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        count++;
        const lines = new Set(
          [...range.getClientRects()].map((line) => Math.round(line.top)),
        );
        if (lines.size > 1) broken.push(word);
      }
    }
    return { count, broken };
  }, root);

for (const [width, height] of [
  [320, 568],
  [390, 844],
])
  test(`rows on Review and in the editor keep their own taps and words (${width} × ${height})`, async ({
    app,
  }, info) => {
    const { page, setup } = app;
    await page.setViewportSize({ width, height });
    const scale = (text: string) =>
      page.evaluate(
        (text) => (document.documentElement.style.fontSize = text),
        text,
      );
    const check = async (place: string) => {
      await expect(app.button(/^Edit volume/)).toBeVisible();
      await expect(app.button("Adjust")).toBeVisible();
      // It guards the place of the last tap while the screen changes.
      await expect(page.locator(".ui-tapped")).toBeHidden();
      // Desktop WebKit lays a bar over the pane that no phone has there.
      await page.addStyleTag({ content: ".fs-scroll{scrollbar-width:none}" });
      for (const text of ["100%", "125%", "150%", "175%", "200%"]) {
        await scale(text);
        const { heights, wrong } = await answers(page);
        info.annotations.push({
          type: `${place} ${text}`,
          description: JSON.stringify(heights),
        });
        expect.soft(wrong, `${place} at ${text}`).toEqual([]);
        const { count, broken } = await brokenWords(page);
        expect(count, place).toBeGreaterThan(20);
        expect.soft(broken, `${place} at ${text}`).toEqual([]);
        // The longest muscle and numbers, put in the place of this plan's.
        const swap = (pairs: [string, string][]) =>
          page.locator(".fs-review-gap").evaluate((gap, pairs) => {
            const walk = document.createTreeWalker(gap, NodeFilter.SHOW_TEXT);
            while (walk.nextNode())
              for (const [from, to] of pairs)
                walk.currentNode.nodeValue =
                  walk.currentNode.nodeValue!.replace(from, to);
          }, pairs);
        await swap([
          ["Calves", "Hamstrings"],
          ["9", "19"],
        ]);
        const long = await brokenWords(page);
        await swap([
          ["Hamstrings", "Calves"],
          ["19", "9"],
        ]);
        expect.soft(long.broken, `${place} at ${text}, longest`).toEqual([]);
        expect.soft(await sideways(page), `${place} at ${text}`).toEqual([]);
      }
      await scale("100%");
    };
    const build = async () => {
      await setup.next("Set muscle priorities");
      await setup.next("Plan your time");
      await setup.next("Equipment and effort");
      await setup.build();
    };
    const reorder = async (place: string) => {
      await app.button("Reorder").click();
      await check(`${place}, reordering`);
      await app.button("Done").click();
    };

    await app.open();
    await setup.suggest();
    await build();
    await check("Review");
    await reorder("Review");
    await app.button("Save plan").click();
    await app.tab("Plan");
    await app.button("Edit plan and goals").click();
    await expect(app.button("Save changes")).toBeVisible();
    await check("Edit plan");
    await reorder("Edit plan");
    await app.button("Plan").click();
    await app.setup.another();
    await build();
    await check("New plan");
  });

test("the line under a past workout keeps each number with its unit", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.logAll(day.lifts[0], { kg: "60", rir: "2" });
  await page.clock.setFixedTime(Date.now() + 52 * 60_000);
  await workout.finish();
  await app.button("Done").click();
  await app.tab("History");
  await app
    .region("This block")
    .getByRole("listitem")
    .getByRole("button")
    .click();
  const line = page.locator(".fl-meta");
  await expect(line).toHaveText(/\ssets? · \d+\smin$/);
  for (const text of ["100%", "200%"]) {
    await page.evaluate(
      (text) => (document.documentElement.style.fontSize = text),
      text,
    );
    // Where the line wraps follows the date, so every place it can is tried.
    const split = new Set<string>();
    let wrapped = false;
    for (let width = 320; width <= 430; width += 2) {
      await page.setViewportSize({ width, height: 700 });
      const { count, broken } = await brokenWords(page, ".fl-meta");
      expect(count).toBeGreaterThan(4);
      for (const word of broken) split.add(`${word} at ${width}`);
      wrapped ||= await line.evaluate(
        (el) =>
          el.getBoundingClientRect().height >
          1.5 * parseFloat(getComputedStyle(el).lineHeight),
      );
    }
    expect([...split], text).toEqual([]);
    if (text === "200%") expect(wrapped).toBe(true);
  }
});

test("the same choices with and without weekdays give the same plan", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  const places = page.locator(".fs-session-day");
  const facts = page.locator(".fs-meta > span");
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await setup.build();
  await expect(places).toHaveText(["Day 1", "Day 2", "Day 3", "Day 4"]);
  const said = await facts.allInnerTexts();
  const plan = await editor.read();

  await app.button(/^Edit time/).click();
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  const chosen = await page
    .locator(".ui-day input:checked, .ui-day[aria-pressed='true']")
    .count();
  await setup.next("Equipment and effort");
  await app.button("Update plan").click();
  await expect(app.button("Save plan")).toBeVisible();
  expect(chosen).toBe(4);
  // Only the names of the days differ.
  await expect(places).toHaveText(["Mon", "Tue", "Thu", "Fri"]);
  expect(await facts.allInnerTexts()).toEqual(said);
  expect(await editor.read()).toEqual(plan);

  // What was accepted is what Review said.
  await app.button("Save plan").click();
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  await expect(places).toHaveText(["Mon", "Tue", "Thu", "Fri"]);
  expect(await editor.read()).toEqual(plan);
});

test("weekdays and their limits are back with the day count they were chosen for", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  const count = (days: number) =>
    page
      .getByRole("radiogroup", { name: "Days per week" })
      .locator("label")
      .filter({ hasText: String(days) })
      .tap();
  const week = page.getByRole("switch", { name: /Choose weekdays/ });
  const cleared = page.getByText(/^Weekdays cleared/);
  await count(4);
  await week.check();
  await page.getByLabel("Monday time limit").selectOption("45");

  // It says so until the weekdays are there again.
  await count(5);
  await expect(cleared).toHaveText(/Choose them again for 5 days\.$/);
  await expect(week).not.toBeChecked();
  await count(6);
  await expect(cleared).toHaveText(/Choose them again for 6 days\.$/);
  await count(4);
  await expect(cleared).toBeHidden();
  await expect(week).toBeChecked();
  await expect(page.getByLabel("Monday time limit")).toHaveValue("45");
  await expect(page.locator(".ui-day input:checked")).toHaveCount(4);

  // Each count keeps its own.
  await count(3);
  await week.check();
  await page.getByLabel("Monday time limit").selectOption("30");
  await count(4);
  await expect(page.getByLabel("Monday time limit")).toHaveValue("45");
  await count(3);
  await expect(page.getByLabel("Monday time limit")).toHaveValue("30");

  // Turned off is an answer too, and nothing brings them back.
  await week.uncheck();
  await count(4);
  await expect(week).not.toBeChecked();
  await expect(cleared).toBeHidden();
});
