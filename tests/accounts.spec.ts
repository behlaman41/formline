// Accounts and sync against the real server, with passkeys in Chrome's test
// authenticator. WebKit has none, so these flows are only checked in Chrome.
// tests/accounts-ui.spec.ts has what both browsers can check.
import {
  accountId,
  type AccountServer,
  type Device,
  expect,
  test,
} from "./support/accounts";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Only Chrome has a passkey authenticator for tests",
);
// Several people train and wait for each other.
test.setTimeout(120_000);

const history = (state: { history: { name: string }[] }) =>
  state.history.length;

/** The admin, with a short plan and one workout that is backed up. */
async function owner(site: AccountServer, device: Device) {
  await device.join(site.firstLink, "Owner");
  const days = await device.setup.shortPlan(1);
  await device.train(days[0]);
  await device.expectStatus(/^Backed up/);
  return days;
}

/** The same person's second device, with a passkey that synced to it. */
async function another(first: Device, second: Device) {
  await first.passkeys.copyTo(second.passkeys);
  await second.open();
  await second.signIn();
  await expect(second.page.getByRole("navigation")).toBeVisible();
}

test("people join by invite, and everyone's training lands in their own account", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  expect((await site.stored(ann.page)).map(history)).toEqual([1]);

  await ann.button("Invites and people").click();
  await ann.button("Create invite").click();
  const link = await ann.page.getByTestId("secret-link").innerText();
  expect(link).toContain("/#/join/");
  await ann.page.keyboard.press("Escape");
  await expect(
    ann.page.getByRole("list", { name: "Open invites" }).getByRole("listitem"),
  ).toContainText("Not used yet");

  const bob = await device();
  await bob.join(link, "Bob");
  const days = await bob.setup.shortPlan(1);
  await bob.train(days[0], "40");
  await bob.train(days[1], "40");
  await bob.expectStatus(/^Backed up/);
  await expect(bob.button("Invites and people")).toHaveCount(0);
  expect((await site.stored(bob.page)).at(-1)!.history).toHaveLength(2);
  expect((await site.stored(ann.page)).at(-1)!.history).toHaveLength(1);

  // The link works once.
  const eve = await device();
  await eve.page.goto(link);
  await eve.page.getByRole("textbox", { name: "Your name" }).fill("Eve");
  await eve.button("Create passkey and join").click();
  await expect(eve.page.getByRole("alert")).toContainText("Ask for a new one");

  await ann.tab("Settings");
  await ann.button("Invites and people").click();
  const people = ann.page.getByRole("list", { name: "People" });
  await expect(people.getByRole("listitem")).toHaveCount(2);
  await expect(people).toContainText("Owner (admin)");
  await expect(people).toContainText(/Bob.*Joined/s);
  await expect(ann.page.getByText("No open invites.")).toBeVisible();
});

test("signing out keeps the training here, and signing in is one tap", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  await ann.manage();
  await ann.button("Sign out").click();
  await expect(ann.sheet("Sign out?")).toContainText(
    "Your training stays on this device",
  );
  await ann.confirm("Sign out?", "Sign out");
  await expect(ann.welcome).toBeVisible();
  const backup = () =>
    ann.downloading(() =>
      ann.button("Download a backup of this device’s log").click(),
    );
  expect((await backup()).data.state.history).toHaveLength(1);

  // Launching signed out never asks for the session, and has no way past.
  site.seen = [];
  await ann.reload();
  await expect(ann.welcome).toBeVisible();
  await ann.page.goto(`${site.url}#/history`);
  await expect(ann.welcome).toBeVisible();
  await expect(ann.page.getByRole("navigation")).toHaveCount(0);
  await expect(ann.button("Not now")).toHaveCount(0);
  expect(site.seen).toEqual([]);

  // Someone who closes the passkey prompt is told what to do instead.
  await ann.button("Sign in").click();
  await ann.passkeys.verified(false);
  await ann.button("Sign in with a passkey").click();
  await expect(ann.page.getByRole("alert")).toContainText("wasn’t confirmed", {
    timeout: 30_000,
  });
  await expect(
    ann.page.getByText("No passkey for Formline on this device?"),
  ).toBeVisible();
  await ann.button("Create account").click();
  await expect(ann.welcome).toBeVisible();
  await ann.passkeys.verified(true);
  await ann.signIn();
  expect(await ann.workouts()).toBe(1);
  await expect(ann.region("Account")).toContainText("Owner");
  await ann.expectStatus(/^Backed up/);
  expect(await site.stored(ann.page)).toHaveLength(1);
});

test("a second device gets the training, and later changes", async ({
  site,
  device,
}) => {
  const phone = await device();
  const days = await owner(site, phone);
  const laptop = await device();
  await another(phone, laptop);
  await expect(laptop.button(`Start ${days[1].name}`)).toBeVisible();
  expect(await laptop.workouts()).toBe(1);
  await laptop.expectStatus(/^Backed up/);

  await phone.train(days[1]);
  await phone.expectStatus(/^Backed up/);
  await laptop.reload();
  await expect.poll(() => laptop.workouts(), { timeout: 15_000 }).toBe(2);
  // Nobody was asked anything.
  await expect(laptop.page.getByRole("dialog")).toHaveCount(0);
  await expect(laptop.page.getByRole("complementary")).toHaveCount(0);
});

