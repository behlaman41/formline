// What a review of the builder found on its sheets: ways back, what stops a
// save, names, and a second window that changes the split under an open sheet.
import type { BrowserContext, Page } from "@playwright/test";
import { muscles, type Profile } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import { App } from "./support/app";
import { BuilderScreen } from "./support/builder";
import { expectReadable } from "./support/builder-access";
import { expect, test } from "./support/test";

type Days = Record<string, [id: string, sets: number][]>;

/** A copy of this week in the builder, on its Week screen. */
async function weekOf(
  app: App,
  days: Days,
  profile: Partial<Profile> = {},
): Promise<BuilderScreen> {
  const plan = handPlan(days, profile);
  Object.assign(plan.profile, profile);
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
  await builder.kept();
  return builder;
}
/** The same draft in a second window. */
async function second(context: BrowserContext, app: App) {
  const other = new BuilderScreen(new App(await context.newPage(), app.url));
  await other.page.goto(`${app.url}#/build`);
  return other;
}
const dialogs = (page: Page) => page.getByRole("dialog");
/**
 * The places that Week, whose Back leads to a day, and open sheets have in the browser's history. They follow the
 * screen within a frame. A test that goes back sooner than any hand can would
 * only take back the place of a sheet that has just closed.
 */
const placed = (page: Page, layers: number) =>
  expect
    .poll(() => page.evaluate(() => history.state?.formline?.layer))
    .toBe(layers);
const toDay = (app: App) => app.button(/^(Back to )?Day \d$/);
/** Keeps a name that no library lift has, on this day. */
async function keepUnknown(builder: BuilderScreen, day: string, name: string) {
  const { app } = builder;
  await builder.tap(builder.weekDay(day));
  await builder.tap(builder.toLifts);
  await builder.find(name);
  await builder.tap(app.button(new RegExp(`^Keep ‘${name}’ in draft`)));
  await builder.tap(app.button("Close search"));
  await builder.tap(builder.week);
  await expect(builder.save).toBeVisible();
}

