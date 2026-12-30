import type { Locator, Page } from "@playwright/test";
import type { Plan, State } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import { expect, test } from "./support/test";

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];

/** Notes the place of every lift on screen in each frame until it is stopped. */
async function watchRows(page: Page) {
  const stop = await page.evaluateHandle(() => {
    const first = new Map<Element, number>();
    let drift = 0;
    let frames = 0;
    let running = true;
    const look = () => {
      if (!running) return;
      frames++;
      for (const row of document.querySelectorAll("main [data-item]")) {
        const { y } = row.getBoundingClientRect();
        if (!first.has(row)) first.set(row, y);
        drift = Math.max(drift, Math.abs(y - first.get(row)!));
      }
      requestAnimationFrame(look);
    };
    look();
    return () => {
      running = false;
      return { drift, frames, rows: first.size };
    };
  });
  return () => stop.evaluate((stop) => stop());
}

/** What the page itself was told, whatever the options say. */
const lessMotion = (page: Page) =>
  page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);

/** Nothing runs off the side, and no text is cut from a control. */
async function expectFits(page: Page) {
  const wide = await page.evaluate(() => {
    const { scrollWidth } = document.documentElement;
    const out = [...document.querySelectorAll("main button, main h1, main b")]
      .filter((node) => node.getClientRects().length)
      .filter((node) => {
        const { left, right } = node.getBoundingClientRect();
        return left < -0.5 || right > innerWidth + 0.5;
      })
      .map((node) => node.textContent);
    return { page: scrollWidth - innerWidth, out };
  });
  expect(wide).toEqual({ page: 0, out: [] });
}

for (const viewport of phones)
  test.describe(`at ${viewport.width} px, with motion`, () => {
    test.use({
      viewport,
      // The config asks for less motion, and `contextOptions` alone loses to it.
      reducedMotion: "no-preference",
    });

    test("rows stay under the thumb however fast they are tapped", async ({
      app,
    }) => {
      const { page } = app;
      const builder = new BuilderScreen(app);
      await app.open();
      expect(await lessMotion(page)).toBe(false);
      // Without a name, so the shortcuts are there when the first pick lands.
      await builder.open(2);
      // The whole screen rises as it opens. Only what a tap moves counts here.
      await page
        .locator("main")
        .evaluate((main) =>
          Promise.allSettled(main.getAnimations().map((x) => x.finished)),
        );
      const names = UPPER.slice(0, 3);
      const places = [];
      for (const name of names) {
        const box = (await builder.row(name).boundingBox())!;
        places.push([box.x + box.width / 2, box.y + box.height / 2] as const);
      }
      const stop = await watchRows(page);
      // On and off three times and on again, the other two just once.
      for (let i = 0; i < 7; i++) await page.touchscreen.tap(...places[0]);
      await page.touchscreen.tap(...places[1]);
      await page.touchscreen.tap(...places[2]);
      for (const name of names)
        await expect(builder.row(name)).toHaveAttribute("aria-pressed", "true");
      const { drift, frames, rows } = await stop();
      expect(rows).toBeGreaterThan(10);
      expect(frames).toBeGreaterThan(5);
      expect(drift).toBeLessThanOrEqual(1);
      await builder.expectTotals({ minutes: 35, sets: 9 });
      await builder.tap(builder.toDay);
      await builder.expectLifts([names[0], names[1], names[2]]);
    });
  });

test("an old lift opens instead of going away, and can be on two days", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  await builder.pick(UPPER.slice(0, 2));
  // The same list serves the other day, with that day's own marks.
  await builder.tap(builder.day(2));
  await expect(builder.row(UPPER[0])).toHaveAttribute("aria-pressed", "false");
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.day(1));
  await builder.tap(builder.toDay);
  await builder.tap(builder.toLifts);
  await expect(builder.row(UPPER[0])).toContainText("In day");
  const sheet = await builder.edit(UPPER[0]);
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  await expect(builder.row(UPPER[0])).toContainText("In day");
  await expect(builder.week).toHaveText(/^View week\D*9 sets/);
});

