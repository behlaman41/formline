// What the independent review of 31 December found in the account screens,
// walked the way the reviewer did.
import type { Page } from "@playwright/test";
import { codeIn } from "../server/testing/device.ts";
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { AccountServer, Device } from "./support/accounts";
import { BuilderScreen } from "./support/builder";
import { expect, test } from "./support/phone";
import { admin, inviteFrom, person } from "./support/soft-passkeys";

const SETUP = "How do you want to start?";
const HOUR = 3_600_000;
type Admin = Awaited<ReturnType<typeof admin>>;

const plan = () =>
  handPlan(
    {
      Upper: [["barbell-bench-press", 1]],
      Lower: [
        ["back-squat", 2],
        ["romanian-deadlift", 1],
      ],
    },
    { days: 2 },
  );
/** Day Upper is done, and Day Lower is next. */
function oneWorkout(): State {
  const now = Date.now();
  const state = start(fresh(plan(), now - 60 * HOUR), now - 50 * HOUR);
  for (const entry of state.active!.entries)
    entry.sets = entry.sets.map(() => ({ kg: 60, reps: 8, rir: 2 }));
  return finish(state, now - 49 * HOUR);
}
const file = (state: State) => ({
  name: "log.json",
  content: exportData(state),
});

/** Signed in, with this log from a file. */
async function withLog(app: Device, state = oneWorkout()) {
  await app.page.goto(`${app.url}#/signin`);
  await app.button("Sign in with a passkey").click();
  await expect(app.heading(SETUP)).toBeVisible({ timeout: 20_000 });
  await app.chooseBackup(file(state));
  await backUp(app);
}
/** Without the wait that a change on the device has. */
async function backUp(app: Device) {
  await app.tab("Settings");
  await app.button("Back up now").click();
  await app.expectStatus(/^Backed up/);
}
/** From local mode to a site with accounts, up to the tap that signs in. */
async function toSignIn(app: Device) {
  await app.saved();
  await app.forgetNoAccounts();
  await app.reload();
  await expect(app.welcome).toBeVisible();
  await app.button("Sign in").click();
  await expect(app.heading("Sign in")).toBeVisible();
}
/** Setup's suggestion, opened for a look but not saved yet. */
async function suggested(app: Device) {
  await app.openWithoutAccounts();
  await app.setup.suggest();
  await app.setup.next("Set muscle priorities");
  await app.setup.next("Plan your time");
  await app.setup.next("Equipment and effort");
  await app.setup.build();
}
const choose = (app: Device) => app.sheet("Choose what to keep");
const side = (app: Device, name: string) =>
  choose(app).getByRole("button", { name });
const MINE = "Keep this device’s log";
const THEIRS = "Use the account’s log";

async function toAdmin(app: Device) {
  await app.tab("Settings");
  await app.button("Admin").click();
  await expect(app.heading("Admin")).toBeVisible();
}
const openInvites = (page: Page) =>
  page.getByRole("list", { name: "Open invites" }).getByRole("listitem");

