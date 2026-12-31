// What happens to Save plan when another window got there first: with a workout,
// a plan, another person or another version of the same split.
import type { BrowserContext, Page } from "@playwright/test";
import type { Priority, State } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER, liftsOf } from "./support/builder";
import { expect, test } from "./support/test";

const [BENCH, ROW] = UPPER;
const [SQUAT] = LOWER;
const KEY = "formline-builder:";
const DRAFT = `${KEY}device`;

/** A record as it is stored, whatever any window shows. */
const record = (page: Page, key: string) =>
  page.evaluate(
    (key) =>
      new Promise<any>((resolve, reject) => {
        const open = indexedDB.open("formline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const get = db
            .transaction("snapshots")
            .objectStore("snapshots")
            .get(key);
          get.onsuccess = () => resolve(get.result ?? null);
          get.onerror = () => reject(get.error);
          db.close();
        };
      }),
    key,
  );
const log = async (page: Page): Promise<State | null> =>
  (await record(page, "current"))?.state ?? null;
/** Writes one, or removes it, as another window could. */
const put = (page: Page, key: string, value: object | null) =>
  page.evaluate(
    ([key, value]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("formline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("snapshots", "readwrite");
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          const store = tx.objectStore("snapshots");
          if (value) store.put(value, key as string);
          else store.delete(key as string);
          db.close();
        };
      }),
    [key, value] as const,
  );
const stored = (page: Page, key = DRAFT) =>
  page.evaluate((key) => localStorage.getItem(key), key);

const bob = { id: "bob", displayName: "Bob", isAdmin: false, createdAt: "" };
/** Bob signed in beside training that nobody has said is his. */
const UNCLAIMED = {
  accountId: "bob",
  unclaimed: true,
  signedIn: bob,
  paused: { kind: "claim", account: bob },
};
/** How versions before the log was put away left a second person. */
const ANNS = {
  accountId: "ann",
  signedIn: bob,
  paused: { kind: "account", account: bob },
};
const DAMAGED = { version: 1, revision: 12, state: { history: "damaged" } };

/** A plan in use that no split here would make. */
const backup = (priority?: Priority) => ({
  name: "plan.json",
  content: exportData(
    fresh(
      handPlan(
        { A: [["leg-press", 2]], B: [["seated-cable-row", 2]] },
        { days: 2 },
        priority,
      ),
      1000,
    ),
  ),
});
async function planned(app: App, priority?: Priority) {
  await app.open();
  await app.chooseBackup(backup(priority));
  await expect(app.button("Start Day A")).toBeVisible();
}
/** Two days, open in Week. The first also has a row, which trains the back. */
async function shortWeek(builder: BuilderScreen) {
  await builder.open(2);
  await builder.pick([BENCH, ROW]);
  await builder.tap(builder.day(2));
  await builder.pick([SQUAT]);
  await builder.tap(builder.week);
  await expect(builder.save).toBeVisible();
  await builder.kept();
}
const SPLIT = [
  [
    "Day 1",
    [
      ["barbell-bench-press", 3],
      ["seated-cable-row", 3],
    ],
  ],
  ["Day 2", [["back-squat", 3]]],
];
const replacing = (app: App) => app.sheet("Replace your plan?");
const confirm = (app: App) =>
  replacing(app).getByRole("button", { name: "Replace plan" });
const second = async (context: BrowserContext, app: App) =>
  new App(await context.newPage(), app.url);
async function expectSaved(app: App) {
  await expect(app.button("Start Day 1")).toBeVisible();
  await app.reload();
  await expect(app.button("Start Day 1")).toBeVisible();
  expect(liftsOf((await log(app.page))!.plan)).toEqual(SPLIT);
  expect(await stored(app.page)).toBeNull();
}

test("a first plan from a split asks the browser to keep it", async ({
  app,
}) => {
  await app.page.addInitScript(() => {
    Object.assign(window, { asked: 0 });
    StorageManager.prototype.persist = async () => {
      (window as unknown as { asked: number }).asked++;
      return true;
    };
  });
  const builder = new BuilderScreen(app);
  await app.open();
  await shortWeek(builder);
  const asked = () => app.page.evaluate(() => Reflect.get(window, "asked"));
  expect(await asked()).toBe(0);
  await builder.tap(builder.save);
  await expect(app.button("Start Day 1")).toBeVisible();
  await expect.poll(asked).toBeGreaterThan(0);
  await expectSaved(app);
});

