// Opening logo motion, entry continuity, onboarding choreography, reduced motion,
// tap-during-opening, and post-settle stability across Chrome and WebKit.
import { expect, type Page } from "@playwright/test";
import { type AccountServer, test as withAccounts } from "./support/accounts";
import { App } from "./support/app";
import {
  admin,
  inviteFrom,
  person,
  softPasskeys,
} from "./support/soft-passkeys";
import { test as withoutAccounts } from "./support/test";

const openSignUps = (site: AccountServer) => {
  site.fault = ({ url }) =>
    url === "/healthz"
      ? { status: 200, body: { status: "ok", degraded: [], signUp: "open" } }
      : undefined;
};

/** Reads all running non-infinite animations that animate a spatial property. */
async function runningSpatialAnimations(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const anim of document.getAnimations()) {
      if (anim.playState !== "running") continue;
      const timing = anim.effect?.getComputedTiming?.();
      if (!timing || timing.iterations === Infinity) continue;
      const duration = Number(timing.duration ?? 0);
      if (duration <= 1) continue;
      const frames = (anim.effect as KeyframeEffect)?.getKeyframes?.() ?? [];
      const spatial = frames.some((f) =>
        ["transform", "translate", "scale", "rotate", "strokeDashoffset"].some(
          (p) =>
            f[p] !== undefined &&
            !/^(none|0px|0|matrix\(1, 0, 0, 1, 0, 0\)|1)$/.test(String(f[p])),
        ),
      );
      if (spatial) {
        const el = (anim.effect as KeyframeEffect)?.target as Element | null;
        out.push(
          `${el?.className?.toString() || el?.tagName || "unknown"}:${duration}`,
        );
      }
    }
    return out;
  });
}

interface Moved {
  /** The class of what moved. */
  on: string;
  /** The name of a CSS animation, or "script". */
  by: string;
  /** Where a script's animation starts. */
  from: string;
  /** The heading on screen at that moment. */
  screen: string;
  /** How long a script's animation ran, once it is over. */
  lasted?: number;
}
/** Notes everything that starts to move, from the next load on. */
const recordMotion = (page: Page) =>
  page.addInitScript(() => {
    const moved: Moved[] = [];
    Object.assign(window, { moved });
    const note = (node: Element, by: string, from: string) => {
      const one: Moved = {
        on: node.getAttribute("class") ?? node.tagName,
        by,
        from,
        screen: document.querySelector("h1")?.textContent?.trim() ?? "",
      };
      moved.push(one);
      return one;
    };
    document.addEventListener(
      "animationstart",
      (event) => void note(event.target as Element, event.animationName, ""),
      true,
    );
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const [first] = Array.isArray(frames) ? frames : [];
      const one = note(this, "script", String(first?.transform ?? "none"));
      const animation = animate.call(this, frames, options);
      const start = performance.now();
      const over = () => (one.lasted = performance.now() - start);
      animation.addEventListener("finish", over);
      animation.addEventListener("cancel", over);
      return animation;
    };
  });
/** What moved since the last time this was asked. */
const motion = (page: Page) =>
  page.evaluate(() => {
    const moved = Reflect.get(window, "moved") as Moved[];
    return moved.splice(0);
  });
/** The same, without forgetting it. */
const seen = (page: Page) =>
  page.evaluate(() => Reflect.get(window, "moved") as Moved[]);
const openings = (moved: Moved[]) =>
  moved.filter(({ by }) => by === "ac-draw-stem").map(({ screen }) => screen);
/** A setup screen as a whole, a row of a plan, or its progress bar. */
const ofSetup = (moved: Moved[]) =>
  moved.filter(
    ({ on, by }) =>
      /fs-(column|step-body|session-row|intro|block)/.test(on) ||
      by === "fs-progress-in",
  );

const progress = (moved: Moved[]) =>
  moved.filter(({ by }) => by === "fs-progress-in").length;

/**
 * Stops everything that moves at one moment of its time, in the first frame
 * that shows `selector`. A tap then meets a screen that is still arriving,
 * however slow this machine is.
 */
