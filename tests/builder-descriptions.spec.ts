import type { Locator, Page } from "@playwright/test";
import { cueOf } from "../src/builder/descriptions";
import type { Plan } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, UPPER } from "./support/builder";
import { expectAccess } from "./support/builder-access";
import { expect, test } from "./support/test";

const phones = [
  { width: 390, height: 844, keys: 336 },
  { width: 320, height: 568, keys: 253 },
];
const REMEMBERED = "the one where I face the pad and open my arms";
const LIFT = "Reverse Pec Deck";
const CUE = cueOf("reverse-pec-deck");
/** The widest result there is: a long name, a long cue and "In day". */
const LONG = "Dumbbell Overhead Triceps Extension";

const results = (page: Page) => page.locator("main [data-item]");
const names = (page: Page) => results(page).locator("b");
const cues = (page: Page) => page.locator("main .sb-cue");
const group = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 2 });
const keep = (app: App) => app.button(/^Keep ‘/);
const boxOf = async (target: Locator) => (await target.boundingBox())!;

async function start(app: App, text = "100%") {
  await app.open();
  await app.page.evaluate(
    (text) => (document.documentElement.style.fontSize = text),
    text,
  );
  const builder = new BuilderScreen(app);
  await builder.open(2);
  return builder;
}

/** Browsers under test have no keyboard, so the visible part is told instead. */
const withKeyboard = (page: Page, keys: number) =>
  page.addInitScript((keys) => {
    const view = visualViewport!;
    const full = Object.getOwnPropertyDescriptor(
      VisualViewport.prototype,
      "height",
    )!;
    Object.defineProperty(view, "height", {
      get: () =>
        full.get!.call(view) -
        (document.activeElement?.matches("input") ? keys : 0),
    });
    for (const type of ["focusin", "focusout"])
      addEventListener(type, () => view.dispatchEvent(new Event("resize")));
  }, keys);

/** How far any result, the field or the days went, in every frame until asked. */
async function watchPlaces(page: Page) {
  const watch = await page.evaluateHandle(() => {
    const first = new Map<Element, DOMRect>();
    let most = 0;
    let frames = 0;
    let on = true;
    const look = () => {
      if (!on) return;
      frames++;
      for (const node of document.querySelectorAll(
        "main [data-item], main .sb-field, main .sb-days, main .sb-week",
      )) {
        const now = node.getBoundingClientRect();
        const was = first.get(node) ?? now;
        first.set(node, was);
        most = Math.max(
          most,
          Math.abs(now.y - was.y),
          Math.abs(now.height - was.height),
        );
      }
      requestAnimationFrame(look);
    };
    look();
    const stop = async () => {
      // Quick input can end within a few frames, so what follows is seen too.
      for (let left = 6; left > 0; left--)
        await new Promise(requestAnimationFrame);
      on = false;
      return { most, frames };
    };
    return { stop };
  });
  return () => watch.evaluate((watch) => watch.stop());
}

