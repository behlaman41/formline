import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { build } from "vite";
import { App } from "./support/app";
import { root } from "./support/build";
import type { Server } from "./support/server";
import { expect, test } from "./support/test";

/** A distinguishable second build of the full app, with a new JS hash. */
let second: string;
test.beforeAll(async () => {
  second = await mkdtemp(join(tmpdir(), "formline-update-"));
  await build({
    root,
    logLevel: "error",
    build: { outDir: second, emptyOutDir: true },
    define: {
      "import.meta.env.PROD": "true",
      "process.env.NODE_ENV": '"production"',
    },
    plugins: [
      {
        name: "release-marker",
        enforce: "pre",
        transform(code, id) {
          if (id.endsWith("/src/main.tsx"))
            return (
              code + '\ndocument.documentElement.dataset.release = "second";'
            );
        },
      },
    ],
  });
});
test.afterAll(() => rm(second, { force: true, recursive: true }));

const notice = (app: App) =>
  app.page.getByRole("complementary", { name: "App update" });
const press = (app: App, name: string) =>
  notice(app).getByRole("button", { name, exact: true }).click();

async function expectRelease(app: App, release: "first" | "second") {
  const html = app.page.locator("html");
  if (release === "second")
    await expect(html).toHaveAttribute("data-release", "second");
  else await expect(html).not.toHaveAttribute("data-release", "second");
}

/** Deploys the second build and waits until this device has all of it. */
async function download({ page }: App, server: Server) {
  await server.stop();
  await server.start(second);
  const complete = () =>
    page.evaluate(async () => {
      const names = await caches.keys();
      const marks = names.map((cacheName) =>
        caches.match("/?formline-complete", { cacheName }),
      );
      return (await Promise.all(marks)).filter(Boolean).length;
    });
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  // The page can reload itself as soon as the download is complete.
  await expect.poll(() => complete().catch(() => 0)).toBe(2);
}

/** Puts the app in the background, or brings it back. */
const show = (page: Page, visible: boolean) =>
  page.evaluate(
    (state) => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: state,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    },
    visible ? "visible" : "hidden",
  );
async function comeBack(page: Page) {
  await show(page, false);
  await show(page, true);
}

/** Long enough for an automatic reload that should not happen. */
async function expectNoReload(app: App, work: () => Promise<void>) {
  let loads = 0;
  const count = () => void loads++;
  app.page.on("load", count);
  await work();
  await app.page.waitForTimeout(2_500);
  app.page.off("load", count);
  expect(loads).toBe(0);
  await expectRelease(app, "first");
}