/** Both devices log something the other does not have. */
async function apart(
  site: AccountServer,
  phone: Device,
  laptop: Device,
  day: { name: string; lifts: { sets: number }[] },
) {
  await phone.readyOffline();
  await laptop.readyOffline();
  await site.stop();
  await phone.train(day, "80");
  await laptop.train(day, "50");
  await phone.expectStatus(/^Waiting to back up/);
  await site.start();
  await phone.button("Back up now").click();
  await phone.expectStatus(/^Backed up/);
}

test("two devices used offline: keeping this device's log", async ({
  site,
  device,
}) => {
  const phone = await device();
  const days = await owner(site, phone);
  const laptop = await device();
  await another(phone, laptop);
  await apart(site, phone, laptop, days[1]);

  await laptop.tab("Today");
  await laptop.reload();
  const question = laptop.sheet("Choose what to keep");
  await expect(question).toContainText("both used before they could sync");
  for (const [name, route] of [
    ["Keep this device’s log", /This device.*Your account.*2 workouts/],
    ["Use the account’s log", /Your account.*This device.*2 workouts/],
  ] as const) {
    const choice = question.getByRole("button", { name });
    await expect(choice).toBeInViewport({ ratio: 1 });
    await expect(choice).toContainText(route);
  }

  // Not answering is fine, and nothing is uploaded meanwhile.
  await question.getByRole("button", { name: "Decide later" }).click();
  await laptop.expectStatus("Needs your attention");
  expect(await site.stored(laptop.page)).toHaveLength(2);
  await laptop.reload();
  await expect(question).toBeVisible();

  await question
    .getByRole("button", { name: /^Keep this device’s log/ })
    .click();
  await laptop.expectStatus(/^Backed up/);
  const stored = await site.stored(laptop.page);
  expect(stored).toHaveLength(3);
  expect(JSON.stringify(stored[2])).toContain('"kg":50');
  expect(JSON.stringify(stored[1])).toContain('"kg":80');

  // The phone changed nothing since, so it follows.
  await phone.reload();
  await phone.expectStatus(/^Backed up/);
  await expect
    .poll(async () => JSON.stringify((await phone.exportBackup()).data))
    .toContain('"kg":50');

  // What lost can be had again on both, now and after the next workouts.
  for (const device of [laptop, phone]) {
    if (device === phone) {
      await laptop.train(days[0]);
      await laptop.expectStatus(/^Backed up/);
      await phone.reload();
      await expect.poll(() => phone.workouts(), { timeout: 15_000 }).toBe(3);
    }
    await device.tab("Settings");
    const kept = device.region("Kept on this device");
    const copies: unknown[] = [];
    const buttons = kept.getByRole("button", { name: "Download" });
    await expect(buttons).not.toHaveCount(0);
    for (let i = 0; i < (await buttons.count()); i++)
      copies.push(
        (await device.downloading(() => buttons.nth(i).click())).data,
      );
    expect(JSON.stringify(copies)).toContain('"kg":80');
  }
});

test("two devices used offline: using the account's log", async ({
  site,
  device,
}) => {
  const phone = await device();
  const days = await owner(site, phone);
  const laptop = await device();
  await another(phone, laptop);
  await apart(site, phone, laptop, days[1]);

  await laptop.reload();
  const question = laptop.sheet("Choose what to keep");
  const saved = await laptop.downloading(() =>
    question.getByRole("button", { name: "Use the account’s log" }).click(),
  );
  expect(saved.name).toMatch(/^formline-before-replacing-/);
  expect(JSON.stringify(saved.data)).toContain('"kg":50');
  await expect(question).toBeHidden();
  await laptop.expectStatus(/^Backed up/);
  const log = JSON.stringify((await laptop.exportBackup()).data);
  expect(log).toContain('"kg":80');
  expect(log).not.toContain('"kg":50');
  expect(await site.stored(laptop.page)).toHaveLength(2);

  // The copy on the device outlives the download, and being signed in.
  await laptop.tab("Settings");
  const kept = laptop.region("Kept on this device");
  await expect(kept.getByRole("listitem")).toHaveCount(1);
  const again = await laptop.downloading(() =>
    kept.getByRole("button", { name: "Download" }).click(),
  );
  expect(again.data).toEqual(saved.data);
  await laptop.signOut();
  const signedOut = await laptop.downloading(() =>
    laptop.button(/^Download the log kept on/).click(),
  );
  expect(signedOut.data).toEqual(saved.data);
});

test("a restored server never silently replaces newer training", async ({
  site,
  device,
}) => {
  const ann = await device();
  const days = await owner(site, ann);
  await site.backup("early.sqlite");
  await ann.train(days[1]);
  await ann.expectStatus(/^Backed up/);
  await site.restore("early.sqlite");

  // A restore ends every session.
  await ann.reload();
  await expect(
    ann.page.getByRole("complementary", { name: "Account notice" }),
  ).toContainText("You’ve been signed out");
  await ann.tab("Settings");
  await ann.button("Sign in with a passkey").click();
  const question = ann.sheet("Choose what to keep");
  await expect(question).toContainText("restored from an older copy");
  await expect(question).toContainText("This device’s log looks newer");
  expect(await site.stored(ann.page)).toHaveLength(1);
  await question
    .getByRole("button", { name: /^Keep this device’s log/ })
    .click();
  await ann.expectStatus(/^Backed up/);
  expect(await ann.workouts()).toBe(2);
  expect((await site.stored(ann.page)).map(history)).toEqual([1, 2]);
});

