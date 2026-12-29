import { App } from "./support/app";
import { expect, test } from "./support/test";

const middle = async (app: App, name: string) => {
  const box = (await app.button(name).boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
};
const status = (app: App) =>
  app.page
    .locator(".wk-log-row")
    .evaluateAll((rows) =>
      rows.map((row) => (row as HTMLElement).dataset.state),
    );
/** A sheet takes or leaves its place in the history a few ms after it opens or
 * closes, sooner than anyone could press Back or reload. */
const placed = (app: App, layers: number) =>
  expect
    .poll(() => app.page.evaluate(() => history.state?.formline?.layer))
    .toBe(layers);
const restLeft = async (app: App) => {
  const [m, s] = (await app.page.getByRole("timer").innerText()).split(":");
  return Number(m) * 60 + Number(s);
};

test("two taps on Log within 200 ms record one set, and one rest", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  for (const gap of [0, 80, 180]) {
    await workout.fill({ kg: "60" });
    const at = await middle(app, "Log set 1");
    await page.touchscreen.tap(...at);
    if (gap) await page.waitForTimeout(gap);
    await page.touchscreen.tap(...at);
    await expect(app.button("Log set 2")).toBeVisible();
    expect((await status(app)).filter((s) => s === "logged")).toHaveLength(1);
    // What the second tap could have hit is untouched.
    await app.reload();
    // The rows are read once, so wait until the workout has drawn again.
    await expect(app.button("Log set 2")).toBeVisible();
    expect((await status(app)).filter((s) => s === "logged")).toHaveLength(1);
    await workout.set(1).click();
    await app.button("Set options").click();
    await app.button("Clear this set").click();
    await expect(app.button("Log set 1")).toBeVisible();
    await page.waitForTimeout(550);
  }
});

test("Undo gives back the rest that was running, not a new one", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  await page.clock.install({ time: new Date("2026-12-28T10:00:00") });
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.log(1, { kg: "60", rir: "2" });
  await page.clock.runFor(50_000);
  await expect.poll(() => restLeft(app)).toBeLessThanOrEqual(70);
  await workout.log(2, { rir: "2" });
  await expect.poll(() => restLeft(app)).toBeGreaterThan(110);
  await app.button(/^Undo set 2/).click();
  await expect.poll(() => restLeft(app)).toBeLessThanOrEqual(70);
  await expect.poll(() => restLeft(app)).toBeGreaterThan(55);
});

test("a rest keeps its end through a locked screen and a reload", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  await page.clock.install({ time: new Date("2026-12-28T10:00:00") });
  const look = (state: "hidden" | "visible") =>
    page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", {
        value: state,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.log(1, { kg: "60", rir: "2" });
  const log = await app.button("Log set 2").boundingBox();

  // Timers stop while the phone is locked and fire once afterwards.
  await look("hidden");
  await page.clock.fastForward(80_000);
  await look("visible");
  await expect.poll(() => restLeft(app)).toBeLessThanOrEqual(40);
  await expect.poll(() => restLeft(app)).toBeGreaterThan(25);
  await app.reload();
  await expect.poll(() => restLeft(app)).toBeLessThanOrEqual(40);

  // It ends while nobody looks. Nothing moves for it.
  await look("hidden");
  await page.clock.fastForward(60_000);
  await look("visible");
  await expect(page.getByText("Rest done")).toBeVisible();
  expect(await app.button("Log set 2").boundingBox()).toEqual(log);
  await expect(page.getByRole("timer")).toHaveCount(0);

  // Long after, it is no longer news.
  await look("hidden");
  await page.clock.fastForward(11 * 60_000);
  await look("visible");
  await expect(page.getByText("Rest done")).toHaveCount(0);
  await expect(app.button("Log set 2")).toBeVisible();
});

test("a set that could not be written is kept, said and written once", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.log(1, { kg: "60", rir: "2" });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException("The disk is full", "QuotaExceededError");
    };
    Object.assign(window, {
      mend: () => (IDBObjectStore.prototype.put = put),
    });
  });
  await workout.log(2, { kg: "62.5", rir: "1" });
  const warning = page.getByRole("alert");
  await expect(warning).toBeVisible();
  // The workout goes on, and shows what was entered.
  await expect(workout.set(2)).toHaveAccessibleName(/logged\. 62\.5 kg/);
  await expect(app.button("Log set 3")).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => (window as unknown as { mend(): void }).mend());
  await warning.getByRole("button", { name: /try again|retry/i }).click();
  await expect(warning).toHaveCount(0);
  await app.reload();
  await expect(workout.set(2)).toHaveAccessibleName(/logged\. 62\.5 kg/);
  expect((await status(app)).filter((s) => s === "logged")).toHaveLength(2);
});

