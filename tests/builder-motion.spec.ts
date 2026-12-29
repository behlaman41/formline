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
        /** Whatever was animated that may not be. */
        strange: [] as string[],
        /** How much of the line that says what changed showed at first. */
        uncovered: [] as number[],
      };
      /**
       * The one other thing that may move is the lower edge of that line. It
       * is uncovered as far as the line makes room, and wholly in the end. See
       * InlineStatus. Says how much of it shows at first, or null for anything
       * else, which may not be clipped.
       */
      const uncovers = (node: Element, { effect }: Animation) => {
        if (!node.matches("[data-status] > .ui-status")) return null;
        const { duration, fill, iterations } = effect!.getTiming();
        const frames = (effect as KeyframeEffect).getKeyframes();
        const names = frames.flatMap((frame) => Object.keys(frame));
        const [from, to] = frames.map(({ clipPath }) =>
          Number(
            /^inset\(0(?:px)? 0(?:px)? (-?[\d.]+)px\)$/.exec(
              `${clipPath}`,
            )?.[1],
          ),
        );
        const { height } = node.getBoundingClientRect();
        const { marginTop, marginBottom } = getComputedStyle(node);
        const room = height + parseFloat(marginTop) + parseFloat(marginBottom);
        const known =
          frames.length === 2 &&
          names.every((name) => ["clipPath", ...timing].includes(name)) &&
          duration === 160 &&
          fill === "none" &&
          iterations === 1 &&
          Math.abs(from - to - room) <= 1 &&
          from <= height + 1 &&
          to <= 0;
        return known ? Math.round(height - from) : null;
      };
      const allowed = ["transform", "opacity"];
      const timing = ["offset", "computedOffset", "easing", "composite"];
      Object.assign(window, { motion });
      Element.prototype.animate = function (...args) {
        const animation = animate.apply(this, args);
        const line = uncovers(this, animation);
        if (line !== null) motion.uncovered.push(line);
        for (const frame of (animation.effect as KeyframeEffect).getKeyframes())
          for (const name of Object.keys(frame))
            if (line === null && ![...allowed, ...timing].includes(name))
              motion.strange.push(
                `${name} of ${this.className || this.tagName}`,
              );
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
    expect(await this.strange(), "only transform and opacity move").toEqual([]);
  }
  /**
   * Barely moving, because a rate of zero can never be told to finish. It has a
   * longer way at the app's own rate: WebKit's `finish()` can stop 1 ms short,
   * and at a tiny rate it never makes up for that.
   */
  release() {
    return this.page.evaluate(() => {
      const { playing } = (
        window as unknown as { motion: { playing: Set<Animation> } }
      ).motion;
      for (const animation of playing)
        if (animation.playState === "running") {
          const at = Number(animation.currentTime);
          const effect = animation.effect!;
          const duration = Number(effect.getTiming().duration);
          effect.updateTiming({ duration: duration * 1000 });
          animation.currentTime = at * 1000;
          animation.playbackRate = 1;
        }
    });
  }
  strange() {
    return this.page.evaluate(
      () =>
        (window as unknown as { motion: { strange: string[] } }).motion.strange,
    );
  }
  uncovered() {
    return this.page.evaluate(
      () =>
        (window as unknown as { motion: { uncovered: number[] } }).motion
          .uncovered,
    );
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

/** A dot in the middle of each word of each row, and what is painted there. */
const rowsNow = (page: Page, lift: string) =>
  page.evaluate((lift) => {
    const list = document.querySelector(".bd-lifts")!;
    const pane = list.closest("[data-pane]")!.getBoundingClientRect();
    const rows = [...list.querySelectorAll<HTMLElement>("[data-item]")];
    const nameOf = (row: Element) => row.querySelector("b")!.textContent!;
    const moved = rows.find((row) => nameOf(row) === lift)!;
    const surface = moved.querySelector(".bd-lift")!.getBoundingClientRect();
    const words = rows.flatMap((row) =>
      [...row.querySelectorAll(".bd-lift > b, .bd-dose, .bd-node")].flatMap(
        (word) => {
          const box = word.getBoundingClientRect();
          const x = box.x + Math.min(box.width / 2, 20);
          // Near both edges, where a neighbor would cut in first.
          return [box.y + 2, box.y + box.height / 2, box.bottom - 2]
            .filter((y) => y > pane.top + 1 && y < pane.bottom - 1)
            .map((y) => {
              const there = document.elementFromPoint(x, y);
              return {
                name: nameOf(row),
                // Well within the row that moves. Its edge can be half a pixel.
                under: y > surface.top + 1 && y < surface.bottom - 1,
                on: there?.closest("[data-item]")?.querySelector("b")
                  ?.textContent,
                said: !!there?.closest("[data-status]"),
              };
            });
        },
      ),
    );
    return { top: surface.top, words };
  }, lift);

/** The lift is whole and in front until it rests, and moves only one way. */
async function expectOnTop(motion: Motion, lift: string, way: 1 | -1) {
  const tops: number[] = [];
  let crossed = 0;
  await motion.play(async () => {
    const { top, words } = await rowsNow(motion.page, lift);
    tops.push(top);
    const own = words.filter(({ name }) => name === lift);
    expect(own.length).toBeGreaterThan(0);
    expect(own.filter(({ on }) => on !== lift)).toEqual([]);
    const others = words.filter(({ name }) => name !== lift);
    crossed += others.filter(({ under }) => under).length;
    // No two rows show their words on the same spot.
    expect(others.filter(({ under, on }) => under && on !== lift)).toEqual([]);
    // Only the row that moves may be in front of another one.
    expect(
      others.filter(({ name, on }) => on && on !== name && on !== lift),
    ).toEqual([]);
    // A message, seen or not yet, takes no touch meant for a lift.
    expect(words.filter(({ said }) => said)).toEqual([]);
  });
  tops.slice(1).forEach((top, i) => {
    expect((top - tops[i]) * way, `step ${i}`).toBeGreaterThanOrEqual(-1);
  });
  expect(crossed, "it passed another row").toBeGreaterThan(0);
}

/** Nothing of the motion is left on any row, nor on what says it changed. */
async function expectFlat(page: Page) {
  const left = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".bd-lifts > li")].map((row) => {
      const { zIndex, clipPath, transform } = getComputedStyle(row);
      return [row.getAnimations().length, zIndex, clipPath, transform];
    }),
  );
  expect(left).toEqual(left.map(() => [0, "auto", "none", "none"]));
  const said = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".ui-status")].map((line) => {
      const { clipPath, transform } = getComputedStyle(line);
      const moving = line.getAnimations({ subtree: true }).length;
      return [moving, clipPath, transform];
    }),
  );
  expect(said).toEqual(said.map(() => [0, "none", "none"]));
}