/** Bob, with his own passkey, on a device that has Ann's log. */
async function bobOnAnnsDevice(site: AccountServer, ann: Device) {
  const days = await owner(site, ann);
  const annsPasskeys = await ann.passkeys.list();
  await ann.button("Invites and people").click();
  await ann.button("Create invite").click();
  const link = await ann.page.getByTestId("secret-link").innerText();
  await ann.page.goto(link);
  await ann.page.getByRole("textbox", { name: "Your name" }).fill("Bob");
  await ann.button("Create passkey and join").click();
  const question = ann.sheet("Whose log is this?");
  await expect(question).toBeVisible();
  expect(await site.stored(ann.page)).toEqual([]);
  return { days, annsPasskeys, question };
}

test("another person on a device with training: always asked", async ({
  site,
  device,
}) => {
  const shared = await device();
  const { question } = await bobOnAnnsDevice(site, shared);

  // Nothing is uploaded, whatever happens before the answer.
  await question.getByRole("button", { name: "Decide later" }).click();
  await shared.sheetsClosed();
  await shared.reload();
  await expect(question).toBeVisible();
  expect(await site.stored(shared.page)).toEqual([]);

  // Cancelling leaves the device as it was.
  await question.getByRole("button", { name: "Cancel and sign out" }).click();
  await expect(question).toBeHidden();
  await expect(shared.welcome).toBeVisible();
  const { data } = await shared.downloading(() =>
    shared.button("Download a backup of this device’s log").click(),
  );
  expect(data.state.history).toHaveLength(1);
});

test("another person can take the log over, or start with their own", async ({
  site,
  device,
}) => {
  const shared = await device();
  const { days, annsPasskeys, question } = await bobOnAnnsDevice(site, shared);
  await question.getByRole("button", { name: "Use Bob’s log instead" }).click();
  const replace = shared.sheet("Replace this device’s log?");
  await expect(replace).toContainText("Nothing backed up yet");
  await replace.getByRole("button", { name: "Cancel" }).click();
  await question
    .getByRole("button", { name: "Keep it and back it up to Bob’s account" })
    .click();
  await shared.expectStatus(/^Backed up/);
  expect((await site.stored(shared.page)).map(history)).toEqual([1]);

  // Ann comes back and wants her own log, not what is now Bob's. Meanwhile
  // someone trained here without a connection.
  await shared.readyOffline();
  await shared.signOut();
  await site.stop();
  await shared.reload();
  await shared.train(days[1]);
  await site.start();
  await shared.reload();
  await expect(shared.welcome).toBeVisible();
  await shared.passkeys.replace(annsPasskeys);
  await shared.signIn();
  await question
    .getByRole("button", { name: "Use Owner’s log instead" })
    .click();
  await expect(replace).toContainText("were never backed up");
  await expect(
    replace.getByRole("region", { name: "Owner’s account" }),
  ).toContainText("1 workout");
  const saved = await shared.downloading(() =>
    replace.getByRole("button", { name: "Replace this device’s log" }).click(),
  );
  expect(saved.data.state.history).toHaveLength(2);
  await shared.expectStatus(/^Backed up/);
  expect(await shared.workouts()).toBe(1);
  expect((await site.stored(shared.page)).map(history)).toEqual([1]);
});

test("a busy or broken server is left alone, and nothing is lost", async ({
  site,
  device,
}) => {
  const ann = await device();
  const days = await owner(site, ann);
  const uploads = () =>
    site.seen.filter(({ method }) => method === "PUT").map((r) => r.status);
  site.seen = [];

  // Told to wait: not even the button goes before that.
  site.fault = ({ method }) =>
    method === "PUT"
      ? {
          status: 429,
          body: { error: "rate_limited" },
          headers: { "Retry-After": "3" },
        }
      : undefined;
  await ann.train(days[1]);
  await ann.expectStatus("Waiting to back up, the server is busy");
  await ann.button("Back up now").click();
  await ann.page.waitForTimeout(500);
  expect(uploads()).toEqual([429]);
  site.fault = ({ method }) =>
    method === "PUT"
      ? {
          status: 503,
          body: { error: "busy" },
          headers: { "Retry-After": "1" },
        }
      : undefined;
  await expect.poll(uploads, { timeout: 15_000 }).toContain(503);

  // Then an upload arrives, but its answer is lost.
  site.fault = ({ method }) => (method === "PUT" ? "lose answer" : undefined);
  await ann.expectStatus("Waiting to back up, the server isn’t answering");
  expect(await site.stored(ann.page)).toHaveLength(2);

  // The device recognizes it, and asks nobody.
  site.fault = () => undefined;
  await ann.button("Back up now").click();
  await ann.expectStatus(/^Backed up/);
  await expect(ann.page.getByRole("dialog")).toHaveCount(0);
  expect((await site.stored(ann.page)).map(history)).toEqual([1, 2]);
});

test("everything works without the server, which gets it all later", async ({
  site,
  device,
}) => {
  const ann = await device();
  const days = await owner(site, ann);
  await ann.readyOffline();
  await site.stop();
  await ann.reload();
  await ann.train(days[1]);
  await ann.expectStatus(/^Waiting to back up/);
  expect(await ann.workouts()).toBe(2);
  await ann.page.context().setOffline(true);
  await expect(ann.status).toHaveText("Waiting to back up, you’re offline");
  await site.start();
  // Coming back online is enough.
  await ann.page.context().setOffline(false);
  await ann.expectStatus(/^Backed up/);
  expect((await site.stored(ann.page)).map(history)).toEqual([1, 2]);
});

