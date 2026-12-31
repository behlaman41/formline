import type { Locator, Page } from "@playwright/test";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import { expect, test } from "./support/test";

/**
 * The ways into the builder, and the questions asked before a draft or a plan
 * is replaced: everything can be reached and hit on the smallest phone, and no
 * destructive answer is ever the one a key would choose.
 */
const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];
const sizes = phones.flatMap((viewport) =>
  ["100%", "200%"].map((text) => ({ viewport, text })),
);

const enlarge = (page: Page, text: string) =>
  page.evaluate(async (text) => {
    document.documentElement.style.fontSize = text;
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  }, text);

const restart = async (app: App, text: string) => {
  await app.reload();
  await enlarge(app.page, text);
};

/** The draft exactly as it is stored. */
const stored = (page: Page) =>
  page.evaluate(() => localStorage.getItem("formline-builder:device"));

/** What scrolls around a control, if anything does. Never what is behind a dialog. */
const paneOf = (target: Locator) =>
  target.evaluateHandle((node) => {
    let at = node.parentElement;
    for (; at && !at.matches("dialog"); at = at.parentElement)
      if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
    return null;
  });

/**
 * Brings a control into view the way a finger can. `scrollIntoView` also moves
 * boxes that a person cannot scroll, so it would prove nothing here. Chrome
 * gets a finger that moves until the control is there or the pane ends, sent
 * the way Playwright sends a tap: on CI's Linux, `synthesizeScrollGesture` left
 * the pane where it was. WebKit has no finger to offer, so its pane must be a
 * scroller.
 */
async function dragTo(target: Locator) {
  const page = target.page();
  const pane = await paneOf(target);
  const look = () =>
    target.evaluate((node, pane) => {
      if (!pane) return { by: 0, x: 0, top: 0, bottom: 0 };
      const row = node.getBoundingClientRect();
      const { x, width, top, bottom } = pane.getBoundingClientRect();
      const below = Math.max(0, row.bottom - bottom + 8);
      const above = Math.min(0, row.top - top - 8);
      return { by: below || above, x: x + width / 2, top, bottom };
    }, pane);
  const { by, x, top, bottom } = await look();
  if (!by) return;
  if (page.context().browser()!.browserType().name() === "chromium") {
    const client = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: y === undefined ? [] : [{ x, y }],
      });
    const frames = (count: number) =>
      page.evaluate(async (count) => {
        while (count--)
          await new Promise((done) => requestAnimationFrame(done));
      }, count);
    const way = Math.sign(by);
    const [first, last] =
      way > 0 ? [bottom - 8, top + 8] : [top + 8, bottom - 8];
    let at = first;
    await touch("touchStart", at);
    for (
      let left = by;
      left * way > 0 && at !== last;
      left = (await look()).by
    ) {
      // Slower where it is nearly there.
      const next = at - way * Math.min(40, Math.max(12, left * way));
      at = way > 0 ? Math.max(last, next) : Math.min(last, next);
      await touch("touchMove", at);
      await frames(1);
    }
    // Held still before it lifts, so that nothing goes on by itself.
    await frames(4);
    await touch("touchEnd");
    await client.detach();
  } else await pane.evaluate((pane, by) => void (pane!.scrollTop += by), by);
}

/** Its box, and every place in it where a tap would land on something else. */
const surface = (target: Locator) =>
  target.evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const missed: string[] = [];
    // Along both middles, because its corners are round. After a scroll, WebKit
    // on a Mac lays its scrollbar 3 px over the side of anything this wide. A
    // tap there still counts, but `elementFromPoint` does not say so.
    const steps = [...Array(21).keys()].map((i) => i / 20);
    const spots = [
      ...steps.map((at) => [4 + at * (width - 8), height / 2]),
      ...steps.map((at) => [width / 2, 1 + at * (height - 2)]),
      ...[0.1, 0.9].flatMap((at) =>
        [0.2, 0.8].map((down) => [at * width, down * height]),
      ),
    ];
    for (const [dx, dy] of spots) {
      const hit = document.elementFromPoint(x + dx, y + dy);
      if (!hit || !node.contains(hit))
        missed.push(`${Math.round(dx)},${Math.round(dy)}: ${hit?.className}`);
    }
    const words = document.createRange();
    words.selectNodeContents(node);
    const text = words.getBoundingClientRect();
    // A line of text has some air above and below the letters.
    const air = parseFloat(getComputedStyle(node).fontSize) * 0.15;
    return {
      small: width < 44 || height < 44,
      sideways: x < 0 || x + width > innerWidth,
      spills:
        text.left < x - 0.5 ||
        text.right > x + width + 0.5 ||
        text.top + air < y ||
        text.bottom - air > y + height,
      missed,
    };
  });

