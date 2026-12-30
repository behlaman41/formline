import type { Locator, Page } from "@playwright/test";
import type { State } from "../src/model";
import { fresh } from "../src/session";
import { Clock, handPlan, straight, trainPass } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import { expect, test } from "./support/test";

const [BENCH] = UPPER;
const [SQUAT] = LOWER;

/** Two days with a lift each, and the week they make on screen. */
async function shortWeek(builder: BuilderScreen) {
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick([BENCH]);
  await builder.tap(builder.day(2));
  await builder.shape("Lower");
  await builder.pick([SQUAT]);
  await builder.tap(builder.week);
  await expect(builder.save).toBeVisible();
}
/** The same, with far too much on the first day. */
async function longWeek(builder: BuilderScreen) {
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick([...UPPER, ...LOWER]);
  await builder.tap(builder.day(2));
  await builder.shape("Lower");
  await builder.pick([SQUAT]);
  await builder.tap(builder.week);
}
const toDay = (app: App) => app.button(/^(Back to )?Day \d$/);
const muscles = (app: App) => app.region("Direct sets per week");
const look = (app: App) => app.region("Worth a look");
const also = (app: App) =>
  app.page.locator("details").filter({ hasText: "Also trained" });
const OPEN = ["open", ""] as const;
const overtime = (app: App) =>
  look(app).getByText(/^~\d+ min, \d+ over your limit\.$/);
/** What is said first, with the day or muscle it is about. */
const news = (app: App) => look(app).locator(".bw-look-body");
/** Puts away what is said first, and returns what is said after it. */
async function keepAsIs(app: App) {
  const first = (await news(app).textContent())!;
  await look(app)
    .getByRole("button", { name: /^Keep as is/ })
    .tap();
  await expect(news(app)).not.toHaveText(first);
  return (await news(app).textContent())!;
}
/** With nothing left to say, everything below moves up. */
async function keepAll(app: App) {
  const keeps = look(app).getByRole("button", { name: /^Keep as is/ });
  while (await keeps.isVisible()) await keeps.tap();
  await expect(look(app)).toBeHidden();
}
const topOf = (target: Locator) =>
  target.evaluate((node) => node.getBoundingClientRect().top);

/** Scrolls the week by itself, and says where its muscles are then. */
async function scrollWeek(app: App) {
  const target = muscles(app);
  await target.evaluate(async (node) => {
    await document.fonts.ready;
    const pane = node.closest("[data-pane]")!;
    const end = pane.scrollHeight - pane.clientHeight;
    if (end < 80) throw new Error(`The week scrolls by only ${end} px`);
    pane.scrollTop = Math.round(end * 0.6);
  });
  return topOf(target);
}
async function expectWeekAt(app: App, top: number) {
  await expect(muscles(app)).toBeVisible();
  await app.page.evaluate(() => document.fonts.ready);
  await expect
    .poll(async () => Math.abs((await topOf(muscles(app))) - top))
    .toBeLessThanOrEqual(1);
}

/** Counts how often the draft is written, from now on. */
const countWrites = (page: Page) =>
  page.evaluate(() => {
    const counted = Object.assign(window, { writes: 0 });
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("formline-builder:")) counted.writes++;
      setItem.call(this, key, value);
    };
  });
const writes = (page: Page) =>
  page.evaluate(() => (window as unknown as { writes: number }).writes);

