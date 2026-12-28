import type { Profile } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER, WEEK } from "./support/builder";
import { expectAccess } from "./support/builder-access";
import { expect, test } from "./support/test";

const CURL = "Cable Curl";
type Week = [name: string, lifts: [id: string, sets: number][]][];

/** Opens a copy of this week in the builder, on its Week screen. */
async function copyOf(
  app: App,
  week: Week,
  profile: Partial<Profile> = {},
  text = "100%",
) {
  const plan = handPlan(
    Object.fromEntries(week.map(([, lifts], i) => [`${i}`, lifts])),
    { minutes: 60, ...profile },
  );
  week.forEach(([name], i) => (plan.days[i].name = name));
  await app.open();
  await app.chooseBackup({
    name: "plan.json",
    content: exportData(fresh(plan, 1000)),
  });
  await expect(app.button(/^Start /)).toBeVisible();
  await app.page.evaluate(
    (text) => (document.documentElement.style.fontSize = text),
    text,
  );
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.tap(builder.start);
  await builder.tap(app.sheet("How many days?").getByText("Copy current plan"));
  await expect(builder.save).toBeVisible();
  return builder;
}
const move = (app: App, name = CURL) => app.sheet(`Move ${name}`);
const dayIn = (app: App, name: string) =>
  move(app).getByRole("button", { name: new RegExp(`\\b${name}\\b`) });
const compare = (builder: BuilderScreen) =>
  builder.tap(
    builder.page
      .getByRole("dialog")
      .getByRole("button", { name: "Move to day", exact: true }),
  );