test("an updated app reopens an active workout offline", async ({
  app,
  context,
  server,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.readyOffline();
  await app.start(day.name);
  await app.workout.log(1, { kg: "62.5", reps: "10", rir: "2" });
  await app.saved();
  await download(app, server);
  await expect(app.toast("Fixes ready. Sets kept.")).toBeVisible();
  await expectRelease(app, "first");
  await server.stop();
  await app.page.close();
  const next = new App(await context.newPage(), server.url);
  await next.open();
  await expectRelease(next, "second");
  await expect(next.workout.set(1)).toHaveAccessibleName(/62\.5 kg × 10/);
  await next.workout.log(2, { reps: "9", rir: "2" });
  await next.reload();
  await expect(next.workout.set(2)).toHaveAccessibleName(/62\.5 kg × 9/);
});

test("a workout is never reloaded, and resumes after Update now", async ({
  app,
  server,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.readyOffline();
  await app.page.clock.install();
  await app.start(day.name);
  await app.workout.log(1, { kg: "62.5", reps: "10", rir: "2" });
  await download(app, server);
  await expect(notice(app)).toBeVisible();
  await expectNoReload(app, async () => {
    await app.page.clock.fastForward(5 * 60_000);
    await comeBack(app.page);
  });
  await expect(notice(app)).toBeVisible();

  // The same goes for a workout left open behind another screen.
  await app.button(/^Today, workout/).click();
  await expectNoReload(app, () => comeBack(app.page));
  await app.button("Resume workout").click();

  // It says that this is safe, on one line.
  await expect(notice(app)).toContainText("Fixes ready. Sets kept.");
  const text = notice(app).getByRole("status");
  expect(
    await text.evaluate(
      (node) =>
        node.getBoundingClientRect().height /
        parseFloat(getComputedStyle(node).lineHeight),
    ),
  ).toBeLessThan(1.5);

  // Later lasts until the next return.
  await press(app, "Later");
  await expect(notice(app)).toBeHidden();
  await app.page.clock.fastForward(5 * 60_000);
  await expect(notice(app)).toBeHidden();
  await comeBack(app.page);
  await expect(notice(app)).toBeVisible();

  await app.workout.fill({ kg: "65", reps: "9" });
  await server.stop();
  await press(app, "Update now");
  await expectRelease(app, "second");
  await expect(app.workout.set(1)).toHaveAccessibleName(/62\.5 kg × 10/);
  await expect(app.workout.weight).toHaveValue("65");
  await expect(app.workout.reps).toHaveValue("9");
  await expect(notice(app)).toBeHidden();
});

test("put off in a workout, the update is offered again when that is done", async ({
  app,
  server,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.readyOffline();
  await app.start(day.name);
  await download(app, server);
  await press(app, "Later");
  for (const lift of day.lifts)
    for (let n = 1; n <= lift.sets; n++)
      await app.workout.log(n, { kg: "60", reps: "10", rir: "2" });
  await expect(notice(app)).toBeHidden();
  await app.workout.finish();
  await expect(app.workout.summary(day.name)).toBeVisible();
  // Nothing is at stake here, so it comes back, and still only as an offer.
  await expect(notice(app)).toContainText("An update with fixes.");
  await expectNoReload(app, async () => {});
  // Later here is the last word until the next return.
  await press(app, "Later");
  await app.button("Done").click();
  await expect(app.button(/^Start /)).toBeVisible();
  await expectNoReload(app, async () => {});
  await expect(notice(app)).toBeHidden();
});

test("coming back to a resting screen opens the update there", async ({
  app,
  server,
}) => {
  await app.setup.shortPlan(1);
  await app.readyOffline();
  await app.tab("History");
  // It finishes while the app is in the background.
  await show(app.page, false);
  await expectNoReload(app, () => download(app, server));
  await expect(notice(app)).toBeHidden();
  await show(app.page, true);
  await expectRelease(app, "second");
  await expect(app.page).toHaveURL(/#\/history$/);
  await expect(app.heading("History")).toBeVisible();
  await expect(notice(app)).toBeHidden();
});

for (const [name, wait] of [
  ["left on screen", (page: Page) => page.clock.fastForward(15 * 60_000)],
  [
    "that comes back after some minutes",
    async (page: Page) => {
      await show(page, false);
      await page.clock.fastForward(4 * 60_000);
      await show(page, true);
    },
  ],
] as const)
  test(`an app ${name} updates without anyone asking`, async ({
    app,
    server,
  }) => {
    await app.page.clock.install();
    await app.setup.shortPlan(1);
    await app.readyOffline();
    await server.stop();
    await server.start(second);
    await wait(app.page);
    // If the download takes longer than an arrival, the idle minute applies.
    await expect(async () => {
      await app.page.clock.fastForward(61_000);
      await expectRelease(app, "second");
    }).toPass({ timeout: 20_000 });
    await expect(app.button(/^Start /)).toBeVisible();
  });

test("an idle resting screen opens the update, a sheet does not", async ({
  app,
  server,
}) => {
  await app.setup.shortPlan(1);
  await app.readyOffline();
  await app.page.clock.install();
  await app.tab("Plan");
  await download(app, server);
  await expect(notice(app)).toBeVisible();
  await app
    .button(/^Swap /)
    .first()
    .click();
  await expectNoReload(app, () => app.page.clock.fastForward(5 * 60_000));
  await app.button("Close").click();
  await app.page.clock.fastForward(30_000);
  await expectRelease(app, "first");
  await app.page.clock.fastForward(31_000);
  await expectRelease(app, "second");
  await expect(app.page).toHaveURL(/#\/plan$/);
});

test("setup is not reloaded, and Update now says what it clears", async ({
  app,
  server,
}) => {
  await app.open();
  await app.readyOffline();
  await app.setup.suggest();
  await app.setup.next("Set muscle priorities");
  await download(app, server);
  await expect(notice(app)).toBeVisible();
  await expectNoReload(app, () => comeBack(app.page));
  await press(app, "Update now");
  const question = app.sheet("Update now?");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(
    app.heading(/^(Muscle priorities|Choose your focus)/),
  ).toBeVisible();
  await press(app, "Update now");
  await question.getByRole("button", { name: "Update now" }).click();
  await expectRelease(app, "second");
});

test("a second window keeps both on their version, and is named", async ({
  app,
  context,
  server,
}) => {
  await app.setup.shortPlan(1);
  await app.readyOffline();
  const other = new App(await context.newPage(), server.url);
  await other.open();
  await expect(other.button(/^Start /)).toBeVisible();
  let loads = 0;
  for (const { page } of [app, other]) page.on("load", () => void loads++);
  await download(app, server);
  for (let i = 0; i < 3; i++) {
    for (const { page } of [app, other]) await comeBack(page);
    await app.page.waitForTimeout(1_500);
  }
  expect(loads).toBe(0);
  await expectRelease(app, "first");
  await expectRelease(other, "first");

  const reason = /open in another window or tab\. Close it to update/;
  await expect(notice(app)).toContainText(reason);
  // Closing the other window is the way, so no button stands out.
  await expect(notice(app).locator(".ac-notice-go")).toHaveCount(0);
  await press(app, "Try again");
  await expect(notice(app)).toContainText(reason);
  expect(loads).toBe(0);
  await expectRelease(app, "first");
  await other.page.close();
  await press(app, "Try again");
  await expectRelease(app, "second");
});

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [1024, 768],
] as const)
  test(`the notice covers nothing at ${width} × ${height}`, async ({
    app,
    server,
  }, info) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    const [day] = await app.setup.shortPlan(1);
    await app.readyOffline();
    await download(app, server);
    const check = async (name: string) => {
      const bar = (await notice(app).boundingBox())!;
      expect(bar.y).toBe(0);
      expect(bar.x + bar.width).toBeLessThanOrEqual(width);
      expect(bar.height).toBeLessThan(64);
      for (const button of await notice(app).getByRole("button").all()) {
        const box = (await button.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({ path: info.outputPath(`${name}.png`) });
      return bar.y + bar.height;
    };
    await expect(notice(app)).toBeVisible();
    await check("today");
    await expect(app.button(`Start ${day.name}`)).toBeInViewport({ ratio: 1 });

    await app.start(day.name);
    await app.workout.log(1, { kg: "60", reps: "8", rir: "2" });
    const bottom = await check("workout");
    const nav = (await page.locator(".wk-nav").boundingBox())!;
    expect(nav.y).toBeGreaterThanOrEqual(bottom);
    await expect(page.getByRole("timer")).toBeInViewport({ ratio: 1 });
    if (width < 840)
      await expect(app.button("Log set 2")).toBeInViewport({ ratio: 1 });
  });

/** Notes every animation in the notice that script starts, from before it is there. */
const watchMotion = (page: Page) =>
  page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { noticeMotion: seen });
    const { animate } = Element.prototype;
    Element.prototype.animate = function (frames, options) {
      const animation = animate.call(this, frames, options);
      if (this.closest(".ac-notice")) {
        const { duration, iterations } = animation.effect!.getTiming();
        const name =
          this instanceof SVGElement ? "arrows" : this.classList.item(0);
        seen.push(`${name} ${duration} × ${iterations}`);
      }
      return animation;
    };
  });
const motion = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { noticeMotion: string[] }).noticeMotion,
  );
