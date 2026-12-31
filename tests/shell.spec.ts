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
/** As it is seen: a screen is put in its place in the frame that shows it. */
const top = (page: Page) =>
  scroller(page).evaluate(async (node) => {
    await new Promise(requestAnimationFrame);
    return node.scrollTop;
  });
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

/** What leaves the screen has not finished arriving. */
test.describe("in the middle of a push", () => {
  test.use({
    reducedMotion: "no-preference",
    contextOptions: { reducedMotion: "no-preference" },
  });
  for (const way of ["the Back button", "the system's Back"])
    test(`${way} returns to the same place, however often`, async ({ app }) => {
      const { page } = app;
      await open(app);
      await app.tab("History");
      await scroller(page).evaluate((node) => (node.scrollTop = 170));
      const row = page.locator("[data-item]").nth(3).getByRole("button");
      const before = { top: await top(page), y: await y(row) };
      const place = () => page.evaluate(() => history.state.formline.index);
      const index = await place();
      // The first visit also loads the screen, which can outlast the push.
      await row.click();
      await expect(page.locator(".fl-back")).toHaveText("History");
      await page.goBack();
      await expect(row).toBeFocused();

      const seen = await page.evaluate(async (system) => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const moving = () => {
          const pane = document.querySelector("main [data-pane]")!;
          return pane.getAnimations().some((a) => a.playState === "running");
        };
        const wrong: string[] = [];
        let caught = 0;
        const look = (title: RegExp) => {
          const titles = [...document.querySelectorAll("main h1")];
          const text = titles.map((node) => node.textContent).join("|");
          if (titles.length !== 1 || !title.test(text)) wrong.push(text);
        };
        for (let i = 0; i < 4; i++) {
          document
            .querySelectorAll<HTMLElement>("[data-item] button")[3]
            .click();
          // Another part of the way each time.
          for (let n = 0; n <= i * 2; n++) {
            await frame();
            look(/^(?!History$)/);
          }
          if (moving()) caught++;
          if (system) {
            const gone = new Promise((done) =>
              addEventListener("popstate", done, { once: true }),
            );
            history.back();
            await gone;
          } else document.querySelector<HTMLElement>(".fl-back")!.click();
          for (let n = 0; n < 3; n++) {
            await frame();
            look(/^History$/);
          }
        }
        return { wrong, caught };
      }, way !== "the Back button");
      expect(seen).toEqual({ wrong: [], caught: 4 });

      await expect(row).toBeFocused();
      await expect.poll(place).toBe(index);
      expect(await hash(page)).toBe("#/history");
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document.querySelector("main [data-pane]")!.getAnimations()
                .length,
          ),
        )
        .toBe(0);
      expect(Math.abs((await top(page)) - before.top)).toBeLessThanOrEqual(1);
      expect(Math.abs((await y(row)) - before.y)).toBeLessThanOrEqual(1);
      // One more leads out of History, not back into a workout.
      await page.goBack();
      await expect(app.button(/^Start /)).toBeVisible();
    });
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
  const opener = app.button(/Deload \(lighter week\) after/);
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
    const opener = app.button(/Deload \(lighter week\) after/);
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
    const row = app.button(/Deload \(lighter week\) after/);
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

