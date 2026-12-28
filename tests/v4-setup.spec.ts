import type { Page } from "@playwright/test";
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
  await app.button("Edit time").click();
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
