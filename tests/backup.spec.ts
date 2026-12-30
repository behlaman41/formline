import { readFile } from "node:fs/promises";
import type { App, Backup } from "./support/app";
import { expect, test } from "./support/test";

/** One finished workout, then another left part way through. */
async function trainSome(app: App) {
  const [one, two] = await app.setup.shortPlan(1);
  await app.start(one.name);
  await app.workout.logAll(one.lifts[0], { kg: "62.5", rir: "2" });
  await app.workout.finish();
  await app.button("Done").click();
  await app.start(two.name);
  await app.workout.log(1, { kg: "85", rir: "1" });
  await app.button(/^Today, workout/).click();
  return { one, two };
}

/** Files that must never replace anything, with the reason shown. */
function badFiles({ data }: { data: Backup }) {
  const damaged = structuredClone(data) as any;
  damaged.state.history[0].entries[0].sets[0].reps = "ten";
  const orphaned = structuredClone(data);
  orphaned.state.nextDayId = "nowhere";
  const file = (content: unknown) => JSON.stringify(content);
  return [
    ["notes.json", "not a backup", /not a readable Formline backup/],
    ["cut-off.json", file(data).slice(0, -200), /not a readable Formline/],
    ["other.json", file({ hello: "world" }), /not a Formline backup/],
    ["null.json", "null", /not a Formline backup/],
    ["newer.json", file({ ...data, version: 99 }), /different version/],
    ["damaged.json", file(damaged), /This backup is damaged/],
    ["orphaned.json", file(orphaned), /This backup is damaged/],
  ] as const;
}

test("a backup restores everything on a new device", async ({
  app,
  newDevice,
}) => {
  const { one, two } = await trainSome(app);
  const plan = await app.savedPlan();
  const backup = await app.exportBackup();
  expect(backup.data.state.history).toHaveLength(1);

  const phone = await newDevice();
  await phone.open();
  await expect(phone.heading("How do you want to start?")).toBeVisible();
  await phone.chooseBackup(backup.path);
  // The unfinished workout opens where it was left.
  const logged = /^Set 1, logged\. 85 kg × \d+, 1 in reserve/;
  await expect(phone.heading(two.lifts[0].name)).toBeVisible();
  await expect(phone.workout.set(1)).toHaveAccessibleName(logged);
  await phone.reload();
  await expect(phone.workout.set(1)).toHaveAccessibleName(logged);

  await phone.button(/^Today, workout/).click();
  expect(await phone.savedPlan()).toEqual(plan);
  await phone.tab("History");
  await phone.button(new RegExp(`${one.name} Week 1`)).click();
  await expect(
    phone
      .region(one.lifts[0].name)
      .getByRole("row", { name: /^\d 62\.5 kg \d+ 2$/ }),
  ).toHaveCount(one.lifts[0].sets);
  expect((await phone.exportBackup()).data).toEqual(backup.data);
});

test("invalid files are refused on a new device", async ({
  app,
  newDevice,
}) => {
  await trainSome(app);
  const backup = await app.exportBackup();
  const phone = await newDevice();
  await phone.open();
  for (const [name, content, reason] of badFiles(backup))
    await test.step(name, async () => {
      await phone.chooseBackup({ name, content });
      await expect(phone.toast(reason)).toBeVisible();
      await expect(phone.toast(reason)).toContainText("Nothing was changed.");
      await expect(phone.heading("How do you want to start?")).toBeVisible();
    });
  await phone.reload();
  await expect(phone.heading("How do you want to start?")).toBeVisible();
  // A refusal does not get in the way of the right file.
  await phone.chooseBackup(backup.path);
  await expect(phone.workout.screen).toBeVisible();
});