test("nothing about accounts is ever cached or goes through the worker", async ({
  site,
  device,
}) => {
  const ann = await device();
  const answers: { path: string; worker: boolean }[] = [];
  ann.page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/api"))
      answers.push({ path: pathname, worker: response.fromServiceWorker() });
  });
  await ann.open();
  await ann.readyOffline();
  await owner(site, ann);
  await ann.manage();
  await expect(ann.region("Signed-in devices")).toContainText("This device");
  expect(answers.map(({ path }) => path)).toEqual(
    expect.arrayContaining(["/api/session", "/api/sync", "/api/sessions"]),
  );
  expect(answers.filter(({ worker }) => worker)).toEqual([]);
  const cached = await ann.page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const { url } of await (await caches.open(name)).keys())
        urls.push(new URL(url).pathname);
    return urls;
  });
  expect(cached).toContain("/");
  expect(cached.filter((path) => /^\/(api|healthz)/.test(path))).toEqual([]);
});

test("going back to an earlier copy", async ({ site, device }) => {
  const ann = await device();
  const days = await owner(site, ann);
  await ann.train(days[1]);
  await ann.expectStatus(/^Backed up/);
  await ann.manage();
  const copies = ann.region("Earlier copies");
  await expect(copies.getByRole("listitem")).toHaveCount(2);
  await expect(copies.getByRole("listitem").first()).toContainText(
    /Latest, from .+ on \w+/,
  );
  await copies.getByRole("button", { name: /^Restore this copy/ }).click();
  const confirm = ann.sheet("Restore this copy?");
  await expect(confirm).toContainText("It has 1 workout,");
  const saved = await ann.downloading(() =>
    confirm.getByRole("button", { name: "Restore this copy" }).click(),
  );
  expect(saved.data.state.history).toHaveLength(2);
  await expect(copies.getByRole("status")).toContainText("Restored");
  await ann.expectStatus(/^Backed up/);
  expect(await ann.workouts()).toBe(1);
  // It is a new copy, so going back can be undone.
  expect((await site.stored(ann.page)).map(history)).toEqual([1, 2, 1]);
});

test("passkeys, devices and security events", async ({ site, device }) => {
  const phone = await device();
  await owner(site, phone);
  await phone.manage();
  const passkeys = phone.region("Passkeys");
  await expect(passkeys.getByRole("listitem")).toHaveCount(1);
  await passkeys.getByRole("listitem").getByRole("button").click();
  // The last one cannot be removed, and it says why.
  const passkey = phone.sheet("Passkey");
  await expect(passkey).toContainText("It’s your only passkey");
  await expect(passkey.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await phone.page.getByRole("textbox", { name: "Passkey name" }).fill("Phone");
  await phone.button("Save").click();
  await expect(passkeys).toContainText("Phone");
  // The authenticator already has one, and says so.
  await passkeys.getByRole("button", { name: "Add a passkey" }).click();
  await expect(passkeys.getByRole("alert")).toContainText(
    "already has a passkey",
  );

  const laptop = await device();
  await another(phone, laptop);
  await phone.page.reload();
  const devices = phone.region("Signed-in devices");
  await expect(devices.getByRole("listitem")).toHaveCount(2);
  await devices.getByRole("button", { name: /^Sign out .+ on / }).click();
  await expect(devices.getByRole("listitem")).toHaveCount(1);
  await laptop.reload();
  await expect(
    laptop.page.getByRole("complementary", { name: "Account notice" }),
  ).toContainText("You’ve been signed out");
  expect(await laptop.workouts()).toBe(1);
});

test("a recovery link gets someone back in, and they see that it was made", async ({
  site,
  device,
}) => {
  const phone = await device();
  await owner(site, phone);
  await phone.button("Invites and people").click();
  await phone.button("Recovery link for Owner").click();
  await phone.confirm("Let Owner back in?", "Create recovery link");
  const link = await phone.page.getByTestId("secret-link").innerText();
  await phone.page.keyboard.press("Escape");

  // A new device without the old passkey.
  const laptop = await device();
  await laptop.page.goto(link);
  await laptop.button("Create new passkey").click();
  await expect(laptop.heading("Account")).toBeVisible({ timeout: 20_000 });
  expect(new URL(laptop.page.url()).hash).toBe("#/account");
  await expect(laptop.region("Passkeys").getByRole("listitem")).toHaveCount(2);
  await expect(laptop.region("Security")).toContainText(
    "A recovery link was used",
  );
  expect(await laptop.workouts()).toBe(1);

  await phone.tab("Today");
  await phone.reload();
  const notice = phone.page.getByRole("complementary", {
    name: "Account notice",
  });
  await expect(notice).toContainText("was added");
  await notice.getByRole("button", { name: "OK" }).click();
  await expect(notice).toBeHidden();
  await phone.reload();
  await phone.expectStatus(/^Backed up/);
  await expect(notice).toBeHidden();
});

test("deleting the account leaves the training on the device", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  const id = await accountId(ann.page);
  await ann.manage();
  await ann.button("Delete account").click();
  await ann.confirm("Delete your account?", "Delete account");
  // Without an admin nobody can sign up, so this device keeps its log open.
  await expect(notice(ann)).toContainText("New accounts are closed");
  await expect(site.ops("export", id)).rejects.toThrow(/There is no account/);
  await ann.reload();
  await expect(notice(ann)).toContainText("New accounts are closed");
  expect(await ann.workouts()).toBe(1);
});

test("two windows: a sign-out in one stops the other", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  const page = await ann.page.context().newPage();
  await page.goto(`${site.url}#/settings`);
  await expect(page.getByTestId("sync-status")).toHaveText(/^Backed up/);
  await ann.signOut();
  await expect(
    page.getByRole("heading", { name: "Plan and log your workouts" }),
  ).toBeVisible();
});