test.describe("a lift opened from Worth checking", () => {
  for (const [kind, action, title] of [
    ["a lift", "Adjust this lift: Day A", "Back Squat"],
    ["a lift without a match", "Choose a lift: Day B", "Zercher sled"],
  ] as const)
    test(`${kind} leads back to the list, and Close leaves both`, async ({
      app,
    }) => {
      const { page } = app;
      const builder = await weekOf(app, {
        A: [["back-squat", 8]],
        B: [["leg-press", 3]],
      });
      await keepUnknown(builder, "Day B", "Zercher sled");
      const more = app.button(/more to check$/);
      const list = app.sheet("Worth checking");
      const lift = page.getByRole("dialog", { name: title, exact: true });
      const open = async () => {
        await builder.tap(list.getByRole("button", { name: action }));
        await expect(lift).toBeVisible();
        await expect(dialogs(page)).toHaveCount(1);
      };
      const listed = async () => {
        await expect(list).toBeVisible();
        await expect(lift).toHaveCount(0);
        await expect(list.getByRole("heading", { level: 2 })).toBeFocused();
      };

      await builder.tap(more);
      await open();
      await builder.tap(
        lift.getByRole("button", { name: "Back", exact: true }),
      );
      await listed();
      await open();
      await placed(page, 3);
      await page.goBack();
      await listed();
      await open();
      await page.keyboard.press("Escape");
      await listed();

      // Close leaves the list as well, for the control that opened it.
      await open();
      await builder.tap(
        lift.getByRole("button", { name: "Close", exact: true }),
      );
      await expect(dialogs(page)).toHaveCount(0);
      await expect(more).toBeFocused();
      await expect(builder.save).toBeVisible();
      // No step of a sheet is left, so Back leads to a day and then out.
      await builder.kept();
      await placed(page, 1);
      await page.goBack();
      await expect(builder.save).toBeHidden();
      await expect(builder.week).toBeVisible();
      await placed(page, 0);
      await page.goBack();
      await expect(page).toHaveURL(/#\/new$/);
      await expect(app.setup.asksAgain).toBeVisible();
    });
});

test.describe("Save plan while the draft cannot be stored", () => {
  for (const { width, height, text } of [
    { width: 390, height: 844, text: "100%" },
    { width: 320, height: 568, text: "200%" },
  ])
    test(`says what is missing and leads there, at ${width} px and ${text} text`, async ({
      app,
    }) => {
      const { page } = app;
      await page.setViewportSize({ width, height });
      const builder = await weekOf(app, {
        A: [["back-squat", 3]],
        B: [["leg-press", 3]],
      });
      await builder.tap(app.button("Add day"));
      await keepUnknown(builder, "Day A", "Zercher sled");
      await page.evaluate(
        (text) => (document.documentElement.style.fontSize = text),
        text,
      );
      const storage = await builder.breaks("draft");
      await builder.tap(app.button("Rename split"));
      const name = app.sheet("Name your split");
      await name.getByRole("textbox").fill("Mine");
      await builder.tap(name.getByRole("button", { name: "Done" }));
      const retry = builder.unsaved.getByRole("button", { name: "Try again" });
      /** The warning stays, with its way out, and there is a week to see. */
      const warned = async () => {
        await expect(dialogs(page)).toHaveCount(0);
        await expect(builder.unsaved).toBeVisible();
        await expect(retry).toBeInViewport({ ratio: 1 });
        await expect(builder.save).toBeInViewport({ ratio: 1 });
        const pane = (await page.locator("[data-pane]").boundingBox())!;
        expect(pane.height).toBeGreaterThanOrEqual(96);
      };
      await warned();

      const stop = app.sheet("Your split isn’t ready");
      const choose = stop.getByRole("button", { name: "Choose a lift" });
      const cancel = stop.getByRole("button", { name: "Cancel" });
      const said = async (what: string) => {
        await builder.tap(builder.save);
        await expect(stop).toBeVisible();
        const words = stop.getByText(what);
        await expect(words).toBeVisible();
        await words.scrollIntoViewIfNeeded();
        await expect(words).toBeInViewport({ ratio: 1 });
      };
      await said("Choose a library lift for Zercher sled, or remove it.");
      await expect(choose).toBeInViewport({ ratio: 1 });
      await expect(cancel).toBeInViewport({ ratio: 1 });
      await builder.tap(cancel);
      await warned();
      await expect(builder.save).toBeFocused();

      // Straight to the lift, which can go.
      await said("Choose a library lift for Zercher sled, or remove it.");
      await builder.tap(choose);
      const lift = app.sheet("Zercher sled");
      await expect(lift).toBeVisible();
      await builder.tap(lift.getByRole("button", { name: /^Remove from/ }));
      await warned();

      // Then to the day that is still empty.
      await said("Add a lift to Day 3, or remove the day.");
      await builder.tap(stop.getByRole("button", { name: "Add lifts" }));
      await expect(app.heading("Day 3")).toBeVisible();
      await builder.pick(["Barbell Bench Press"]);
      await builder.tap(builder.week);

      // Nothing was saved by itself, and Try again stores all of it.
      await warned();
      await storage.mend();
      await builder.tap(retry);
      await builder.kept();
      await app.reload();
      await expect(app.heading("Mine")).toBeVisible();
      await builder.tap(builder.save);
      await expect(app.sheet("Replace your plan?")).toBeVisible();
    });
});

test("a typed day number is there again when the name is opened", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(3);
  const sheet = app.sheet("Name this day");
  const field = sheet.getByRole("textbox", { name: "Or your own name" });
  // A number that only counts the days is no name yet.
  await builder.tap(app.button("Rename Day 1"));
  await expect(field).toHaveValue("");
  await field.fill("Day 5");
  await builder.tap(sheet.getByRole("button", { name: "Save name" }));
  await expect(app.heading("Day 5")).toBeVisible();
  for (const reloads of [false, true]) {
    if (reloads) await app.reload();
    await builder.tap(app.button("Rename Day 5"));
    await expect(field).toHaveValue("Day 5");
    await builder.tap(
      sheet.getByRole("button", { name: "Close", exact: true }),
    );
    await expect(sheet).toHaveCount(0);
  }
  await builder.tap(builder.day(2));
  await builder.tap(app.button("Rename Day 2"));
  await expect(field).toHaveValue("");
});