/**
 * Every row is in its place at once. WebKit may still list an animation that it
 * finished 1 ms short, until the next frame. By then nothing may be left.
 */
async function expectSettled(page: Page) {
  const now = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".bd-lifts > li")].map((row) => {
      const { zIndex, clipPath, transform } = getComputedStyle(row);
      const moving = row.getAnimations().filter((one) => {
        const end = Number(one.effect!.getComputedTiming().endTime);
        return one.pending || end - Number(one.currentTime) > 1;
      });
      const { isIdentity } = new DOMMatrixReadOnly(transform);
      return [moving.length, zIndex, clipPath, isIdentity];
    }),
  );
  expect(now).toEqual(now.map(() => [0, "auto", "none", true]));
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  await expectFlat(page);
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

      const copy = await opens("Copy a day", app.button("Copy from…"));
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

    test("a lift that moves stays in front, and so does its way back", async ({
      app,
    }) => {
      const { page } = app;
      const { motion, builder } = await start(app);
      await builder.open(2);
      await builder.shape("Lower");
      await builder.pick(LOWER);
      await builder.tap(builder.toDay);
      const place = async (name: string, to: number) => {
        await app.button("Reorder").tap();
        await builder.row(name).tap();
        await app.button(new RegExp(`^Position ${to}, now `)).tap();
        await expect(builder.row(name)).toBeFocused();
      };
      const [first, second, third] = LOWER;
      await motion.hold();

      await place(second, 1);
      await expectOnTop(motion, second, -1);
      await builder.expectLifts([second, first, ...LOWER.slice(2)]);
      await expectFlat(page);
      await app.button("Undo").tap();
      await expect(builder.row(second)).toBeFocused();
      await expectOnTop(motion, second, 1);
      await builder.expectLifts(LOWER);
      await expectFlat(page);

      // Down past two, and back up.
      await place(first, 3);
      await expectOnTop(motion, first, 1);
      await expectFlat(page);
      await app.button("Undo").tap();
      await expect(builder.row(first)).toBeFocused();
      await expectOnTop(motion, first, -1);
      await builder.expectLifts(LOWER);
      await expectFlat(page);

      // Undo halfway turns it around where it is.
      await place(third, 1);
      await motion.step(60);
      const halfway = (await rowsNow(page, third)).top;
      await app.button("Undo").evaluate((undo: HTMLElement) => undo.click());
      const turned = (await rowsNow(page, third)).top;
      expect(Math.abs(turned - halfway)).toBeLessThanOrEqual(1);
      await expectOnTop(motion, third, 1);
      await builder.expectLifts(LOWER);
      await expectFlat(page);

      // Another lift moves before the first has arrived, and is the one on top.
      await place(second, 1);
      // Every one so far began at rest, with nothing of what it says in sight.
      expect(await motion.uncovered()).toEqual([0, 0, 0, 0]);
      await motion.step(60);
      await app.button("Reorder").evaluate((b: HTMLElement) => b.click());
      await builder.row(third).evaluate((b: HTMLElement) => b.click());
      await app
        .button(/^Position 1, now /)
        .evaluate((b: HTMLElement) => b.click());
      await expectOnTop(motion, third, -1);
      await builder.expectLifts([third, second, first, ...LOWER.slice(3)]);
      await expect(builder.row(third)).toBeFocused();
      await expectFlat(page);

      // Someone asks for less motion on the way. It is there, and flat.
      await place(third, 3);
      await motion.step(60);
      expect(await page.locator("[data-front]").count()).toBe(1);
      await motion.release();
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(page.locator("[data-front]")).toHaveCount(0);
      await expectSettled(page);
      await builder.expectLifts([second, first, third, ...LOWER.slice(3)]);
    });
  });