test("a double tap on a name does not also pick the lift that comes up there", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  const box = (await app.button("Lower").boundingBox())!;
  const spot = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await app.page.touchscreen.tap(...spot);
  await app.page.touchscreen.tap(...spot);
  await expect(app.heading("Lower")).toBeVisible();
  await expect(builder.day(1)).toHaveAccessibleName(
    "Day 1, Lower, empty, selected",
  );
  await expect(app.page.getByRole("dialog")).toHaveCount(0);
});

test("search knows short names, keeps its words and gives the place back", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  await expect(builder.search).toBeHidden();
  const far = builder.row("Preacher Curl");
  await builder.reach(far);
  const top = async () => (await far.boundingBox())!.y;
  await expect(far).toBeInViewport({ ratio: 1 });
  const before = await top();

  await builder.filter("Search").tap();
  await expect(builder.search).toBeFocused();
  const rows = page.locator("main [data-item] b");
  for (const [query, name] of [
    ["RDL", "Romanian Deadlift"],
    ["DB bench", "Dumbbell Bench Press"],
    ["ohp", "Overhead Press"],
    ["pullup", "Pull-Up"],
  ]) {
    await builder.search.fill(query);
    await expect(rows.first()).toHaveText(new RegExp(name.split(" ").at(-1)!));
    await expect(builder.row(name)).toBeVisible();
  }
  await builder.search.fill("rdl");
  await builder.pick(["Romanian Deadlift"]);
  // A pick keeps the words and the keyboard, and so does another day.
  await expect(builder.search).toHaveValue("rdl");
  await expect(builder.search).toBeFocused();
  await builder.tap(builder.day(2));
  await expect(builder.search).toHaveValue("rdl");
  await expect(builder.row("Romanian Deadlift")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  // Return puts the keyboard away and leaves the results.
  await builder.search.press("Enter");
  await expect(builder.search).not.toBeFocused();
  await expect(builder.row("Romanian Deadlift")).toBeVisible();

  await app.button("Close search").click();
  await expect(builder.search).toBeHidden();
  await expect(far).toBeInViewport({ ratio: 1 });
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
});

test("the days and Week stay above the keyboard", async ({ app }) => {
  const { page } = app;
  await page.setViewportSize(phones[1]);
  // Browsers under test have no keyboard, so the visible part is told instead.
  const height = 568 - 260;
  await page.addInitScript((height) => {
    const typing = () => !!document.activeElement?.matches("input");
    const real = visualViewport!;
    const full = Object.getOwnPropertyDescriptor(
      VisualViewport.prototype,
      "height",
    )!;
    Object.defineProperty(real, "height", {
      get: () => (typing() ? height : full.get!.call(real)),
    });
    for (const type of ["focusin", "focusout"])
      addEventListener(type, () => real.dispatchEvent(new Event("resize")));
  }, height);
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(6);
  await builder.filter("Search").tap();
  await expect(builder.search).toBeFocused();
  await builder.search.fill("curl");
  const bottom = async (target = builder.week) => {
    const box = (await target.boundingBox())!;
    return box.y + box.height;
  };
  await expect.poll(() => bottom()).toBeLessThanOrEqual(height);
  expect(await bottom(builder.day(6))).toBeLessThanOrEqual(height);
  const first = (await page.locator("main [data-item]").first().boundingBox())!;
  expect(first.y + first.height).toBeLessThanOrEqual(
    (await builder.day(1).boundingBox())!.y,
  );
  await builder.search.press("Enter");
  await expect(builder.toDay).toBeInViewport({ ratio: 1 });
});

