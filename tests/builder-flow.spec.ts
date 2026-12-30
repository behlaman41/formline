// A blank week built by following the one way on from each day. Finishing is
// an offer: the numbers and Save work without it, and only Save makes a plan.
import type { Page } from "@playwright/test";
import {
  BuilderScreen,
  LOWER,
  UPPER,
  doubleTap,
  liftsOf,
  settled,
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
    await expect(builder.save).toBeHidden();
    await expect(builder.week).toBeVisible();
    await page.goBack();
    await expect(app.button("Resume split · 2 of 2 days")).toBeVisible();
    await expect(app.button(/^Start Day/)).toHaveCount(0);
  });

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test(`a slow double tap on Finish saves nothing, and Save plan then answers at once, at ${viewport.width} px`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    const builder = new BuilderScreen(app);
    await page.clock.install();
    await app.open();
    await builder.open(2);
    await fill(builder, [BENCH]);
    await builder.goOn("Finish and go to Day 2");
    await fill(builder, [SQUAT]);
    const last = app.button("Finish & review week");
    for (const apart of [320, 460]) {
      await doubleTap(page, last, builder.save, apart);
      // It was on Save plan, or this would prove nothing.
      expect(test.info().annotations.at(-1)?.description).toBe("Save plan");
      await expect(builder.save).toBeVisible();
      await expect(page).toHaveURL(/#\/build$/);
      await builder.tap(builder.weekDay("Day 2"));
      // It is done by now, and has to be finished again.
      if (apart === 320) {
        await (
          await builder.edit(SQUAT)
        )
          .getByRole("button", { name: "More sets" })
          .tap();
        await app.button("Done").tap();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
    }
    await builder.kept();
  });

test("a second tap half a second after Finish saves the plan", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await page.clock.install();
  await app.open();
  await builder.open(2);
  await fill(builder, [BENCH]);
  await builder.goOn("Finish and go to Day 2");
  await fill(builder, [SQUAT]);
  await doubleTap(page, app.button("Finish & review week"), builder.save, 560);
  await expect(app.button("Start Day 1")).toBeVisible();
});

/** Every size the way on has to be read at, the smallest with large text last. */
const SIZES = [
  { width: 390, height: 844, text: "100%" },
  { width: 320, height: 568, text: "100%" },
  { width: 320, height: 568, text: "200%" },
];
const enlarge = (page: Page, text: string) =>
  page.evaluate(
    (text) => (document.documentElement.style.fontSize = text),
    text,
  );

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test(`a double tap on Finish does not finish the next day, which has lifts, at ${viewport.width} px`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    const builder = new BuilderScreen(app);
    await page.clock.install();
    await app.open();
    await builder.open(2);
    await builder.tap(builder.day(2));
    await builder.pick([SQUAT]);
    await builder.tap(builder.day(1));
    await fill(builder, [BENCH]);

    const last = app.button("Finish & review week");
    await doubleTap(page, app.button("Finish and go to Day 2"), last);
    // The second touch was on the Finish of Day 2, or this would prove nothing.
    expect(
      test.info().annotations.findLast(({ type }) => type === "second tap over")
        ?.description,
    ).toMatch(/finish/i);
    await expect(builder.day(2)).toHaveAccessibleName(/, selected$/);
    await builder.expectLifts([SQUAT]);
    await expect(last).toBeVisible();
    await expect(builder.day(1)).toHaveAccessibleDescription("Done");
    await expect(builder.day(2)).toHaveAccessibleDescription("Started");
    await builder.kept();
    await app.reload();
    await expect(builder.day(2)).toHaveAccessibleName(/, selected$/);
    await expect(builder.day(2)).toHaveAccessibleDescription("Started");

    // A touch of its own does finish it.
    await builder.goOn("Finish & review week");
    await expect(builder.weekDay("Day 2")).toHaveText(/min\s*Done$/);
  });

for (const { text, ...viewport } of SIZES)
  test.describe(`${viewport.width} px at ${text} text`, () => {
    test.use({ viewport });

    test("a day with a lift nobody matched asks for that lift, not to be finished", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await enlarge(page, text);
      await builder.open(2);
      await builder.pick([BENCH]);
      await builder.find("open my arms");
      await builder.tap(app.button(/^Keep ‘Open my arms’ in draft/));
      await builder.search.press("Enter");
      await builder.goOn("Review day");
      await builder.expectLifts([BENCH, "Open my arms"]);

      const choose = app.button("Choose a lift for Open my arms");
      const finish = app.button(/^(Finish|Go to|Review week)/);
      await expect(choose).toBeInViewport({ ratio: 1 });
      await expect(choose).toHaveText("Choose a lift");
      await expect(finish).toHaveCount(0);
      await expectAccess(page, `Day with an unmatched lift at ${text}`);

      // Leaving the sheet answers nothing.
      const sheet = app.sheet("Open my arms");
      await builder.tap(choose);
      await expect(sheet).toBeVisible();
      await expectAccess(page, `Choose a lift at ${text}`);
      await builder.tap(
        sheet.getByRole("button", { name: "Close", exact: true }),
      );
      await expect(sheet).toHaveCount(0);
      await expect(choose).toBeFocused();
      await expect(finish).toHaveCount(0);

      await builder.tap(choose);
      await sheet
        .getByRole("searchbox", { name: "Search the library" })
        .fill("face the pad and open my arms");
      await builder.tap(
        sheet.getByRole("button", { name: /^Reverse Pec Deck/ }),
      );
      await expect(sheet).toHaveCount(0);
      await builder.expectLifts([BENCH, "Reverse Pec Deck"]);
      await expect(choose).toHaveCount(0);
      await builder.goOn("Finish and go to Day 2");
      await expect(builder.day(1)).toHaveAccessibleDescription("Done");
    });

    test("the way on shows the words it is announced with", async ({ app }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      await enlarge(page, text);
      await builder.open(2);
      /** Only what is drawn: `innerText` leaves out what a style hides. */
      const says = async (words: string) => {
        const button = app.button(words);
        await expect(button).toBeInViewport({ ratio: 1 });
        await expect
          .soft(button)
          .toHaveText(new RegExp(`^\\s*${words}\\s*$`, "i"), {
            useInnerText: true,
          });
        await expectAccess(page, `${words} at ${text}`);
      };
      await fill(builder, [BENCH]);
      await says("Finish and go to Day 2");
      await builder.goOn("Finish and go to Day 2");
      await builder.tap(builder.day(1));
      await builder.goOn("Review day");
      await says("Go to Day 2");
      await builder.goOn("Go to Day 2");

      // The last one that is open still has to be finished, and says so.
      await fill(builder, [SQUAT]);
      await says("Finish & review week");
      await builder.goOn("Finish & review week");
      await builder.tap(builder.weekDay("Day 2"));
      await says("Review week");
    });
  });

