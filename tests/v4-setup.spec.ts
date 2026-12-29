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
  await app.button("Back to plan").click();
  expect(await editor.dayNames()).toEqual([two, three, one]);
});

test("days close to the limit say so, and the notes match the Plan tab", async ({
  app,
}) => {
  const { page, setup, editor } = app;
  await app.open();
  await setup.choose("Goal", "Specialize");
  await setup.next("Specialize");
  await setup.focusTile("Side delts").click();
  await setup.focusTile("Calves").click();
  await setup.next("Plan your time");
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
  await app.button("Accept plan").click();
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
    .toBe(2);
  await page.goForward();
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Barbell" }),
  ).not.toBeChecked();
  await expect(leanRadio).toBeChecked();

  // Build -> Review -> system Back -> Step 4 -> system Forward -> Review.
  await setup.build();
  await expect(app.button("Accept plan")).toBeVisible();
  await back(page);
  await expect(app.heading("Equipment and effort")).toBeVisible();
  await expect(leanRadio).toBeChecked();
  await page.goForward();
  await expect(app.button("Accept plan")).toBeVisible();
});

test("New plan setup preserves choices across system Back/Forward and cancels cleanly", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.setup.shortPlan(1);
  await app.tab("Plan");
  await app.button("New plan").click();
  await app
    .sheet("Build a new plan?")
    .getByRole("button", { name: "Build a new plan" })
    .click();
  await expect(app.heading("Choose your goal")).toBeVisible();

  await setup.choose("Goal", "Specialize");
  await setup.next("Choose your focus");
  await setup.focusTile("Chest").click();
  await setup.next("Plan your time");
  const slider = page.getByRole("slider", { name: "Time per session" });
  await slider.fill("85");
  await expect(slider).toHaveAttribute("aria-valuetext", "85 minutes");

  // Back through every Setup step and out to Plan, then Forward all the way back.
  await back(page);
  await expect(app.heading("Choose your focus")).toBeVisible();
  await back(page);
  await expect(app.heading("Choose your goal")).toBeVisible();
  await back(page);
  await expect(app.button("New plan")).toBeVisible();

  await page.goForward();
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

  // Cancel from deep inside Setup unwinds cleanly back to Plan.
  await app.button("Cancel").click();
  await expect(app.button("New plan")).toBeVisible();
});

test("Goal Restore link aligns left and Priorities Off tiles center name and Off together", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();

  // Goal screen: Restore a backup text aligns left with the page heading.
  const headingBox = (await app.heading("Choose your goal").boundingBox())!;
  const restoreTextLeft = await app
    .button("Restore a backup")
    .evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().left;
    });
  expect(Math.abs(restoreTextLeft - headingBox.x)).toBeLessThanOrEqual(2);

  // Priorities: name and "Off" sit centered as a pair with equal space above and below.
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
  await app.button("New plan").click();
  await app
    .sheet("Build a new plan?")
    .getByRole("button", { name: "Build a new plan" })
    .click();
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
  await expect(app.button("Accept plan")).toBeVisible();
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
  await expect(app.button("New plan")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

/** Opens Setup for another plan, up to its last question. */
async function anotherPlan(app: App) {
  const { setup } = app;
  await app.tab("Plan");
  await app.button("New plan").click();
  await app
    .sheet("Build a new plan?")
    .getByRole("button", { name: "Build a new plan" })
    .click();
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
    await expect(app.button("Accept plan")).toHaveCount(0);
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
  await choose(app);
  await expectChosen(app);
  // Nothing is left to go back to here, so this leaves the app.
  await back(page);
  await expect(page).toHaveURL("about:blank");
  await page.goForward();
  await expect(app.heading("Choose your goal")).toBeVisible();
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
  await app.button("Accept plan").click();
  await expect(app.button(/^Start /)).toBeVisible();
  expect(await kept(page)).toBeNull();

  const another = async () => {
    await app.button("New plan").click();
    await app
      .sheet("Build a new plan?")
      .getByRole("button", { name: "Build a new plan" })
      .click();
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