for (const way of ["over", "shrink"] as const)
  for (const text of ["100%", "110%", "150%", "200%"])
    test(`a whole result can be picked with the keyboard ${way === "over" ? "over the page" : "beside a shorter window"}, ${text} text`, async ({
      app,
    }) => {
      const { page } = app;
      const [width, height, keys] = [320, 568, 260];
      await page.setViewportSize({ width, height });
      const builder = new BuilderScreen(app);
      await app.open();
      await page.evaluate(
        (text) => (document.documentElement.style.fontSize = text),
        text,
      );
      await builder.open(6);
      await builder.filter("Search").tap();
      await expect(builder.search).toBeFocused();
      if (way === "shrink")
        await page.setViewportSize({ width, height: height - keys });
      else
        await page.evaluate((keys) => {
          Object.defineProperty(visualViewport!, "height", {
            get: () => innerHeight - keys,
          });
          visualViewport!.dispatchEvent(new Event("resize"));
        }, keys);
      const box = async (target: Locator) => {
        const { y, height } = (await target.boundingBox())!;
        return { top: y, bottom: y + height };
      };
      await expect
        .poll(async () => (await box(builder.day(1))).bottom)
        .toBeLessThanOrEqual(height - keys);
      // The last is the longest name there is.
      for (const words of ["curl", "press", "dumbbell overhead"]) {
        await builder.search.fill(words);
        const row = page.locator("main [data-item]").first();
        const [field, first, days] = [
          await box(builder.search),
          await box(row),
          await box(builder.day(1)),
        ];
        expect(first.top).toBeGreaterThanOrEqual(field.bottom);
        expect(first.bottom).toBeLessThanOrEqual(days.top);
        const { x } = (await row.boundingBox())!;
        await page.touchscreen.tap(x + 40, first.bottom - 4);
        await expect(row).toHaveAttribute("aria-pressed", "true");
        await expect(builder.search).toBeFocused();
        await expect(builder.search).toHaveValue(words);
      }
    });

for (const gone of ["Remove", "Move to day"])
  test(`Undo of “${gone}” brings the list back to where it was`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width: 320, height: 568 });
    const builder = new BuilderScreen(app);
    await app.open();
    await builder.open(2);
    await builder.pick(UPPER);
    await builder.tap(builder.toDay);
    const pane = page.locator("[data-pane]");
    const top = () => pane.evaluate((node) => node.scrollTop);
    await pane.evaluate((node) => (node.scrollTop = node.scrollHeight));
    const row = builder.row("Cable Curl");
    const was = { top: await top(), y: (await row.boundingBox())!.y };
    expect(was.top).toBeGreaterThan(60);
    const sheet = await builder.edit("Cable Curl");
    await sheet.getByRole("button", { name: gone, exact: true }).tap();
    if (gone !== "Remove")
      await app
        .sheet("Move Cable Curl")
        .getByRole("button", { name: /Day 2/ })
        .tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row).toHaveCount(0);
    // The list is too short now to be scrolled as far. What is said of a move is
    // longer, and can fill the place of the lift.
    if (gone === "Remove") expect(await top()).toBeLessThan(was.top);
    await app.button("Undo").tap();
    await expect(row).toBeVisible();
    await expect.poll(top).toBe(was.top);
    expect((await row.boundingBox())!.y).toBeCloseTo(was.y, 0);
  });

/** A plan in use whose gym and avoid list keep two lifts out. */
function limited(): State {
  const plan: Plan = handPlan(
    { A: [["leg-press", 2]], B: [["seated-cable-row", 2]] },
    { excluded: ["lat-pulldown"], days: 2 },
  );
  plan.profile.accessories = ["bench", "rack", "support", "row_station"];
  return fresh(plan, 1000);
}