test.describe("2: a plan that someone made is never replaced unasked", () => {
  let asha: Admin;
  let app: Device;
  test.beforeEach(async ({ site, phone }) => {
    asha = await admin(site);
    await withLog(await phone(asha));
    app = await phone(asha);
  });

  test("a suggestion with a day renamed before the first save", async () => {
    await suggested(app);
    const [first] = await app.editor.dayNames();
    const sheet = await app.editor.openDay(first);
    const day = await sheet.rename("My custom day");
    await day.done();
    await app.button("Save plan").click();
    await expect(app.heading("My custom day")).toBeVisible();
    await toSignIn(app);
    await expect(
      app.page.getByText(
        "This device has a plan of its own. If your account has a log, you choose which to keep.",
      ),
    ).toBeVisible();
    await app.button("Sign in with a passkey").click();

    await expect(choose(app)).toContainText("has a plan of its own");
    await expect(side(app, MINE)).toContainText(
      /No workouts yet.*Plan: .*, \d days: My custom day, /s,
    );
    await expect(side(app, THEIRS)).toContainText(
      /1 workout.*Plan: .*, 2 days: Day Upper, Day Lower/s,
    );
    // It says where the copy goes, and there it can be told by its plan.
    await expect(side(app, THEIRS)).toContainText("keep a copy in Settings");
    await app.downloading(() => side(app, THEIRS).click());
    await expect(choose(app)).toBeHidden();
    await app.expectStatus(/^Backed up/);
    const kept = app.region("Kept on this device");
    await expect(kept.getByRole("listitem")).toContainText([/My custom day/]);
    await kept.getByRole("button", { name: "Restore" }).click();
    await expect(app.sheet("Replace this device’s log?")).toContainText(
      "My custom day",
    );
    await app.downloading(() =>
      app.confirm("Replace this device’s log?", "Replace log"),
    );
    await expect(app.heading("My custom day")).toBeVisible();
  });

  test("a split built by hand, kept in place of the account’s log", async () => {
    await app.openWithoutAccounts();
    const split = new BuilderScreen(app);
    await split.open(2);
    await split.shape("Upper");
    await split.pick(["Barbell Bench Press"]);
    await split.tap(split.day(2));
    await split.shape("Lower");
    await split.pick(["Back Squat"]);
    await split.tap(split.week);
    await split.tap(split.save);
    await expect(app.button(/^Start /)).toBeVisible();
    await toSignIn(app);
    await app.button("Sign in with a passkey").click();
    await expect(side(app, MINE)).toContainText("Plan: My split, 2 days");
    await side(app, MINE).click();
    await expect(choose(app)).toBeHidden();
    await app.expectStatus(/^Backed up/);
    expect(await app.workouts()).toBe(0);
  });

  test("a plan edited after it was saved", async () => {
    await app.openWithoutAccounts();
    await app.chooseBackup(file(fresh(plan(), Date.now())));
    await app.tab("Plan");
    await app.button("Edit plan and goals").click();
    const sheet = await app.editor.openDay("Day Upper");
    const day = await sheet.rename("My custom day");
    await day.done();
    await app.button("Save changes").click();
    await toSignIn(app);
    await app.button("Sign in with a passkey").click();
    await expect(side(app, MINE)).toContainText("My custom day, Day Lower");
  });

  test("a suggestion that nobody touched gives way, as the screen says", async () => {
    await suggested(app);
    await app.button("Save plan").click();
    await expect(app.button(/^Start /)).toBeVisible();
    await toSignIn(app);
    await expect(
      app.page.getByText(
        "If your account has a log, it replaces the suggested plan on this device. Settings keeps a copy.",
      ),
    ).toBeVisible();
    await app.button("Sign in with a passkey").click();
    await expect(app.heading("Day Lower")).toBeVisible({ timeout: 20_000 });
    await expect(app.page.getByRole("dialog")).toHaveCount(0);
    await app.tab("Settings");
    await expect(
      app.region("Kept on this device").getByRole("listitem"),
    ).toHaveCount(1);
  });

  test("in an account without a log it stays, and nobody asks whose it is", async ({
    site,
    phone,
  }) => {
    const bob = person(site);
    await bob.join(codeIn(await inviteFrom(asha)), "Bob");
    const his = await phone(bob);
    await his.openWithoutAccounts();
    await his.chooseBackup(file(fresh(plan(), Date.now())));
    await toSignIn(his);
    await his.button("Sign in with a passkey").click();
    await expect(his.heading("Day Upper")).toBeVisible({ timeout: 20_000 });
    await expect(his.page.getByRole("dialog")).toHaveCount(0);
  });

  test("it stays on the device if they sign out instead of answering", async () => {
    await app.openWithoutAccounts();
    const mine = handPlan({
      Push: [["barbell-bench-press", 2]],
      Pull: [["barbell-row", 2]],
    });
    await app.chooseBackup(file(fresh(mine, Date.now())));
    await toSignIn(app);
    await app.button("Sign in with a passkey").click();
    await expect(choose(app)).toBeVisible({ timeout: 20_000 });
    await choose(app).getByRole("button", { name: "Decide later" }).click();
    await app.tab("Settings");
    await app.button("Manage account").click();
    await app.button("Sign out").click();
    await app.confirm("Sign out?", "Sign out");
    await expect(app.heading("Sign in")).toBeVisible();
    // Whoever made it can still open it, and is told the same as before.
    await expect(
      app.page.getByText(
        "This device has a plan of its own. If your account has a log, you choose which to keep.",
      ),
    ).toBeVisible();
  });
});

/** Both phones did Day Lower while the server was away, with other weights. */
async function apart(site: AccountServer, a: Device, b: Device) {
  await a.readyOffline();
  await b.readyOffline();
  await site.stop();
  for (const [app, kg] of [
    [a, "80"],
    [b, "50"],
  ] as const) {
    await app.tab("Today");
    await app.start("Day Lower");
    await app.workout.log(1, { kg, reps: "8", rir: "2" });
    await app.button("Finish").click();
    await app.button("Finish and skip 2 sets").click();
    await app.button("Done").click();
    await app.expectStatus(/^Waiting to back up/);
  }
  await site.start();
  await a.button("Back up now").click();
  await a.expectStatus(/^Backed up/);
}
async function twoPhones(
  site: AccountServer,
  phone: (whose: Admin) => Promise<Device>,
) {
  const asha = await admin(site);
  const a = await phone(asha);
  await withLog(a);
  const b = await phone(asha);
  await b.page.goto(`${b.url}#/signin`);
  await b.button("Sign in with a passkey").click();
  await expect(b.heading("Day Lower")).toBeVisible({ timeout: 20_000 });
  await apart(site, a, b);
  return b;
}

