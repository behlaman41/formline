// Two people who use one browser, one after the other. What one of them has
// must not be shown to the other, or end up in the other's account.
import {
  type AccountServer,
  type Device,
  expect,
  Passkeys,
  test,
} from "./support/accounts";

import { Finger } from "./support/finger";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Only Chrome has a passkey authenticator for tests",
);
test.setTimeout(120_000);

/** Ann trains twice and signs out. The second time is not in her account. */
async function annWasHere(site: AccountServer, device: Device) {
  await device.join(site.firstLink, "Ann");
  const [day, second] = await device.setup.shortPlan(1);
  await device.train(day);
  await device.expectStatus(/^Backed up/);
  site.fault = ({ method, url }) =>
    method === "PUT" && url === "/api/sync"
      ? { status: 500, body: { error: "internal_error" } }
      : undefined;
  await device.train(second);
  await device.expectStatus(/^Waiting to back up/);
  const keys = await device.passkeys.list();
  await device.signOut();
  site.fault = () => undefined;
  return { day, second, keys };
}

/** What a page has in each kind of storage that an app can read. */
const drafts = (device: Device) =>
  device.page.evaluate(() => [
    localStorage.getItem("formline-workout-draft"),
    localStorage.getItem("formline-workout-question"),
    sessionStorage.getItem("formline.setup"),
  ]);

const signOut = async (device: Device, url: string) => {
  await device.page.goto(`${url}#/account`);
  await device.button("Sign out").click();
  await device.confirm("Sign out?", "Sign out");
  await expect(device.welcome).toBeVisible();
};

test("someone else starts with a device of their own, and the first gets hers back", async ({
  site,
  device,
}) => {
  const shared = await device();
  const downloads: string[] = [];
  shared.page.on("download", (file) =>
    downloads.push(file.suggestedFilename()),
  );
  const { day, keys } = await annWasHere(site, shared);

  // Signed out, there is no way to her training, and no word about whose it is.
  const outside = () =>
    shared.page.evaluate(() => document.body.innerText + document.title);
  expect(await outside()).not.toMatch(/Ann|workout\b.*\d|Download/);
  expect(await outside()).not.toContain(day.name);

  await shared.passkeys.replace([]);
  await shared.signUp("Bob");
  await expect(shared.heading("How do you want to start?")).toBeVisible();
  await expect(shared.page.getByRole("dialog")).toHaveCount(0);

  // Bob makes a plan and trains. Only that is in his account and on screen.
  const [his] = await shared.setup.shortPlan(1);
  await shared.train(his, "20");
  await shared.expectStatus(/^Backed up/);
  expect(await shared.workouts()).toBe(1);
  await expect(shared.region("Kept on this device")).toHaveCount(0);
  await expect(shared.page.getByText("Ann", { exact: false })).toHaveCount(0);
  const stored = await site.stored(shared.page);
  for (const { history } of stored) expect(history.length).toBeLessThan(2);
  expect(JSON.stringify(stored)).not.toContain('"kg":60');
  const bobs = await shared.passkeys.list();
  await shared.signOut();
  await expect(shared.button(/^Download/)).toHaveCount(0);

  // Ann finds her log as she left it, with what was never backed up.
  await shared.passkeys.replace(keys);
  await shared.signIn();
  await shared.expectStatus(/^Backed up/);
  await expect(shared.page.getByRole("dialog")).toHaveCount(0);
  expect(await shared.workouts()).toBe(2);
  expect((await site.stored(shared.page)).at(-1)!.history).toHaveLength(2);
  expect(downloads).toEqual([]);
  const { data } = await shared.exportBackup();
  expect(JSON.stringify(data)).toContain('"kg":60');
  expect(JSON.stringify(data)).not.toContain('"kg":20');

  // And so does Bob.
  await shared.signOut();
  await shared.passkeys.replace(bobs);
  await shared.signIn();
  await shared.expectStatus(/^Backed up/);
  expect(await shared.workouts()).toBe(1);
});

test("signing out closes a workout in progress, and only its owner opens it again", async ({
  site,
  device,
}) => {
  const shared = await device();
  await shared.join(site.firstLink, "Ann");
  const [day] = await shared.setup.shortPlan(1);
  await shared.start(day.name);
  await shared.workout.log(1, { kg: "60", reps: "10", rir: "2" });
  await shared.workout.fill({ kg: "123.5" });
  await expect.poll(async () => (await drafts(shared))[0]).toContain("123.5");
  const keys = await shared.passkeys.list();
  await signOut(shared, site.url);
  expect(await drafts(shared)).toEqual([null, null, null]);

  const { page } = shared;
  for (const address of ["workout", "settings", "today", "account"]) {
    await page.evaluate((to) => (location.hash = `#/${to}`), address);
    await expect(shared.welcome, address).toBeVisible();
    await expect(shared.workout.screen, address).toHaveCount(0);
    // A new launch does not show it for a moment either.
    await page.addInitScript(() => {
      Object.assign(window, { seen: "" });
      new MutationObserver(() => {
        const title = document.querySelector("h1")?.textContent ?? "";
        Object.assign(window, {
          seen: `${Reflect.get(window, "seen")}|${title}`,
        });
      }).observe(document, { childList: true, subtree: true });
    });
    await page.reload();
    await expect(shared.welcome, address).toBeVisible();
    expect(await page.evaluate(() => Reflect.get(window, "seen"))).not.toMatch(
      /Press|Bench|Today|Settings/,
    );
    await expect(page.getByRole("navigation"), address).toHaveCount(0);
  }

  // The address still says workout when the next person comes.
  await page.evaluate(() => (location.hash = "#/workout"));
  await shared.passkeys.replace([]);
  await shared.signUp("Bob");
  await expect(shared.heading("How do you want to start?")).toBeVisible();
  await expect(shared.workout.screen).toHaveCount(0);
  expect(await site.stored(page)).toEqual([]);
  await signOut(shared, site.url);

  await shared.passkeys.replace(keys);
  await shared.signIn();
  await expect(shared.workout.screen).toBeVisible();
  await expect(page.getByText(/60 kg × 10/).first()).toBeVisible();
  await expect(page.getByText("123.5")).toHaveCount(0);
});

