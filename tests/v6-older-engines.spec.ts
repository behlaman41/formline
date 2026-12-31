// The oldest phones the app is for (iOS 15.4) have no container queries, which
// came with Safari 16 and Chrome 105. Here the stylesheet arrives with other
// names for them, so the browser drops what it does not know, as those do, and
// answers `@supports` by itself. `overflow: clip` came with Safari 16 as well.
import type { Locator, Page } from "@playwright/test";
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, UPPER } from "./support/builder";
import { Finger } from "./support/finger";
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
        .replace(/(\d)cq(i|b|w|h)\b/g, "$1xq$2")
        .replace(/\b(overflow(-[xy])?):\s*clip\b/g, "x-$1:clip");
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
    const back = await words(app.button("Plan"));
    expect(back.right).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth),
    );
    await app.button(/^Edit goal/).click();
    await app.setup.next("Set muscle priorities");
    await app.setup.next("Plan your time");
    // The widest name of a step beside the way back to the plan.
    const step = await words(app.button("Priorities"));
    const editing = await words(app.button("Edit plan"));
    expect(step.right).toBeLessThanOrEqual(editing.left);
  });
}

for (const viewport of [PHONE, SMALL, { width: 240, height: 720 }])
  test(`without container queries: a swipe between the tabs at ${viewport.width} px`, async ({
    app,
  }) => {
    const { page } = app;
    const { width, height } = viewport;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize(viewport);
    await open(app, lifting());
    await page.getByRole("button", { name: /^Today, workout/ }).click();
    await expect(app.button("Resume workout")).toBeVisible();
    await page.waitForTimeout(900);

    const y = height / 2;
    const finger = new Finger(page);
    await finger.down([width - 40, y]);
    await finger.move([40, y], 160);
    const gone = 40 - (width - 40) + 6;
    // Both are as large as the space for them, side by side.
    await expect
      .poll(() =>
        page
          .locator("main")
          .evaluateAll((all) =>
            all.map((main) => main.getBoundingClientRect().x),
          ),
      )
      .toEqual([gone, gone + width]);
    // Each with what belongs to it: History has the open workout at its foot.
    const [left, right] = await Promise.all(
      [0, 1].map((at) => page.locator(".fl-host").nth(at).boundingBox()),
    );
    const bar = (await page.locator(".fl-tabs").boundingBox())!;
    await expect(page.locator(".fl-host > .fl-open")).toHaveCount(1);
    for (const { width: own, height: tall } of [left!, right!]) {
      expect(own).toBe(width);
      expect(tall).toBeCloseTo(bar.y, 0);
    }
    await finger.up();
    await expect(page.locator("main")).toHaveCount(1);
    const tab = page.locator(".fl-tabs a[aria-current]");
    await expect(tab).toHaveText("History");
    const mark = page.locator(".fl-tabs-mark");
    // Where the names take two rows the tab itself is filled.
    if (width === 240) await expect(mark).toBeHidden();
    else {
      const middle = (box: { x: number; width: number } | null) =>
        box!.x + box!.width / 2;
      await expect
        .poll(async () =>
          Math.abs(
            middle(await mark.boundingBox()) - middle(await tab.boundingBox()),
          ),
        )
        .toBeLessThan(1);
    }
    expect(
      await page.locator(".fl-deck").evaluate((deck) => deck.scrollLeft),
    ).toBe(0);
  });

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

/* The split builder */

/** Buttons whose words run out of them, and titles that leave the screen. */
const spilled = (page: Page) =>
  page.evaluate(() => {
    const top = document.querySelector("dialog[open]") ?? document.body;
    return [...top.querySelectorAll("button, label, h1, h2, summary")].flatMap(
      (node) => {
        const box = node.getBoundingClientRect();
        // Words that are only read aloud are cut off on purpose.
        if (box.width < 2 || box.height < 2) return [];
        const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let text; (text = walk.nextNode());) {
          // A dot between two facts waits behind the edge when they wrap.
          if (/^[\s·]*$/.test(text.textContent!)) continue;
          const parent = text.parentElement!.getBoundingClientRect();
          if (parent.width < 2 || parent.height < 2) continue;
          range.selectNodeContents(text);
          for (const { left, right } of range.getClientRects())
            if (
              left < Math.max(box.left, 0) - 1 ||
              right > Math.min(box.right, innerWidth) + 1
            )
              return [text.textContent!];
        }
        return [];
      },
    );
  });

