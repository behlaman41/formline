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
  test.use({
    reducedMotion: "no-preference",
    contextOptions: { reducedMotion: "no-preference" },
  });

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

/** Every control on screen that something else would catch a tap for. */
const covered = (page: Page) =>
  page.evaluate(() => {
    const pane = document.querySelector<HTMLElement>(".fl-scroll")!;
    const edge = pane.getBoundingClientRect();
    return [...document.querySelectorAll("button, a[href], summary")]
      .filter((node) => {
        const box = node.getBoundingClientRect();
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        if (
          !box.height ||
          (pane.contains(node) && (y < edge.top || y > edge.bottom))
        )
          return false;
        const hit = document.elementFromPoint(x, y);
        return !node.contains(hit) && !hit?.contains(node);
      })
      .map((node) => node.textContent);
  });
const said = (page: Page) => page.locator(".ui-status");

for (const [width, height] of [
  [390, 844],
  [320, 568],
])
  test(`Undo sits at the change, covers nothing and goes with it (${width} × ${height})`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    await open(app);
    const row = app.button(/Deload after/);
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^(?!Close)/ })
      .first()
      .click();
    const undo = said(page).getByRole("button");
    await expect(undo).toHaveText("Undo");
    await expect(page.locator(".fl-toast")).toHaveCount(0);
    // In view, with nothing between it and the row it speaks of.
    await expect(undo).toBeInViewport({ ratio: 1 });
    // Where the sheet was tapped shut, a double tap is still being caught.
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
    expect(await covered(page)).toEqual([]);
    const box = (await undo.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);

    // It stays with its screen, and is still there for whoever comes back.
    await app.tab("History");
    await expect(app.button("Undo")).toHaveCount(0);
    await app.tab("Today");
    await undo.click();
    await expect(said(page)).toHaveText("Undone");
    await expect(page.locator(":focus")).toHaveCount(1);
    await expect(said(page)).toHaveCount(0, { timeout: 9_000 });
  });

test("a message that runs out with focus on Undo hands focus back", async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  await app.button(/Deload after/).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^(?!Close)/ })
    .first()
    .click();
  const undo = said(page).getByRole("button");
  // As after a touch: a key there would make the message wait.
  await undo.evaluate((node: HTMLElement) => {
    node.setAttribute("data-quiet", "");
    node.focus();
  });
  await expect(undo).toHaveCount(0, { timeout: 14_000 });
  await expect(page.locator(":focus")).toHaveCount(1);
});

