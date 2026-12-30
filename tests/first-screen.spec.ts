import { expect, type Page } from "@playwright/test";
import { test as withAccounts } from "./support/accounts";
import { App } from "./support/app";
import { BuilderScreen, UPPER } from "./support/builder";
import { expectAccess } from "./support/builder-access";
import {
  admin,
  inviteFrom,
  person,
  softPasskeys,
} from "./support/soft-passkeys";
import { test } from "./support/test";

/**
 * The first thing a person without a plan is asked: whether Formline suggests
 * one or they build their own. Both are there to see at once, on any phone and
 * however they came in.
 */
const PHONE = { width: 390, height: 844 };
const SMALL = { width: 320, height: 568 };
const phones = [PHONE, SMALL];

const ways = (app: App) => ({
  suggest: app.button("Suggest a plan"),
  own: app.button("Build my own split"),
  restore: app.button("Restore a backup"),
});
const sizes = (app: App) =>
  Promise.all(
    [ways(app).suggest, ways(app).own].map(async (way) => {
      const { x, width, height } = (await way.boundingBox())!;
      return { x, width, height };
    }),
  );

/** Everything on it is in view, with nothing to scroll. */
async function expectAtOnce(app: App) {
  await expect(app.setup.asks).toBeInViewport({ ratio: 1 });
  for (const way of Object.values(ways(app))) {
    await expect(way).toBeInViewport({ ratio: 1 });
    await expect(way).toBeEnabled();
    expect((await way.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  const hidden = await app.page
    .locator(".fs-scroll")
    .evaluate((pane) => pane.scrollHeight - pane.clientHeight);
  expect(hidden).toBeLessThanOrEqual(0);
  // As large as each other, so neither is a footnote to the other.
  const [suggest, own] = await sizes(app);
  expect(own.x).toBe(suggest.x);
  expect(own.width).toBe(suggest.width);
  expect(own.height).toBe(suggest.height);
}

const large = (page: Page) =>
  page.evaluate(async () => {
    document.documentElement.style.fontSize = "200%";
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });
/** Drops what phones before Safari 16 and Chrome 105 do not know. */
const withoutContainers = (page: Page) =>
  page.context().route("**/*.css", async (route) => {
    const response = await route.fetch();
    const css = (await response.text())
      .replace(/@container\b/g, "@x-container")
      .replace(/\bcontainer(-type)?:/g, "x-container$1:")
      .replace(/(\d)cq(i|b|w|h)\b/g, "$1xq$2");
    await route.fulfill({ response, body: css });
  });

for (const viewport of phones)
  test.describe(`${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("a new phone shows both ways to a plan without scrolling", async ({
      app,
    }) => {
      await app.open();
      await expectAtOnce(app);
      await expectAccess(app.page);
    });

    test("so does the installed app, between the notch and the home bar", async ({
      app,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "only Chrome sets the insets");
      const session = await app.page.context().newCDPSession(app.page);
      await session.send("Emulation.setSafeAreaInsetsOverride", {
        insets: { top: 47, topMax: 47, bottom: 34, bottomMax: 34 },
      });
      await app.open();
      await expectAtOnce(app);
      const { y, height } = (await ways(app).restore.boundingBox())!;
      expect(y + height).toBeLessThanOrEqual(viewport.height - 34);
      expect((await app.setup.asks.boundingBox())!.y).toBeGreaterThan(47);
    });

    test("a draft can be resumed or started over from the same place", async ({
      app,
    }) => {
      const builder = new BuilderScreen(app);
      await app.open();
      const before = (await sizes(app))[1];
      await builder.open(4);
      await builder.pick(UPPER.slice(0, 1));
      await builder.kept();
      await builder.back.click();
      const resume = app.button("Resume split · 1 of 4 days");
      for (const again of [false, true]) {
        if (again) await app.reload();
        await expect(app.setup.asks).toBeVisible();
        for (const way of [
          resume,
          app.button("Start over"),
          ways(app).suggest,
          ways(app).restore,
        ])
          await expect(way).toBeInViewport({ ratio: 1 });
        await expect(ways(app).own).toHaveCount(0);
        expect((await resume.boundingBox())!.x).toBe(before.x);
      }
      await expectAccess(app.page);
      await resume.tap();
      await expect(builder.day(1)).toHaveAccessibleName(/, 1 exercise/);
    });

    for (const old of [false, true])
      test(`text at 200% is whole ${old ? "without" : "with"} container queries`, async ({
        app,
      }) => {
        const { page } = app;
        if (old) await withoutContainers(page);
        const builder = new BuilderScreen(app);
        await app.open();
        await large(page);
        await expectAccess(page);
        await builder.open(4);
        await builder.pick(UPPER.slice(0, 1));
        await builder.kept();
        await builder.back.click();
        await expect(app.button(/^Resume split/)).toBeVisible();
        await expectAccess(page);
        // The first step, with its way back beside how far along it is.
        await app.setup.suggest();
        await expectAccess(page);
      });
  });

test("each way is a button with a name and what it does", async ({ app }) => {
  const { page } = app;
  await app.open();
  const { suggest, own, restore } = ways(app);
  await expect(suggest).toHaveAccessibleDescription(
    "Formline picks lifts for your goal.",
  );
  await expect(own).toHaveAccessibleDescription(
    "Choose your days and lifts yourself.",
  );
  // In the order they are read, each with a ring.
  await page.locator("body").press("Tab");
  for (const way of [suggest, own, restore]) {
    await expect(way).toBeFocused();
    expect(
      await way.evaluate((node) => getComputedStyle(node).outlineStyle),
    ).toBe("solid");
    if (way !== restore) await page.keyboard.press("Tab");
  }
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(app.sheet("How many days?")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(own).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await expect(app.heading("Choose your goal")).toBeFocused();
});

test("a finger on a way shades it and moves nothing", async ({ app }) => {
  const { page } = app;
  await app.open();
  const { own } = ways(app);
  const box = (await own.boundingBox())!;
  await own.dispatchEvent("pointerdown", {
    isPrimary: true,
    pointerType: "touch",
    clientX: box.x + 20,
    clientY: box.y + 20,
  });
  await expect(own).toHaveAttribute("data-pressed");
  expect(await own.boundingBox()).toEqual(box);
  await page.evaluate(() =>
    window.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true })),
  );
});

test("Back and Forward lead through the question, and it loses nothing", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  const { own } = ways(app);

  // Out of the builder's first sheet, to exactly this screen.
  const layer = () => page.evaluate(() => history.state.formline.layer);
  await own.tap();
  await expect(app.sheet("How many days?")).toBeVisible();
  await expect.poll(layer).toBe(1);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(setup.asks).toBeVisible();
  await expect.poll(layer).toBe(0);

  await setup.suggest();
  await expect(page.getByText("Step 1 of 4")).toBeVisible();
  await expect(own).toHaveCount(0);
  await setup.choose("Goal", "Maintain");
  await setup.next("Set muscle priorities");
  await expect.poll(layer).toBe(2);
  await page.goBack();
  await expect(app.heading("Choose your goal")).toBeVisible();
  await page.goBack();
  await expect(setup.asks).toBeVisible();
  await page.goForward();
  await expect(app.heading("Choose your goal")).toBeVisible();
  const maintain = page.getByRole("radio", { name: /^Maintain/ });
  await expect(maintain).toBeChecked();

  // The same with the app's own Back, and after a look at the builder.
  await app.button("Back").click();
  await expect(setup.asks).toBeFocused();
  await expect.poll(layer).toBe(0);
  await own.tap();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await app.reload();
  await expect(setup.asks).toBeVisible();
  await setup.suggest();
  await expect(maintain).toBeChecked();
  await app.reload();
  await expect(app.heading("Choose your goal")).toBeVisible();
  await expect(maintain).toBeChecked();
  await expect.poll(layer).toBe(1);
  await page.goBack();
  await expect(setup.asks).toBeVisible();
});

test("a second tap on the same spot chooses no goal and no days", async ({
  app,
}) => {
  const { page } = app;
  await app.open();
  const at = async (name: "suggest" | "own") => {
    const { x, y, width, height } = (await ways(app)[name].boundingBox())!;
    return [x + width / 2, y + height / 2] as const;
  };
  const suggest = await at("suggest");
  await page.touchscreen.tap(...suggest);
  await page.touchscreen.tap(...suggest);
  await expect(app.heading("Choose your goal")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Balanced/ })).toBeChecked();
  await app.button("Back").click();
  await expect(app.setup.asks).toBeVisible();
  await expect(page.locator(".ui-tapped")).toHaveCount(0);
  const own = await at("own");
  await page.touchscreen.tap(...own);
  await page.touchscreen.tap(...own);
  await expect(app.sheet("How many days?")).toBeVisible();
});

test("someone who was choosing a goal when the app was updated is asked too", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.choose("Goal", "Maintain");
  // As version 0.9.0 keeps it, where the goals came first.
  await page.evaluate(() => {
    const kept = JSON.parse(sessionStorage.getItem("formline.setup")!);
    kept.choices.trail = { stops: [{ kind: "goals", step: 0 }], cursor: 0 };
    sessionStorage.setItem("formline.setup", JSON.stringify(kept));
  });
  await page.goto("about:blank");
  await app.open();
  await expectAtOnce(app);
  await setup.suggest();
  await expect(page.getByRole("radio", { name: /^Maintain/ })).toBeChecked();
});

test("another plan goes straight to its goal, as New plan has asked", async ({
  app,
}) => {
  await app.setup.shortPlan(1);
  await app.tab("Plan");
  await app.button("New plan").click();
  await app
    .sheet("Build a new plan?")
    .getByRole("button", { name: "Build a new plan" })
    .click();
  await expect(app.heading("Choose your goal")).toBeVisible();
  await expect(app.button("Back")).toHaveCount(0);
  await expect(app.button("Build my own")).toBeVisible();
});

withAccounts.describe("with accounts", () => {
  for (const viewport of phones) {
    const size = `${viewport.width} × ${viewport.height}`;

    withAccounts(
      `an invited person sees both ways first, at ${size}`,
      async ({ site, page }) => {
        await page.setViewportSize(viewport);
        const asha = await admin(site);
        await softPasskeys(page, person(site).authenticator);
        const app = new App(page, site.url);
        await page.goto(await inviteFrom(asha));
        await page.getByRole("textbox", { name: "Your name" }).fill("Bob");
        await app.button("Create passkey and join").click();
        // A phone is told about the Home Screen first.
        const guide = app.button("Continue in the browser");
        await expect(guide.or(app.setup.asks)).toBeVisible({ timeout: 20_000 });
        if (await guide.isVisible()) await guide.click();
        await expectAtOnce(app);
      },
    );

    withAccounts(
      `“Not now” to the Home Screen leads to both ways, at ${size}`,
      async ({ site, browser, contextOptions }) => {
        const asha = await admin(site);
        const context = await browser.newContext({
          ...contextOptions,
          viewport,
          userAgent:
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
        });
        const page = await context.newPage();
        await softPasskeys(page, person(site).authenticator);
        const app = new App(page, site.url);
        await page.goto(await inviteFrom(asha));
        await page.getByRole("textbox", { name: "Your name" }).fill("Cleo");
        await app.button("Create passkey and join").click();
        await app.button("Not now").click({ timeout: 20_000 });
        await expectAtOnce(app);
        await context.close();
      },
    );

    withAccounts(
      `someone who goes on without an account sees both ways, at ${size}`,
      async ({ site, page }) => {
        await page.setViewportSize(viewport);
        site.fault = ({ url }) =>
          url === "/healthz" ? { status: 503 } : undefined;
        const app = new App(page, site.url);
        await page.goto(`${site.url}#/signin`);
        await app.button("Open Formline").click();
        await expectAtOnce(app);
      },
    );
  }

  withAccounts(
    "a new account sees both ways first",
    async ({ site, device, browserName }) => {
      withAccounts.skip(browserName !== "chromium", "needs Chrome’s passkeys");
      const asha = await device();
      await asha.join(site.firstLink, "Asha");
      await expectAtOnce(asha);
      const ann = await device();
      await ann.open();
      await ann.signUp("Ann");
      await expectAtOnce(ann);
    },
  );
});