test.describe("a message that appears", () => {
  test.use({
    reducedMotion: "no-preference",
    contextOptions: { reducedMotion: "no-preference" },
  });
  test("can be read from its first frame and overlaps nothing", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.button(/Deload \(lighter week\) after/).click();
    const choice = page
      .getByRole("dialog")
      .getByRole("button", { name: /^(?!Close)/ })
      .first();
    await expect(choice).toBeVisible();
    await page.waitForTimeout(300);
    const frames = await choice.evaluate(async (button: HTMLElement) => {
      const seen: { shows: number; opacity: number; over: number }[] = [];
      button.click();
      const until = performance.now() + 400;
      while (performance.now() < until) {
        await new Promise((done) => requestAnimationFrame(done));
        const line = document.querySelector<HTMLElement>("main .ui-status");
        if (!line) continue;
        let opacity = 1;
        for (
          let node: Element | null = line.querySelector("span");
          node;
          node = node.parentElement
        )
          opacity *= Number(getComputedStyle(node).opacity);
        const box = line.getBoundingClientRect();
        const cut = /inset\(\S+ \S+ (-?[\d.]+)px/.exec(
          getComputedStyle(line).clipPath,
        );
        const end = box.bottom - (cut ? Number(cut[1]) : 0);
        let next = line.parentElement!;
        while (!next.nextElementSibling) next = next.parentElement!;
        const { top } = next.nextElementSibling!.getBoundingClientRect();
        seen.push({
          shows: Math.min(end, box.bottom) - box.top,
          opacity,
          over: Math.min(end, box.bottom) - top,
        });
      }
      return seen;
    });
    expect(frames.length).toBeGreaterThan(5);
    expect(Math.min(...frames.map(({ opacity }) => opacity))).toBe(1);
    // The two travel together, so at most a rounded pixel lies between them.
    expect(Math.max(...frames.map(({ over }) => over))).toBeLessThanOrEqual(1);
    expect(frames.at(-1)!.shows).toBeGreaterThanOrEqual(48);
  });
});

test("a message that runs out with focus on Undo hands focus back", async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  await app.button(/Deload \(lighter week\) after/).click();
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
      // In the first frame of it that anyone sees, right before that is drawn.
      await new Promise(requestAnimationFrame);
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
    const opener = app.button(/Deload \(lighter week\) after/);
    await opener.click();
    await page.waitForTimeout(500);
    const rest = await y(page.locator(".ui-panel"));
    await film(page);
    await page.evaluate(async () => {
      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const button = [...document.querySelectorAll("button")].find((node) =>
        /Deload \(lighter week\) after/.test(node.textContent!),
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
    await app.button(/Deload \(lighter week\) after/).click();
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
    await tapTwice(page, px, py);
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
    await app.button(/^Start /).click();
    await expect(app.workout.screen).toBeVisible();
    await app.button(/^Today, workout/).click();
    const opener = app.button("Discard workout");
    await opener.click();
    const question = app.sheet("Discard this workout?");
    await expect(question).toBeVisible();
    await expect.poll(() => layer(page)).toBe(1);
    // Nothing is chosen for someone who presses a key too early.
    await expect(question.getByRole("heading")).toBeFocused();
    if (way === "Escape") await page.keyboard.press("Escape");
    else if (way === "the backdrop") await page.touchscreen.tap(195, 40);
    else await page.goBack();
    await expect(question).toHaveCount(0);
    await expect(app.button("Resume workout")).toBeVisible();
    await expect(opener).toBeFocused();
    await expect.poll(() => layer(page)).toBe(0);
    expect(await hash(page)).toBe("#/today");
  });

for (const way of ["two steps back at once", "a typed address"])
  test(`a sheet does not follow ${way}`, async ({ app }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await app.tab("Plan");
    await app
      .button(/^Swap /)
      .first()
      .click();
    await expect(app.sheet(/^Swap /)).toBeVisible();
    await expect.poll(() => layer(page)).toBe(1);
    await page.evaluate((typed) => {
      if (typed) location.hash = "#/history";
      else history.go(-2);
    }, way === "a typed address");
    await expect(app.heading("History")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => layer(page)).toBe(0);
    expect(await hash(page)).toBe("#/history");
  });

test("a reload in between leaves no second copy of a tab to go back through", async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  await app.tab("Plan");
  await app.setup.another();
  await expect(app.heading("Choose your goal")).toBeVisible();
  await expect.poll(() => hash(page)).toBe("#/new");
  await app.reload();
  await app.button("Cancel").click();
  await expect(app.button("New plan")).toBeVisible();
  await expect.poll(() => hash(page)).toBe("#/plan");
  await page.goBack();
  await expect(app.button(/^Start /)).toBeVisible();

  await app.button(/^Start /).click();
  await expect(app.workout.screen).toBeVisible();
  await app.reload();
  await app.button(/^Today, workout/).click();
  await expect(app.button(/^Resume/)).toBeVisible();
  const index = () => page.evaluate(() => history.state.formline.index);
  await expect.poll(index).toBe(0);
});

test("Back pressed twice after a reload is one step", async ({ app }) => {
  const { page } = app;
  await open(app);
  await app.tab("History");
  await page.locator("[data-item]").first().getByRole("button").click();
  await expect(page.locator(".fl-back")).toHaveText("History");
  await app.reload();
  await page.locator(".fl-back").evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await expect(app.heading("History")).toBeVisible();
  // Time enough for a second one to arrive.
  await page.waitForTimeout(300);
  expect(await hash(page)).toBe("#/history");
});

test("an address that has nothing to open leads to Today", async ({ app }) => {
  const { page } = app;
  await open(app);
  const type = (to: string) =>
    page.evaluate((next) => void (location.hash = next), to);
  await type("#/workout");
  await expect.poll(() => hash(page)).toBe("#/today");
  await app.button(/^Start /).click();
  await expect(app.workout.screen).toBeVisible();
  for (const to of ["#/new", "#/edit"]) {
    await type(to);
    await expect.poll(() => hash(page)).toBe("#/today");
    await expect(app.button(/^Resume/)).toBeVisible();
  }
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

/**
 * iOS keeps a picture of the screen at the moment a step is added, and shows
 * it while someone swipes back. Whatever is already there is in the picture.
 */
test("a step is added before what it leads to is on the screen", async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  await app.tab("Plan");
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const push = history.pushState.bind(history);
    history.pushState = (...step) => {
      const title =
        document.querySelector("dialog[open] h2") ??
        document.querySelector("main h1")!;
      seen.push(title.textContent!);
      push(...step);
    };
  });
  const seen = () =>
    page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  await app.button("New plan").click();
  await expect(app.setup.asksAgain).toBeVisible();
  expect(await seen()).toEqual(["Synthetic"]);
  await app.setup.suggest();
  await expect.poll(() => layer(page)).toBe(1);
  await app.setup.next("Set muscle priorities");
  await expect.poll(() => layer(page)).toBe(2);
  expect(await seen()).toEqual([
    "Synthetic",
    "How do you want to start your new plan?",
    "Choose your goal",
  ]);

  await page.goBack();
  await expect(app.heading("Choose your goal")).toBeVisible();
  await page.goBack();
  await expect(app.setup.asksAgain).toBeVisible();
  await page.goBack();
  await expect(app.button("New plan")).toBeVisible();
  expect(await hash(page)).toBe("#/plan");
});

