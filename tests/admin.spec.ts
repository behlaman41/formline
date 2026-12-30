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
/** Nothing is wider than the page, nor cut off by the card it is in. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll(".fl-card, .ui-sheet")].every(
        ({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth,
      ),
  );
/** Every address that Back leads to from here, up to the first. */
async function behind(page: Page) {
  const addresses: string[] = [];
  for (let i = await page.evaluate(() => history.length); i > 1; i--) {
    if (!(await page.goBack())) await page.waitForTimeout(300);
    if (page.url() === "about:blank") break;
    addresses.push(page.url());
  }
  return addresses;
}
/** Notes every heading from the next load on, also one that is gone at once. */
const recordHeadings = (page: Page) =>
  page.addInitScript(() => {
    const headings: string[] = [];
    Object.assign(window, { headings });
    new MutationObserver(() => {
      const text = document.querySelector("h1")?.textContent;
      if (text && headings.at(-1) !== text) headings.push(text);
    }).observe(document, { childList: true, subtree: true });
  });
const shown = (page: Page) =>
  page.evaluate(() => Reflect.get(window, "headings") as string[]);
const setSignUps = async (owner: Person, enabled: boolean) =>
  expect(
    (await owner.send("PUT", "/api/sign-up/settings", { enabled })).status,
  ).toBe(200);

async function signIn(app: App) {
  await app.page.goto(`${app.url}#/signin`);
  await app.button("Sign in with a passkey").click();
  await expect(app.heading("How do you want to start?")).toBeVisible({
    timeout: 20_000,
  });
}
/** Takes the only open invite back, and says yes to that. */
async function withdraw(app: App) {
  await app.button(/^Withdraw the invite/).click();
  await app
    .sheet("Withdraw this invite?")
    .getByRole("button", { name: "Withdraw invite" })
    .click();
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
  await withdraw(app);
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
  await recordHeadings(page);
  await page.goto(`${site.url}healthz`);
  await page.goto(`${site.url}#/people`);
  await expect(app.heading("Settings")).toBeVisible();
  await expect(app.region("Account")).toContainText("Bob");
  await expect(app.button("Admin")).toHaveCount(0);
  expect(await shown(page)).not.toContain("Admin");
  expect(panelAsked()).toEqual([]);

  // And if the server cannot be asked, there is nothing either.
  site.fault = ({ url }) => (url === "/api/session" ? "drop" : undefined);
  await page.goto(`${site.url}healthz`);
  await page.goto(`${site.url}#/people`);
  await expect(page.getByRole("alert")).toContainText("Couldn’t load");
  await expect(app.heading("Formline didn’t answer")).toBeVisible();
  await expect(app.heading("One moment")).toHaveCount(0);
  expect(panelAsked()).toEqual([]);
});

test("an invite that was used in the meantime brings the new person along", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const forEve = await inviteFrom(asha);
  const app = await phone(asha);
  await panel(app);
  const people = list(app.page, "People").getByRole("listitem");
  const places = app.region("New accounts");
  await expect(people).toHaveCount(1);
  await expect(places).toContainText("1 of 50 places used");

  await person(site).join(codeIn(forEve), "Eve");
  await withdraw(app);
  await expect(app.region("Invites").getByRole("alert")).toContainText(
    "already used this invite",
  );
  await expect(list(app.page, "Past invites")).toContainText("Used by Eve");
  await expect(people).toHaveCount(2);
  await expect(people.nth(1)).toContainText("Eve");
  await expect(places).toContainText("2 of 50 places used");

  // The same when it only comes to light with the next invite.
  const forMax = await inviteFrom(asha);
  await person(site).join(codeIn(forMax), "Max");
  await app.button("Create invite").click();
  await expect(link(app.page)).toBeVisible();
  await app.page.keyboard.press("Escape");
  await expect(list(app.page, "Past invites")).toContainText("Used by Max");
  await expect(people).toHaveCount(3);
  await expect(places).toContainText("3 of 50 places used");
});

test("the sign-up switch shows what the server answered, without asking again", async ({
  site,
  phone,
}) => {
  const app = await phone(await admin(site));
  await panel(app);
  const places = app.region("New accounts");
  const toggle = places.getByRole("switch");
  await expect(toggle).toBeChecked();
  site.fault = ({ url, method }) =>
    method === "GET" && url === "/api/sign-up/settings" ? "drop" : undefined;
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(places).toContainText("Invite only");
  await expect(places.getByRole("alert")).toHaveCount(0);
  expect(await site.ops("sign-ups")).toContain("Sign-ups are off");
});

