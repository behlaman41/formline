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

/** Scrolls Week, leaves it with the browser's Back and comes Forward to it. */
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
  await app.page.goBack();
  await expect(builder.save).toBeHidden();
  await app.page.goForward();
  await expect(builder.save).toBeVisible();
  // A deliberate return is still to the place it was left at.
  await expect
    .poll(async () => Math.abs((await topOf(app)) - left))
    .toBeLessThanOrEqual(1);
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("the last finish opens Week at its top, also after Back and Forward", async ({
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

    test("Week that was left at its top opens there, also after Back and Forward", async ({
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
