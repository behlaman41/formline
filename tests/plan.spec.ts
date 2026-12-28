import { expect, test } from "./support/test";
import type { App } from "./support/app";

/** A new plan of four days, saved, with its editor open. */
async function openEditor(app: App) {
  const { setup } = app;
  await app.open();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await setup.build();
  await app.button("Accept plan").click();
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  await expect(app.button("Save changes")).toBeVisible();
}

test("the system's Back asks before it leaves unsaved plan edits", async ({
  app,
}) => {
  const { page, editor } = app;
  await openEditor(app);
  const [first] = await editor.dayNames();

  // Nothing changed, so there is nothing to ask.
  await page.goBack();
  await expect(app.region("Workouts")).toBeVisible();
  await expect(app.button("Edit plan and goals")).toBeVisible();

  await app.button("Edit plan and goals").click();
  let day = await editor.openDay(first);
  day = await day.rename("Heavy day");
  // Back closes the sheet first, and only then asks.
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const ask = app.sheet("Discard your changes?");
  await page.goBack();
  await expect(ask).toBeVisible();
  // Back again keeps editing, and it asks every time.
  await page.goBack();
  await expect(ask).toHaveCount(0);
  expect((await editor.dayNames())[0]).toBe("Heavy day");
  await page.goBack();
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Keep editing" }).click();

  // The goals belong to the same edit. Back returns to the plan from there.
  await app.button("Edit time").click();
  await expect(app.heading("Plan your time")).toBeVisible();
  await page.goBack();
  expect((await editor.dayNames())[0]).toBe("Heavy day");

  await page.goBack();
  await ask.getByRole("button", { name: "Discard changes" }).click();
  await expect(app.button("Edit plan and goals")).toBeVisible();
  await expect(page.locator(".fl-day-name").first()).toHaveText(first);
  // The way back is as it was before the edit.
  await app.tab("Today");
  await expect(app.button(`Start ${first}`)).toBeVisible();
});

test("workouts move by arrow or by place, and say which day they took", async ({
  app,
}) => {
  const { page, editor } = app;
  await openEditor(app);
  const [one, two, three, four] = await editor.dayNames();
  await expect(page.getByText(/^(Mon|Rest)/)).toHaveCount(0);
  await app.button("Reorder").click();
  await app.button(`Move ${one} later`).press("Enter");
  await expect(page.getByText(`${one} moved to Day 2.`)).toBeAttached();
  await expect(app.button(`Move ${one} later`)).toBeFocused();

  await app.button(`Day 4, ${four}`).click();
  await app.button(`Move ${four} to Day 1`).click();
  await expect(page.getByText(`${four} moved to Day 1.`)).toBeAttached();
  await expect(app.button(`Day 1, ${four}`)).toBeFocused();
  expect(await editor.dayNames()).toEqual([four, two, one, three]);
  await app.button("Done").click();
  await app.button("Save changes").click();
  await app.tab("Plan");
  await expect(page.locator(".fl-day-name")).toHaveText([
    four,
    two,
    one,
    three,
  ]);
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const)
  test(`changing sets never moves the stepper at ${width} px`, async ({
    app,
  }) => {
    const { page, editor } = app;
    await page.setViewportSize({ width, height });
    await openEditor(app);
    const [first] = await editor.dayNames();
    const { dialog } = await editor.openDay(first);
    const names = dialog.getByRole("button", { name: / sets? · / });
    await names.nth(1).click();
    const more = dialog.getByRole("button", { name: "More sets" });
    const at = async () => (await more.boundingBox())!.y;
    const before = await at();
    const seen = new Set<string>();
    for (let i = 0; i < 5; i++) {
      await more.click();
      seen.add(
        (await dialog.locator(".fs-time").innerText()).replace(/\d+/g, "n"),
      );
      expect(await at()).toBeCloseTo(before, 0);
    }
    // It went from within the limit to over it on the way.
    expect([...seen].at(-1)).toContain("n min over");

    // Opening another lift leaves the tapped row where it is.
    const third = names.nth(2);
    await third.scrollIntoViewIfNeeded();
    const top = (await third.boundingBox())!.y;
    await third.click();
    expect((await third.boundingBox())!.y).toBeCloseTo(top, 0);
  });

test("an edit is told where it was made, with its undo", async ({ app }) => {
  const { page } = app;
  await openEditor(app);
  const dialog = page.getByRole("dialog");
  const undo = page.getByRole("status").getByRole("button", { name: "Undo" });
  const days = page.locator(".fs-session");
  const count = await days.count();
  const place = days.nth(1);
  const top = (await place.boundingBox())!.y;
  await place.click();

  // A removed lift leaves its line, and Undo brings the row back under it.
  const rows = dialog.locator(".fs-lift-name");
  const names = await rows.locator("b").allInnerTexts();
  await rows.nth(1).press("Enter");
  await dialog
    .getByRole("button", { name: "Remove", exact: true })
    .press("Enter");
  await expect(dialog.getByText(`${names[1]} removed`).first()).toBeVisible();
  await expect(undo).toBeFocused();
  await undo.press("Enter");
  await expect(rows.locator("b")).toHaveText(names);
  await expect(rows.nth(1)).toBeFocused();

  // The next change takes the offer away, and moves nothing under the finger.
  await rows.nth(1).click();
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await rows.nth(1).click();
  const more = dialog.getByRole("button", { name: "More sets" });
  const y = (await more.boundingBox())!.y;
  await more.click();
  await expect(undo).toHaveCount(0);
  expect((await more.boundingBox())!.y).toBeCloseTo(y, 0);

  // A removed workout leaves its line in the plan.
  await dialog.getByRole("button", { name: "Remove day" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(days).toHaveCount(count - 1);
  await expect(undo).toBeInViewport({ ratio: 1 });
  expect(Math.abs((await undo.boundingBox())!.y - top)).toBeLessThan(70);
  await undo.click();
  await expect(days).toHaveCount(count);
});

test("a change to the deload is told at the block it changes", async ({
  app,
}) => {
  const { page } = app;
  await openEditor(app);
  await app.button("Cancel").click();
  await app.region("Block").getByRole("button").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Skip the deload/ })
    .first()
    .click();
  const said = app.region("Block").getByRole("status");
  await expect(said.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(page.locator(".fl-toast")).toHaveCount(0);
});
