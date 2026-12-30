// What happens when accounts go wrong, or someone changes their mind.
import type { Page } from "@playwright/test";
import {
  type AccountServer,
  Device,
  expect,
  type Fault,
  test,
} from "./support/accounts";

const HEALTH = { status: "ok", degraded: [], signUp: "open" };
/** Enough for a browser to ask for a passkey. */
const OPTIONS = {
  options: {
    challenge: "AAAA",
    rp: { id: "localhost", name: "Formline" },
    rpId: "localhost",
    user: { id: "AAAA", name: "x", displayName: "x" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    allowCredentials: [],
  },
};

/** A site that takes new accounts. `more` answers the rest. */
function open(site: AccountServer, more: (url: string) => Fault | undefined) {
  site.fault = ({ url }) =>
    url === "/healthz" ? { status: 200, body: HEALTH } : more(url!);
}
const asksForPasskeys = (site: AccountServer) =>
  open(site, (url) =>
    url.endsWith("/options")
      ? { status: 200, body: OPTIONS }
      : url === "/api/join/invite"
        ? { status: 200, body: { invitedBy: null } }
        : undefined,
  );

/** The passkey prompt: waits until `answer("refuse")`, in every browser. */
async function prompt(page: Page) {
  await page.addInitScript(() => {
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable =
      async () => true;
    const ask = () =>
      new Promise<never>((_, reject) =>
        Object.assign(window, {
          refusePasskey: () =>
            reject(new DOMException("closed", "NotAllowedError")),
        }),
      );
    // WebKit forgets what is set on the object itself.
    CredentialsContainer.prototype.create = ask;
    CredentialsContainer.prototype.get = ask;
  });
  return {
    refuse: async () => {
      await page.waitForFunction(() => Reflect.has(window, "refusePasskey"));
      await page.evaluate(() => {
        Reflect.get(window, "refusePasskey")();
        Reflect.deleteProperty(window, "refusePasskey");
      });
    },
  };
}

const asked = (site: AccountServer) =>
  site.seen.filter(({ path }) => path.endsWith("/options")).length;
const nameIn = (page: Page) => page.getByRole("textbox", { name: "Your name" });
const top = async (page: Page, name: string) =>
  (await page.getByRole("button", { name, exact: true }).boundingBox())!.y;

test("signing up is sent once, however often it is pressed", async ({
  site,
  page,
}) => {
  asksForPasskeys(site);
  const passkey = await prompt(page);
  const app = new Device(page, site.url);
  await app.open();
  await nameIn(page).fill("Zoë");
  // Three presses before the screen can show the first.
  await page.locator("form").evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(app.button("Creating account…")).toBeVisible();
  await app.button("Creating account…").click({ force: true });
  await nameIn(page).press("Enter");
  await passkey.refuse();
  await expect(app.button("Try again")).toBeVisible();
  expect(asked(site)).toBe(1);
});

for (const [route, action, title] of [
  ["create", "Create account", "Plan and log your workouts"],
  ["join/some-invite", "Create passkey and join", "Join Formline"],
] as const)
  test(`closing the passkey prompt keeps the name and the place: ${route}`, async ({
    site,
    page,
  }) => {
    asksForPasskeys(site);
    const passkey = await prompt(page);
    const app = new Device(page, site.url);
    await page.goto(`${site.url}#/${route}`);
    await nameIn(page).fill("Zoë");
    const before = await top(page, action);
    await app.button(action).click();
    await passkey.refuse();
    await expect(page.getByRole("alert")).toContainText("nothing changed");
    // The same button in the same place, which now says what it does.
    expect(await top(page, "Try again")).toBe(before);
    await expect(nameIn(page)).toHaveValue("Zoë");
    expect(page.url()).toBe(`${site.url}#/${route}`);

    // Looking at signing in and coming back keeps them too.
    await app.button("Sign in").click();
    await expect(app.heading("Sign in")).toBeVisible();
    if (route === "create") await page.goBack();
    // Back does not lead to a code (tests/admin.spec.ts), but its link does.
    else await page.evaluate((to) => (location.hash = to), `#/${route}`);
    await expect(app.heading(title)).toBeVisible();
    await expect(nameIn(page)).toHaveValue("Zoë");
    expect(page.url()).toBe(`${site.url}#/${route}`);

    await app.button(action).click();
    await passkey.refuse();
    await expect(app.button("Try again")).toBeVisible();
    expect(asked(site)).toBe(2);
  });

test("closing the prompt of a recovery link allows another try", async ({
  site,
  page,
}) => {
  asksForPasskeys(site);
  const passkey = await prompt(page);
  const app = new Device(page, site.url);
  await page.goto(`${site.url}#/recover/some-code`);
  const before = await top(page, "Create new passkey");
  await app.button("Create new passkey").click();
  await passkey.refuse();
  await expect(app.button("Try again")).toBeVisible();
  expect(await top(page, "Try again")).toBe(before);
  expect(page.url()).toBe(`${site.url}#/recover/some-code`);
  await expect(page.getByText("Existing passkeys and devices")).toBeVisible();
});

test("a dead recovery link leads away from its code", async ({
  site,
  page,
}) => {
  open(site, (url) =>
    url.endsWith("/options")
      ? { status: 404, body: { error: "code_invalid" } }
      : undefined,
  );
  await prompt(page);
  const app = new Device(page, site.url);
  await page.goto(`${site.url}#/recover/dead-code`);
  await app.button("Create new passkey").click();
  await expect(app.heading("This recovery link doesn’t work")).toBeFocused();
  await expect(page.getByRole("button")).toHaveText(["Sign in"]);
  await app.button("Sign in").click();
  await expect(app.heading("Sign in")).toBeVisible();
  expect(page.url()).not.toContain("dead-code");
  expect(
    await page.evaluate(
      () => JSON.stringify(history.state) + JSON.stringify(localStorage),
    ),
  ).not.toContain("dead-code");
});

test("too many sign-ups today does not offer the same again first", async ({
  site,
  page,
}) => {
  open(site, (url) =>
    url.endsWith("/options")
      ? { status: 429, body: { error: "sign_up_limit" } }
      : undefined,
  );
  await prompt(page);
  const app = new Device(page, site.url);
  await app.open();
  await nameIn(page).fill("Zoë");
  await app.button("Create account").click();
  await expect(page.getByRole("alert")).toContainText("Try tomorrow");
  await expect(page.locator(".ui-primary")).toHaveText(
    "Sign in with a passkey",
  );
  await expect(app.button("Try again")).toHaveCount(0);
});

test("account screens hold large text on a small phone", async ({
  site,
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() =>
    addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.fontSize = "200%";
    }),
  );
  asksForPasskeys(site);
  const passkey = await prompt(page);
  const app = new Device(page, site.url);
  for (const [route, action] of [
    ["create", "Create account"],
    ["join/abc", "Create passkey and join"],
    ["recover/abc", "Create new passkey"],
    ["signin", "Sign in with a passkey"],
  ]) {
    await page.goto(`${site.url}#/${route}`);
    await expect(app.button(action)).toBeVisible();
    if (await nameIn(page).count()) await nameIn(page).fill("Zoë");
    await app.button(action).click();
    await passkey.refuse();
    await app.button("Try again").scrollIntoViewIfNeeded();
    await expect(app.button("Try again")).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  }
});

