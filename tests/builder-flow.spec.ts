// A blank week built by following the one way on from each day. Finishing is
// an offer: the numbers and Save work without it, and only Save makes a plan.
import {
  BuilderScreen,
  LOWER,
  UPPER,
  doubleTap,
  liftsOf,
} from "./support/builder";
import { expectAccess } from "./support/builder-access";
import { expect, test } from "./support/test";

const [BENCH, ROW] = UPPER;
const [SQUAT, RDL] = LOWER;

/** Lifts of a day that nobody looked for anything on yet. */
async function expectFreshPicker(
  builder: BuilderScreen,
  n: number,
  of: number,
) {
  const { app, page } = builder;
  await expect(builder.day(n)).toHaveAccessibleName(
    `Day ${n}, empty, selected`,
  );
  await expect(page.getByText(`Day ${n} of ${of}`)).toBeVisible();
  await expect(app.button("See day")).toBeInViewport({ ratio: 1 });
  await expect(builder.filter("Browse").getByRole("radio")).toBeChecked();
  await expect(builder.search).toBeHidden();
  const lifts = page.locator("[data-pane] button[data-item]");
  await expect(lifts.first()).toBeInViewport({ ratio: 1 });
  await expect(lifts.and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
  // No day's shortlist is left open for this one.
  const shapes = page.getByRole("group", { name: /^Name .*, optional$/ });
  await expect(shapes).toBeInViewport({ ratio: 1 });
  await expect(shapes.locator('[aria-pressed="true"]')).toHaveCount(0);
  expect(
    await page.locator("[data-pane]").evaluate((node) => node.scrollTop),
  ).toBe(0);
}

/** Picks lifts and looks at the day they make. */
async function fill(builder: BuilderScreen, lifts: string[]) {
  await builder.pick(lifts);
  await builder.goOn("Review day");
  await builder.expectLifts(lifts);
}

test.describe("at 320 × 568", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("each finished day leads to the next one without lifts, also a skipped one, and then to Week", async ({
    app,
  }) => {
    const { page } = app;
    const builder = new BuilderScreen(app);
    await app.open();
    await builder.open(3);
    await expectFreshPicker(builder, 1, 3);

    // From the end of a shortlist and from a search, to a list at its top.
    await builder.shape("Upper");
    await builder.pick([BENCH]);
    await builder.find("cable row");
    await builder.pick([ROW]);
    await builder.search.press("Enter");
    await builder.goOn("Review day");
    await builder.expectLifts([BENCH, ROW]);
    await expect(builder.toLifts).toBeInViewport({ ratio: 1 });
    await expect(builder.draftSaved).toBeVisible();
    await expectAccess(page, "Day that can be finished");
    await builder.goOn("Finish and go to Day 2");
    await expectFreshPicker(builder, 2, 3);
    await expectAccess(page, "Lifts of the next day");

    // Day 2 waits. After the last day the way on leads back to it.
    await builder.tap(builder.day(3));
    await fill(builder, [SQUAT]);
    await builder.goOn("Finish and go to Day 2");
    await expectFreshPicker(builder, 2, 3);
    await builder.kept();
    await app.reload();
    await expectFreshPicker(builder, 2, 3);

    // What was finished stays so, and Week opens an empty day on its lifts.
    // Another day keeps the lifts open, so the way on is a review away.
    await builder.tap(builder.day(1));
    await builder.goOn("Review day");
    await expect(app.button("Go to Day 2")).toBeVisible();
    await builder.tap(builder.week);
    await expect(builder.draftSaved).toBeVisible();
    // How far a day is stands apart from how long it takes.
    for (const [name, says] of [
      ["Upper", /6 sets\s*~\d+ min\s*Done$/],
      ["Day 2", /Day 2\s*Add lifts$/],
      ["Day 3", /3 sets\s*~\d+ min\s*Done$/],
    ] as const)
      await expect(builder.weekDay(name)).toHaveText(says);
    await expectAccess(page, "Week with a day to fill");
    await builder.tap(builder.weekDay("Day 2"));
    await expectFreshPicker(builder, 2, 3);

    await fill(builder, [RDL]);
    await builder.goOn("Finish & review week");
    await expect(builder.save).toBeInViewport({ ratio: 1 });
    await builder.tap(builder.weekDay("Day 3"));
    await builder.goOn("Review week");
    await builder.kept();
    await app.reload();
    await builder.tap(builder.save);
    await expect(app.button("Start Upper")).toBeVisible();
    const state = await builder.saved();
    expect(liftsOf(state.plan)).toEqual([
      [
        "Upper",
        [
          ["barbell-bench-press", 3],
          ["seated-cable-row", 3],
        ],
      ],
      ["Day 2", [["romanian-deadlift", 3]]],
      ["Day 3", [["back-squat", 3]]],
    ]);
  });

  test("an edit opens a finished day again, and its Undo finishes it", async ({
    app,
  }) => {
    const builder = new BuilderScreen(app);
    await app.open();
    await builder.open(2);
    await fill(builder, [BENCH]);
    await builder.goOn("Finish and go to Day 2");
    await fill(builder, [SQUAT]);
    await builder.goOn("Finish & review week");
    await builder.tap(builder.weekDay("Day 1"));
    const done = app.button("Review week");
    const open = app.button("Finish & review week");
    await expect(done).toBeVisible();

    await builder.addSet(BENCH);
    await expect(open).toBeVisible();
    await expect(done).toHaveCount(0);
    await builder.tap(app.button("Undo"));
    await expect(builder.row(BENCH)).toContainText("3 × 6–10");
    await expect(done).toBeVisible();
    await expect(open).toHaveCount(0);
    await builder.addSet(BENCH);
    await builder.kept();
    await app.reload();
    await builder.tap(builder.week);
    await expect(builder.weekDay("Day 1")).toHaveText(
      /4 sets\s*~\d+ min\s*Changed$/,
    );
    await expect(builder.weekDay("Day 2")).toHaveText(/min\s*Done$/);
    await builder.tap(builder.weekDay("Day 1"));
    await builder.goOn("Finish & review week");
    await expect(builder.save).toBeVisible();
  });

  test("a draft that is not stored is never said to be saved", async ({
    app,
  }) => {
    const builder = new BuilderScreen(app);
    await app.open();
    await builder.open(2);
    await builder.kept();
    const storage = await builder.breaks("draft");
    const unsaved = async () => {
      await expect(builder.unsaved).toBeVisible();
      await expect(builder.draftSaved).toHaveCount(0);
    };
    await builder.pick([BENCH]);
    await unsaved();
    await builder.goOn("Review day");
    await unsaved();
    await builder.goOn("Finish and go to Day 2");
    await unsaved();
    await builder.pick([SQUAT]);
    await builder.tap(builder.week);
    await unsaved();

    await storage.mend();
    await builder.tap(
      builder.unsaved.getByRole("button", { name: "Try again" }),
    );
    await builder.kept();
    await expect(builder.draftSaved).toBeVisible();
    await app.reload();
    await expect(builder.draftSaved).toBeVisible();

    // Day 2 was never finished, which Save does not ask for or write down.
    await expect(builder.weekDay("Day 2")).toHaveText(/min\s*Started$/);
    await builder.tap(builder.save);
    await expect(app.button("Start Day 1")).toBeVisible();
    const state = await builder.saved();
    expect(liftsOf(state.plan)).toEqual([
      ["Day 1", [["barbell-bench-press", 3]]],
      ["Day 2", [["back-squat", 3]]],
    ]);
    expect(state).not.toHaveProperty("done");
    expect(state.plan).not.toHaveProperty("done");
  });
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test(`a double tap on Finish picks nothing and saves nothing at ${viewport.width} px`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    const builder = new BuilderScreen(app);
    await page.clock.install();
    await app.open();
    await builder.open(2);
    await fill(builder, [BENCH]);
    await doubleTap(
      page,
      app.button("Finish and go to Day 2"),
      app.button("See day"),
    );
    await expectFreshPicker(builder, 2, 2);

    await fill(builder, [SQUAT]);
    await doubleTap(page, app.button("Finish & review week"), builder.save);
    await expect(builder.save).toBeVisible();
    await expect(page).toHaveURL(/#\/build$/);
    await builder.kept();
    await app.reload();
    await expect(builder.save).toBeVisible();
    // No plan was made: the way in still offers the split.
    await page.goBack();
    await expect(app.button("Resume split · 2 of 2 days")).toBeVisible();
    await expect(app.button(/^Start Day/)).toHaveCount(0);
  });