const WHOLE = { small: false, sideways: false, spills: false, missed: [] };
const expectWhole = (target: Locator) =>
  expect.poll(() => surface(target)).toEqual(WHOLE);
async function expectReachable(target: Locator) {
  await expect(target).toBeVisible();
  // A drag can stop a little short. Then a person drags again.
  await expect(async () => {
    await dragTo(target);
    expect(await surface(target)).toEqual(WHOLE);
  }).toPass({ timeout: 7_000 });
}

/** Every control that gets focus from now on, even for an instant. */
async function watchFocus(page: Page) {
  const log = await page.evaluateHandle(() => {
    const seen: string[] = [];
    document.addEventListener(
      "focusin",
      ({ target }) => {
        const node = target as HTMLElement;
        const where = node.closest("dialog") ? "" : "page: ";
        seen.push(`${where}${node.tagName} ${node.textContent}`);
      },
      true,
    );
    return seen;
  });
  return () => log.evaluate((seen) => seen.splice(0));
}

/** What someone sees of a button, whatever its class is called. */
const danger = (question: Locator) => question.locator(".ui-danger");

/** The question is read first. No key has answered it yet. */
async function expectAsks(
  question: Locator,
  title: string,
  focused: () => Promise<string[]>,
) {
  await expect(question.getByRole("heading", { name: title })).toBeFocused();
  expect(await focused()).toEqual([`H2 ${title}`]);
  for (const red of await danger(question).all())
    await expect(red).not.toBeFocused();
  // Someone who is still typing chooses nothing.
  await question.page().keyboard.press("Enter");
  await question.page().keyboard.press("Space");
  await expect(question).toBeVisible();
  await expect(question.getByRole("heading", { name: title })).toBeFocused();
}

/** Its words can be read to the end, and all its answers can be hit. */
async function expectAnswers(question: Locator, answers: string[]) {
  await expect(question.getByRole("button")).toHaveText(answers);
  for (const name of answers)
    await expectReachable(question.getByRole("button", { name, exact: true }));
  const words = question.locator(".ui-panel-text");
  const room = await words.evaluate((node) => {
    const pane = node.closest(".ui-panel-body")!;
    return {
      line: parseFloat(getComputedStyle(node).lineHeight),
      height: pane.clientHeight,
      hidden: pane.scrollHeight - pane.clientHeight,
      scrolls: getComputedStyle(pane).overflowY === "auto",
    };
  });
  // At least a line at a time, and a scroller when that is not all of it.
  expect(room.height).toBeGreaterThanOrEqual(room.line);
  if (room.hidden > 1) expect(room.scrolls).toBe(true);
}

/** A first plan is not there yet, but one of four days has a lift. */
async function drafted(app: App) {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(4);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  await builder.back.click();
  await expect(app.heading("How do you want to start?")).toBeVisible();
  return builder;
}

/** A plan in use, and a finished split that could take its place. */
async function planned(app: App) {
  const [one] = await app.setup.shortPlan(1);
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.day(2));
  await builder.shape("Lower");
  await builder.pick(LOWER.slice(0, 1));
  await builder.tap(builder.week);
  await builder.kept();
  return { one, builder };
}

