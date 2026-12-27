// What both browsers can check: where accounts show up, and where they do not.
import { App } from "./support/app";
import { expect, test as withAccounts } from "./support/accounts";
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
    await expect(app.heading("Choose your goal")).toBeVisible();
    await expect.poll(() => asked).toEqual(["/healthz"]);
    await app.setup.shortPlan(1);
    await app.tab("Settings");
    await expect(app.region("Your data")).toContainText(
      "live only on this device",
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
    await expect(app.heading("Choose your goal")).toBeVisible();
    expect(new URL(app.page.url()).hash).toBe("#/today");
  },
);

withAccounts(
  "signed out, the app is complete and never asks for the session",
  async ({ site, page }) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    const app = new App(page, site.url);
    await app.open();
    await expect(
      page.getByRole("link", { name: "Sign in to get your training" }),
    ).toBeVisible();
    const [day] = await app.setup.shortPlan(1);
    await app.start(day.name);
    await app.workout.log(1, { kg: "60", reps: "10", rir: "2" });
    await app.button(/^Home/).click();
    await expect(page.getByRole("complementary")).toHaveCount(0);
    await app.tab("Settings");
    const account = app.region("Account");
    await expect(account).toContainText("Formline works without one too");
    await expect(account.getByRole("button")).toHaveText([
      "Sign in with a passkey",
    ]);
    await app.reload();
    await app.button(/^Home/).click();
    await app.tab("Settings");
    await expect(account).toBeVisible();
    expect(site.seen).toEqual([]);
    expect(errors).toEqual([]);
  },
);

withAccounts(
  "a browser without passkeys is told so",
  async ({ site, page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, "PublicKeyCredential");
    });
    const app = new App(page, site.url);
    await page.goto(`${site.url}#/join/a-code-that-is-never-sent`);
    await expect(app.heading("This browser can’t use passkeys")).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await app.button("Use Formline without an account").click();
    await app.setup.shortPlan(1);
    await app.tab("Settings");
    await expect(app.region("Account")).toContainText(
      "This browser can’t use passkeys",
    );
    await expect(app.region("Account").getByRole("button")).toHaveCount(0);
    expect(site.seen).toEqual([]);
  },
);

withAccounts("a wrong invite link says what to do", async ({ site, page }) => {
  const app = new App(page, site.url);
  await page.goto(`${site.url}#/join/this-code-was-never-made-up-by-us`);
  await page.getByRole("textbox", { name: "Your name" }).fill("Eve");
  await app.button("Create passkey and join").click();
  await expect(page.getByRole("alert")).toContainText("Ask for a new one");
  await expect(app.button("Sign in with a passkey")).toBeVisible();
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
    for (const [hash, title] of [
      ["join/abc", "Join Formline"],
      ["recover/abc", "Get back into your account"],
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
