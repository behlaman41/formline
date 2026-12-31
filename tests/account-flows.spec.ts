// Every way through the account screens: how someone gets there, what the next
// screen is called, where Back leads and where they end up.
import type { Page } from "@playwright/test";
import { codeIn, type Device as Person } from "../server/testing/device.ts";
import type { AccountServer, Device } from "./support/accounts";
import { expect, test } from "./support/phone";
import { admin, inviteFrom, person } from "./support/soft-passkeys";

const SETUP = "How do you want to start?";
const name = (page: Page) => page.getByRole("textbox", { name: "Your name" });
const setSignUps = (owner: Person, enabled: boolean) =>
  owner.send("PUT", "/api/sign-up/settings", { enabled });
async function recovery(owner: Person, whose: string): Promise<string> {
  const { accounts } = (await owner.get("/api/accounts")).body;
  const { id } = accounts.find(
    ({ displayName }: { displayName: string }) => displayName === whose,
  );
  return (await owner.send("POST", `/api/accounts/${id}/recovery`, {})).body
    .link;
}
/** Signed in on a phone, with a plan. */
async function atHome(app: Device) {
  await app.page.goto(`${app.url}#/signin`);
  await app.button("Sign in with a passkey").click();
  await expect(app.heading(SETUP)).toBeVisible({ timeout: 20_000 });
  return app.setup.shortPlan(1);
}
/** The person is still there, but the server has ended their session. */
const endSession = (site: AccountServer) => {
  site.fault = ({ url }) =>
    url?.startsWith("/api/session") || url?.startsWith("/api/sync")
      ? { status: 401, body: { error: "signed_out" } }
      : undefined;
};
const notice = (app: Device) =>
  app.page.getByRole("complementary", { name: "Account notice" });
const openInvites = (app: Device) =>
  app.page.getByRole("list", { name: "Open invites" }).getByRole("listitem");
const code = (app: Device) => app.page.getByTestId("secret-link");

test("from an invite to signing in, and back to it", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  await setSignUps(asha, false);
  const invite = await inviteFrom(asha);
  const app = await phone(person(site));
  await app.page.goto(invite);
  await expect(app.heading("Asha invited you to Formline")).toBeVisible();
  await name(app.page).fill("Bob");
  await app.button("Sign in").click();
  await expect(app.heading("Sign in")).toBeVisible();
  // They have an invite, so they are not told to ask for one.
  await expect(app.page.getByText("Ask the admin")).toHaveCount(0);
  expect(app.page.url()).not.toContain(codeIn(invite));
  await app.button("Sign in with a passkey").click();
  await expect(app.page.getByRole("alert")).toBeVisible();
  await expect(
    app.page.getByText("Go back to the invite to create it"),
  ).toBeVisible();
  await app.button("Back to the invite").click();
  await expect(app.heading("Asha invited you to Formline")).toBeVisible();
  await expect(name(app.page)).toHaveValue("Bob");
  await app.button("Create passkey and join").click();
  await expect(app.heading(SETUP)).toBeVisible({ timeout: 20_000 });
});

test("signing in first is a screen of its own, with Back", async ({
  site,
  phone,
}) => {
  await admin(site);
  const app = await phone(person(site));
  await app.open();
  await expect(app.welcome).toBeVisible();
  await name(app.page).fill("Bob");
  await app.button("Sign in").click();
  await expect(app.heading("Sign in")).toBeVisible();
  await app.page.goBack();
  await expect(app.welcome).toBeVisible();
  await expect(name(app.page)).toHaveValue("Bob");
  // Someone who has an account but no passkey here hears what can be done.
  await app.button("Sign in").click();
  await app.button("Sign in with a passkey").click();
  await expect(
    app.page.getByText("The admin can send you a recovery link"),
  ).toBeVisible();
});

