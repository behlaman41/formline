// Faults the last design review left open. One test each, at the sizes and the
// text at which they showed.
import type { Locator, Page } from "@playwright/test";
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const SMALL = { width: 320, height: 568 };
const PHONE = { width: 390, height: 844 };
const HOUR = 3_600_000;

const large = (page: Page) =>
  page.evaluate(() => (document.documentElement.style.fontSize = "200%"));

/** Workouts of one day, two days apart, the last of them still to do. */
function trained(
  lifts: Parameters<typeof handPlan>[0],
  count: number,
  buildingPasses = 4,
): State {
  const now = Date.now();
  let state = fresh(
    handPlan(lifts, { buildingPasses }),
    now - 48 * (count + 1) * HOUR,
  );
  for (let i = 0; i < count; i++) {
    const at = now - 48 * (count - i) * HOUR;
    state = start(state, at);
    for (const entry of state.active!.entries)
      entry.sets = entry.sets.map(() => ({ kg: 60, reps: 8, rir: 2 }));
    state = finish(state, at + HOUR);
  }
  return state;
}

/** A workout of one lift whose sets start from what was done last time. */
function repeating(lift = "barbell-bench-press"): State {
  const state = start(trained({ Upper: [[lift, 4]] }, 1), Date.now());
  Object.assign(state.active!.entries[0]!.target, { kg: 60, reps: 8 });
  return state;
}

async function open(app: App, state: State) {
  await app.open();
  await app.chooseBackup({ name: "polish.json", content: exportData(state) });
  await expect(app.page.locator(".ui-tapped")).toHaveCount(0);
}

const box = async (node: Locator) => (await node.boundingBox())!;

for (const [viewport, zoom] of [
  [PHONE, false],
  [SMALL, false],
  [SMALL, true],
] as const)
  test(`a past workout never parts a number from its unit (${viewport.width}${zoom ? ", 200% text" : ""})`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    await open(app, trained({ Upper: [["barbell-bench-press", 21]] }, 1));
    await app.tab("History");
    await page.getByRole("button", { name: /Upper/ }).first().click();
    const meta = page.locator(".fl-meta");
    await expect(meta).toContainText("21 sets · 60 min");
    if (zoom) await large(page);
    const lines = await meta.evaluate((node) => {
      const text = node.textContent!;
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const tops: number[] = [];
      while (walker.nextNode()) {
        const part = walker.currentNode as Text;
        for (let i = 0; i < part.length; i++) {
          const range = document.createRange();
          range.setStart(part, i);
          range.setEnd(part, i + 1);
          tops.push(Math.round(range.getBoundingClientRect().top));
        }
      }
      const at = (words: string) => {
        const from = text.indexOf(words);
        return new Set(
          [...words].flatMap((c, i) => (c === " " ? [] : [tops[from + i]])),
        );
      };
      return {
        sets: [...at("21 sets")],
        minutes: [...at("60 min")],
        week: [...at("Week 1")],
      };
    });
    expect(lines.sets).toHaveLength(1);
    expect(lines.minutes).toHaveLength(1);
    // What was done has a line of its own.
    expect(lines.sets[0]).toBeGreaterThan(lines.week[0]!);
    if (!zoom) expect(lines.sets).toEqual(lines.minutes);
  });

test("a weight and reps like last time are not said once more", async ({
  app,
}) => {
  const { page, workout } = app;
  await open(app, repeating());
  await expect(workout.weight).toHaveValue("60");
  await expect(workout.reps).toHaveValue("8");
  const context = page.locator(".wk-context");
  await expect(context).toHaveText("Same as last time, at 2 RIR");
  // Any other number is compared with the one from last time.
  await workout.fill({ kg: "62.5" });
  await expect(context).toHaveText(/^Last time 60 kg×8 2 RIR\+2\.5 kg$/);
  await workout.fill({ kg: "60", reps: "7" });
  await expect(context).toHaveText(/^Last time 60 kg×8 2 RIR$/);
  await workout.fill({ reps: "8" });
  await expect(context).toHaveText("Same as last time, at 2 RIR");
  // Log says what it stores, whatever is said above it.
  await expect(page.locator(".wk-log-btn .wk-echo")).toHaveText("60kg×8");
});

