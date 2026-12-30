// Opening logo motion, entry continuity, onboarding choreography, reduced motion,
// tap-during-opening, and post-settle stability across Chrome and WebKit.
import { expect, type Page } from "@playwright/test";
import { type AccountServer, test as withAccounts } from "./support/accounts";
import { App } from "./support/app";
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

    // Navigating to Sign in and returning to Welcome must NOT replay the opening.
    await app.button("Sign in").click();
    await expect(app.heading("Sign in")).toBeVisible();
    await page.evaluate(() => {
      (
        Reflect.get(window, "__welcomeProbe") as { sawOpening: boolean }
      ).sawOpening = false;
    });
    await app.button("Create account").click();
    await expect(app.heading("Plan and log your workouts")).toBeVisible();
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

    // 2. Arriving via an invite link plays the opening once and ends settled.
    await page.goto(`${site.url}#/join/demo-invite-code`);
    await page.reload();
    await expect(page.locator("main.ac-enter.is-opening")).toBeVisible();
    await expect(app.heading("Join Formline")).toBeVisible();
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0, {
      timeout: 1500,
    });
    await expect(app.button("Create passkey and join")).toBeInViewport({
      ratio: 1,
    });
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
  "onboarding steps move directionally, Build my plan cascades, and Today arrives once",
  async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });
    await app.open();
    await expect(app.heading("Choose your goal")).toBeVisible();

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

    // Watch for built-plan reveal class and Today first-arrival class.
    await page.evaluate(() => {
      const seen = { builtReveal: false, todayArrival: false };
      Object.assign(window, { __onboardProbe: seen });
      const watch = () => {
        if (document.querySelector(".fs-column.is-built-enter"))
          seen.builtReveal = true;
        if (document.querySelector("main.fl-today.is-first-arrival"))
          seen.todayArrival = true;
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });

    await app.button("Build my plan").click();
    await expect(app.button("Accept plan")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".fs-column.is-built-enter")).toHaveCount(0, {
      timeout: 1500,
    });
    expect(
      await page.evaluate(
        () =>
          (Reflect.get(window, "__onboardProbe") as { builtReveal: boolean })
            .builtReveal,
      ),
    ).toBe(true);

    // Accept plan triggers one-shot Today arrival.
    await app.button("Accept plan").click();
    await expect(app.button(/^Start /)).toBeVisible();
    await expect(page.locator("main.fl-today.is-first-arrival")).toHaveCount(
      0,
      { timeout: 1500 },
    );
    expect(
      await page.evaluate(
        () =>
          (Reflect.get(window, "__onboardProbe") as { todayArrival: boolean })
            .todayArrival,
      ),
    ).toBe(true);

    // Switching away and returning to Today must NOT replay the first-arrival animation.
    await page.evaluate(() => {
      (
        Reflect.get(window, "__onboardProbe") as { todayArrival: boolean }
      ).todayArrival = false;
    });
    await app.tab("Plan");
    await app.tab("Today");
    await page.waitForTimeout(200);
    expect(
      await page.evaluate(
        () =>
          (Reflect.get(window, "__onboardProbe") as { todayArrival: boolean })
            .todayArrival,
      ),
    ).toBe(false);
  },
);

withoutAccounts(
  "reduced motion skips onboarding step, plan build, and Today arrival motion",
  async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await app.open();
    await expect(app.heading("Choose your goal")).toBeVisible();

    await app.button("Continue").click();
    await expect(app.heading(/Muscle priorities/)).toBeVisible();
    expect(await runningSpatialAnimations(page)).toEqual([]);

    await app.button("Continue").click();
    await app.button("Continue").click();
    await app.button("Build my plan").click();
    await expect(app.button("Accept plan")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".fs-column.is-built-enter")).toHaveCount(0);
    expect(await runningSpatialAnimations(page)).toEqual([]);

    await app.button("Accept plan").click();
    await expect(app.button(/^Start /)).toBeVisible();
    await expect(page.locator("main.fl-today.is-first-arrival")).toHaveCount(0);
    expect(await runningSpatialAnimations(page)).toEqual([]);
  },
);

