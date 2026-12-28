import type { Page } from "@playwright/test";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

/**
 * Controls of the sheet or screen on top that answer over less than 44 × 44.
 * Walks outward from the middle of each in steps of half a pixel for as long as
 * a tap would still reach it. Half a pixel is lost to rounding.
 */
const tooSmall = async (page: Page) => {
  // The spot of the last tap is covered for a moment, against a second one.
  await expect(page.locator(".ui-tapped")).toHaveCount(0);
  return page.evaluate(() => {
    const root = [...document.querySelectorAll("dialog[open]")].at(-1);
    const small: string[] = [];
    for (const el of (root ?? document).querySelectorAll<HTMLElement>(
      "button, a[href], summary, input",
    )) {
      if (el.closest("[inert], [aria-hidden=true]") || !el.checkVisibility())
        continue;
      // A tap anywhere in a number's well opens it.
      const zone = el.closest(".wk-step-value, label") ?? el;
      if (zone.getBoundingClientRect().width < 3) continue;
      let pane = zone.parentElement;
      while (pane && !/auto|scroll|clip/.test(getComputedStyle(pane).overflowY))
        pane = pane.parentElement;
      const edge = pane?.getBoundingClientRect();
      const lies = zone.getBoundingClientRect();
      if (
        lies.top < Math.max(0, edge?.top ?? 0) ||
        lies.bottom > Math.min(innerHeight, edge?.bottom ?? innerHeight)
      )
        zone.scrollIntoView({ block: "center" });
      const box = zone.getBoundingClientRect();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      const reach = (dx: number, dy: number) => {
        let far = 0;
        for (; far < 24; far += 0.5) {
          const [px, py] = [x + dx * (far + 0.5), y + dy * (far + 0.5)];
          const hit = document.elementFromPoint(px, py);
          if (!hit || !zone.contains(hit)) break;
        }
        return far;
      };
      const width = reach(-1, 0) + reach(1, 0);
      const height = reach(0, -1) + reach(0, 1);
      if (width < 43.5 || height < 43.5)
        small.push(
          `${el.getAttribute("aria-label") ?? el.textContent} ${width} × ${height}`,
        );
    }
    return small;
  });
};
const enlarge = (page: Page, scale: number) =>
  page.evaluate(
    (size) => (document.documentElement.style.fontSize = `${size}%`),
    scale * 100,
  );

async function everywhere(app: App, what: string) {
  for (const scale of [1, 2]) {
    await enlarge(app.page, scale);
    await app.page.waitForTimeout(250);
    expect(await tooSmall(app.page), `${what} at ${scale * 100}%`).toEqual([]);
  }
  await enlarge(app.page, 1);
  await app.page.waitForTimeout(250);
}

for (const [width, height] of [
  [390, 844],
  [320, 568],
])
  test.describe(`${width} × ${height}`, () => {
    test.use({ viewport: { width, height } });

    test("every control of a workout and its finish answers over 44 × 44", async ({
      app,
    }) => {
      const { page, setup, workout } = app;
      const [day] = await setup.shortPlan(2);
      await app.start(day.name);
      await everywhere(app, "a fresh workout");
      const over = async (what: string, close = "Close") => {
        await everywhere(app, what);
        await page
          .getByRole("dialog")
          .getByRole("button", { name: close })
          .click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      };
      await app.button(/Show details$/).click();
      await over("target details");
      await app.button(/Show all exercises$/).click();
      await over("the exercise list");
      await app.button("Set options").click();
      await over("the options of a set");

      await workout.log(1, { kg: "60", rir: "2" });
      await everywhere(app, "a rest");
      await workout.log(2, { reps: "2" });
      const asked = app.sheet("What ended set 2?");
      await expect(asked).toBeVisible();
      await everywhere(app, "the question after a short set");
      await asked.getByRole("button", { name: "Discomfort" }).click();
      await asked.getByRole("button", { name: "Continue" }).click();
      await expect(app.button(/^Limit /)).toBeVisible();
      await everywhere(app, "a limit");
      await app.button("Finish").click();
      await over("finishing early", "Keep training");

      await app.button("Set options").click();
      await app.button(/^End this exercise/).click();
      await expect(workout.weight).toHaveCount(0);
      await everywhere(app, "an exercise that is done");
      await app.button("Finish").click();
      await app.button(/^Finish and skip/).click();
      await expect(app.button("Done")).toBeVisible();
      await everywhere(app, "the summary");
    });

    test("a one-arm lift comes after recovery, and still answers over 44 × 44", async ({
      app,
    }) => {
      const { setup, workout } = app;
      const days = await setup.shortPlan(1);
      await app.tab("Plan");
      await app.button("Edit plan and goals").click();
      for (const { name } of days) {
        const sheet = await app.editor.openDay(name);
        const old = await sheet.lifts();
        await sheet.add("One-Arm Dumbbell Row");
        for (const lift of old) await sheet.remove(lift.name);
        await sheet.done();
      }
      await app.button("Save changes").click();
      await app.tab("Today");
      await app.start(days[0].name);
      await workout.log(1, { kg: "42.5", rir: "2" });
      await app.button("Finish").click();
      await app.button(/^Finish and skip/).click();
      await app.button("Done").click();
      // Recovery is asked for from the second time on.
      await app.start(days[1].name);
      await expect(app.page.getByText("Back recovery")).toBeVisible();
      await everywhere(app, "both sides");
      await app.button("Unequal").click();
      await everywhere(app, "unequal sides");
      await app.button("Both sides").click();
      await workout.log(1, { kg: "42.5", reps: "2" });
      const asked = app.sheet("What ended set 1?");
      await asked.getByRole("button", { name: "Discomfort" }).click();
      await asked.getByRole("button", { name: "Continue" }).click();
      await expect(app.button(/^Limit /)).toBeVisible();
      await everywhere(app, "a limit, with recovery below the sets");
    });
  });

test("a list that stops fitting by a few pixels can be scrolled again", async ({
  app,
}) => {
  const { page, setup } = app;
  const [day] = await setup.shortPlan(2);
  await app.start(day.name);
  const pane = page.locator(".wk-top");
  await expect(pane).toHaveAttribute("data-fits");
  const room = await pane.evaluate(
    (node) =>
      node.getBoundingClientRect().bottom -
      node.firstElementChild!.getBoundingClientRect().bottom,
  );
  // Less than the space below the last control, which is all that was looked at.
  await page.setViewportSize({ width: 390, height: 844 - room - 4 });
  await expect(pane).not.toHaveAttribute("data-fits");
  expect(await tooSmall(page)).toEqual([]);
});