test("a row with unequal sides says each count once", async ({ app }) => {
  const { page, workout } = app;
  await open(app, repeating("dumbbell-row"));
  await app.button("Unequal").click();
  await page.getByRole("textbox", { name: "Right reps" }).fill("6");
  const load = workout.set(1).locator(".wk-log-main");
  await expect(load).toHaveText("60 kg × L 8, R 6");
  await expect(workout.set(1)).toHaveAccessibleName(
    /^Set 1, current\. 60 kg × 6, L 8, R 6\./,
  );
  // In large text the counts go below the weight, and not out of the row.
  await page.setViewportSize(SMALL);
  await large(page);
  const row = await box(workout.set(1));
  for (const part of await load.locator("span").all()) {
    const { x, width } = await box(part);
    expect(x + width).toBeLessThanOrEqual(row.x + row.width - 12);
  }
});

test("the line under the name has air above and below it at 320 px", async ({
  app,
}) => {
  const { page, workout } = app;
  await page.setViewportSize(SMALL);
  await open(app, repeating());
  await workout.log(1, { rir: "2" });
  const pane = page.locator(".wk-top");
  await expect(workout.set(2)).toBeInViewport({ ratio: 1 });
  expect(await pane.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  const gaps = await page.evaluate(() => {
    const words = (css: string) => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(css)!);
      return range.getBoundingClientRect();
    };
    const line = document
      .querySelector(".wk-name")!
      .getBoundingClientRect().bottom;
    return {
      above: line - words(".wk-name > span").bottom,
      below: words(".wk-target b").top - line,
    };
  });
  // Lines of text are not whole pixels high.
  expect(gaps.above).toBeGreaterThanOrEqual(3);
  expect(gaps.below).toBeGreaterThanOrEqual(4);
});

for (const way of ["covers the page", "shortens the window"])
  for (const [viewport, keys, zoom] of [
    [PHONE, 336, false],
    [SMALL, 260, false],
    [SMALL, 260, true],
  ] as const)
    test(`Log is in reach while typing with a keyboard that ${way} (${viewport.width}${zoom ? ", 200% text" : ""})`, async ({
      app,
    }) => {
      const { page, workout } = app;
      await page.setViewportSize(viewport);
      await open(app, repeating());
      if (zoom) await large(page);
      await page.evaluate(() => {
        const view = window.visualViewport!;
        let covered = 0;
        Object.defineProperty(view, "height", {
          configurable: true,
          get: () => innerHeight - covered,
        });
        Object.assign(window, {
          cover: (px: number) => {
            covered = px;
            view.dispatchEvent(new Event("resize"));
          },
        });
      });
      const keyboard = async (up: boolean) => {
        if (way === "covers the page")
          await page.evaluate(
            (px) => Reflect.get(window, "cover")(px),
            up ? keys : 0,
          );
        else
          await page.setViewportSize({
            ...viewport,
            height: viewport.height - (up ? keys : 0),
          });
        await page.waitForTimeout(250);
      };
      const log = page.locator(".wk-log-btn");
      const left = viewport.height - keys;
      const rest = await box(log);
      const wells = page.locator(".wk-step-value");
      for (const [n, field] of [workout.weight, workout.reps].entries()) {
        const before = zoom ? null : await box(field);
        await field.tap();
        // The layout for typing alone moves nothing.
        if (before) expect(await box(field)).toEqual(before);
        if (!zoom) expect(await box(log)).toEqual(rest);
        await keyboard(true);
        const button = await box(log);
        const well = await box(wells.nth(n));
        expect(button.y + button.height).toBeLessThanOrEqual(left);
        expect(button.height).toBeGreaterThanOrEqual(44);
        // All of the number, and Log is not over it.
        expect(well.y).toBeGreaterThanOrEqual(0);
        expect(well.y + well.height).toBeLessThanOrEqual(button.y + 0.5);
        await page.keyboard.type(n ? "9" : "72.5");
        // Neither moves while it is typed.
        expect(await box(log)).toEqual(button);
        expect(await box(wells.nth(n))).toEqual(well);
        if (n === 1) break;
        await page.keyboard.press("Enter");
        await keyboard(false);
      }
      // Straight from one number to the other, with the keyboard still there.
      await wells
        .nth(0)
        .evaluate((well) => well.scrollIntoView({ block: "nearest" }));
      await expect(page.locator(".ui-tapped")).toHaveCount(0);
      await workout.weight.tap();
      await expect(workout.weight).toBeFocused();
      const back = await box(wells.nth(0));
      expect(back.y).toBeGreaterThanOrEqual(
        (await box(page.locator(".wk-editor"))).y,
      );
      expect(back.y + back.height).toBeLessThanOrEqual(
        (await box(log)).y + 0.5,
      );
      await page.screenshot({ path: test.info().outputPath("typing.png") });
      await log.tap();
      await expect(workout.set(1)).toHaveAccessibleName(
        /^Set 1, logged\. 72\.5 kg × 9/,
      );
      await keyboard(false);
      if (!zoom) expect(await box(log)).toEqual(rest);
    });