withoutAccounts(
  "tapping near a row's bottom edge during Build my plan and Today reveals hits that row",
  async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });
    await app.open();
    await app.button("Continue").click();
    await app.button("Continue").click();
    await app.button("Continue").click();

    await app.button("Build my plan").click();
    const lastRow = page.locator(".fs-session-row").last();
    await expect(lastRow).toBeVisible({ timeout: 15_000 });

    const beforeCount = await page.locator(".fs-session-row").count();
    const lastDayName = (
      await lastRow.locator(".fs-session-info b").innerText()
    ).trim();

    // Every day row must sit in its final hit box (no vertical translate) during the reveal.
    const rowTransforms = await page
      .locator(".fs-session-row")
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).transform));
    expect(rowTransforms.every((t) => t === "none")).toBe(true);

    // Tap 3px inside the bottom edge of the last day row while the reveal is active.
    await lastRow.scrollIntoViewIfNeeded();
    const box = (await lastRow.boundingBox())!;
    expect(box).not.toBeNull();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 3);

    // That day's sheet must open — NOT "Add day" underneath adding a 5th day.
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveText(
      lastDayName,
    );
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator(".fs-session-row")).toHaveCount(beforeCount);

    // Accept plan and verify Today's interactive rows also sit in their final box during reveal.
    await app.button("Accept plan").click();
    const timingRow = page.locator("main.fl-today button.td-line[data-deload]");
    await expect(timingRow).toBeVisible();

    const todayTransforms = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "main.fl-today .td-line, main.fl-today .td-week > li, main.fl-today .td-lineup > li",
        ),
      ].map((el) => getComputedStyle(el).transform),
    );
    expect(todayTransforms.length).toBeGreaterThan(0);
    expect(todayTransforms.every((t) => t === "none")).toBe(true);

    // Tap 3px inside the bottom edge of the timing row while the reveal is active.
    const timingBox = (await timingRow.boundingBox())!;
    await page.mouse.click(
      timingBox.x + timingBox.width / 2,
      timingBox.y + timingBox.height - 3,
    );
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(
      page.getByRole("dialog").getByRole("heading", { level: 2 }),
    ).toContainText(/Deload|Block|Timing/i);
  },
);

withoutAccounts(
  "browser Back and Forward in setup after Build my plan restore immediately without replaying reveal or slide",
  async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });
    await app.open();
    await app.button("Continue").click();
    await app.button("Continue").click();
    await app.button("Continue").click();

    await app.button("Build my plan").click();
    await expect(app.button("Accept plan")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".fs-column.is-built-enter")).toHaveCount(0, {
      timeout: 1500,
    });

    // Install a probe that catches any .is-built-enter class or Element.animate slide on .fs-column/.fs-step-body.
    const resetProbe = () =>
      page.evaluate(() => {
        const probe = { builtClass: false, animations: [] as string[] };
        Object.assign(window, { __historyMotion: probe });
        if (!Reflect.get(window, "__historyPatched")) {
          Reflect.set(window, "__historyPatched", true);
          const orig = Element.prototype.animate;
          Element.prototype.animate = function (
            this: Element,
            keyframes,
            options,
          ) {
            const p = Reflect.get(window, "__historyMotion") as
              | { builtClass: boolean; animations: string[] }
              | undefined;
            if (p && this.matches(".fs-column, .fs-step-body")) {
              p.animations.push(this.className.toString());
            }
            return orig.call(this, keyframes, options);
          };
          const watch = () => {
            const p = Reflect.get(window, "__historyMotion") as
              | { builtClass: boolean; animations: string[] }
              | undefined;
            if (p && document.querySelector(".fs-column.is-built-enter")) {
              p.builtClass = true;
            }
            requestAnimationFrame(watch);
          };
          requestAnimationFrame(watch);
        }
      });

    // 1. Back from Review to Step 3, then Forward back to Review: no build reveal, no slide.
    await resetProbe();
    await page.goBack();
    await expect(app.heading("Equipment and effort")).toBeVisible();
    await page.waitForTimeout(150);
    expect(
      await page.evaluate(() => Reflect.get(window, "__historyMotion")),
    ).toEqual({ builtClass: false, animations: [] });

    await resetProbe();
    await page.goForward();
    await expect(app.button("Accept plan")).toBeVisible();
    await page.waitForTimeout(150);
    expect(
      await page.evaluate(() => Reflect.get(window, "__historyMotion")),
    ).toEqual({ builtClass: false, animations: [] });

    // 2. Tap Goals from Review (intentional navigation), then Back to Review, then Forward to Goals.
    await page.locator(".fs-back").click();
    await expect(app.heading("Choose your goal")).toBeVisible();
    await page.waitForTimeout(250);

    await resetProbe();
    await page.goBack();
    await expect(app.button("Accept plan")).toBeVisible();
    await page.waitForTimeout(150);
    expect(
      await page.evaluate(() => Reflect.get(window, "__historyMotion")),
    ).toEqual({ builtClass: false, animations: [] });

    await resetProbe();
    await page.goForward();
    await expect(app.heading("Choose your goal")).toBeVisible();
    await page.waitForTimeout(150);
    expect(
      await page.evaluate(() => Reflect.get(window, "__historyMotion")),
    ).toEqual({ builtClass: false, animations: [] });
  },
);

