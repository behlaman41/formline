// Notifications against the real server. The browser's push service is a stand-in
// here, so nothing leaves this computer: every message is due long after its
// test is over. The worker's own part is real.
import { createECDH, randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { SoftwareAuthenticator } from "../server/testing/authenticator";
import {
  type AccountServer,
  type Device,
  expect,
  test,
} from "./support/accounts";

// The one at the end adds a stylesheet in WebKit, which the site's policy
// refuses and the device fixture then reports. Traces have the pictures too.
test.use({ screenshot: "off" });

type Answer = "granted" | "denied" | "default";

/** Playwright's WebKit has no passkeys, so it borrows the server tests' own. */
async function lendPasskeys(page: Page, origin: string) {
  const provider = new SoftwareAuthenticator(origin);
  await page.exposeFunction("makePasskey", (options: any) =>
    provider.create(options),
  );
  await page.addInitScript(() => {
    const text = (buffer: BufferSource) =>
      btoa(String.fromCharCode(...new Uint8Array(buffer as ArrayBuffer)))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
    const bytes = (value: string) =>
      Uint8Array.from(
        atob(value.replaceAll("-", "+").replaceAll("_", "/")),
        (c) => c.charCodeAt(0),
      ).buffer;
    Object.assign(window, {
      PublicKeyCredential: class {
        static isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
      },
    });
    const create = async ({ publicKey }: CredentialCreationOptions) => {
      const made = await (window as any).makePasskey({
        challenge: text(publicKey!.challenge),
        rp: publicKey!.rp,
        user: { id: text(publicKey!.user.id) },
      });
      return {
        ...made,
        rawId: bytes(made.rawId),
        getClientExtensionResults: () => ({}),
        response: {
          clientDataJSON: bytes(made.response.clientDataJSON),
          attestationObject: bytes(made.response.attestationObject),
          getTransports: () => ["internal"],
        },
      };
    };
    Object.defineProperty(navigator, "credentials", { value: { create } });
  });
}

/** A browser whose person gives this answer when asked about notifications. */
async function browserWithPush(page: Page, answer: Answer) {
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  await page.addInitScript(
    ({ answer, p256dh, auth }) => {
      const load = (name: string) => localStorage.getItem(`test-${name}`);
      const bytes = (base64: string) =>
        Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
      const current = () => {
        const endpoint = load("endpoint");
        return (
          endpoint && {
            endpoint,
            options: { applicationServerKey: bytes(load("key")!) },
            getKey: (name: string) => bytes(name === "auth" ? auth : p256dh),
            unsubscribe: async () => {
              localStorage.removeItem("test-endpoint");
              return true;
            },
          }
        );
      };
      const pushManager = {
        getSubscription: async () => current() || null,
        subscribe: async ({ applicationServerKey }: any) => {
          localStorage.setItem(
            "test-key",
            btoa(String.fromCharCode(...applicationServerKey)),
          );
          localStorage.setItem(
            "test-endpoint",
            `https://fcm.googleapis.com/fcm/send/test-${crypto.randomUUID()}`,
          );
          return current();
        },
      };
      Object.defineProperty(
        ServiceWorkerRegistration.prototype,
        "pushManager",
        { configurable: true, value: pushManager },
      );
      Object.assign(window, {
        PushManager: class {},
        Notification: class {
          static get permission() {
            return load("permission") ?? "default";
          }
          static async requestPermission() {
            localStorage.setItem("test-permission", answer);
            return answer;
          }
        },
      });
    },
    {
      answer,
      p256dh: keys.getPublicKey("base64"),
      auth: randomBytes(16).toString("base64"),
    },
  );
}

async function withPush(site: AccountServer) {
  site.env = { VAPID_PRIVATE_KEY: randomBytes(32).toString("base64url") };
  await site.restart();
}

/** Someone with an account and a short plan. */
async function join(site: AccountServer, one: Device) {
  if (!one.passkeys) await lendPasskeys(one.page, site.origin);
  await one.join(site.firstLink, "Ann");
  return one.setup.shortPlan(1);
}

const section = (one: Device) => one.region("Notifications");
const rest = (one: Device) =>
  section(one).getByRole("switch", { name: /^Rest timer/ });
const reminder = (one: Device) =>
  section(one).getByRole("switch", { name: /^Workout reminder/ });

/** Every list that the page gives the server, newest last. */
function lists(page: Page, kind: "rest" | "reminder") {
  const sent: { title: string; body: string; when: string; open: string }[][] =
    [];
  page.on("request", (request) => {
    if (request.url().endsWith(`/api/push/items/${kind}`))
      sent.push(request.postDataJSON().items);
  });
  return sent;
}

test("both are off until someone turns them on, and stay as they were left", async ({
  site,
  device,
}) => {
  await withPush(site);
  const one = await device();
  await browserWithPush(one.page, "granted");
  const days = await join(site, one);
  const reminders = lists(one.page, "reminder");
  await one.tab("Settings");
  await expect(rest(one)).not.toBeChecked();
  await expect(reminder(one)).not.toBeChecked();
  await expect(section(one).getByLabel("Around")).toHaveCount(0);

  await reminder(one).click();
  await expect(reminder(one)).toBeChecked();
  await expect(rest(one)).not.toBeChecked();
  const time = section(one).getByLabel("Around");
  await expect(time).toHaveValue("17");
  await time.selectOption("6");
  await expect
    .poll(() => {
      const [first] = reminders.at(-1) ?? [];
      const at = first && new Date(first.when);
      return at && [at.getHours(), at.getMinutes()];
    })
    .toEqual([6, 0]);
  expect(reminders.at(-1)).toHaveLength(3);
  expect(reminders.at(-1)![0].title).toMatch(
    new RegExp(`^${days[0].name} · \\d+ min$`),
  );

  await rest(one).click();
  await expect(rest(one)).toBeChecked();
  await one.reload();
  await expect(rest(one)).toBeChecked();
  await expect(reminder(one)).toBeChecked();
  await expect(time).toHaveValue("6");

  await rest(one).click();
  await expect(rest(one)).not.toBeChecked();
  await reminder(one).click();
  await expect(reminder(one)).not.toBeChecked();
  await expect(time).toHaveCount(0);
  const address = () =>
    one.page.evaluate(() => localStorage.getItem("test-endpoint"));
  await expect.poll(address).toBeNull();
});

test("a rest is announced when it starts and called off when it is cut short", async ({
  site,
  device,
}) => {
  await withPush(site);
  const one = await device();
  await browserWithPush(one.page, "granted");
  const [day] = await join(site, one);
  await one.tab("Settings");
  await rest(one).click();
  await expect(rest(one)).toBeChecked();
  const rests = lists(one.page, "rest");
  await one.tab("Today");
  await one.start(day.name);
  await one.workout.log(1, { kg: "60", reps: "10", rir: "2" });
  await expect.poll(() => rests.at(-1)?.length).toBe(1);
  const [item] = rests.at(-1)!;
  expect(item).toMatchObject({ title: "Rest over", open: "#/workout" });
  expect(item.body).toMatch(new RegExp(`^${day.lifts[0].name} · 60 kg × \\d+`));
  expect(Date.parse(item.when)).toBeGreaterThan(Date.now() + 30_000);

  await one.button("Skip").click();
  await expect.poll(() => rests.at(-1)?.length).toBe(0);

  // A tap on one that did arrive leads from anywhere back to the workout.
  await one.page.goBack();
  await one.tab("Settings");
  await one.page.evaluate(() =>
    navigator.serviceWorker.dispatchEvent(
      new MessageEvent("message", { data: { formlineOpen: "#/workout" } }),
    ),
  );
  await expect(one.workout.screen).toBeVisible();
});

test("a no is respected, and Settings says how to change it", async ({
  site,
  device,
}) => {
  await withPush(site);
  const one = await device();
  await browserWithPush(one.page, "denied");
  await join(site, one);
  await one.tab("Settings");
  await rest(one).click();
  await expect(section(one)).toContainText("Notifications are blocked.");
  await expect(section(one).getByRole("switch")).toHaveCount(0);
  expect(site.seen.some(({ path }) => path === "/api/push/device")).toBe(false);
});

test("closing the question leaves the switch off and says how to go on", async ({
  site,
  device,
}) => {
  await withPush(site);
  const one = await device();
  await browserWithPush(one.page, "default");
  await join(site, one);
  await one.tab("Settings");
  await rest(one).click();
  await expect(section(one).getByRole("alert")).toHaveText(
    "Notifications are still off. Turn this on again and choose Allow.",
  );
  await expect(rest(one)).not.toBeChecked();
  await expect(rest(one)).toBeEnabled();
});

test("a switch that could not be turned on stays off and says why", async ({
  site,
  device,
}) => {
  await withPush(site);
  const one = await device();
  await browserWithPush(one.page, "granted");
  await join(site, one);
  await one.tab("Settings");
  await expect(rest(one)).toBeVisible();
  site.fault = ({ url }) => (url === "/api/push/device" ? "drop" : undefined);
  await rest(one).click();
  await expect(section(one).getByRole("alert")).toBeVisible();
  await expect(rest(one)).not.toBeChecked();
  site.fault = () => undefined;
  await rest(one).click();
  await expect(rest(one)).toBeChecked();
  await expect(section(one).getByRole("alert")).toHaveCount(0);
});

test("a site without a key says nothing about notifications", async ({
  site,
  device,
}) => {
  const one = await device();
  await browserWithPush(one.page, "granted");
  await join(site, one);
  await one.tab("Settings");
  await expect(one.region("Your data")).toBeVisible();
  await expect
    .poll(() => site.seen.some(({ path }) => path === "/api/push"))
    .toBe(true);
  await expect(section(one)).toHaveCount(0);
});

test.describe("on an iPhone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  });
  test("Safari sends people to the installed app", async ({ site, device }) => {
    await withPush(site);
    const one = await device();
    await one.page.addInitScript(() => {
      delete (window as any).PushManager;
      delete (window as any).Notification;
    });
    await join(site, one);
    await one.tab("Settings");
    await expect(section(one)).toContainText("Install Formline");
    await expect(section(one).getByRole("switch")).toHaveCount(0);
  });
});

