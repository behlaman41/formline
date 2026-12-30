import type { Page } from "@playwright/test";
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { Finger } from "./support/finger";
import { expect, test } from "./support/test";

/**
 * A screen comes back the way it was left. Whoever is quicker than that keeps
 * what they did. Each test acts from inside the page, on the change of screen
 * itself and in the first frames after it, so no machine is too slow for it.
 */
const ACTS = {
  /** With the wheel, and a screen reader, which sends nothing but the scroll. */
  wheel() {
    const node = document.querySelector("main:not([data-aside] *) .fl-scroll")!;
    node.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    node.scrollTop = 420;
  },
  scroll() {
    document.querySelector("main:not([data-aside] *) .fl-scroll")!.scrollTop =
      420;
  },
  fold() {
    const row = document.querySelector<HTMLElement>(
      "main:not([data-aside] *) [data-item] summary",
    )!;
    row.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    row.click();
  },
  /** By voice: nothing but the click. */
  click() {
    document
      .querySelector<HTMLElement>(
        "main:not([data-aside] *) [data-item] summary",
      )!
      .click();
  },
  segment() {
    document
      .querySelector<HTMLElement>(
        "main:not([data-aside] *) [aria-label='History view'] a",
      )!
      .click();
  },
  focus() {
    [
      ...document.querySelectorAll<HTMLElement>(
        "main:not([data-aside] *) [data-item] summary",
      ),
    ]
      .at(-1)!
      .focus();
  },
};
type Act = keyof typeof ACTS;

const WAYS = ["tap", "Back", "swipe"] as const;
type Way = (typeof WAYS)[number];
/** Frames after the change of screen. None is before the first one is drawn. */
const MOMENTS = [0, 1, 2];

function log(): State {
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
  for (let ago = 48; ago > 0; ago -= 2) {
    const now = Date.now() - ago * 864e5;
    state = start(state, now);
    for (const entry of state.active!.entries)
      entry.sets = entry.sets.map(() => ({ kg: 60, reps: 10, rir: 2 }));
    state = finish(state, now + 30 * 60_000);
  }
  return state;
}

const scroller = (page: Page) =>
  page.locator("main:not([data-aside] *) .fl-scroll");
const tabOf = (page: Page) =>
  page.getByRole("navigation", { name: "Main" }).locator("[aria-current]");

/**
 * Does this so many frames after `tab` is the one that is open. Then something
 * on the screen gets its size late, which is when a place is put right again.
 */
const meet = (page: Page, tab: string, act: Act, frames: number) =>
  page.evaluate(
    `(() => {
      const act = { ${ACTS[act].toString()} }[${JSON.stringify(act)}];
      const bar = document.querySelector("nav[aria-label=Main]");
      const met = { at: null, moving: false, over: false };
      window.met = met;
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      const look = new MutationObserver(async () => {
        const open = bar.querySelector("[aria-current]");
        if (open?.textContent !== ${JSON.stringify(tab)}) return;
        look.disconnect();
        for (let i = 0; i < ${frames}; i++) await frame();
        met.moving = document.querySelector(".fl-deck").hasAttribute("data-moving");
        act();
        await frame();
        await frame();
        const late = document.createElement("div");
        late.style.height = "30px";
        document.querySelector("main:not([data-aside] *) .fl-scroll").firstElementChild.append(late);
        await frame();
        await frame();
        met.over = true;
      });
      look.observe(bar, { attributes: true, subtree: true, attributeFilter: ["aria-current"] });
    })()`,
  );

/** From the tab after it, which was opened from there. */
async function comeBack(app: App, way: Way, tab: string) {
  const { page } = app;
  if (way === "tap") await app.tab(tab);
  else if (way === "Back") await page.goBack();
  else {
    const { width, height } = page.viewportSize()!;
    const y = height / 2;
    await new Finger(page).flick([width / 2 - 60, y], [width / 2 + 70, y + 6]);
  }
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "met").over))
    .toBe(true);
  await expect(tabOf(page)).toHaveText(tab);
  // It was still on its way in.
  if (way === "swipe")
    expect(await page.evaluate(() => Reflect.get(window, "met").moving)).toBe(
      true,
    );
}

test.use({ reducedMotion: "no-preference" });

test.beforeEach(async ({ app }) => {
  await app.open();
  await app.chooseBackup({ name: "log.json", content: exportData(log()) });
  await expect(app.button(/^Start /)).toBeVisible();
  // What is played takes ten times as long, so nothing is over too soon.
  await app.page.evaluate(() => {
    const { animate } = Element.prototype;
    Element.prototype.animate = function (frames, options) {
      const { duration, ...rest } = options as KeyframeAnimationOptions;
      return animate.call(this, frames, {
        ...rest,
        duration: Number(duration) * 10,
      });
    };
  });
});

for (const way of WAYS)
  for (const frames of MOMENTS) {
    const when = `${way}, ${frames ? `frame ${frames}` : "at once"}`;

    for (const act of ["wheel", "scroll"] as const)
      test(`who scrolls a screen as it comes back stays there (${act}, ${when})`, async ({
        app,
      }) => {
        const { page } = app;
        await app.tab("History");
        await scroller(page).evaluate((node) => (node.scrollTop = 260));
        await app.tab("Plan");
        await expect(tabOf(page)).toHaveText("Plan");
        await meet(page, "History", act, frames);
        await comeBack(app, way, "History");
        expect(await scroller(page).evaluate((node) => node.scrollTop)).toBe(
          420,
        );
      });

    for (const act of ["fold", "click"] as const)
      test(`a lift closed as its screen comes back stays closed (${act}, ${when})`, async ({
        app,
      }) => {
        const { page } = app;
        const folds = scroller(page).locator("[data-item] details");
        await folds.first().locator("summary").click();
        await folds.last().locator("summary").click();
        await expect(folds.last()).toHaveAttribute("open", "");
        await app.tab("History");
        await expect(tabOf(page)).toHaveText("History");
        await meet(page, "Today", act, frames);
        await comeBack(app, way, "Today");
        await expect(folds.first()).not.toHaveAttribute("open", "");
        // The other one is as it was left.
        await expect(folds.last()).toHaveAttribute("open", "");
      });

    test(`the focus stays where it was put as a screen comes back (${when})`, async ({
      app,
    }) => {
      const { page } = app;
      await app.tab("History");
      await expect(tabOf(page)).toHaveText("History");
      await meet(page, "Today", "focus", frames);
      await comeBack(app, way, "Today");
      await expect(
        scroller(page).locator("[data-item] summary").last(),
      ).toBeFocused();
    });

    // Its tab leads to the workouts in any case.
    if (way !== "tap")
      test(`the view chosen as History comes back is the one it shows (${when})`, async ({
        app,
      }) => {
        const { page } = app;
        await app.tab("History");
        await page.getByRole("link", { name: "Exercises" }).click();
        const view = page
          .getByRole("navigation", { name: "History view" })
          .locator("[aria-current]");
        await expect(view).toHaveText("Exercises");
        await app.tab("Plan");
        await expect(tabOf(page)).toHaveText("Plan");
        await meet(page, "History", "segment", frames);
        await comeBack(app, way, "History");
        await expect(view).toHaveText("Workouts");
        await expect(page).toHaveURL(/#\/history$/);
        await expect(
          scroller(page).locator("[data-item]").first(),
        ).toContainText(/Week \d+ · 4 sets/);
      });
  }
