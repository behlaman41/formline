import type { App } from "./support/app";
import { BuilderScreen, UPPER } from "./support/builder";
import { expectAccess } from "./support/builder-access";
import { expect, test } from "./support/test";

const PRESSES = [
  "Barbell Bench Press",
  "Incline Dumbbell Press",
  "Machine Chest Press",
];
const ROW = UPPER[1];
const TITLE = "Three chest presses";
const look = (app: App) => app.region("Worth a look");
const said = (app: App) => look(app).getByText(`${TITLE}, 9 sets.`);

/** Presses on day 1. Day 3 stays empty, so no gap is worth more than that. */
async function presses(app: App, text = "100%") {
  await app.open();
  await app.page.evaluate(
    (text) => (document.documentElement.style.fontSize = text),
    text,
  );
  const builder = new BuilderScreen(app);
  await builder.open(3);
  await builder.shape("Upper");
  await builder.pick([PRESSES[0], ROW, ...PRESSES.slice(1)]);
  return builder;
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("repeated lifts are mentioned in Week, and stay away once kept", async ({
      app,
    }) => {
      const builder = await presses(app);
      const words = app.page.getByText(/chest presses/i);
      await expect(words).toHaveCount(0);
      await builder.tap(builder.toDay);
      await expect(words).toHaveCount(0);
      await builder.tap(builder.week);
      await expect(said(app)).toBeVisible();
      await expect(look(app).getByRole("heading")).toHaveText("Upper");
      for (const name of PRESSES) await expect(look(app)).toContainText(name);
      await expect(look(app)).not.toContainText(ROW);

      await builder.tap(app.button("Keep as is: Upper"));
      await expect(said(app)).toBeHidden();
      await app.reload();
      await expect(builder.save).toBeVisible();
      await expect(said(app)).toBeHidden();

      // The order is not news. Another set is.
      await builder.tap(builder.weekDay("Upper"));
      await builder.moveTo(PRESSES[2], 1);
      await builder.tap(builder.week);
      await expect(builder.save).toBeVisible();
      await expect(said(app)).toBeHidden();
      await builder.tap(builder.weekDay("Upper"));
      await builder.addSet(PRESSES[2]);
      await builder.tap(builder.week);
      await expect(look(app)).toContainText(`${TITLE}, 10 sets.`);
    });

    test("another movement takes a place only once someone says which", async ({
      app,
    }) => {
      const builder = await presses(app);
      await builder.tap(builder.week);
      const open = app.button("See other chest lifts");
      await builder.tap(open);
      const sheet = app.sheet(TITLE);
      const here = sheet.getByRole("region", { name: "On Upper" });
      await expect(here.getByRole("button")).toHaveText(
        PRESSES.map((name) => new RegExp(`^${name}3 × `)),
      );
      const others = sheet.getByRole("region", { name: "Other chest lifts" });
      await expect(others.getByRole("button")).toHaveCount(2);
      const fly = others.getByRole("button", { name: /^Cable Fly/ });
      await expect(
        others.getByRole("button", { name: /^Pec Deck/ }),
      ).toHaveCount(1);

      // Looking around changes nothing.
      await builder.tap(fly);
      const which = app.sheet("Use Cable Fly");
      await expect(which.getByRole("button", { name: / sets · / })).toHaveCount(
        3,
      );
      await builder.tap(which.getByRole("button", { name: "Back" }));
      await expect(sheet.getByRole("heading", { name: TITLE })).toBeFocused();
      await expect(fly).toBeInViewport();
      await app.page.keyboard.press("Escape");
      await expect(app.page.getByRole("dialog")).toHaveCount(0);
      await expect(open).toBeFocused();
      await expect(said(app)).toBeVisible();

      await builder.tap(open);
      await builder.tap(fly);
      const press = which.getByRole("button", { name: /^Machine Chest Press/ });
      const [, before, after] = (await press.innerText()).match(
        /~(\d+) → ~(\d+) min/,
      )!;
      await expect(builder.weekDay("Upper")).toContainText(`~${before} min`);
      await builder.tap(press);
      await expect(app.page.getByRole("dialog")).toHaveCount(0);
      await expect(said(app)).toBeHidden();
      await expect(
        app.page.getByText("Cable Fly replaced Machine Chest Press"),
      ).toBeInViewport({ ratio: 1 });
      await expect(app.button("Undo")).toBeInViewport({ ratio: 1 });
      await expect(builder.weekDay("Upper")).toContainText(`~${after} min`);
      await expect(builder.muscle("Chest")).toContainText("9");

      await builder.tap(app.button("Undo"));
      await expect(said(app)).toBeVisible();
      await expect(builder.weekDay("Upper")).toContainText(`~${before} min`);

      // The lifts themselves open with everything that can be changed.
      await builder.tap(open);
      await builder.tap(here.getByRole("button", { name: /^Incline/ }));
      const lift = app.sheet(PRESSES[1]);
      await builder.tap(lift.getByRole("button", { name: "Remove" }));
      await expect(said(app)).toBeHidden();
      await builder.tap(builder.weekDay("Upper"));
      // The way back is there too.
      await builder.expectLifts([
        PRESSES[0],
        ROW,
        `${PRESSES[1]} removedUndo`,
        PRESSES[2],
      ]);
    });

    test("a replacement says which weight step goes, and Undo brings it back", async ({
      app,
    }) => {
      const builder = await presses(app);
      await builder.tap(builder.toDay);
      const step = app.page.getByLabel("Smallest weight increase");
      for (const [name, value] of [
        [PRESSES[0], "2.5"],
        [PRESSES[1], "2.5"],
        [PRESSES[2], "1.25"],
      ]) {
        await builder.edit(name);
        await step.fill(value);
        await builder.tap(app.button("Done"));
        await expect(app.page.getByRole("dialog")).toHaveCount(0);
      }
      await builder.tap(builder.week);
      await builder.tap(app.button("See other chest lifts"));
      await builder.tap(
        app.sheet(TITLE).getByRole("button", { name: /^Cable Fly/ }),
      );
      const which = app.sheet("Use Cable Fly");
      const lines = (name: string) =>
        which
          .getByRole("button", { name: new RegExp(`^${name}`) })
          .locator("small");
      // 2.5 kg is what the bench press has anyway.
      await expect(lines(PRESSES[0])).toHaveCount(1);
      await expect(lines(PRESSES[1]).nth(1)).toHaveText(
        "Weight step 2.5 kg, as now",
      );
      await expect(lines(PRESSES[2]).nth(1)).toHaveText(
        "Weight step 1.25 kg → 2.5 kg",
      );

      await builder.tap(which.getByRole("button", { name: /^Machine/ }));
      await expect(app.page.getByRole("dialog")).toHaveCount(0);
      await builder.tap(builder.weekDay("Upper"));
      await builder.edit("Cable Fly");
      await expect(step).toHaveValue("2.5");
      await app.page.keyboard.press("Escape");
      await expect(app.page.getByRole("dialog")).toHaveCount(0);
      await builder.tap(app.button("Undo"));
      await builder.edit(PRESSES[2]);
      await expect(step).toHaveValue("1.25");
    });

    for (const text of ["100%", "200%"])
      test(`both steps can be read and hit at ${text} text`, async ({
        app,
      }) => {
        const builder = await presses(app, text);
        await builder.tap(builder.week);
        await expect(said(app)).toBeVisible();
        await expectAccess(app.page, "Week with repeated lifts");
        await builder.tap(app.button("See other chest lifts"));
        const sheet = app.sheet(TITLE);
        await expect(sheet).toBeVisible();
        await expectAccess(app.page, "Repeated lifts");
        await builder.tap(sheet.getByRole("button", { name: /^Cable Fly/ }));
        await expect(app.sheet("Use Cable Fly")).toBeVisible();
        await expectAccess(app.page, "Which lift to replace");
      });
  });