/** Where each of these is, by the name it shows. */
const topsNow = (page: Page, rows: string) =>
  page.evaluate(
    (rows) =>
      Object.fromEntries(
        [...document.querySelectorAll(rows)].map((row) => [
          row.querySelector("b")?.textContent ?? row.className,
          row.getBoundingClientRect().top,
        ]),
      ),
    rows,
  );
type Tops = Awaited<ReturnType<typeof topsNow>>;

/** Each one goes straight from its first place to its last, and never past. */
function expectDirect(seen: Tops[]) {
  const last = seen.at(-1)!;
  for (const name of Object.keys(last)) {
    const tops = seen
      .map((now) => now[name])
      .filter((top) => top !== undefined);
    const way = Math.sign(last[name] - tops[0]);
    tops.forEach((top, i) => {
      const at = `${name} at step ${i} of ${tops.map(Math.round).join(", ")}`;
      if (Math.abs(last[name] - tops[0]) <= 1)
        expect(Math.abs(top - last[name]), at).toBeLessThanOrEqual(1);
      else if (i)
        expect((top - tops[i - 1]) * way, at).toBeGreaterThanOrEqual(-1);
    });
  }
}
const DAYS = ".bw-day[data-item], [data-moves=direct]";
const LIFTS = ".bd-lifts > [data-item], .bd-edge";

/** Three days with a lift each, in Week, where they can be removed. */
async function threeDays(builder: BuilderScreen) {
  await builder.open(3);
  for (const n of [1, 2, 3]) {
    await builder.tap(builder.day(n));
    await builder.pick([UPPER[n - 1]]);
  }
  await builder.tap(builder.week);
  await builder.app.button("Reorder or remove").tap();
}

/** A sheet has left, and nothing else is on its way either. */
const atRest = (page: Page) =>
  page.waitForFunction(
    () =>
      !document.querySelector(".is-leaving") &&
      document
        .getAnimations()
        .every(
          (one) =>
            one.playState !== "running" ||
            one.effect?.getComputedTiming().endTime === Infinity,
        ),
  );

