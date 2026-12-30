// Where Week opens after the browser has shown it once already. The draft says
// how the week was left, and what the browser's visit remembers never wins.
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const [BENCH] = UPPER;
const [SQUAT] = LOWER;

const pane = (app: App) => app.page.locator("[data-pane]");
const topOf = (app: App) => pane(app).evaluate((node) => node.scrollTop);

/** Every place it has while an earlier one could still be put back. */
const placesOf = (app: App) =>
  pane(app).evaluate(async (node) => {
    const seen = new Set<number>();
    const until = performance.now() + 900;
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      seen.add(node.scrollTop);
    }
    return [...seen];
  });

/**
 * Scrolls Week, leaves it for another address and comes Back to it. Back inside
 * the builder leads from Week to a day, so that alone does not leave the visit.
 */
async function returnToWeek(app: App, builder: BuilderScreen) {
  await app.open();
  await builder.open(2);
  await builder.pick([BENCH]);
  await builder.goOn("Review day");
  await builder.goOn("Finish and go to Day 2");
  await builder.pick([SQUAT]);
  await builder.tap(builder.week);
  await expect(builder.save).toBeVisible();
  const left = await pane(app).evaluate(async (node) => {
    await document.fonts.ready;
    const end = node.scrollHeight - node.clientHeight;
    if (end < 80) throw new Error(`The week scrolls by only ${end} px`);
    node.scrollTop = Math.round(end * 0.6);
    return node.scrollTop;
  });
  await app.page.evaluate(() => (location.hash = "#/today"));
  await expect(builder.save).toBeHidden();
  await app.page.goBack();
  await expect(builder.save).toBeVisible();
  // A deliberate return is still to the place it was left at.
  await expect
    .poll(async () => Math.abs((await topOf(app)) - left))
    .toBeLessThanOrEqual(1);
}

/**
 * Goes to the end of Week as soon as it shows, the way a screen reader or a
 * voice command does: the page scrolls, and no touch, wheel or key comes with
 * it. Then the text gets another size, as when a font is late.
 */
const readToTheEnd = (app: App) =>
  app.page.evaluate(async () => {
    const frames = async (n: number) => {
      while (n--) await new Promise(requestAnimationFrame);
    };
    const save = () =>
      [...document.querySelectorAll("button")].some(
        (node) => node.textContent === "Save plan",
      );
    while (!save()) await frames(1);
    await frames(2);
    const node = document.querySelector("[data-pane]")!;
    [...node.querySelectorAll("button, summary")]
      .at(-1)!
      .scrollIntoView({ block: "end" });
    const left = node.scrollTop;
    await frames(2);
    document.documentElement.style.fontSize = "103%";
    await frames(3);
    return { left, top: node.scrollTop };
  });

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("the last finish opens Week at its top, also after leaving and Back", async ({
      app,
    }) => {
      const builder = new BuilderScreen(app);
      await returnToWeek(app, builder);
      await builder.tap(builder.weekDay("Day 2"));
      await builder.goOn("Finish & review week");
      await expect(builder.save).toBeVisible();
      expect(await placesOf(app)).toEqual([0]);
      await builder.kept();
      await app.reload();
      await expect(builder.save).toBeVisible();
      expect(await placesOf(app)).toEqual([0]);
    });

    test("a scroll without a touch is not taken back while text gets its size", async ({
      app,
    }) => {
      const builder = new BuilderScreen(app);
      await returnToWeek(app, builder);
      // Also with the place of an earlier visit, which the page itself keeps.
      await builder.tap(builder.weekDay("Day 2"));
      await expect(builder.save).toBeHidden();
      const read = readToTheEnd(app);
      await builder.goOn("Finish & review week");
      const { left, top } = await read;
      expect(left).toBeGreaterThan(40);
      // Chrome also makes up for what grew above.
      expect(top).toBeGreaterThanOrEqual(left - 1);
    });

    test("Week that was left at its top opens there, also after leaving and Back", async ({
      app,
    }) => {
      const builder = new BuilderScreen(app);
      await returnToWeek(app, builder);
      // The place is held until someone touches the screen.
      await builder.tap(app.heading("My split"));
      await pane(app).evaluate((node) => (node.scrollTop = 0));
      await builder.tap(app.button(/^Back to Day \d$/));
      await expect(builder.toLifts.or(builder.toDay)).toBeVisible();
      await builder.tap(builder.week);
      await expect(builder.save).toBeVisible();
      expect(await placesOf(app)).toEqual([0]);
    });
  });
