// Splits on a device that two people use. A split is made from, and saved over,
// only the training of the person who makes it. Real accounts on a real server.
import type { State } from "../src/model";
import { accountId, type Device, expect, test } from "./support/accounts";
import { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER, liftsOf } from "./support/builder";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Only Chrome has a passkey authenticator for tests",
);
test.setTimeout(120_000);

const KEY = "formline-builder:";
const QUESTION = "Is this training yours?";
const draftOf = (device: App, owner: string) =>
  device.page.evaluate((key) => localStorage.getItem(key), KEY + owner);
/** The log that is on the device now, whatever a window shows. */
const log = (device: App): Promise<State | null> =>
  device.page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("formline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const get = db
            .transaction("snapshots")
            .objectStore("snapshots")
            .get("current");
          get.onsuccess = () => resolve(get.result?.state ?? null);
          get.onerror = () => reject(get.error);
          db.close();
        };
      }),
  );

async function shortWeek(builder: BuilderScreen) {
  await builder.open(2);
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.day(2));
  await builder.pick(LOWER.slice(0, 1));
  await builder.tap(builder.week);
  await expect(builder.save).toBeVisible();
  await builder.kept();
}
const SPLIT = [
  ["Day 1", [["barbell-bench-press", 3]]],
  ["Day 2", [["back-squat", 3]]],
];
const replacing = (app: App) => app.sheet("Replace your plan?");
const confirm = (app: App) =>
  replacing(app).getByRole("button", { name: "Replace plan" });

/** Someone trained here before the site had accounts. Then someone joins. */
async function unclaimed(shared: Device) {
  await shared.openWithoutAccounts();
  const [day] = await shared.setup.shortPlan(1);
  await shared.train(day);
}
async function notNow(shared: Device) {
  const question = shared.sheet(QUESTION);
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Decide later" }).click();
  await expect(shared.page.getByRole("dialog")).toHaveCount(0);
}

test("a split that someone else makes and saves leaves the first person's training and draft alone", async ({
  site,
  device,
}) => {
  const shared = await device();
  const builder = new BuilderScreen(shared);
  await shared.join(site.firstLink, "Ann");
  // Without bodyweight lifts, which is how her settings would be recognised.
  const [day] = await shared.setup.shortPlan(1);
  await shared.train(day);
  await shared.expectStatus(/^Backed up/);
  const ann = await accountId(shared.page);
  await builder.askForPlan();
  await builder.open(3);
  await builder.pick(UPPER.slice(1, 3));
  await builder.kept();
  await builder.back.click();
  const anns = {
    log: await log(shared),
    draft: await draftOf(shared, ann),
    server: (await site.stored(shared.page)).at(-1),
  };
  expect(anns.log!.plan.profile.equipment).not.toContain("bodyweight");
  const annsKeys = await shared.passkeys.list();
  await shared.signOut();

  await shared.passkeys.replace([]);
  await shared.signUp("Bob");
  await expect(shared.heading("How do you want to start?")).toBeVisible();
  const bob = await accountId(shared.page);
  await expect(shared.button(/^Resume split/)).toHaveCount(0);
  await builder.start.click();
  await expect(shared.sheet("How many days?")).toBeVisible();
  await expect(shared.button("Copy current plan")).toHaveCount(0);
  await shared
    .sheet("How many days?")
    .getByRole("button", { name: "Close" })
    .click();
  await shared.sheetsClosed();
  await shortWeek(builder);
  const bobs = JSON.parse((await draftOf(shared, bob))!).draft;
  expect(bobs.plan.profile.equipment).toContain("bodyweight");
  await builder.save.click();
  await expect(shared.button("Start Day 1")).toBeVisible();
  expect(liftsOf((await log(shared))!.plan)).toEqual(SPLIT);
  expect((await log(shared))!.history).toEqual([]);
  expect(await draftOf(shared, bob)).toBeNull();
  await shared.train({ name: "Day 1", lifts: [{ sets: 3 }] }, "20");
  await shared.expectStatus(/^Backed up/);
  expect(await draftOf(shared, ann)).toBe(anns.draft);
  const bobsKeys = await shared.passkeys.list();
  await shared.signOut();

  await shared.passkeys.replace(annsKeys);
  await shared.signIn();
  await shared.expectStatus(/^Backed up/);
  expect(await log(shared)).toEqual(anns.log);
  expect(await draftOf(shared, ann)).toBe(anns.draft);
  expect((await site.stored(shared.page)).at(-1)).toEqual(anns.server);
  await builder.askForPlan();
  await builder.resume("1 of 3 days");
  await builder.toDay.tap();
  await builder.expectLifts(UPPER.slice(1, 3));
  await builder.back.click();
  await shared.signOut();

  await shared.passkeys.replace(bobsKeys);
  await shared.signIn();
  await shared.expectStatus(/^Backed up/);
  expect(liftsOf((await log(shared))!.plan)).toEqual(SPLIT);
  expect(await shared.workouts()).toBe(1);
});