test.describe("starting weights", () => {
  /** A finished week of the very lifts that the new split has. */
  async function trained(app: App) {
    const plan = handPlan({
      one: [["barbell-bench-press", 3]],
      two: [["back-squat", 3]],
    });
    const clock = new Clock(Date.now() - 9 * 864e5);
    const state = trainPass(fresh(plan, clock.next()), clock, {
      log: straight(60, 8),
    });
    await app.open();
    await app.chooseBackup({ name: "log.json", content: exportData(state) });
    await expect(app.button("Start Day one")).toBeVisible();
    return state;
  }
  const choice = (app: App, name: string) =>
    app.page
      .getByRole("radiogroup", { name: "Starting weights" })
      .getByRole("radio", { name });

  for (const [name, reuses] of [
    ["Choose myself", false],
    ["Use past lifts", true],
  ] as const)
    test(`“${name}” decides the first targets, once the plan is replaced`, async ({
      app,
      context,
    }) => {
      const { history } = await trained(app);
      const before = await app.exportBackup();
      const builder = new BuilderScreen(app);
      await builder.askForPlan();
      await shortWeek(builder);

      // Nothing is taken from the past unless someone asks for it.
      await expect(choice(app, "Choose myself")).toBeChecked();
      await app.page
        .getByRole("radiogroup", { name: "Starting weights" })
        .locator("label")
        .filter({ hasText: name })
        .tap();
      await expect(choice(app, name)).toBeChecked();
      await builder.kept();
      await app.reload();
      await expect(choice(app, name)).toBeChecked();

      await builder.save.tap();
      const question = app.sheet("Replace your plan?");
      await expect(question).toBeVisible();
      // What is stored, as another window opens it while the question waits.
      const other = new App(await context.newPage(), app.url);
      await other.open();
      await expect(other.button("Start Day one")).toBeVisible();
      expect((await other.exportBackup()).data).toEqual(before.data);
      await other.page.close();

      await question.getByRole("button", { name: "Replace plan" }).tap();
      await expect(app.button("Start Upper")).toBeVisible();
      const targets = app.region("Targets");
      await expect(targets).toContainText(BENCH);
      // As it is seen, without what is folded away about last time.
      const seen = { useInnerText: true };
      if (reuses) await expect(targets).toContainText("60 kg", seen);
      else {
        await expect(targets).not.toContainText("kg", seen);
        await expect(targets).toContainText("Choose your starting weight.");
      }

      const after: State = await builder.saved();
      expect(after.history).toHaveLength(history.length);
      expect(after.loadStart).toBe(reuses ? undefined : history.length);
    });
});

test("Keep as is counts for one draft, and not for the next", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await shortWeek(builder);
  const heading = look(app).getByRole("heading");
  const first = await heading.innerText();
  await look(app)
    .getByRole("button", { name: `Keep as is: ${first}` })
    .tap();
  await expect(heading).not.toHaveText(first);
  const second = await heading.innerText();

  // It is not said again on the way through a day.
  await toDay(app).tap();
  await builder.week.tap();
  await expect(heading).toHaveText(second);
  await also(app).locator("summary").tap();
  await expect(also(app)).toHaveAttribute(...OPEN);
  await app.reload();
  await expect(heading).toHaveText(second);
  await expect(also(app)).toHaveAttribute(...OPEN);

  await toDay(app).tap();
  await builder.back.tap();
  await app.button("Delete draft").tap();
  await app
    .sheet("Delete this draft?")
    .getByRole("button", { name: "Delete draft" })
    .tap();
  await app.button("Build my own split").tap();
  await builder.tap(
    app.sheet("How many days?").getByRole("button", { name: "2 days" }),
  );
  await builder.shape("Upper");
  await builder.pick([BENCH]);
  await builder.tap(builder.day(2));
  await builder.shape("Lower");
  await builder.pick([SQUAT]);
  await builder.tap(builder.week);
  await expect(heading).toHaveText(first);
  await expect(also(app)).toBeVisible();
  await expect(also(app)).not.toHaveAttribute(...OPEN);
});

test("a count that changes is news, also after one that was kept", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await longWeek(builder);
  const over = overtime(app);
  await expect(over).toBeVisible();
  const said = await over.innerText();
  await keepAsIs(app);
  await expect(over).toBeHidden();
  await app.reload();
  await expect(look(app)).toBeVisible();
  await expect(over).toBeHidden();

  await toDay(app).tap();
  await builder.day(1).tap();
  await builder.addSet(BENCH);
  await builder.week.tap();
  await expect(over).toBeVisible();
  await expect(over).not.toHaveText(said);
  await keepAsIs(app);
  await expect(over).toBeHidden();
  await app.reload();
  await expect(look(app)).toBeVisible();
  await expect(over).toBeHidden();
});