const notice = (device: Device) =>
  device.page.getByRole("complementary", { name: "Account notice" });

test("a session that the server ended leaves the app open and is said on every launch", async ({
  site,
  device,
}) => {
  const ann = await device();
  const days = await owner(site, ann);
  await site.backup("same.sqlite");
  await site.restore("same.sqlite");
  await ann.tab("Today");
  await ann.reload();
  await expect(notice(ann)).toContainText("You’ve been signed out");
  await ann.reload();
  await expect(notice(ann)).toContainText("You’ve been signed out");
  await ann.train(days[1]);
  await expect(notice(ann)).toContainText("You’ve been signed out");
  expect(await site.ops("accounts")).toContain("Owner");

  await ann.tab("Settings");
  await expect(ann.region("Account")).toContainText("isn’t being backed up");

  // Signing in is all it offers. That can wait.
  await expect(notice(ann).getByRole("button")).toHaveText(["Sign in"]);
  await notice(ann).getByRole("button", { name: "Sign in" }).click();
  await expect(ann.heading("Sign in")).toBeVisible();
  await ann.button("Not now").click();
  await expect(ann.page.getByRole("navigation")).toBeVisible();
  await expect(notice(ann)).toContainText("You’ve been signed out");

  // Signing in sends what was logged meanwhile.
  await notice(ann).getByRole("button", { name: "Sign in" }).click();
  await ann.button("Sign in with a passkey").click();
  await expect(ann.page.getByRole("navigation")).toBeVisible();
  await expect(notice(ann)).toBeHidden();
  await ann.expectStatus(/^Backed up/);
  expect((await site.stored(ann.page)).at(-1)!.history).toHaveLength(2);
  // Leaving on purpose needs no notice.
  await ann.signOut();
  await ann.reload();
  await expect(ann.welcome).toBeVisible();
  await expect(notice(ann)).toBeHidden();
});

test("a backup that cannot go through says so everywhere", async ({
  site,
  device,
}) => {
  const ann = await device();
  const days = await owner(site, ann);
  const answer = (status: number, body: object) => {
    site.fault = ({ method }) =>
      method === "PUT" ? { status, body } : undefined;
  };
  answer(428, { error: "precondition_required" });
  await ann.train(days[1]);
  await ann.tab("Today");
  await expect(notice(ann)).toContainText("Backing up failed");
  answer(413, { error: "body_too_large", maxBytes: 10 });
  await ann.reload();
  await expect(notice(ann)).toContainText("too big to back up");
  await ann.reload();
  await expect(notice(ann)).toContainText("too big to back up");
  await notice(ann).getByRole("button", { name: "Open Settings" }).click();
  await expect(ann.status).toContainText("too big to back up");
});

/** Trains before the site has accounts, and then joins on the same device. */
async function trainedThenJoined(site: AccountServer, device: Device) {
  await device.openWithoutAccounts();
  const days = await device.setup.shortPlan(1);
  await device.train(days[0]);
  await device.join(site.firstLink, "Owner");
  const question = device.sheet("Is this training yours?");
  await expect(question).toContainText(
    "The workout on this device will be backed up to your account, Owner",
  );
  return { days, question };
}

test("training from before the account is only backed up after a yes", async ({
  site,
  device,
}) => {
  const ann = await device();
  const { days, question } = await trainedThenJoined(site, ann);
  await question.getByRole("button", { name: "Not now" }).click();
  await expect(notice(ann)).toContainText("isn’t being backed up yet");
  await ann.train(days[1]);
  await ann.expectStatus("Needs your attention");
  await ann.reload();
  await expect(question).toContainText("The 2 workouts");
  expect(await site.stored(ann.page)).toEqual([]);
  await question.getByRole("button", { name: "Yes, back it up" }).click();
  await expect(question).toBeHidden();
  await ann.expectStatus(/^Backed up/);
  expect((await site.stored(ann.page)).map(history)).toEqual([2]);
});

test("someone else's training can make room for a fresh start", async ({
  site,
  device,
}) => {
  const ann = await device();
  const { question } = await trainedThenJoined(site, ann);
  const saved = await ann.downloading(() =>
    question
      .getByRole("button", { name: "Start fresh on this device instead" })
      .click(),
  );
  expect(saved.data.state.history).toHaveLength(1);
  await expect(ann.heading("Choose your goal")).toBeVisible();
  const [day] = await ann.setup.shortPlan(1);
  await ann.train(day, "40");
  await ann.expectStatus(/^Backed up/);
  const stored = await site.stored(ann.page);
  expect(stored.map(history)).toEqual([1]);
  expect(JSON.stringify(stored)).not.toContain('"kg":60');
  const kept = ann.region("Kept on this device");
  await expect(kept.getByRole("listitem")).toHaveCount(1);
  await kept.getByRole("button", { name: "Remove" }).click();
  await ann.confirm("Remove this copy?", "Remove copy");
  await expect(kept).toBeHidden();
});

test("another person on a device with only a plan is asked too", async ({
  site,
  device,
}) => {
  const ann = await device();
  await ann.join(site.firstLink, "Owner");
  await ann.setup.shortPlan(1);
  await ann.tab("Settings");
  await ann.button("Invites and people").click();
  await ann.button("Create invite").click();
  const link = await ann.page.getByTestId("secret-link").innerText();
  await ann.page.goto(link);
  await ann.page.getByRole("textbox", { name: "Your name" }).fill("Bob");
  await ann.button("Create passkey and join").click();
  const question = ann.sheet("Whose log is this?");
  await expect(question).toContainText("No workouts yet");
  expect(await site.stored(ann.page)).toEqual([]);
});

