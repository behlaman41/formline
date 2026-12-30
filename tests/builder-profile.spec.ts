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
import { App } from "./support/app";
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

const resume = (device: App) => device.button(/^Resume split/);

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
  await ann.button("Admin").click();
  await ann.button("Create invite").click();
  return ann.page.getByTestId("secret-link").innerText();
}
/**
 * Bob joins on a device that has Ann's log, which is put away for her. Returns
 * who has which passkey.
 */
async function bobJoins(ann: Device) {
  const anns = await ann.passkeys.list();
  await ann.join(await inviteLink(ann), "Bob");
  const known = new Set(anns.map(({ credentialId }) => credentialId));
  const bobs = (await ann.passkeys.list()).filter(
    ({ credentialId }) => !known.has(credentialId),
  );
  expect(bobs).toHaveLength(1);
  await expect(ann.heading("How do you want to start?")).toBeVisible();
  await expect(ann.page.getByRole("dialog")).toHaveCount(0);
  return { anns, bobs };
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
      await expect(resume(shared)).toHaveAccessibleName(
        `Resume split · ${ANNS}`,
      );
      await shared.button("Cancel").click();
      // Plan tells her of it as well.
      await expect(resume(shared)).toBeVisible();
      await shared.tab("Settings");
      await expect(resume(shared)).toHaveCount(0);
      // The watch does see a draft that is shown.
      expect((await words.take()).sort()).toEqual([ANNS, MARK].sort());
      const annsText = (await drafts(shared.page))[ann];
      expect(annsText).toContain(MARK);

      // Bob takes the device over, with nothing of his own yet.
      const { anns, bobs } = await bobJoins(shared);
      const bob = await accountId(shared.page);
      expect(bob).not.toBe(ann);
      await expect(builder.start).toBeEnabled();
      await expect(resume(shared)).toHaveCount(0);
      expect(await words.take()).toEqual([]);

      // The address of the builder has nothing to open for him.
      await shared.page.evaluate(() => (location.hash = "#/build"));
      await expect(shared.heading("How do you want to start?")).toBeVisible();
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
      await expect(resume(shared)).toHaveAccessibleName(
        `Resume split · ${ANNS}`,
      );
      await builder.resume(ANNS);
      expect(await words.take()).not.toContain(BOBS);
      await builder.expectLifts([UPPER[0], MARK]);
      await builder.leave();
      expect((await drafts(shared.page))[bob]).toBe(both[bob]);

      // And once more the other way, where Ann's log is put away again.
      await signOut(shared);
      await words.take();
      const annsLast = (await drafts(shared.page))[ann];
      await shared.passkeys.replace(bobs);
      await shared.signIn();
      await expect(resume(shared)).toHaveAccessibleName(
        `Resume split · ${BOBS}`,
      );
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
      await builder.leave();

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
      await builder.leave();
      const before = await drafts(shared.page);

      const page = await shared.page.context().newPage();
      await page.goto(`${site.url}#/build`);
      const kept = page.getByRole("button", { name: /^View week\D*\d+ sets?/ });
      await expect(kept).toBeVisible();
      // A browser only asks for a passkey in the window someone is using.
      await shared.page.bringToFront();
      const { anns } = await bobJoins(shared);
      // Someone is working on Ann's split there. It closes with her log.
      await expect(kept).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "How do you want to start?" }),
      ).toBeVisible();
      for (const on of [shared, new App(page, site.url)]) {
        await expect(new BuilderScreen(on).start).toBeEnabled();
        await expect(resume(on)).toHaveCount(0);
      }
      expect(await drafts(page)).toEqual(before);
      expect(Object.keys(before)).toEqual([ann]);

      // Ann has both again, as she left them.
      await signOut(shared);
      await shared.passkeys.replace(anns);
      await shared.signIn();
      await builder.askForPlan();
      await builder.resume(ANNS);
      await builder.expectLifts([UPPER[0], MARK]);
      expect((await drafts(shared.page))[ann]).toBe(before[ann]);
    },
  );

  accountTest(
    "signing out closes a draft that another window shows, until its owner is back",
    async ({ site, device }) => {
      const shared = await device();
      const builder = new BuilderScreen(shared);
      await shared.join(site.firstLink, "Owner");
      await annsDraft(builder);
      const before = await drafts(shared.page);
      const page = await shared.page.context().newPage();
      await page.goto(`${site.url}#/build`);
      const other = new BuilderScreen(new App(page, site.url));
      await other.expectLifts([UPPER[0], MARK]);

      await shared.page.bringToFront();
      await signOut(shared);
      const welcome = page.getByRole("heading", {
        name: "Plan and log your workouts",
      });
      await expect(welcome).toBeVisible();
      await expect(other.week).toHaveCount(0);
      // Nor does the address open it, now or after a reload.
      for (const on of [page, shared.page]) {
        const words = await watchWords(on, [ANNS, MARK]);
        await on.goto(`${site.url}#/build`);
        await on.reload();
        await expect(
          on.getByRole("heading", { name: "Plan and log your workouts" }),
        ).toBeVisible();
        expect(await words.take()).toEqual([]);
      }
      expect(await drafts(page)).toEqual(before);

      await shared.page.bringToFront();
      await shared.signIn();
      for (const on of [builder, other]) {
        await on.page.goto(`${site.url}#/build`);
        await on.expectLifts([UPPER[0], MARK]);
      }
      expect(await drafts(page)).toEqual(before);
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
      await builder.leave();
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

  /** Plan → New plan offers a new split, and the builder has none open. */
  async function expectOwnStart(builder: BuilderScreen) {
    const { app, page } = builder;
    await builder.askForPlan();
    await expect(builder.start).toBeEnabled();
    await expect(app.button(/^Resume split/)).toHaveCount(0);
    await app.button("Cancel").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.evaluate(() => (location.hash = "#/build"));
    await expect.poll(() => new URL(page.url()).hash).not.toBe("#/build");
    await expect(builder.week).toHaveCount(0);
  }

  for (const draftFirst of [false, true])
    accountTest(
      `a draft from ${draftFirst ? "before" : "after"} the plan goes with its log to an account, but only after a yes`,
      async ({ site, device }) => {
        const shared = await device();
        const { builder, question, before } = await draftedThenJoined(
          site,
          shared,
          draftFirst,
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

        // It is still theirs after a reload, and not of whoever signs in next,
        // neither before nor after that person has a plan.
        await shared.reload();
        await builder.expectLifts([UPPER[0], MARK]);
        await builder.leave();
        await shared.tab("Settings");
        await expect(resume(shared)).toHaveCount(0);
        const words = await watchWords(shared.page, [ANNS, MARK]);
        await bobJoins(shared);
        await expect(builder.start).toBeEnabled();
        await expect(resume(shared)).toHaveCount(0);
        await shared.reload();
        const [day] = await shared.setup.shortPlan(1);
        await shared.train(day);
        await shared.expectStatus(/^Backed up/);
        await expectOwnStart(builder);
        expect(await words.take()).toEqual([]);
        expect(await drafts(shared.page)).toEqual(after);
      },
    );

  accountTest(
    "whoever signs in sees no draft until they say the log is theirs",
    async ({ site, device }) => {
      const shared = await device();
      const { builder, question, before } = await draftedThenJoined(
        site,
        shared,
        true,
      );
      const words = await watchWords(shared.page, [ANNS, MARK]);
      await question.getByRole("button", { name: "Not now" }).click();
      await expectOwnStart(builder);
      // Training goes on meanwhile, and so does the question.
      await shared.tab("Today");
      await shared.button(/^Start /).click();
      await shared.workout.log(1, { kg: "60", reps: "10", rir: "2" });
      await shared.reload();
      await expect(shared.workout.set(1)).toBeVisible();
      expect(await words.take()).toEqual([]);
      expect(await drafts(shared.page)).toEqual(before);
    },
  );

  accountTest(
    "a draft without a plan stays with the device when someone joins",
    async ({ site, device }) => {
      const shared = await device();
      const builder = new BuilderScreen(shared);
      await shared.openWithoutAccounts();
      await annsDraft(builder);
      await builder.back.click();
      const before = await drafts(shared.page);
      expect(Object.keys(before)).toEqual(["device"]);
      // From where they join, which has nothing of the last screen left.
      await shared.page.goto(site.firstLink);
      await expect(shared.heading("Join Formline")).toBeVisible();
      await expect(resume(shared)).toHaveCount(0);
      const words = await watchWords(shared.page, [ANNS, MARK]);
      await shared.join(site.firstLink, "Owner");
      // There is no log to ask about, so nobody said that anything is theirs.
      await expect(shared.heading("How do you want to start?")).toBeVisible();
      await expect(builder.start).toBeEnabled();
      await shared.reload();
      await expect(builder.start).toBeEnabled();
      const [day] = await shared.setup.shortPlan(1);
      await shared.train(day);
      await shared.expectStatus(/^Backed up/);
      await expectOwnStart(builder);
      expect(await words.take()).toEqual([]);
      expect(await drafts(shared.page)).toEqual(before);
    },
  );

  accountTest(
    "someone who restores their own log before joining gets no draft that was here",
    async ({ site, device }) => {
      const bobs = await device();
      await bobs.openWithoutAccounts();
      const [day] = await bobs.setup.shortPlan(1);
      await bobs.train(day);
      const backup = await bobs.exportBackup();

      const shared = await device();
      const builder = new BuilderScreen(shared);
      await shared.openWithoutAccounts();
      await annsDraft(builder);
      await builder.back.click();
      const before = await drafts(shared.page);
      expect(Object.keys(before)).toEqual(["device"]);
      await shared.chooseBackup(backup.path);
      await expect(shared.toast("Backup restored")).toBeVisible();
      expect(await shared.workouts()).toBe(1);

      await shared.join(site.firstLink, "Owner");
      const question = shared.sheet("Is this training yours?");
      await expect(question).toBeVisible();
      const words = await watchWords(shared.page, [ANNS, MARK]);
      // It is his log, so this is true. The split still is not his.
      await question.getByRole("button", { name: "Yes, back it up" }).click();
      await shared.expectStatus(/^Backed up/);
      await expectOwnStart(builder);
      await shared.reload();
      await expectOwnStart(builder);
      expect(await words.take()).toEqual([]);
      expect(await drafts(shared.page)).toEqual(before);
    },
  );

  accountTest(
    "a claim that could not be looked into blocks nothing and is found later",
    async ({ site, device }) => {
      const shared = await device();
      const { builder, question } = await draftedThenJoined(site, shared, true);
      const NOTE = "formline-builder-unclaimed";
      const asked = await shared.page.evaluate(
        ([key, note]) => [
          localStorage.getItem(`${key}device`)!,
          localStorage.getItem(note)!,
        ],
        [KEY, NOTE],
      );
      await question.getByRole("button", { name: "Yes, back it up" }).click();
      await shared.expectStatus(/^Backed up/);
      const id = await accountId(shared.page);
      await expect
        .poll(async () => Object.keys(await drafts(shared.page)))
        .toEqual([id]);

      // As if the app had closed right after the yes, and now the copies beside
      // the log do not open, although the log and the sync record do.
      await shared.page.addInitScript(() => {
        const { get } = IDBObjectStore.prototype;
        IDBObjectStore.prototype.get = function (key) {
          if (key === "kept" && sessionStorage.getItem("damaged"))
            throw new Error("This record is damaged.");
          return get.call(this, key);
        };
      });
      await shared.page.evaluate(
        ([key, note, id, draft, noted]) => {
          localStorage.setItem(`${key}device`, draft);
          localStorage.setItem(note, noted);
          localStorage.removeItem(key + id);
          sessionStorage.setItem("damaged", "yes");
        },
        [KEY, NOTE, id, ...asked],
      );
      await shared.reload();
      await expectOwnStart(builder);
      expect(Object.keys(await drafts(shared.page))).toEqual(["device"]);

      await shared.page.evaluate(() => sessionStorage.removeItem("damaged"));
      await shared.reload();
      await builder.askForPlan();
      await builder.resume(ANNS);
      await builder.expectLifts([UPPER[0], MARK]);
      expect(Object.keys(await drafts(shared.page))).toEqual([id]);
    },
  );

  accountTest(
    "a split open in another window goes on there after a yes",
    async ({ site, device }) => {
      const shared = await device();
      const builder = new BuilderScreen(shared);
      await shared.openWithoutAccounts();
      const [day] = await shared.setup.shortPlan(1);
      await shared.train(day);
      await builder.askForPlan();
      await annsDraft(builder);
      await builder.back.click();
      const page = await shared.page.context().newPage();
      await page.goto(`${site.url}#/build`);
      const other = new BuilderScreen(new App(page, site.url));
      await other.expectLifts([UPPER[0], MARK]);
      await shared.page.bringToFront();
      await shared.join(site.firstLink, "Owner");
      const question = shared.sheet("Is this training yours?");
      await expect(question).toBeVisible();
      await other.expectLifts([UPPER[0], MARK]);
      await question.getByRole("button", { name: "Yes, back it up" }).click();
      const id = await accountId(shared.page);
      await expect
        .poll(async () => Object.keys(await drafts(page)))
        .toEqual([id]);
      await page.bringToFront();
      await other.tap(other.toLifts);
      await other.find("");
      await other.pick(UPPER.slice(1, 2));
      await other.kept();
      expect(Object.keys(await drafts(page))).toEqual([id]);
      expect((await drafts(page))[id]).toContain("seated-cable-row");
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
        await expect(shared.heading("How do you want to start?")).toBeVisible();
        await expect(builder.start.or(resume(shared))).toBeEnabled();
        expect(await words.take()).toEqual([]);
        expect(await drafts(shared.page)).toEqual(before);

        // Nor after a reload, with a plan of their own, or for whoever is next.
        await shared.reload();
        await expect(builder.start).toBeEnabled();
        const [day] = await shared.setup.shortPlan(1);
        await shared.train(day);
        await shared.expectStatus(/^Backed up/);
        await expectOwnStart(builder);
        await bobJoins(shared);
        await expect(builder.start).toBeEnabled();
        await shared.reload();
        await expect(builder.start).toBeEnabled();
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
  await expect(builder.start).toBeEnabled();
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

test("only a first plan made here is noted with the split from before it", async ({
  app,
  newDevice,
}) => {
  const stored = async (page: Page) =>
    JSON.parse((await drafts(page)).device) as {
      base: unknown;
      draft: unknown;
    };
  /** A split with one lift, from before any plan. */
  const begin = async (on: App) => {
    const builder = new BuilderScreen(on);
    await on.open();
    await builder.open(3);
    await builder.pick(UPPER.slice(0, 1));
    await builder.kept();
    await builder.back.click();
    await on.readyOffline();
    await expect(resume(on)).toBeVisible();
    return { builder, before: await stored(on.page) };
  };
  const { builder, before } = await begin(app);
  expect(before.base).toBeNull();
  await app.setup.shortPlan(1);
  const { blockId } = await builder.saved();
  await expect
    .poll(() => stored(app.page))
    .toEqual({ ...before, base: JSON.stringify([blockId, null]) });
  await app.reload();
  await builder.askForPlan();
  await builder.resume("1 of 3 days");
  await builder.leave();
  const backup = await app.exportBackup();

  const restored = await newDevice();
  const other = await begin(restored);
  await restored.chooseBackup(backup.path);
  await expect(restored.toast("Backup restored")).toBeVisible();
  await restored.reload();
  expect(await stored(restored.page)).toEqual(other.before);

  // A device that is full by then still gets its plan, and keeps the split.
  const full = await newDevice();
  const last = await begin(full);
  await full.page.addInitScript((key) => {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = function (name, value) {
      if (name.startsWith(key))
        throw new DOMException("", "QuotaExceededError");
      setItem.call(this, name, value);
    };
  }, KEY);
  await full.reload();
  // Planning opens the app again. WebKit reports an error for a page that is
  // left while it still looks for a new version, as it does right after a load.
  await expect(resume(full)).toBeVisible();
  const [day] = await full.setup.shortPlan(1);
  await expect(full.button(`Start ${day.name}`)).toBeVisible();
  await full.reload();
  await expect(full.button(`Start ${day.name}`)).toBeVisible();
  expect(await stored(full.page)).toEqual(last.before);
});

test("no split opens while nobody can tell whose log this is", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  const [day] = await app.setup.shortPlan(1);
  await builder.askForPlan();
  await builder.open(3);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  await builder.back.click();
  const before = await drafts(app.page);
  await app.page.addInitScript(() => {
    const { get } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.get = function (key) {
      if (key === "sync" && sessionStorage.getItem("damaged"))
        throw new Error("This record is damaged.");
      return get.call(this, key);
    };
  });
  await app.page.evaluate(() => {
    sessionStorage.setItem("damaged", "yes");
    location.hash = "#/build";
  });
  await expect(builder.week.or(builder.save)).toBeVisible();
  const words = await watchWords(app.page, ["1 of 3 days"]);
  await app.reload();
  // It leads somewhere, and training goes on.
  await expect(app.button(`Start ${day.name}`)).toBeVisible();
  await builder.askForPlan();
  await expect(builder.start).toBeDisabled();
  await app.button("Cancel").click();
  expect(await words.take()).toEqual([]);
  expect(await drafts(app.page)).toEqual(before);

  await app.page.evaluate(() => sessionStorage.removeItem("damaged"));
  await app.reload();
  await builder.askForPlan();
  await builder.resume("1 of 3 days");
});