test("training that nobody has claimed is neither copied nor replaced until someone says it is theirs", async ({
  site,
  device,
}) => {
  const shared = await device();
  const { page } = shared;
  const builder = new BuilderScreen(shared);
  await unclaimed(shared);
  const before = await log(shared);
  await shared.join(site.firstLink, "Bob");
  await notNow(shared);
  const bob = await accountId(page);

  await builder.askForPlan();
  await expect(builder.start).toBeEnabled();
  await builder.start.click();
  const why = shared.sheet("Whose training is this?");
  await expect(why).toBeVisible();
  await expect(shared.button("Copy current plan")).toHaveCount(0);
  await expect(shared.sheet("How many days?")).toHaveCount(0);
  await why.getByRole("button", { name: "Cancel" }).click();
  await shared.sheetsClosed();
  await expect(shared.setup.asksAgain).toBeVisible();

  await page.evaluate(() => (location.hash = "#/build"));
  await expect(page).toHaveURL(/#\/plan$/);
  await expect(builder.week.or(builder.save)).toHaveCount(0);
  expect(await draftOf(shared, bob)).toBeNull();
  expect(await draftOf(shared, "device")).toBeNull();
  expect(await log(shared)).toEqual(before);

  // Saying whose it is starts from there, over Plan, and then all of it works.
  await builder.askForPlan();
  await builder.start.click();
  await why.getByRole("button", { name: "Answer now" }).click();
  await shared
    .sheet(QUESTION)
    .getByRole("button", { name: "Yes, back it up" })
    .click();
  await shared.expectStatus(/^Backed up/);
  await shared.sheetsClosed();
  await builder.askForPlan();
  await builder.start.click();
  await shared.button("Copy current plan").click();
  await expect(builder.save).toBeVisible();
  const copy = JSON.parse((await draftOf(shared, bob))!).draft;
  expect(copy.plan.profile).toEqual(before!.plan.profile);
  await builder.save.click();
  await confirm(shared).click();
  await expect(shared.button(/^Start /)).toBeVisible();
  const after = (await log(shared))!;
  expect(after.blockId).not.toBe(before!.blockId);
  expect(after.history).toEqual(before!.history);
  expect(await draftOf(shared, bob)).toBeNull();
});

test("a window from before a sign-in cannot replace training that waits for an answer", async ({
  site,
  device,
}) => {
  const shared = await device();
  const builder = new BuilderScreen(shared);
  await unclaimed(shared);
  await builder.askForPlan();
  await shortWeek(builder);
  await builder.back.or(shared.button(/^(Back to )?Day \d$/)).click();
  const page = await shared.page.context().newPage();
  await page.goto(`${site.url}#/build`);
  const other = new BuilderScreen(new App(page, site.url));
  await expect(other.week.or(other.save)).toBeVisible();
  if (await other.week.isVisible()) await other.week.click();
  await other.save.click();
  await expect(replacing(other.app)).toBeVisible();

  await shared.page.bringToFront();
  await shared.join(site.firstLink, "Bob");
  await notNow(shared);
  const before = await log(shared);
  const draft = await draftOf(shared, "device");
  expect(draft).not.toBeNull();
  await page.bringToFront();
  await confirm(other.app).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(`Answer “${QUESTION}” first`);
  expect(await log(shared)).toEqual(before);
  expect(await draftOf(shared, "device")).toBe(draft);

  // Once it is Bob's, so is the split, and the same window saves it.
  await shared.page.bringToFront();
  await shared.button("Choose").click();
  await shared
    .sheet(QUESTION)
    .getByRole("button", { name: "Yes, back it up" })
    .click();
  await shared.expectStatus(/^Backed up/);
  const bob = await accountId(shared.page);
  await expect.poll(() => draftOf(shared, bob)).not.toBeNull();
  await page.bringToFront();
  await expect(other.save).toBeVisible();
  await other.save.click();
  await confirm(other.app).click();
  await expect(other.app.button("Start Day 1")).toBeVisible();
  const after = (await log(shared))!;
  expect(liftsOf(after.plan)).toEqual(SPLIT);
  expect(after.history).toEqual(before!.history);
  expect(await draftOf(shared, bob)).toBeNull();
});