/** Two touches on Undo, 120 ms apart on the page's own clock. */
async function doubleUndo(app: App) {
  const { page } = app;
  await atRest(page);
  const box = (await app.button("Undo").boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
  await page.touchscreen.tap(...at);
  await page.clock.runFor(120);
  await expect(app.button("Undo")).toHaveCount(0);
  await page.touchscreen.tap(...at);
  await page.clock.resume();
  await expect(page.locator(".ui-tapped")).toHaveCount(0);
}

for (const viewport of phones)
  test.describe(`what was removed, at ${viewport.width} px`, () => {
    test.use({ viewport, reducedMotion: "no-preference" });

    test("the Undo of a day moves no other day", async ({ app }) => {
      const { page } = app;
      const { motion, builder } = await start(app);
      await threeDays(builder);
      for (const n of [1, 2, 3]) {
        const before = await topsNow(page, DAYS);
        await motion.hold();
        await app.button(`Remove Day ${n}`).tap();
        await motion.play(async () => {});
        await app.button("Undo").tap();
        const seen: Tops[] = [];
        await motion.play(async () => {
          seen.push(await topsNow(page, DAYS));
        });
        await motion.hold(false);
        expectDirect(seen);
        expect(seen.at(-1)).toEqual(before);
        await expect(
          page
            .locator(".bw-day[data-item]")
            .nth(n - 1)
            .locator(".bw-pick"),
        ).toBeFocused();
      }
    });

    test("the second half of a double tap on Undo changes nothing", async ({
      app,
    }) => {
      const { page } = app;
      await page.clock.install();
      const { builder } = await start(app);
      await threeDays(builder);
      const days = page.locator(".bw-day[data-item]");
      const before = await days.allInnerTexts();
      await app.button("Remove Day 2").tap();
      await doubleUndo(app);
      expect(await days.allInnerTexts()).toEqual(before);
      await expect(page.locator('.bw-pick[aria-pressed="true"]')).toHaveCount(
        0,
      );

      await app.button("Done").tap();
      await days.first().getByRole("button").tap();
      await builder.tap(builder.toLifts);
      await builder.pick(UPPER.slice(1, 3));
      await builder.tap(builder.toDay);
      const sheet = await builder.edit(UPPER[1]);
      await sheet.getByRole("button", { name: "Remove" }).tap();
      await expect(sheet).toBeHidden();
      await doubleUndo(app);
      await builder.expectLifts(UPPER.slice(0, 3));
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("rows close up once a message has had its time", async ({ app }) => {
      const { page } = app;
      await page.clock.install();
      const { motion, builder } = await start(app);
      await threeDays(builder);
      await app.button("Remove Day 1").tap();
      await page.clock.fastForward(11_000);
      await expect(app.button("Undo")).toHaveCount(0);
      // At rest: no gap above, none between, and one line between the two.
      const lines = () =>
        page.evaluate(() => {
          const [a, b] = document.querySelectorAll(".bw-day[data-item]");
          const card = a.parentElement!;
          return [
            a.getBoundingClientRect().top -
              card.getBoundingClientRect().top -
              card.clientTop,
            b.getBoundingClientRect().top - a.getBoundingClientRect().bottom,
            parseFloat(getComputedStyle(a).borderTopWidth),
            parseFloat(getComputedStyle(b).borderTopWidth),
          ];
        });
      await expect.poll(lines).toEqual([0, 0, 0, 1]);

      await app.button("Done").tap();
      await page.locator(".bw-day[data-item] button").first().tap();
      await builder.tap(builder.toLifts);
      await builder.pick(LOWER.slice(0, 3));
      await builder.tap(builder.toDay);
      const sheet = await builder.edit(LOWER[0]);
      await sheet.getByRole("button", { name: "Remove" }).tap();
      await expect(app.button("Undo")).toBeFocused();
      await atRest(page);
      await motion.hold();
      const seen = [await topsNow(page, LIFTS)];
      await page.clock.fastForward(11_000);
      await expect(app.button("Undo")).toHaveCount(0);
      await motion.play(async () => {
        seen.push(await topsNow(page, LIFTS));
      });
      expectDirect(seen);
      const [was, first] = seen;
      for (const name of Object.keys(first))
        expect(Math.abs(first[name] - was[name]), name).toBeLessThanOrEqual(1);
      expect(seen.at(-1)![LOWER[1]]).toBeLessThan(was[LOWER[1]] - 40);
      await expect(builder.row(LOWER[1])).toBeFocused();
    });
  });

test("with less motion a lift is simply there", async ({ app }) => {
  const { builder } = await start(app);
  expect(
    await app.page.evaluate(
      () => matchMedia("(prefers-reduced-motion: reduce)").matches,
    ),
  ).toBe(true);
  await builder.open(2);
  await builder.shape("Lower");
  await builder.pick(LOWER);
  await builder.tap(builder.toDay);
  await builder.moveTo(LOWER[1], 1);
  await expect(app.button("Undo")).toBeVisible();
  await expectFlat(app.page);
  await app.button("Undo").tap();
  await expectFlat(app.page);
  await expect(builder.row(LOWER[1])).toBeFocused();
  await builder.expectLifts(LOWER);
});

test("with less motion a removed day is simply back", async ({ app }) => {
  const { page } = app;
  const { builder } = await start(app);
  await threeDays(builder);
  const before = await topsNow(page, DAYS);
  await app.button("Remove Day 2").tap();
  await expect(app.button("Undo")).toBeFocused();
  await app.button("Undo").tap();
  expect(await topsNow(page, DAYS)).toEqual(before);
  await expect(page.locator(".bw-pick").nth(1)).toBeFocused();
  expect(
    await page.evaluate(
      () => document.querySelectorAll(".bw-days .ui-status").length,
    ),
  ).toBe(0);
});

/** The longest name there is. */
const LONG = "Dumbbell Overhead Triceps Extension";

for (const viewport of phones)
  test(`a title grows with the text and leaves room at ${viewport.width} px`, async ({
    app,
  }, info) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    const { builder } = await start(app);
    await builder.open(2);
    await builder.find(LONG);
    await builder.pick([LONG]);
    await builder.search.press("Enter");
    await builder.tap(builder.toDay);
    const sizeOf = (sheet: Locator) =>
      titleOf(sheet).evaluate((node) => {
        const { fontSize, lineHeight } = getComputedStyle(node);
        return [parseFloat(fontSize), parseFloat(lineHeight)];
      });
    let sheet = await builder.edit(LONG);
    expect(await sizeOf(sheet)).toEqual([21, 26]);
    await sheet.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(sheet).toBeHidden();

    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    sheet = await builder.edit(LONG);
    const expectRoom = async (sheet: Locator) => {
      // Twice the text is twice the title, as everywhere in the app.
      expect(await sizeOf(sheet)).toEqual([42, 52]);
      expect(
        await titleOf(sheet).evaluate(
          (node) => node.scrollWidth - node.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await expect(titleOf(sheet)).toBeInViewport({ ratio: 1 });
      const body = sheet.locator(".ui-panel-body");
      expect((await body.boundingBox())!.height).toBeGreaterThanOrEqual(96);
      const last = body.locator("button:enabled").last();
      await last.scrollIntoViewIfNeeded();
      // Scrolled there, it can be a fraction of a pixel short.
      await expect(last).toBeInViewport({ ratio: 0.99 });
      await expect(
        sheet.getByRole("button", { name: "Close", exact: true }),
      ).toBeInViewport({ ratio: 1 });
    };
    await page.screenshot({ path: info.outputPath("editor.png") });
    await expectRoom(sheet);
    await expect(
      sheet.getByRole("button", { name: "Done", exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await sheet.getByRole("button", { name: "Swap", exact: true }).tap();
    const swap = app.sheet(`Swap ${LONG}`);
    await expect(titleOf(swap)).toBeFocused();
    await page.screenshot({ path: info.outputPath("swap.png") });
    await expectRoom(swap);
    await swap.getByRole("button", { name: "Back" }).tap();
    await expect(titleOf(sheet)).toBeFocused();
  });
