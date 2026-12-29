// A muscle can get direct sets from a lift that the list has under another one,
// and a lift in its own list can give it none. Find room, Add on a muscle and
// the question before a save all have to lead to a lift that really counts.
import { exercises, type Muscle, type Plan, type Profile } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, liftsOf } from "./support/builder";
import { expectAccess } from "./support/builder-access";
import { expect, test } from "./support/test";

const HAMMER = "Hammer Curl";
const ELSEWHERE = `${HAMMER} trains biceps directly. Find it under Forearms.`;
const PUSH: [string, number][] = [
  ["barbell-bench-press", 3],
  ["db-lateral-raise", 3],
  ["triceps-pushdown", 3],
];
const LEGS: [string, number][] = [
  ["back-squat", 3],
  ["romanian-deadlift", 3],
  ["standing-calf-raise", 3],
];

/** Every lift that the library lists under this muscle, but these. */
const under = (muscle: Muscle, ...but: string[]) =>
  exercises
    .filter((x) => x.muscleGroup === muscle && !but.includes(x.id))
    .map((x) => x.id);

/** A copy of a two-day week without direct work for `focus`, open in Week. */
async function weekWithout(
  app: App,
  focus: Muscle,
  excluded: string[],
  profile: Partial<Profile> = {},
) {
  const plan = handPlan(
    { push: PUSH, legs: LEGS },
    { minutes: 60, excluded, ...profile },
  );
  plan.days.forEach((day, i) => (day.name = ["Push", "Legs"][i]));
  plan.profile.priorities[focus] = "emphasize";
  await app.open();
  await app.chooseBackup({
    name: "plan.json",
    content: exportData(fresh(plan, 1000)),
  });
  await expect(app.button(/^Start /)).toBeVisible();
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.tap(builder.start);
  await builder.tap(app.sheet("How many days?").getByText("Copy current plan"));
  await expect(builder.save).toBeVisible();
  return builder;
}
const dialog = (app: App) => app.page.getByRole("dialog");
/** The split as it is stored on the device. */
const stored = (app: App) =>
  app.page.evaluate(() => {
    const key = Object.keys(localStorage).find((key) =>
      key.startsWith("formline-builder:"),
    )!;
    return JSON.parse(localStorage.getItem(key)!).draft.plan as Plan;
  });
const liftsNow = (plan: Plan) =>
  plan.days.map((day) => day.slots.map((slot) => slot.exerciseId));
const inDialog = (app: App, name: string | RegExp) =>
  dialog(app).getByRole("button", { name, exact: true });

/** Over the lifts, when the list is open on one muscle. */
const groupTitle = (app: App, name: string) =>
  app.page.getByRole("heading", { name, exact: true, level: 2 });

/** The list is open on this group, and a pick from it counts for biceps. */
async function pickHammer(app: App, builder: BuilderScreen) {
  await expect(dialog(app)).toHaveCount(0);
  await expect(groupTitle(app, "Forearms")).toBeVisible();
  await builder.pick([HAMMER]);
  await builder.tap(builder.week);
  await expect(builder.muscle("Biceps")).toHaveText(/\b3 direct sets$/);
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("Find room gives biceps its sets with Hammer Curl", async ({
      app,
    }) => {
      const builder = await weekWithout(app, "biceps", under("biceps"));
      const muscle = builder.muscle("Biceps");
      await expect(muscle).toHaveText(/\b0 direct sets$/);
      await builder.tap(muscle);
      await builder.tap(inDialog(app, "Find room"));
      await expect(app.sheet("Find room for biceps")).toBeVisible();
      await expect(inDialog(app, /Change$/)).toContainText(HAMMER);

      await builder.tap(inDialog(app, /Change$/));
      const lifts = app.sheet("Lifts for biceps");
      const out = lifts.getByRole("region", { name: "Not available" });
      await expect(
        out.getByRole("button", { name: /^Cable Curl/ }),
      ).toBeDisabled();
      await expect(out).toContainText("On your avoid list");
      await expect(out).not.toContainText(HAMMER);
      await expectAccess(app.page, "Lifts for biceps");
      await builder.tap(
        lifts.getByRole("button", { name: new RegExp(`^${HAMMER}`) }),
      );

      await builder.tap(inDialog(app, "See options"));
      const option = dialog(app)
        .getByRole("region", { name: "Fits", exact: true })
        .getByRole("button", { name: new RegExp(`^Add ${HAMMER}`) });
      await expect(option).toContainText("Biceps +3, Forearms +3");
      await builder.tap(option);
      await expect(
        dialog(app)
          .getByRole("listitem")
          .filter({ hasText: /^Biceps/ }),
      ).toHaveText("Biceps0 → 3 · Set to Focus+3");
      await builder.tap(inDialog(app, "Apply"));
      await expect(dialog(app)).toHaveCount(0);
      await expect(muscle).toHaveText(/\b3 direct sets$/);
      await expect(app.page.getByText(/^Hammer Curl added to /)).toBeVisible();

      // What was promised is what gets saved, with nothing left to ask.
      await builder.tap(builder.save);
      await app
        .sheet(/^Replace /)
        .getByRole("button", { name: "Replace plan" })
        .tap();
      await expect(app.button(/^Start /)).toBeVisible();
      const saved = liftsOf((await builder.saved()).plan).flatMap(
        ([, slots]) => slots,
      );
      expect(saved).toContainEqual(["hammer-curl", 3]);
    });

    test("Add on the muscle opens the group that has the lift", async ({
      app,
    }) => {
      const builder = await weekWithout(app, "biceps", under("biceps"));
      await builder.tap(builder.muscle("Biceps"));
      await expect(app.sheet("Biceps")).toContainText(ELSEWHERE);
      await expectAccess(app.page, "Biceps with a lift under Forearms");
      await builder.tap(inDialog(app, /^Add to /));
      await pickHammer(app, builder);
    });

    test("Add before a save opens the group that has the lift", async ({
      app,
    }) => {
      const builder = await weekWithout(app, "biceps", under("biceps"));
      await builder.tap(builder.save);
      const gap = app.sheet("Save without direct biceps?");
      await expect(gap).toContainText(ELSEWHERE);
      await expectAccess(app.page, "Save without direct biceps");
      await builder.tap(inDialog(app, "Add biceps"));
      await pickHammer(app, builder);
    });

    test("a deadlift is never offered as direct back work", async ({ app }) => {
      const builder = await weekWithout(app, "back", under("back", "deadlift"));
      const none = "No lift you can use trains back directly.";
      const settings = app.sheet("Training settings");
      const toSettings = async () => {
        await builder.tap(inDialog(app, "Open settings"));
        await expect(settings).toBeVisible();
        await builder.tap(settings.getByRole("button", { name: "Done" }));
        await expect(dialog(app)).toHaveCount(0);
      };

      await builder.tap(builder.muscle("Back"));
      await expect(app.sheet("Back")).toContainText(none);
      await expect(inDialog(app, /^Add to /)).toHaveCount(0);
      await expectAccess(app.page, "Back without a usable lift");
      await toSettings();

      await builder.tap(builder.muscle("Back"));
      await builder.tap(inDialog(app, "Find room"));
      await expect(app.sheet("Find room for back")).toContainText(none);
      await expect(dialog(app)).not.toContainText("Deadlift");
      await expect(inDialog(app, "See options")).toHaveCount(0);
      await toSettings();

      await builder.tap(builder.save);
      const gap = app.sheet("Save without direct back?");
      await expect(gap).toContainText(none);
      await expect(inDialog(app, "Add back")).toHaveCount(0);
      await expect(inDialog(app, "Save without")).toBeVisible();
      await expectAccess(app.page, "Save without direct back");
      await toSettings();
    });
  });