/** How many lines the words of an element take. */
const linesOf = (node: Locator) =>
  node.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set(
      [...range.getClientRects()].map(({ bottom }) => Math.round(bottom / 8)),
    ).size;
  });

/** Every view of the builder, from the way in to the review of the week. */
async function throughBuilder(
  app: App,
  check: (view: string) => Promise<void>,
) {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await app.tab("Plan");
  await app.button("New plan").click();
  await check("New plan");
  await builder.start.click();
  await expect(app.sheet("How many days?")).toBeVisible();
  await check("How many days");
  await app.button("2 days").click();
  await expect(builder.day(1)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await check("picking, an empty day");
  // Copy joins the names once another day has lifts.
  await builder.pick(UPPER.slice(0, 2));
  await check("picking");
  await builder.toDay.click();
  await expect(builder.lifts).toBeVisible();
  await check("a day");
  // A long title of a sheet goes into what scrolls.
  await builder.row(UPPER[0]!).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Swap", exact: true })
    .click();
  await expect(app.sheet(`Swap ${UPPER[0]}`)).toBeVisible();
  await check("a swap");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await app.button("Finish and go to Day 2").click();
  await expect(builder.day(2)).toHaveAccessibleName(/, selected$/);
  await expect(page.locator(".ui-tapped")).toHaveCount(0);
  await check("picking, with a day to copy");
  await builder.pick(["Back Squat"]);
  await builder.toDay.click();
  await app.button("Finish & review week").click();
  await expect(builder.save).toBeVisible();
  await expect(page.locator(".ui-tapped")).toHaveCount(0);
  await check("the week");
  await app.button("Review my week").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await check("the review");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await builder.weekDay("Day 1").click();
  await page.getByRole("button", { name: / min$/ }).first().click();
  await expect(page.locator(".bs-field").first()).toBeVisible();
  await check("settings");
}

for (const { name, viewport, font } of LARGE)
  test(`without container queries: the builder, ${name}`, async ({
    app,
    browserName,
  }) => {
    test.skip(!!font && browserName !== "chromium", "only Chrome sets this");
    const { page } = app;
    await open(app, trained(1));
    await page.setViewportSize(viewport);
    if (font) {
      const session = await page.context().newCDPSession(page);
      await session.send("Page.setFontSizes", {
        fontSizes: { standard: font, fixed: font },
      });
    }
    await throughBuilder(app, async (view) => {
      expect(await spilled(page), view).toEqual([]);
      const says = page.locator(".sb-time");
      if (await says.isVisible())
        expect(await linesOf(says), view).toBeLessThanOrEqual(1);
    });
  });

for (const viewport of [PHONE, SMALL])
  test(`the builder looks the same without container queries at ${viewport.width} px`, async ({
    newDevice,
  }) => {
    /** What can be read or tapped in each view, and where it is. */
    const places = async (old: boolean) => {
      const app = await newDevice();
      const { page } = app;
      const seen = new Map<string, string[]>();
      await open(app, trained(1), old);
      await page.setViewportSize(viewport);
      await throughBuilder(app, async (view) => {
        await page.waitForTimeout(400);
        const found = await page.evaluate(() => {
          const top = document.querySelector("dialog[open]") ?? document.body;
          return [...top.querySelectorAll("button, label, b, small, h1, h2")]
            .map((node) => ({
              text: node.textContent!.trim().slice(0, 40),
              box: node.getBoundingClientRect(),
            }))
            .filter(({ box }) => box.width > 1 && box.height > 1)
            .map(({ text, box: { x, y, width, height } }) =>
              [text, ...[x, y, width, height].map(Math.round)].join(" | "),
            );
        });
        expect(found.length, view).toBeGreaterThan(2);
        seen.set(view, found);
      });
      return seen;
    };
    const [now, older] = [await places(false), await places(true)];
    for (const [view, found] of now)
      expect(older.get(view), view).toEqual(found);
  });