test("restoring a backup file says what it does to the account, and can be undone", async ({
  site,
  device,
}) => {
  const ann = await device();
  const days = await owner(site, ann);
  const { data } = await ann.exportBackup();
  await ann.train(days[1]);
  await ann.expectStatus(/^Backed up/);
  await ann.page.getByLabel("Backup file").setInputFiles({
    name: "old.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  const question = ann.sheet("Replace this device’s log?");
  await expect(question).toContainText(
    "This also replaces the log in your account",
  );
  await expect(question).toContainText("stays under Earlier copies");
  await ann.confirm("Replace this device’s log?", "Replace log");
  await ann.tab("Settings");
  await ann.button("Back up now").click();
  await expect
    .poll(async () => (await site.stored(ann.page)).map(history))
    .toEqual([1, 2, 1]);
  const upload = site.uploads.at(-1)!;
  expect(upload.replaces).toBe(upload.base);
  expect(site.uploads.slice(0, -1).map(({ replaces }) => replaces)).toEqual(
    site.uploads.slice(0, -1).map(() => undefined),
  );
});

test("a window that never lets go does not stop the others silently", async ({
  site,
  device,
}) => {
  const ann = await device();
  const days = await owner(site, ann);
  const stuck = await ann.page.context().newPage();
  await stuck.goto(`${site.url}healthz`);
  await stuck.evaluate(() => {
    void navigator.locks.request("formline-sync", () => new Promise(() => {}));
  });
  await ann.page.bringToFront();
  await ann.train(days[1]);
  await ann.tab("Settings");
  await expect(ann.status).toContainText("busy in another window", {
    timeout: 30_000,
  });
  expect(await site.stored(ann.page)).toHaveLength(1);
  await stuck.close();
  await ann.button("Back up now").click();
  await ann.expectStatus(/^Backed up/);
  expect(await site.stored(ann.page)).toHaveLength(2);
});

test("a wrong clock on the device does not hide a security event", async ({
  site,
  device,
}) => {
  const phone = await device();
  await phone.page.addInitScript(() => {
    const Real = Date;
    const ahead = 3 * 86_400_000;
    globalThis.Date = class extends Real {
      constructor(...args: []) {
        if (args.length) super(...args);
        else super(Real.now() + ahead);
      }
      static now() {
        return Real.now() + ahead;
      }
    } as DateConstructor;
  });
  await owner(site, phone);
  await expect(notice(phone)).toBeHidden();
  await site.ops("recovery", await accountId(phone.page));
  await phone.reload();
  await expect(notice(phone)).toContainText("A recovery link was made");
  await notice(phone).getByRole("button", { name: "OK" }).click();
  await expect(notice(phone)).toBeHidden();
  await phone.reload();
  await phone.expectStatus(/^Backed up/);
  await expect(notice(phone)).toBeHidden();
});

const backupLink = "Download a backup of this device’s log";

test("anyone can create an account from the welcome screen", async ({
  site,
  device,
}) => {
  await owner(site, await device());
  const zoe = await device();
  await zoe.open();
  await zoe.signUp("Zoë");
  const [day] = await zoe.setup.shortPlan(1);
  await zoe.train(day, "40");
  await zoe.expectStatus(/^Backed up/);
  await expect(zoe.region("Account")).toContainText("Zoë");
  await expect(zoe.button("Invites and people")).toHaveCount(0);
  expect((await site.stored(zoe.page)).map(history)).toEqual([1]);

  // Another device of hers gets the training, without Setup in between.
  const laptop = await device();
  await another(zoe, laptop);
  expect(await laptop.workouts()).toBe(1);

  // Closing the passkey prompt makes nothing, and does not send her to
  // signing in, where her phone would offer a QR code.
  const max = await device();
  await max.open();
  await max.passkeys.verified(false);
  await max.page.getByRole("textbox", { name: "Your name" }).fill("Max");
  await max.button("Create account").click();
  await expect(max.page.getByRole("alert")).toContainText("wasn’t confirmed", {
    timeout: 30_000,
  });
  await expect(max.button("Sign in with a passkey")).toHaveCount(0);
  await max.passkeys.verified(true);
  await max.button("Try again").click();
  await expect(max.welcome).toBeHidden();
  expect((await site.ops("accounts")).trim().split("\n")).toHaveLength(3);
});

test("a lost answer to a sign-up points to the account that was made", async ({
  site,
  device,
}) => {
  await owner(site, await device());
  const zoe = await device();
  await zoe.open();
  site.fault = ({ url }) =>
    url === "/api/sign-up" ? "lose answer" : undefined;
  await zoe.page.getByRole("textbox", { name: "Your name" }).fill("Zoë");
  await zoe.button("Create account").click();
  await expect(zoe.page.getByText("try signing in first")).toBeVisible();
  site.fault = () => undefined;
  await zoe.button("Sign in with a passkey").click();
  await expect(zoe.heading("Choose your goal")).toBeVisible();
  expect((await site.ops("accounts")).match(/Zoë/g)).toHaveLength(1);
});

test("the admin sees how many accounts there are, and closes sign-ups", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  const early = await device();
  await early.open();
  await expect(early.welcome).toBeVisible();

  await ann.button("Invites and people").click();
  const section = ann.region("New accounts");
  const toggle = section.getByRole("switch", {
    name: "Anyone can create an account",
  });
  await expect(section).toContainText("1 of 50 accounts");
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(section).toContainText("Invite only");
  expect(await site.ops("sign-ups")).toContain("Sign-ups are off. 1 of 50");
  await ann.page.reload();
  await expect(toggle).not.toBeChecked();

  // Someone who had the form open is told when they use it.
  await early.page.getByRole("textbox", { name: "Your name" }).fill("Eve");
  await early.button("Create account").click();
  const closed = early.page.getByText(
    "New accounts are closed. Ask the admin for an invite link.",
  );
  await expect(closed).toBeVisible();
  await expect(early.page.getByRole("textbox")).toHaveCount(0);
  await early.reload();
  await expect(closed).toBeVisible();
  await expect(early.button("Sign in")).toBeVisible();

  // An invite still works.
  await ann.button("Create invite").click();
  await early.join(
    await ann.page.getByTestId("secret-link").innerText(),
    "Eve",
  );
  await expect(early.heading("Choose your goal")).toBeVisible();
});

test("a full site says so, and an invite goes past the cap", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  site.env = { MAX_ACCOUNTS: "1" };
  await site.restart();
  const eve = await device();
  await eve.open();
  await expect(
    eve.page.getByText("This Formline is full. Ask the admin"),
  ).toBeVisible();
  await expect(eve.page.getByRole("textbox")).toHaveCount(0);
  await ann.button("Invites and people").click();
  await expect(ann.region("New accounts")).toContainText(
    "1 of 1 account. Full, so invite only",
  );
  await ann.button("Create invite").click();
  await eve.join(await ann.page.getByTestId("secret-link").innerText(), "Eve");
  await expect(eve.heading("Choose your goal")).toBeVisible();
});

