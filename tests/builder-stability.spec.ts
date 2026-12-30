import type { Locator, Page } from "@playwright/test";
import type { State } from "../src/model";
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const SIZES = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];

const settled = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });

const enlarge = (page: Page, text: string) =>
  page.evaluate(
    (text) => (document.documentElement.style.fontSize = text),
    text,
  );

/** Where every lift of the list is on the screen, by its id. */
async function rowsOf(page: Page) {
  await settled(page);
  return page
    .locator("[data-pane] [data-item]")
    .evaluateAll((nodes) =>
      nodes.map((node): [string, number] => [
        (node as HTMLElement).dataset.item!,
        node.getBoundingClientRect().top,
      ]),
    );
}

/** The same below the header, which is not as high in Search as in Browse. */
async function rowsInPane(page: Page) {
  const rows = await rowsOf(page);
  const edge = await page
    .locator("[data-pane]")
    .evaluate((pane) => pane.getBoundingClientRect().top);
  return rows.map(([id, y]): [string, number] => [id, y - edge]);
}

/** The furthest that any row went. The list has to hold the same lifts. */
async function drift(page: Page, was: [string, number][], rows = rowsOf) {
  const now = await rows(page);
  expect(now.map(([id]) => id)).toEqual(was.map(([id]) => id));
  return Math.max(...now.map(([, y], i) => Math.abs(y - was[i][1])));
}

const scrollTo = async (page: Page, part: number) => {
  await page.locator("[data-pane]").evaluate((pane, part) => {
    pane.scrollTop = (pane.scrollHeight - pane.clientHeight) * part;
  }, part);
  await settled(page);
};
const scrolled = (page: Page) =>
  page.locator("[data-pane]").evaluate((pane) => pane.scrollTop);

const shortlist = (app: App) =>
  app.page.getByRole("group", { name: "Lifts to show first" });
const firstLift = (app: App) =>
  app.page.locator("[data-pane] [data-item] b").first();

/** Day 1 has lifts that the list marks "In day". Days 2 and 3 are empty. */
async function twoKinds(app: App) {
  const builder = new BuilderScreen(app);
  await builder.open(3);
  await builder.shape("Upper");
  await builder.pick(UPPER);
  await builder.toDay.tap();
  await builder.toLifts.tap();
  await expect(builder.row(UPPER[0])).toContainText("In day");
  return builder;
}

for (const viewport of SIZES)
  for (const text of ["100%", "150%", "200%"])
    test(`${viewport.width} px, ${text} text: no row moves with another day or a pick`, async ({
      app,
    }, info) => {
      const { page } = app;
      await page.setViewportSize(viewport);
      await app.open();
      await enlarge(page, text);
      const builder = await twoKinds(app);
      let most = 0;
      const stays = async (what: string, change: () => Promise<void>) => {
        const was = await rowsOf(page);
        await change();
        const moved = await drift(page, was);
        most = Math.max(most, moved);
        expect(moved, what).toBeLessThanOrEqual(1);
      };
      const go = (n: number) => async () => {
        await builder.day(n).tap();
        await expect(builder.day(n)).toHaveAccessibleName(/, selected$/);
      };
      // The last days first, so an empty one is also left for an empty one.
      for (const [where, part] of [
        ["at the top", 0],
        ["in the middle", 0.5],
        ["at the end", 1],
      ] as const) {
        await scrollTo(page, part);
        for (const n of [2, 3, 1, 3, 1])
          await stays(`Day ${n}, ${where}`, go(n));
      }
      await scrollTo(page, 0);
      await go(2)();
      const strip = (await builder.day(2).boundingBox())!.y;
      await go(1)();
      expect((await builder.day(2).boundingBox())!.y).toBe(strip);

      // The first pick takes Copy from… away, and the last one brings it back.
      await go(2)();
      const row = builder.row(UPPER[0]);
      await expect(app.button("Copy from…")).toBeVisible();
      await stays("the first pick", async () => {
        await row.evaluate((node: HTMLElement) => node.click());
        await expect(row).toHaveAttribute("aria-pressed", "true");
      });
      await expect(app.button("Copy from…")).toBeHidden();
      await stays("taking it back", async () => {
        await row.evaluate((node: HTMLElement) => node.click());
        await expect(row).toHaveAttribute("aria-pressed", "false");
      });
      info.annotations.push({ type: "drift", description: `${most} px` });
      console.log(`${viewport.width} px, ${text}: at most ${most} px`);
    });

