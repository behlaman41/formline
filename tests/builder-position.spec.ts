import type { BrowserContext, Locator, Page } from "@playwright/test";
import { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import { expect, test } from "./support/test";
import type { Server } from "./support/server";

/** Enough for one day to be longer than the taller phone. */
const LONG_DAY = [
  ...UPPER,
  ...LOWER,
  "Incline Dumbbell Press",
  "Preacher Curl",
  "Lying Leg Curl",
];
const QUERY = "cable";

/** Fonts are in, and two frames have been drawn since. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });

interface Seen {
  row: number;
  text: string;
  /** From the top of the screen, which is what someone sees. */
  y: number;
}

/** The first row that is wholly in view below the header. */
const firstSeen = (rows: Locator): Promise<Seen | null> =>
  rows.evaluateAll((nodes) => {
    const edge = nodes[0].closest("[data-pane]")!.getBoundingClientRect().top;
    const row = nodes.findIndex(
      (node) => node.getBoundingClientRect().top >= edge,
    );
    if (row < 0) return null;
    const { textContent } = nodes[row];
    return {
      row,
      text: textContent!,
      y: nodes[row].getBoundingClientRect().top,
    };
  });

/** Scrolls well away from both ends and says which row is then on top. */
async function scrollInto(page: Page, rows: Locator): Promise<Seen> {
  await expect(rows.first()).toBeAttached();
  await settled(page);
  const { top, end } = await rows.first().evaluate(async (node) => {
    const pane = node.closest("[data-pane]")!;
    const end = pane.scrollHeight - pane.clientHeight;
    const moved = new Promise((done) =>
      pane.addEventListener("scroll", done, { once: true }),
    );
    pane.scrollTop = Math.round(end * 0.6);
    if (pane.scrollTop > 0) await moved;
    return { top: pane.scrollTop, end };
  });
  // Otherwise the top of the screen would pass for the place that was left.
  expect(end, "the screen is long enough to scroll").toBeGreaterThan(80);
  expect(top).toBeGreaterThan(40);
  expect(top).toBeLessThan(end);
  await settled(page);
  const seen = await firstSeen(rows);
  expect(seen).not.toBeNull();
  return seen!;
}

/** The row that was on top is no more than a pixel from where it was. */
async function expectPlace(page: Page, rows: Locator, was: Seen) {
  await expect(rows.nth(was.row)).toHaveText(was.text);
  await settled(page);
  const y = await rows
    .nth(was.row)
    .evaluate((node) => node.getBoundingClientRect().top);
  expect(
    Math.abs(y - was.y),
    `“${was.text}” was at ${was.y} and is at ${y}`,
  ).toBeLessThanOrEqual(1);
}

interface SeenLift extends Seen {
  item: string;
  standing: "picked" | "off";
}

/** The same for the list of lifts, whose rows also say how a lift stands. */
async function scrollLifts(page: Page, rows: Locator): Promise<SeenLift> {
  const seen = await scrollInto(page, rows);
  const { name, item, standing } = await rows.nth(seen.row).evaluate((node) => {
    const { item, standing } = (node as HTMLElement).dataset;
    return { name: node.querySelector("b")!.textContent!, item, standing };
  });
  // All of the day was picked since the list was opened.
  const picked = LONG_DAY.includes(name) ? "picked" : "off";
  expect(standing, name).toBe(picked);
  expect(item, name).toBeTruthy();
  return { ...seen, item: item!, standing: picked };
}

/**
 * The same lift is in its place. A pick can be taken back with a tap until the
 * app starts again. From then on its row says "In day", and nothing else in it
 * is different.
 */
async function expectLiftPlace(
  page: Page,
  rows: Locator,
  was: SeenLift,
  restarted: boolean,
) {
  const inDay = restarted && was.standing === "picked";
  const row = rows.nth(was.row);
  await expect(row).toHaveAttribute("data-item", was.item);
  await expect(row).toHaveAttribute(
    "data-standing",
    inDay ? "in" : was.standing,
  );
  await expectPlace(page, rows, {
    ...was,
    text: inDay ? `${was.text} In day` : was.text,
  });
}

/** Notes every field that gets focus after a page loads: each opens a keyboard. */
const watchFields = (context: BrowserContext) =>
  context.addInitScript(() => {
    const fields: string[] = [];
    Object.assign(window, { fields });
    addEventListener(
      "focusin",
      ({ target }) => {
        if (target instanceof Element && target.matches("input, textarea"))
          fields.push(target.getAttribute("aria-label") ?? target.tagName);
      },
      true,
    );
  });