test("the worker shows a message while the app is closed", async ({
  site,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chrome can deliver one by hand");
  await context.grantPermissions(["notifications"], { origin: site.origin });
  const page = await context.newPage();
  await page.goto(site.url);
  const scope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  );
  const browser = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) =>
    browser.on(
      "ServiceWorker.workerRegistrationUpdated",
      ({ registrations }) => {
        const found = registrations.find(({ scopeURL }) => scopeURL === scope);
        if (found) resolve(found.registrationId);
      },
    ),
  );
  await browser.send("ServiceWorker.enable");
  const registrationId = await registration;

  // What Chrome itself notes about pushes and notifications. Asking the page
  // for getNotifications() is no way to look: Chrome stores a notification
  // before it displays it, and a look in between finds it stored but not on
  // display, takes it for closed and deletes it for good.
  const noted: { name: string; tag: string; about: Record<string, string> }[] =
    [];
  browser.on(
    "BackgroundService.backgroundServiceEventReceived",
    ({ backgroundServiceEvent: { eventName, instanceId, eventMetadata } }) =>
      noted.push({
        name: eventName,
        tag: instanceId,
        about: Object.fromEntries(
          eventMetadata.map(({ key, value }) => [key, value]),
        ),
      }),
  );
  for (const service of ["pushMessaging", "notifications"] as const) {
    await browser.send("BackgroundService.startObserving", { service });
    await browser.send("BackgroundService.setRecording", {
      service,
      shouldRecord: true,
    });
  }
  /** Sends one, waits until the worker is done with it, and says what it showed. */
  const deliver = async (message: object) => {
    noted.length = 0;
    await browser.send("ServiceWorker.deliverPushMessage", {
      origin: site.origin,
      registrationId,
      data: JSON.stringify(message),
    });
    const done = () =>
      noted.find(({ name }) => name === "Push event completed");
    await expect
      .poll(() => (done() ? "done" : noted), "the worker handles the push")
      .toBe("done");
    expect(done()!.about.Status).toBe("Success");
    return noted
      .filter(({ name }) => name === "Notification displayed")
      .map(({ tag, about }) => ({ title: about.Title, body: about.Body, tag }));
  };
  const over = { kind: "rest", title: "Rest over", open: "#/workout" };

  // An address of the site that is not the app, which clears away what is shown
  // when it opens.
  await page.goto(`${site.url}healthz`);
  // On screen, so they have seen it end. A reminder is still worth showing.
  expect(await deliver({ ...over, body: "Seen" })).toEqual([]);
  expect(
    await deliver({ kind: "reminder", title: "Upper · 59 min", body: "Next" }),
  ).toEqual([{ title: "Upper · 59 min", body: "Next", tag: "reminder" }]);

  await page.goto("about:blank");
  expect(await deliver({ ...over, body: "First" })).toEqual([
    { title: "Rest over", body: "First", tag: "rest" },
  ]);
  // With the same tag, the second takes the place of the first.
  expect(await deliver({ ...over, body: "Second" })).toEqual([
    { title: "Rest over", body: "Second", tag: "rest" },
  ]);
});
