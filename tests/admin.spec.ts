// The admin's panel, sending an invite, and what whoever gets it meets.
import type { BrowserContextOptions, Page } from "@playwright/test";
import { codeIn, type Device as Person } from "../server/testing/device.ts";
import { App } from "./support/app";
import { type AccountServer, expect, test as base } from "./support/accounts";
import {
  admin,
  inviteFrom,
  person,
  softPasskeys,
} from "./support/soft-passkeys";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const WHATSAPP = `${IPHONE.split(" Version")[0]} Mobile/15E148 WhatsApp/25.1`;
const ANDROID =
  "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";

interface Fixtures {
  /** A browser of this person's, with their passkeys. */
  phone: (whose: Person, options?: BrowserContextOptions) => Promise<App>;
}
const test = base.extend<Fixtures>({
  phone: async ({ browser, contextOptions, site }, use) => {
    const opened: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    await use(async (whose, options) => {
      const context = await browser.newContext({
        ...contextOptions,
        ...options,
      });
      opened.push(context);
      const page = await context.newPage();
      await softPasskeys(page, whose.authenticator);
      return new App(page, site.url);
    });
    for (const context of opened) await context.close();
  },
});

const link = (page: Page) => page.getByTestId("secret-link");
const list = (page: Page, name: string) => page.getByRole("list", { name });
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function signIn(app: App) {
  await app.page.goto(`${app.url}#/signin`);
  await app.button("Sign in with a passkey").click();
  await expect(app.heading("Choose your goal")).toBeVisible({
    timeout: 20_000,
  });
}
/** Signed in with a plan, on the admin's own screen. */
async function panel(app: App) {
  await signIn(app);
  await app.setup.shortPlan(1);
  await app.tab("Settings");
  await app.button("Admin").click();
  await expect(app.heading("Admin")).toBeVisible();
}
async function join(app: App, from: string, name: string) {
  await app.page.goto(from);
  await app.page.getByRole("textbox", { name: "Your name" }).fill(name);
  await app.button("Create passkey and join").click();
}

test("the admin sees who is here, how they came, and every invite", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const used = await inviteFrom(asha);
  await person(site).join(codeIn(used), "Bob");
  await person(site).signUp("Cleo");
  const app = await phone(asha);
  await panel(app);

  const people = list(app.page, "People").getByRole("listitem");
  await expect(people).toHaveCount(3);
  await expect(people.nth(0)).toContainText("Asha (admin)");
  await expect(people.nth(1)).toContainText(
    /Bob.*Joined by invite .+, last seen \d/s,
  );
  await expect(people.nth(2)).toContainText(
    /Cleo.*Signed up without an invite .+, last seen \d/s,
  );
  await expect(app.region("New accounts")).toContainText("3 of 50 places used");
  await expect(
    list(app.page, "Past invites").getByRole("listitem"),
  ).toContainText(["Used by Bob"]);
  await expect(app.page.getByText("No invites waiting.")).toBeVisible();

  await app.button("Create invite").click();
  const made = await link(app.page).innerText();
  await app.sheet("Send invite").getByRole("button", { name: "Close" }).click();
  const waiting = list(app.page, "Open invites").getByRole("listitem");
  await expect(waiting).toContainText(["Waiting"]);
  await app.button(/^Withdraw the invite/).click();
  await expect(app.page.getByText("No invites waiting.")).toBeVisible();
  await expect(
    list(app.page, "Past invites").getByRole("listitem"),
  ).toHaveCount(2);
  await expect(list(app.page, "Past invites")).toContainText("Withdrawn");
  expect((await person(site).join(codeIn(made), "Eve")).status).toBe(404);
});

test("an invite goes to WhatsApp, the share sheet or the clipboard, in the admin’s own words", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const app = await phone(asha);
  const { page } = app;
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    Object.assign(window, { sent });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: unknown) => void sent.push(data),
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void sent.push(text) },
    });
  });
  const opened: string[] = [];
  await page.context().route("https://wa.me/**", (route) => {
    opened.push(route.request().url());
    return route.fulfill({ body: "WhatsApp" });
  });
  await panel(app);
  await app.button("Create invite").click();
  const words = page.getByRole("textbox", { name: "Message" });
  await expect(words).toHaveValue(/iPhone: .*Safari.*“Add to Home Screen”/);
  await expect(words).toHaveValue(/Android: .*Chrome.*“Install”/);
  const first = await link(page).innerText();

  const own = "Hé & welcome?\n100% yours #1 💪";
  await words.fill(own);
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Send on WhatsApp" }).click();
  await (await popup).close();
  const [address] = opened;
  expect(new URL(address).searchParams.get("text")).toBe(`${own}\n\n${first}`);
  await app.button("Share").click();
  await app.button("Copy").click();
  await expect(app.button("Copied")).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "sent"))).toEqual([
    { text: `${own}\n\n${first}` },
    `${own}\n\n${first}`,
  ]);
  // What is changed after that is not what was copied.
  await words.fill(`${own}!`);
  await expect(app.button("Copy")).toBeVisible();
  await words.fill(own);

  // The words are there for the next invite, also after a launch. A link never is.
  const kept = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(await kept()).toContain("welcome");
  expect(await kept()).not.toContain(codeIn(first));
  await page.reload();
  await app.button("Create invite").click();
  await expect(words).toHaveValue(own);
  expect(await link(page).innerText()).not.toBe(first);
  await app.button("Use Formline’s wording").click();
  await expect(words).toHaveValue(/^I’d like you to have Formline/);
  expect(await kept()).not.toContain("welcome");
});