const holdAt = (page: Page, selector: string, ms: number) =>
  page.evaluate(
    ([selector, ms]) => {
      Object.assign(window, { held: false });
      const look = () => {
        if (!document.querySelector(selector))
          return void requestAnimationFrame(look);
        for (const animation of document.getAnimations()) {
          if (animation.effect?.getComputedTiming().endTime === Infinity)
            continue;
          animation.pause();
          animation.currentTime = ms;
        }
        Object.assign(window, { held: true });
      };
      requestAnimationFrame(look);
    },
    [selector, ms] as const,
  );
const held = (page: Page) =>
  page.waitForFunction(() => Reflect.get(window, "held") === true);

/** Where everything is that can be tapped inside `selector`. */
const targets = (page: Page, selector: string) =>
  page
    .locator(`${selector} :is(button, a, summary, input)`)
    .evaluateAll((nodes) =>
      nodes
        .map((node) => node.getBoundingClientRect())
        .map(({ x, y, width, height }) =>
          [x, y, width, height].map((n) => Math.round(n * 10) / 10),
        ),
    );

/** To the last question of a new setup. */
async function questions(app: App) {
  await app.setup.suggest();
  await app.setup.next("Set muscle priorities");
  await app.setup.next("Plan your time");
  await app.setup.next("Equipment and effort");
}