test("with sign-ups closed, both screens say how to get an account", async ({
  site,
  phone,
}) => {
  await setSignUps(await admin(site), false);
  const app = await phone(person(site));
  await app.open();
  const why = app.page.getByText(
    "New accounts are closed. Ask the admin for an invite link.",
  );
  await expect(why).toBeVisible();
  await app.button("Sign in").click();
  await expect(app.heading("Sign in")).toBeVisible();
  await expect(why).toBeVisible();
  await expect(app.button("Create account")).toHaveCount(0);
});

test("a new phone and a server that wakes up: Setup does not come and go", async ({
  site,
  phone,
}) => {
  await admin(site);
  const app = await phone(person(site));
  let wake = () => {};
  const asleep = new Promise<void>((resolve) => (wake = resolve));
  site.fault = ({ url }) => (url === "/healthz" ? asleep : undefined);
  await app.page.addInitScript(() => {
    const headings: string[] = [];
    Object.assign(window, { headings });
    new MutationObserver(() => {
      const text = document.querySelector("h1")?.textContent;
      if (text && headings.at(-1) !== text) headings.push(text);
    }).observe(document, { childList: true, subtree: true });
  });
  await app.open();
  // Longer than an answer is waited for with a log on the device.
  await app.page.waitForTimeout(6_000);
  await expect(app.heading(SETUP)).toHaveCount(0);
  wake();
  await expect(app.welcome).toBeVisible({ timeout: 15_000 });
  expect(
    await app.page.evaluate(() => Reflect.get(window, "headings")),
  ).not.toContain(SETUP);
});

test("a question that fails is not asked a second time behind the person’s back", async ({
  site,
  phone,
}) => {
  await admin(site);
  const app = await phone(person(site));
  let asked = 0;
  site.fault = ({ url }) => {
    if (url !== "/healthz") return;
    asked++;
    // Unlike a cut connection, browsers do not repeat this by themselves.
    return { status: 503 };
  };
  await app.open();
  await expect(app.heading("Formline didn’t answer")).toBeVisible();
  // A page that is being left would ask into the void, and WebKit reports that.
  expect(asked).toBe(1);
  await app.button("Try again").click();
  await expect.poll(() => asked).toBe(2);
});

test("a page that is being left asks nothing, and one that stays asks after all", async ({
  site,
  phone,
}) => {
  await admin(site);
  const app = await phone(person(site));
  await app.open();
  await expect(app.welcome).toBeVisible();
  let asked = 0;
  site.fault = ({ url }) => void (url === "/healthz" && asked++);
  await app.page.evaluate(() => {
    dispatchEvent(new Event("beforeunload", { cancelable: true }));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await app.page.waitForTimeout(400);
  expect(asked).toBe(0);
  await expect.poll(() => asked).toBe(1);
});

test("a new phone and a server that never answers: it says so, and opens if asked", async ({
  site,
  phone,
}) => {
  await admin(site);
  const app = await phone(person(site));
  site.fault = ({ url }) => (url === "/healthz" ? "drop" : undefined);
  await app.open();
  await expect(app.heading("Formline didn’t answer")).toBeVisible({
    timeout: 20_000,
  });
  await expect(app.page.getByRole("button")).toHaveText([
    "Try again",
    "Open Formline",
  ]);
  await app.button("Open Formline").click();
  await expect(app.heading(SETUP)).toBeVisible();
});

test("signing out says what stays, and ends where the training opens again", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const app = await phone(asha);
  const [day] = await atHome(app);
  await app.train(day);
  await app.expectStatus(/^Backed up/);
  await app.button("Manage account").click();
  await app.button("Sign out").click();
  await app.confirm("Sign out?", "Cancel");
  await expect(app.heading("Account")).toBeVisible();
  await app.button("Sign out").click();
  await app.confirm("Sign out?", "Sign out");
  await expect(app.closed).toBeVisible();
  await expect(
    app.page.getByText(
      "You’re signed out. Your training is still on this device.",
    ),
  ).toBeVisible();
  await app.reload();
  await expect(app.closed).toBeVisible();
  await expect(
    app.page.getByText("Open the training on this device."),
  ).toBeVisible();
  // Someone else may want in, and can look without anything happening.
  await app.button("Create account").click();
  await expect(app.heading("Create account")).toBeVisible();
  await app.page.goBack();
  await expect(app.closed).toBeVisible();
  await app.button("Sign in with a passkey").click();
  // On Today, and not on the screen that it was closed on.
  await expect(app.button(/^Start /)).toBeVisible({ timeout: 20_000 });
  expect(await app.workouts()).toBe(1);
});

test("deleting the account ends on a screen that says it is gone", async ({
  site,
  phone,
}) => {
  const app = await phone(await admin(site));
  const [day] = await atHome(app);
  await app.train(day);
  await app.expectStatus(/^Backed up/);
  await app.button("Manage account").click();
  await app.button("Delete account").click();
  const { data } = await app.downloading(() =>
    app.confirm("Delete your account?", "Delete account"),
  );
  expect(data.state.history).toHaveLength(1);
  await expect(app.heading("Your account is deleted")).toBeVisible();
  await expect(
    app.page.getByText(
      "Your log is in the backup file that was just downloaded.",
    ),
  ).toBeVisible();
});

test("another device is only signed out after a yes, which names it", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const app = await phone(asha);
  await atHome(app);
  await app.expectStatus(/backed up|back up/i);
  await app.manage();
  const devices = app.region("Signed-in devices");
  const others = devices.getByRole("button", { name: /^Sign out (?!every)/ });
  await expect(others).toHaveCount(1);
  await others.click();
  const question = app.sheet(/^Sign out .+\?$/);
  await expect(question).toContainText(
    "Its log stays on it and can still be opened there. It stops backing up",
  );
  await app.page.goBack();
  await expect(question).toBeHidden();
  await expect(others).toHaveCount(1);
  await others.click();
  await question.getByRole("button", { name: "Sign out device" }).click();
  await expect(others).toHaveCount(0);
  await expect(app.heading("Account")).toBeVisible();
});