test("results and the field stay put while typing for more than one day", async ({
  app,
}) => {
  const { page } = app;
  await app.open();
  const builder = await twoKinds(app);
  await builder.find("cable");
  await expect(builder.search).toBeFocused();
  await scrollTo(page, 0.5);
  for (const n of [2, 1, 3]) {
    const was = await rowsOf(page);
    await builder.day(n).tap();
    expect(await drift(page, was)).toBeLessThanOrEqual(1);
    await expect(builder.search).toBeFocused();
    await expect(builder.search).toHaveValue("cable");
  }
});

test("on a day with lifts a shortcut opens lifts and leaves the name", async ({
  app,
}) => {
  const { page } = app;
  await app.open();
  const builder = await twoKinds(app);
  await expect(app.button("Upper")).toHaveAttribute("aria-pressed", "true");
  await scrollTo(page, 0.5);
  await app.button("Upper").evaluate((node: HTMLElement) => node.focus());
  await scrollTo(page, 0);
  await app.button("Lower").tap();
  await expect(firstLift(app)).toHaveText(LOWER[0]);
  await expect(app.button("Lower")).toHaveAttribute("aria-pressed", "true");
  await expect(app.heading("Upper")).toBeVisible();
  await expect(builder.day(1)).toHaveAccessibleName(
    "Day 1, Upper, 6 exercises, selected",
  );

  await app.button("More").tap();
  const sheet = app.sheet("Lifts to show first");
  await sheet.getByRole("button", { name: "Push" }).tap();
  await expect(sheet).toBeHidden();
  await expect(app.heading("Upper")).toBeVisible();
  await expect(app.button("More, Push is open")).toBeVisible();

  // An empty day is named by the same button, until it has a lift.
  await builder.day(2).tap();
  await expect(shortlist(app)).toBeHidden();
  await app.button("Upper").tap();
  await expect(app.heading("Upper B")).toBeVisible();
  await builder.shape("Lower");
  await builder.pick(LOWER.slice(0, 1));
  await app.button("Upper").tap();
  await expect(app.heading("Lower")).toBeVisible();
  await expect(firstLift(app)).toHaveText(UPPER[0]);
});

test("a day that was filled with a copy only gets a name, and stays open", async ({
  app,
}) => {
  await app.open();
  const builder = await twoKinds(app);
  await builder.toDay.tap();
  await builder.day(2).tap();
  await builder.copyFrom("Upper");
  await app.button("Rename Upper B").tap();
  await app.sheet("Name this day").getByRole("button", { name: "Push" }).tap();
  await expect(app.heading("Push")).toBeVisible();
  await builder.expectLifts(UPPER);
});