withAccounts(
  "opening plays once per fresh open, ends in place, and does not shift afterwards",
  async ({ site, page }) => {
    openSignUps(site);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });

    // Record whether .is-opening appeared on first mount and track any layout shifts.
    await page.addInitScript(() => {
      const state = {
        sawOpening: false,
        sawLogoDraw: false,
        clsAfterSettle: 0,
        watchingCls: false,
      };
      Object.assign(window, { __welcomeProbe: state });
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & {
              value?: number;
              hadRecentInput?: boolean;
            };
            if (state.watchingCls && !shift.hadRecentInput) {
              state.clsAfterSettle += shift.value ?? 0;
            }
          }
        }).observe({ type: "layout-shift", buffered: false });
      } catch {
        // WebKit has no layout-shift observer.
      }
      const scan = () => {
        const enter = document.querySelector("main.ac-enter");
        if (enter?.classList.contains("is-opening")) {
          state.sawOpening = true;
          if (
            enter.querySelector(".ac-brand-stem") &&
            enter.querySelector(".ac-brand-bar")
          ) {
            state.sawLogoDraw = true;
          }
        }
        requestAnimationFrame(scan);
      };
      requestAnimationFrame(scan);
    });

    const app = new App(page, site.url);
    await app.open();
    await expect(app.heading("Plan and log your workouts")).toBeVisible();

    const during = await page.evaluate(() => {
      const probe = Reflect.get(window, "__welcomeProbe") as {
        sawOpening: boolean;
        sawLogoDraw: boolean;
      };
      const createBtn = [
        ...document.querySelectorAll<HTMLButtonElement>("main button"),
      ].find((b) => b.textContent?.includes("Create account"));
      const signInBtn = [
        ...document.querySelectorAll<HTMLButtonElement>("main button"),
      ].find((b) => b.textContent?.trim() === "Sign in");
      return {
        ...probe,
        createBox: createBtn?.getBoundingClientRect().toJSON() ?? null,
        signInBox: signInBtn?.getBoundingClientRect().toJSON() ?? null,
      };
    });
    expect(during.sawOpening).toBe(true);
    expect(during.sawLogoDraw).toBe(true);

    // Wait for opening to complete (under 1.5s budget).
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0, {
      timeout: 1500,
    });

    // Buttons must have stayed at their exact final coordinates from the start.
    const settled = await page.evaluate(() => {
      const main = document.querySelector("main.ac-enter")!;
      const title = main.querySelector(".ac-enter-title")!;
      const createBtn = [
        ...main.querySelectorAll<HTMLButtonElement>("button"),
      ].find((b) => b.textContent?.includes("Create account"))!;
      const signInBtn = [
        ...main.querySelectorAll<HTMLButtonElement>("button"),
      ].find((b) => b.textContent?.trim() === "Sign in")!;
      return {
        titleOpacity: getComputedStyle(title).opacity,
        titleTransform: getComputedStyle(title).transform,
        createOpacity: getComputedStyle(createBtn).opacity,
        createBox: createBtn.getBoundingClientRect().toJSON(),
        signInBox: signInBtn.getBoundingClientRect().toJSON(),
        titleBox: title.getBoundingClientRect().toJSON(),
      };
    });
    expect(settled.titleOpacity).toBe("1");
    expect(settled.titleTransform).toBe("none");
    expect(settled.createOpacity).toBe("1");
    expect(Math.abs(settled.createBox.y - during.createBox.y)).toBeLessThan(
      0.5,
    );
    expect(Math.abs(settled.signInBox.y - during.signInBox.y)).toBeLessThan(
      0.5,
    );

    // Nothing moves after the opening finishes (500ms observation window).
    await page.evaluate(() => {
      (
        Reflect.get(window, "__welcomeProbe") as { watchingCls: boolean }
      ).watchingCls = true;
    });
    await page.waitForTimeout(500);
    const afterWait = await page.evaluate(() => {
      const main = document.querySelector("main.ac-enter")!;
      const title = main.querySelector(".ac-enter-title")!;
      const createBtn = [
        ...main.querySelectorAll<HTMLButtonElement>("button"),
      ].find((b) => b.textContent?.includes("Create account"))!;
      const probe = Reflect.get(window, "__welcomeProbe") as {
        clsAfterSettle: number;
      };
      return {
        titleBox: title.getBoundingClientRect().toJSON(),
        createBox: createBtn.getBoundingClientRect().toJSON(),
        cls: probe.clsAfterSettle,
      };
    });
    expect(Math.abs(afterWait.titleBox.y - settled.titleBox.y)).toBeLessThan(
      0.5,
    );
    expect(Math.abs(afterWait.createBox.y - settled.createBox.y)).toBeLessThan(
      0.5,
    );
    expect(afterWait.cls).toBe(0);

    // Going on to Sign in and from there to Create account must NOT replay the opening.
    await app.button("Sign in").click();
    await expect(app.heading("Sign in")).toBeVisible();
    await page.evaluate(() => {
      (
        Reflect.get(window, "__welcomeProbe") as { sawOpening: boolean }
      ).sawOpening = false;
    });
    await app.button("Create account").click();
    await expect(app.heading("Create account")).toBeVisible();
    await page.waitForTimeout(200);
    expect(
      await page.evaluate(
        () =>
          (Reflect.get(window, "__welcomeProbe") as { sawOpening: boolean })
            .sawOpening,
      ),
    ).toBe(false);
  },
);

withAccounts(
  "a tap during the opening works at once and clears the opening motion",
  async ({ site, page }) => {
    openSignUps(site);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });
    const app = new App(page, site.url);
    await page.goto(site.url);

    // Tap Sign in immediately while .is-opening is still running.
    const openingMain = page.locator("main.ac-enter.is-opening");
    await expect(openingMain).toBeVisible();
    await app.button("Sign in").click();
    await expect(app.heading("Sign in")).toBeVisible();
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0);
  },
);

withAccounts(
  "opening fits 320px and 200% text without pushing buttons off screen",
  async ({ site, page }) => {
    openSignUps(site);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const app = new App(page, site.url);

    // 320x568 normal text: logo and primary button both visible in viewport.
    await page.setViewportSize({ width: 320, height: 568 });
    await app.open();
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0, {
      timeout: 1500,
    });
    await expect(page.locator(".ac-brand-icon")).toBeInViewport({ ratio: 1 });
    await expect(app.button("Create account")).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 0.5,
      ),
    ).toBe(true);

    // 320x568 at 200% root text size: no horizontal overflow and Create account reachable.
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await page.waitForTimeout(100);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 0.5,
      ),
    ).toBe(true);
    await app.button("Create account").scrollIntoViewIfNeeded();
    await expect(app.button("Create account")).toBeInViewport();
  },
);