test("the Undo of a day leaves what was opened and kept since", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await longWeek(builder);
  await app.button("Add day").tap();
  await expect(builder.weekDay("Day 3")).toBeVisible();
  // Gaps wait until every day has lifts, so there is little to say now.
  await expect(overtime(app)).toBeVisible();
  await keepAll(app);
  await also(app).locator("summary").tap();
  await expect(also(app)).toHaveAttribute(...OPEN);
  await app.button("Undo").tap();
  await expect(builder.weekDay("Day 3")).toBeHidden();
  for (const reloads of [false, true]) {
    if (reloads) await app.reload();
    await expect(news(app)).toContainText("3 direct sets.");
    await expect(overtime(app)).toBeHidden();
    await expect(builder.weekDay("Day 3")).toBeHidden();
    await expect(also(app)).toHaveAttribute(...OPEN);
  }
});

test("quick taps on Also trained end as the last one left it", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await shortWeek(builder);
  const press = (times: number) =>
    also(app)
      .locator("summary")
      .evaluate((node: HTMLElement, times) => {
        for (let i = 0; i < times; i++) node.click();
      }, times);
  await press(5);
  await expect(also(app)).toHaveAttribute(...OPEN);
  await app.reload();
  await expect(also(app)).toHaveAttribute(...OPEN);
  await press(3);
  await expect(also(app)).not.toHaveAttribute(...OPEN);
  await app.reload();
  await expect(also(app)).toBeVisible();
  await expect(also(app)).not.toHaveAttribute(...OPEN);
});

test("an earlier visit does not fold what was opened since", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await shortWeek(builder);
  // The browser remembers this visit with everything folded.
  await app.page.evaluate(() => (location.hash = "#/today"));
  await expect(app.button("Resume split · 2 of 2 days")).toBeVisible();
  await app.page.goBack();
  await expect(builder.save).toBeVisible();
  await also(app).locator("summary").tap();
  await toDay(app).tap();
  await builder.week.tap();
  await expect(also(app)).toHaveAttribute(...OPEN);
});

test("what is opened and kept while the plan saves outlives a failure", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await shortWeek(builder);
  await builder.kept();
  /* The write is under way for as long as it has something to read. */
  const slow = await app.page.evaluateHandle(() => {
    const { put } = IDBObjectStore.prototype;
    let failing = false;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      const wait = () => {
        if (failing) this.transaction.abort();
        else this.count().onsuccess = wait;
      };
      wait();
      return request;
    };
    return {
      fail: () => {
        failing = true;
        IDBObjectStore.prototype.put = put;
      },
    };
  });
  await builder.save.tap();
  const saving = app.button("Saving…");
  await expect(saving).toBeVisible();
  const next = await keepAsIs(app);
  await also(app).locator("summary").tap();
  await expect(saving).toBeVisible();
  await slow.evaluate((slow) => slow.fail());
  const again = app.page
    .getByRole("alert")
    .getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  for (const reloads of [false, true]) {
    if (reloads) await app.reload();
    await expect(news(app)).toHaveText(next);
    await expect(also(app)).toHaveAttribute(...OPEN);
  }
  await builder.save.tap();
  await expect(app.button("Start Upper")).toBeVisible();
});

test("a first split saved after a reload leads to Today, however slow Back is", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await app.open();
  await shortWeek(builder);
  await builder.kept();
  await app.reload();
  await expect(builder.save).toBeVisible();
  await page.evaluate(() => {
    const go = history.go.bind(history);
    history.go = (by) => void setTimeout(go, 300, by);
    // Every address on the way, also one that is only there for a moment.
    const seen: string[] = [];
    const replace = history.replaceState.bind(history);
    history.replaceState = (state, unused, url) => {
      seen.push(String(url));
      replace(state, unused, url);
    };
    Object.assign(window, { seen });
  });
  await builder.save.tap();
  await expect(app.button("Start Upper")).toBeVisible();
  await expect(page).toHaveURL(/#\/today$/);
  expect(await page.evaluate(() => Reflect.get(window, "seen"))).not.toContain(
    "#/plan",
  );
  // It stays there, and the split is not waiting behind it.
  await app.reload();
  await expect(app.button("Start Upper")).toBeVisible();
});