withAccounts(
  "server error does not play or consume the opening; recovering with Try again plays it on Welcome",
  async ({ site, page }) => {
    let healthy = false;
    site.fault = ({ url }) =>
      url === "/healthz"
        ? healthy
          ? { status: 200, body: { status: "ok", degraded: [], signUp: "open" } }
          : { status: 503, body: { status: "down" } }
        : undefined;

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      const seen: string[] = [];
      Object.assign(window, { __openingTitles: seen });
      const watch = () => {
        const enter = document.querySelector("main.ac-enter.is-opening");
        const title = enter?.querySelector("h1")?.textContent?.trim();
        if (title && !seen.includes(title)) seen.push(title);
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });

    const app = new App(page, site.url);
    await page.goto(`${site.url}#/create`);
    await expect(app.heading("Formline didn’t answer")).toBeVisible();
    await page.waitForTimeout(150);
    expect(
      await page.evaluate(() => Reflect.get(window, "__openingTitles")),
    ).toEqual([]);

    // Server recovers and user taps Try again -> real Welcome screen plays the opening.
    healthy = true;
    await app.button("Try again").click();
    await expect(app.heading("Plan and log your workouts")).toBeVisible();
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0, {
      timeout: 1500,
    });
    expect(
      await page.evaluate(() => Reflect.get(window, "__openingTitles")),
    ).toEqual(["Plan and log your workouts"]);
  },
);

withAccounts(
  "arrival flag does not leak after returning sign-in or reduced-motion sign-up, and Open Formline skips arrival slide",
  async ({ site, device, browserName }) => {
    withAccounts.skip(
      browserName !== "chromium",
      "WebAuthn virtual authenticator is Chromium-only",
    );
    // Part A: Create an account with reduced motion on (via first admin invite link) ->
    // Setup must consume the flag so turning motion back on and visiting New plan later
    // does NOT replay .fs-progress.is-entering.
    const d1 = await device();
    await d1.page.emulateMedia({ reducedMotion: "reduce" });
    await d1.page.setViewportSize({ width: 390, height: 844 });
    await d1.join(site.firstLink, "Alex");
    await expect(d1.heading("Choose your goal")).toBeVisible();
    await expect(d1.page.locator(".fs-progress.is-entering")).toHaveCount(0);

    // Finish setup and accept plan so this account has a saved plan on the server.
    await d1.button("Continue").click();
    await d1.button("Continue").click();
    await d1.button("Continue").click();
    await d1.button("Build my plan").click();
    await expect(d1.button("Accept plan")).toBeVisible({ timeout: 15_000 });
    await d1.button("Accept plan").click();
    await expect(d1.button(/^Start /)).toBeVisible();

    // Re-enable motion and open New plan -> progress bar must NOT play .is-entering.
    await d1.page.emulateMedia({ reducedMotion: "no-preference" });
    await d1.page.evaluate(() => {
      let saw = false;
      Object.assign(window, { __sawEnteringProgress: () => saw });
      const scan = () => {
        if (document.querySelector(".fs-progress.is-entering")) saw = true;
        requestAnimationFrame(scan);
      };
      requestAnimationFrame(scan);
    });
    await d1.tab("Plan");
    await d1.button("New plan").click();
    await d1.button("Build a new plan").click();
    await expect(d1.heading("Choose your goal")).toBeVisible();
    await d1.page.waitForTimeout(200);
    expect(
      await d1.page.evaluate(() =>
        (Reflect.get(window, "__sawEnteringProgress") as () => boolean)(),
      ),
    ).toBe(false);

    // Wait for upload so returning sign-in on device 2 lands directly on Today.
    await d1.button("Cancel").click();
    await d1.expectStatus("Backed up");

    // Part B: Returning person signs in on a second device (lands on Today).
    // Later visiting Edit plan -> Goals must NOT replay .fs-progress.is-entering.
    const d2 = await device();
    await d1.passkeys.copyTo(d2.passkeys);
    await d2.page.emulateMedia({ reducedMotion: "no-preference" });
    await d2.page.setViewportSize({ width: 390, height: 844 });
    await d2.open();
    await d2.signIn();
    await expect(d2.button(/^Start /)).toBeVisible({ timeout: 15_000 });

    await d2.page.evaluate(() => {
      let saw = false;
      Object.assign(window, { __sawEnteringProgress: () => saw });
      const scan = () => {
        if (document.querySelector(".fs-progress.is-entering")) saw = true;
        requestAnimationFrame(scan);
      };
      requestAnimationFrame(scan);
    });
    await d2.tab("Plan");
    await d2.button("Edit plan").click();
    await expect(d2.heading("Edit plan")).toBeVisible();
    await d2.page.locator(".fs-back").click();
    await expect(d2.heading("Choose your goal")).toBeVisible();
    await d2.page.waitForTimeout(200);
    expect(
      await d2.page.evaluate(() =>
        (Reflect.get(window, "__sawEnteringProgress") as () => boolean)(),
      ),
    ).toBe(false);

    // Part C: Leaving an error screen via "Open Formline" must NOT play the account-arrived slide.
    site.fault = ({ url }) =>
      url === "/healthz" ? { status: 503, body: { status: "down" } } : undefined;
    const d3 = await device();
    await d3.page.emulateMedia({ reducedMotion: "no-preference" });
    await d3.page.setViewportSize({ width: 390, height: 844 });
    await d3.page.addInitScript(() => {
      const slides: string[] = [];
      Object.assign(window, { __shellSlides: slides });
      const orig = Element.prototype.animate;
      Element.prototype.animate = function (
        this: Element,
        keyframes,
        options,
      ) {
        if (
          Array.isArray(keyframes) &&
          String(keyframes[0]?.transform ?? "").includes("translate3d(0, 12px")
        ) {
          slides.push(this.className.toString());
        }
        return orig.call(this, keyframes, options);
      };
    });
    await d3.page.goto(`${site.url}#/signin`);
    await expect(d3.heading("Formline didn’t answer")).toBeVisible();
    await d3.button("Open Formline").click();
    await expect(d3.heading("Choose your goal")).toBeVisible();
    await d3.page.waitForTimeout(150);
    expect(
      await d3.page.evaluate(() => Reflect.get(window, "__shellSlides")),
    ).toEqual([]);
  },
);