test("signing in from Settings goes to one screen, and returns to Settings", async ({
  site,
  phone,
}) => {
  const app = await phone(await admin(site));
  const [day] = await atHome(app);
  await app.train(day);
  await app.expectStatus(/^Backed up/);
  endSession(site);
  await app.reload();
  await expect(notice(app)).toContainText("You’ve been signed out");
  await app.region("Account").getByRole("button", { name: "Sign in" }).click();
  await expect(app.heading("Sign in")).toBeVisible();
  await app.button("Not now").click();
  await expect(app.heading("Settings")).toBeVisible();

  // From the notice on another screen, Not now leads back to that one.
  await app.tab("Plan");
  await notice(app).getByRole("button", { name: "Sign in" }).click();
  await expect(app.heading("Sign in")).toBeVisible();
  await app.button("Not now").click();
  await expect(app.page).toHaveURL(/#\/plan$/);
  await app.tab("Settings");

  site.fault = () => undefined;
  await app.region("Account").getByRole("button", { name: "Sign in" }).click();
  await app.button("Sign in with a passkey").click();
  await expect(app.heading("Settings")).toBeVisible({ timeout: 20_000 });
  await expect(app.status).toHaveText(/^Backed up/, { timeout: 15_000 });
  await expect(notice(app)).toBeHidden();
});

test("a recovery link says whose account it is, and what it changes here", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const bob = person(site);
  await bob.join(codeIn(await inviteFrom(asha)), "Bob");

  // On a new phone.
  const link = await recovery(asha, "Bob");
  const app = await phone(bob);
  await app.page.goto(link);
  await expect(app.heading("Recover Bob’s account")).toBeVisible();
  await app.button("Sign in instead").click();
  await expect(app.heading("Sign in")).toBeVisible();
  await app.button("Back to recovery").click();
  await expect(app.heading("Recover Bob’s account")).toBeVisible();
  await app.button("Create new passkey").click();
  await expect(app.heading("Account")).toBeVisible({ timeout: 20_000 });
  await expect(app.page.getByText("You’re back in")).toBeVisible();
  // Without a plan there is no Settings yet, only the way on.
  await expect(app.button("Settings")).toHaveCount(0);
  await app.button("Continue to Formline").click();
  await expect(app.heading(SETUP)).toBeVisible();

  // The same link again says at once that it is used up.
  const again = await phone(bob);
  await again.page.goto(link);
  await expect(again.heading("This recovery link doesn’t work")).toBeVisible();

  // Where somebody else is signed in, it says who that is.
  const ashas = await phone(asha);
  await atHome(ashas);
  await ashas.page.goto(await recovery(asha, "Bob"));
  await expect(
    ashas.page.getByText(
      "You’re signed in as Asha. This signs you out of that account here.",
    ),
  ).toBeVisible();
  await ashas.button("Not now").click();
  await expect(ashas.button(/^Start /)).toBeVisible();
  // For one's own account it only adds a passkey.
  await ashas.page.goto(await recovery(asha, "Asha"));
  await expect(
    ashas.page.getByText("This adds another passkey to it."),
  ).toBeVisible();
});