const slide = "ac-notice 280 × 1";
const light = ["ac-notice-light 1300 × 1", "arrows 1300 × 1"];

test("the offer looks like an update, and moves nothing in reduced motion", async ({
  app,
  server,
}) => {
  await watchMotion(app.page);
  await app.setup.shortPlan(1);
  await app.readyOffline();
  await download(app, server);
  await expect(notice(app)).toBeVisible();
  // A mark and a solid button, so it never rests on the tint alone.
  await expect(notice(app)).toHaveAttribute("data-tone", "update");
  await expect(notice(app).locator(".ac-notice-copy > svg")).toBeVisible();
  const fill = (name: string) =>
    notice(app)
      .getByRole("button", { name, exact: true })
      .evaluate((node) => getComputedStyle(node, "::before").backgroundColor);
  expect(await fill("Update now")).toBe("rgb(58, 84, 68)");
  await expect(
    notice(app).getByRole("button", { name: "Update now", exact: true }),
  ).toHaveCSS("color", "rgb(255, 255, 255)");
  expect(await fill("Later")).toBe("rgba(0, 0, 0, 0)");
  expect(await motion(app.page)).toEqual([]);
  await expect(notice(app).locator(".ac-notice-light")).toHaveCSS(
    "opacity",
    "0",
  );
  await press(app, "Later");
  await expect(notice(app)).toBeHidden();
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the offer arrives once, and again only after Later", async ({
    app,
    server,
  }) => {
    const { page } = app;
    await watchMotion(page);
    const [day] = await app.setup.shortPlan(1);
    await app.readyOffline();
    await app.start(day.name);
    await download(app, server);
    await expect(notice(app)).toBeVisible();
    await expect.poll(() => motion(page)).toEqual([slide, ...light]);
    // It ends, and other screens do not start it again.
    const moving = () =>
      notice(app).evaluate(
        (node) => node.getAnimations({ subtree: true }).length,
      );
    await expect.poll(moving).toBe(0);
    await app.button(/^Today, workout/).click();
    await app.tab("Plan");
    await comeBack(page);
    await page.waitForTimeout(1_200);
    expect(await motion(page)).toHaveLength(3);

    await press(app, "Later");
    await expect(notice(app)).toBeHidden();
    await comeBack(page);
    await expect(notice(app)).toBeVisible();
    await expect
      .poll(() => motion(page))
      .toEqual([slide, ...light, slide, ...light]);
  });

  test("the offer waits for a sheet to close", async ({ app, server }) => {
    const { page } = app;
    await watchMotion(page);
    const [day] = await app.setup.shortPlan(1);
    await app.readyOffline();
    await app.start(day.name);
    await app.workout.log(1, { kg: "60", reps: "8", rir: "2" });
    await app.button("Finish").click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await download(app, server);
    // Longer than it takes to look for one.
    await page.waitForTimeout(2_500);
    await expect(page.locator(".ac-notice.is-update")).toHaveCount(0);
    expect(await motion(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect.poll(() => motion(page)).toEqual([slide, ...light]);
  });

  test("“Sets kept” is never said above a question about deleting sets", async ({
    app,
    server,
  }) => {
    const [day] = await app.setup.shortPlan(1);
    await app.readyOffline();
    await app.start(day.name);
    await app.workout.log(1, { kg: "60", reps: "8", rir: "2" });
    await app.page.goBack();
    await app.button("Discard workout").click();
    const question = app.sheet("Discard this workout?");
    await expect(question).toBeVisible();
    await download(app, server);
    await app.page.waitForTimeout(2_500);
    await expect(question).toContainText("will be deleted");
    await expect(app.page.getByText("Sets kept")).toHaveCount(0);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(notice(app)).toContainText("Fixes ready. Sets kept.");
    // Once there, it stays where it is under the next question.
    await app.button("Discard workout").click();
    await expect(notice(app)).toBeVisible();
  });

  test("what someone reads stays put when the offer arrives", async ({
    app,
    server,
  }) => {
    const { page } = app;
    await app.setup.shortPlan(1);
    // Short enough that Settings has something to scroll.
    await page.setViewportSize({ width: 320, height: 400 });
    await app.readyOffline();
    await app.tab("Settings");
    await expect(app.button("Export backup")).toBeVisible();
    const pane = page.locator(".fl-scroll");
    await pane.evaluate((node) => {
      node.scrollTop = (node.scrollHeight - node.clientHeight) / 2;
    });
    const place = () =>
      app
        .button("Export backup")
        .evaluate((node) => node.getBoundingClientRect().y);
    expect(await pane.evaluate((node) => node.scrollTop)).toBeGreaterThan(60);
    const before = await place();
    await download(app, server);
    await expect(notice(app)).toBeVisible();
    await expect
      .poll(async () => Math.abs((await place()) - before))
      .toBeLessThanOrEqual(1);
  });
});

test("large text gives the words and both buttons their room at 320", async ({
  app,
  server,
}) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  await app.setup.shortPlan(1);
  await app.readyOffline();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await download(app, server);
  await expect(notice(app)).toBeVisible();
  const words = notice(app).getByRole("status");
  const text = await words.evaluate((node) => ({
    lines: node.clientHeight / parseFloat(getComputedStyle(node).lineHeight),
    cut: node.scrollWidth - node.clientWidth,
  }));
  expect(text.lines).toBeLessThan(2.1);
  expect(text.cut).toBeLessThanOrEqual(0);
  for (const name of ["Later", "Update now"]) {
    const button = notice(app).getByRole("button", { name, exact: true });
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(
      await button.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(0);
  }
});
