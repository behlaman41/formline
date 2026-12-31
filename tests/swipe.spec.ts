import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import { App } from "./support/app";
import { Finger, type Spot } from "./support/finger";
import { expect, test } from "./support/test";

const TABS = ["Today", "History", "Plan", "Settings"] as const;
type Tab = (typeof TABS)[number];

/** Enough finished workouts to scroll through. */
function log(count = 24, active = false): State {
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
    { buildingPasses: 20 },
  );
  let state = fresh(plan, 1000);
  for (let ago = count * 2; ago > 0; ago -= 2) {
    const now = Date.now() - ago * 864e5;
    state = start(state, now);
    for (const entry of state.active!.entries)
      entry.sets = entry.sets.map(() => ({ kg: 60, reps: 10, rir: 2 }));
    state = finish(state, now + 30 * 60_000);
  }
  return active ? start(state, Date.now()) : state;
}

async function open(app: App, state = log()) {
  await app.open();
  await app.chooseBackup({ name: "log.json", content: exportData(state) });
  if (state.active) await expect(app.workout.screen).toBeVisible();
  else {
    await expect(app.button(/^Start /)).toBeVisible();
    await ready(app.page);
  }
}

/**
 * Stores another log in a second window. Called, the result tells this one, the
 * way sync does when it has brought something from another device.
 */
async function incoming(app: App, context: BrowserContext, state: State) {
  const other = new App(await context.newPage(), app.url);
  await other.open();
  await other.tab("Settings");
  await other.chooseBackup({ name: "log.json", content: exportData(state) });
  await other.button("Replace log").click();
  await expect(other.toast("Backup restored")).toBeVisible();
  await other.saved();
  await other.page.close();
  return () =>
    app.page.evaluate(() => {
      const channel = new BroadcastChannel("formline-sync");
      channel.postMessage({ stop: true });
      channel.close();
    });
}
const newLog = log(3);
const rows = (page: Page, where = "main") =>
  page.locator(`${where} [data-item]`);

/** What is played takes ten times as long, so a test can be there in time. */
const slowly = (page: Page) =>
  page.evaluate(() => {
    const { animate } = Element.prototype;
    Element.prototype.animate = function (frames, options) {
      const { duration, ...rest } = options as KeyframeAnimationOptions;
      return animate.call(this, frames, {
        ...rest,
        duration: Number(duration) * 10,
      });
    };
  });

/** The screens beside this one are drawn in the time that is left over. */
const ready = (page: Page) => page.waitForTimeout(900);

const middle = (page: Page): Spot => {
  const { width, height } = page.viewportSize()!;
  return [width / 2, height / 2];
};
/** The next screen comes in from the right, so the finger goes left. */
async function flick(finger: Finger, to: "next" | "before", at?: Spot) {
  const [x, y] = at ?? middle(finger.page);
  const way = to === "next" ? -1 : 1;
  await finger.flick([x - way * 60, y], [x + way * 70, y + 6]);
}

const hash = (page: Page) => page.evaluate(() => location.hash);
const current = (page: Page) =>
  page.getByRole("navigation", { name: "Main" }).locator("[aria-current]");
const steps = (page: Page) => page.evaluate(() => history.length);

/** Where every screen that is in the page is, by its title. */
const screens = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main")].map((main) => {
      const { x, width } = main.getBoundingClientRect();
      return { title: main.querySelector("h1")!.textContent!, x, width };
    }),
  );