test("a muscle with a lift of its own keeps its own group", async ({ app }) => {
  const builder = await weekWithout(
    app,
    "biceps",
    under("biceps", "cable-curl"),
  );
  await builder.tap(builder.muscle("Biceps"));
  await expect(app.sheet("Biceps")).not.toContainText(HAMMER);
  await builder.tap(inDialog(app, "Find room"));
  await expect(inDialog(app, /Change$/)).toContainText("Cable Curl");
  await builder.tap(inDialog(app, /Change$/));
  // Its own lift is first. The one from another group is there as well.
  await expect(dialog(app).locator("button[aria-pressed]")).toHaveText([
    /^Cable Curl/,
    /^Hammer Curl/,
  ]);
  await builder.tap(inDialog(app, "Back"));
  await builder.tap(inDialog(app, "Back"));
  await builder.tap(inDialog(app, /^Add to /));
  await expect(groupTitle(app, "Biceps")).toBeVisible();
  await builder.tap(builder.week);
  await builder.tap(builder.save);
  await builder.tap(inDialog(app, "Add biceps"));
  await expect(groupTitle(app, "Biceps")).toBeVisible();
  await expect(builder.row("Cable Curl")).toBeVisible();
});

test("a lift from another group that is avoided is named as avoided", async ({
  app,
}) => {
  const builder = await weekWithout(app, "biceps", ["hammer-curl"]);
  await builder.tap(builder.muscle("Biceps"));
  await builder.tap(inDialog(app, "Find room"));
  await builder.tap(inDialog(app, /Change$/));
  const hammer = dialog(app)
    .getByRole("region", { name: "Not available" })
    .getByRole("button", { name: new RegExp(`^${HAMMER}`) });
  await expect(hammer).toBeDisabled();
  await expect(hammer).toContainText("On your avoid list");
});

test("more Hammer Curl always means more direct biceps sets", async ({
  app,
}) => {
  const builder = await weekWithout(app, "biceps", under("biceps"));
  await builder.tap(builder.muscle("Biceps"));
  await builder.tap(inDialog(app, /^Add to /));
  await pickHammer(app, builder);
  await builder.kept();
  const day = liftsNow(await stored(app)).findIndex((ids) =>
    ids.includes("hammer-curl"),
  );
  // Little time on that day, so that something has to give way for it.
  for (const minutes of [20, 25, 30, 35, 40]) {
    await builder.tap(builder.muscle("Biceps"));
    await builder.tap(inDialog(app, "Find room"));
    const days = dialog(app).getByRole("radiogroup", { name: "Day" });
    await builder.tap(days.locator("label").nth(day));
    await expect(inDialog(app, /Change$/)).toContainText("3 sets on");
    await dialog(app)
      .getByRole("slider", { name: "Time to fit" })
      .fill(`${minutes}`);
    await builder.tap(inDialog(app, "See options"));
    const options = dialog(app)
      .getByRole("region")
      .getByRole("button", { name: /Biceps|sets of|Hammer/ });
    await expect(options.first()).toBeVisible();
    for (const text of await options.allTextContents()) {
      expect(text, `${minutes} min`).toMatch(/Biceps \+[1-9]/);
      expect(text, `${minutes} min`).not.toMatch(/Add [-−]/);
    }
    await app.page.keyboard.press("Escape");
    await app.page.keyboard.press("Escape");
    await app.page.keyboard.press("Escape");
    await expect(dialog(app)).toHaveCount(0);
  }
});
