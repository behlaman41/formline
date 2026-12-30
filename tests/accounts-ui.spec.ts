// What both browsers can check: where accounts show up, and where they do not.
import { App } from "./support/app";
import {
  type AccountServer,
  Device,
  expect,
  test as withAccounts,
} from "./support/accounts";
import { test as withoutAccounts } from "./support/test";

withoutAccounts(
  "without a server for accounts, there is no sign of them",
  async ({ app, context }) => {
    // The fixture also fails on any error in the console.
    const asked: string[] = [];
    context.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (/^\/(api|healthz)/.test(pathname)) asked.push(pathname);
    });
    await app.open();
    await expect(app.heading("How do you want to start?")).toBeVisible();
    await expect(app.heading("Plan and log your workouts")).toHaveCount(0);
    await expect.poll(() => asked).toEqual(["/healthz"]);
    await app.setup.shortPlan(1);
    await app.tab("Settings");
    await expect(app.region("Your data")).toContainText(
      "Only on this device. Clearing data deletes this log.",
    );
    await expect(app.region("Account")).toHaveCount(0);
    await expect(app.page.getByText(/sign in|passkey|account/i)).toHaveCount(0);
    // The answer is remembered, so launches do not ask again.
    await app.reload();
    await expect(app.region("Your data")).toBeVisible();
    expect(asked).toEqual(["/healthz"]);
  },
);

withoutAccounts(
  "an invite link to a site without accounts explains itself",
  async ({ app, server }) => {
    await app.page.goto(`${server.url}#/join/some-code-from-elsewhere`);
    await expect(app.heading("There are no accounts here")).toBeVisible();
    await app.button("Open Formline").click();
    await expect(app.heading("How do you want to start?")).toBeVisible();
    expect(new URL(app.page.url()).hash).toBe("#/today");
  },
);

/** Every invite works, and is from this person. Every recovery link is Zoë’s. */
const invited =
  (invitedBy: string | null): AccountServer["fault"] =>
  ({ url }) =>
    url === "/api/join/invite"
      ? { status: 200, body: { invitedBy } }
      : url === "/api/recover/options"
        ? { status: 200, body: { options: { user: { displayName: "Zoë" } } } }
        : undefined;

/** What the server says about new accounts, whether it has an admin or not. */
const takes = (site: AccountServer, signUp: string) => {
  site.fault = ({ url }) =>
    url === "/healthz"
      ? { status: 200, body: { status: "ok", degraded: [], signUp } }
      : undefined;
};

withAccounts(
  "a site with accounts starts with creating one, and never asks for the session",
  async ({ site, page }) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    // Setup must not show up first.
    await page.addInitScript(() => {
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable =
        async () => true;
      const seen: string[] = [];
      Object.assign(window, { seenHeadings: seen });
      new MutationObserver(() => {
        const text = document.querySelector("h1")?.textContent;
        if (text && seen.at(-1) !== text) seen.push(text);
      }).observe(document, { childList: true, subtree: true });
    });
    takes(site, "open");
    const app = new App(page, site.url);
    await app.open();
    await expect(app.heading("Plan and log your workouts")).toBeVisible();
    expect(
      await page.evaluate(() => Reflect.get(window, "seenHeadings")),
    ).toEqual(["Plan and log your workouts"]);
    await expect(
      page.getByText("Use your face, fingerprint or screen lock to sign in."),
    ).toBeVisible();
    await expect(page.getByRole("button")).toHaveText([
      "Create account",
      "Sign in",
    ]);
    // Without a name it says what is missing, and asks nobody.
    const name = page.getByRole("textbox", { name: "Your name" });
    await app.button("Create account").click();
    await expect(page.getByRole("alert")).toHaveText("Enter your name first.");
    await expect(name).toBeFocused();
    expect(site.seen).toEqual([]);
    await name.fill("Zoë");
    await expect(page.getByRole("alert")).toHaveCount(0);

    await app.button("Sign in").click();
    await expect(app.heading("Sign in")).toBeVisible();
    await expect(
      page.getByText("Bring your training to this device."),
    ).toBeVisible();
    await page.goBack();
    await expect(app.heading("Plan and log your workouts")).toBeVisible();

    // No address leads past it.
    for (const hash of ["settings", "history", "account", "workout"]) {
      await page.goto(`${site.url}#/${hash}`);
      await expect(app.heading("Plan and log your workouts")).toBeVisible();
      await page.reload();
      await expect(app.heading("Plan and log your workouts")).toBeVisible();
      await expect(page.getByRole("navigation")).toHaveCount(0);
    }
    expect(site.seen).toEqual([]);
    expect(errors).toEqual([]);
  },
);

