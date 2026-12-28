import type { Locator, Page } from "@playwright/test";
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

/** Enough finished workouts to scroll through. */
function log(count: number): State {
  const plan = handPlan(
    {
      A: [
        ["leg-press", 2],
        ["hip-thrust", 2],
      ],
      B: [
        ["romanian-deadlift", 2],
        ["leg-extension", 2],
      ],
    },
    { buildingPasses: 3 },
  );
  let state = fresh(plan, 1000);
  for (const ago of [6, 4, 2]) {
    const now = Date.now() - ago * 864e5;
    state = start(state, now);
    for (const entry of state.active!.entries)
      entry.sets = entry.sets.map(() => ({ kg: 60, reps: 10, rir: 2 }));
    state = finish(state, now + 30 * 60_000);
  }
  // Older ones, as from blocks before this one.
  const earlier = Array.from({ length: count - 3 }, (_, i) => {
    const session = structuredClone(state.history[i % 2]);
    const back = (count - 3 - i) * 2 * 864e5 + 8 * 864e5;
    return {
      ...session,
      id: `earlier-${i}`,
      blockId: `block-${Math.floor(i / 2)}`,
      pass: 1,
      startedAt: session.startedAt - back,
      finishedAt: session.finishedAt! - back,
    };
  });
  return { ...state, history: [...earlier, ...state.history] };
}
async function open(app: App, count = 24) {
  await app.open();
  await app.chooseBackup({
    name: "log.json",
    content: exportData(log(count)),
  });
  await app.tab("Today");
  await expect(app.button(/^Start /)).toBeVisible();
}

const scroller = (page: Page) => page.locator(".fl-scroll");
const top = (page: Page) => scroller(page).evaluate((node) => node.scrollTop);
const y = async (target: Locator) => (await target.boundingBox())!.y;
const hash = (page: Page) => page.evaluate(() => location.hash);
const tabs = (page: Page) => page.getByRole("navigation", { name: "Main" });
/** Waits for the browser's own history, which follows the screen. */
const layer = (page: Page) =>
  page.evaluate(() => history.state?.formline?.layer);

for (const way of ["the Back button", "the system's Back"])
  test(`${way} returns to the same place and row`, async ({ app }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await scroller(page).evaluate((node) => (node.scrollTop = 170));
    const row = page.locator("[data-item]").nth(3).getByRole("button");
    const before = { top: await top(page), y: await y(row) };
    const bar = await y(tabs(page));
    await row.click();
    await expect(page.locator(".fl-back")).toHaveText("History");
    expect(await top(page)).toBe(0);
    expect(await y(tabs(page))).toBe(bar);

    if (way === "the Back button") await page.locator(".fl-back").click();
    else await page.goBack();
    await expect(app.heading("History")).toBeVisible();
    await expect(row).toBeFocused();
    expect(Math.abs((await top(page)) - before.top)).toBeLessThanOrEqual(1);
    expect(Math.abs((await y(row)) - before.y)).toBeLessThanOrEqual(1);
    await expect.poll(() => hash(page)).toBe("#/history");
  });

test("Back leads to where a workout was opened from", async ({ app }) => {
  const { page } = app;
  await open(app);
  await app.tab("History");
  await page.getByRole("link", { name: "Exercises" }).click();
  await page.locator("[data-item]").first().getByRole("button").click();
  await page.locator("[data-item]").first().getByRole("button").click();
  await expect(page.locator(".fl-back")).toHaveText("Trend");
  await page.locator(".fl-back").click();
  await expect.poll(() => hash(page)).toMatch(/^#\/exercise\//);
  await page.locator(".fl-back").click();
  await expect.poll(() => hash(page)).toBe("#/exercises");
});

test("a workout opened by its address goes back to History", async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  await app.tab("History");
  await page.locator("[data-item]").first().getByRole("button").click();
  const address = page.url();
  await app.saved();
  await page.goto("about:blank");
  await page.goto(address);
  await page.locator(".fl-back").click();
  await expect(app.heading("History")).toBeVisible();
  await expect.poll(() => hash(page)).toBe("#/history");
});