test("a view inside a sheet has its step before it is drawn", async ({
  app,
}) => {
  const { page, editor } = app;
  await open(app);
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  const [first] = await editor.dayNames();
  await editor.openDay(first);
  await expect.poll(() => layer(page)).toBe(1);
  const add = app.sheet(first).getByRole("button", { name: "Add exercise" });
  // Nothing is painted before the microtasks of a tap are done.
  const step = await add.evaluate(async (button: HTMLElement) => {
    button.click();
    await null;
    const title = document.querySelector("dialog[open] h2")!.textContent;
    return `${title} ${history.state.formline.layer}`;
  });
  expect(step).toBe("Add exercise 2");
  await page.goBack();
  await expect(app.sheet(first)).toBeVisible();
  await expect.poll(() => layer(page)).toBe(1);
});

/**
 * Two taps on one spot, 60 ms apart, as fast as a thumb makes them. Waiting for
 * the first one to be handled would make the second late on a slow machine, and
 * a late one is a tap of its own. Chrome is also told when each was made.
 */
const tapTwice = async (page: Page, x: number, y: number) => {
  const chrome = page.context().browser()!.browserType().name() === "chromium";
  const touch = chrome && (await page.context().newCDPSession(page));
  const start = Date.now() / 1000;
  const tap = (after: number) => {
    if (!touch) return page.touchscreen.tap(x, y);
    const timestamp = start + after / 1000;
    return Promise.all([
      touch.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
        timestamp,
      }),
      touch.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
        timestamp,
      }),
    ]);
  };
  const first = tap(0);
  await new Promise((resolve) => setTimeout(resolve, 60));
  await Promise.all([first, tap(60)]);
  if (touch) await touch.detach();
};
const middle = async (target: Locator) => {
  const box = (await target.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
};
const twice = async (page: Page, target: Locator) =>
  tapTwice(page, ...(await middle(target)));

for (const [width, height] of [
  [390, 844],
  [320, 568],
])
  test(`a double tap in Setup never reaches the next screen (${width} × ${height})`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    await app.open();
    await twice(page, app.button("Suggest a plan"));
    await page.waitForTimeout(500);
    await expect(app.heading("Choose your goal")).toBeVisible();
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
    await twice(page, app.button("Continue"));
    await page.waitForTimeout(500);
    await expect(app.heading("Muscle priorities")).toBeVisible();
    await app.setup.next("Plan your time");
    await app.setup.next("Equipment and effort");
    await app.setup.build();
    // Faster than anyone could have seen Accept, it would still be covered.
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
    await twice(page, app.button("Save plan"));
    await expect(app.button(/^Start /)).toBeVisible();
    await page.waitForTimeout(700);
    expect(await hash(page)).toBe("#/today");
    // The new screen is live, in that spot too.
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
    const plan = page.getByRole("link", { name: "Plan" });
    const box = (await plan.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    expect(await hash(page)).toBe("#/plan");
  });

for (const [width, height] of [
  [390, 844],
  [320, 568],
])
  test(`a second tap that is taken leaves focus where it was (${width} × ${height})`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    await app.open();
    await app.setup.suggest();
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
    const [x, y] = await middle(app.button("Continue"));
    await page.evaluate(() => {
      const w = window as unknown as { taps: object[] };
      w.taps = [];
      let had: Element | null;
      addEventListener("pointerdown", () => (had = document.activeElement), {
        capture: true,
      });
      addEventListener("click", ({ target }) =>
        w.taps.push({
          on: (target as Element).className,
          had: had?.textContent,
          kept: document.activeElement === had,
        }),
      );
    });
    const first = page.touchscreen.tap(x, y);
    await new Promise((resolve) => setTimeout(resolve, 120));
    await Promise.all([first, page.touchscreen.tap(x, y)]);
    // The new step had focus on its heading, and the cover took the tap.
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { taps: object[] }).taps.slice(1),
        ),
      )
      .toEqual([{ on: "ui-tapped", had: "Muscle priorities", kept: true }]);
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
    await expect(app.heading("Muscle priorities")).toBeFocused();
  });

