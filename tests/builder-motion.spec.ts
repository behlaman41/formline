import type { Locator, Page } from "@playwright/test";
import type { Plan } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import { expect, test } from "./support/test";

/* What moves, looked at while it moves. A test holds the app's own motion and
   steps through it, so a busy machine cannot skip the frame that matters. */

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];
const STEP = 20;

/** Everything the page started from script, under the test's own clock. */
class Motion {
  constructor(readonly page: Page) {}

  /** From the next load on. Nothing is held until `hold`. */
  async install() {
    await this.page.addInitScript(() => {
      const { animate } = Element.prototype;
      const motion = {
        held: false,
        playing: new Set<Animation>(),
        /** Every place a modal was scrolled to, from the first frame on. */
        scrolled: [] as number[],
      };
      Object.assign(window, { motion });
      Element.prototype.animate = function (...args) {
        const animation = animate.apply(this, args);
        if (motion.held) {
          // Still "running" for the app, unlike a paused one.
          animation.playbackRate = 0;
          motion.playing.add(animation);
        }
        return animation;
      };
      document.addEventListener(
        "scroll",
        ({ target }) => {
          if (target instanceof Element && target.matches(".ui-modal"))
            motion.scrolled.push(target.scrollTop);
        },
        true,
      );
    });
  }
  hold(held = true) {
    return this.page.evaluate((held) => {
      // A phone that asks for less motion would pass without showing any.
      if (matchMedia("(prefers-reduced-motion: reduce)").matches)
        throw new Error("Motion is off");
      (window as unknown as { motion: { held: boolean } }).motion.held = held;
    }, held);
  }
  /** Lets this much time pass. Says how many are still on their way. */
  step(by = STEP) {
    return this.page.evaluate(async (by) => {
      const { playing } = (
        window as unknown as { motion: { playing: Set<Animation> } }
      ).motion;
      for (const animation of [...playing]) {
        if (animation.playState !== "running") {
          playing.delete(animation);
          continue;
        }
        const end = Number(animation.effect!.getComputedTiming().endTime);
        const at = Number(animation.currentTime ?? 0) + by;
        if (at < end) animation.currentTime = at;
        else {
          playing.delete(animation);
          animation.playbackRate = 1;
          animation.finish();
        }
      }
      // What follows from an end, such as a line that closes, happens here.
      await new Promise((done) => requestAnimationFrame(done));
      return playing.size;
    }, by);
  }
  /** Calls `look` at every step until nothing moves any more. */
  async play(look: () => Promise<void>) {
    await look();
    for (let steps = 0; await this.step(); steps++) {
      expect(steps, "it comes to rest").toBeLessThan(60);
      await look();
    }
    await look();
  }
  scrolled() {
    return this.page.evaluate(
      () =>
        (window as unknown as { motion: { scrolled: number[] } }).motion
          .scrolled,
    );
  }
}

async function start(app: App) {
  const motion = new Motion(app.page);
  await motion.install();
  await app.open();
  return { motion, builder: new BuilderScreen(app) };
}

/** Where the open sheet is, and whether its dialog scrolls underneath it. */
const sheetNow = (page: Page) =>
  page.evaluate(() => {
    const dialog = document.querySelector("dialog[open]")!;
    const panel = dialog.querySelector(":scope > .ui-panel")!;
    const { top, bottom } = panel.getBoundingClientRect();
    const scroll = dialog.scrollTop;
    // Focus, a keyboard or the browser itself may ask for this at any time.
    dialog.scrollTop = 200;
    const gives = dialog.scrollTop;
    dialog.scrollTop = scroll;
    return { top, bottom, scroll, gives };
  });

/**
 * Follows a sheet from where it is to where it rests. It only ever rises, and
 * nothing can scroll the dialog that carries it, whoever asks.
 */
async function expectRises(page: Page, motion: Motion) {
  const seen: Awaited<ReturnType<typeof sheetNow>>[] = [];
  await motion.play(async () => {
    seen.push(await sheetNow(page));
  });
  const rest = seen.at(-1)!;
  expect(seen.length).toBeGreaterThan(4);
  seen.forEach((now, i) => {
    expect(now.top, `top at step ${i}`).toBeGreaterThanOrEqual(rest.top - 1);
    expect(now.top, `top at step ${i}`).toBeLessThanOrEqual(
      (seen[i - 1]?.top ?? Infinity) + 1,
    );
    expect(now.scroll, `scrolled at step ${i}`).toBe(0);
    expect(now.gives, `can scroll at step ${i}`).toBe(0);
  });
  expect(rest.bottom).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
  expect(await motion.scrolled()).toEqual([]);
  return { from: seen[0].top, rest: rest.top };
}

const titleOf = (sheet: Locator) => sheet.getByRole("heading", { level: 2 });

function planInUse() {
  const plan: Plan = handPlan(
    { A: [["leg-press", 2]], B: [["seated-cable-row", 2]] },
    { days: 2 },
  );
  return exportData(fresh(plan, 1000));
}