withAccounts(
  "reduced motion disables opening movement and settles mid-flight",
  async ({ site, page }) => {
    openSignUps(site);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    const app = new App(page, site.url);
    await app.open();
    await expect(app.heading("Plan and log your workouts")).toBeVisible();
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0);
    expect(await runningSpatialAnimations(page)).toEqual([]);

    // Switching reduced motion on mid-opening settles immediately.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.reload();
    await expect(page.locator("main.ac-enter.is-opening")).toBeVisible();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0, {
      timeout: 300,
    });
    expect(await runningSpatialAnimations(page)).toEqual([]);
  },
);

withAccounts(
  "invite arrival and invite-only Welcome play the opening cleanly and stay tappable",
  async ({ site, page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });
    const app = new App(page, site.url);

    // 1. Invite-only Welcome (default closed sign-ups on the live server).
    await page.goto(site.url);
    await expect(page.locator("main.ac-enter.is-opening")).toBeVisible();
    await expect(app.heading("Plan and log your workouts")).toBeVisible();
    await expect(page.getByText(/New accounts are closed/)).toBeVisible();
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0, {
      timeout: 1500,
    });
    await expect(app.button("Sign in")).toBeInViewport({ ratio: 1 });

    // Tapping Sign in during the invite-only opening works immediately.
    await page.reload();
    await expect(page.locator("main.ac-enter.is-opening")).toBeVisible();
    await app.button("Sign in").click();
    await expect(app.heading("Sign in")).toBeVisible();
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0);

    // 2. Arriving with an invite plays it on Join, once the server knows it.
    const invite = await inviteFrom(await admin(site));
    await recordMotion(page);
    await page.goto(invite);
    await page.reload();
    await expect(app.heading("Asha invited you to Formline")).toBeVisible();
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0, {
      timeout: 1500,
    });
    expect(new Set(openings(await motion(page)))).toEqual(
      new Set(["Asha invited you to Formline"]),
    );
    await expect(app.button("Create passkey and join")).toBeInViewport({
      ratio: 1,
    });
  },
);

withAccounts(
  "what stands in the way of an entry screen leaves the opening to it",
  async ({ site, browser, contextOptions }) => {
    const invite = await inviteFrom(await admin(site));
    const fresh = async (userAgent?: string) => {
      const context = await browser.newContext({
        ...contextOptions,
        reducedMotion: "no-preference",
        ...(userAgent && { userAgent }),
      });
      const page = await context.newPage();
      await softPasskeys(page, person(site).authenticator);
      await recordMotion(page);
      return { context, page, app: new App(page, site.url) };
    };

    // The server does not answer, and then it does.
    for (const [address, title] of [
      ["#/create", "Create account"],
      ["#/signin", "Sign in"],
    ]) {
      const { context, page, app } = await fresh();
      site.fault = ({ url }) =>
        url === "/healthz" ? { status: 503 } : undefined;
      await page.goto(site.url + address);
      await expect(app.heading("Formline didn’t answer")).toBeVisible();
      site.fault = () => undefined;
      // The app may ask again by itself first.
      await app
        .button("Try again")
        .click({ timeout: 1000 })
        .catch(() => {});
      await expect(app.heading(title)).toBeVisible();
      await expect
        .poll(async () => new Set(openings(await seen(page))))
        .toEqual(new Set([title]));
      await context.close();
    }

    // A link that opens inside another app says so before it shows Join.
    const { context, page, app } = await fresh(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/25.1",
    );
    await page.goto(invite);
    await expect(app.heading("Open this in Safari")).toBeVisible();
    expect(openings(await seen(page))).toEqual([]);
    await app.button("Continue here").click();
    await expect(app.heading("Asha invited you to Formline")).toBeVisible();
    await expect
      .poll(async () => new Set(openings(await seen(page))))
      .toEqual(new Set(["Asha invited you to Formline"]));
    await context.close();
  },
);