/** Keeps the page busy, first while Today is drawn or once it is covered. */
const busy = (page: Page, when: "drawing" | "covered") =>
  page.evaluate((when) => {
    const block = (time: number) => {
      console.log("busy");
      for (const end = performance.now() + time; performance.now() < end;);
    };
    if (when === "drawing") {
      const create = document.createElement;
      document.createElement = function (this: Document, ...what: [string]) {
        if (what[0] === "nav") {
          document.createElement = create;
          // Longer than a new screen has to do with the tap before it.
          block(1200);
        }
        return create.apply(this, what);
      } as typeof create;
    } else
      new MutationObserver((_, watch) => {
        if (!document.querySelector(".ui-tapped")) return;
        watch.disconnect();
        // Its time is running by then, and is over before this is.
        requestAnimationFrame(() => setTimeout(() => block(700), 20));
      }).observe(document, { subtree: true, childList: true });
  }, when);

for (const when of ["drawing", "covered"] as const)
  test(`a tap that waited for a busy page belongs to the screen it was made on (${when})`, async ({
    app,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "Only Chrome takes a tap while the page is busy, and says when it was",
    );
    // Known: the guard goes by when a tap is handled. Going by the time of the
    // event lost real taps wherever a clock was changed, which is worse. See
    // the clocks below, which any other way has to pass as well.
    // Not run until that is fixed: the late tap lands only some of the time,
    // so expecting a failure here failed the whole run whenever it did not.
    test.fixme(true, "A tap that waited can still press the next screen");
    const { page } = app;
    await page.setViewportSize({ width: 320, height: 568 });
    await app.open();
    await app.setup.suggest();
    await app.setup.next("Muscle priorities");
    await app.setup.next("Plan your time");
    await app.setup.next("Equipment and effort");
    await app.setup.build();
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
    const [x, y] = await middle(app.button("Save plan"));
    await page.evaluate(() => {
      const w = window as unknown as { waits: number[] };
      w.waits = [];
      addEventListener(
        "pointerdown",
        ({ timeStamp }) => w.waits.push(performance.now() - timeStamp),
        true,
      );
    });
    await busy(page, when);
    const touch = await page.context().newCDPSession(page);
    const tap = () =>
      Promise.all([
        touch.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y }],
        }),
        touch.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        }),
      ]);
    const began = page.waitForEvent("console", (m) => m.text() === "busy");
    const first = tap();
    await began;
    await Promise.all([first, tap()]);
    await page.waitForTimeout(500);
    // It did wait.
    const waits = await page.evaluate(
      () => (window as unknown as { waits: number[] }).waits,
    );
    expect(waits).toHaveLength(2);
    expect(waits[1]).toBeGreaterThan(300);
    expect(await hash(page)).toBe("#/today");
    await expect(app.button(/^Start /)).toBeVisible();
    // A tap made now counts, in that spot too.
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
    await page.touchscreen.tap(
      ...(await middle(page.getByRole("link", { name: "Plan" }))),
    );
    expect(await hash(page)).toBe("#/plan");
  });