test("a known lift says why it is missing, and an unknown one waits uncounted", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await app.open();
  await app.chooseBackup({
    name: "plan.json",
    content: exportData(limited()),
  });
  await expect(app.button("Start Day A")).toBeVisible();
  await builder.askForPlan();
  await builder.open(2);
  await builder.find("incline dumbbell press");
  await expect(page.getByText("Needs an incline bench")).toBeVisible();
  await expect(builder.row("Incline Dumbbell Press")).toHaveCount(0);
  await builder.search.fill("lat pulldown");
  await expect(page.getByText("On your avoid list")).toBeVisible();
  await expect(page.getByText(/^Keep ‘/)).toHaveCount(0);

  await builder.search.fill("belt squat");
  await expect(page.getByText("Not in the library")).toBeVisible();
  await builder.tap(app.button(/^Keep ‘Belt squat’ in draft/));
  await expect(builder.week).toContainText("1 lift uncounted");
  await expect(builder.week).toHaveText(/^View week\D*0 sets/);
  await expect(builder.minutes).toHaveText("~0 min");
  await builder.search.fill("leg press");
  await builder.pick(["Leg Press"]);
  await builder.tap(builder.day(2));
  await builder.search.fill("seated cable row");
  await builder.pick(["Seated Cable Row"]);
  await builder.search.press("Enter");
  await expect(builder.week).toHaveText(/^View week\D*6 sets/);
  await builder.kept();
  await app.reload();
  await expect(builder.week).toContainText("1 lift uncounted");

  // It keeps the plan from being saved, and nothing is chosen for anyone.
  await builder.week.click();
  await builder.save.click();
  const problem = page.getByRole("alert");
  await expect(problem).toContainText(/Belt squat/i);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await problem.getByRole("button", { name: "Choose" }).click();
  const sheet = app.sheet("Belt squat");
  await sheet.getByRole("button", { name: /^Hack Squat/ }).click();
  // The week says what took its place, with a way back.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Replaced “Belt squat”")).toBeVisible();
  await expect(app.button("Undo")).toBeVisible();
  await expect(problem).toHaveCount(0);
  await expect(page.getByText("uncounted")).toHaveCount(0);
  await builder.save.click();
  await app
    .sheet("Replace your plan?")
    .getByRole("button", { name: "Replace plan" })
    .click();
  await expect(app.button("Start Day 1")).toBeVisible();
  const { plan } = await builder.saved();
  expect(
    plan.days.map((day) => day.slots.map((slot) => slot.exerciseId)),
  ).toEqual([["hack-squat", "leg-press"], ["seated-cable-row"]]);
});

test("an empty day keeps a split from being saved", async ({ app }) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.week);
  await builder.save.click();
  await expect(app.page.getByRole("alert")).toContainText("Day 2");
  await expect(app.button(/^Start /)).toHaveCount(0);
  await builder.kept();
  await app.reload();
  await expect(builder.save).toBeVisible();
});

test("Undo gives back the lift, the numbers and the focus", async ({ app }) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  await builder.shape("Lower");
  await builder.pick(LOWER);
  await builder.tap(builder.toDay);
  const rdl = "Romanian Deadlift";
  const undo = app.button("Undo");

  await builder.addSet(rdl);
  await builder.expectTotals({ minutes: 49, sets: 16 });
  await undo.click();
  await builder.expectTotals({ minutes: 46, sets: 15 });
  await expect(builder.row(rdl)).toBeFocused();
  await expect(builder.row(rdl)).toContainText("3 × 8–12");

  // Closing the sheet leaves the sets as they were.
  let sheet = await builder.edit(rdl);
  await sheet.getByRole("button", { name: "More sets" }).click();
  await expect(sheet).toContainText("~49 min");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  await builder.expectTotals({ minutes: 46, sets: 15 });

  sheet = await builder.edit(rdl);
  await sheet.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(app.page.getByText(`${rdl} removed`)).toBeVisible();
  await expect(builder.row(rdl)).toHaveCount(0);
  await builder.expectTotals({ minutes: 36, sets: 12 });
  await expect(undo).toBeFocused();
  await undo.click();
  await builder.expectLifts(LOWER);
  await builder.expectTotals({ minutes: 46, sets: 15 });
  await expect(builder.row(rdl)).toBeFocused();

  await builder.swap(rdl, "Stiff-Leg Deadlift");
  await undo.click();
  await builder.expectLifts(LOWER);
  await builder.moveTo(rdl, 1);
  await undo.click();
  await builder.expectLifts(LOWER);
});