test("withdrawing without a connection says so once, and changes nothing", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  await inviteFrom(asha);
  const app = await phone(asha);
  await panel(app);
  const invites = app.region("Invites");
  const button = app.button(/^Withdraw the invite/);
  await expect(button).toBeVisible();
  site.fault = ({ url }) =>
    url?.startsWith("/api/invites") ? "drop" : undefined;
  await withdraw(app);
  await expect(invites.getByRole("alert")).toContainText("didn’t answer");
  await expect(button).toBeEnabled();
  await expect(invites.getByRole("alert")).toHaveCount(1);
  site.fault = () => undefined;
  await withdraw(app);
  await expect(app.page.getByText("No invites waiting.")).toBeVisible();
  await expect(invites.getByRole("alert")).toHaveCount(0);
});

test("a withdrawal goes on showing while a recovery link is asked for", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  await inviteFrom(asha);
  const app = await phone(asha);
  await panel(app);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  site.fault = ({ method }) => (method === "DELETE" ? held : undefined);
  await withdraw(app);
  const row = list(app.page, "Open invites").getByRole("listitem");
  await expect(row).toContainText("Withdrawing…");
  await app.button("Recovery link for Asha").click();
  await expect(app.sheet("Let Asha back in?")).toBeVisible();
  await expect(row).toContainText("Withdrawing…");
  answer();
  await expect(row).toHaveText("No invites waiting.");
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
  await expect(app.heading("How do you want to start?")).toBeVisible();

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
  await expect(installed.heading("How do you want to start?")).toBeVisible({
    timeout: 20_000,
  });
  // No guide to where they already are.
  await installed.page.goto(`${site.url}#/install`);
  await expect(installed.heading("How do you want to start?")).toBeVisible();
});

test("with sign-ups closed, an invite and the installed iPhone app still work", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  await setSignUps(asha, false);
  const bob = person(site);
  const app = await phone(bob, { userAgent: IPHONE });
  await join(app, await inviteFrom(asha), "Bob");
  await expect(app.heading("Put Formline on your Home Screen")).toBeVisible();

  const installed = await phone(bob, { userAgent: IPHONE });
  await installed.page.addInitScript(() =>
    Object.defineProperty(navigator, "standalone", { value: true }),
  );
  await installed.open();
  await expect(installed.heading("Sign in")).toBeVisible();
  await expect(installed.button("Sign in with a passkey")).toBeVisible();
  await expect(installed.button("Create account")).toHaveCount(0);
  await expect(installed.page.getByRole("textbox")).toHaveCount(0);
  await installed.button("Sign in with a passkey").click();
  await expect(installed.heading("How do you want to start?")).toBeVisible({
    timeout: 20_000,
  });
});

for (const [what, spoil] of [
  [
    "used",
    async (site: AccountServer, _: Person, code: string) =>
      expect((await person(site).join(code, "Eve")).status).toBe(201),
  ],
  [
    "withdrawn",
    async (_: AccountServer, owner: Person) => {
      const [{ id }] = (await owner.get("/api/invites")).body.invites;
      const { status } = await owner.send("DELETE", `/api/invites/${id}`);
      expect(status).toBe(204);
    },
  ],
] as const)
  test(`an invite that is ${what} while its page is open says so`, async ({
    site,
    phone,
  }) => {
    const asha = await admin(site);
    await setSignUps(asha, false);
    const invite = await inviteFrom(asha);
    const app = await phone(person(site), { userAgent: IPHONE });
    const { page } = app;
    await page.goto(invite);
    await expect(app.heading("Asha invited you to Formline")).toBeVisible();
    await spoil(site, asha, codeIn(invite));
    await page.getByRole("textbox", { name: "Your name" }).fill("Bob");
    await app.button("Create passkey and join").click();
    await expect(app.heading("This invite doesn’t work")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Ask for a new one");
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await expect(app.button("Create account")).toHaveCount(0);
    await app.button("Sign in").click();
    await expect(app.heading("Sign in")).toBeVisible();
    expect((await behind(page)).join()).not.toContain(codeIn(invite));
  });

test("Back never leads to a code, whichever way someone left its page", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const bob = person(site);
  const invite = await inviteFrom(asha);
  // Where they were before. Its Back entry shows that Back was really tried.
  const start = async (app: App, address: string) => {
    await app.page.goto(`${site.url}healthz`);
    await app.page.goto(address);
  };
  const forgets = async (app: App, address: string) => {
    const addresses = await behind(app.page);
    expect(addresses).toContain(`${site.url}healthz`);
    expect(addresses.join()).not.toContain(codeIn(address));
  };

  // By signing in instead, which leaves the invite as good as it was.
  const ashas = await phone(asha);
  await start(ashas, invite);
  await ashas.button("Sign in").click();
  await ashas.button("Sign in with a passkey").click();
  await expect(ashas.heading("How do you want to start?")).toBeVisible();
  await forgets(ashas, invite);

  // By joining.
  const bobs = await phone(bob, { userAgent: IPHONE });
  await start(bobs, invite);
  await bobs.page.getByRole("textbox", { name: "Your name" }).fill("Bob");
  await bobs.button("Create passkey and join").click();
  await expect(bobs.heading("Put Formline on your Home Screen")).toBeVisible();
  await bobs.button("Continue in the browser").click();
  await expect(bobs.heading("How do you want to start?")).toBeVisible();
  await forgets(bobs, invite);

  const recovery = async () => {
    const { accounts } = (await asha.get("/api/accounts")).body;
    const { id } = accounts.find(
      ({ displayName }: { displayName: string }) => displayName === "Bob",
    );
    const path = `/api/accounts/${id}/recovery`;
    const { status, body } = await asha.send("POST", path, {});
    expect(status).toBe(201);
    return body.link as string;
  };
  // By signing in instead of recovering.
  const second = await phone(bob);
  const spare = await recovery();
  await start(second, spare);
  await second.button("Sign in instead").click();
  await second.button("Sign in with a passkey").click();
  await expect(second.heading("How do you want to start?")).toBeVisible();
  await forgets(second, spare);

  // By recovering.
  const third = await phone(bob);
  const last = await recovery();
  await start(third, last);
  await third.button("Create new passkey").click();
  await expect(third.heading("Account")).toBeVisible();
  await forgets(third, last);
});