for (const { keys, ...viewport } of phones)
  for (const text of ["100%", "200%"])
    test.describe(`${viewport.width} px at ${text} text`, () => {
      test.use({ viewport });

      test("a remembered movement leads to its lift with the keyboard up", async ({
        app,
      }) => {
        const { page } = app;
        await withKeyboard(page, keys);
        const builder = await start(app, text);
        await builder.filter("Search").tap();
        await builder.search.pressSequentially("the one where I face the pad");
        await expect(names(page)).toHaveText([LIFT]);
        // From here on every letter keeps it.
        const place = (await boxOf(builder.row(LIFT))).y;
        for (const letter of REMEMBERED.slice(28)) {
          await builder.search.press(letter === " " ? "Space" : letter);
          await expect(names(page)).toHaveText([LIFT]);
          expect((await boxOf(builder.row(LIFT))).y).toBe(place);
        }
        await expect(builder.search).toHaveValue(REMEMBERED);
        await expect(builder.search).toBeFocused();
        await expect(cues(page)).toHaveText([CUE]);

        // The keyboard leaves room for either the whole name or all the facts.
        const roomy = text === "100%";
        // Nothing is chosen for anyone, and the words can still be kept.
        if (roomy) await expect(builder.week).toHaveText(/^View week\D*0 sets/);
        else await expect(builder.week).toBeHidden();
        await expect(builder.row(LIFT)).toHaveAttribute(
          "aria-pressed",
          "false",
        );
        await expect(keep(app)).toBeAttached();

        const end = viewport.height - keys;
        const bottom = async (target: Locator) => {
          const { y, height } = await boxOf(target);
          return y + height;
        };
        await expect
          .poll(() => bottom(roomy ? builder.week : builder.day(1)))
          .toBeLessThanOrEqual(end);
        // Before any scrolling the whole lift is in view, with what it looks
        // like. In the largest text on the small phone that waits for Enter.
        const days = (await boxOf(builder.day(1))).y;
        expect(await bottom(builder.row(LIFT))).toBeLessThanOrEqual(days);
        if (viewport.width > 320 || roomy)
          await expect(cues(page)).toBeInViewport({ ratio: 1 });
        else await expect(cues(page)).toBeHidden();
        await builder.pick([LIFT]);
        await expect(builder.search).toHaveValue(REMEMBERED);
        await expect(builder.search).toBeFocused();
        await builder.search.press("Enter");
        await expect(cues(page)).toBeVisible();
        await expect(builder.week).toHaveText(/^View week\D*3 sets/);
        await builder.tap(builder.toDay);
        await builder.expectLifts([LIFT]);
      });

      test("results and details can be read and hit", async ({ app }) => {
        const { page } = app;
        const builder = await start(app, text);
        await builder.find("lift my shoulders to my ears");
        await builder.search.press("Enter");
        await expect(names(page)).toHaveCount(4);
        await expect(cues(page)).toHaveCount(4);
        await expectAccess(page, "Search, described");

        await builder.find(LONG);
        await builder.pick([LONG]);
        await builder.search.press("Enter");
        await builder.tap(builder.toDay);
        await builder.tap(builder.toLifts);
        await expect(builder.row(LONG)).toContainText("In day");
        await expect(builder.row(LONG)).toHaveAccessibleDescription(
          cueOf("db-overhead-triceps-ext"),
        );
        await expectAccess(page, "Search, the longest result");

        // "In day" takes no room of its own, whatever wraps beside it.
        await builder.find("curl");
        await builder.pick(["Cable Curl"]);
        await builder.tap(builder.toDay);
        await builder.tap(builder.toLifts);
        const heights = () =>
          results(page).evaluateAll((rows) =>
            rows.map((row) => row.getBoundingClientRect().height),
          );
        await expect(builder.row("Cable Curl")).toContainText("In day");
        const inDay = await heights();
        await builder.tap(builder.day(2));
        await expect(builder.row("Cable Curl")).not.toContainText("In day");
        expect(await heights()).toEqual(inDay);
        await builder.tap(builder.day(1));
        await builder.find(LONG);
        const sheet = await builder.edit(LONG);
        const cue = sheet.getByText(cueOf("db-overhead-triceps-ext"), {
          exact: true,
        });
        if (viewport.height > 600)
          await expect(cue).toBeInViewport({ ratio: 1 });
        else await expect(cue).toBeHidden();
        await expectAccess(page, "Lift details");
      });
    });

for (const reducedMotion of ["reduce", "no-preference"] as const)
  for (const { width, height } of phones)
    test(`${width} px, motion ${reducedMotion}: quick picks among results move nothing`, async ({
      app,
    }) => {
      const { page } = app;
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion });
      const builder = await start(app);
      await builder.find("open my arms");
      const three = names(page);
      await expect(three).toHaveCount(3);
      const all = await three.allTextContents();
      const spots = await Promise.all(
        all.map(async (name) => {
          const { x, y, width } = await boxOf(builder.row(name));
          return [x + width / 2, y + 20] as const;
        }),
      );
      const stop = await watchPlaces(page);
      // Without a wait in between: each once, then the first four times more.
      for (const [x, y] of [...spots, ...Array(4).fill(spots[0])])
        await page.touchscreen.tap(x, y);
      for (const name of all)
        await expect(builder.row(name)).toHaveAttribute("aria-pressed", "true");
      await page.touchscreen.tap(...spots[1]);
      await expect(builder.row(all[1])).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      await expect(builder.week).toHaveText(/^View week\D*6 sets/);
      // Another day has the same results in the same places.
      await builder.tap(builder.day(2));
      await expect(builder.row(all[0])).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      const { most, frames } = await stop();
      expect(frames).toBeGreaterThan(5);
      expect(most).toBeLessThanOrEqual(1);
      await expect(builder.search).toHaveValue("open my arms");
      await expect(builder.search).toBeFocused();
      await expect(three).toHaveText(all);
    });