withAccounts(
  "installed iOS Sign in shows the Safari passkey hint, and browser mode omits it",
  async ({ site, page, browser }) => {
    const hint = "Made your account in Safari? Sign in with the same passkey.";
    const app = new App(page, site.url);
    await page.goto(`${site.url}#/signin`);
    await expect(app.heading("Sign in")).toBeVisible();
    await expect(page.getByText(hint)).toHaveCount(0);

    const iosContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    });
    try {
      const iosPage = await iosContext.newPage();
      await iosPage.addInitScript(() => {
        Object.defineProperty(navigator, "standalone", {
          value: true,
          configurable: true,
        });
      });
      await iosPage.emulateMedia({ reducedMotion: "no-preference" });
      await iosPage.goto(`${site.url}#/signin`);
      await expect(
        iosPage.getByRole("heading", { name: "Sign in" }),
      ).toBeVisible();
      await expect(iosPage.getByText(hint)).toBeVisible();
      await expect(iosPage.locator("main.ac-enter.is-opening")).toHaveCount(0, {
        timeout: 1500,
      });
    } finally {
      await iosContext.close();
    }
  },
);

withoutAccounts(
  "onboarding steps move directionally, and the new plan and Today each arrive once and as one",
  async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });
    await recordMotion(page);
    await app.open();
    await expect(app.setup.asks).toBeVisible();

    // Forward step moves in from positive X; Back moves in from negative X.
    const captureStepFromX = async (trigger: () => Promise<void>) => {
      await page.evaluate(() => {
        const body = document.querySelector(".fs-step-body")!;
        const orig = body.animate.bind(body);
        Object.assign(window, { __lastFromX: null });
        body.animate = ((
          frames: Keyframe[] | PropertyIndexedKeyframes | null,
          opts?: number | KeyframeAnimationOptions,
        ) => {
          if (Array.isArray(frames) && frames[0]?.transform) {
            const m = String(frames[0].transform).match(
              /translate3d\(([-\d.]+)px/,
            );
            if (m) Object.assign(window, { __lastFromX: Number(m[1]) });
          }
          return orig(frames, opts);
        }) as typeof body.animate;
      });
      await trigger();
      return page.evaluate(
        () => Reflect.get(window, "__lastFromX") as number | null,
      );
    };

    const firstX = await captureStepFromX(() => app.setup.suggest());
    expect(firstX).toBeGreaterThan(0);
    const outX = await captureStepFromX(async () => {
      await page.locator(".fs-back").click();
      await expect(app.setup.asks).toBeVisible();
    });
    expect(outX).toBeLessThan(0);
    // The bar fills each time the steps begin, and only then.
    await motion(page);
    await app.setup.suggest();
    await expect
      .poll(async () => progress(await seen(page)))
      .toBeGreaterThanOrEqual(1);

    const forwardX = await captureStepFromX(async () => {
      await app.button("Continue").click();
      await expect(app.heading(/Muscle priorities/)).toBeVisible();
    });
    expect(forwardX).toBeGreaterThan(0);

    const backX = await captureStepFromX(async () => {
      await page.locator(".fs-back").click();
      await expect(app.heading("Choose your goal")).toBeVisible();
    });
    expect(backX).toBeLessThan(0);

    // Progress through setup to Build my plan.
    await app.button("Continue").click();
    await expect(app.heading(/Muscle priorities/)).toBeVisible();
    await app.button("Continue").click();
    await expect(app.heading("Plan your time")).toBeVisible();
    await app.button("Continue").click();
    await expect(app.heading("Equipment and effort")).toBeVisible();

    // The week and then Today fade in whole. Nothing in them moves by itself.
    await motion(page);
    await app.button("Build my plan").click();
    await expect(app.button("Save plan")).toBeVisible({ timeout: 15_000 });
    expect(ofSetup(await motion(page))).toEqual([
      expect.objectContaining({ on: "fs-column", by: "script", from: "none" }),
    ]);
    await app.button("Save plan").click();
    await expect(app.startWorkout).toBeVisible();
    const ofToday = (moved: Moved[]) =>
      moved.filter(({ on, by }) => /fl-column|td-/.test(on) || /^td-/.test(by));
    // It is really seen: a screen that arrives finishes what moves in it, and
    // not this.
    await expect
      .poll(async () => ofToday(await seen(page))[0]?.lasted)
      .toBeGreaterThan(200);
    expect(ofToday(await motion(page))).toEqual([
      expect.objectContaining({ on: "fl-column", by: "script", from: "none" }),
    ]);

    // Coming back to Today is not the first arrival.
    await app.tab("Plan");
    await app.tab("Today");
    await page.waitForTimeout(200);
    expect(ofToday(await motion(page))).toEqual([]);
  },
);