test("closing the share sheet is no fault, and without one there are two ways", async ({
  site,
  phone,
}) => {
  const app = await phone(await admin(site));
  await app.page.addInitScript(() => {
    Reflect.deleteProperty(Navigator.prototype, "share");
  });
  await panel(app);
  await app.button("Create invite").click();
  await expect(app.button("Copy")).toBeVisible();
  await expect(app.button("Share")).toHaveCount(0);
  await app.page.evaluate(() =>
    Object.assign(Navigator.prototype, {
      share: () => Promise.reject(new DOMException("closed", "AbortError")),
    }),
  );
  await app.page.keyboard.press("Escape");
  await app.button("Create invite").click();
  await app.button("Share").click();
  await expect(app.sheet("Send invite").getByRole("alert")).toHaveCount(0);
});

test("nobody but the admin finds the panel, whatever the device says", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const bob = person(site);
  await bob.join(codeIn(await inviteFrom(asha)), "Bob");
  const app = await phone(bob);
  const { page } = app;
  const panelAsked = () =>
    site.seen.filter(({ path }) =>
      /^\/api\/(accounts|invites|sign-up)/.test(path),
    );

  // Signed out, the address leads to the first screen.
  await page.goto(`${site.url}#/people`);
  await expect(app.heading("Plan and log your workouts")).toBeVisible();
  await signIn(app);
  await app.setup.shortPlan(1);
  await app.saved();
  site.seen = [];

  // The device's own record says that Bob is an admin. Only the server counts.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("formline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result
            .transaction("snapshots", "readwrite")
            .objectStore("snapshots");
          const read = store.get("sync");
          read.onsuccess = () => {
            const record = read.result;
            record.signedIn.isAdmin = true;
            store.put(record, "sync").onsuccess = () => {
              open.result.close();
              resolve();
            };
          };
        };
      }),
  );
  const shown = () =>
    page.evaluate(() => Reflect.get(window, "headings") as string[]);
  await page.addInitScript(() => {
    const headings: string[] = [];
    Object.assign(window, { headings });
    new MutationObserver(() => {
      const text = document.querySelector("h1")?.textContent;
      if (text && headings.at(-1) !== text) headings.push(text);
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`${site.url}healthz`);
  await page.goto(`${site.url}#/people`);
  await expect(app.heading("Settings")).toBeVisible();
  await expect(app.region("Account")).toContainText("Bob");
  await expect(app.button("Admin")).toHaveCount(0);
  expect(await shown()).not.toContain("Admin");
  expect(panelAsked()).toEqual([]);

  // And if the server cannot be asked, there is nothing either.
  site.fault = ({ url }) => (url === "/api/session" ? "drop" : undefined);
  await page.goto(`${site.url}healthz`);
  await page.goto(`${site.url}#/people`);
  await expect(page.getByRole("alert")).toContainText("Couldn’t load");
  expect(panelAsked()).toEqual([]);
});

test("someone who stops being an admin loses the panel", async ({
  site,
  phone,
}) => {
  const app = await phone(await admin(site));
  await panel(app);
  await expect(list(app.page, "People")).toBeVisible();
  const session = await app.page.evaluate(async () =>
    (await fetch("/api/session")).json(),
  );
  session.account.isAdmin = false;
  site.fault = ({ url }) =>
    url === "/api/session"
      ? { status: 200, body: session }
      : /^\/api\/(accounts|invites|sign-up)/.test(url!)
        ? { status: 403, body: { error: "admin_only" } }
        : undefined;
  await app.button("Settings").click();
  await app.button("Admin").click();
  await expect(app.heading("Settings")).toBeVisible();
  await expect(app.button("Admin")).toHaveCount(0);
});

test("on an iPhone: let in by name, an account, then the Home Screen, then the same passkey", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const invite = await inviteFrom(asha);
  const bob = person(site);
  const app = await phone(bob, { userAgent: IPHONE });
  const { page } = app;
  await page.goto(invite);
  await expect(app.heading("Asha invited you to Formline")).toBeVisible();
  await join(app, invite, "Bob");
  await expect(app.heading("Put Formline on your Home Screen")).toBeVisible();
  // The code is used up and gone, also from Back.
  expect(page.url()).toBe(`${site.url}#/install`);
  const steps = page.getByRole("listitem");
  await expect(steps).toContainText([
    "Share",
    "Add to Home Screen",
    "Sign in with a passkey",
  ]);
  await page.reload();
  await expect(steps).toHaveCount(3);
  await app.button("Continue in the browser").click();
  await expect(app.heading("Choose your goal")).toBeVisible();

  // Tapped again in the chat.
  await page.goto(invite);
  await expect(app.heading("You’re already in")).toBeVisible();
  await expect(page.getByText("signed in as Bob")).toBeVisible();
  await app.button("Add to Home Screen").click();
  await expect(steps).toHaveCount(3);

  // The installed app has nothing of Safari's, and starts with signing in.
  const installed = await phone(bob, { userAgent: IPHONE });
  await installed.page.addInitScript(() =>
    Object.defineProperty(navigator, "standalone", { value: true }),
  );
  await installed.open();
  await expect(installed.heading("Sign in")).toBeVisible();
  await expect(installed.button("Create account")).toBeVisible();
  await installed.button("Sign in with a passkey").click();
  await expect(installed.heading("Choose your goal")).toBeVisible({
    timeout: 20_000,
  });
  // No guide to where they already are.
  await installed.page.goto(`${site.url}#/install`);
  await expect(installed.heading("Choose your goal")).toBeVisible();
});

