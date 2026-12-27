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
  await second.page
    .getByRole("link", { name: "Sign in to get your training" })
    .click();
  await second.button("Sign in with a passkey").click();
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
  await ann.button("Create invite link").click();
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
  await expect(ann.region("Account")).toContainText("You’re signed out");
  expect(await ann.workouts()).toBe(1);

  // Launching signed out asks the server nothing.
  site.seen = [];
  await ann.reload();
  await expect(ann.region("Account")).toContainText("You’re signed out");
  expect(site.seen).toEqual([]);

  // Someone who closes the passkey prompt is told, and nothing changes.
  await ann.passkeys.verified(false);
  await ann.button("Sign in with a passkey").click();
  await expect(ann.region("Account").getByRole("alert")).toContainText(
    "wasn’t confirmed",
    { timeout: 30_000 },
  );
  await ann.passkeys.verified(true);
  await ann.button("Sign in with a passkey").click();
  await expect(ann.region("Account")).toContainText("Signed in as Owner");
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
  const question = laptop.sheet("Both logs have changed");
  await expect(question).toBeVisible();
  await expect(
    question.getByRole("region", { name: "This device" }),
  ).toContainText("2 workouts");
  await expect(
    question.getByRole("region", { name: "Your account" }),
  ).toContainText("2 workouts");

  // Not answering is fine, and nothing is uploaded meanwhile.
  await question.getByRole("button", { name: "Decide later" }).click();
  await laptop.expectStatus("Needs your attention");
  expect(await site.stored(laptop.page)).toHaveLength(2);
  await laptop.reload();
  await expect(question).toBeVisible();

  await question
    .getByRole("button", { name: "Keep this device’s log" })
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
  const question = laptop.sheet("Both logs have changed");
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
  await laptop.manage();
  await laptop.button("Sign out").click();
  await laptop.confirm("Sign out?", "Sign out");
  await expect(laptop.region("Account")).toContainText("You’re signed out");
  const kept = laptop.region("Kept on this device");
  await expect(kept.getByRole("listitem")).toHaveCount(1);
  const again = await laptop.downloading(() =>
    kept.getByRole("button", { name: "Download" }).click(),
  );
  expect(again.data).toEqual(saved.data);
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
  const question = ann.sheet("Your account has an older copy");
  await expect(question).toContainText("The log on this device looks newer");
  expect(await site.stored(ann.page)).toHaveLength(1);
  await question
    .getByRole("button", { name: "Keep this device’s log" })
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
  await ann.button("Create invite link").click();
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
  await shared.reload();
  await expect(question).toBeVisible();
  expect(await site.stored(shared.page)).toEqual([]);

  // Cancelling leaves the device as it was.
  await question.getByRole("button", { name: "Cancel and sign out" }).click();
  await expect(question).toBeHidden();
  expect(await shared.workouts()).toBe(1);
  await expect(shared.region("Account")).toContainText("You’re signed out");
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
  await replace.getByRole("button", { name: "Back" }).click();
  await question
    .getByRole("button", { name: "Keep it and back it up to Bob’s account" })
    .click();
  await shared.expectStatus(/^Backed up/);
  expect((await site.stored(shared.page)).map(history)).toEqual([1]);

  // Ann comes back and wants her own log, not what is now Bob's.
  await shared.manage();
  await shared.button("Sign out").click();
  await shared.confirm("Sign out?", "Sign out");
  await shared.passkeys.replace(annsPasskeys);
  await shared.train(days[1]);
  await shared.tab("Settings");
  await shared.button("Sign in with a passkey").click();
  await question
    .getByRole("button", { name: "Use Owner’s log instead" })
    .click();
  await expect(replace).toContainText("were never backed up");
  await expect(
    replace.getByRole("region", { name: "Owner’s account" }),
  ).toContainText("1 workout,");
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
    /From .+ on \w+\. The latest/,
  );
  await copies.getByRole("button", { name: /^Go back to/ }).click();
  const confirm = ann.sheet("Go back to this copy?");
  await expect(confirm).toContainText("It has 1 workout,");
  const saved = await ann.downloading(() =>
    confirm.getByRole("button", { name: "Go back to this copy" }).click(),
  );
  expect(saved.data.state.history).toHaveLength(2);
  await expect(copies.getByRole("status")).toContainText("back to that copy");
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
  // The last one cannot be removed.
  await expect(passkeys.getByRole("button", { name: /^Remove/ })).toHaveCount(
    0,
  );
  await passkeys.getByRole("button", { name: /^Rename/ }).click();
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
  await phone.button("Create recovery link for Owner").click();
  await phone.confirm("Let Owner back in?", "Create recovery link");
  const link = await phone.page.getByTestId("secret-link").innerText();
  await phone.page.keyboard.press("Escape");

  // A new device without the old passkey.
  const laptop = await device();
  await laptop.page.goto(link);
  await laptop.button("Create a new passkey").click();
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
  await expect(ann.region("Account")).toContainText("You’re signed out");
  expect(await ann.workouts()).toBe(1);
  await expect(site.ops("export", id)).rejects.toThrow(/There is no account/);
  await ann.reload();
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
  await ann.manage();
  await ann.button("Sign out").click();
  await ann.confirm("Sign out?", "Sign out");
  await expect(page.getByRole("region", { name: "Account" })).toContainText(
    "You’re signed out",
  );
});

const notice = (device: Device) =>
  device.page.getByRole("complementary", { name: "Account notice" });

test("a session that the server ended is said on every launch, until answered", async ({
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

  await notice(ann).getByRole("button", { name: "Stay signed out" }).click();
  await expect(ann.sheet("Stay signed out?")).toContainText(
    "Backups stay off until you sign in again",
  );
  await ann.confirm("Stay signed out?", "Stay signed out");
  await expect(notice(ann)).toBeHidden();
  await ann.reload();
  await ann.tab("Settings");
  await expect(ann.region("Account")).toContainText("isn’t being backed up");
  await expect(notice(ann)).toBeHidden();

  // Signing in sends what was logged meanwhile.
  await ann.button("Sign in with a passkey").click();
  await ann.expectStatus(/^Backed up/);
  expect((await site.stored(ann.page)).at(-1)!.history).toHaveLength(2);
  // Leaving on purpose needs no notice.
  await ann.manage();
  await ann.button("Sign out").click();
  await ann.confirm("Sign out?", "Sign out");
  await expect(ann.region("Account")).toContainText("You’re signed out");
  await ann.reload();
  await expect(ann.region("Account")).toContainText("You’re signed out");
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

/** Trains without an account, and then joins on the same device. */
async function trainedThenJoined(site: AccountServer, device: Device) {
  await device.open();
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
  await ann.button("Create invite link").click();
  const link = await ann.page.getByTestId("secret-link").innerText();
  await ann.page.goto(link);
  await ann.page.getByRole("textbox", { name: "Your name" }).fill("Bob");
  await ann.button("Create passkey and join").click();
  const question = ann.sheet("Whose log is this?");
  await expect(question).toContainText("No finished workouts");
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
  const question = ann.sheet("Replace what’s on this device?");
  await expect(question).toContainText(
    "It also replaces the log in your account",
  );
  await expect(question).toContainText("stays under Earlier copies");
  await ann.confirm("Replace what’s on this device?", "Replace with backup");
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