for (const { width, height } of phones)
  test(`${width} px: only results say what a lift looks like, and Browse keeps its place`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    const builder = await start(app);
    await expect(builder.row(UPPER[0])).toBeVisible();
    await expect(cues(page)).toHaveCount(0);
    const far = builder.row(LIFT);
    await builder.reach(far);
    const before = await boxOf(far);

    await builder.filter("Search").tap();
    await expect(cues(page)).toHaveCount(0);
    await builder.search.fill("curl");
    await expect(cues(page)).toHaveCount(await names(page).count());
    await builder.search.fill(REMEMBERED);
    await builder.pick([LIFT]);
    await app.button("Clear search").tap();
    await expect(cues(page)).toHaveCount(0);
    await app.button("Close search").tap();
    await expect(far).toHaveAttribute("aria-pressed", "true");
    const after = await boxOf(far);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
    expect(after.height).toBe(before.height);

    await builder.filter("Muscle").tap();
    await app.button("Rear delts").tap();
    await expect(far).toBeVisible();
    await expect(cues(page)).toHaveCount(0);

    // In lift details it hides no action that was in view without it.
    await builder.tap(builder.toDay);
    const sheet = await builder.edit(LIFT);
    await expect(
      sheet.getByRole("button", { name: "Remove", exact: true }),
    ).toBeInViewport({ ratio: 1 });
  });