test("on Android: one tap where Chrome offers it, else the menu", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const bob = person(site);
  const app = await phone(bob, { userAgent: ANDROID });
  const { page } = app;
  await join(app, await inviteFrom(asha), "Bob");
  await expect(app.heading("Put Formline on your Home Screen")).toBeVisible();
  await expect(page.getByRole("listitem")).toContainText([
    "browser menu",
    "Add to Home screen",
    "new icon",
  ]);
  const offer = (outcome: string) =>
    page.evaluate((outcome) => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.assign(event, {
        prompt: async () => {},
        userChoice: Promise.resolve({ outcome }),
      });
      dispatchEvent(event);
    }, outcome);
  await offer("dismissed");
  await expect(page.getByRole("listitem")).toHaveCount(0);
  await app.button("Install Formline").click();
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await offer("accepted");
  await app.button("Install Formline").click();
  await expect(app.heading("Formline is on your phone")).toBeVisible();
  await app.button("Continue here").click();
  await expect(app.heading("Choose your goal")).toBeVisible();
});

test("on a computer, joining leads straight into the app", async ({
  site,
  phone,
}) => {
  const app = await phone(person(site), {
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  });
  await join(app, await inviteFrom(await admin(site)), "Bob");
  await expect(app.heading("Choose your goal")).toBeVisible();
});

test("inside another app, the link is taken to the real browser", async ({
  site,
  phone,
}) => {
  const invite = await inviteFrom(await admin(site));
  const app = await phone(person(site), { userAgent: WHATSAPP });
  const { page } = app;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) =>
          void Object.assign(window, { copied: text }),
      },
    });
  });
  site.seen = [];
  await page.goto(invite);
  await expect(app.heading("Open this in Safari")).toBeVisible();
  await expect(page.getByText("You’re inside WhatsApp now.")).toBeVisible();
  await app.button("Copy link").click();
  expect(await page.evaluate(() => Reflect.get(window, "copied"))).toBe(invite);
  // Looking at it uses nothing up, and a wrong guess is no dead end.
  expect(site.seen).toEqual([]);
  await app.button("Continue here").click();
  await expect(app.heading("Asha invited you to Formline")).toBeVisible();
});

test("without the inviter’s name, the invite works as before", async ({
  site,
  phone,
}) => {
  const invite = await inviteFrom(await admin(site));
  const app = await phone(person(site));
  site.fault = ({ url }) =>
    url === "/api/join/invite"
      ? { status: 404, body: { error: "not_found" } }
      : undefined;
  await join(app, invite, "Bob");
  await expect(app.heading("Choose your goal")).toBeVisible();
});

test("every new screen fits 320 with text twice as large", async ({
  site,
  phone,
}) => {
  const small = { viewport: { width: 320, height: 568 } };
  const twice = (page: Page) =>
    page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
  const asha = await admin(site, "Maximiliana Featherstonehaugh");
  const app = await phone(asha, small);
  await panel(app);
  await twice(app.page);
  await expect(list(app.page, "People")).toBeVisible();
  expect(await fits(app.page)).toBe(true);
  await app.button("Create invite").click();
  const whatsApp = app.page.getByRole("link", { name: "Send on WhatsApp" });
  await expect(whatsApp).toBeInViewport({ ratio: 1 });
  expect(await fits(app.page)).toBe(true);

  const invite = await link(app.page).innerText();
  const guest = await phone(person(site), { ...small, userAgent: IPHONE });
  await guest.page.goto(invite);
  await twice(guest.page);
  await expect(guest.button("Create passkey and join")).toBeVisible();
  expect(await fits(guest.page)).toBe(true);
  await guest.page.getByRole("textbox", { name: "Your name" }).fill("Bob");
  await guest.button("Create passkey and join").click();
  await expect(guest.page.getByRole("listitem")).toHaveCount(3);
  expect(await fits(guest.page)).toBe(true);
});