const expectNoKeyboard = async (page: Page) =>
  expect(
    await page.evaluate(
      () => (window as unknown as { fields: string[] }).fields,
    ),
    "fields focused since the page loaded",
  ).toEqual([]);

/** One long day and one empty one, built with no server to fall back on. */
async function build(app: App, context: BrowserContext, server: Server) {
  await watchFields(context);
  const builder = new BuilderScreen(app);
  await app.open();
  await app.readyOffline();
  await server.stop();
  await expect(fetch(server.url)).rejects.toThrow();
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick(LONG_DAY);
  await builder.kept();
  return builder;
}

type Way = "a reload" | "a closed app" | "Back";

/** Leaves at once, with no wait for a write that has not been made yet. */
async function comeBack(
  builder: BuilderScreen,
  context: BrowserContext,
  way: Way,
) {
  const { app, page } = builder;
  if (way === "a reload") {
    await app.reload();
    return builder;
  }
  if (way === "Back") {
    await builder.back.click();
    await builder.resume("1 of 2 days");
    return builder;
  }
  // Closing a page from here tells it nothing. Leaving it first does, as a
  // browser does when someone closes the app.
  await page.goto("about:blank");
  await page.close();
  const later = new BuilderScreen(new App(await context.newPage(), app.url));
  await later.app.open();
  await later.resume("1 of 2 days");
  return later;
}

const dayRows = (builder: BuilderScreen) => builder.lifts.getByRole("listitem");
/** Everything in Week that has a name of its own, from top to bottom. */
const weekRows = (builder: BuilderScreen) =>
  builder.app
    .region("Days")
    .or(builder.app.region("Direct sets per week"))
    .getByRole("button");
const listRows = (builder: BuilderScreen) =>
  builder.page.locator("[data-pane] button[data-item]");

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    for (const way of ["a reload", "a closed app", "Back"] as const)
      test(`a long Day is where it was left after ${way}`, async ({
        app,
        context,
        server,
      }) => {
        const builder = await build(app, context, server);
        await builder.toDay.tap();
        await builder.expectLifts(LONG_DAY);
        const was = await scrollInto(app.page, dayRows(builder));

        const again = await comeBack(builder, context, way);
        await expect(again.day(1)).toHaveAccessibleName(/, selected$/);
        await again.expectLifts(LONG_DAY);
        await expect(again.toLifts).toBeVisible();
        await expectPlace(again.page, dayRows(again), was);
        await expectNoKeyboard(again.page);
      });

    for (const way of ["a reload", "a closed app"] as const) {
      test(`Week is where it was left after ${way}`, async ({
        app,
        context,
        server,
      }) => {
        const builder = await build(app, context, server);
        await builder.week.tap();
        await expect(builder.save).toBeVisible();
        const was = await scrollInto(app.page, weekRows(builder));

        const again = await comeBack(builder, context, way);
        await expect(again.save).toBeVisible();
        await expect(again.app.region("Direct sets per week")).toBeVisible();
        await expectPlace(again.page, weekRows(again), was);
        await expectNoKeyboard(again.page);
      });

      test(`Search results are where they were left after ${way}`, async ({
        app,
        context,
        server,
      }) => {
        const builder = await build(app, context, server);
        await builder.find(QUERY);
        // Enter puts the keyboard away. The results stay.
        await builder.search.press("Enter");
        await expect(builder.search).not.toBeFocused();
        const was = await scrollLifts(app.page, listRows(builder));

        const again = await comeBack(builder, context, way);
        await expect(again.search).toHaveValue(QUERY);
        await expect(again.search).not.toBeFocused();
        await expectLiftPlace(again.page, listRows(again), was, true);
        await expectNoKeyboard(again.page);
      });
    }

    for (const reloads of [false, true])
      test(`closing Search returns to the place in Browse${reloads ? ", after a reload too" : ""}`, async ({
        app,
        context,
        server,
      }) => {
        const builder = await build(app, context, server);
        const browse = await scrollLifts(app.page, listRows(builder));
        await builder.find(QUERY);
        await builder.search.press("Enter");
        const results = await scrollLifts(app.page, listRows(builder));
        expect(results.item).not.toBe(browse.item);
        if (reloads) {
          await app.reload();
          await expect(builder.search).toHaveValue(QUERY);
        }

        await app.button("Close search").tap();
        await expect(builder.search).toBeHidden();
        await expectLiftPlace(app.page, listRows(builder), browse, reloads);
        await expect(builder.filter("Browse").getByRole("radio")).toBeChecked();
      });
  });