test.describe("a sheet in motion", () => {
  test.use({
    reducedMotion: "no-preference",
    contextOptions: { reducedMotion: "no-preference" },
  });

  /** The panel in every frame, until the page has been still for a while. */
  const film = (page: Page) =>
    page.evaluate(() => {
      const frames: { top: number; opacity: number; leaving: boolean }[] = [];
      (window as unknown as { film: typeof frames }).film = frames;
      const until = performance.now() + 2_000;
      const look = () => {
        const panel = document.querySelector(".ui-panel");
        if (panel)
          frames.push({
            top: panel.getBoundingClientRect().top,
            opacity: Number(getComputedStyle(panel).opacity),
            leaving: !!panel.closest(".is-leaving"),
          });
        if (performance.now() < until) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
  const filmed = (page: Page) =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            film: { top: number; opacity: number; leaving: boolean }[];
          }
        ).film,
    );

  test("a tab arrives whole, with what is open on it", async ({ app }) => {
    const { page } = app;
    await open(app);
    const moving = await page.evaluate(async () => {
      [...document.querySelectorAll<HTMLElement>(".fl-tabs a")][2].click();
      for (let i = 0; i < 200 && !document.querySelector(".fl-plan"); i++)
        await new Promise((done) => setTimeout(done, 5));
      return document
        .querySelector(".fl-plan")!
        .getAnimations({ subtree: true })
        .map((animation) => (animation as CSSAnimation).animationName);
    });
    expect(moving).toEqual([]);
  });

  test("leaves whole, and turns around where it is", async ({ app }) => {
    const { page } = app;
    await open(app);
    const opener = app.button(/Deload after/);
    await opener.click();
    await page.waitForTimeout(500);
    const rest = await y(page.locator(".ui-panel"));
    await film(page);
    await page.evaluate(async () => {
      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const button = [...document.querySelectorAll("button")].find((node) =>
        /Deload after/.test(node.textContent!),
      )!;
      document.querySelector<HTMLElement>(".ui-panel-close")!.click();
      await wait(110);
      button.click();
    });
    await page.waitForTimeout(700);
    const frames = await filmed(page);
    expect(frames.every(({ opacity }) => opacity === 1)).toBe(true);
    const turn = frames.findLastIndex(({ leaving }) => leaving);
    expect(turn).toBeGreaterThan(0);
    const [out, back] = [frames[turn], frames[turn + 1]];
    expect(out.top).toBeGreaterThan(rest);
    // A frame of either move, and never a jump to the bottom edge.
    expect(Math.abs(back.top - out.top)).toBeLessThan(90);
    expect(await y(page.locator(".ui-panel"))).toBe(rest);
    await expect(page.locator(".is-leaving")).toHaveCount(0);
  });

  test("a second tap where it closed reaches nothing behind it", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.button(/Deload after/).click();
    await page.waitForTimeout(400);
    const link = page.getByRole("link", { name: "Plan" });
    const at = (await link.boundingBox())!;
    const [px, py] = [at.x + at.width / 2, 30];
    // The backdrop, twice, over whatever is there.
    await page.evaluate(() => {
      const w = window as unknown as { hits: string[] };
      w.hits = [];
      addEventListener("click", ({ target }) =>
        w.hits.push((target as Element).className),
      );
    });
    await page.touchscreen.tap(px, py);
    await page.touchscreen.tap(px, py);
    expect(
      await page.evaluate(() => (window as unknown as { hits: string[] }).hits),
    ).toEqual(["ui-scrim", "ui-tapped"]);
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
  });
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
])
  test(`a preview, its swap and the way back share one top edge (${width} × ${height})`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    await app.open();
    const lifts = [
      "leg-press",
      "hip-thrust",
      "romanian-deadlift",
      "leg-extension",
      "lying-leg-curl",
      "barbell-row",
    ];
    const plan = handPlan({
      A: lifts.map((id) => [id, 2]),
      B: lifts.map((id) => [id, 2]),
    });
    await app.chooseBackup({
      name: "log.json",
      content: exportData(fresh(plan, 1000)),
    });
    await expect(app.button(/^Start /)).toBeVisible();
    const list = app.button(/^Workouts/);
    if (await list.count()) await list.click();
    await app.button(/Day B/).click();
    const sheet = page.getByRole("dialog", { name: /Day B/ });
    const row = sheet.locator("details").nth(1);
    await row.locator("summary").click();
    const swap = row.getByRole("button", { name: /^Swap / });
    await swap.scrollIntoViewIfNeeded();
    const panel = page.locator("dialog .ui-panel");
    const before = { edge: await y(panel), row: await y(swap) };
    await swap.click();
    await expect(page.getByRole("dialog", { name: /^Swap / })).toBeVisible();
    expect(await y(panel)).toBe(before.edge);
    const arrow = page.locator("dialog .ui-panel-back");
    const back = (await arrow.boundingBox())!;
    expect(back.y - before.edge).toBeLessThan(12);
    await arrow.click();
    await expect(row).toHaveAttribute("open", "");
    expect(await y(panel)).toBe(before.edge);
    expect(Math.abs((await y(swap)) - before.row)).toBeLessThanOrEqual(1);
  });

for (const way of ["Escape", "the backdrop", "the system's Back"])
  test(`${way} cancels a question and nothing else`, async ({ app }) => {
    const { page } = app;
    await open(app);
    await app.tab("Plan");
    const opener = app.button("New plan");
    await opener.click();
    const question = app.sheet("Build a new plan?");
    await expect(question).toBeVisible();
    await expect.poll(() => layer(page)).toBe(1);
    // Nothing is chosen for someone who presses a key too early.
    await expect(question.getByRole("heading")).toBeFocused();
    if (way === "Escape") await page.keyboard.press("Escape");
    else if (way === "the backdrop") await page.touchscreen.tap(195, 40);
    else await page.goBack();
    await expect(question).toHaveCount(0);
    await expect(app.heading("Synthetic")).toBeVisible();
    await expect(opener).toBeFocused();
    await expect.poll(() => layer(page)).toBe(0);
    expect(await hash(page)).toBe("#/plan");
  });

test("rapid tabs and an interrupted Back end where the last tap said", async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  await app.tab("History");
  await scroller(page).evaluate((node) => (node.scrollTop = 170));
  const seen = await page.evaluate(async () => {
    const tab = (name: string) =>
      [...document.querySelectorAll<HTMLElement>(".fl-tabs a")].find(
        (node) => node.textContent === name,
      )!;
    const marks: string[] = [];
    for (const name of ["Plan", "Today", "History", "Settings", "History"]) {
      tab(name).click();
      await null;
      const now = [...document.querySelectorAll(".fl-tabs [aria-current]")];
      marks.push(now.map((node) => node.textContent).join());
      if (!document.querySelector("main h1")) marks.push("blank");
    }
    return marks;
  });
  expect(seen).toEqual(["Plan", "Today", "History", "Settings", "History"]);
  expect(await top(page)).toBe(170);
  const row = page.locator("[data-item]").nth(3).getByRole("button");
  await row.click();
  await page.evaluate(() => {
    document.querySelector<HTMLElement>(".fl-back")!.click();
    document.querySelectorAll<HTMLElement>(".fl-tabs a")[2].click();
  });
  await expect(app.heading("Synthetic")).toBeVisible();
  await expect.poll(() => hash(page)).toBe("#/plan");
  await app.tab("History");
  expect(Math.abs((await top(page)) - 170)).toBeLessThanOrEqual(1);
});