test("training from before the site had accounts: asked for an account, and never in the middle of a workout", async ({
  site,
  device,
}) => {
  await owner(site, await device());
  const bob = await device();
  await bob.openWithoutAccounts();
  const days = await bob.setup.shortPlan(1);
  await bob.train(days[0]);
  await bob.start(days[1].name);
  await bob.workout.log(1, { kg: "60", reps: "10", rir: "2" });
  await bob.forgetNoAccounts();
  await bob.reload();
  // The answer arrives, and the workout stays.
  await expect(bob.workout.screen).toBeVisible();
  await expect
    .poll(() =>
      bob.page.evaluate(() => localStorage.getItem("formline-accounts")),
    )
    .toContain("true");
  await expect(bob.workout.screen).toBeVisible();
  for (const [i, lift] of days[1].lifts.entries())
    for (let n = i ? 1 : 2; n <= lift.sets; n++)
      await bob.workout.log(n, { kg: "60", reps: "10", rir: "2" });
  await bob.workout.finish();
  await expect(bob.workout.summary(days[1].name)).toBeVisible();
  await bob.button("Done").click();
  await expect(bob.welcome).toBeVisible();
  const { data } = await bob.downloading(() => bob.button(backupLink).click());
  expect(data.state.history).toHaveLength(2);

  await bob.signUp("Bob");
  const question = bob.sheet("Is this training yours?");
  await expect(question).toContainText("The 2 workouts");
  await question.getByRole("button", { name: "Yes, back it up" }).click();
  await bob.expectStatus(/^Backed up/);
  expect((await site.stored(bob.page)).map(history)).toEqual([2]);
});

test("signed out without a connection, a device with training opens", async ({
  site,
  device,
}) => {
  const ann = await device();
  const days = await owner(site, ann);
  await ann.readyOffline();
  await ann.signOut();

  // The server is gone, or cannot use its database. Nobody can sign in then.
  await site.stop();
  await ann.reload();
  await ann.tab("Today");
  await expect(ann.button(`Start ${days[1].name}`)).toBeVisible();
  await site.start();
  site.fault = ({ url }) =>
    url === "/healthz"
      ? {
          status: 200,
          body: {
            status: "ok",
            degraded: ["database_unavailable"],
            signUp: null,
          },
        }
      : undefined;
  await ann.reload();
  await expect(ann.button(`Start ${days[1].name}`)).toBeVisible();
  await ann.train(days[1]);

  // An answer that never comes does not hold the launch up for long.
  await ann.page.route("**/healthz", () => {});
  await ann.reload();
  await ann.tab("Today");
  await expect(ann.button(`Start ${days[0].name}`)).toBeVisible();
  await ann.page.unrouteAll({ behavior: "ignoreErrors" });

  // Back online, the screen comes by itself and the training is still there.
  site.fault = () => undefined;
  await ann.page.context().setOffline(true);
  // The page has to see the connection go for it to see it come back.
  await expect
    .poll(() => ann.page.evaluate(() => navigator.onLine))
    .toBe(false);
  await ann.page.context().setOffline(false);
  await expect(ann.welcome).toBeVisible();
  // Losing the connection there opens the log again.
  await ann.page.context().setOffline(true);
  await expect(ann.page.getByRole("navigation")).toBeVisible();
  await ann.page.context().setOffline(false);
  await expect(ann.welcome).toBeVisible();
  await ann.signIn();
  await ann.expectStatus(/^Backed up/);
  expect((await site.stored(ann.page)).map(history)).toEqual([1, 2]);
});

const WELCOME_ADDRESSES = [
  "today",
  "workout",
  "new",
  "edit",
  "summary",
  "summary/nothing",
  "plan",
  "history",
  "settings",
  "account",
];