test("a swap says which weight step goes, and Undo brings the saved one back", async ({
  app,
}) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(2);
  await builder.shape("Upper");
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.toDay);
  const [bench] = UPPER;
  const step = app.page.getByLabel("Smallest weight increase");
  const list = app.sheet(`Swap ${bench}`);
  const lift = (name: string) =>
    list.getByRole("button", { name: new RegExp(`^${name}\\b`) });
  /** Opens the lift, types a step unless it is left alone, and asks to swap. */
  const swapWith = async (typed?: string) => {
    const sheet = await builder.edit(bench);
    if (typed) await step.fill(typed);
    await builder.tap(sheet.getByRole("button", { name: "Swap", exact: true }));
    await expect(list).toBeVisible();
  };
  const close = async () => {
    await builder.tap(app.button("Close"));
    await expect(app.page.getByRole("dialog")).toHaveCount(0);
  };
  const says = async (texts: Record<string, string>) => {
    for (const [name, text] of Object.entries(texts))
      await expect(lift(name).locator("small").nth(1)).toHaveText(text);
  };

  // The library's own step is no news, typed or not.
  for (const typed of [undefined, "2.5"]) {
    await swapWith(typed);
    await expect(lift("Machine Chest Press")).toBeVisible();
    await expect(list).not.toContainText("Weight step");
    await close();
  }

  // One that is only typed goes too.
  await swapWith("0.5");
  await says({ "Machine Chest Press": "Weight step 0.5 kg → 2.5 kg" });
  await builder.tap(list.getByRole("button", { name: "Back" }));
  await expect(step).toHaveValue("0.5");
  await step.fill("2");
  await builder.tap(app.button("Done"));
  await expect(app.page.getByRole("dialog")).toHaveCount(0);

  await swapWith();
  await says({
    "Machine Chest Press": "Weight step 2 kg → 2.5 kg",
    "Incline Dumbbell Press": "Weight step 2 kg, as now",
    "Push-Up": "Weight step 2 kg → none",
  });
  await close();
  // Neither the library's step nor a wrong one hides what is saved.
  for (const typed of ["2.5", "99"]) {
    await swapWith(typed);
    await says({ "Machine Chest Press": "Weight step 2 kg → 2.5 kg" });
    await close();
  }
  await swapWith("0.5");
  await says({
    "Machine Chest Press": "Weight step 0.5 kg (saved 2 kg) → 2.5 kg",
    "Push-Up": "Weight step 0.5 kg (saved 2 kg) → none",
  });

  await builder.tap(lift("Machine Chest Press"));
  await expect(app.page.getByRole("dialog")).toHaveCount(0);
  await builder.edit("Machine Chest Press");
  await expect(step).toHaveValue("2.5");
  await close();
  await builder.tap(app.button("Undo"));
  await builder.edit(bench);
  await expect(step).toHaveValue("2");
});

test("a day that is removed comes back with its lifts", async ({ app }) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(3);
  await builder.shape("Upper");
  await builder.pick(UPPER.slice(0, 2));
  await builder.tap(builder.week);
  await app.button("Reorder or remove").click();
  await app.button("Remove Upper").click();
  await expect(app.page.getByText("Upper removed")).toBeVisible();
  // Two days is the fewest.
  await expect(app.button("Remove Day 1")).toBeDisabled();
  await app.button("Undo").click();
  await app.button("Done").click();
  await expect(builder.weekDay("Upper")).toHaveText(/6 sets\s*~25 min/);
  await expect(builder.weekDay("Upper")).toBeVisible();
});