for (const [name, quiet] of [
  [
    "reduced motion",
    (page: Page) => page.emulateMedia({ reducedMotion: "reduce" }),
  ],
  [
    "a tab in the background",
    (page: Page) =>
      page.addInitScript(() =>
        Object.defineProperty(document, "visibilityState", {
          get: () => "hidden",
        }),
      ),
  ],
] as const)
  withoutAccounts(
    `${name} skips the setup steps, the new plan and Today’s arrival`,
    async ({ app }) => {
      const { page } = app;
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await quiet(page);
      await recordMotion(page);
      await app.open();
      await questions(app);
      await app.button("Build my plan").click();
      await expect(app.button("Save plan")).toBeVisible({ timeout: 15_000 });
      await app.button("Save plan").click();
      await expect(app.startWorkout).toBeVisible();
      expect(await runningSpatialAnimations(page)).toEqual([]);
      expect(
        (await motion(page)).filter(
          ({ by }) => by === "script" || /^(fs|td)-/.test(by),
        ),
      ).toEqual([]);
    },
  );

withoutAccounts(
  "a tap while the new plan or Today arrives lands on what is under the finger",
  async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await app.open();
    await questions(app);

    // The bottom edge of the last day, right above "Add day".
    const rows = page.locator(".fs-session-row");
    await holdAt(page, ".fs-session-row", 30);
    await app.button("Build my plan").click();
    await held(page);
    // The split choices above put the days below the screen; scrolled to,
    // while the screen is still arriving.
    await rows.last().evaluate((el) => el.scrollIntoView({ block: "end" }));
    const before = await targets(page, ".fs-column");
    const days = await rows.count();
    const name = await rows.last().locator(".fs-session-info b").innerText();
    const row = (await rows.last().boundingBox())!;
    expect(row.y + row.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await page.touchscreen.tap(row.x + row.width / 2, row.y + row.height - 3);
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("heading", { name })).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toBeHidden();
    await expect(rows).toHaveCount(days);
    // Nothing anyone can tap was anywhere but in its place.
    await page.evaluate(() =>
      document.getAnimations().forEach((animation) => animation.finish()),
    );
    // The sheet takes a moment to leave.
    await expect.poll(() => targets(page, ".fs-column")).toEqual(before);

    const deload = page.locator(".fl-today button.td-line[data-deload]");
    await holdAt(page, ".fl-today [data-pane]", 30);
    await app.button("Save plan").click();
    await held(page);
    const arriving = await targets(page, ".fl-today [data-pane]");
    const line = (await deload.boundingBox())!;
    await page.touchscreen.tap(
      line.x + line.width / 2,
      line.y + line.height - 3,
    );
    await expect(sheet.getByRole("heading", { level: 2 })).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();
    await page.evaluate(() =>
      document.getAnimations().forEach((animation) => animation.finish()),
    );
    // The sheet takes a moment to leave.
    await expect
      .poll(() => targets(page, ".fl-today [data-pane]"))
      .toEqual(arriving);
  },
);