test("the order of a day closes when another window removes the day", async ({
  app,
  context,
}) => {
  const { page } = app;
  const builder = await weekOf(app, {
    A: [
      ["triceps-pushdown", 3],
      ["barbell-bench-press", 3],
    ],
    B: [["back-squat", 3]],
    C: [["seated-cable-row", 3]],
  });
  const other = await second(context, app);
  await expect(other.save).toBeVisible();
  await page.bringToFront();
  await builder.tap(app.button("See suggested order"));
  const order = app.sheet("Order for Day A");
  await expect(order).toBeVisible();

  await other.page.bringToFront();
  await other.tap(other.app.button("Reorder or remove"));
  await other.tap(other.app.button("Remove Day A"));
  await other.kept();
  await page.bringToFront();
  await expect(builder.weekDay("Day A")).toHaveCount(0);
  await expect(dialogs(page)).toHaveCount(0);
  await expect(builder.save).toBeVisible();

  // The day comes back there, and its sheet does not come back here.
  await other.page.bringToFront();
  await other.tap(other.app.button("Undo"));
  await other.kept();
  await page.bringToFront();
  await expect(builder.weekDay("Day A")).toBeVisible();
  await expect(dialogs(page)).toHaveCount(0);
  await builder.tap(app.button("See suggested order"));
  await expect(order).toBeVisible();
});

test("a sheet does not wait behind Week when another window goes there", async ({
  app,
  context,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  await builder.pick(["Barbell Bench Press"]);
  await builder.kept();
  const other = await second(context, app);
  await expect(other.week).toBeVisible();
  for (const [open, title] of [
    [app.button("Day options"), "Day options"],
    [app.button("Rename Day 1"), "Name this day"],
  ] as const) {
    await page.bringToFront();
    await builder.tap(open);
    await expect(app.sheet(title)).toBeVisible();

    await other.page.bringToFront();
    await other.tap(other.week);
    await expect(other.save).toBeVisible();
    await other.kept();
    await page.bringToFront();
    await expect(builder.save).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);

    await builder.tap(toDay(app));
    await expect(app.heading("Day 1")).toBeVisible();
    // Two frames, in which it would have been drawn.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    await expect(dialogs(page)).toHaveCount(0);
    await expect(app.heading("Day 1")).toBeFocused();
    await builder.kept();
    await expect(other.week).toBeVisible();
  }
  // Nor is a step of it left in the history.
  await page.goBack();
  await expect(app.button("Resume split · 1 of 2 days")).toBeVisible();
});

for (const width of [320, 390])
  test(`the question whose training it is grows with the text at ${width} px`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const builder = new BuilderScreen(app);
    await app.open();
    await app.chooseBackup({
      name: "plan.json",
      content: exportData(
        fresh(
          handPlan({ A: [["leg-press", 2]], B: [["seated-cable-row", 2]] }),
          1000,
        ),
      ),
    });
    await expect(app.button("Start Day A")).toBeVisible();
    // Bob signed in beside training that nobody has said is his.
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const bob = {
            id: "bob",
            displayName: "Bob",
            isAdmin: false,
            createdAt: "",
          };
          const open = indexedDB.open("formline");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction("snapshots", "readwrite");
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error);
            tx.objectStore("snapshots").put(
              {
                accountId: "bob",
                unclaimed: true,
                signedIn: bob,
                paused: { kind: "claim", account: bob },
              },
              "sync",
            );
            open.result.close();
          };
        }),
    );
    await app.reload();
    const asked = app.sheet("Is this training yours?");
    await builder.tap(asked.getByRole("button", { name: "Decide later" }));
    await builder.askForPlan();
    await builder.tap(builder.start);
    const why = app.sheet("Whose training is this?");
    await expect(why).toBeVisible();

    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    const answer = why.getByRole("button", { name: "Answer now" });
    const cancel = why.getByRole("button", { name: "Cancel" });
    await expect(answer).toBeInViewport({ ratio: 1 });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    // At least a line of the reason shows, and the rest can be scrolled to.
    const body = why.getByText("This device had training on it");
    const seen = await body.evaluate((node) => {
      const pane = node.closest(".ui-panel-body")!;
      const line = parseFloat(getComputedStyle(node).lineHeight);
      pane.scrollTop = pane.scrollHeight;
      const [words, box] = [node, pane].map((x) => x.getBoundingClientRect());
      return {
        lines: Math.floor(pane.clientHeight / line),
        cut: Math.max(0, Math.round(words.bottom - box.bottom)),
      };
    });
    expect(seen.lines).toBeGreaterThanOrEqual(2);
    expect(seen.cut).toBe(0);
    await builder.tap(cancel);
    await expect(dialogs(page)).toHaveCount(0);
    await builder.tap(builder.start);
    await builder.tap(answer);
    await expect(asked).toBeVisible();
  });

