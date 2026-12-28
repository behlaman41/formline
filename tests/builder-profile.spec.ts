// One split in progress per person on a shared device. People switch the way
// they do in the app: real passkeys in Chrome's test authenticator, against the
// real server on this machine. WebKit has no such authenticator, so there only
// the profile without an account is checked.
import type { Page } from "@playwright/test";
import {
  accountId,
  type AccountServer,
  type Device,
  expect,
  test as accountTest,
} from "./support/accounts";
import { BuilderScreen, LOWER, UPPER, liftsOf } from "./support/builder";
import { test } from "./support/test";

const KEY = "formline-builder:";
/** Every draft on the device, by owner, exactly as stored. */
const drafts = (page: Page) =>
  page.evaluate((key) => {
    const found: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i)!;
      if (name.startsWith(key))
        found[name.slice(key.length)] = localStorage.getItem(name)!;
    }
    return found;
  }, KEY);

/**
 * Notes when any of these words are in the page, even for one change that is
 * undone before a person or an assertion could look. Survives reloads.
 */
async function watchWords(page: Page, words: string[]) {
  const seen: string[] = [];
  await page.exposeFunction("sawWord", (word: string) => void seen.push(word));
  const install = (words: string[]) => {
    const look = () => {
      const text = document.body?.textContent ?? "";
      for (const word of words)
        if (text.includes(word))
          (window as unknown as { sawWord(word: string): void }).sawWord(word);
    };
    new MutationObserver(look).observe(document, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    look();
  };
  await page.addInitScript(install, words);
  await page.evaluate(install, words);
  return {
    /** What was seen since the last time, after the page has settled. */
    async take() {
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
      return [...new Set(seen.splice(0))];
    },
  };
}

const resume = (device: Device) => device.button(/^Resume split/);

const MARK = "Zercher sled";
/** One of three days, with a lift that only this draft can have named. */
async function annsDraft(builder: BuilderScreen) {
  await builder.open(3);
  await builder.pick(UPPER.slice(0, 1));
  await builder.find(MARK);
  await builder.tap(builder.app.button(new RegExp(`^Keep ‘${MARK}’ in draft`)));
  await builder.tap(builder.toDay);
  await builder.expectLifts([UPPER[0], MARK]);
  await builder.kept();
}
const ANNS = "1 of 3 days";
const BOBS = "1 of 2 days";

async function inviteLink(ann: Device) {
  await ann.tab("Settings");
  await ann.button("Invites and people").click();
  await ann.button("Create invite").click();
  return ann.page.getByTestId("secret-link").innerText();
}
/** Bob joins on a device that has Ann's log. Returns who has which passkey. */
async function bobJoins(ann: Device) {
  const anns = await ann.passkeys.list();
  await ann.join(await inviteLink(ann), "Bob");
  const known = new Set(anns.map(({ credentialId }) => credentialId));
  const bobs = (await ann.passkeys.list()).filter(
    ({ credentialId }) => !known.has(credentialId),
  );
  expect(bobs).toHaveLength(1);
  await expect(ann.sheet("Whose log is this?")).toBeVisible();
  return { anns, bobs };
}
async function useOwnLog(device: Device, name: string) {
  await device
    .sheet("Whose log is this?")
    .getByRole("button", { name: `Use ${name}’s log instead` })
    .click();
  await device.downloading(() =>
    device
      .sheet("Replace this device’s log?")
      .getByRole("button", { name: "Replace this device’s log" })
      .click(),
  );
}
/** Also for someone without a plan, who has no Settings tab yet. */
async function signOut(device: Device) {
  await device.page.evaluate(() => (location.hash = "#/account"));
  await expect(device.heading("Account")).toBeVisible();
  await device.button("Sign out").click();
  await device.confirm("Sign out?", "Sign out");
  await expect(device.welcome).toBeVisible();
}

accountTest.describe("people with accounts", () => {
  accountTest.skip(
    ({ browserName }) => browserName !== "chromium",
    "Only Chrome has a passkey authenticator for tests",
  );
  // Several people join, build and wait for each other.
  accountTest.setTimeout(120_000);

  accountTest(
    "each person finds only their own draft, also offline",
    async ({ site, device }) => {
      const shared = await device();
      const builder = new BuilderScreen(shared);
      await shared.join(site.firstLink, "Owner");
      const [day] = await shared.setup.shortPlan(1);
      // A plan alone is not backed up yet.
      await shared.train(day);
      await shared.expectStatus(/^Backed up/);
      const ann = await accountId(shared.page);
      const words = await watchWords(shared.page, [ANNS, BOBS, MARK]);
      await builder.askForPlan();
      await annsDraft(builder);
      await builder.back.click();
      await builder.askForPlan();
      await expect(resume(shared)).toHaveText(`Resume split · ${ANNS}`);
      await shared.button("Cancel").click();
      // The watch does see a draft that is shown.
      expect((await words.take()).sort()).toEqual([ANNS, MARK].sort());
      const annsText = (await drafts(shared.page))[ann];
      expect(annsText).toContain(MARK);

      // Bob takes the device over, with nothing of his own yet.
      const { anns, bobs } = await bobJoins(shared);
      const bob = await accountId(shared.page);
      expect(bob).not.toBe(ann);
      await useOwnLog(shared, "Bob");
      await expect(shared.heading("Choose your goal")).toBeVisible();
      await expect(builder.start).toBeEnabled();
      await expect(resume(shared)).toHaveCount(0);
      expect(await words.take()).toEqual([]);

      // The address of the builder has nothing to open for him.
      await shared.page.evaluate(() => (location.hash = "#/build"));
      await expect(shared.heading("Choose your goal")).toBeVisible();
      await expect(builder.week).toHaveCount(0);
      expect(await drafts(shared.page)).toEqual({ [ann]: annsText });

      await builder.open(2);
      await builder.pick(LOWER.slice(0, 1));
      await builder.kept();
      expect(Object.keys(await drafts(shared.page)).sort()).toEqual(
        [ann, bob].sort(),
      );

      // Offline, straight into the builder and from the first screen.
      await shared.readyOffline();
      await site.stop();
      await shared.reload();
      await expect(builder.row(LOWER[0])).toContainText("In day");
      await builder.pick(LOWER.slice(1, 2));
      await builder.kept();
      await builder.back.click();
      await shared.reload();
      await builder.resume(BOBS);
      await builder.toDay.tap();
      await builder.expectLifts(LOWER.slice(0, 2));
      await builder.kept();
      expect(await words.take()).toEqual([BOBS]);
      const both = await drafts(shared.page);
      expect(both[ann]).toBe(annsText);

      // Ann comes back to her own, and Bob's stays as he left it.
      await builder.back.click();
      await site.start();
      await signOut(shared);
      await words.take();
      await shared.passkeys.replace(anns);
      await shared.signIn();
      await builder.askForPlan();
      await expect(resume(shared)).toHaveText(`Resume split · ${ANNS}`);
      await builder.resume(ANNS);
      expect(await words.take()).not.toContain(BOBS);
      await builder.expectLifts([UPPER[0], MARK]);
      await builder.back.click();
      expect((await drafts(shared.page))[bob]).toBe(both[bob]);

      // And once more the other way, where Ann's log has to make room.
      await signOut(shared);
      await words.take();
      const annsLast = (await drafts(shared.page))[ann];
      await shared.passkeys.replace(bobs);
      await shared.signIn();
      await useOwnLog(shared, "Bob");
      await expect(resume(shared)).toHaveText(`Resume split · ${BOBS}`);
      expect(await words.take()).toEqual([BOBS]);
      expect(await drafts(shared.page)).toEqual({
        [ann]: annsLast,
        [bob]: both[bob],
      });
    },
  );

  accountTest(
    "a draft reaches no backup, no upload and no other device",
    async ({ site, device }) => {
      const phone = await device();
      const builder = new BuilderScreen(phone);
      const sent: string[] = [];
      phone.page.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/api"))
          sent.push(`${request.method()} ${request.postData() ?? ""}`);
      });
      await phone.join(site.firstLink, "Owner");
      const days = await phone.setup.shortPlan(1);
      await builder.askForPlan();
      await annsDraft(builder);
      await builder.back.click();

      // Training makes a real upload while the draft is there.
      await phone.train(days[0]);
      await phone.expectStatus(/^Backed up/);
      const id = await accountId(phone.page);
      const draft = JSON.parse((await drafts(phone.page))[id]).draft;
      const secrets = [
        MARK,
        KEY,
        ...draft.plan.days.map((day: { id: string }) => day.id),
      ];
      const { data } = await phone.exportBackup();
      expect(data.state.history).toHaveLength(1);
      const uploads = sent.filter((text) => text.startsWith("PUT"));
      expect(uploads.some((text) => text.includes('"kg":60'))).toBe(true);
      const account = await site.ops("export", id);
      expect(account).toContain('"kg":60');
      // Ids such as "day-1" may be in any plan, so only unusual ones count.
      const planText = JSON.stringify(data.state.plan);
      for (const secret of secrets.filter((s) => !planText.includes(s)))
        for (const text of [JSON.stringify(data), account, ...sent])
          expect(text).not.toContain(secret);

      const laptop = await device();
      await phone.passkeys.copyTo(laptop.passkeys);
      await laptop.open();
      await laptop.signIn();
      expect(await laptop.workouts()).toBe(1);
      const other = new BuilderScreen(laptop);
      await other.askForPlan();
      await expect(other.start).toBeEnabled();
      await expect(resume(laptop)).toHaveCount(0);
      expect(await drafts(laptop.page)).toEqual({});
    },
  );

  accountTest(
    "another window closes a draft when the log goes to someone else",
    async ({ site, device }) => {
      const shared = await device();
      const builder = new BuilderScreen(shared);
      await shared.join(site.firstLink, "Owner");
      const [day] = await shared.setup.shortPlan(1);
      // A plan alone is not backed up yet.
      await shared.train(day);
      await shared.expectStatus(/^Backed up/);
      const ann = await accountId(shared.page);
      await builder.askForPlan();
      await annsDraft(builder);
      await builder.back.click();
      const before = await drafts(shared.page);

      const page = await shared.page.context().newPage();
      await page.goto(`${site.url}#/build`);
      const kept = page.getByRole("button", { name: /^Week \d+ sets?/ });
      await expect(kept).toBeVisible();
      // A browser only asks for a passkey in the window someone is using.
      await shared.page.bringToFront();
      await bobJoins(shared);
      // Someone is working on Ann's split there, so her log is not replaced.
      await shared
        .sheet("Whose log is this?")
        .getByRole("button", { name: "Use Bob’s log instead" })
        .click();
      const replace = shared.sheet("Replace this device’s log?");
      await shared.downloading(() =>
        replace
          .getByRole("button", { name: "Replace this device’s log" })
          .click(),
      );
      await expect(replace.getByRole("alert")).toContainText(
        "in use in another window",
      );
      await expect(kept).toBeVisible();
      await replace.getByRole("button", { name: "Cancel" }).click();
      await shared
        .sheet("Whose log is this?")
        .getByRole("button", { name: /^Keep it and back it up to Bob/ })
        .click();
      await expect(kept).toHaveCount(0);
      await expect(
        page.getByRole("navigation", { name: "Main" }),
      ).toBeVisible();
      expect(await drafts(page)).toEqual(before);
      expect(Object.keys(before)).toEqual([ann]);
      await shared.expectStatus(/^Backed up/);
      await builder.askForPlan();
      await expect(builder.start).toBeEnabled();
      await expect(resume(shared)).toHaveCount(0);
    },
  );

  /** Trains, and drafts, before the site has accounts. Then someone joins. */
  async function draftedThenJoined(
    site: AccountServer,
    shared: Device,
    draftFirst: boolean,
  ) {
    const builder = new BuilderScreen(shared);
    await shared.openWithoutAccounts();
    if (draftFirst) {
      await annsDraft(builder);
      await builder.back.click();
      await expect(resume(shared)).toBeVisible();
    }
    const [day] = await shared.setup.shortPlan(1);
    await shared.train(day);
    if (!draftFirst) {
      await builder.askForPlan();
      await annsDraft(builder);
      await builder.back.click();
    }
    const before = await drafts(shared.page);
    expect(Object.keys(before)).toEqual(["device"]);
    await shared.join(site.firstLink, "Owner");
    const question = shared.sheet("Is this training yours?");
    await expect(question).toBeVisible();
    expect(await drafts(shared.page)).toEqual(before);
    return { builder, question, before };
  }
  const FRESH = "Start fresh on this device instead";

  accountTest(
    "a draft goes with its log to an account, but only after a yes",
    async ({ site, device }) => {
      const shared = await device();
      const { builder, question, before } = await draftedThenJoined(
        site,
        shared,
        false,
      );
      await question.getByRole("button", { name: "Yes, back it up" }).click();
      await shared.expectStatus(/^Backed up/);
      await builder.askForPlan();
      await builder.resume(ANNS);
      await builder.kept();
      const after = await drafts(shared.page);
      const id = await accountId(shared.page);
      expect(Object.keys(after)).toEqual([id]);
      expect(JSON.parse(after[id]).draft.plan).toEqual(
        JSON.parse(before.device).draft.plan,
      );
      expect(await site.ops("export", id)).not.toContain(MARK);
    },
  );

  for (const draftFirst of [false, true])
    accountTest(
      `starting fresh does not show a stranger's draft from ${draftFirst ? "before" : "after"} their plan`,
      async ({ site, device }) => {
        const shared = await device();
        const { builder, question, before } = await draftedThenJoined(
          site,
          shared,
          draftFirst,
        );
        const words = await watchWords(shared.page, [ANNS, MARK]);
        await shared.downloading(() =>
          question.getByRole("button", { name: FRESH }).click(),
        );
        await expect(shared.heading("Choose your goal")).toBeVisible();
        await expect(builder.start.or(resume(shared))).toBeEnabled();
        // A known defect. A draft from before any plan has no block to tell it
        // by, and neither has the empty log of whoever starts fresh, so they get
        // it. Remove this line once that is fixed.
        accountTest.fail(draftFirst, "The draft is carried to the new account");
        expect(await words.take()).toEqual([]);
        expect(await drafts(shared.page)).toEqual(before);
      },
    );
});