test("3: two logs that look alike show the set that differs, wherever one replaces the other", async ({
  site,
  phone,
}) => {
  const app = await twoPhones(site, phone);
  await app.reload();
  await expect(side(app, MINE)).toContainText(
    /2 workouts.*Day Lower, .*: Back Squat 50 kg × 8/s,
  );
  await expect(side(app, THEIRS)).toContainText(
    /2 workouts.*Day Lower, .*: Back Squat 80 kg × 8/s,
  );

  await side(app, MINE).click();
  await app.expectStatus(/^Backed up/);
  await app.button("Manage account").click();
  await app
    .region("Earlier copies")
    .getByRole("button", { name: /^Restore this copy/ })
    .first()
    .click();
  const question = app.sheet("Restore this copy?");
  await expect(question).toContainText(
    /Current log.*Back Squat 50 kg × 8.*Copy of .*Back Squat 80 kg × 8/s,
  );
  await app.downloading(() =>
    question.getByRole("button", { name: "Restore this copy" }).click(),
  );
  await expect(app.region("Earlier copies")).toContainText("Restored.");
});

test("19: put off, the question has one way back on Settings and one elsewhere", async ({
  site,
  phone,
}) => {
  const app = await twoPhones(site, phone);
  await app.tab("Settings");
  await app.reload();
  await choose(app).getByRole("button", { name: "Decide later" }).click();
  const bar = app.page.getByRole("complementary", { name: "Account notice" });
  await expect(app.button("Choose what to keep")).toBeVisible();
  await expect(bar).toHaveCount(0);
  await app.tab("Plan");
  await expect(bar).toContainText("Backup is on hold");
  await bar.getByRole("button", { name: "Choose" }).click();
  await choose(app).getByRole("button", { name: "Decide later" }).click();
  await app.tab("Settings");
  await expect(bar).toHaveCount(0);
  await app.button("Choose what to keep").click();
  await expect(choose(app)).toBeVisible();
});

test("4: someone without a plan sees whose account it is, and can sign out", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const app = await phone(person(site));
  await app.join(await inviteFrom(asha), "Bob");
  await expect(app.heading(SETUP)).toBeVisible();
  await expect(app.page.getByText("Signed in as Bob")).toBeVisible();
  await app.button("Manage account").click();
  await expect(app.heading("Account")).toBeVisible();
  // Back is Back here, by its button and the browser's.
  await app.button("Start").click();
  await expect(app.heading(SETUP)).toBeVisible();
  await app.button("Manage account").click();
  await expect(app.heading("Account")).toBeVisible();
  await app.page.goBack();
  await expect(app.heading(SETUP)).toBeVisible();

  // From a later step too, and back to the answers given so far.
  await app.button("Suggest a plan").click();
  const goal = app.page.getByRole("radio", { name: /Maintain/ });
  await goal.click();
  await app.button("Manage account").click();
  await app.button("Start").click();
  await expect(goal).toBeChecked();

  await app.button("Manage account").click();
  await app.button("Sign out").click();
  await expect(app.sheet("Sign out?")).toContainText(
    "There is no training on this device yet.",
  );
  await app.confirm("Sign out?", "Sign out");
  await expect(app.heading("Sign in")).toBeVisible();
  await expect(app.page.getByText("Signed in as")).toHaveCount(0);
});

test("4: and so does someone who has just recovered their account", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const { accounts } = (await asha.get("/api/accounts")).body;
  const { link } = (
    await asha.send("POST", `/api/accounts/${accounts[0].id}/recovery`, {})
  ).body;
  const app = await phone(asha);
  await app.page.goto(link);
  await app.button("Create new passkey").click();
  await app.button("Continue to Formline").click({ timeout: 20_000 });
  await expect(app.page.getByText("Signed in as Asha")).toBeVisible();
  await app.button("Manage account").click();
  await expect(app.button("Sign out")).toBeVisible();
});