test("a retry also stores what was kept after the draft failed to", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await shortWeek(builder);
  const storage = await builder.breaks("draft");
  await also(app).locator("summary").tap();
  await expect(builder.unsaved).toBeVisible();
  const next = await keepAsIs(app);
  await expect(builder.unsaved).toBeVisible();
  await storage.mend();
  await builder.unsaved.getByRole("button", { name: "Try again" }).tap();
  await builder.kept();
  await app.reload();
  await expect(news(app)).toHaveText(next);
  await expect(also(app)).toHaveAttribute(...OPEN);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("a later edit keeps the place in Week, and the place keeps the edit", async ({
      app,
    }) => {
      const builder = new BuilderScreen(app);
      await app.open();
      await shortWeek(builder);
      const top = await scrollWeek(app);
      // At once, before the place has come to rest.
      await toDay(app).tap();
      await builder.toDay.tap();
      await builder.addSet(SQUAT);
      await expect(builder.week).toHaveText(/^View week\D*7 sets/);
      await app.reload();
      await expect(builder.week).toHaveText(/^View week\D*7 sets/);
      await builder.week.tap();
      await expectWeekAt(app, top);
      await expect(builder.muscle("Quads")).toContainText("4");
    });

    test("the system’s Back and Resume return to the place in Week", async ({
      app,
    }) => {
      const builder = new BuilderScreen(app);
      await app.open();
      await shortWeek(builder);
      const top = await scrollWeek(app);
      // Out by an address, as from a link, and in again.
      await app.page.evaluate(() => (location.hash = "#/today"));
      await builder.resume("2 of 2 days");
      await expectWeekAt(app, top);
      // Back leads to a day first, as the way out on screen does, then out.
      await app.page.goBack();
      await expect(builder.save).toBeHidden();
      await expect(builder.week).toBeVisible();
      await app.page.goBack();
      await builder.resume("2 of 2 days");
      await builder.week.tap();
      await expectWeekAt(app, top);
      await expect(app.page.locator("input:focus, textarea:focus")).toHaveCount(
        0,
      );
    });

    for (const way of ["a reload", "a closed app"] as const)
      test(`the place inside Also trained is there after ${way}`, async ({
        app,
        context,
      }) => {
        const builder = new BuilderScreen(app);
        await app.open();
        await builder.open(2);
        await builder.shape("Upper");
        await builder.pick(UPPER);
        await builder.tap(builder.day(2));
        await builder.shape("Lower");
        await builder.pick(LOWER);
        await builder.tap(builder.week);
        await expect(look(app)).toBeVisible();
        await keepAll(app);
        await also(app).locator("summary").tap();
        await expect(also(app)).toHaveAttribute(...OPEN);

        const row = (app: App) => also(app).getByRole("listitem").nth(1);
        const was = await row(app).evaluate(async (node) => {
          await document.fonts.ready;
          const pane = node.closest("[data-pane]")!;
          const { top } = pane.getBoundingClientRect();
          const end = pane.scrollHeight - pane.clientHeight;
          const by = node.getBoundingClientRect().top - top - 24;
          // The very end would pass for the place that was left.
          pane.scrollTop = Math.round(Math.min(pane.scrollTop + by, end - 40));
          return {
            y: node.getBoundingClientRect().top,
            text: node.textContent!,
            top: pane.scrollTop,
            end,
          };
        });
        expect(was.top).toBeGreaterThan(80);
        expect(was.top).toBeLessThan(was.end);

        // At once, before the place has come to rest.
        let later = app;
        if (way === "a reload") await app.reload();
        else {
          await app.page.goto("about:blank");
          await app.page.close();
          later = new App(await context.newPage(), app.url);
          await later.open();
          await new BuilderScreen(later).resume("2 of 2 days");
        }
        await expect(also(later)).toHaveAttribute(...OPEN);
        await expect(look(later)).toBeHidden();
        await expect(row(later)).toHaveText(was.text);
        await later.page.evaluate(() => document.fonts.ready);
        await expect
          .poll(async () => Math.abs((await topOf(row(later))) - was.y))
          .toBeLessThanOrEqual(1);
      });

    test("one line of settings never starts or ends with a dot", async ({
      app,
    }) => {
      const builder = new BuilderScreen(app);
      await app.open();
      await shortWeek(builder);
      const settings = app.button(/^Training settings/);
      await expect(settings).toContainText(
        "Balanced growth · Intermediate · Standard",
      );
      await builder.reach(settings);
      /* Lines as they are painted: a dot is either between two facts, or cut
         off by the edge that all lines share. */
      const lines = await settings.evaluate((node) =>
        [...node.querySelectorAll(".bw-parts")].map((line) => {
          const edge = Math.min(
            ...[...line.children].map((part) => {
              const range = document.createRange();
              range.selectNodeContents(part.lastChild!);
              return range.getBoundingClientRect().left;
            }),
          );
          return [...line.children].map((part, i, all) => {
            const dot = part.querySelector("i")?.getBoundingClientRect();
            const wraps =
              i > 0 &&
              part.getBoundingClientRect().top >
                all[i - 1].getBoundingClientRect().top + 1;
            return { wraps, shows: !!dot && dot.right > edge + 1 };
          });
        }),
      );
      expect(lines).toHaveLength(3);
      for (const line of lines)
        line.forEach(({ wraps, shows }, i) =>
          expect(shows).toBe(i > 0 && !wraps),
        );
      if (viewport.width === 320)
        expect(lines[1].some(({ wraps }) => wraps)).toBe(true);
    });
  });