withoutAccounts(
  "Back and Forward in setup show a step or the plan at once",
  async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await recordMotion(page);
    await app.open();
    await questions(app);
    await app.button("Build my plan").click();
    const accept = app.button("Save plan");
    const goal = app.heading("Choose your goal");
    await expect(accept).toBeVisible({ timeout: 15_000 });

    const travel = async (go: "goBack" | "goForward", to: typeof accept) => {
      await motion(page);
      await page[go]();
      await expect(to).toBeVisible();
      await page.waitForTimeout(100);
      expect(ofSetup(await motion(page)), go).toEqual([]);
    };
    await travel("goBack", app.heading("Equipment and effort"));
    await travel("goBack", app.heading("Plan your time"));
    await travel("goForward", app.heading("Equipment and effort"));
    await travel("goForward", accept);

    // A tap on the way to the goals still shows where it leads, every time.
    await app.button(/^Edit goal/).click();
    await expect(goal).toBeVisible();
    expect(ofSetup(await motion(page))).toEqual([
      expect.objectContaining({
        on: expect.stringContaining("fs-step-body"),
        by: "script",
      }),
    ]);
    await travel("goBack", accept);
    await travel("goForward", goal);
    await travel("goBack", accept);
    await app.button(/^Edit goal/).click();
    await expect(goal).toBeVisible();
    expect(ofSetup(await motion(page))).toHaveLength(1);
  },
);

withAccounts(
  "the arrival of an account shows right after it, and never later",
  async ({ site, browser, contextOptions }) => {
    const asha = await admin(site);
    const phone = async (
      whose: Parameters<typeof softPasskeys>[1],
      reducedMotion: "reduce" | "no-preference",
    ) => {
      const context = await browser.newContext({
        ...contextOptions,
        reducedMotion,
      });
      const page = await context.newPage();
      await softPasskeys(page, whose);
      await recordMotion(page);
      return { context, page, app: new App(page, site.url) };
    };
    const slides = (moved: Moved[]) =>
      moved.filter(({ from }) => from === "translate3d(0, 12px, 0)").length;
    const goals = async ({ page, app }: { page: Page; app: App }) => {
      await app.tab("Plan");
      await app.button(/^Edit plan/).click();
      await expect(app.button("Save changes")).toBeVisible();
      await app.button(/^Edit goal/).click();
      await expect(app.heading("Choose your goal")).toBeVisible();
      await page.waitForTimeout(100);
    };
    const join = async (
      { page, app }: { page: Page; app: App },
      name: string,
    ) => {
      await page.goto(await inviteFrom(asha));
      await page.getByRole("textbox", { name: "Your name" }).fill(name);
      await app.button("Create passkey and join").click();
      // WebKit passes for an iPad here, which is told about the Home Screen.
      const guide = app.button("Continue in the browser");
      const { asks } = app.setup;
      await expect(guide.or(asks)).toBeVisible({ timeout: 20_000 });
      if (await guide.isVisible()) await guide.click();
      await expect(asks).toBeVisible();
    };
    const bob = person(site).authenticator;

    // Made with reduced motion on, which is then turned off.
    const first = await phone(bob, "reduce");
    await join(first, "Bob");
    const [day] = await first.app.setup.shortPlan(1);
    // A workout, so that there is something to back up for the other phone.
    await first.app.start(day.name);
    for (const { sets } of day.lifts)
      for (let n = 1; n <= sets; n++)
        await first.app.workout.log(n, { kg: "60", reps: "10", rir: "2" });
    await first.app.workout.finish();
    await first.app.button("Done").click();
    await first.app.tab("Settings");
    await expect(first.page.getByTestId("sync-status")).toHaveText(
      /^Backed up/,
      { timeout: 15_000 },
    );
    await first.page.emulateMedia({ reducedMotion: "no-preference" });
    await goals(first);
    let moved = await motion(first.page);
    expect([slides(moved), progress(moved)]).toEqual([0, 0]);
    await first.context.close();

    // Signed in to, with a plan to go straight on with.
    const second = await phone(bob, "no-preference");
    await second.page.goto(`${site.url}#/signin`);
    await second.app.button("Sign in with a passkey").click();
    await expect(second.app.startWorkout).toBeVisible({ timeout: 20_000 });
    moved = await motion(second.page);
    expect([slides(moved), progress(moved)]).toEqual([1, 0]);
    // Straight on to it: every screen that comes washes in, so Setup would show.
    for (const setup of ["How do you want to start?", "Choose your goal"])
      expect(moved.map(({ screen }) => screen)).not.toContain(setup);
    await goals(second);
    moved = await motion(second.page);
    expect([slides(moved), progress(moved)]).toEqual([0, 0]);
    await second.context.close();

    // A new account goes on to the first question, where it shows, once. The
    // bar belongs to the steps, and fills as they begin.
    const third = await phone(person(site).authenticator, "no-preference");
    await join(third, "Cleo");
    await expect.poll(async () => slides(await seen(third.page))).toBe(1);
    expect(progress(await motion(third.page))).toBe(0);
    await third.app.setup.suggest();
    await expect.poll(async () => progress(await seen(third.page))).toBe(1);
    expect(slides(await motion(third.page))).toBe(0);
    await third.context.close();

    // No account, no arrival.
    const fourth = await phone(person(site).authenticator, "no-preference");
    site.fault = ({ url }) =>
      url === "/healthz" ? { status: 503 } : undefined;
    await fourth.page.goto(`${site.url}#/signin`);
    await fourth.app.button("Open Formline").click();
    await expect(fourth.app.setup.asks).toBeVisible();
    await fourth.page.waitForTimeout(100);
    moved = await motion(fourth.page);
    expect([slides(moved), progress(moved)]).toEqual([0, 0]);
    await fourth.context.close();
  },
);