test("6: invites made in the same minute are told apart, in the list and the question", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const app = await phone(asha);
  const { page } = app;
  await withLog(app);
  await toAdmin(app);
  const sent: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/invites/.test(request.url()))
      sent.push(request.postData() ?? "");
  });
  const links: string[] = [];
  for (const whose of ["Sam", "", ""]) {
    await app.button("Create invite").click();
    await page.getByRole("textbox", { name: /^For/ }).fill(whose);
    await app.button("Create link").click();
    const link = page.getByTestId("secret-link");
    await expect(app.sheet("Send invite")).toContainText(
      whose ? "For Sam, until" : /Invite [0-9A-F]{4}\. For one person/,
    );
    links.push(await link.innerText());
    await app.handOver();
  }
  const rows = openInvites(page);
  await expect(rows).toHaveCount(3);
  const names = await rows.locator(".ac-item-title").allInnerTexts();
  expect(new Set(names).size).toBe(3);
  expect(names).toContain("For Sam");
  // Neither the link nor its code is in the list, and the name went nowhere.
  const text = await page.locator("main").innerText();
  for (const link of links) expect(text).not.toContain(codeIn(link));
  expect(
    names.filter((name) => /^Invite [0-9A-F]{4,}$/.test(name)),
  ).toHaveLength(2);
  for (const name of names)
    if (name.startsWith("Invite "))
      for (const link of links)
        expect(codeIn(link).toUpperCase()).not.toContain(name.slice(7));
  expect(sent.join()).not.toContain("Sam");

  await rows
    .filter({ hasText: "For Sam" })
    .getByRole("button", { name: /^Withdraw the invite: For Sam/ })
    .click();
  await expect(app.sheet("Withdraw this invite?")).toContainText("For Sam.");
  await app.confirm("Withdraw this invite?", "Withdraw invite");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "For Sam" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Past invites" })).toContainText(
    /Withdrawn.*For Sam/s,
  );
  // Sam's stopped working, and the others did not.
  expect((await person(site).join(codeIn(links[0]), "Sam")).status).toBe(404);
  expect((await person(site).join(codeIn(links[1]), "Eve")).status).toBe(201);
});

test("8: dismissing the question about an unsent link returns to the link", async ({
  site,
  phone,
}) => {
  const app = await phone(await admin(site));
  const { page } = app;
  await withLog(app);
  await toAdmin(app);
  await app.button("Create invite").click();
  await app.button("Create link").click();
  const link = await page.getByTestId("secret-link").innerText();
  const question = app.sheet("Close without sending?");
  for (const dismiss of [
    () => question.getByRole("button", { name: "Close" }).click(),
    () => page.keyboard.press("Escape"),
    () => page.goBack(),
  ]) {
    await page.goBack();
    await expect(question).toBeVisible();
    await expect(question.getByRole("button")).toHaveText([
      "",
      "Withdraw invite",
      "Back to the invite",
    ]);
    await dismiss();
    await expect(page.getByTestId("secret-link")).toHaveText(link);
  }

  // Where withdrawing fails, there is still a way out, and it says what it does.
  site.fault = ({ method }) =>
    method === "DELETE" ? { status: 503 } : undefined;
  await page.goBack();
  await question.getByRole("button", { name: "Withdraw invite" }).click();
  await expect(question.getByRole("alert")).toBeVisible();
  // Within reach too on a small phone with large text.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  for (const name of [
    "Close and leave it active",
    "Withdraw invite",
    "Back to the invite",
  ]) {
    const button = question.getByRole("button", { name });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  await question
    .getByRole("button", { name: "Close and leave it active" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(openInvites(page)).toContainText(["Not sent"]);
});

/** A week and a deload, all done. */
function blockDone(): State {
  const now = Date.now();
  const week = plan();
  week.profile.buildingPasses = 1;
  let state = fresh(week, now - 200 * HOUR);
  for (let i = 0; !state.blockComplete; i++) {
    const at = now - (190 - i * 24) * HOUR;
    state = start(state, at);
    for (const entry of state.active!.entries)
      entry.sets = entry.sets.map(() => ({ kg: 60, reps: 8, rir: 2 }));
    state = finish(state, at + HOUR);
  }
  return state;
}

test("20: “Backup restored” leaves the heading it lands on readable", async ({
  phone,
  site,
}) => {
  const app = await phone(person(site), {
    viewport: { width: 320, height: 568 },
  });
  await app.openWithoutAccounts();
  await app.chooseBackup(file(blockDone()));
  const heading = app.heading("Block complete");
  await app.expectNotice("Backup restored", heading);
  const toast = (await app.page.locator(".fl-toast").boundingBox())!;
  const title = (await heading.boundingBox())!;
  expect(
    toast.y >= title.y + title.height || toast.y + toast.height <= title.y,
  ).toBe(true);
});