test("someone else signing in closes the workout that another window shows", async ({
  site,
  device,
}) => {
  const shared = await device();
  await shared.join(site.firstLink, "Ann");
  const [day] = await shared.setup.shortPlan(1);
  await shared.tab("Settings");
  await shared.button("Admin").click();
  await shared.button("Create invite").click();
  const link = await shared.page.getByTestId("secret-link").innerText();
  await shared.open();
  await shared.start(day.name);
  await shared.workout.log(1, { kg: "60", reps: "10", rir: "2" });

  // Bob joins in a second window, without Ann signing out.
  const second = await shared.page.context().newPage();
  const cdp = await second.context().newCDPSession(second);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await second.goto(link);
  await second.getByRole("textbox", { name: "Your name" }).fill("Bob");
  await second.getByRole("button", { name: "Create passkey and join" }).click();
  await expect(
    second.getByRole("heading", { name: "How do you want to start?" }),
  ).toBeVisible();
  await expect(shared.workout.screen).toHaveCount(0);
  await expect(shared.heading("How do you want to start?")).toBeVisible();
  expect(await site.stored(second)).toEqual([]);
});

test("half-made choices in Setup are not there for the next person", async ({
  site,
  device,
}) => {
  const shared = await device();
  await shared.join(site.firstLink, "Ann");
  await shared.open();
  await shared.setup.suggest();
  await shared.setup.next("Set muscle priorities");
  await shared.setup.next("Plan your time");
  expect((await drafts(shared))[2]).not.toBeNull();
  const keys = await shared.passkeys.list();
  await signOut(shared, site.url);
  // They are gone as soon as she leaves, for her as well.
  expect(await drafts(shared)).toEqual([null, null, null]);
  await shared.passkeys.replace([]);
  await shared.signUp("Bob");
  await expect(shared.heading("How do you want to start?")).toBeVisible();
  await signOut(shared, site.url);
  await shared.passkeys.replace(keys);
  await shared.signIn();
  await expect(shared.heading("How do you want to start?")).toBeVisible();
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("a screen that a finger holds in sight goes when someone else signs in", async ({
    site,
    device,
  }) => {
    const shared = await device();
    const { page } = shared;
    // Bob has trained here before, and then Ann, who is signed in now.
    await shared.join(site.firstLink, "Bob");
    const [his] = await shared.setup.shortPlan(1);
    await shared.train(his, "20");
    await shared.expectStatus(/^Backed up/);
    const bobs = await shared.passkeys.list();
    await shared.signOut();
    await shared.passkeys.replace([]);
    await shared.signUp("Ann");
    const [day, second] = await shared.setup.shortPlan(1);
    await shared.train(day);
    await shared.train(second);
    await shared.expectStatus(/^Backed up/);
    const rows = page.locator("[data-item]");
    await shared.tab("History");
    await expect(rows).toHaveCount(2);
    const hers = await rows.evaluateAll((all) =>
      all.map((row) => (row as HTMLElement).dataset.item!),
    );
    await shared.tab("Plan");
    await page.waitForTimeout(900);

    // Bob is about to sign in, in a second window.
    const other = await page.context().newPage();
    await (await Passkeys.on(other)).replace(bobs);
    await other.goto(`${site.url}#/signin`);
    const signIn = other.getByRole("button", {
      name: "Sign in with a passkey",
    });
    await expect(signIn).toBeVisible();

    const title = (await page.locator("main h1").boundingBox())!;
    const finger = new Finger(page);
    const y = title.y + title.height / 2;
    await finger.down([title.x + 30, y]);
    await finger.move([title.x + 150, y], 120);
    await expect(page.locator("[data-aside] [data-item]")).toHaveCount(2);
    await signIn.click();
    await expect(other.getByRole("heading", { name: "Sign in" })).toBeHidden({
      timeout: 20_000,
    });
    const here = () =>
      rows.evaluateAll((all) =>
        all.map((row) => (row as HTMLElement).dataset.item!),
      );
    for (const id of hers) await expect.poll(here).not.toContain(id);
    await expect(page.locator("main")).toHaveCount(1);
    await expect(page.locator(".fl-deck")).not.toHaveAttribute("data-moving");
    await finger.up();
    await shared.tab("History");
    await expect(rows).toHaveCount(1);
    expect(hers).not.toContain((await here())[0]);
  });
});