/** What else a browser or a device can do to the two clocks of a page. */
const clocks: Record<string, (page: Page) => Promise<unknown>> = {
  "starts again": (page) => page.clock.install(),
  "stands still": async (page) => {
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
  },
  "is ahead": (page) =>
    page.evaluate(() => {
      const now = performance.now.bind(performance);
      performance.now = () => now() + 5_000;
    }),
  "is rounded": (page) =>
    page.evaluate(() => {
      const now = performance.now.bind(performance);
      performance.now = () => Math.floor(now() / 100) * 100;
      const own = Object.getOwnPropertyDescriptor(
        Event.prototype,
        "timeStamp",
      )!;
      Object.defineProperty(Event.prototype, "timeStamp", {
        get(this: Event) {
          return Math.floor(own.get!.call(this) / 100) * 100;
        },
      });
    }),
  "is not the one of touches": (page) =>
    page.evaluate(() => {
      const own = Object.getOwnPropertyDescriptor(
        Event.prototype,
        "timeStamp",
      )!;
      Object.defineProperty(Event.prototype, "timeStamp", {
        get(this: Event) {
          return own.get!.call(this) - (this.isTrusted ? 700 : 0);
        },
      });
    }),
};
for (const [what, change] of Object.entries(clocks))
  test(`every tap on a new screen counts when the clock ${what}`, async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    // Screens have changed by the clock as it was.
    await app.tab("Plan");
    await app.tab("Today");
    const tabs = ["History", "Plan", "Settings", "Today"];
    const spots: (readonly [number, number])[] = [];
    for (const name of tabs)
      spots.push(await middle(page.getByRole("link", { name })));
    await change(page);
    for (let round = 0; round < 3; round++)
      for (const [i, [x, y]] of spots.entries()) {
        await page.touchscreen.tap(x, y);
        expect(await hash(page)).toBe(`#/${tabs[i].toLowerCase()}`);
      }
  });

test("a second tap reaches neither a new sheet nor a new screen, and another spot answers at once", async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  // Opens a sheet. The second tap lands where its scrim or paper now is.
  await page.evaluate(() => {
    const w = window as unknown as { hits: string[] };
    w.hits = [];
    addEventListener("click", ({ target }) =>
      w.hits.push(String((target as Element).className)),
    );
  });
  const hits = () =>
    page.evaluate(() => (window as unknown as { hits: string[] }).hits);
  const row = app.button(/Deload \(lighter week\) after/);
  await row.scrollIntoViewIfNeeded();
  await twice(page, row);
  expect((await hits()).at(-1)).toBe("ui-tapped");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".ui-tapped")).toHaveCount(0);

  const start = app.button(/^Start /);
  await twice(page, start);
  await expect(page.locator(".wk-top")).toBeVisible();
  expect((await hits()).at(-1)).toBe("ui-tapped");
  expect(await hash(page)).toBe("#/workout");
  await page.goBack();

  // Two different tabs, one right after the other.
  await expect(page.locator(".ui-tapped")).toHaveCount(0);
  const spots = [];
  for (const name of ["History", "Settings"]) {
    const box = (await page.getByRole("link", { name }).boundingBox())!;
    spots.push([box.x + box.width / 2, box.y + box.height / 2]);
  }
  for (const [x, y] of spots) await page.touchscreen.tap(x, y);
  expect(await hash(page)).toBe("#/settings");
});