for (const { width, height } of phones)
  test(`${width} px, offline: every result is where it was after a reload, also one that was picked`, async ({
    app,
    server,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    await app.open();
    await app.readyOffline();
    await server.stop();
    const builder = new BuilderScreen(app);
    await builder.open(2);
    await builder.find("cable");
    await builder.pick(["Cable Curl"]);
    await builder.search.press("Enter");
    const pane = page.locator("[data-pane]");
    const top = await pane.evaluate(async (pane) => {
      const moved = new Promise((done) =>
        pane.addEventListener("scroll", done, { once: true }),
      );
      pane.scrollTop = (pane.scrollHeight - pane.clientHeight) * 0.6;
      await moved;
      return pane.scrollTop;
    });
    expect(top).toBeGreaterThan(40);
    const places = () =>
      results(page).evaluateAll((rows) =>
        rows.map((row) => {
          const { top, height } = row.getBoundingClientRect();
          return { id: (row as HTMLElement).dataset.item, top, height };
        }),
      );
    const was = await places();
    await builder.kept();

    await app.reload();
    await expect(builder.search).toHaveValue("cable");
    // It was there before this visit, so it says so, in the same room.
    await expect(builder.row("Cable Curl")).toContainText("In day");
    await expect
      .poll(async () => {
        const now = await places();
        return Math.max(
          ...was.map(({ id, top, height }, i) =>
            now[i]?.id === id && now[i].height === height
              ? Math.abs(now[i].top - top)
              : Infinity,
          ),
        );
      })
      .toBeLessThanOrEqual(1);
  });

test("offline, a description comes back with its results after a reload", async ({
  app,
  server,
}) => {
  const { page } = app;
  await page.setViewportSize(phones[1]);
  await app.open();
  await app.readyOffline();
  await server.stop();
  const builder = new BuilderScreen(app);
  await builder.open(2);
  await builder.find("rise on my toes");
  await expect(names(page)).toHaveCount(4);
  await builder.pick(["Dumbbell Calf Raise"]);
  await builder.search.press("Enter");
  const last = names(page).last();
  await builder.reach(last);
  await builder.kept();
  const was = await boxOf(last);
  const text = await names(page).allTextContents();

  await app.reload();
  await expect(builder.search).toHaveValue("rise on my toes");
  await expect(builder.search).not.toBeFocused();
  await expect(names(page)).toHaveText(text);
  await expect
    .poll(async () => Math.abs((await boxOf(last)).y - was.y))
    .toBeLessThanOrEqual(1);
  // The pick was there before this visit, so a tap opens it now.
  await expect(builder.row("Dumbbell Calf Raise")).toContainText("In day");
  await builder.find(REMEMBERED);
  await builder.pick([LIFT]);
  await expect(builder.week).toHaveText(/^View week\D*6 sets/);
});

test("a described lift says why it is missing, and is allowed or left alone", async ({
  app,
}) => {
  const { page } = app;
  const plan: Plan = handPlan(
    { A: [["goblet-squat", 2]], B: [["push-up", 2]] },
    { excluded: ["db-reverse-fly"], days: 2 },
  );
  plan.profile.equipment = ["dumbbell", "bodyweight"];
  await app.open();
  await app.chooseBackup({
    name: "plan.json",
    content: exportData(fresh(plan, 1000)),
  });
  await expect(app.button("Start Day A")).toBeVisible();
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.open(2);

  await builder.find(REMEMBERED);
  await expect(group(page, "Known, not available")).toBeVisible();
  await expect(page.getByText("Needs machines")).toBeVisible();
  await expect(page.getByText(CUE)).toBeVisible();
  await expect(builder.row(LIFT)).toHaveCount(0);
  await expect(app.button("Change equipment")).toBeVisible();
  // It was only a guess, so what was typed can be kept all the same.
  await expect(group(page, "None of these?")).toBeVisible();
  await expect(keep(app)).toBeVisible();

  // A name that is known is no guess.
  await builder.search.fill(LIFT);
  await expect(page.getByText("Needs machines")).toBeVisible();
  await expect(keep(app)).toHaveCount(0);

  const fly = "Bent-Over Dumbbell Reverse Fly";
  await builder.search.fill("lean forward and open my arms");
  await expect(page.getByText("On your avoid list")).toBeVisible();
  await expect(builder.row(fly)).toHaveCount(0);
  await app.button(`Allow ${fly} again`).tap();
  await expect(builder.row(fly)).toHaveAttribute("aria-pressed", "false");
  await expect(builder.week).toHaveText(/^View week\D*0 sets/);
  await builder.pick([fly]);
  await expect(builder.week).toHaveText(/^View week\D*3 sets/);
});

test("what no lift fits is kept uncounted, until a description finds the lift", async ({
  app,
}) => {
  const { page } = app;
  const builder = await start(app);
  await builder.find("belt squat");
  await expect(group(page, "Not in the library")).toBeVisible();
  await expect(names(page)).toHaveCount(0);
  await expect(group(page, "None of these?")).toHaveCount(0);

  // A description that fits a lift does not take the other way out.
  await builder.search.fill("open my arms");
  await expect(names(page)).toHaveCount(3);
  await expect(group(page, "None of these?")).toBeVisible();
  await builder.tap(app.button(/^Keep ‘Open my arms’ in draft/));
  await expect(group(page, "In your draft")).toBeVisible();
  await expect(builder.week).toContainText("1 lift uncounted");
  await expect(builder.week).toHaveText(/^View week\D*0 sets/);
  await builder.search.press("Enter");

  await builder.tap(builder.toDay);
  await builder.tap(app.button(/^Open my arms/));
  const sheet = app.sheet("Open my arms");
  const find = sheet.getByRole("searchbox", { name: "Search the library" });
  await expect(sheet.locator(".be-cue")).toHaveCount(0);
  await find.fill(REMEMBERED);
  await expect(sheet.locator(".be-row b")).toHaveText([LIFT]);
  await expect(sheet.locator(".be-cue")).toHaveText([CUE]);
  await expect(builder.week).toContainText("1 lift uncounted");
  await sheet.getByRole("button", { name: new RegExp(`^${LIFT}`) }).tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await builder.expectLifts([LIFT]);
  await expect(builder.week).toHaveText("View week 3 sets");
});
