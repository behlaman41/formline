import type { Locator } from "@playwright/test";
import { expect, test } from "./support/test";

/** The button names the action. The numbers beside it are for the eyes. */
const echo = ".wk-log-btn .wk-echo";

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
]) {
  test.describe(`${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("Log shows exactly what it would record", async ({ app }, info) => {
      const { page, setup, workout } = app;
      const [day] = await setup.shortPlan(2);
      const [lift, following] = day.lifts;
      await app.start(day.name);
      const live = page.locator(echo);
      const log = app.button("Log set 1");

      // A blank weight is asked for, and no effort is assumed.
      await expect(live).toHaveText("Add weight");
      await workout.fill({ kg: "102,5", reps: "9" });
      await expect(live).toHaveText("102.5kg×9");
      await app.button(/^Increase weight by/).click();
      await expect(live).toHaveText(/^10[3-9](\.\d+)?kg×9$/);
      await app.button("Decrease reps by 1").click();
      await expect(live).toHaveText(/×8$/);
      await workout.fill({ kg: "102.5", rir: "4+" });
      await expect(live).toHaveText("102.5kg×84+ RIR");
      await workout.fill({ rir: "Not sure" });
      await expect(live).toHaveText("102.5kg×8Not sure");
      // The values add nothing to the accessible name, and nothing is cut off.
      await expect(log).toBeVisible();
      expect(await log.evaluate((x) => x.scrollWidth <= x.clientWidth)).toBe(
        true,
      );

      await workout.fill({ reps: "15", rir: "2" });
      await log.click();
      await expect(workout.set(1)).toHaveAccessibleName(
        /^Set 1, logged\. 102\.5 kg × 15, 2 in reserve/,
      );
      await expect(live).toHaveText(/^102\.5kg×\d+$/);
      await expect(app.button("Undo set 1 logged")).toBeInViewport({
        ratio: 1,
      });
      // Wide enough for a thumb, and the set being logged is not covered.
      for (const effort of ["0", "4+", "Not sure"] as const) {
        const box = (await workout.effort(effort).boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.9);
      }
      await expect(workout.set(2)).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("editor.png") });

      const next = app.button("Next exercise");
      await expect(next).toHaveAccessibleDescription(
        `${following.name}, ${following.sets} sets of ${await next
          .locator(".wk-figure")
          .innerText()
          .then((text) => text.split("×")[1].trim())}`,
      );
      await next.click();
      await expect(app.heading(following.name)).toBeVisible();
      await expect(next).toBeDisabled();
      await app.button("Previous exercise").click();
      await expect(app.heading(lift.name)).toBeVisible();

      await app.button(/Show all exercises$/).click();
      const sheet = app.sheet("Today’s exercises");
      await expect(sheet).toContainText(`1 of ${lift.sets} sets`);
      await page.screenshot({ path: info.outputPath("exercises.png") });
      await sheet.getByRole("button", { name: following.name }).click();
      await expect(app.heading(following.name)).toBeVisible();
    });
  });
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
]) {
  test(`uneven sides stay readable at ${viewport.width} px`, async ({
    app,
  }, info) => {
    const { page, setup, workout } = app;
    await page.setViewportSize(viewport);
    const [day] = await setup.shortPlan(1);
    await app.tab("Plan");
    await app.button("Edit plan and goals").click();
    const sheet = await app.editor.openDay(day.name);
    await sheet.add("One-Arm Dumbbell Row");
    for (const { name } of day.lifts) await sheet.remove(name);
    await sheet.done();
    await app.button("Save changes").click();
    await app.tab("Today");
    await app.start(day.name);

    await workout.log(1, { kg: "102.5", rir: "2" });
    await app.button("Unequal").click();
    await page.getByRole("textbox", { name: "Left reps" }).fill("12");
    await page.getByRole("textbox", { name: "Right reps" }).fill("");
    await workout.fill({ rir: "Not sure" });
    await expect(page.locator(echo)).toHaveText("102.5kg×L 12 R –Not sure");
    await app.button("Log set 2").click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(workout.set(2)).toBeInViewport({ ratio: 0.99 });
    await expect(app.button("Log set 2")).toBeInViewport({ ratio: 1 });
    const cut = await page
      .locator(".wk-editor")
      .evaluate((editor) =>
        [...editor.querySelectorAll("input, .wk-step-value, .wk-log-btn")]
          .filter((x) => x.scrollWidth > x.clientWidth)
          .map((x) => x.className || x.getAttribute("name")),
      );
    await page.screenshot({ path: info.outputPath("uneven.png") });
    expect(cut).toEqual([]);
  });
}

/**
 * Which points of an Undo a thumb would miss. The corners are round, so theirs
 * are 3 px in. The other points are 1 px in, also on the line it sits on.
 */
const missed = (undo: Locator) =>
  undo.evaluate((button) => {
    const line = button.closest(".ui-status")!;
    const at = (node: Element, x: number, y: number) =>
      node.contains(document.elementFromPoint(x, y));
    const { left, right, top, bottom } = button.getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    const row = line.getBoundingClientRect();
    const points = {
      center: at(button, x, y),
      top: at(button, x, top + 1),
      bottom: at(button, x, bottom - 1),
      left: at(button, left + 1, y),
      right: at(button, right - 1, y),
      "top left": at(button, left + 3, top + 3),
      "top right": at(button, right - 3, top + 3),
      "bottom left": at(button, left + 3, bottom - 3),
      "bottom right": at(button, right - 3, bottom - 3),
      "line above": at(line, (row.left + row.right) / 2, row.top + 1),
      "line below": at(line, (row.left + row.right) / 2, row.bottom - 1),
    };
    return Object.entries(points)
      .filter(([, hit]) => !hit)
      .map(([name]) => name);
  });

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
])
  for (const text of ["100%", "200%"])
    test(`Undo of a removed exercise clears the time bar at ${viewport.width} px and ${text} text`, async ({
      app,
    }, info) => {
      const { page, setup, editor } = app;
      await page.setViewportSize(viewport);
      await app.open();
      await setup.suggest();
      await setup.next("Set muscle priorities");
      await setup.next("Plan your time");
      await setup.next("Equipment and effort");
      await setup.build();
      await page.evaluate(
        (text) => (document.documentElement.style.fontSize = text),
        text,
      );
      const [name] = await editor.dayNames();
      const { dialog } = await editor.openDay(name);
      const rows = dialog.locator(".fs-lift[data-item]");
      const names = await rows.locator(".fs-lift-name b").allInnerTexts();
      // All open, so there is enough below to scroll any row out of view.
      for (const row of await rows.all())
        await row.locator(".fs-lift-name").click();

      const undo = dialog.getByRole("button", { name: "Undo", exact: true });
      // Where the message lands before the app scrolls to it.
      for (const [i, place] of [
        [1, "above the sheet"],
        [2, "behind the bar"],
      ] as const) {
        const remove = rows
          .nth(i)
          .getByRole("button", { name: "Remove", exact: true });
        // The message takes the top of the row, while Remove is at its end.
        const before = await remove.evaluate((button, place) => {
          const row = button.closest(".fs-lift")!;
          const pane = button.closest(".ui-panel-body")!;
          const bar = pane.querySelector(".fs-time")!;
          const top = (node: Element) => node.getBoundingClientRect().top;
          pane.scrollTop +=
            place === "above the sheet"
              ? top(button) - bar.getBoundingClientRect().bottom - 8
              : top(row) - top(pane) - 2;
          const box = button.getBoundingClientRect();
          return {
            row: top(row) - top(pane),
            bar: bar.getBoundingClientRect().bottom - top(pane),
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
          };
        }, place);
        if (place === "above the sheet") expect(before.row).toBeLessThan(-1);
        else {
          expect(before.row).toBeGreaterThanOrEqual(0);
          expect(before.row).toBeLessThan(before.bar - 4);
        }

        // Touches at a point, since a locator would scroll there by itself.
        await page.touchscreen.tap(before.x, before.y);
        await expect(dialog.getByText(`${names[i]} removed`)).toBeAttached();
        await expect.poll(() => missed(undo), { message: place }).toEqual([]);
        await expect(undo).toBeInViewport({ ratio: 1 });
        await page.screenshot({
          path: info.outputPath(`${place.replaceAll(" ", "-")}.png`),
        });
        const box = (await undo.boundingBox())!;
        await page.touchscreen.tap(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        await expect(undo).toHaveCount(0);
        await expect(rows.locator(".fs-lift-name b")).toHaveText(names);
      }
    });