test("a tab keeps its place, and the bar never moves", async ({ app }) => {
  const { page } = app;
  await open(app);
  const bar = await y(tabs(page));
  await app.tab("History");
  await scroller(page).evaluate((node) => (node.scrollTop = 200));
  for (const name of ["Plan", "Settings", "Today", "History"] as const) {
    await app.tab(name);
    await expect(tabs(page).locator("[aria-current]")).toHaveText(name);
    expect(await y(tabs(page))).toBe(bar);
    expect(
      await page.evaluate(() => {
        document.documentElement.scrollTop = document.body.scrollTop = 50;
        return document.documentElement.scrollTop + document.body.scrollTop;
      }),
    ).toBe(0);
  }
  expect(await top(page)).toBe(200);
});

test("the system's Back closes a sheet and nothing below it", async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  const opener = app.button(/Deload after/);
  await opener.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect.poll(() => layer(page)).toBe(1);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await hash(page)).toBe("#/today");

  // Closing it by hand leaves no empty step behind.
  await opener.click();
  await expect.poll(() => layer(page)).toBe(1);
  await app.button("Close").click();
  await expect.poll(() => layer(page)).toBe(0);
});

test("a view inside a sheet goes back to the sheet first", async ({ app }) => {
  const { page } = app;
  await open(app);
  await app.button(/^Start /).click();
  await app.button("Set options").click();
  await app.button(/^Swap exercise/).click();
  await expect(app.sheet(/^Swap /)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect.poll(() => layer(page)).toBe(2);
  await page.goBack();
  await expect(app.button(/^Swap exercise/)).toBeVisible();
  await expect.poll(() => layer(page)).toBe(1);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await hash(page)).toBe("#/workout");
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("a sheet that is closed at once and opened again answers", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    const opener = app.button(/Deload after/);
    for (let i = 0; i < 4; i++) {
      await opener.evaluate((node: HTMLElement) => node.click());
      await app.button("Close").evaluate((node: HTMLElement) => node.click());
    }
    await opener.click();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await app.button("Close").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".is-leaving")).toHaveCount(0);
    await expect(opener).toBeFocused();
    await app.tab("Plan");
    await expect(app.button("Edit plan and goals")).toBeVisible();
  });
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
])
  test(`a message covers no action, moves nothing and stays with its screen (${width} × ${height})`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    await open(app);
    const row = app.button(/Deload after/);
    await row.scrollIntoViewIfNeeded();
    const travel = () =>
      scroller(page).evaluate((node) => node.scrollHeight - node.clientHeight);
    const before = { top: await top(page), travel: await travel() };
    await row.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^(?!Close)/ })
      .first()
      .click();
    const undo = page.locator(".fl-toast").getByRole("button");
    await expect(undo).toHaveText("Undo");
    expect(await top(page)).toBe(before.top);
    expect(await travel()).toBe(before.travel);

    // Every visible control answers at its middle, the message included.
    for (const at of [before.top, 0, before.travel]) {
      await scroller(page).evaluate((node, to) => (node.scrollTop = to), at);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const pane = document.querySelector<HTMLElement>(".fl-scroll")!;
            const edge = pane.getBoundingClientRect();
            const room = pane.scrollHeight - pane.clientHeight - pane.scrollTop;
            return [...document.querySelectorAll("button, a[href], summary")]
              .filter((node) => {
                const box = node.getBoundingClientRect();
                const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
                if (!box.height || y < edge.top || y > innerHeight) return;
                const hit = document.elementFromPoint(x, y);
                const toast = hit?.closest(".fl-toast");
                if (!toast || toast.contains(node)) return;
                // What scrolling brings out from under it is not lost.
                const over = toast.getBoundingClientRect();
                return over.top > edge.top + edge.height / 2
                  ? box.bottom - over.top > room
                  : over.bottom - box.top > pane.scrollTop;
              })
              .map((node) => node.textContent);
          }),
        )
        .toEqual([]);
    }
    await undo.click();
    await expect(app.toast("Undone")).toBeVisible();
    await app.tab("History");
    await expect(app.toast("Undone")).toBeHidden({ timeout: 1000 });
  });