test("a profile without an account starts, resumes offline and saves only its own split", async ({
  app,
  server,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(4);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  // The same draft, but left on this device by someone with an account.
  await app.page.evaluate((key) => {
    localStorage.setItem(
      `${key}someone`,
      localStorage.getItem(`${key}device`)!,
    );
    localStorage.removeItem(`${key}device`);
  }, KEY);
  const { someone } = await drafts(app.page);
  const words = await watchWords(app.page, ["1 of 4 days"]);
  await app.page.goto(app.url);
  await app.reload();
  await expect(builder.start).toBeEnabled();
  await expect(app.button(/^Resume split/)).toHaveCount(0);

  await app.readyOffline();
  await server.stop();
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.day(2));
  await builder.shape("Lower");
  await builder.pick(LOWER.slice(0, 1));
  await builder.kept();
  await builder.back.click();
  await app.reload();
  await builder.resume("2 of 2 days");
  await builder.tap(builder.week);
  await builder.tap(builder.save);
  await expect(app.button("Start Upper")).toBeVisible();
  await app.reload();
  await expect(app.button("Start Upper")).toBeVisible();

  const state = await builder.saved();
  expect(liftsOf(state.plan)).toEqual([
    ["Upper", [["barbell-bench-press", 3]]],
    ["Lower", [["back-squat", 3]]],
  ]);
  expect(state).toMatchObject({ pass: 1, history: [], active: null });
  expect(state.nextDayId).toBe(state.plan.days[0].id);
  expect(await words.take()).toEqual([]);
  // Saving used up this profile's draft, and nobody else's.
  expect(await drafts(app.page)).toEqual({ someone });
});