for (const viewport of SIZES)
  test(`${viewport.width} px: the shortlist and every place come back after a reload at once`, async ({
    app,
    server,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    await app.open();
    await app.readyOffline();
    await server.stop();
    const builder = await twoKinds(app);
    await app.button("Lower").tap();
    await expect(firstLift(app)).toHaveText(LOWER[0]);
    const reload = async () => {
      const was = await rowsOf(page);
      await app.reload();
      await expect(builder.week).toBeVisible();
      expect(await drift(page, was)).toBeLessThanOrEqual(1);
    };
    // Day 1 is Upper, and what was open is Lower, part of the way down.
    await scrollTo(page, 0.02);
    expect(await scrolled(page)).toBeGreaterThan(10);
    await reload();
    await expect(firstLift(app)).toHaveText(LOWER[0]);
    await scrollTo(page, 0.4);
    const browse = await rowsOf(page);
    await reload();

    // Muscle has a place of its own beside the one in Browse.
    await builder.filter("Muscle").tap();
    await app.button("Chest").tap();
    await scrollTo(page, 0.7);
    await reload();
    await builder.filter("Browse").tap();
    expect(await drift(page, browse)).toBeLessThanOrEqual(1);

    // Other words are other results, which start at their top.
    await builder.find("cable");
    await scrollTo(page, 0.7);
    await reload();
    await expect(builder.search).not.toBeFocused();
    await builder.find("dumbbell");
    await settled(page);
    expect(await scrolled(page)).toBe(0);
    await app.button("Close search").tap();
    expect(await drift(page, browse)).toBeLessThanOrEqual(1);
  });

/** Larger text from the first paint of every load, as a phone has it. */
const alwaysEnlarge = (page: Page, text: string) =>
  page.addInitScript((text) => {
    const enlarge = () => {
      if (!document.documentElement) return false;
      document.documentElement.style.fontSize = text;
      return true;
    };
    if (enlarge()) return;
    const watch = new MutationObserver(() => enlarge() && watch.disconnect());
    watch.observe(document, { childList: true });
  }, text);

for (const viewport of SIZES)
  test(`${viewport.width} px, 200% text: Search with nothing typed comes back in place, and so does Browse`, async ({
    app,
    server,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    await alwaysEnlarge(page, "200%");
    await app.open();
    await app.readyOffline();
    await server.stop();
    const builder = await twoKinds(app);
    // More than the one line that is assumed until it is measured.
    const shortcuts = (await shortlist(app).boundingBox())!;
    expect(shortcuts.height).toBeGreaterThan(100);

    const openSearch = async () => {
      await builder.filter("Search").tap();
      // Enter puts the keyboard away.
      await builder.search.press("Enter");
      await expect(builder.search).not.toBeFocused();
      await expect(builder.search).toHaveValue("");
      await expect(shortlist(app)).toBeHidden();
    };
    const moves: number[] = [];
    const reload = async () => {
      expect(await scrolled(page)).toBeGreaterThan(200);
      const was = await rowsOf(page);
      await app.reload();
      await expect(builder.search).toBeVisible();
      await expect(builder.search).not.toBeFocused();
      moves.push(await drift(page, was));
      expect.soft(moves.at(-1), "after a reload").toBeLessThanOrEqual(1);
    };
    const close = async (was: [string, number][]) => {
      await app.button("Close search").tap();
      await expect(shortlist(app)).toBeVisible();
      moves.push(await drift(page, was, rowsInPane));
      expect.soft(moves.at(-1), "back in Browse").toBeLessThanOrEqual(1);
    };

    // Left in Browse, and not moved in Search.
    await scrollTo(page, 0.1);
    const browse = await rowsInPane(page);
    await openSearch();
    await reload();
    await close(browse);

    // Moved in Search, before the reload and after it.
    await openSearch();
    await scrollTo(page, 0.5);
    await reload();
    await scrollTo(page, 0.7);
    await close(await rowsInPane(page));
    console.log(`${viewport.width} px, empty Search: ${moves.join(", ")} px`);
  });

/**
 * While a place is held after a reload, moves the words down by 3 px in a list
 * that stays as long, as a late font can. Then all text gets larger, which is
 * when the place has to be put back.
 */
const lateFont = (page: Page) =>
  page.addInitScript(() => {
    const frames = async (n: number) => {
      while (n--) await new Promise(requestAnimationFrame);
    };
    const run = async () => {
      let pane: Element | null;
      while (!(pane = document.querySelector("[data-pane]"))?.scrollTop)
        await frames(1);
      const seen = [pane.scrollTop];
      const size = () => `${pane.scrollHeight} ${pane.clientHeight}`;
      const was = size();
      await frames(2);
      // Chrome follows this. It would not follow another padding or margin of
      // what holds the words.
      const rows = [...pane.querySelectorAll<HTMLElement>("[data-item]")];
      const more = document.createElement("div");
      more.style.height = "3px";
      rows[0]!.before(more);
      rows.at(-1)!.style.marginBottom = "-3px";
      const same = size() === was;
      for (let i = 0; i < 4; i++) {
        await frames(1);
        seen.push(pane.scrollTop);
      }
      document.documentElement.style.fontSize = "103%";
      await frames(3);
      seen.push(pane.scrollTop);
      return { same, seen };
    };
    if (sessionStorage.getItem("late")) Object.assign(window, { late: run() });
  });

for (const viewport of SIZES)
  test(`${viewport.width} px: a late font that moves no line does not end the hold of a place`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    await lateFont(page);
    await app.open();
    const builder = await twoKinds(app);
    await scrollTo(page, 0.4);
    const top = await scrolled(page);
    expect(top).toBeGreaterThan(200);
    await builder.kept();
    await page.evaluate(() => sessionStorage.setItem("late", "1"));
    await app.reload();
    const { same, seen } = await page.evaluate(
      () =>
        (
          window as unknown as {
            late: Promise<{ same: boolean; seen: number[] }>;
          }
        ).late,
    );
    // The browser is not told of another size, so nothing else explains a move.
    expect(same).toBe(true);
    for (const place of seen)
      expect(Math.abs(place - top)).toBeLessThanOrEqual(1);
    // Afterwards the browser keeps the row in sight again by itself.
    await expect
      .poll(() =>
        page
          .locator("[data-pane]")
          .evaluate((pane) => (pane as HTMLElement).style.overflowAnchor),
      )
      .toBe("");
  });

test("no place or shortlist goes into the plan or a backup", async ({
  app,
}) => {
  const { page } = app;
  await app.open();
  const builder = new BuilderScreen(app);
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick(UPPER);
  await builder.day(2).tap();
  await builder.shape("Lower");
  await builder.pick(LOWER);
  await scrollTo(page, 0.5);
  await builder.week.tap();
  await builder.save.tap();
  await expect(app.button("Start Upper")).toBeVisible();
  const state: State = await builder.saved();
  expect(JSON.stringify(state)).not.toMatch(/scroll|shortlist/i);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.includes("builder")),
    ),
  ).toEqual([]);
});