test.describe("a workout that another window started", () => {
  test("Replace plan leads to it with the reason, and keeps the draft", async ({
    app,
    context,
  }) => {
    const { page } = app;
    const builder = new BuilderScreen(app);
    await planned(app);
    await builder.askForPlan();
    await shortWeek(builder);
    await builder.tap(builder.save);
    await expect(replacing(app)).toBeVisible();

    const other = await second(context, app);
    await other.open();
    await other.start("Day A");
    await other.workout.log(1, { kg: "60", reps: "10", rir: "2" });
    await other.saved();
    const before = [await record(page, "current"), await stored(page)];

    await confirm(app).tap();
    await expect(app.toast(/^Finish your workout first\./)).toBeVisible();
    await expect(page).toHaveURL(/#\/today$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect([await record(page, "current"), await stored(page)]).toEqual(before);
    await app.button("Resume workout").tap();
    await expect(app.workout.screen).toBeVisible();
    await expect(page.getByText(/60 kg × 10/).first()).toBeVisible();

    // The split waits until that workout is over.
    await app.button(/^Today, workout/).click();
    await app.button("Discard workout").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Discard workout" })
      .click();
    await builder.askForPlan();
    await builder.resume("2 of 2 days");
    await builder.tap(builder.save);
    await confirm(app).tap();
    await expectSaved(app);
  });

  test("Save plan before any plan leads to it as well", async ({
    app,
    context,
  }) => {
    const { page } = app;
    const builder = new BuilderScreen(app);
    await app.open();
    const other = await second(context, app);
    await other.open();
    await shortWeek(builder);
    await other.page.bringToFront();
    await other.chooseBackup(backup());
    await other.start("Day A");
    await other.saved();
    await page.bringToFront();
    const draft = await stored(page);
    await builder.tap(builder.save);
    await expect(app.toast(/^Finish your workout first\./)).toBeVisible();
    await expect(app.button("Resume workout")).toBeVisible();
    await expect(page).toHaveURL(/#\/today$/);
    expect(await stored(page)).toBe(draft);
    expect((await log(page))!.active).not.toBeNull();
  });
});

test.describe("a plan that came or went in another window", () => {
  test("one tap on Save plan asks about a plan that was not there before", async ({
    app,
    context,
  }) => {
    const { page } = app;
    const builder = new BuilderScreen(app);
    await app.open();
    const other = await second(context, app);
    await other.open();
    await shortWeek(builder);
    await other.page.bringToFront();
    await other.chooseBackup(backup());
    await expect(other.button("Start Day A")).toBeVisible();
    await other.saved();
    await page.bringToFront();
    const before = await record(page, "current");

    await builder.tap(builder.save);
    await expect(replacing(app)).toContainText("Your plan has changed since");
    await expect(replacing(app)).toContainText("Week 1 of");
    expect(await record(page, "current")).toEqual(before);
    await replacing(app).getByRole("button", { name: "Cancel" }).tap();
    await expect(builder.save).toBeVisible();
    await builder.tap(builder.save);
    await confirm(app).tap();
    await expectSaved(app);
  });

  test("a plan that is gone is not replaced by an answer about it", async ({
    app,
  }) => {
    const { page } = app;
    const builder = new BuilderScreen(app);
    await planned(app);
    await builder.askForPlan();
    await shortWeek(builder);
    await builder.tap(builder.save);
    await expect(replacing(app)).toBeVisible();
    await put(page, "current", null);
    const draft = await stored(page);

    await confirm(app).tap();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Your plan was cleared");
    await expect(replacing(app)).toHaveCount(0);
    expect(await log(page)).toBeNull();
    expect(await stored(page)).toBe(draft);
    await expect(builder.save).toBeVisible();
    await alert.getByRole("button", { name: "Try again" }).tap();
    await expectSaved(app);
  });
});

test.describe("a split that another window changed", () => {
  /** What the other window does to the split, and what is said here then. */
  const changes: {
    name: string;
    change: (other: BuilderScreen) => Promise<void>;
    says: string | RegExp;
  }[] = [
    {
      name: "another number of sets",
      change: async (other) => {
        await other.tap(other.weekDay("Day 1"));
        await other.addSet(BENCH);
      },
      says: "Check it, then save again.",
    },
    {
      name: "a lift that is not in the library",
      change: async (other) => {
        await other.tap(other.weekDay("Day 1"));
        await other.tap(other.toLifts);
        await other.find("Zercher sled");
        await other.tap(other.app.button(/^Keep ‘Zercher sled’ in draft/));
      },
      says: "Choose a library lift for Zercher sled",
    },
    {
      name: "a day without lifts",
      change: async (other) => {
        await other.tap(other.weekDay("Day 2"));
        await remove(other, SQUAT);
      },
      says: "Add a lift to Day 2",
    },
    {
      name: "a focus without direct sets",
      change: async (other) => {
        await other.tap(other.weekDay("Day 1"));
        await remove(other, ROW);
      },
      says: /focus but ha(s|ve) no direct sets/,
    },
  ];
  async function remove(on: BuilderScreen, name: string) {
    const sheet = await on.edit(name);
    await on.tap(sheet.getByRole("button", { name: /^Remove/ }));
    await expect(sheet).toBeHidden();
    await expect(on.row(name)).toHaveCount(0);
  }
  /** The question about a split is open here, and the split there. */
  async function reviewing(app: App, context: BrowserContext) {
    const builder = new BuilderScreen(app);
    // The back is a focus, which only the row trains.
    await planned(app, "emphasize");
    await builder.askForPlan();
    await shortWeek(builder);
    // The legs are one too, and the squat trains only some of them.
    const other = new BuilderScreen(await second(context, app));
    await other.page.goto(`${app.url}#/build`);
    await expect(other.save).toBeVisible();
    await app.page.bringToFront();
    await builder.tap(builder.save);
    await expect(replacing(app)).toBeVisible();
    return { builder, other };
  }

  for (const { name, change, says } of changes) {
    test(`${name} closes the question, and the block goes on`, async ({
      app,
      context,
    }) => {
      const { page } = app;
      const { other } = await reviewing(app, context);
      const before = await record(page, "current");
      await other.page.bringToFront();
      await change(other);
      await other.kept();
      await page.bringToFront();
      const alert = page.getByRole("alert");
      await expect(alert).toContainText("Your split changed in another window");
      await expect(alert).toContainText(says);
      await expect(replacing(app)).toHaveCount(0);
      expect(await record(page, "current")).toEqual(before);
      expect(await stored(page)).toBe(await stored(other.page));
    });

    test(`${name} is noticed after the answer, and the block goes on`, async ({
      app,
      context,
    }) => {
      const { page } = app;
      // The browser has yet to tell this window when its button is tapped.
      await page.addInitScript(() => {
        let held: string | null = null;
        addEventListener(
          "storage",
          (event) => {
            if (!event.isTrusted) return;
            event.stopImmediatePropagation();
            held = event.key;
          },
          true,
        );
        const { transaction } = IDBDatabase.prototype;
        IDBDatabase.prototype.transaction = function (...args) {
          if (held) {
            const key = held;
            held = null;
            dispatchEvent(new StorageEvent("storage", { key }));
          }
          return transaction.apply(this, args);
        };
        Object.assign(window, { isHeld: () => held !== null });
      });
      const { other } = await reviewing(app, context);
      const before = await record(page, "current");
      await other.page.bringToFront();
      await change(other);
      await other.kept();
      await page.bringToFront();
      await page.waitForFunction(() =>
        (window as unknown as { isHeld(): boolean }).isHeld(),
      );
      await confirm(app).tap();
      const alert = page.getByRole("alert");
      await expect(alert).toContainText("Your split changed in another window");
      await expect(alert).toContainText(says);
      await expect(replacing(app)).toHaveCount(0);
      expect(await record(page, "current")).toEqual(before);
      expect(await stored(page)).toBe(await stored(other.page));
    });
  }

  test("Try again does not save what changed since it failed", async ({
    app,
    context,
  }) => {
    const { page } = app;
    const { builder, other } = await reviewing(app, context);
    const before = await record(page, "current");
    const storage = await builder.breaks("log");
    await confirm(app).tap();
    const alert = page.getByRole("alert");
    const again = alert.getByRole("button", { name: /^(Try again|Retry)$/ });
    await expect(again).toBeVisible();
    await storage.mend();
    await other.page.bringToFront();
    await other.tap(other.weekDay("Day 1"));
    await other.addSet(BENCH);
    // Back to Week, which both windows show.
    await other.tap(other.week);
    await other.kept();
    await page.bringToFront();
    await expect(page.getByText(/~\d+ min a week/)).toBeVisible();
    await again.tap();
    await expect(alert).toContainText("Your split changed in another window");
    expect(await record(page, "current")).toEqual(before);

    // Looked at and saved again, it is the plan, with what the other did.
    await builder.tap(builder.save);
    await confirm(app).tap();
    await expect(app.button("Start Day 1")).toBeVisible();
    expect(liftsOf((await log(page))!.plan)[0]).toEqual([
      "Day 1",
      [
        ["barbell-bench-press", 4],
        ["seated-cable-row", 3],
      ],
    ]);
  });
});

test.describe("training that may be someone else's", () => {
  /** Bob's own draft, from before this was asked, beside someone's plan. */
  async function bobsDraft(app: App, link: object) {
    const { page } = app;
    const builder = new BuilderScreen(app);
    await planned(app);
    await builder.askForPlan();
    await shortWeek(builder);
    await page.evaluate((key) => {
      localStorage.setItem(`${key}bob`, localStorage.getItem(`${key}device`)!);
      localStorage.removeItem(`${key}device`);
    }, KEY);
    await expect(page).toHaveURL(/#\/build$/);
    const before = await log(page);
    await put(page, "sync", link);
    await page.goto(`${app.url}#/today`);
    await app.reload();
    return { builder, before, draft: await stored(page, `${KEY}bob`) };
  }

  test("a log that nobody has claimed lends nothing to a split and is not replaced", async ({
    app,
  }) => {
    const { page } = app;
    const { builder, before, draft } = await bobsDraft(app, UNCLAIMED);
    await app
      .sheet("Is this training yours?")
      .getByRole("button", { name: "Decide later" })
      .click();

    // Neither the address nor the button opens it beside that log.
    await page.evaluate(() => (location.hash = "#/build"));
    await expect(page).toHaveURL(/#\/today$/);
    await expect(builder.save).toHaveCount(0);
    await app.tab("Plan");
    await app.button("New plan").click();
    await app.button("Resume split · 2 of 2 days").click();
    const why = app.sheet("Whose training is this?");
    await expect(why).toBeVisible();
    await expect(builder.save).toHaveCount(0);
    await why.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The draft itself is Bob's to keep or to delete.
    await app.button("Delete draft").click();
    const gone = app.sheet("Delete this draft?");
    await gone.getByRole("button", { name: "Keep draft" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await app.button("Cancel").click();
    await app.button("Resume split · 2 of 2 days").click();
    await expect(why).toBeVisible();
    await expect(app.button("Copy current plan")).toHaveCount(0);
    expect(await log(page)).toEqual(before);
    expect(await stored(page, `${KEY}bob`)).toBe(draft);
  });

  test("a log that an earlier version left for its owner is put away before a split is saved", async ({
    app,
  }) => {
    const { page } = app;
    const { builder, before, draft } = await bobsDraft(app, ANNS);
    await expect(app.heading("How do you want to start?")).toBeVisible();
    expect(await log(page)).toBeNull();
    expect(await stored(page, `${KEY}bob`)).toBe(draft);
    await builder.resume("2 of 2 days");
    await builder.tap(builder.save);
    await expect(app.button("Start Day 1")).toBeVisible();
    expect(liftsOf((await log(page))!.plan)).toEqual(SPLIT);
    expect(await record(page, "kept")).toMatchObject([
      { accountId: "ann", state: before! },
    ]);
  });

  for (const [name, link, says] of [
    ["someone signs in", UNCLAIMED, "Answer “Is this training yours?” first"],
    [
      "the log turns out to be someone else's",
      ANNS,
      "Someone else signed in here. Your split wasn’t saved.",
    ],
  ] as const)
    test(`a save stops if ${name} at the last moment`, async ({ app }) => {
      const { page } = app;
      await page.addInitScript((link) => {
        const { transaction } = IDBDatabase.prototype;
        IDBDatabase.prototype.transaction = function (names, mode, options) {
          // Just before the transaction that would store the plan.
          if (mode === "readwrite" && "armed" in window) {
            Reflect.deleteProperty(window, "armed");
            transaction
              .call(this, names, mode, options)
              .objectStore("snapshots")
              .put(link, "sync");
          }
          return transaction.call(this, names, mode, options);
        };
      }, link);
      const builder = new BuilderScreen(app);
      await planned(app);
      await builder.askForPlan();
      await shortWeek(builder);
      const before = [await log(page), await stored(page)];
      await builder.tap(builder.save);
      await page.evaluate(() => Object.assign(window, { armed: true }));
      await confirm(app).tap();
      await expect(page.getByRole("alert")).toContainText(says);
      expect([await log(page), await stored(page)]).toEqual(before);
    });

  for (const [name, link, owner] of [
    ["nobody has claimed", UNCLAIMED, "bob"],
    ["belongs to someone who signed out", { accountId: "ann" }, "device"],
  ] as const)
    test(`damaged data that ${name} is not replaced by a split`, async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await planned(app);
      await put(page, "current", DAMAGED);
      await put(page, "sync", link);
      await app.reload();
      await app.button("Start with a new plan").click();
      await app
        .sheet("Start with a new plan?")
        .getByRole("button", { name: "Start a new plan" })
        .click();
      await shortWeek(builder);
      const before = await stored(page, KEY + owner);
      expect(before).not.toBeNull();
      await builder.tap(builder.save);
      await expect(page.getByRole("alert")).toContainText(
        "may be someone else’s",
      );
      expect(await record(page, "current")).toEqual(DAMAGED);
      expect(await stored(page, KEY + owner)).toBe(before);
    });
});