test.describe("signed in", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Only Chrome has a passkey authenticator for tests",
  );

  test("changing your mind about signing out or restoring changes nothing", async ({
    site,
    device,
  }) => {
    const ann = await device();
    await ann.join(site.firstLink, "Owner");
    const days = await ann.setup.shortPlan(1);
    await ann.train(days[0]);
    await ann.expectStatus(/^Backed up/);
    await ann.train(days[1]);
    await ann.expectStatus(/^Backed up/);
    await ann.manage();
    const before = site.seen.filter(({ method }) => method !== "GET").length;
    for (const [open, sheet] of [
      ["Sign out", "Sign out?"],
      ["Sign out everywhere", "Sign out everywhere?"],
      [/^Restore this copy/, "Restore this copy?"],
      ["Delete account", "Delete your account?"],
    ] as const)
      for (const leave of ["Cancel", "Escape"]) {
        const opener = ann.page.getByRole("button", {
          name: open,
          exact: true,
        });
        await opener.click();
        const question = ann.sheet(sheet);
        await expect(question).toBeVisible();
        // The answer with a consequence never looks like a plain next step.
        await expect(question.locator(".ui-danger")).toHaveCount(1);
        await expect(question.locator(".ui-primary")).toHaveCount(0);
        if (leave === "Escape") await ann.page.keyboard.press("Escape");
        else await question.getByRole("button", { name: leave }).click();
        await expect(question).toBeHidden();
        await expect(opener).toBeFocused();
      }
    expect(site.seen.filter(({ method }) => method !== "GET")).toHaveLength(
      before,
    );
    await ann.reload();
    await expect(ann.heading("Account")).toBeVisible();
    expect(await ann.workouts()).toBe(2);
  });

  test("a sign-up switch that could not be changed stays where it was", async ({
    site,
    device,
  }) => {
    const ann = await device();
    await ann.join(site.firstLink, "Owner");
    await ann.setup.shortPlan(1);
    await ann.tab("Settings");
    await ann.button("Admin").click();
    const section = ann.region("New accounts");
    const toggle = section.getByRole("switch");
    await expect(toggle).toBeChecked();
    site.fault = ({ method, url }) =>
      method !== "GET" && url!.includes("sign-up") ? "drop" : undefined;
    await toggle.click();
    await expect(section.getByRole("alert")).toContainText("didn’t answer");
    await expect(toggle).toBeChecked();
    await expect(section).toContainText("No invite needed");
    site.fault = () => undefined;
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(section.getByRole("alert")).toHaveCount(0);
  });

  test("a link that cannot be copied is selected instead", async ({
    site,
    device,
  }) => {
    const ann = await device();
    await ann.page.addInitScript(() => {
      navigator.clipboard.writeText = () =>
        Promise.reject(new Error("not allowed"));
      navigator.share = () =>
        Promise.reject(new DOMException("closed", "AbortError"));
    });
    await ann.join(site.firstLink, "Owner");
    await ann.setup.shortPlan(1);
    await ann.tab("Settings");
    await ann.button("Admin").click();
    await ann.button("Create invite").click();
    const link = ann.page.getByTestId("secret-link");
    const text = await link.innerText();
    const share = ann.button("Share");
    if (await share.count()) {
      // Closing the share sheet is not a fault.
      await share.click();
      await expect(ann.sheet("Send invite").getByRole("alert")).toHaveCount(0);
    }
    await ann.button("Copy").click();
    await expect(ann.sheet("Send invite").getByRole("alert")).toContainText(
      "copy it from there",
    );
    expect(await ann.page.evaluate(() => getSelection()!.toString())).toBe(
      text,
    );
  });

  test("a recovery link that worked is not behind Back", async ({
    site,
    device,
  }) => {
    const ann = await device();
    await ann.join(site.firstLink, "Owner");
    await ann.setup.shortPlan(1);
    await ann.tab("Settings");
    await ann.button("Admin").click();
    await ann.button("Recovery link for Owner").click();
    // It destroys nothing, so it does not look as if it did.
    const question = ann.sheet("Let Owner back in?");
    await expect(
      question.getByRole("button", { name: "Create recovery link" }),
    ).toHaveClass("ui-primary");
    await expect(question.locator(".ui-danger")).toHaveCount(0);
    await ann.confirm("Let Owner back in?", "Create recovery link");
    const link = await ann.page.getByTestId("secret-link").innerText();
    const laptop = await device();
    await laptop.page.goto(link);
    await laptop.button("Create new passkey").click();
    await expect(laptop.heading("Account")).toBeVisible({ timeout: 20_000 });
    const code = link.split("/").at(-1)!;
    expect(laptop.page.url()).not.toContain(code);
    expect(
      await laptop.page.evaluate(
        () => JSON.stringify(history.state) + JSON.stringify(localStorage),
      ),
    ).not.toContain(code);
    // Back leaves Formline, because the link's place was taken over.
    await laptop.page.goBack().catch(() => null);
    expect(laptop.page.url()).not.toContain(code);
    await expect(laptop.heading("Recover account")).toHaveCount(0);
  });

  test("two logs never interrupt a workout, and the workout is kept", async ({
    site,
    device,
  }) => {
    const phone = await device();
    await phone.join(site.firstLink, "Owner");
    const days = await phone.setup.shortPlan(1);
    await phone.train(days[0]);
    await phone.expectStatus(/^Backed up/);
    const laptop = await device();
    await phone.passkeys.copyTo(laptop.passkeys);
    await laptop.open();
    await laptop.signIn();
    await expect(laptop.page.getByRole("navigation")).toBeVisible();
    await laptop.readyOffline();
    await site.stop();
    await laptop.tab("Today");
    await laptop.start(days[1].name);
    await laptop.workout.log(1, { kg: "50", reps: "10", rir: "2" });
    await site.start();
    await phone.train(days[1], "80");
    await phone.expectStatus(/^Backed up/);

    // The server's answer arrives during the workout, and asks nothing.
    const uploads = site.seen.length;
    await laptop.reload();
    await expect(laptop.workout.screen).toBeVisible();
    await expect.poll(() => site.seen.length).toBeGreaterThan(uploads);
    await laptop.page.waitForTimeout(1000);
    const question = laptop.sheet("Choose what to keep");
    await expect(question).toBeHidden();
    await expect(laptop.workout.screen).toBeVisible();

    for (const [i, lift] of days[1].lifts.entries())
      for (let n = i ? 1 : 2; n <= lift.sets; n++)
        await laptop.workout.log(n, { kg: "50", reps: "10", rir: "2" });
    await laptop.workout.finish();
    await expect(laptop.workout.summary(days[1].name)).toBeVisible();
    await expect(question).toBeHidden();
    await laptop.button("Done").click();
    await expect(question).toBeVisible();
    await question
      .getByRole("button", { name: /^Keep this device’s log/ })
      .click();
    await laptop.expectStatus(/^Backed up/);
    expect(await laptop.workouts()).toBe(2);
    expect(JSON.stringify((await laptop.exportBackup()).data)).toContain(
      '"kg":50',
    );
  });
});