for (const viewport of [SMALL, PHONE])
  test(`no answer of the trend switch touches its plate at 200% text (${viewport.width})`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    await open(app, trained({ Upper: [["barbell-bench-press", 3]] }, 3));
    await app.tab("History");
    await page.getByRole("link", { name: "Exercises" }).click();
    await page.getByRole("button", { name: /Barbell Bench Press/ }).click();
    const cells = page
      .getByRole("radiogroup", { name: "Measure" })
      .locator(".ui-cell");
    await expect(cells).toHaveCount(3);
    await large(page);
    for (const cell of await cells.all()) {
      const air = await cell.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node.querySelector("span")!);
        const words = range.getBoundingClientRect();
        const plate = node.getBoundingClientRect();
        return Math.min(words.left - plate.left, plate.right - words.right);
      });
      expect(air).toBeGreaterThanOrEqual(4);
    }
  });

for (const viewport of [SMALL, PHONE])
  test(`Block complete rests on its action, with nothing lost (${viewport.width})`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    await open(app, trained({ Upper: [["barbell-bench-press", 4]] }, 4, 3));
    await expect(app.heading("Block complete")).toBeVisible();
    await expect(page.locator(".td-totals")).toContainText(
      /Sets by week: \d+(, \d+){3}/,
    );
    const last = app.button("Look back at this block");
    await last.scrollIntoViewIfNeeded();
    const row = await box(last);
    const action = await box(app.button("Start next block"));
    expect(row.y + row.height).toBeLessThanOrEqual(action.y);
    if (viewport === PHONE) {
      // One pause between what was done and what is next, and none below.
      expect(action.y - (row.y + row.height)).toBeLessThanOrEqual(24);
      const bars = page.locator(".td-shape i");
      await expect(bars).toHaveCount(4);
      const heights = await bars.evaluateAll((all) =>
        all.map((bar) => bar.getBoundingClientRect().height),
      );
      // The deload is the lowest.
      expect(Math.min(...heights)).toBe(heights[3]);
      expect(heights[3]).toBeLessThan(heights[2]!);
    } else await expect(page.locator(".td-shape")).toBeHidden();
  });

test("the bar of the plan editor says where each way out leads", async ({
  app,
}) => {
  const { page } = app;
  await open(app, trained({ Upper: [["barbell-bench-press", 3]] }, 1));
  await app.tab("Plan");
  const sizes = async (names: string[]) => {
    for (const viewport of [PHONE, SMALL]) {
      await page.setViewportSize(viewport);
      for (const zoom of [false, true]) {
        if (zoom) await large(page);
        let edge = 0;
        for (const name of names) {
          const at = await box(app.button(name));
          expect(at.x).toBeGreaterThanOrEqual(edge);
          edge = at.x + at.width;
        }
        expect(edge).toBeLessThanOrEqual(viewport.width);
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = ""));
    }
  };
  // One way out of the plan in use, to where it was opened.
  await app.button("Edit plan and goals").click();
  await expect(app.button("Cancel")).toHaveCount(0);
  await sizes(["Plan"]);
  await app.button(/^Edit goal/).click();
  // One button for one way: here the step before is the plan itself.
  await expect(app.button("Edit plan")).toHaveCount(1);
  await app.setup.next("Set muscle priorities");
  await sizes(["Goal", "Edit plan"]);
  await app.setup.next("Plan your time");
  await sizes(["Priorities", "Edit plan"]);
  await app.button("Edit plan").click();
  await app.button("Plan").click();
  await expect(app.button("Edit plan and goals")).toBeVisible();

  // A new plan has a step behind it as well, so Cancel is marked as leaving.
  await app.setup.another();
  await app.setup.next("Set muscle priorities");
  await app.setup.next("Plan your time");
  await app.setup.next("Equipment and effort");
  await app.setup.build();
  const cancel = app.button("Cancel");
  await expect(cancel).toHaveAccessibleDescription("Leaves without saving");
  await expect(cancel.locator(".lucide-x")).toBeVisible();
  await expect(app.button("Equipment").locator(".lucide-x")).toHaveCount(0);
  await sizes(["Equipment", "Cancel"]);
});