/** Nothing moves any more, and there is only this one. */
async function settled(page: Page, tab: Tab) {
  await expect(current(page)).toHaveText(tab);
  await expect(page.locator("main")).toHaveCount(1);
  await expect.poll(async () => (await screens(page))[0].x).toBe(0);
  await expect.poll(() => hash(page)).toBe(`#/${tab.toLowerCase()}`);
  await expect(page.locator(".fl-deck")).not.toHaveAttribute("data-moving");
}

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("a swipe leads through all four screens and back", async ({ app }) => {
    const { page } = app;
    await open(app);
    const finger = new Finger(page);
    for (const tab of TABS.slice(1)) {
      await flick(finger, "next");
      await settled(page, tab);
      await ready(page);
    }
    for (const tab of TABS.slice(0, 3).reverse()) {
      await flick(finger, "before");
      await settled(page, tab);
      await ready(page);
    }
  });

  test("both screens and the mark follow the finger, and nothing else happens until it lets go", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await ready(page);
    const { width } = page.viewportSize()!;
    const mark = page.locator(".fl-tabs-mark");
    const markX = async () => (await mark.boundingBox())!.x;
    const rest = await markX();
    const cell = (await mark.boundingBox())!.width;
    const [x, y] = middle(page);
    const finger = new Finger(page);
    await finger.down([x, y]);
    // The first that is heard of it can be late. It is under the finger at once,
    // short only of the 6 px that it takes to tell which way it goes.
    for (const dx of [-60, -64, -140, -30]) {
      await finger.move([x + dx, y], 0);
      const gone = dx + 6;
      await expect
        .poll(async () =>
          (await screens(page)).map(({ title, x }) => [title, Math.round(x)]),
        )
        .toEqual([
          ["History", gone],
          ["Synthetic", gone + width],
        ]);
      expect(await markX()).toBeCloseTo(rest - (gone / width) * cell, 0);
    }
    // Past where it began, the screen on the other side comes in.
    await finger.move([x + 80, y], 60);
    const [, , today] = await screens(page);
    expect(today.x).toBeCloseTo(86 - width, 0);
    await expect(current(page)).toHaveText("History");
    expect(await hash(page)).toBe("#/history");
    // For a screen reader there is one screen all along, and for a tap as well.
    await expect(page.getByRole("main")).toHaveCount(1);
    await page.locator("[data-aside] summary").first().dispatchEvent("click");
    await expect(page.locator("[data-aside] details[open]")).toHaveCount(0);
    await finger.move([x - 10, y], 60);
    await finger.up({ still: true });
    await settled(page, "History");
    expect(await markX()).toBe(rest);
  });

  test("a mouse button down on a tab or on Back lays out what is to come, and nobody meets it", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await ready(page);
    const aside = page.locator("[data-aside]");
    const press = (what: Locator) =>
      what.dispatchEvent("pointerdown", {
        isPrimary: true,
        pointerType: "mouse",
      });
    await press(app.page.getByRole("link", { name: "Settings" }));
    await expect(aside.locator("h1")).toHaveText("Settings");
    // Out of sight, and not there for a screen reader.
    expect((await aside.boundingBox())!.x).toBeGreaterThanOrEqual(
      page.viewportSize()!.width,
    );
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(current(page)).toHaveText("History");
    // It was no click.
    await expect(aside).toHaveCount(0);
    await expect(app.heading("History")).toBeVisible();

    await page.locator("[data-item] button").first().click();
    await expect(page.locator(".fl-back")).toBeVisible();
    await ready(page);
    await press(page.locator(".fl-back"));
    await expect(aside.locator("h1")).toHaveText("History");
    await page.locator(".fl-back").click();
    await expect(aside).toHaveCount(0);
    await expect(app.heading("History")).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
  });

  // Safari on an iPhone sends no click when something appears while a finger
  // is down or just after: the tab could not be tapped.
  test("nothing is added to the page while a finger is on a tab or on Back", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await ready(page);
    const finger = new Finger(page);
    const centre = async (what: Locator): Promise<Spot> => {
      const box = (await what.boundingBox())!;
      return [box.x + box.width / 2, box.y + box.height / 2];
    };
    /** Whether anything was added to or shown in the page while it was held. */
    const held = async (what: Locator) => {
      await page.evaluate(() => {
        const page = window as Window & { added?: number };
        page.added = 0;
        new MutationObserver((records) => {
          for (const { type, addedNodes, target } of records)
            if (type === "childList" ? addedNodes.length : target.isConnected)
              page.added!++;
        }).observe(document.querySelector(".fl-deck")!, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["style", "hidden", "data-aside"],
        });
      });
      if (finger.real) await finger.down(await centre(what));
      else
        await what.dispatchEvent("pointerdown", {
          isPrimary: true,
          pointerType: "touch",
        });
      await page.waitForTimeout(400);
      return page.evaluate(() => (window as Window & { added?: number }).added);
    };
    const settings = app.page.getByRole("link", { name: "Settings" });
    expect(await held(settings)).toBe(0);
    await expect(page.locator("[data-aside]")).toHaveCount(0);
    if (finger.real) await finger.up();
    else await settings.click();
    await expect(app.heading("Settings")).toBeVisible();
    await expect(current(page)).toHaveText("Settings");

    await app.tab("History");
    await page.locator("[data-item] button").first().click();
    await expect(page.locator(".fl-back")).toBeVisible();
    await ready(page);
    expect(await held(page.locator(".fl-back"))).toBe(0);
    if (finger.real) await finger.up();
    else await page.locator(".fl-back").click();
    await expect(app.heading("History")).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
  });

  test("a short drag springs back and leaves no trace", async ({ app }) => {
    const { page } = app;
    await open(app);
    const before = await steps(page);
    const [x, y] = middle(page);
    const finger = new Finger(page);
    await finger.down([x, y]);
    await finger.move([x - 110, y], 200);
    await finger.up({ still: true });
    await settled(page, "Today");
    // Pushed back at the last moment is no as well, however far it was.
    await finger.down([x + 150, y]);
    await finger.move([x - 120, y], 200);
    await finger.up({ still: true });
    await settled(page, "History");
    await app.tab("Today");
    await ready(page);
    await finger.down([x + 150, y]);
    await finger.move([x - 120, y], 200);
    await finger.move([x + 90, y], 60);
    await finger.up();
    await settled(page, "Today");
    expect(await steps(page)).toBe(before + 2);
  });

  test("a slow drag goes on from two fifths of the way", async ({ app }) => {
    const { page } = app;
    await open(app);
    const [x, y] = middle(page);
    const finger = new Finger(page);
    await finger.down([x + 120, y]);
    await finger.move([x - 90, y], 300);
    await finger.up({ still: true });
    await settled(page, "History");
  });

  test("the ends give a little and lead nowhere", async ({ app }) => {
    const { page } = app;
    await open(app);
    const finger = new Finger(page);
    for (const [tab, way] of [
      ["Today", 1],
      ["Settings", -1],
    ] as const) {
      await app.tab(tab);
      await ready(page);
      const [x, y] = middle(page);
      await finger.down([x - way * 100, y]);
      await finger.move([x + way * 80, y], 160);
      const now = await screens(page);
      expect(now).toHaveLength(1);
      const given = now[0].x * way;
      expect(given).toBeGreaterThan(20);
      expect(given).toBeLessThan(90);
      await finger.up();
      await settled(page, tab);
    }
  });

  test("a swipe is a tap on the tab: the address, Back, the place and the focus", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    const before = await steps(page);
    const top = () =>
      page.locator(".fl-scroll").evaluate((node) => node.scrollTop);
    const finger = new Finger(page);
    await flick(finger, "next");
    await settled(page, "History");
    await expect(app.heading("History")).toBeFocused();
    await page.locator(".fl-scroll").evaluate((node) => (node.scrollTop = 260));
    await ready(page);
    await flick(finger, "next");
    await settled(page, "Plan");
    expect(await steps(page)).toBe(before + 2);
    await ready(page);
    // It comes in the way it was left, not only once it is there.
    const [x, y] = middle(page);
    await finger.down([x - 60, y]);
    await finger.move([x + 60, y], 100);
    expect(
      await page
        .locator("[data-aside] .fl-scroll")
        .evaluate((node) => node.scrollTop),
    ).toBe(260);
    await finger.move([x + 120, y], 30);
    await finger.up();
    await settled(page, "History");
    expect(await top()).toBe(260);
    await page.goBack();
    await settled(page, "Plan");
    await page.goBack();
    await settled(page, "History");
    expect(await top()).toBe(260);
    await page.goBack();
    await settled(page, "Today");
    await page.goForward();
    await settled(page, "History");
  });

  test("the next tap counts at once, where the finger let go as well", async ({
    app,
  }) => {
    const { page } = app;
    // Before the app listens, so it also hears a click that the app stops.
    await page.addInitScript(() => {
      const heard: string[] = [];
      Object.assign(window, { heard });
      for (const type of ["pointerdown", "pointerup", "pointercancel", "click"])
        addEventListener(type, () => heard.push(type), true);
      addEventListener("touchmove", (event) =>
        Object.assign(window, { stopped: event.defaultPrevented }),
      );
    });
    const heard = () =>
      page.evaluate(() => Reflect.get(window, "heard") as string[]);
    await open(app);
    const finger = new Finger(page);
    await flick(finger, "next");
    await expect(current(page)).toHaveText("History");
    await expect(page.locator(".ui-tapped")).toHaveCount(0);
    await expect(page.locator("main")).toHaveCount(1);
    // Or Chrome takes the finger for one that scrolls, and glides on. On Linux
    // that swallows the tap, on a Mac it does not.
    expect(await page.evaluate(() => Reflect.get(window, "stopped"))).toBe(
      true,
    );
    const [x, y] = middle(page);
    // Within the time in which a double tap would still be caught.
    const before = (await heard()).length;
    await page.touchscreen.tap(x - 70, y + 6);
    // Tells whether the browser made no click, or the app dropped it.
    await expect
      .poll(async () => (await heard()).slice(before))
      .toEqual(["pointerdown", "pointerup", "click"]);
    await expect.poll(() => hash(page)).toMatch(/^#\/session\//);
  });

  test("swipes in quick succession each count, also back and forth", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    const finger = new Finger(page);
    for (let i = 0; i < 3; i++) await flick(finger, "next");
    await settled(page, "Settings");
    await flick(finger, "before");
    await flick(finger, "next");
    await flick(finger, "before");
    await settled(page, "Plan");
    await expect(app.heading("Synthetic")).toBeFocused();
    await app.tab("Today");
    await settled(page, "Today");
    await expect(app.button(/^Start /)).toBeVisible();
  });

  test("a tab tapped while a swipe settles wins", async ({ app }) => {
    const { page } = app;
    await open(app);
    await flick(new Finger(page), "next");
    await page.evaluate(() =>
      document.querySelectorAll<HTMLElement>(".fl-tabs a")[3].click(),
    );
    await settled(page, "Settings");
    await expect(app.heading("Settings")).toBeVisible();
  });

  test("scrolling stays scrolling, however much of an arc it is", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await ready(page);
    const [x, y] = middle(page);
    const finger = new Finger(page);
    const pane = page.locator(".fl-scroll");
    let top = 0;
    for (const lean of [0, 60, -60]) {
      await finger.down([x, y + 100]);
      await finger.move([x + lean, y], 160);
      // Once it scrolls it goes on scrolling, wherever the finger goes.
      await finger.move([x + lean * 2 + 60, y - 20], 100);
      expect((await screens(page)).map(({ x }) => x)).toEqual([0]);
      await finger.up({ still: true });
      if (finger.real) {
        const now = await pane.evaluate((node) => node.scrollTop);
        expect(now).toBeGreaterThan(top + 60);
        top = now;
      }
      await settled(page, "History");
    }
  });

  test("what moves sideways itself keeps its finger", async ({ app }) => {
    const { page } = app;
    await open(app);
    await app.tab("Settings");
    await ready(page);
    const finger = new Finger(page);
    // None of the four has such a thing yet, or not everywhere.
    for (const [what, html] of [
      ["a field", '<input value="Some words" style="width:100%">'],
      ["a slider", '<div role="slider" style="height:44px">Slide</div>'],
      [
        "a handle to drag by",
        '<button style="touch-action:none;width:100%;height:44px">Move</button>',
      ],
      [
        "a row that scrolls",
        '<div style="overflow-x:auto"><p style="width:900px;height:44px">Wide</p></div>',
      ],
    ]) {
      const box = await page.evaluate((html) => {
        document.querySelector("#probe")?.remove();
        const probe = document.createElement("div");
        probe.id = "probe";
        probe.innerHTML = html;
        document.querySelector("main h1")!.after(probe);
        const { x, y, width, height } =
          probe.firstElementChild!.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      }, html);
      await finger.down([box.x - 60, box.y]);
      await finger.move([box.x + 90, box.y], 120);
      expect(await screens(page), what).toHaveLength(1);
      expect((await screens(page))[0].x, what).toBe(0);
      await finger.up();
      await expect(current(page), what).toHaveText("Settings");
    }
  });

  test("text that is marked, and someone who types, are left alone", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.tab("Plan");
    await ready(page);
    const finger = new Finger(page);
    await page.evaluate(() =>
      getSelection()!.selectAllChildren(document.querySelector("main h1")!),
    );
    await flick(finger, "next");
    await settled(page, "Plan");
    await page.evaluate(() => getSelection()!.removeAllRanges());
    await flick(finger, "next");
    await settled(page, "Settings");
  });

  test("the edges stay with the phone, and a second finger ends it", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await ready(page);
    const { width } = page.viewportSize()!;
    const [, y] = middle(page);
    const finger = new Finger(page);
    for (const [from, to] of [
      [10, 300],
      [width - 10, 60],
    ]) {
      await finger.down([from, y]);
      await finger.move([to, y], 120);
      expect(await screens(page)).toHaveLength(1);
      await finger.up();
      await settled(page, "History");
    }
    await finger.down([300, y]);
    await finger.move([80, y], 120);
    expect(await screens(page)).toHaveLength(2);
    await finger.second([200, y + 100]);
    await finger.up();
    await settled(page, "History");
    // Taken away by the phone, as when a call comes in.
    await finger.down([300, y]);
    await finger.move([60, y], 120);
    await finger.cancel();
    await settled(page, "History");
  });

  test("an open sheet or question keeps the screen where it is", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    const finger = new Finger(page);
    const { height } = page.viewportSize()!;
    await page.locator("[data-deload]").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    for (const y of [60, height - 160]) {
      await finger.down([300, y]);
      await finger.move([100, y], 120);
      expect((await screens(page)).map(({ x }) => x)).toEqual([0]);
      await finger.up();
    }
    await expect(current(page)).toHaveText("Today");
    // A question: New plan no longer asks one, it opens a screen of its own.
    await page.goto(`${app.url}#/settings`);
    await app.chooseBackup({ name: "log.json", content: exportData(log()) });
    await expect(app.sheet("Replace this device’s log?")).toBeVisible();
    await flick(finger, "before");
    await expect(current(page)).toHaveText("Settings");
    expect(await screens(page)).toHaveLength(1);
  });

  test("a screen that was opened from another one does not swipe", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    const finger = new Finger(page);
    const stays = async (address: RegExp) => {
      const before = await hash(page);
      expect(before).toMatch(address);
      const main = page.locator("main");
      const title = await main.locator("h1").textContent();
      await flick(finger, "next");
      await flick(finger, "before");
      expect(await screens(page)).toMatchObject([{ title, x: 0 }]);
      expect(await hash(page)).toBe(before);
    };
    await app.tab("History");
    await page.locator("[data-item] button").first().click();
    await expect.poll(() => hash(page)).toMatch(/session/);
    await stays(/session/);
    await page.goBack();
    await page.getByRole("link", { name: "Exercises" }).click();
    await page.locator("[data-item] button").first().click();
    await expect(page.locator(".fl-plot")).toBeVisible();
    await stays(/exercise\//);
    // The chart goes on answering to the same movement.
    const value = page.locator(".fl-plot");
    const plot = (await value.boundingBox())!;
    if (finger.real) {
      const y = plot.y + plot.height / 2;
      const was = await value.getAttribute("aria-valuenow");
      await finger.down([plot.x + plot.width - 30, y]);
      await finger.move([plot.x + 30, y], 200);
      await finger.up();
      expect(await value.getAttribute("aria-valuenow")).not.toBe(was);
    }
    await page.goBack();
    // One of the four again, in its other view.
    await expect(app.heading("History")).toBeVisible();
    await flick(finger, "next");
    await settled(page, "Plan");
    await app.button("Edit plan and goals").click();
    await expect(app.button("Save changes")).toBeVisible();
    await stays(/edit/);
  });

  test("a workout does not swipe, and Today beside it does", async ({
    app,
  }) => {
    const { page } = app;
    await open(app, log(4, true));
    const finger = new Finger(page);
    const { height, width } = page.viewportSize()!;
    for (const y of [height * 0.2, height * 0.5, height - 60]) {
      await flick(finger, "next", [width / 2, y]);
      await flick(finger, "before", [width / 2, y]);
      await expect(app.workout.screen).toBeVisible();
      expect(await hash(page)).toBe("#/workout");
      expect(
        (await app.workout.screen.boundingBox())!.x,
        "the workout stays where it is",
      ).toBe(0);
    }
    await page.getByRole("button", { name: /^Today, workout/ }).click();
    await expect(app.button("Resume workout")).toBeVisible();
    await ready(page);
    await flick(finger, "next");
    await settled(page, "History");
    await flick(finger, "before");
    await settled(page, "Today");
    await expect(app.button("Resume workout")).toBeVisible();
  });

  test("the bar of an open workout moves with its screen", async ({ app }) => {
    const { page } = app;
    await open(app, log(4, true));
    await page.getByRole("button", { name: /^Today, workout/ }).click();
    await expect(app.button("Resume workout")).toBeVisible();
    await ready(page);
    /** What of it is in sight, and how high the screens are. Just on `tab`. */
    const look = (tab?: Tab) =>
      page.evaluate(async (tab) => {
        const now = () =>
          document.querySelector(".fl-tabs [aria-current]")!.textContent;
        const frame = () => new Promise(requestAnimationFrame);
        while (tab && now() !== tab) await frame();
        // By then both are on their way, and nothing takes one back.
        for (let i = 0; tab && i < 4; i++) await frame();
        const box = (node: Element) => node.getBoundingClientRect();
        const deck = document.querySelector(".fl-deck")!;
        return {
          deck: box(deck).height,
          bars: [...document.querySelectorAll(".fl-open")]
            .filter((bar) => bar.getClientRects().length)
            .map((bar) => {
              const main = bar.parentElement!.querySelector("main");
              return {
                of: main?.querySelector("h1")?.textContent,
                x: main && box(bar).x - box(main).x,
                gap: main && box(bar).top - box(main).bottom,
                foot: box(bar).bottom - box(deck).bottom,
                told: !bar.closest("[aria-hidden]"),
              };
            }),
        };
      }, tab);
    const barOf = (of: string, told = true) => ({
      of,
      x: 0,
      gap: 0,
      foot: 0,
      told,
    });
    const bar = app.button(/In progress · 0 of 4 sets/);
    const { deck, bars } = await look();
    expect(bars).toEqual([]);

    // Held halfway, it is on the screen that comes in, and not to be met yet.
    const [x, y] = middle(page);
    const finger = new Finger(page);
    await finger.down([x + 60, y]);
    await finger.move([x - 90, y], 160);
    await expect
      .poll(() => look())
      .toEqual({ deck, bars: [barOf("History", false)] });
    await expect(bar).toHaveCount(0);
    await finger.up({ still: true });
    await settled(page, "Today");
    expect(await look()).toEqual({ deck, bars: [] });
    await ready(page);

    await slowly(page);
    const landing = look("History");
    await flick(finger, "next");
    expect(await landing).toEqual({ deck, bars: [barOf("History")] });
    await settled(page, "History");
    await ready(page);

    // A finger that sets off on it swipes, and presses nothing.
    const { top, height } = await bar.evaluate((node) =>
      node.getBoundingClientRect().toJSON(),
    );
    const both = look("Plan");
    await flick(finger, "next", [x, top + height / 2]);
    // Each of the two screens has its own, and only one of them is told.
    const { deck: still, bars: two } = await both;
    expect(still).toBe(deck);
    expect(two).toHaveLength(2);
    expect(two).toContainEqual(barOf("History", false));
    expect(two).toContainEqual({ ...barOf("Plan"), of: expect.any(String) });
    await settled(page, "Plan");
    await app.tab("Settings");
    await settled(page, "Settings");
    expect(await look()).toEqual({ deck, bars: [barOf("Settings")] });

    // Beside the content it stands at the foot of the tabs, and stays there.
    await page.setViewportSize({ width: 1000, height: 700 });
    await expect(bar).toHaveCount(1);
    const tabs = page.getByRole("navigation", { name: "Main" });
    const column = (await tabs.boundingBox())!;
    const wide = (await bar.boundingBox())!;
    expect(wide.x + wide.width).toBeLessThan(column.x + column.width);
    await bar.click({ trial: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await bar.click();
    await expect(app.workout.screen).toBeVisible();
  });

  test("a screen drawn ahead tells what is so now", async ({ app }) => {
    const { page } = app;
    await open(app, log(4));
    const finger = new Finger(page);
    await flick(finger, "next");
    await flick(finger, "next");
    await settled(page, "Plan");
    const swap = page.getByRole("button", { name: /^Swap / }).first();
    const was = (await swap.getAttribute("aria-label"))!.slice(5);
    await swap.click();
    const use = page.getByRole("dialog").getByRole("button", { name: /^Use / });
    await use.first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const first = page.locator(".pl-day-body li > span").first();
    await expect(first).not.toHaveText(was);
    const name = (await first.textContent())!;
    // At once, before there was time to draw it again.
    await app.tab("Today");
    await expect(page.locator("main")).toContainText(name);
    await app.tab("Plan");
    await ready(page);
    await flick(finger, "before");
    await flick(finger, "before");
    await settled(page, "Today");
    await expect(page.locator("main")).toContainText(name);
  });

  test("a finger that comes before the screens are drawn finds them", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await page.reload();
    await expect(app.button(/^Start /)).toBeVisible();
    const [x, y] = middle(page);
    const finger = new Finger(page);
    await finger.down([x + 140, y]);
    await finger.move([x - 120, y], 60);
    await expect
      .poll(async () => (await screens(page)).map(({ title }) => title))
      .toContain("History");
    await finger.up({ still: true });
    await settled(page, "History");
  });

  test("a log that comes in while a finger holds the screen leaves nothing halfway", async ({
    app,
    context,
  }) => {
    const { page } = app;
    await open(app);
    const arrive = await incoming(app, context, newLog);
    const start = app.button(/^Start /);
    const was = (await start.textContent())!;
    const markX = async () =>
      (await page.locator(".fl-tabs-mark").boundingBox())!.x;
    const rest = await markX();
    const [x, y] = middle(page);
    const finger = new Finger(page);
    await finger.down([x + 60, y]);
    await finger.move([x - 84, y], 120);
    expect(await screens(page)).toHaveLength(2);
    await arrive();
    // What the finger was put on is gone, and it has not let go yet.
    await expect(start).not.toHaveText(was);
    await settled(page, "Today");
    expect(await markX()).toBe(rest);
    await finger.move([x - 120, y], 60);
    await finger.up();
    await settled(page, "Today");
    await ready(page);
    await flick(finger, "next");
    await settled(page, "History");
    await expect(rows(page)).toHaveCount(3);
  });

  test("a finger on a screen that is on its way out counts all the same", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await slowly(page);
    const finger = new Finger(page);
    await flick(finger, "next");
    const [, y] = middle(page);
    const at: Spot = [60, y];
    expect(
      await page.evaluate(
        ([x, y]) =>
          !!document.elementFromPoint(x, y)!.closest("[data-aside]") &&
          !!document.querySelector("[data-moving]"),
        at,
      ),
      "Today is still under the finger",
    ).toBe(true);
    await finger.down(at);
    await page.evaluate(() =>
      document.querySelector(".fl-track")!.getAnimations()[0].finish(),
    );
    await expect(page.locator("main")).toHaveCount(1);
    await finger.move([300, y], 160);
    expect(await screens(page)).toHaveLength(2);
    await finger.up();
    await settled(page, "Today");
  });

  test("a screen that is dragged in tells what is in the log now", async ({
    app,
    context,
  }) => {
    const { page } = app;
    await page.addInitScript(() => {
      const own = window.requestIdleCallback as Window["requestIdleCallback"];
      window.cancelIdleCallback ??= clearTimeout;
      // There is no time to draw anything ahead.
      window.requestIdleCallback = (work, options) =>
        Reflect.get(window, "busy")
          ? 0
          : own
            ? own.call(window, work, options)
            : (setTimeout(work, 1) as unknown as number);
    });
    await open(app);
    let arrive = await incoming(app, context, newLog);
    const start = app.button(/^Start /);
    const was = (await start.textContent())!;
    await page.evaluate(() => Object.assign(window, { busy: true }));
    await arrive();
    await expect(start).not.toHaveText(was);
    const [x, y] = middle(page);
    const finger = new Finger(page);
    const most = rows(page, "[data-aside] main:visible");
    await finger.down([x + 100, y]);
    await finger.move([x - 40, y], 60);
    expect(await most.count()).toBeLessThan(4);
    await expect(most).toHaveCount(3);
    await finger.up({ still: true });
    await settled(page, "Today");

    // It changes once more, under a finger that already has it in sight.
    arrive = await incoming(app, context, log(5));
    await page.evaluate(() => Object.assign(window, { busy: false }));
    await app.tab("Plan");
    await ready(page);
    const title = (await page.locator("main h1").boundingBox())!;
    const from: Spot = [title.x + 30, title.y + title.height / 2];
    await finger.down(from);
    await finger.move([from[0] + 100, from[1]], 100);
    await expect(most).toHaveCount(3);
    await arrive();
    await expect(most).toHaveCount(5);
    // And the finger still has it.
    await finger.move([from[0] + 206, from[1]], 100);
    const { width } = page.viewportSize()!;
    const history = (await screens(page)).find((s) => s.title === "History")!;
    expect(history.x).toBeCloseTo(200 - width, 0);
    await finger.up();
    await settled(page, "History");
    await expect(rows(page)).toHaveCount(5);
  });

  test("History comes back in the view in which it left", async ({ app }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await page.getByRole("link", { name: "Exercises" }).click();
    const view = page
      .getByRole("navigation", { name: "History view" })
      .locator("[aria-current]");
    await expect(view).toHaveText("Exercises");
    await ready(page);
    await slowly(page);
    const finger = new Finger(page);
    await flick(finger, "next");
    await expect(current(page)).toHaveText("Plan");
    await flick(finger, "before");
    await expect(current(page)).toHaveText("History");
    expect(await hash(page)).toBe("#/exercises");
    await expect(page.locator("main")).toHaveCount(1);
    await expect(view).toHaveText("Exercises");
    // Its tab still leads to the workouts.
    await app.tab("Settings");
    await app.tab("History");
    await expect(view).toHaveText("Workouts");
  });

  test("the screen beside this one is laid out right after the first step", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await ready(page);
    await page.evaluate(() => {
      const frames: [moved: boolean, there: boolean][] = [];
      Object.assign(window, { frames });
      const look = () => {
        const track = document.querySelector<HTMLElement>(".fl-track")!;
        const aside = document.querySelector("[data-aside] main");
        frames.push([!!track.style.transform, !!aside?.clientHeight]);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const [x, y] = middle(page);
    const finger = new Finger(page);
    await finger.down([x, y]);
    await finger.move([x - 90, y], 160);
    const frames = await page.evaluate(
      () => Reflect.get(window, "frames") as [boolean, boolean][],
    );
    // The screen follows at once, and the one beside it is there right after.
    const first = frames.findIndex(([moved]) => moved);
    expect(frames[first]).toEqual([true, false]);
    const there = frames.findIndex(([, there]) => there);
    expect(there).toBeGreaterThan(first);
    expect(there).toBeLessThanOrEqual(first + 2);
    await finger.up({ still: true });
    await settled(page, "History");
  });

  test("a notice that comes during a slide moves what is read, not what leaves", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    const scroller = page.locator("main:not([data-aside] *) .fl-scroll");
    await scroller.evaluate((node) => (node.scrollTop = 260));
    await app.tab("Plan");
    await ready(page);
    await slowly(page);
    await flick(new Finger(page), "before");
    await expect(current(page)).toHaveText("History");
    await expect
      .poll(() => scroller.evaluate((node) => node.scrollTop))
      .toBe(260);
    await page.evaluate(() => {
      const notice = document.createElement("div");
      notice.style.height = "40px";
      document.querySelector(".ui-notices")!.append(notice);
    });
    await expect
      .poll(() => scroller.evaluate((node) => node.scrollTop))
      .toBe(300);
    await expect(page.locator(".fl-deck")).toHaveAttribute("data-moving");
  });
});