test("existing data is replaced only after confirmation", async ({ app }) => {
  const { two } = await trainSome(app);
  const older = await app.exportBackup();
  await app.tab("Today");
  await app.button("Resume workout").click();
  for (let n = 2; n <= two.lifts[0].sets; n++)
    await app.workout.log(n, { rir: "1" });
  await app.workout.finish();
  await app.button("Done").click();
  const current = await app.exportBackup();
  expect(current.data.state.history).toHaveLength(2);

  for (const [name, content, reason] of badFiles(older))
    await test.step(name, async () => {
      await app.chooseBackup({ name, content });
      await expect(app.toast(reason)).toBeVisible();
    });
  const question = app.sheet("Replace this device’s log?");
  await expect(question).toBeHidden();
  await app.chooseBackup(older.path);
  await expect(question).toContainText(/Current log.*2 workouts, latest/s);
  await expect(question).toContainText(/Backup file.*1 workout, latest/s);
  await question.getByRole("button", { name: "Cancel" }).click();
  // The sheet takes its step out of the browser's history first.
  await expect
    .poll(() => app.page.evaluate(() => history.state?.formline?.layer))
    .toBe(0);
  await app.reload();
  expect((await app.exportBackup()).data).toEqual(current.data);

  await app.chooseBackup(older.path);
  await question.getByRole("button", { name: "Replace log" }).click();
  await expect(app.workout.screen).toBeVisible();
  await app.reload();
  await app.button(/^Today, workout/).click();
  expect((await app.exportBackup()).data).toEqual(older.data);
});

async function damage(app: App, broken: object) {
  await app.page.evaluate(
    (record) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("formline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("snapshots", "readwrite");
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          tx.objectStore("snapshots").put(record, "current");
          db.close();
        };
      }),
    broken,
  );
}

test("a damaged log can be downloaded before and after restoring a good backup", async ({
  app,
}) => {
  await app.setup.shortPlan(1);
  const good = await app.exportBackup();
  const broken = { version: 1, revision: 12, state: { history: "damaged" } };
  await app.saved();
  await damage(app, broken);
  await app.reload();
  await expect(app.heading("Your data didn’t open")).toBeVisible();
  const download = async () => {
    const file = app.page.waitForEvent("download");
    await app.button("Download damaged data").click();
    const copy = await file;
    expect(copy.suggestedFilename()).toMatch(/^formline-damaged-/);
    expect(JSON.parse(await readFile(await copy.path(), "utf8"))).toEqual(
      broken,
    );
  };
  await download();
  await app.chooseBackup(good.path);
  await app.button("Replace log").click();
  await expect(app.toast("Backup restored")).toBeVisible();
  await app.reload();
  expect((await app.exportBackup()).data).toEqual(good.data);
  await download();
});

test("Back from starting over on a damaged log leads to what it said", async ({
  app,
}) => {
  const { page, setup } = app;
  await setup.shortPlan(1);
  await app.saved();
  await damage(app, {
    version: 1,
    revision: 12,
    state: { history: "damaged" },
  });
  await app.reload();
  const failed = app.heading("Your data didn’t open");
  const startOver = async () => {
    await app.button("Start with a new plan").click();
    await app
      .sheet("Start with a new plan?")
      .getByRole("button", { name: "Build a new plan" })
      .click();
    await expect(app.heading("How do you want to start?")).toBeVisible();
  };
  const settled = () => page.waitForTimeout(50);
  await startOver();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await settled();
  await page.goBack();
  await expect(app.heading("Choose your goal")).toBeVisible();
  await settled();
  await page.goBack();
  await expect(setup.asks).toBeVisible();
  await settled();
  await page.goBack();
  await expect(failed).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Cancel does the same, and a reload asks again.
  await startOver();
  await app.button("Cancel").click();
  await expect(failed).toBeVisible();
  await startOver();
  await settled();
  await page.reload();
  await expect(failed).toBeVisible();

  await startOver();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await setup.build();
  await app.button("Accept plan").click();
  await expect(app.button(/^Start /)).toBeVisible();
  await app.reload();
  await expect(app.button(/^Start /)).toBeVisible();
});