/** Every text on screen: how large it is, and whether something cuts it. */
const texts = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("dialog[open]") ?? document.body;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const all: { text: string; at: string; size: number; right: number }[] = [];
    while (walk.nextNode()) {
      const node = walk.currentNode;
      const parent = node.parentElement!;
      if (!node.textContent!.trim() || !parent.getClientRects().length)
        continue;
      if (parent.closest("[class*='-sr'], script, style")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      all.push({
        text: node.textContent!.trim(),
        at: `${parent.closest("[class]")?.className}: ${parent.textContent}`,
        size: parseFloat(getComputedStyle(parent).fontSize),
        right: box.right,
      });
    }
    return all;
  });

test("all text follows the person's text size, and nothing leaves the screen", async ({
  app,
}) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  await open(app);
  const scale = (size: string) =>
    page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, size);
  const compare = async (place: string) => {
    await scale("");
    await page.waitForTimeout(150);
    const normal = await texts(page);
    await scale("200%");
    await page.waitForTimeout(150);
    const large = await texts(page);
    expect(normal.length, place).toBeGreaterThan(3);
    const small = normal
      .map((was, i) => ({ place, was, now: large[i] }))
      .filter(
        ({ was, now }) =>
          !now || now.text !== was.text || now.size < was.size * 1.95,
      );
    expect(small).toEqual([]);
    expect(
      large.filter(({ right }) => right > 321).map(({ at }) => at),
      `${place}, past the edge`,
    ).toEqual([]);
  };
  await compare("Today");
  await expect(app.button(/^Start /)).toBeInViewport({ ratio: 1 });
  await app.button(/Deload \(lighter week\) after/).click();
  await compare("sheet");
  await app.button("Close").click();
  for (const tab of ["Plan", "History", "Settings"] as const) {
    await app.tab(tab);
    await compare(tab);
    // Whole names, full targets, and most of the screen is still the page.
    const bar = await page.locator(".fl-tabs").evaluate((nav) => ({
      height: nav.getBoundingClientRect().height,
      cut: nav.scrollWidth > nav.clientWidth,
      links: [...nav.querySelectorAll("a")].map((a) => {
        const { width, height } = a.getBoundingClientRect();
        return Math.min(width, height) >= 44 && a.scrollWidth <= a.clientWidth;
      }),
    }));
    expect(bar.links).toEqual([true, true, true, true]);
    expect(bar.cut).toBe(false);
    expect(bar.height).toBeLessThan(568 / 5);
  }
});

/** The faintest "×" on screen against what is behind it. */
const faintest = (page: Page) =>
  page.evaluate(() => {
    const paint = document.createElement("canvas").getContext("2d", {
      willReadFrequently: true,
    })!;
    const over = (layers: { color: string; alpha: number }[]) => {
      paint.globalAlpha = 1;
      paint.fillStyle = "#fff";
      paint.fillRect(0, 0, 1, 1);
      for (const { color, alpha } of layers) {
        paint.globalAlpha = alpha;
        paint.fillStyle = color;
        paint.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratios = [...document.querySelectorAll<HTMLElement>("main *")]
      .filter(
        (node) =>
          !node.children.length &&
          node.textContent!.trim() === "×" &&
          node.getClientRects().length,
      )
      .map((node) => {
        const back: { color: string; alpha: number }[] = [];
        let alpha = 1;
        for (let at: HTMLElement | null = node; at; at = at.parentElement) {
          const style = getComputedStyle(at);
          back.unshift({ color: style.backgroundColor, alpha: 1 });
          alpha *= Number(style.opacity);
        }
        const [a, b] = [
          over(back),
          over([...back, { color: getComputedStyle(node).color, alpha }]),
        ].sort((x, y) => y - x);
        return (a + 0.05) / (b + 0.05);
      });
    return { count: ratios.length, least: Math.min(...ratios) };
  });

test('the "×" between weight and reps can be read everywhere', async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  const check = async (place: string) => {
    const { count, least } = await faintest(page);
    expect(count, place).toBeGreaterThan(0);
    expect(least, place).toBeGreaterThanOrEqual(4.5);
  };
  await check("Today");
  await app.button(/^Start /).click();
  await expect(page.locator(".wk-top")).toBeVisible();
  await check("Workout");
});

test.describe("with motion", () => {
  test.use({
    reducedMotion: "no-preference",
    contextOptions: { reducedMotion: "no-preference" },
  });

  test("Undo below the fold comes into view and no further", async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width: 320, height: 568 });
    await open(app);
    await app.tab("Plan");
    const opener = app.button(/^Swap /).first();
    await opener.evaluate((el) => el.scrollIntoView({ block: "end" }));
    await opener.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Use / })
      .first()
      .click();
    await expect(said(page)).toHaveCount(1);
    await page.waitForTimeout(600);
    const under = await said(page).evaluate(
      (line) =>
        line.closest(".fl-scroll")!.getBoundingClientRect().bottom -
        line.getBoundingClientRect().bottom,
    );
    // The 8px it is given, and the margin of the line itself.
    expect(under).toBeGreaterThan(7);
    expect(under).toBeLessThan(17);
  });
});