test("an invite: words, link, sent, and the list says how far it got", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const app = await phone(asha);
  const { page } = app;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => {} },
    });
  });
  await atHome(app);
  await app.tab("Settings");
  await app.button("Admin").click();
  await expect(app.heading("Admin")).toBeVisible();

  // Looking at it, and changing the words, makes nothing.
  await app.button("Create invite").click();
  await expect(app.sheet("Create invite")).toContainText(
    "There is none until you create it",
  );
  await page.goBack();
  await expect(app.sheet("Create invite")).toBeHidden();
  await expect(page.getByText("No invites waiting.")).toBeVisible();

  // Closing a link that nobody has asks once, in one place, with a way back.
  await app.button("Create invite").click();
  await app.button("Create link").click();
  const made = await code(app).innerText();
  await expect(app.sheet("Send invite")).toContainText("Nobody has it yet");
  await app.button("Close").click();
  const unsent = app.sheet("Close without sending?");
  await expect(unsent).toContainText("can’t be shown again");
  await unsent.getByRole("button", { name: "Back to the invite" }).click();
  await expect(code(app)).toHaveText(made);
  await page.keyboard.press("Escape");
  await unsent.getByRole("button", { name: "Withdraw invite" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("No invites waiting.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Past invites" })).toContainText(
    "Withdrawn",
  );

  // Closing the question is not closing the link, whose words it asks about.
  await app.button("Create invite").click();
  await app.button("Create link").click();
  const other = await code(app).innerText();
  await page.keyboard.press("Escape");
  await unsent.getByRole("button", { name: "Close", exact: true }).click();
  await expect(code(app)).toHaveText(other);
  await expect(app.sheet("Send invite")).toContainText("Nobody has it yet");
  await app.handOver();

  // Copied, it says so there and in the list, and closes without a question.
  await app.button("Create invite").click();
  await app.button("Create link").click();
  await app.button("Copy").click();
  await expect(app.sheet("Send invite")).toContainText("Copied. Now paste it");
  const sent = await code(app).innerText();
  await app.button("Close").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(openInvites(app)).toContainText([
    "Copied, not used yet",
    "Copied, not used yet",
  ]);

  // Used, it is a person.
  await person(site).join(codeIn(sent), "Eve");
  await app.button("Settings").click();
  await app.button("Admin").click();
  await expect(page.getByRole("list", { name: "Past invites" })).toContainText(
    "Used by Eve",
  );
  await expect(openInvites(app)).toHaveCount(1);
});

test("closing while the link is made leaves no invite that nobody saw", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const app = await phone(asha);
  await atHome(app);
  await app.tab("Settings");
  await app.button("Admin").click();
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  site.fault = ({ method, url }) =>
    method === "POST" && url === "/api/invites" ? held : undefined;
  await app.button("Create invite").click();
  await app.button("Create link").click();
  await expect(app.button("Creating link…")).toBeVisible();
  await app.button("Close").click();
  answer();
  await expect(
    app.page.getByRole("list", { name: "Past invites" }),
  ).toContainText("Withdrawn");
  await expect(app.page.getByText("No invites waiting.")).toBeVisible();
});

