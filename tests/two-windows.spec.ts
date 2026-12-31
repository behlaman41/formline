// The app in two windows of one browser. A window that is told of another log
// shows it, and one that was not told cannot save over it.
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import { Device } from "./support/accounts";
import { expect, test } from "./support/phone";
import { admin } from "./support/soft-passkeys";

const HOUR = 3_600_000;
/** Two days, so many workouts, and all of them with this weight. */
function log(workouts: number, kg: number): State {
  const plan = handPlan({
    Push: [["barbell-bench-press", 1]],
    Pull: [["barbell-row", 1]],
  });
  const begun = Date.now() - 200 * HOUR;
  let state = fresh(plan, begun);
  for (let i = 0; i < workouts; i++) {
    state = start(state, begun + i * 24 * HOUR);
    for (const entry of state.active!.entries)
      entry.sets = entry.sets.map(() => ({ kg, reps: 8, rir: 2 }));
    state = finish(state, begun + i * 24 * HOUR + HOUR);
  }
  return state;
}
const file = (state: State) => ({
  name: "log.json",
  content: exportData(state),
});

/** The weights that are stored, workout by workout, and in the open one. */
const stored = ({ page }: Device) =>
  page.evaluate(
    () =>
      new Promise<(number | null)[]>((resolve) => {
        const opening = indexedDB.open("formline");
        opening.onsuccess = () => {
          const db = opening.result;
          const reading = db
            .transaction("snapshots")
            .objectStore("snapshots")
            .get("current");
          reading.onsuccess = () => {
            db.close();
            const { history, active } = reading.result.state as State;
            const sessions = active ? [...history, active] : history;
            resolve(
              sessions.map(({ entries: [{ sets }] }) =>
                sets[0] && sets[0] !== "skip" ? sets[0].kg : null,
              ),
            );
          };
        };
      }),
  );
const second = async (app: Device, from = "") => {
  const other = new Device(await app.page.context().newPage(), app.url);
  await other.page.goto(`${app.url}${from}`);
  return other;
};
async function restore(app: Device, state: State) {
  await app.tab("Settings");
  await app.chooseBackup(file(state));
  await app.button("Replace log").click();
  await expect(app.toast("Backup restored")).toBeVisible();
}
async function train(app: Device, day: string, kg: string) {
  await app.tab("Today");
  await app.start(day);
  await app.workout.log(1, { kg, reps: "8", rir: "2" });
  await app.workout.finish();
  await app.button("Done").click();
}
/** It says so, and nothing that is stored changes. */
async function refused(app: Device, kept: (number | null)[]) {
  await expect(app.page.getByRole("alert").first()).toContainText(
    "another window",
  );
  expect(await stored(app)).toEqual(kept);
}

/** Reloads, although the browser warns that something is not saved. */
async function letGo({ page }: Device) {
  page.once("dialog", (dialog) => void dialog.accept());
  await page.reload();
}

for (const signedIn of [false, true])
  test.describe(signedIn ? "signed in" : "signed out", () => {
    let one: Device;
    let two: Device;
    test.beforeEach(async ({ site, phone }) => {
      one = await phone(await admin(site));
      if (signedIn) {
        await one.page.goto(`${one.url}#/signin`);
        await one.button("Sign in with a passkey").click();
        await expect(one.heading("How do you want to start?")).toBeVisible({
          timeout: 20_000,
        });
      } else await one.openWithoutAccounts();
      await one.chooseBackup(file(log(1, 50)));
      await expect(one.button("Start Day Pull")).toBeVisible();
      await one.saved();
      if (signedIn) {
        await one.tab("Settings");
        await one.button("Back up now").click();
        await one.expectStatus(/^Backed up/);
      }
      two = await second(one);
      await expect(two.button("Start Day Pull")).toBeVisible();
    });

    test("a log restored in one shows in the other, which goes on from there", async () => {
      await restore(one, log(2, 70));
      await expect(two.button("Start Day Push")).toBeVisible();
      await train(two, "Day Push", "75");
      await two.saved();
      expect(await stored(two)).toEqual([70, 70, 75]);
      // The first was not told of that workout. It cannot save over it.
      await one.tab("Today");
      await one.button("Start Day Push").click();
      await refused(one, [70, 70, 75]);
      await letGo(one);
      await expect(one.button("Start Day Pull")).toBeVisible();
    });

    test("a workout finished in one is not lost to what the other does", async () => {
      await train(one, "Day Pull", "60");
      await one.saved();
      await two.button("Start Day Pull").click();
      await refused(two, [50, 60]);
      await letGo(two);
      await expect(two.button("Start Day Push")).toBeVisible();
    });

    test("an open workout stays on screen, and does not go over the restored log", async () => {
      await two.start("Day Pull");
      await two.saved();
      await restore(one, log(2, 70));
      await expect(two.workout.screen).toBeVisible();
      await two.workout.log(1, { kg: "55", reps: "8", rir: "2" });
      await refused(two, [70, 70]);
      // What was replaced is kept, with the workout that had begun.
      await one.tab("Settings");
      await expect(one.region("Kept on this device")).toContainText(
        "1 workout",
      );
    });

    test("a workout logged while a file waits for a yes is not replaced", async () => {
      await one.tab("Settings");
      await one.chooseBackup(file(log(2, 70)));
      const question = one.sheet("Replace this device’s log?");
      await expect(question).toContainText("1 workout, latest");
      await train(two, "Day Pull", "60");
      await two.saved();
      await question.getByRole("button", { name: "Replace log" }).click();
      await expect(question).toContainText("Something changed on this device");
      await expect(question).toContainText("2 workouts, latest");
      expect(await stored(one)).toEqual([50, 60]);
    });
  });

test("the account’s log, once chosen in one window, shows in the other", async ({
  site,
  phone,
}) => {
  const asha = await admin(site);
  const first = await phone(asha);
  await first.page.goto(`${first.url}#/signin`);
  await first.button("Sign in with a passkey").click();
  await expect(first.heading("How do you want to start?")).toBeVisible({
    timeout: 20_000,
  });
  await first.chooseBackup(file(log(2, 80)));
  await expect(first.button("Start Day Push")).toBeVisible();
  await first.tab("Settings");
  await first.button("Back up now").click();
  await first.expectStatus(/^Backed up/);

  const one = await phone(asha);
  await one.openWithoutAccounts();
  await one.chooseBackup(file(log(1, 50)));
  await expect(one.button("Start Day Pull")).toBeVisible();
  await one.saved();
  await one.forgetNoAccounts();
  await one.reload();
  await expect(one.welcome).toBeVisible();
  await one.button("Sign in").click();
  await one.button("Sign in with a passkey").click();
  const question = one.sheet("Choose what to keep");
  await expect(question).toBeVisible({ timeout: 20_000 });
  const two = await second(one, "#/settings");
  await two
    .sheet("Choose what to keep")
    .getByRole("button", { name: "Decide later" })
    .click();
  await two.tab("Today");
  await expect(two.button("Start Day Pull")).toBeVisible();
  await one.downloading(() =>
    question.getByRole("button", { name: "Use the account’s log" }).click(),
  );
  await expect(two.button("Start Day Push")).toBeVisible();
  await train(two, "Day Push", "85");
  await two.saved();
  expect(await stored(two)).toEqual([80, 80, 85]);
  await one.tab("Today");
  await one.button("Start Day Push").click();
  await refused(one, [80, 80, 85]);
});