test("why a set ended is still asked after an interruption", async ({
  app,
}) => {
  const { setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.log(1, { kg: "60", reps: "2" });
  const asked = app.sheet("What ended set 1?");
  await expect(asked).toBeVisible();
  await app.reload();
  await expect(asked).toBeVisible();
  await asked.getByRole("button", { name: "Close" }).click();
  await expect(asked).toHaveCount(0);
  await app.reload();
  await expect(app.button("Log set 2")).toBeVisible();
  await expect(asked).toHaveCount(0);
  // It can still be answered.
  await workout.set(1).click();
  await app.button("Set options").click();
  await app.button(/^Why it ended early/).click();
  await asked.getByRole("button", { name: "Got interrupted" }).click();
  await expect(workout.set(1)).toHaveAccessibleName(/Interrupted/);
});

test("why a set ended is still asked after the phone closes the app", async ({
  app,
  context,
  server,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.workout.log(1, { kg: "60", reps: "2" });
  await expect(app.sheet("What ended set 1?")).toBeVisible();
  await app.saved();
  // Nothing kept for the tab is there the next time.
  await app.page.close();
  const again = new App(await context.newPage(), server.url);
  await again.page.goto(`${server.url}#/workout`);
  const asked = again.sheet("What ended set 1?");
  await asked.getByRole("button", { name: "Discomfort" }).click();
  await asked.getByRole("button", { name: "Continue" }).click();
  await expect(again.button(/^Limit 60 kg × 2/)).toBeVisible();
  await again.reload();
  await expect(again.button(/^Limit 60 kg × 2/)).toBeVisible();
  await expect(asked).toHaveCount(0);
});

test("discomfort leaves one limit in the target, the entry and Log", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.log(1, { kg: "60", reps: "5" });
  const asked = app.sheet("What ended set 1?");
  await asked.getByRole("button", { name: "Discomfort" }).click();
  await asked.getByRole("button", { name: "Continue" }).click();

  const note = page.getByRole("note");
  await expect(note).toContainText(
    /^You reported discomfort on set 1\. Stay at or under 60 kg × 5\. Stop if it returns\./,
  );
  await expect(app.button(/^Limit 60 kg × 5/)).toBeVisible();
  await expect(workout.weight).toHaveValue("60");
  await expect(workout.reps).toHaveValue("5");
  await expect(workout.set(2)).toHaveAccessibleName(/current\. 60 kg × 5/);
  await expect(app.button("Log set 2")).toContainText(/60\s*kg×5/);
  await expect(page.getByText("optional", { exact: false })).toHaveCount(1);

  // Going past it is possible, and said.
  await expect(page.getByText("Over your limit")).toHaveCount(0);
  await app.button(/^Increase reps/).click();
  await expect(page.getByText("Over your limit")).toBeVisible();
  await app.button(/^Decrease reps/).click();
  await expect(page.getByText("Over your limit")).toHaveCount(0);
  // The way out is right there.
  await note.getByRole("button").click();
  await expect(
    app.sheet("Set 2 options").getByRole("button", { name: /^End this/ }),
  ).toBeVisible();
});

test("a finish happens once, and nothing of the workout comes back", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day, next] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.log(1, { kg: "60", rir: "2" });
  await workout.fill({ kg: "77.5", reps: "4" });

  // Every way out of the question leaves the workout as it was.
  const sheet = app.sheet("Finish early?");
  for (const leave of ["Escape", "Back", "Keep training"]) {
    await app.button("Finish").click();
    await expect(sheet).toBeVisible();
    await placed(app, 1);
    if (leave === "Escape") await page.keyboard.press("Escape");
    else if (leave === "Back") await page.goBack();
    else await sheet.getByRole("button", { name: leave }).click();
    await expect(sheet).toHaveCount(0);
    await placed(app, 0);
    await expect(app.button("Finish")).toBeFocused();
    await expect(workout.weight).toHaveValue("77.5");
  }

  await app.button("Finish").click();
  const confirm = sheet.getByRole("button", { name: /^Finish and skip/ });
  await confirm.dblclick();
  await expect(app.button("Done")).toBeVisible();
  await expect(page.locator(".workout")).toHaveCount(0);
  await app.reload();
  await expect(page.locator(".workout")).toHaveCount(0);
  await app.tab("History");
  await expect(page.locator("a[href^='#/session/'], [data-item]")).toHaveCount(
    1,
  );
  await app.tab("Today");
  await app.start(next.name);
  await expect(workout.weight).not.toHaveValue("77.5");
});