const sets = (builder: BuilderScreen, name: string) =>
  builder.row(name).locator(".bd-dose");

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("Cable Curl from Upper A to Lower A, before and after", async ({
      app,
    }) => {
      const builder = await copyOf(app, WEEK);
      await expect(builder.weekDay("Upper A")).toContainText("~56 min");
      await expect(builder.weekDay("Lower A")).toContainText("~46 min");
      await builder.tap(builder.weekDay("Upper A"));
      const sheet = await builder.edit(CURL);
      await compare(builder);

      const facts = move(app).getByRole("status");
      await expect(facts).toContainText(/Biceps\s*6 sets\s*this week/);
      await expect(facts).toContainText(
        /Upper A\s*~49 min\s*was ~56 · 60 limit/,
      );
      await expect(move(app)).toContainText(
        "Upper A goes from 3 to 0 direct biceps sets. Cable Curl goes last on its new day.",
      );
      const [lowerA, upperB, lowerB] = ["Lower A", "Upper B", "Lower B"].map(
        (name) => dayIn(app, name),
      );
      await expect(lowerA).toContainText("~46 → ~53 min · 60 limit");
      await expect(lowerA).toContainText("Biceps 0 → 3 sets, new on a leg day");
      await expect(lowerA).toContainText("Most room");
      await expect(lowerB).toContainText("~49 → ~56 min · 60 limit");
      await expect(lowerB).not.toContainText("Most room");
      await expect(upperB).toBeDisabled();
      await expect(upperB).toHaveText("3Upper BAlready has this lift");

      // Back is only a look. The way in and out are both there again.
      await builder.tap(
        move(app).getByRole("button", { name: "Back", exact: true }),
      );
      await expect(sheet.getByRole("heading", { name: CURL })).toBeFocused();
      await sheet.getByRole("button", { name: "Close" }).tap();
      await expect(app.page.getByRole("dialog")).toHaveCount(0);
      await expect(builder.row(CURL)).toBeFocused();
      await builder.expectLifts(UPPER);

      await builder.edit(CURL);
      await compare(builder);
      await builder.tap(lowerA);
      await expect(app.page.getByRole("dialog")).toHaveCount(0);
      await expect(
        app.page.getByText(`${CURL} moved to Lower A`),
      ).toBeVisible();
      await expect(app.button("Undo")).toBeFocused();
      await builder.expectTotals({ minutes: 49, sets: 67 });
      await builder.tap(app.button("Undo"));
      await builder.expectLifts(UPPER);
      await builder.expectTotals({ minutes: 56, sets: 67 });
      await expect(builder.row(CURL)).toBeFocused();

      // The same with keys, and this time it stays.
      await app.page.keyboard.press("Enter");
      await compare(builder);
      await lowerA.press("Enter");
      await expect(app.page.getByRole("dialog")).toHaveCount(0);
      await builder.tap(builder.day(2));
      await builder.expectLifts([...LOWER, CURL]);
      await builder.expectTotals({ minutes: 53, sets: 67 });
      await builder.tap(builder.week);
      await expect(builder.muscle("Biceps")).toContainText("6");
    });

    test("sets and a step that are not saved yet count, and go along", async ({
      app,
    }) => {
      const builder = await copyOf(app, WEEK);
      await builder.tap(builder.weekDay("Upper A"));
      let sheet = await builder.edit(CURL);
      const more = sheet.getByRole("button", { name: "More sets" });
      await builder.tap(more);
      await builder.tap(more);
      const step = () => sheet.getByLabel("Smallest weight increase");
      await step().fill("1.25");
      await step().press("Enter");
      await compare(builder);
      const facts = move(app).getByRole("status");
      await expect(facts).toContainText(/8 sets\s*was 6 · this week/);
      await expect(facts).toContainText(/~49 min\s*was ~56/);
      await expect(move(app)).toContainText(
        "Not saved yet: 5 sets, was 3 · 1.25 kg weight step.",
      );
      await expect(dayIn(app, "Lower A")).toContainText("~46 → ~57 min");
      await expect(dayIn(app, "Lower A")).toContainText("Biceps 0 → 5 sets");
      // Behind the sheet nothing has changed.
      await expect(app.page.locator("main .sb-week")).toContainText("67");

      await builder.tap(dayIn(app, "Lower A"));
      await builder.expectTotals({ minutes: 49, sets: 69 });
      await builder.tap(app.button("Undo"));
      await builder.expectTotals({ minutes: 56, sets: 67 });
      await expect(sets(builder, CURL)).toHaveText(/^3 ×/);

      sheet = await builder.edit(CURL);
      await expect(step()).not.toHaveValue("1.25");
      await builder.tap(more);
      await step().fill("1.25");
      await step().press("Enter");
      await compare(builder);
      await builder.tap(dayIn(app, "Lower A"));
      await builder.tap(builder.day(2));
      await expect(sets(builder, CURL)).toHaveText(/^4 ×/);
      sheet = await builder.edit(CURL);
      await expect(step()).toHaveValue("1.25");
    });

    test("each day has its own limit and dates, and says what comes with it", async ({
      app,
    }) => {
      const builder = await copyOf(
        app,
        [
          [
            "Push",
            [
              ["barbell-bench-press", 3],
              ["seated-cable-row", 3],
            ],
          ],
          ["Legs", [["back-squat", 5]]],
          [
            "Arms",
            [
              ["cable-curl", 3],
              ["triceps-pushdown", 3],
            ],
          ],
          ["Pull", [["lat-pulldown", 3]]],
        ],
        {
          schedule: [
            { weekday: 0, minutes: 60 },
            { weekday: 2, minutes: 30 },
            { weekday: 4, minutes: 45 },
            { weekday: 5, minutes: 50 },
          ],
        },
      );
      const row = UPPER[1];
      await builder.tap(builder.weekDay("Push"));
      await builder.edit(row);
      await compare(builder);
      const day = (name: string) =>
        move(app, row).getByRole("button", { name: new RegExp(`\\b${name}`) });
      await expect(day("Legs")).toContainText(/ over your 30/);
      await expect(day("Arms")).toContainText("45 limit");
      await expect(day("Arms")).toContainText(
        "Comes after Cable Curl, so you may manage fewer reps.",
      );
      await expect(day("Arms")).toContainText("Back on Friday and Saturday.");
      await expect(day("Pull")).toContainText("50 limit");
      await expect(day("Pull")).toContainText("Back 3 → 6 sets");
      await expect(day("Pull")).toContainText("Good match");
      await expect(move(app, row).getByText("Good match")).toHaveCount(1);
      await expect(move(app, row).getByText("Most room")).toHaveCount(0);
      // It is advice. A day without room can still be chosen.
      await builder.tap(day("Legs"));
      await builder.tap(builder.day(2));
      await builder.expectLifts([LOWER[0], row]);
      await expect(builder.minutes).toContainText("over");
    });

    test("too much of one muscle leads from Week to the other days", async ({
      app,
    }) => {
      const builder = await copyOf(app, [
        [
          "Legs",
          [
            ["back-squat", 6],
            ["leg-press", 6],
            ["leg-extension", 4],
          ],
        ],
        ["Upper", [["lat-pulldown", 3]]],
      ]);
      const name = "Leg Extension";
      const look = app.region("Worth a look");
      const all = app.sheet("Worth checking");
      await builder.tap(look.getByRole("button", { name: /more to check$/ }));
      const open = all.getByRole("button", { name: "Compare days: Legs" });
      await builder.tap(open);
      await expect(move(app, name)).toBeVisible();
      await expect(move(app, name)).toContainText(
        "Legs goes from 16 to 12 direct quads sets.",
      );
      await builder.tap(
        move(app, name).getByRole("button", { name: "Back", exact: true }),
      );
      await expect(all).toBeVisible();
      await builder.tap(open);
      await builder.tap(
        move(app, name).getByRole("button", { name: /\bUpper\b/ }),
      );
      await expect(app.page.getByRole("dialog")).toHaveCount(0);
      await expect(app.page.getByText(`${name} moved to Upper`)).toBeInViewport(
        { ratio: 1 },
      );
      await expect(app.button("Undo")).toBeInViewport({ ratio: 1 });
      await expect(builder.weekDay("Legs")).toContainText("12 sets");
      await builder.tap(app.button("Undo"));
      await expect(builder.weekDay("Legs")).toContainText("16 sets");
    });

    for (const text of ["100%", "200%"])
      test(`the longest comparison can be read and hit at ${text} text`, async ({
        app,
      }) => {
        const builder = await copyOf(
          app,
          [
            [
              "Heavy upper body with extra rear delts",
              [
                ["db-overhead-triceps-ext", 3],
                ["seated-cable-row", 3],
              ],
            ],
            [
              "Long arms and shoulders before the weekend",
              [
                ["cable-curl", 6],
                ["barbell-curl", 6],
                ["dumbbell-row", 6],
              ],
            ],
            ["Legs", [["back-squat", 3]]],
          ],
          {
            minutes: 45,
            schedule: [2, 3, 5].map((weekday) => ({ weekday, minutes: 45 })),
          },
          text,
        );
        await builder.tap(builder.weekDay("Heavy upper body"));
        const sheet = await builder.edit(UPPER[1]);
        await builder.tap(sheet.getByRole("button", { name: "More sets" }));
        await compare(builder);
        await expect(move(app, UPPER[1])).toContainText("over your 45");
        await expect(move(app, UPPER[1])).toContainText("Not saved yet");
        await expectAccess(app.page, "Compare days");
      });
  });