test.describe("a sheet that is named after something long, with large text", () => {
  test.use({ viewport: { width: 320, height: 568 } });
  /** With "Day " before it, the widest name of a day. */
  const WIDE = "W".repeat(36);
  const enlarge = (page: Page) =>
    page.evaluate(() => (document.documentElement.style.fontSize = "200%"));

  test("the order of a day can be read and used", async ({ app }) => {
    const { page } = app;
    const builder = await weekOf(app, {
      [WIDE]: [
        ["triceps-pushdown", 3],
        ["barbell-bench-press", 3],
      ],
      B: [["back-squat", 3]],
      C: [["seated-cable-row", 3]],
    });
    await enlarge(page);
    const see = app.button("See suggested order");
    await builder.tap(see);
    const title = `Order for Day ${WIDE}`;
    const order = page.getByRole("dialog", { name: title, exact: true });
    await expectReadable(order, title);
    await page.goBack();
    await expect(order).toHaveCount(0);
    await expect(see).toBeFocused();
    await builder.tap(see);
    await builder.tap(order.getByRole("button", { name: "Use this order" }));
    await expect(order).toHaveCount(0);
    await expect(see).toHaveCount(0);
    await expect(app.page.getByText("Uses the suggested order")).toBeVisible();
  });

  test("a lift without a match can be read and removed", async ({ app }) => {
    const { page } = app;
    const builder = await weekOf(app, {
      [WIDE]: [["back-squat", 3]],
      B: [["leg-press", 3]],
    });
    // As long as Search takes.
    const name = "Wide Machine ".repeat(5).slice(0, 60).trim();
    await keepUnknown(builder, `Day ${WIDE}`, name);
    await enlarge(page);
    await builder.tap(app.button("Choose a lift"));
    const lift = page.getByRole("dialog", { name, exact: true });
    // Its answer names the day in full, which leaves three lines beside it.
    await expectReadable(lift, name, 3 * 46);
    await builder.tap(lift.getByRole("button", { name: /^Remove from/ }));
    await expect(lift).toHaveCount(0);
    await expect(app.button("Choose a lift")).toHaveCount(0);
  });

  test("every focus without direct work can be read and answered", async ({
    app,
  }) => {
    const { page } = app;
    const builder = await weekOf(
      app,
      { A: [["leg-extension", 3]], B: [["leg-press", 3]] },
      {
        goal: "specialize",
        priorities: Object.fromEntries(
          muscles.map((muscle) => [muscle, "emphasize"]),
        ) as Profile["priorities"],
      },
    );
    await enlarge(page);
    await builder.tap(builder.save);
    const gap = page.getByRole("dialog", { name: /^Save without direct / });
    const title = await gap.getByRole("heading", { level: 2 }).innerText();
    expect(title).toMatch(/chest.*, .* and /);
    await expectReadable(gap, title);
    await page.keyboard.press("Escape");
    await expect(gap).toHaveCount(0);
    await expect(builder.save).toBeFocused();
    await builder.tap(builder.save);
    await builder.tap(gap.getByRole("button", { name: "Save without" }));
    await expect(app.sheet("Replace your plan?")).toBeVisible();
  });
});