/** As a phone does it: over the page, with only the visual viewport smaller. */
const raiseKeyboard = (page: Page, height: number) =>
  page.evaluate((height) => {
    const real = Object.getOwnPropertyDescriptor(
      VisualViewport.prototype,
      "height",
    )!;
    Object.defineProperty(VisualViewport.prototype, "height", {
      configurable: true,
      get() {
        return real.get!.call(this) - height;
      },
    });
    visualViewport!.dispatchEvent(new Event("resize"));
  }, height);

interface Reach {
  id: string | undefined;
  text: string;
  width: number;
  height: number;
  x: number;
  y: number;
}
/** How much of what has focus can be hit, and the middle of that part. */
const reachOf = (page: Page, screen: number) =>
  page.evaluate(async (screen): Promise<Reach> => {
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
    const node = document.activeElement as HTMLElement;
    const { left, right, top, bottom } = node.getBoundingClientRect();
    const hits = (x: number, y: number) => {
      const at = y < screen ? document.elementFromPoint(x, y) : null;
      return !!at && node.contains(at);
    };
    let height = 0;
    let run = 0;
    let y = 0;
    for (let at = Math.ceil(top); at < bottom; at++) {
      run = hits(left + 24, at) && hits(right - 24, at) ? run + 1 : 0;
      if (run > height) [height, y] = [run, at - run / 2];
    }
    return {
      id: node.dataset.item,
      text: node.textContent!,
      width: right - left,
      height,
      x: (left + right) / 2,
      y,
    };
  }, screen);

test("320 px, 200% text: every lift can be brought into reach and tapped", async ({
  app,
}) => {
  const { page } = app;
  await page.setViewportSize(SIZES[1]);
  await app.open();
  await enlarge(page, "200%");
  const builder = await twoKinds(app);
  await builder.day(2).tap();

  /** Goes through the whole list with Tab, and taps one lift on the way. */
  const through = async (from: Locator, name: string, screen: number) => {
    const count = await page.locator("[data-pane] [data-item]").count();
    await from.focus();
    let least = Infinity;
    let tapped = false;
    const seen = new Set<string>();
    for (let i = 0; i < count + 3 && seen.size < count; i++) {
      await page.keyboard.press("Tab");
      const { id, text, width, height, x, y } = await reachOf(page, screen);
      if (!id) continue;
      seen.add(id);
      expect(width, text).toBeGreaterThanOrEqual(44);
      expect(height, text).toBeGreaterThanOrEqual(44);
      least = Math.min(least, height);
      if (!text.startsWith(name)) continue;
      await page.touchscreen.tap(x, y);
      await expect(builder.row(name)).toHaveAttribute("aria-pressed", "true");
      await builder.row(name).focus();
      tapped = true;
    }
    expect(seen.size).toBe(count);
    expect(tapped).toBe(true);
    return least;
  };
  const list = await through(app.button("More"), "Romanian Deadlift", 568);

  const keyboard = 253;
  await builder.find("curl");
  await raiseKeyboard(page, keyboard);
  await expect(builder.toDay).toBeHidden();
  // Only the field keeps it up, so the results are measured right below it.
  await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("main")!;
    main.style.setProperty("height", `${visualViewport!.height}px`);
  });
  const results = await through(
    builder.search,
    "Lying Leg Curl",
    568 - keyboard,
  );
  console.log(
    `least height in reach: ${list} px in the list, ${results} px over a keyboard`,
  );
});