test("the suggested order is not told of again once a lift was added since", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  // The change stays recent, however slow the machine. Timers run as always.
  await page.clock.setFixedTime(Date.now());
  await app.open();
  await builder.open(2);
  await fill(builder, ["Triceps Pushdown", BENCH]);
  await builder.tap(app.button("See suggested order"));
  await builder.tap(
    app
      .sheet("Suggested order")
      .getByRole("button", { name: "Use this order", exact: true }),
  );
  await builder.expectLifts([BENCH, "Triceps Pushdown"]);
  const said = page.getByText("Uses the suggested order");
  const undo = app.button("Undo");
  await expect(said).toBeVisible();
  await expect(undo).toBeVisible();

  // Another day alone does not end it.
  await builder.tap(builder.day(2));
  await expect(said).toHaveCount(0);
  await builder.tap(builder.day(1));
  await expect(said).toBeVisible();
  await expect(undo).toBeVisible();

  // A lift added on another screen does, and Day 2 opens before Day 1 again.
  await builder.tap(builder.toLifts);
  await builder.pick([ROW]);
  await builder.tap(builder.day(2));
  await builder.pick([SQUAT]);
  await builder.goOn("Review day");
  await builder.expectLifts([SQUAT]);
  // In no frame, not only not at the end.
  const watch = await page.evaluateHandle(() => {
    let seen = false;
    let on = true;
    const look = () => {
      if (!on) return;
      seen ||= document.body.innerText.includes("Uses the suggested order");
      requestAnimationFrame(look);
    };
    look();
    return { stop: () => ((on = false), seen) };
  });
  await builder.tap(builder.day(1));
  await builder.expectLifts([BENCH, "Triceps Pushdown", ROW]);
  await settled(page);
  expect(await watch.evaluate((watch) => watch.stop())).toBe(false);
  await expect(said).toHaveCount(0);
  await expect(undo).toHaveCount(0);
});

test("with large text on the smallest phone the next day opens from the very top", async ({
  app,
}) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  const builder = new BuilderScreen(app);
  await app.open();
  await enlarge(page, "200%");
  await builder.open(3);
  await builder.tap(builder.day(2));
  await builder.pick([SQUAT]);
  await builder.tap(builder.day(1));
  await fill(builder, [BENCH]);

  const screen = page.locator("main.sb");
  /** The header has left, as it has for a thumb that was on the lifts. */
  const scrollDown = async () => {
    await screen.evaluate((node) => (node.scrollTop = node.scrollHeight));
    await settled(page);
    expect(
      await screen.evaluate((node) => node.scrollTop),
      "the header can leave",
    ).toBeGreaterThan(0);
  };
  const expectTop = async (n: number) => {
    await expect(builder.day(n)).toHaveAccessibleName(/, selected$/);
    await settled(page);
    const where = `Day ${n}`;
    expect.soft(await screen.evaluate((node) => node.scrollTop), where).toBe(0);
    await expect.soft(app.heading(where)).toBeInViewport({ ratio: 1 });
    // The words themselves. Their box also has room for a dot, which is clipped,
    // and only Chrome counts that as out of view.
    await expect(builder.draftSaved).toBeVisible();
    const words = await builder.draftSaved.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const { top, bottom, left, right } = range.getBoundingClientRect();
      return {
        top,
        left,
        below: innerHeight - bottom,
        after: innerWidth - right,
      };
    });
    for (const [side, room] of Object.entries(words))
      expect
        .soft(room, `${where}: "Draft saved", ${side}`)
        .toBeGreaterThanOrEqual(0);
  };

  // To a day with lifts, and to one without.
  await scrollDown();
  await builder.goOn("Finish and go to Day 2");
  await builder.expectLifts([SQUAT]);
  await expectTop(2);
  await scrollDown();
  await builder.goOn("Finish and go to Day 3");
  await expect(builder.toDay).toHaveText("See day");
  await expectTop(3);

  // The same empty day by way of Week.
  await scrollDown();
  await builder.tap(builder.week);
  await expect(builder.save).toBeVisible();
  await builder.tap(builder.weekDay("Day 3"));
  await expect(builder.toDay).toHaveText("See day");
  await expectTop(3);
});