test("a comparison of repeated lifts closes when another window ends the repeat", async ({
  app,
  context,
}) => {
  const { page } = app;
  const builder = await weekOf(
    app,
    {
      A: [
        ["barbell-bench-press", 3],
        ["incline-dumbbell-press", 3],
        ["machine-chest-press", 2],
      ],
      B: [["back-squat", 3]],
      C: [["seated-cable-row", 3]],
    },
    // Only the chest is asked for, so no gap is worth more than the repeat.
    {
      priorities: Object.fromEntries(
        muscles.map((muscle) => [muscle, muscle === "chest" ? "grow" : "off"]),
      ) as Profile["priorities"],
    },
  );
  const other = await second(context, app);
  await expect(other.save).toBeVisible();
  await page.bringToFront();
  const look = app.button("See other chest lifts");
  const sheet = app.sheet("Three chest presses");
  await builder.tap(look);
  await expect(sheet).toBeVisible();

  await other.page.bringToFront();
  await other.tap(other.app.button("Reorder or remove"));
  await other.tap(other.app.button("Remove Day A"));
  await other.kept();
  await page.bringToFront();
  await expect(builder.weekDay("Day A")).toHaveCount(0);
  await expect(dialogs(page)).toHaveCount(0);
  await expect(builder.save).toBeVisible();

  // The very same repeat comes back there, and its sheet does not open here.
  await other.page.bringToFront();
  await other.tap(other.app.button("Undo"));
  await other.kept();
  await page.bringToFront();
  await expect(builder.weekDay("Day A")).toBeVisible();
  await expect(look).toBeVisible();
  await expect(dialogs(page)).toHaveCount(0);
  await builder.tap(look);
  await expect(sheet).toBeVisible();
});

test("settings opened from Worth checking lead back to the list", async ({
  app,
}) => {
  const { page } = app;
  const builder = await weekOf(app, {
    A: [["back-squat", 8]],
    B: [["leg-press", 3]],
  });
  const more = app.button(/more to check$/);
  const list = app.sheet("Worth checking");
  const settings = app.sheet("Training settings");
  const back = settings.getByRole("button", { name: "Back", exact: true });
  const close = settings.getByRole("button", { name: "Close", exact: true });
  const open = async () => {
    await builder.tap(
      list.getByRole("button", { name: "Choose weekdays: Rest days" }),
    );
    await expect(settings).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
  };
  const listed = async () => {
    await expect(list).toBeVisible();
    await expect(settings).toHaveCount(0);
    await expect(list.getByRole("heading", { level: 2 })).toBeFocused();
  };

  await builder.tap(more);
  await open();
  await builder.tap(back);
  await listed();
  await open();
  await page.goBack();
  await listed();
  await open();
  await page.keyboard.press("Escape");
  await listed();

  // A step further in, each Back is one step.
  await open();
  await builder.tap(settings.getByRole("button", { name: /^Lifts to avoid/ }));
  await expect(app.sheet("Lifts to avoid")).toBeVisible();
  await page.goBack();
  await expect(settings).toBeVisible();
  await page.goBack();
  await listed();

  // Close leaves the list as well, for the control that opened it.
  await open();
  await builder.tap(close);
  await expect(dialogs(page)).toHaveCount(0);
  await expect(more).toBeFocused();

  // From Week itself there is no list to go back to.
  const row = app.button(/^Training settings/);
  await builder.tap(row);
  await expect(settings).toBeVisible();
  await expect(back).toHaveCount(0);
  await page.goBack();
  await expect(dialogs(page)).toHaveCount(0);
  await expect(row).toBeFocused();
  await builder.kept();
  await page.goBack();
  await expect(builder.week).toBeVisible();
  await page.goBack();
  await expect(app.setup.asksAgain).toBeVisible();
});