test("the guide waits until it is known who is here", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const bob = person(site);
  const app = await phone(bob, { userAgent: IPHONE });
  const { page } = app;
  await recordHeadings(page);
  const guide = "Put Formline on your Home Screen";
  await join(app, await inviteFrom(asha), "Bob");
  await expect(app.heading(guide)).toBeVisible();

  // Signed in, on a phone that forgot everything it can look up quickly.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(app.heading(guide)).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(3);
  expect(page.url()).toBe(`${site.url}#/install`);

  // Signed out, on a phone that remembers a site with accounts.
  const other = await phone(bob, { userAgent: IPHONE });
  await other.open();
  await expect(other.heading("Plan and log your workouts")).toBeVisible();
  await recordHeadings(other.page);
  await other.page.goto(`${site.url}healthz`);
  await other.page.goto(`${site.url}#/install`);
  await expect(other.heading("Plan and log your workouts")).toBeVisible();
  expect(await shown(other.page)).not.toContain(guide);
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
  await expect(app.heading("How do you want to start?")).toBeVisible();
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
  await expect(app.heading("How do you want to start?")).toBeVisible();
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
  await expect(app.heading("How do you want to start?")).toBeVisible();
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
  // Two admins, and invites of every kind that there is to show.
  const second = person(site);
  await second.join(codeIn(await inviteFrom(asha)), "Maximiliana’s laptop");
  await site.ops("make-admin", second.account!);
  await inviteFrom(asha);
  const [{ id }] = (await asha.get("/api/invites")).body.invites;
  await asha.send("DELETE", `/api/invites/${id}`);
  await inviteFrom(asha);
  await setSignUps(asha, false);
  const app = await phone(asha, small);
  await panel(app);
  await twice(app.page);
  await expect(
    list(app.page, "People").getByText("(admin)", { exact: false }),
  ).toHaveCount(2);
  await expect(app.button(/^Withdraw the invite/)).toBeVisible();
  await expect(
    list(app.page, "Past invites").getByRole("listitem"),
  ).toContainText(["Withdrawn", "Used by Maximiliana’s laptop"]);
  expect(await fits(app.page)).toBe(true);
  await app.button("Create invite").click();
  const whatsApp = app.page.getByRole("link", { name: "Send on WhatsApp" });
  await expect(whatsApp).toBeInViewport({ ratio: 1 });
  expect(await fits(app.page)).toBe(true);

  const invite = await link(app.page).innerText();
  const inside = await phone(person(site), { ...small, userAgent: WHATSAPP });
  await inside.page.goto(invite);
  await twice(inside.page);
  await expect(inside.heading("Open this in Safari")).toBeVisible();
  await inside.button("Copy link").scrollIntoViewIfNeeded();
  await expect(inside.button("Copy link")).toBeInViewport({ ratio: 1 });
  expect(await fits(inside.page)).toBe(true);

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