withAccounts(
  "before there is an admin, new accounts are closed",
  async ({ site, page }) => {
    const app = new App(page, site.url);
    await app.open();
    await expect(app.heading("Plan and log your workouts")).toBeVisible();
    await expect(page.getByText("New accounts are closed.")).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await expect(app.button("Sign in")).toBeVisible();
  },
);

withAccounts(
  "a browser without passkeys is told what to open instead",
  async ({ site, page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, "PublicKeyCredential");
    });
    takes(site, "open");
    const app = new App(page, site.url);
    for (const hash of ["", "#/join/a-code-that-is-never-sent"]) {
      await page.goto(`${site.url}${hash}`);
      await expect(
        app.heading("This browser can’t use passkeys"),
      ).toBeVisible();
      await expect(
        page.getByText("Open this page in Safari or Chrome"),
      ).toBeVisible();
      await expect(page.getByRole("textbox")).toHaveCount(0);
      // A link is taken along to the browser that can use it.
      await expect(page.getByRole("button")).toHaveText(
        hash ? ["Copy link"] : [],
      );
    }
    expect(site.seen).toEqual([]);
  },
);

withAccounts(
  "a device without a screen lock is told before it tries",
  async ({ site, page }) => {
    await page.addInitScript(() => {
      Object.assign(window, { locked: false });
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable =
        async () => Reflect.get(window, "locked");
    });
    takes(site, "open");
    const app = new App(page, site.url);
    await app.open();
    const warning = page.getByText("Turn on a screen lock");
    await expect(warning).toBeVisible();
    // Turned on in the phone's settings, and back.
    await page.evaluate(() => {
      Object.assign(window, { locked: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(warning).toBeHidden();
    await expect(app.button("Create account")).toBeVisible();
  },
);

withAccounts("a wrong invite link says what to do", async ({ site, page }) => {
  const app = new App(page, site.url);
  // Said when the link opens, before anyone has typed a name for nothing.
  await page.goto(`${site.url}#/join/this-code-was-never-made-up-by-us`);
  await expect(app.heading("This invite doesn’t work")).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("Ask for a new one");
  // Trying it again cannot help, so nothing offers that.
  await expect(page.getByRole("button")).toHaveText(["Sign in"]);
  await app.button("Sign in").click();
  await expect(app.heading("Sign in")).toBeVisible();
  // The code is gone from the address, and Back does not bring it up.
  expect(page.url()).not.toContain("join");
  await page.goBack().catch(() => null);
  expect(page.url()).not.toContain("this-code");
});

withAccounts(
  "account screens follow the policy and fit a small phone",
  async ({ site, page }) => {
    const violations: string[] = [];
    await page.exposeFunction("report", (text: string) =>
      violations.push(text),
    );
    await page.addInitScript(() =>
      addEventListener("securitypolicyviolation", (e) =>
        (window as unknown as { report: (text: string) => void }).report(
          `${e.effectiveDirective} ${e.blockedURI}`,
        ),
      ),
    );
    await page.setViewportSize({ width: 320, height: 568 });
    const app = new App(page, site.url);
    site.fault = invited(null);
    for (const [hash, title] of [
      ["join/abc", "Join Formline"],
      ["recover/abc", "Recover Zoë’s account"],
      ["signin", "Sign in"],
    ]) {
      await page.goto(`${site.url}#/${hash}`);
      await expect(app.heading(title)).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    expect(violations).toEqual([]);
  },
);

withAccounts(
  "without passkeys, a device with training opens and says why, and a new one does not",
  async ({ site, page, browser, contextOptions }) => {
    const context = await browser.newContext(contextOptions);
    try {
      takes(site, "open");
      const other = await context.newPage();
      for (const each of [page, other])
        await each.addInitScript(() =>
          Reflect.deleteProperty(window, "PublicKeyCredential"),
        );
      const device = new Device(page, site.url);
      await device.openWithoutAccounts();
      await device.setup.shortPlan(1);
      await device.forgetNoAccounts();
      await device.reload();
      const notice = page.getByRole("complementary", {
        name: "Account notice",
      });
      await expect(notice).toContainText(
        "Your training isn’t being backed up. This browser can’t use passkeys, so open Formline in Safari or Chrome.",
      );
      await device.reload();
      await expect(page.getByRole("navigation")).toBeVisible();
      await notice.getByRole("button", { name: "Open Settings" }).click();
      await expect(device.region("Your data")).toBeVisible();

      const fresh = new App(other, site.url);
      await fresh.open();
      await expect(
        fresh.heading("This browser can’t use passkeys"),
      ).toBeVisible();
      await expect(other.getByRole("navigation")).toHaveCount(0);
    } finally {
      await context.close();
    }
  },
);