test("a step back that the browser is slow to take is not taken twice", async ({
  app,
}) => {
  const { page } = app;
  await app.open();
  await app.setup.suggest();
  await app.setup.next("Set muscle priorities");
  await app.setup.next("Plan your time");
  await app.setup.next("Equipment and effort");
  const layer = () =>
    page.evaluate(
      () => (history.state as { formline: { layer: number } }).formline.layer,
    );
  // One for each step, after the question before them.
  await expect.poll(layer).toBe(4);
  await page.evaluate(() => {
    const go = history.go.bind(history);
    history.go = (by) => void setTimeout(() => go(by), 900);
  });
  await app.button("Time").click();
  await expect.poll(layer).toBe(3);
  // Time enough for a second one to arrive.
  await page.waitForTimeout(1500);
  expect(await layer()).toBe(3);
  await expect(app.heading("Plan your time")).toBeVisible();
});

/* The browser takes a moment for each step back. What someone else does to its
   history in that moment comes in between, and is not the step itself. */

/** Runs this once, right after the app has asked for a step back. */
const afterStep = (page: Page, address: string) =>
  page.evaluate((address) => {
    const go = history.go.bind(history);
    history.go = (by) => {
      history.go = go;
      go(by);
      location.hash = address;
    };
  }, address);
/** Longer than any step takes, and than the router waits for a lost one. */
const rested = async (page: Page) => {
  await page.waitForTimeout(2_300);
  return page.evaluate(() => {
    const { index, layer } = history.state.formline;
    return `${location.hash} ${index} ${layer}`;
  });
};

for (const way of ["a sheet closes", "Back leads on", "Back follows a reload"])
  test(`an address opened while ${way} is where it ends`, async ({ app }) => {
    const { page } = app;
    await open(app);
    if (way === "a sheet closes") {
      await app.tab("Plan");
      await app
        .button(/^Swap /)
        .first()
        .click();
      await expect(app.sheet(/^Swap /)).toBeVisible();
      await expect.poll(() => layer(page)).toBe(1);
      await afterStep(page, "#/settings");
      await page.keyboard.press("Escape");
    } else {
      await app.tab("History");
      await page.locator("[data-item]").first().getByRole("button").click();
      await expect(page.locator(".fl-back")).toHaveText("History");
      if (way === "Back follows a reload") await app.reload();
      await afterStep(page, "#/settings");
      await page.locator(".fl-back").click();
    }
    await expect(app.heading("Settings")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await rested(page)).toBe("#/settings 2 0");
    await expect(app.heading("Settings")).toBeVisible();

    // One step back is the screen before it, and the next one is Today.
    await page.goBack();
    const before = way === "a sheet closes" ? "Synthetic" : "History";
    await expect(app.heading(before)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => layer(page)).toBe(0);
    await page.goBack();
    await expect(app.button(/^Start /)).toBeVisible();
  });