test("signed out, no address opens the training on the device", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  await ann.signOut();
  const { page } = ann;
  for (const address of WELCOME_ADDRESSES) {
    // In the open window, and as a new launch.
    await page.evaluate((to) => (location.hash = `#/${to}`), address);
    await expect(ann.welcome, address).toBeVisible();
    await page.reload();
    await expect(ann.welcome, address).toBeVisible();
    await expect(page.getByRole("navigation"), address).toHaveCount(0);
  }
});

test("an editor that was open stays when an account is asked for", async ({
  site,
  device,
}) => {
  await owner(site, await device());
  const bob = await device();
  await bob.openWithoutAccounts();
  await bob.setup.shortPlan(1);
  await bob.forgetNoAccounts();
  // The server does not answer until the editor is open.
  site.fault = ({ url }) => (url === "/healthz" ? "drop" : undefined);
  await bob.reload();
  await bob.page.evaluate(() => (location.hash = "#/edit"));
  const editor = bob.button("Save changes");
  await expect(editor).toBeVisible();
  site.fault = () => undefined;
  await resume(bob);
  await expect
    .poll(() =>
      bob.page.evaluate(() => localStorage.getItem("formline-accounts")),
    )
    .toContain("true");
  await expect(editor).toBeVisible();
  // Leaving it is the moment to ask, and coming back does not help.
  await bob.page.evaluate(() => (location.hash = "#/plan"));
  await expect(bob.welcome).toBeVisible();
  await bob.page.evaluate(() => (location.hash = "#/edit"));
  await expect(editor).toBeHidden();
  await expect(bob.welcome).toBeVisible();
});

/** Coming back to the app after using another one. */
const resume = (device: Device) =>
  device.page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );

test("signed out with the welcome screen open, the log opens once the server is gone", async ({
  site,
  device,
}) => {
  const ann = await device();
  const days = await owner(site, ann);
  await ann.signOut();
  await site.stop();
  // The connection itself is fine, so the browser reports nothing.
  await resume(ann);
  await ann.tab("Today");
  await expect(ann.button(`Start ${days[1].name}`)).toBeVisible();
  await site.start();
  await resume(ann);
  await expect(ann.welcome).toBeVisible();

  // Trying to get in finds out too.
  await site.stop();
  await ann.page.getByRole("textbox", { name: "Your name" }).fill("Ann");
  await ann.button("Create account").click();
  await expect(ann.page.getByRole("navigation")).toBeVisible();
  await site.start();
});

test("a device with training opens where nobody new can get in, and says why", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  const bob = await device();
  await bob.openWithoutAccounts();
  const days = await bob.setup.shortPlan(1);
  await bob.forgetNoAccounts();
  await site.ops("sign-ups", "off");
  await bob.reload();
  await expect(notice(bob)).toContainText(
    "Your training isn’t being backed up. New accounts are closed. Ask the admin for an invite link.",
  );
  await bob.train(days[0]);
  await bob.reload();
  await expect(notice(bob)).toContainText("New accounts are closed");
  await notice(bob).getByRole("button", { name: "Sign in" }).click();
  await expect(bob.heading("Sign in")).toBeVisible();
  await bob.button("Not now").click();
  await expect(bob.page.getByRole("navigation")).toBeVisible();

  // Nothing to lose on this one, so it does not get past the welcome screen.
  const eve = await device();
  await eve.open();
  await expect(eve.page.getByText("New accounts are closed.")).toBeVisible();
  await expect(eve.page.getByRole("navigation")).toHaveCount(0);

  await site.ops("sign-ups", "on");
  site.env = { MAX_ACCOUNTS: "1" };
  await site.restart();
  await bob.reload();
  await expect(notice(bob)).toContainText("This Formline is full");

  // The invite is the way in, and takes the training along.
  await ann.tab("Settings");
  await ann.button("Invites and people").click();
  await ann.button("Create invite").click();
  await bob.join(await ann.page.getByTestId("secret-link").innerText(), "Bob");
  await bob
    .sheet("Is this training yours?")
    .getByRole("button", { name: "Yes, back it up" })
    .click();
  await bob.expectStatus(/^Backed up/);
  await expect(notice(bob)).toBeHidden();
});

test("a sync record that cannot be read does not ask for another account", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  await ann.page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (key === "sync") throw new Error("This record is damaged.");
      return get.call(this, key);
    };
  });
  await ann.reload();
  await ann.tab("Today");
  await ann.page.context().setOffline(true);
  const asked = ann.page.waitForResponse("**/healthz").catch(() => null);
  await ann.page.context().setOffline(false);
  await resume(ann);
  await Promise.race([asked, ann.page.waitForTimeout(1_500)]);
  await ann.page.waitForTimeout(300);
  await expect(ann.page.getByRole("navigation")).toBeVisible();
  await expect(ann.welcome).toBeHidden();
});

test("the admin can tell two people with the same name apart", async ({
  site,
  device,
}) => {
  const ann = await device();
  await owner(site, ann);
  const other = await device();
  await other.open();
  await other.signUp("Owner");
  await ann.tab("Settings");
  await ann.button("Invites and people").click();
  const people = ann.page.getByRole("list", { name: "People" });
  await expect(people.getByRole("listitem")).toContainText([
    /Owner.*\(admin\).*Joined .+, last seen/s,
    /Owner.*Signed up without an invite .+, last seen/s,
  ]);
  await people
    .getByRole("button", { name: "Recovery link for Owner" })
    .nth(1)
    .click();
  await expect(ann.sheet("Let Owner back in?")).toContainText(
    "Signed up without an invite",
  );
});