withAccounts(
  "both actions can be seen 400 ms into the opening, and it ends within a second",
  async ({ site, page }) => {
    openSignUps(site);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.addInitScript(() => {
      const look = () => {
        const main = document.querySelector("main.is-opening");
        if (!main) return void requestAnimationFrame(look);
        const animations = main.getAnimations({ subtree: true });
        const end = Math.max(
          ...animations.map((a) =>
            Number(a.effect!.getComputedTiming().endTime),
          ),
        );
        for (const animation of animations) {
          animation.pause();
          animation.currentTime = 400;
        }
        const shown: Record<string, number> = {};
        for (const button of main.querySelectorAll("button")) {
          let opacity = 1;
          for (
            let node: Element | null = button;
            node;
            node = node.parentElement
          )
            opacity *= Number(getComputedStyle(node).opacity);
          shown[button.textContent!.trim()] = opacity;
        }
        Object.assign(window, { opening: { end, shown } });
      };
      requestAnimationFrame(look);
    });
    await page.goto(site.url);
    await page.waitForFunction(() => Reflect.get(window, "opening"));
    const { end, shown } = await page.evaluate(
      () =>
        Reflect.get(window, "opening") as {
          end: number;
          shown: Record<string, number>;
        },
    );
    expect(shown).toEqual({ "Create account": 1, "Sign in": 1 });
    expect(end).toBeLessThan(1000);
    await expect(page.locator("main.is-opening")).toHaveCount(0, {
      timeout: 1500,
    });
  },
);

withAccounts(
  "a tab that opens in the background has everything in sight",
  async ({ site, page }) => {
    openSignUps(site);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await recordMotion(page);
    await page.addInitScript(() =>
      Object.defineProperty(document, "visibilityState", {
        get: () => "hidden",
      }),
    );
    const app = new App(page, site.url);
    await page.goto(site.url);
    await expect(app.button("Create account")).toBeVisible();
    await expect(page.locator("main.is-opening")).toHaveCount(0);
    await page.waitForTimeout(100);
    expect((await motion(page)).filter(({ by }) => /^ac-/.test(by))).toEqual(
      [],
    );
  },
);

withoutAccounts(
  "the count of chosen muscles does not bounce",
  async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await recordMotion(page);
    await app.open();
    await app.setup.suggest();
    await app.setup.next("Set muscle priorities");
    await motion(page);
    await page.locator(".ui-chip").first().click();
    await expect(page.locator(".fs-count")).toHaveText("1 selected");
    expect((await motion(page)).filter(({ on }) => on === "fs-count")).toEqual(
      [],
    );
  },
);