test("scrolling the week writes once it rests, and only then", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await shortWeek(builder);
  await countWrites(app.page);
  await muscles(app).evaluate(async (node) => {
    const pane = node.closest("[data-pane]")!;
    for (let top = 5; top <= 100; top += 5) {
      pane.scrollTop = top;
      await new Promise(requestAnimationFrame);
    }
  });
  expect(await writes(app.page)).toBeLessThanOrEqual(1);
  await expect.poll(() => writes(app.page)).toBe(1);
  const top = await topOf(muscles(app));
  // It has the place already, so leaving has nothing to add.
  await app.reload();
  await expectWeekAt(app, top);
});

test("scrolling does not take back what a failed save says", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await shortWeek(builder);
  await builder.kept();
  const storage = await builder.breaks("log");
  await builder.save.tap();
  const again = app.page
    .getByRole("alert")
    .getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  await countWrites(app.page);
  const top = await scrollWeek(app);
  // Longer than a place needs to rest.
  const since = await app.page.evaluate(() => performance.now());
  await app.page.waitForFunction(
    (since) => performance.now() - since > 400,
    since,
  );
  await expect(again).toBeVisible();
  expect(await writes(app.page)).toBe(0);
  await storage.mend();
  await app.reload();
  await expectWeekAt(app, top);
  await builder.save.tap();
  await expect(app.button("Start Upper")).toBeVisible();
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test(`Week grows with the text at ${viewport.width} px, also when a draft does not save`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    const builder = new BuilderScreen(app);
    await app.open();
    await shortWeek(builder);
    const title = app.heading("My split");
    const sizeOf = (target: Locator) =>
      target.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    const small = [await sizeOf(title), await sizeOf(toDay(app))];
    expect(small).toEqual([viewport.width === 320 ? 24 : 27, 16]);

    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    const section = app.page.getByRole("heading", { name: "Days", level: 2 });
    expect(await sizeOf(toDay(app))).toBe(32);
    expect(await sizeOf(title)).toBeGreaterThan(await sizeOf(section));

    await builder.breaks("draft");
    await app.button("Add day").tap();
    await expect(builder.unsaved).toBeVisible();
    await expect(
      builder.unsaved.getByRole("button", { name: "Try again" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(builder.save).toBeInViewport({ ratio: 1 });
    // The words get the width, and the button a line of its own.
    const words = (await builder.unsaved.locator("span").boundingBox())!;
    expect(words.width).toBeGreaterThan(viewport.width * 0.7);
    // Nothing reaches past the sides, and there is still a week to look at.
    expect(
      await page.locator("main").evaluate((main) =>
        [...main.querySelectorAll("header, h1, button, [role=alert] *")]
          .filter((node) => {
            const { left, right } = node.getBoundingClientRect();
            return left < -0.5 || right > innerWidth + 0.5;
          })
          .map((node) => node.textContent),
      ),
    ).toEqual([]);
    const pane = (await page.locator("[data-pane]").boundingBox())!;
    expect(pane.height).toBeGreaterThanOrEqual(96);
    await page.screenshot({ path: test.info().outputPath("week.png") });
  });