test("a recovery link that nobody was given is not lost by accident", async ({
  site,
  phone,
}) => {
  const app = await phone(await admin(site));
  await atHome(app);
  await app.tab("Settings");
  await app.button("Admin").click();
  await app.button("Recovery link for Asha").click();
  await app.confirm("Let Asha back in?", "Create recovery link");
  const made = await code(app).innerText();
  await expect(app.sheet("Recovery link")).toContainText("For Asha.");
  await app.page.keyboard.press("Escape");
  await app.button("Back to the link").click();
  await expect(code(app)).toHaveText(made);
  await app.page.keyboard.press("Escape");
  await app.button("Close without sending").click();
  await expect(app.page.getByRole("dialog")).toHaveCount(0);
  await expect(app.heading("Admin")).toBeVisible();
});

test("Settings is where it was left when someone comes back to it", async ({
  site,
  phone,
}) => {
  const app = await phone(await admin(site), {
    viewport: { width: 390, height: 520 },
  });
  await atHome(app);
  await app.tab("Settings");
  for (const [row, title] of [
    ["Manage account", "Account"],
    ["Admin", "Admin"],
  ]) {
    const button = app.button(row);
    await button.evaluate((node) => node.scrollIntoView({ block: "center" }));
    const before = (await button.boundingBox())!.y;
    for (const leave of [
      () => app.button("Settings").click(),
      () => app.page.goBack(),
    ]) {
      await button.click();
      await expect(app.heading(title)).toBeVisible();
      await leave();
      await expect(app.heading("Settings")).toBeVisible();
      await expect
        .poll(async () => Math.abs((await button.boundingBox())!.y - before))
        .toBeLessThan(3);
    }
  }
});

test("a plan without training hears what signing in does to it", async ({
  site,
  phone,
}) => {
  await admin(site);
  const app = await phone(person(site));
  await app.openWithoutAccounts();
  await app.setup.shortPlan(1);
  await app.forgetNoAccounts();
  await app.reload();
  await expect(app.welcome).toBeVisible();
  await app.button("Sign in").click();
  await expect(
    app.page.getByText(
      "This device has a plan of its own. If your account has a log, you choose which to keep.",
    ),
  ).toBeVisible();
  await expect(app.button(/^Download a backup/)).toBeVisible();
});

test("another log comes in from a file or a kept copy the same way", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  // This phone had a log of its own, which gave way to the account's.
  const first = await phone(asha);
  const [day] = await atHome(first);
  await first.train(day);
  await first.expectStatus(/^Backed up/);

  const app = await phone(asha);
  await app.openWithoutAccounts();
  const [own] = await app.setup.shortPlan(1);
  await app.train(own, "42.5");
  await app.forgetNoAccounts();
  await app.reload();
  await expect(app.welcome).toBeVisible();
  await expect(
    app.page.getByText("This device has a log of its own."),
  ).toBeVisible();
  await app.button("Sign in").click();
  await app.button("Sign in with a passkey").click();
  const keep = app.sheet("Choose what to keep");
  await app.downloading(() =>
    keep.getByRole("button", { name: "Use the account’s log" }).click(),
  );
  await app.expectStatus(/^Backed up/);

  const kept = app.region("Kept on this device");
  await expect(kept.getByRole("listitem")).toHaveCount(1);
  await kept.getByRole("button", { name: /^Restore/ }).click();
  const question = app.sheet("Replace this device’s log?");
  await expect(question).toContainText("Kept copy");
  await expect(question).toContainText(
    "We download a backup of your current log first, and keep a copy in Settings.",
  );
  const { data } = await app.downloading(() =>
    question.getByRole("button", { name: "Replace log" }).click(),
  );
  expect(JSON.stringify(data)).not.toContain('"kg":42.5');
  await expect(app.toast("Backup restored")).toBeVisible();
  const now = await app.exportBackup();
  expect(JSON.stringify(now.data)).toContain('"kg":42.5');
});