test.describe("on the smallest phone", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("a limit shows with the set it is for", async ({ app }) => {
    const { page, setup, workout } = app;
    const [day] = await setup.shortPlan(1);
    await app.start(day.name);
    await workout.log(1, { kg: "60", reps: "2" });
    const reasons = app.sheet("What ended set 1?");
    await reasons.getByRole("button", { name: "Discomfort" }).click();
    await reasons
      .getByRole("button", { name: /^(Done|Keep|Continue)/ })
      .click();
    await app.button("Skip").click();
    const limit = app.button(/^Limit 60 kg × 2/);
    for (const part of [
      limit.locator("b"),
      page.getByRole("note"),
      workout.set(2),
      app.button("Log set 2"),
    ])
      await expect(part).toBeInViewport({ ratio: 1 });
    // Not hidden under the name above it either.
    const [name, line] = await Promise.all([
      page.locator(".wk-name").boundingBox(),
      limit.locator("b").boundingBox(),
    ]);
    expect(line!.y).toBeGreaterThanOrEqual(name!.y + name!.height);
  });
});

test("quick steps all count, stop at the ends and come back", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.fill({ kg: "5", reps: "3" });
  const burst = (name: RegExp, times: number) =>
    app.button(name).evaluate(async (key, n) => {
      // Each tap is a task of its own, and none waits for a frame.
      for (let i = 0; i < n; i++) {
        (key as HTMLElement).click();
        await new Promise((next) => setTimeout(next));
      }
    }, times);
  const well = () => page.locator(".wk-step-value").first().boundingBox();
  const before = await well();
  await burst(/^Increase reps/, 9);
  await expect(workout.reps).toHaveValue("12");
  await burst(/^Decrease reps/, 20);
  await expect(workout.reps).toHaveValue("1");
  await expect(app.button(/^Decrease reps/)).toBeDisabled();
  await burst(/^Increase reps/, 1);
  await expect(workout.reps).toHaveValue("2");
  await burst(/^Decrease weight/, 5);
  await expect(workout.weight).toHaveValue("0");
  await burst(/^Increase weight/, 2);
  await expect(workout.weight).toHaveValue("5");
  await workout.fill({ kg: "9999" });
  await app.button("Log set 1").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(app.button("Log set 1")).toBeVisible();
  expect(await well()).toEqual(before);
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
])
  test(`Log answers the first tap after typing at 200% text (${width} × ${height})`, async ({
    app,
  }) => {
    const { page, setup, workout } = app;
    const [day] = await setup.shortPlan(1);
    await page.setViewportSize({ width, height });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await app.start(day.name);
    await expect(workout.screen).toHaveAttribute("data-tall", "");
    await workout.fill({ kg: "60", reps: "10" });
    await expect(workout.reps).toBeFocused();
    // Pressed for a moment, as a mouse or a slow finger does.
    await app.button("Log set 1").scrollIntoViewIfNeeded();
    await page.mouse.move(...(await middle(app, "Log set 1")));
    await page.mouse.down();
    await page.waitForTimeout(80);
    await page.mouse.up();
    await expect(app.button("Log set 2")).toBeVisible();
    // Nothing is typed any more, so the page scrolls as one again.
    await expect(workout.screen).not.toHaveAttribute("data-typing");

    await workout.fill({ kg: "60", reps: "9" });
    await app.button("Log set 2").scrollIntoViewIfNeeded();
    await page.waitForTimeout(550);
    await page.touchscreen.tap(...(await middle(app, "Log set 2")));
    await expect
      .poll(
        async () => (await status(app)).filter((s) => s === "logged").length,
      )
      .toBe(2);
  });
