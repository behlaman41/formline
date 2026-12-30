// A split belongs to whoever made it, also where nobody checks who is here:
// beside a log that does not open, and before a window knows of a sign-in.
import type { Page } from "@playwright/test";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER, liftsOf } from "./support/builder";
import { expect, test } from "./support/test";

const KEY = "formline-builder:";

/** Writes a record beside or in place of the log, as another window could. */
const put = (page: Page, key: string, record: object) =>
  page.evaluate(
    ([key, record]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("formline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("snapshots", "readwrite");
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          tx.objectStore("snapshots").put(record, key as string);
          db.close();
        };
      }),
    [key, record] as const,
  );
const DAMAGED = { version: 1, revision: 12, state: { history: "damaged" } };

async function startOver(app: App) {
  await app.button("Start with a new plan").click();
  await app
    .sheet("Start with a new plan?")
    .getByRole("button", { name: "Start a new plan" })
    .click();
  await expect(app.heading("How do you want to start?")).toBeVisible();
}

test("a split of one's own can replace a damaged log, and Back changes nothing", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await app.setup.shortPlan(1);
  await app.saved();
  await put(page, "current", DAMAGED);
  await app.reload();
  const failed = app.heading("Your data didn’t open");
  await startOver(app);
  await builder.open(2);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  // The system's Back leads to the question, and from there, as a reload does,
  // to what is said about the data.
  await page.goBack();
  await expect(app.heading("How do you want to start?")).toBeVisible();
  await app.button("Cancel").click();
  await expect(failed).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await startOver(app);
  await builder.resume("1 of 2 days");
  await page.reload();
  await expect(failed).toBeVisible();
  await startOver(app);
  await builder.resume("1 of 2 days");
  await builder.back.click();
  await expect(app.heading("How do you want to start?")).toBeVisible();
  await app.button("Cancel").click();
  await expect(failed).toBeVisible();

  await startOver(app);
  await builder.resume("1 of 2 days");
  await builder.tap(builder.day(2));
  await builder.pick(LOWER.slice(0, 1));
  await builder.tap(builder.week);
  await builder.tap(builder.save);
  await expect(app.button("Start Day 1")).toBeVisible();
  await app.reload();
  await expect(app.button("Start Day 1")).toBeVisible();
  expect(liftsOf((await builder.saved()).plan)).toEqual([
    ["Day 1", [["barbell-bench-press", 3]]],
    ["Day 2", [["back-squat", 3]]],
  ]);
});

test("a damaged log shows nobody the split of someone who signed out", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(3);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  await page.evaluate((key) => {
    localStorage.setItem(`${key}ann`, localStorage.getItem(`${key}device`)!);
    localStorage.removeItem(`${key}device`);
  }, KEY);
  const anns = () =>
    page.evaluate((key) => localStorage.getItem(`${key}ann`), KEY);
  const before = await anns();
  const signedIn = { id: "ann", displayName: "Ann", isAdmin: false };
  await put(page, "current", DAMAGED);
  await put(page, "sync", { accountId: "ann", signedIn });
  // It is hers for as long as she is signed in.
  await page.goto(app.url);
  await app.reload();
  await startOver(app);
  await expect(app.button("Resume split · 1 of 3 days")).toBeVisible();

  await put(page, "sync", { accountId: "ann", signedIn: null });
  await app.reload();
  await startOver(app);
  await expect(builder.start).toBeEnabled();
  await expect(app.button(/^Resume split/)).toHaveCount(0);
  await builder.open(2);
  await builder.pick(LOWER.slice(0, 1));
  await builder.kept();
  await expect(builder.week).toHaveText(/^View week\D*3 sets/);
  expect(await anns()).toBe(before);
});

test("a split is not saved as the plan of someone who just signed in elsewhere", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.day(2));
  await builder.pick(LOWER.slice(0, 1));
  await builder.tap(builder.week);
  // Neither of them has a log, so there is no newer one to notice.
  const signedIn = { id: "bob", displayName: "Bob", isAdmin: false };
  await put(page, "sync", { accountId: "bob", signedIn });
  await builder.tap(builder.save);
  await expect(page.getByRole("alert")).toContainText(
    "Someone else signed in here. Your split wasn’t saved.",
  );
  const stored = await page.evaluate(() => Object.keys(localStorage));
  expect(stored).toContain(`${KEY}device`);
  await page.goto(`${app.url}#/today`);
  await app.reload();
  await expect(app.heading("How do you want to start?")).toBeVisible();
  await expect(app.button(/^Start /)).toHaveCount(0);
});

test("a reload with a view open in a sheet leaves one step back", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  const layer = () => page.evaluate(() => history.state?.formline?.layer);
  await app.open();
  await builder.open(2);
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.toDay);
  const sheet = await builder.edit(UPPER[0]);
  await sheet.getByRole("button", { name: "Swap", exact: true }).tap();
  await expect(app.sheet(`Swap ${UPPER[0]}`)).toBeVisible();
  expect(await layer()).toBe(2);
  await app.reload();
  await expect(builder.toLifts).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(layer).toBe(0);
  await builder.expectLifts(UPPER.slice(0, 1));
  await page.goBack();
  await expect(app.heading("How do you want to start?")).toBeVisible();
  await expect(app.button("Resume split · 1 of 2 days")).toBeVisible();
});