for (const viewport of phones)
  test.describe(`at ${viewport.width} px`, () => {
    test.use({
      viewport,
      // The config asks for less motion, and `contextOptions` alone loses to it.
      reducedMotion: "no-preference",
    });

    test("every sheet rises to its place and never past it", async ({
      app,
    }) => {
      const { page } = app;
      const { motion, builder } = await start(app);
      await app.chooseBackup({ name: "plan.json", content: planInUse() });
      await expect(app.button("Start Day A")).toBeVisible();
      await builder.askForPlan();
      const opens = async (name: string | RegExp, by: Locator) => {
        await builder.reach(by);
        await motion.hold();
        await by.tap();
        const sheet = app.sheet(name);
        await expect(sheet).toHaveCount(1);
        await expect(titleOf(sheet)).toBeFocused();
        const { from, rest } = await expectRises(page, motion);
        expect(from).toBeGreaterThan(rest);
        await motion.hold(false);
        return sheet;
      };
      const count = await opens("How many days?", builder.start);
      await count.getByRole("button", { name: "2 days", exact: true }).tap();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await builder.shape("Upper");
      await builder.pick(UPPER.slice(0, 3));
      await builder.tap(builder.day(2));
      await builder.tap(builder.toDay);

      const copy = await opens("Copy a day", app.button("Copy day"));
      await copy.getByRole("button", { name: /\bUpper\b/ }).tap();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      const editor = await opens(UPPER[1], builder.row(UPPER[1]));
      await page.keyboard.press("Escape");
      await expect(editor).toBeHidden();
      await expect(builder.row(UPPER[1])).toBeFocused();

      await builder.tap(builder.week);
      const muscle = await opens(/^Chest/, builder.muscle("Chest"));
      await page.keyboard.press("Escape");
      await expect(muscle).toBeHidden();

      const replace = await opens("Replace your plan?", builder.save);
      await replace.getByRole("button", { name: "Cancel" }).tap();
      await expect(replace).toBeHidden();
      await expect(builder.save).toBeVisible();
    });

    test("a sheet dismissed halfway in gives way to the next one", async ({
      app,
    }) => {
      const { page } = app;
      const { motion, builder } = await start(app);
      await builder.open(2);
      await builder.shape("Lower");
      await builder.pick(LOWER);
      await builder.tap(builder.toDay);
      await motion.hold();
      await builder.row(LOWER[1]).tap();
      const first = page.getByRole("dialog", { name: LOWER[1], exact: true });
      await expect(titleOf(first)).toBeFocused();
      await motion.step(60);
      const before = await sheetNow(page);
      expect(before.scroll).toBe(0);

      // It leaves from right there, without a jump.
      await page.keyboard.press("Escape");
      await expect(first).toBeHidden();
      const ghost = page.locator(".is-leaving > .ui-panel");
      const top = () =>
        ghost.evaluate((node) => node.getBoundingClientRect().top);
      expect(Math.abs((await top()) - before.top)).toBeLessThanOrEqual(1);
      await motion.step(60);
      const halfway = await top();
      expect(halfway).toBeGreaterThan(before.top);

      // The other one takes over from where the first had got to.
      await builder.row(LOWER[0]).evaluate((row: HTMLElement) => row.click());
      const second = page.getByRole("dialog", { name: LOWER[0], exact: true });
      await expect(titleOf(second)).toBeFocused();
      await expect(ghost).toHaveCount(0);
      const { from, rest } = await expectRises(page, motion);
      expect(Math.abs(from - halfway)).toBeLessThanOrEqual(1);
      expect(rest).toBeLessThan(halfway);
      await expect(page.getByRole("dialog")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(second).toBeHidden();
      await expect(builder.row(LOWER[0])).toBeFocused();
    });

    test("only the inside of a sheet scrolls, and Back finds it again", async ({
      app,
    }) => {
      const { page } = app;
      const { motion, builder } = await start(app);
      await builder.open(2);
      await builder.pick(UPPER.slice(0, 2));
      await builder.tap(builder.toDay);
      const sheet = await builder.edit(UPPER[0]);
      await sheet.getByRole("button", { name: "Swap", exact: true }).tap();
      const swap = app.sheet(`Swap ${UPPER[0]}`);
      await expect(titleOf(swap)).toBeFocused();
      const body = swap.locator(".ui-panel-body");
      const edge = await titleOf(swap).boundingBox();
      const last = body.getByRole("button").last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
      const room = await body.evaluate((node) => ({
        top: node.scrollTop,
        most: node.scrollHeight - node.clientHeight,
      }));
      expect(room.most).toBeGreaterThan(0);
      expect(room.top).toBeGreaterThan(0);
      expect(await titleOf(swap).boundingBox()).toEqual(edge);
      expect((await sheetNow(page)).scroll).toBe(0);
      await swap.getByRole("button", { name: "Back" }).tap();
      await expect(titleOf(sheet)).toBeFocused();
      await sheet.getByRole("button", { name: "Remove" }).tap();
      await expect(app.button("Undo")).toBeVisible();
      expect(await motion.scrolled()).toEqual([]);
    });
  });