test("the system's Back while two views close is one screen back", async ({
  app,
}) => {
  const { page, editor } = app;
  await open(app);
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  const [first] = await editor.dayNames();
  await editor.openDay(first);
  await app.sheet(first).getByRole("button", { name: "Add exercise" }).click();
  await expect(app.sheet("Add exercise")).toBeVisible();
  await expect.poll(() => layer(page)).toBe(2);
  await page.evaluate(() => {
    const go = history.go.bind(history);
    history.go = (by) => {
      history.go = go;
      // The other Back gets there first, and this step starts from there.
      addEventListener("popstate", () => go(by), { once: true, capture: true });
      go(-1);
    };
  });
  await app.button("Close").click();
  await expect(app.button("New plan")).toBeVisible();
  expect(await rested(page)).toBe("#/plan 1 0");
  await expect(app.button("New plan")).toBeVisible();
});

/** Words in Setup's answers that are broken, or leave the control they are in. */
const cutWords = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("dialog[open]") ?? document;
    const cut: string[] = [];
    const answers = root.querySelectorAll<HTMLElement>(
      ".ui-chip, .ui-day, .ui-cell, .ui-option, .ui-check-row, .fs-pick",
    );
    for (const answer of answers) {
      const box = answer.getBoundingClientRect();
      if (!box.height || !answer.checkVisibility()) continue;
      const mark = answer.querySelector(".ui-mark");
      const edge = answer.matches(".ui-chip")
        ? mark!.getBoundingClientRect().left
        : box.right;
      if (Math.min(box.width, box.height) < 44)
        cut.push(`${answer.textContent}: ${box.width} × ${box.height}`);
      const walk = document.createTreeWalker(answer, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const node = walk.currentNode;
        if (node.parentElement!.closest("[class*='-sr']")) continue;
        for (const { 0: word, index } of node.textContent!.matchAll(
          /[^\s–]+/g,
        )) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + word.length);
          const at = range.getBoundingClientRect();
          if (range.getClientRects().length > 1) cut.push(`${word}: broken`);
          if (at.right > edge + 1 || at.left < box.left - 1)
            cut.push(`${word}: ${at.left}–${at.right} in ${box.left}–${edge}`);
          if (at.bottom > box.bottom + 1 || at.top < box.top - 1)
            cut.push(`${word}: taller than its control`);
        }
      }
    }
    return { count: answers.length, cut };
  });

for (const [width, height] of [
  [390, 844],
  [320, 568],
])
  test(`every answer in Setup is whole at 200% text (${width} × ${height})`, async ({
    app,
  }) => {
    const { page, setup } = app;
    await page.setViewportSize({ width, height });
    await app.open();
    const check = async (place: string) => {
      await page.waitForTimeout(100);
      const { count, cut } = await cutWords(page);
      expect(count, place).toBeGreaterThan(1);
      expect.soft(cut, place).toEqual([]);
    };
    // Three in a row at the usual size on an ordinary phone, two on a small one.
    await setup.suggest();
    await setup.next("Set muscle priorities");
    const columns = () =>
      page
        .locator(".ui-chips")
        .evaluate(
          (grid) =>
            getComputedStyle(grid).gridTemplateColumns.split(" ").length,
        );
    expect(await columns()).toBe(width > 370 ? 3 : 2);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await check("priorities");
    await app.button(/^Adjust all muscles/).click();
    await check("all muscles");
    await page.keyboard.press("Escape");
    await setup.next("Plan your time");
    await page.getByRole("switch", { name: /Choose weekdays/ }).check();
    await check("weekdays");
    await setup.next("Equipment and effort");
    await check("equipment");
    const past = await page.locator(".fs-link-row").evaluateAll((rows) =>
      rows.flatMap((row) => {
        const name = row.querySelector("b")!;
        const range = document.createRange();
        const broken = [...name.textContent!.matchAll(/\S+/g)].filter(
          ({ 0: word, index }) => {
            range.setStart(name.firstChild!, index);
            range.setEnd(name.firstChild!, index + word.length);
            return range.getClientRects().length > 1;
          },
        );
        const end = row.lastElementChild!.getBoundingClientRect().right;
        return [
          ...broken.map(([word]) => `${word}: broken`),
          ...(end > row.getBoundingClientRect().right + 0.5
            ? [`${name.textContent}: too wide`]
            : []),
        ];
      }),
    );
    expect(past).toEqual([]);
    await app.button(/^Exercises to avoid/).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("avoid.png") });
    await check("avoid");
  });