test("a lift moves to another day once, and never twice", async ({ app }) => {
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(3);
  await builder.pick(UPPER.slice(0, 2));
  await builder.tap(builder.day(2));
  await builder.pick(UPPER.slice(0, 1));
  await builder.tap(builder.day(1));
  await builder.tap(builder.toDay);
  const sheet = await builder.edit(UPPER[0]);
  await sheet.getByRole("button", { name: "Move to day" }).click();
  const move = app.sheet(`Move ${UPPER[0]}`);
  const second = move.getByRole("button", { name: /Day 2/ });
  await expect(second).toBeDisabled();
  await expect(second).toContainText("Already has this lift");
  await expect(move.getByRole("button", { name: /Day 3/ })).toContainText(
    "~15 min",
  );
  await move.getByRole("button", { name: /Day 3/ }).click();
  await builder.expectTotals({ minutes: 15, sets: 9 });
  await builder.tap(builder.day(3));
  await builder.expectLifts(UPPER.slice(0, 1));
});

const LONG = "Heavy upper body with extra rear delts";

for (const [text, viewport] of [
  ["100%", phones[0]],
  ["100%", phones[1]],
  ["200%", phones[0]],
  ["200%", phones[1]],
] as const)
  test(`six days with long names fit ${viewport.width} px at ${text} text`, async ({
    app,
  }, info) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    const builder = new BuilderScreen(app);
    await app.open();
    await page.evaluate(
      (text) => (document.documentElement.style.fontSize = text),
      text,
    );
    await builder.open(6);
    for (const n of [1, 6]) {
      await builder.day(n).tap();
      await builder.pick(UPPER.slice(0, 1));
      await app.button(/^Rename /).click();
      await app
        .sheet("Name this day")
        .getByRole("textbox", { name: "Or your own name" })
        .fill(`${LONG} ${n}`);
      await app.button("Save name").click();
      await expect(app.heading(`${LONG} ${n}`)).toBeVisible();
    }
    for (let n = 1; n <= 6; n++) {
      const box = (await builder.day(n).boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    for (const screen of ["lifts", "day", "week"]) {
      if (screen === "day") await builder.toDay.tap();
      if (screen === "week") await builder.week.tap();
      const action = [builder.toDay, builder.toLifts, builder.save][
        ["lifts", "day", "week"].indexOf(screen)
      ];
      await expect(action).toBeInViewport({ ratio: 1 });
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      if (screen !== "week")
        await expect(builder.week).toBeInViewport({ ratio: 1 });
      await expectFits(page);
      // Something of the list is still there to work with.
      const pane = (await page.locator("[data-pane]").boundingBox())!;
      expect(pane.height).toBeGreaterThanOrEqual(96);
      await page.screenshot({ path: info.outputPath(`${screen}.png`) });
    }
    await expect(builder.weekDay(`${LONG} 6`)).toContainText("~15 min");
  });

/** Movement that someone who asked for less of it would still see. */
const moving = (app: App) =>
  app.page.evaluate(() =>
    document
      .getAnimations()
      .filter((x) => x.playState === "running")
      .flatMap((x) => (x.effect as KeyframeEffect).getKeyframes())
      .filter((frame) => frame.transform && frame.transform !== "none")
      .map((frame) => String(frame.transform)),
  );

test("less motion still marks, says and places everything", async ({ app }) => {
  const builder = new BuilderScreen(app);
  await app.open();
  expect(await lessMotion(app.page)).toBe(true);
  await builder.open(2);
  await builder.shape("Lower");
  for (const name of LOWER) {
    await builder.row(name).tap();
    expect(await moving(app)).toEqual([]);
    await expect(builder.row(name)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(
    app.page
      .getByRole("status")
      .filter({ hasText: "Standing Calf Raise added" }),
  ).toContainText("About 46 minutes. 15 sets this week.");
  await builder.toDay.tap();
  await app.button("Reorder").tap();
  await builder.row("Romanian Deadlift").tap();
  await app.button(/^Position 1, now /).tap();
  expect(await moving(app)).toEqual([]);
  await builder.expectLifts([LOWER[1], LOWER[0], ...LOWER.slice(2)]);
  await builder.day(2).tap();
  expect(await moving(app)).toEqual([]);
});
