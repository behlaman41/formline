// The oldest phones the app is for (iOS 15.4) have no container queries, which
// came with Safari 16 and Chrome 105. Here the stylesheet arrives with other
// names for them, so the browser drops what it does not know, as those do, and
// answers `@supports` by itself.
import type { Locator, Page } from "@playwright/test";
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const HOUR = 3_600_000;
const PHONE = { width: 390, height: 844 };
const SMALL = { width: 320, height: 568 };

/** Workouts of one lift, two days apart, the last of them still to do. */
function trained(count: number, lift = "barbell-bench-press"): State {
  const now = Date.now();
  let state = fresh(
    handPlan({ Upper: [[lift, 4]] }, { buildingPasses: 3 }),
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

function lifting(lift?: string): State {
  const state = start(trained(1, lift), Date.now());
  Object.assign(state.active!.entries[0]!.target, { kg: 60, reps: 8 });
  return state;
}

const containerRules = (page: Page) =>
  page.evaluate(() => {
    const count = (rules: CSSRuleList): number =>
      [...rules].reduce(
        (sum, rule) =>
          sum +
          Number(rule.constructor.name === "CSSContainerRule") +
          count((rule as CSSGroupingRule).cssRules ?? []),
        0,
      );
    return [...document.styleSheets].reduce(
      (sum, sheet) => sum + count(sheet.cssRules),
      0,
    );
  });

async function open(app: App, state: State, old = true) {
  const { page } = app;
  if (old)
    await page.context().route("**/*.css", async (route) => {
      const response = await route.fetch();
      const css = (await response.text())
        .replace(/@container\b/g, "@x-container")
        .replace(/\bcontainer(-type)?:/g, "x-container$1:")
        .replace(/(\d)cq(i|b|w|h)\b/g, "$1xq$2");
      await route.fulfill({ response, body: css });
    });
  await app.open();
  if (old) expect(await containerRules(page)).toBe(0);
  else expect(await containerRules(page)).toBeGreaterThan(0);
  await app.chooseBackup({ name: "older.json", content: exportData(state) });
  await expect(page.locator(".ui-tapped")).toHaveCount(0);
}

/** Where the words of an element are, whatever the size of its box. */
const words = (node: Locator) =>
  node.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    return { left, right, top, bottom };
  });

async function inside(node: Locator, frame: Locator) {
  const text = await words(node);
  const box = (await frame.boundingBox())!;
  expect(text.left).toBeGreaterThanOrEqual(box.x - 0.5);
  expect(text.right).toBeLessThanOrEqual(box.x + box.width + 0.5);
}

/** Both ways in which text gets large: the size set in the browser, which only
 * Chrome lets a test set, and a zoomed page, which is a narrower one. */
const LARGE = [
  { name: "text at 200% on 390", viewport: PHONE, font: 32 },
  { name: "text at 200% on 320", viewport: SMALL, font: 32 },
  { name: "a page zoomed to 240", viewport: { width: 240, height: 720 } },
];

for (const { name, viewport, font } of LARGE) {
  const enlarge = async (page: Page) => {
    await page.setViewportSize(viewport);
    if (!font) return;
    const session = await page.context().newCDPSession(page);
    await session.send("Page.setFontSizes", {
      fontSizes: { standard: font, fixed: font },
    });
    await expect(page.locator("html")).toHaveCSS("font-size", `${font}px`);
  };

  test(`without container queries: Block complete and the tabs, ${name}`, async ({
    app,
    browserName,
  }) => {
    test.skip(!!font && browserName !== "chromium", "only Chrome sets this");
    const { page } = app;
    await open(app, trained(4));
    await expect(app.heading("Block complete")).toBeVisible();
    await expect(page.locator(".td-shape")).toBeVisible();
    await enlarge(page);
    await expect(page.locator(".td-shape")).toBeHidden();
    await expect(page.locator(".td-sums")).toBeVisible();
    const tabs = page.locator(".fl-tabs a");
    await expect(tabs).toHaveCount(4);
    for (const tab of await tabs.all()) await inside(tab, tab);
  });

  test(`without container queries: a workout, ${name}`, async ({
    app,
    browserName,
  }) => {
    test.skip(!!font && browserName !== "chromium", "only Chrome sets this");
    const { page, workout } = app;
    await open(app, lifting("dumbbell-row"));
    await app.button("Unequal").click();
    await page.getByRole("textbox", { name: "Right reps" }).fill("6");
    await enlarge(page);
    const row = workout.set(1);
    const load = row.locator(".wk-log-load");
    await expect(load).toHaveText("60 kg × L 8, R 6");
    for (const part of await load.locator(":scope > span").all())
      await inside(part, row);
    // Nothing in the bar at the top runs into what is next to it.
    const bar = await Promise.all(
      [".wk-back", ".wk-title", ".wk-finish"].map((css) =>
        words(page.locator(css)),
      ),
    );
    expect(bar[0]!.right).toBeLessThanOrEqual(bar[1]!.left);
    expect(bar[1]!.right).toBeLessThanOrEqual(bar[2]!.left);
    // Log says only what it does.
    const log = page.locator(".wk-log-btn");
    await expect(log.locator(".wk-echo")).toBeHidden();
    await inside(log, log);
  });

  test(`without container queries: the bar of the plan editor, ${name}`, async ({
    app,
    browserName,
  }) => {
    test.skip(!!font && browserName !== "chromium", "only Chrome sets this");
    const { page } = app;
    await open(app, trained(1));
    await app.tab("Plan");
    await app.button("Edit plan and goals").click();
    await enlarge(page);
    const middle = (await page.locator(".fs-nav-mid").boundingBox())!;
    expect(middle.width).toBeLessThanOrEqual(1);
    const goals = await words(app.button("Goals"));
    const cancel = await words(app.button("Cancel"));
    expect(goals.right).toBeLessThanOrEqual(cancel.left);
  });
}

test("without container queries the chosen answer still shows", async ({
  app,
}) => {
  const { page } = app;
  await open(app, lifting("dumbbell-row"));
  for (const name of ["Both sides", "Unequal", "One side"]) {
    const cell = app.button(name);
    await cell.click();
    await expect(cell).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(400);
    const box = (await cell.boundingBox())!;
    const plate = (await page
      .locator(".ui-rail", { has: cell })
      .locator(".ui-plate")
      .boundingBox())!;
    expect(Math.abs(plate.x - box.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(plate.width - box.width)).toBeLessThanOrEqual(1);
    expect(
      await cell.evaluate(
        (node) => getComputedStyle(node, "::before").boxShadow,
      ),
    ).toMatch(/ 2px inset$/);
  }
});

for (const old of [true, false])
  test(`a weight and one count share a line in large text (${old ? "without" : "with"} container queries)`, async ({
    app,
  }) => {
    const { page, workout } = app;
    await open(app, lifting(), old);
    // The effort beside them wants the same room.
    await workout.fill({ kg: "102.5", rir: "2" });
    await page.setViewportSize(SMALL);
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    const [weight, count] = await workout
      .set(1)
      .locator(".wk-log-load > span")
      .all();
    const a = await words(weight!);
    const b = await words(count!);
    expect(b.left).toBeGreaterThanOrEqual(a.right);
    expect(b.top).toBeLessThan(a.bottom);
  });