withAccounts(
  "opening actions are visible by 420ms, background tabs skip opening, and priority counter has no bounce",
  async ({ site, page, browser }) => {
    openSignUps(site);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });

    // 1. Both primary and secondary actions must be visible (opacity > 0) by 420ms.
    await page.addInitScript(() => {
      const probe = { startedAt: 0, sample: null as null | { create: number; signIn: number } };
      Object.assign(window, { __actionTiming: probe });
      const poll = () => {
        const enter = document.querySelector("main.ac-enter.is-opening");
        if (enter && !probe.startedAt) {
          probe.startedAt = performance.now();
          setTimeout(() => {
            const buttons = [
              ...document.querySelectorAll<HTMLButtonElement>("main button"),
            ];
            const createBtn = buttons.find((b) =>
              b.textContent?.includes("Create account"),
            );
            const signInBtn = buttons.find(
              (b) => b.textContent?.trim() === "Sign in",
            );
            probe.sample = {
              create: createBtn ? Number(getComputedStyle(createBtn).opacity) : -1,
              signIn: signInBtn ? Number(getComputedStyle(signInBtn).opacity) : -1,
            };
          }, 420);
          return;
        }
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    });
    const app = new App(page, site.url);
    await app.open();
    await expect(page.locator("main.ac-enter.is-opening")).toHaveCount(0, {
      timeout: 1500,
    });
    const sample = await page.evaluate(
      () =>
        (
          Reflect.get(window, "__actionTiming") as {
            sample: { create: number; signIn: number } | null;
          }
        ).sample,
    );
    expect(sample).not.toBeNull();
    expect(sample!.create).toBeGreaterThan(0);
    expect(sample!.signIn).toBeGreaterThan(0);

    // 2. Opened in a background tab (visibilityState === "hidden"), opening is skipped immediately.
    const hiddenCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    try {
      const hiddenPage = await hiddenCtx.newPage();
      await hiddenPage.emulateMedia({ reducedMotion: "no-preference" });
      await hiddenPage.addInitScript(() => {
        Object.defineProperty(document, "visibilityState", {
          value: "hidden",
          configurable: true,
        });
      });
      await hiddenPage.goto(site.url);
      await expect(
        hiddenPage.getByRole("heading", { name: "Plan and log your workouts" }),
      ).toBeVisible();
      await expect(hiddenPage.locator("main.ac-enter.is-opening")).toHaveCount(
        0,
      );
      const createOpacity = await hiddenPage
        .getByRole("button", { name: "Create account" })
        .evaluate((el) => Number(getComputedStyle(el).opacity));
      expect(createOpacity).toBe(1);
    } finally {
      await hiddenCtx.close();
    }
  },
);

withoutAccounts(
  "priority muscle counter updates without a scale bounce",
  async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 390, height: 844 });
    await app.open();
    await app.button("Continue").click();
    await expect(app.heading(/Muscle priorities/)).toBeVisible();

    await page.evaluate(() => {
      let bounced = false;
      Object.assign(window, { __countBounced: () => bounced });
      const count = document.querySelector(".fs-count")!;
      const orig = count.animate.bind(count);
      count.animate = ((...args: Parameters<typeof count.animate>) => {
        bounced = true;
        return orig(...args);
      }) as typeof count.animate;
    });
    await page.locator(".ui-chip").first().click();
    await page.waitForTimeout(80);
    expect(
      await page.evaluate(() =>
        (Reflect.get(window, "__countBounced") as () => boolean)(),
      ),
    ).toBe(false);
  },
);