for (const { viewport, text } of sizes)
  test.describe(`${viewport.width} px at ${text} text`, () => {
    test.use({ viewport });

    test("every way on from the Resume screen can be reached and hit", async ({
      app,
    }) => {
      const { page } = app;
      await drafted(app);
      await restart(app, text);
      // A draft waits beside the three starts, never instead of them.
      const ways = [
        app.button("Resume split · 1 of 4 days"),
        app.button("Delete draft"),
        app.setup.personalized,
        app.setup.fromTemplate,
        app.setup.fromScratch,
        app.button("Restore a backup"),
      ];
      for (const way of ways) await expectReachable(way);
      // And back up again, from the end of the screen.
      for (const way of ways.toReversed()) await expectReachable(way);

      const choosing = page.waitForEvent("filechooser");
      await expectReachable(ways[5]);
      await ways[5].tap();
      await choosing;
      await expectReachable(ways[1]);
      await ways[1].tap();
      await expect(app.sheet("Delete this draft?")).toBeVisible();
    });

    test("keys bring every way on from the Resume screen into view", async ({
      app,
    }) => {
      const { page } = app;
      await drafted(app);
      await restart(app, text);
      const ways = [
        app.button("Resume split · 1 of 4 days"),
        app.button("Delete draft"),
        app.setup.personalized,
        app.setup.fromTemplate,
        app.setup.fromScratch,
        app.button("Restore a backup"),
      ];
      // Whatever order they are drawn in, Tab reaches each one whole.
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      const reached = new Set<number>();
      for (let i = 0; i < 12 && reached.size < ways.length; i++) {
        await page.keyboard.press("Tab");
        for (const [n, way] of ways.entries())
          if (await way.evaluate((node) => node === document.activeElement)) {
            await expectWhole(way);
            reached.add(n);
          }
      }
      expect([...reached].sort()).toEqual(ways.map((_, n) => n));
    });

    test("Deleting the draft asks from its heading, and leaving it keeps the draft", async ({
      app,
    }) => {
      const { page } = app;
      const builder = await drafted(app);
      await restart(app, text);
      const before = await stored(page);
      expect(before).toContain("barbell-bench-press");
      const start = app.button("Delete draft");
      const question = app.sheet("Delete this draft?");
      const focused = await watchFocus(page);
      const ways: [() => Promise<void>, () => Promise<void>][] = [
        [
          () => start.tap(),
          () => question.getByRole("button", { name: "Keep draft" }).tap(),
        ],
        [
          () => page.keyboard.press("Enter"),
          () => page.keyboard.press("Escape"),
        ],
        [
          () => page.keyboard.press("Space"),
          () => question.getByRole("button", { name: "Keep draft" }).tap(),
        ],
      ];
      await expectReachable(start);
      for (const [open, leave] of ways) {
        await focused();
        await open();
        await expect(question).toBeVisible();
        // A tap or a key first focuses the control itself.
        const seen = (await focused()).filter(
          (s) => s !== "page: BUTTON Delete draft",
        );
        expect(seen).toEqual(["H2 Delete this draft?"]);
        await expectAsks(question, "Delete this draft?", async () => seen);
        await expectAnswers(question, ["Delete draft", "Keep draft"]);
        await expect(danger(question)).toHaveText("Delete draft");
        // There is no plan yet, so none is spoken of.
        await expect(question).not.toContainText("plan");
        await leave();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(start).toBeFocused();
        expect(await stored(page)).toBe(before);
      }

      // Once it is gone, the same place offers a split from scratch.
      await start.tap();
      await question.getByRole("button", { name: "Delete draft" }).tap();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await stored(page)).toBeNull();
      await expect(builder.start).toBeVisible();
      await builder.start.tap();
      const count = app.sheet("How many days?");
      await expect(
        count.getByRole("heading", { name: "How many days?" }),
      ).toBeFocused();
      for (const n of [2, 3, 4, 5, 6])
        await expectReachable(
          count.getByRole("button", { name: `${n} days`, exact: true }),
        );
    });

    test("Replace your plan asks from its heading, and Cancel keeps both", async ({
      app,
    }) => {
      const { page } = app;
      const { one, builder } = await planned(app);
      await restart(app, text);
      const before = await stored(page);
      const question = app.sheet("Replace your plan?");
      const cancel = question.getByRole("button", { name: "Cancel" });
      const focused = await watchFocus(page);
      const ways: [() => Promise<void>, () => Promise<void>][] = [
        [() => builder.save.tap(), () => cancel.tap()],
        [
          () => page.keyboard.press("Enter"),
          () => page.keyboard.press("Escape"),
        ],
        [
          () => page.keyboard.press("Space"),
          async () => {
            // By keyboard the red answer comes first, but only when asked for.
            await page.keyboard.press("Tab");
            // Words that scroll come before it. Chrome stops there, for arrows.
            const words = question.locator(".ui-panel-body:focus");
            if (await words.count()) {
              expect(
                await words.evaluate((n) => n.scrollHeight - n.clientHeight),
              ).toBeGreaterThan(1);
              await page.keyboard.press("Tab");
            }
            await expect(danger(question)).toBeFocused();
            await page.keyboard.press("Tab");
            await expect(cancel).toBeFocused();
            await page.keyboard.press("Enter");
          },
        ],
      ];
      for (const [open, leave] of ways) {
        await focused();
        await open();
        await expect(question).toBeVisible();
        const seen = (await focused()).filter(
          (s) => s !== "page: BUTTON Save plan",
        );
        await expectAsks(question, "Replace your plan?", async () => seen);
        await expectAnswers(question, ["Replace plan", "Cancel"]);
        await expect(danger(question)).toHaveText("Replace plan");
        await leave();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(builder.save).toBeFocused();
        expect(await stored(page)).toBe(before);
      }
      await page.evaluate(() => (location.hash = "#/today"));
      await expect(app.button(`Start ${one.name}`)).toBeVisible();
    });

    test("Today is clear after a plan is replaced", async ({ app }) => {
      const { page } = app;
      const { builder } = await planned(app);
      await restart(app, text);
      // A message that came and went would still have been in the way.
      const said = await page.evaluateHandle(() => {
        const seen: string[] = [];
        new MutationObserver(() => {
          const toast = document.querySelector(".fl-toast");
          if (toast) seen.push(toast.textContent!);
        }).observe(document.body, { childList: true, subtree: true });
        return seen;
      });
      await builder.save.tap();
      await danger(app.sheet("Replace your plan?")).tap();
      const start = app.button("Start Upper");
      await expect(start).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expectWhole(start);
      await expect(app.heading("Upper")).toBeInViewport({ ratio: 1 });
      const lift = page.getByRole("main").getByText(UPPER[0]).first();
      await dragTo(lift);
      // Playwright refuses if anything else would get this tap.
      for (const seen of [app.heading("Upper"), lift])
        await seen.click({ trial: true });
      await app.saved();
      expect(await said.evaluate((seen) => seen)).toEqual([]);
      expect(await stored(page)).toBeNull();
    });

    test("New plan offers the draft, and every answer can be hit", async ({
      app,
    }) => {
      const { page } = app;
      const { one, builder } = await planned(app);
      await app.button(/^(Back to )?Day \d$/).click();
      await builder.back.click();
      await app.button("Cancel").click();
      await restart(app, text);
      const before = await stored(page);
      const again = app.button("New plan");
      await expectReachable(again);
      await again.tap();
      await expect(app.setup.asksAgain).toBeFocused();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const startOver = app.button("Delete draft");
      for (const way of [
        app.setup.personalized,
        app.setup.fromTemplate,
        app.setup.fromScratch,
        app.button("Resume split · 2 of 2 days"),
        startOver,
        app.button("Cancel"),
      ])
        await expectReachable(way);
      const focused = await watchFocus(page);
      await startOver.tap();
      const over = app.sheet("Delete this draft?");
      await expect(
        over.getByRole("heading", { name: "Delete this draft?" }),
      ).toBeFocused();
      // Which of the two goes is said right there.
      await expect(over).toContainText("Your plan and History stay");
      expect(
        (await focused()).filter((s) => /^BUTTON .* draft$/.test(s)),
      ).toEqual([]);
      await over.getByRole("button", { name: "Keep draft" }).tap();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(startOver).toBeFocused();
      expect(await stored(page)).toBe(before);
      await app.button("Cancel").tap();
      await app.tab("Today");
      await expect(app.button(`Start ${one.name}`)).toBeVisible();
    });

    test("a workout in progress keeps every way in shut, and the draft", async ({
      app,
    }) => {
      const { page } = app;
      const { one, builder } = await planned(app);
      await app.button(/^(Back to )?Day \d$/).click();
      await builder.leave();
      const before = await stored(page);
      await app.tab("Today");
      await app.start(one.name);
      await restart(app, text);
      for (const address of ["#/build", "#/new"]) {
        await page.evaluate(
          (to) =>
            new Promise((done) => {
              // The app has heard of it, and has drawn its answer.
              addEventListener(
                "hashchange",
                () => requestAnimationFrame(() => requestAnimationFrame(done)),
                { once: true },
              );
              location.hash = to;
            }),
          address,
        );
        await expect(app.button("Resume workout")).toBeVisible();
        await expect(builder.save.or(builder.week)).toHaveCount(0);
        await expect(app.button(/^Resume split/)).toHaveCount(0);
      }
      await app.tab("Plan");
      const locked = app.button("New plan");
      await expect(locked).toBeDisabled();
      await expect(
        page.getByText("Finish this workout to edit or replace your plan."),
      ).toBeVisible();
      await locked.tap({ force: true });
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await stored(page)).toBe(before);
    });
  });