/**
 * Safari on an iPhone scrolls unless it is stopped, which no engine here does.
 * This turns that way on. What the browser itself does with it is only there on
 * a phone.
 */
test.describe("the way of an iPhone", () => {
  test.use({ reducedMotion: "no-preference" });

  test.beforeEach(({ page }) =>
    page.addInitScript(() => {
      const supports = CSS.supports as (...of: string[]) => boolean;
      CSS.supports = (...of: string[]) =>
        of[0] === "-webkit-touch-callout" || supports.apply(CSS, of);
      const heard: string[] = [];
      Object.assign(window, { heard });
      addEventListener("touchmove", (event) =>
        heard.push(event.defaultPrevented ? "stopped" : "left"),
      );
    }),
  );
  const heard = (page: Page) =>
    page.evaluate(() => (Reflect.get(window, "heard") as string[]).splice(0));

  test("a real finger swipes and scrolls", async ({ app }) => {
    const { page } = app;
    await open(app);
    const finger = new Finger(page);
    await flick(finger, "next");
    await settled(page, "History");
    expect(new Set(await heard(page))).toEqual(new Set(["stopped"]));
    await ready(page);
    const [x, y] = middle(page);
    await finger.down([x, y + 100]);
    await finger.move([x + 30, y - 60], 160);
    await finger.up({ still: true });
    expect(await heard(page)).not.toContain("stopped");
    if (finger.real)
      expect(
        await page.locator(".fl-scroll").evaluate((node) => node.scrollTop),
      ).toBeGreaterThan(60);
    await settled(page, "History");
  });

  test("a finger is stopped from its first clear step sideways, and no other", async ({
    app,
  }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await ready(page);
    const [x, y] = middle(page);
    const finger = new Finger(page, true);
    /** Down, then to each of these, and how each was answered. */
    const path = async (from: number, ...to: Spot[]) => {
      await heard(page);
      await finger.down([from, y]);
      for (const [dx, dy] of to) await finger.move([from + dx, y + dy], 0);
      return heard(page);
    };
    // Slow, and from right beside the edge that the phone keeps for itself.
    for (const from of [x, 24, 30]) {
      expect(await path(from, [1, 0], [2, 0], [4, 1], [7, 1], [60, 5])).toEqual(
        ["left", "left", "stopped", "stopped", "stopped"],
      );
      expect(await screens(page)).toHaveLength(2);
      await finger.up({ still: true });
      await settled(page, "History");
    }
    // The first that is heard of it is all the way there.
    expect(await path(x, [-22, 9])).toEqual(["stopped"]);
    await finger.up({ still: true });
    await settled(page, "History");
    // Not clear at first, so it is not stopped before it is.
    expect(await path(x, [3, 2], [5, 3], [9, 4])).toEqual([
      "left",
      "left",
      "stopped",
    ]);
    await finger.up({ still: true });
    await settled(page, "History");
    // Whatever scrolls is left alone to the end, wherever it goes later.
    for (const way of [
      [
        [1, 3],
        [2, 8],
        [60, 12],
      ],
      [
        [2, 2],
        [5, 5],
        [40, 9],
      ],
      [
        [2, 1],
        [2, 7],
        [80, 7],
      ],
    ] as Spot[][]) {
      expect(await path(x, ...way)).toEqual(["left", "left", "left"]);
      expect(await screens(page)).toMatchObject([{ x: 0 }]);
      await finger.up();
    }
    await settled(page, "History");
  });

  test("the scroller wins when it was quicker", async ({ app }) => {
    const { page } = app;
    await open(app);
    await app.tab("History");
    await ready(page);
    const [x, y] = middle(page);
    // It scrolls already, as when the finger caught it on its way.
    await page.evaluate(
      ([x, y]) => {
        const target = document.elementFromPoint(x, y)!;
        const send = (type: string, x: number, cancelable: boolean) => {
          const touch = { identifier: 0, target, clientX: x, clientY: y };
          const event = new Event(type, { bubbles: true, cancelable });
          Object.assign(event, { touches: [touch], changedTouches: [touch] });
          target.dispatchEvent(event);
        };
        send("touchstart", x, true);
        for (const by of [5, 20, 90]) send("touchmove", x + by, false);
      },
      [x, y],
    );
    expect(await screens(page)).toMatchObject([{ x: 0 }]);
    // It starts to, with the screen already on the finger.
    const finger = new Finger(page, true);
    await finger.down([x, y]);
    await finger.move([x + 70, y + 8], 60);
    expect(await screens(page)).toHaveLength(2);
    await page
      .locator("main:not([data-aside] *) .fl-scroll")
      .evaluate((node) => node.scrollBy(0, 9));
    await settled(page, "History");
    await finger.move([x + 200, y + 20], 60);
    await finger.up();
    await settled(page, "History");
  });
});

test("without motion a swipe changes the screen and nothing slides", async ({
  app,
}) => {
  const { page } = app;
  await open(app);
  const [x, y] = middle(page);
  const finger = new Finger(page);
  await finger.down([x + 100, y]);
  await finger.move([x - 90, y], 160);
  expect(await screens(page)).toMatchObject([{ x: 0 }]);
  await finger.up();
  await expect(current(page)).toHaveText("History");
  expect(await screens(page)).toMatchObject([{ title: "History", x: 0 }]);
  await settled(page, "History");
  await flick(finger, "before");
  await settled(page, "Today");
  // Not at the end, and not for a short one.
  await flick(finger, "before");
  await finger.down([x, y]);
  await finger.move([x - 60, y], 160);
  await finger.up({ still: true });
  await settled(page, "Today");
});
