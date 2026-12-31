import type { Locator, Page } from "@playwright/test";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll(".fl-scroll")].every(
        (node) => node.scrollWidth <= node.clientWidth,
      ),
  );

/** Text a sighted reader sees, without the parts kept for screen readers. */
const seen = (node: Locator) =>
  node.evaluate((root) => {
    const copy = root.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(".fl-sr").forEach((hidden) => hidden.remove());
    return copy.textContent!.replace(/\s+/g, " ").trim();
  });

const escape = (text: string) => text.replace(/[+]/g, "\\+");

/** The four-day priority plan with fixed weekdays used in the V4 designs. */
async function focusedWeek(app: App) {
  const { page, setup, editor } = app;
  await app.open();
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await setup.next("Set muscle priorities");
  await setup.choose("Side delts priority", "Focus");
  await setup.choose("Calves priority", "Focus");
  await setup.next("Plan your time");
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  await setup.next("Equipment and effort");
  await setup.build();
  const days = await editor.read();
  await app.button("Save plan").click();
  await expect(app.heading(days[0].name)).toBeVisible();
  return days;
}

test("Today shows the lineup, previews another day and keeps the queue", async ({
  app,
}, info) => {
  const { page } = app;
  const days = await focusedWeek(app);
  const [first, second] = days;
  const lineup = app.region("Targets");
  await expect(lineup.locator(".td-lift strong")).toHaveText(
    first.lifts.map((lift) => lift.name),
  );
  await page.screenshot({ path: info.outputPath("today.png") });

  // These names are too long for tiles, so the week opens from one row.
  const row = app.button(`Workouts · 0 of ${days.length} done`);
  await row.click();
  const week = app.sheet("Workouts");
  await expect(week.getByRole("listitem")).toHaveCount(days.length);
  await expect(week.locator("[aria-current=step]")).toContainText(first.name);
  const other = week.getByRole("button").filter({ hasText: second.name });
  await other.click();
  const preview = app.sheet(`Preview · ${second.name}`);
  await expect(preview.locator(".td-lift strong")).toHaveText(
    second.lifts.map((lift) => lift.name),
  );
  await expect(preview).toContainText(`${first.name} is next.`);
  await expect(preview.getByRole("button", { name: /^Start/ })).toHaveCount(0);

  // A swap opened from the preview leads back to it, as it was left.
  const ahead = preview.getByRole("group").first();
  await ahead.locator("summary").click();
  await ahead.getByRole("button", { name: /^Swap / }).click();
  const swap = app.sheet(/^Swap /);
  await expect(swap).toContainText(second.name);
  await swap.getByRole("button", { name: "Back" }).click();
  await expect(ahead.getByText(/in reserve\.$/)).toBeVisible();
  await preview.getByRole("button", { name: "Close" }).click();
  await expect(row).toBeFocused();

  // Looking ahead never changes which workout starts.
  await expect(app.heading(first.name)).toBeVisible();
  await expect(app.button(`Start ${first.name}`)).toBeVisible();
  await expect(lineup.locator(".td-lift strong")).toHaveText(
    first.lifts.map((lift) => lift.name),
  );

  const lift = lineup.getByRole("group").first();
  const advice = lift.getByText(
    /^Choose a weight you can control\. Stop with \d in reserve\.$/,
  );
  await expect(advice).toBeHidden();
  await lift.locator("summary").click();
  await expect(advice).toBeVisible();

  const deload = app.button(
    /^Week 1 of 5 · Deload \(lighter week\) after week 4/,
  );
  await deload.click();
  const timing = app.sheet("Deload timing");
  await expect(timing).toBeVisible();
  await timing.getByRole("button", { name: "Close" }).click();
  await expect(deload).toBeFocused();
});

/** How far the screen can be scrolled, which must be nowhere when it fits. */
const travel = (page: Page) =>
  page.locator(".fl-scroll").evaluate((node) => {
    node.scrollTop = 9999;
    const { scrollTop } = node;
    node.scrollTop = 0;
    return scrollTop;
  });

// 763 is 844 without the status bar and home indicator of an iPhone.
for (const [width, height] of [
  [390, 844],
  [390, 763],
  [320, 568],
])
  test(`the default Today fits ${width} × ${height}`, async ({ app }) => {
    const { page, setup } = app;
    await page.setViewportSize({ width, height });
    await app.open();
    await setup.suggest();
    await setup.next("Set muscle priorities");
    await setup.next("Plan your time");
    await setup.next("Equipment and effort");
    await setup.build();
    await app.button("Save plan").click();
    const start = app.button(/^Start /);
    await expect(start).toBeVisible();
    expect(await travel(page)).toBe(0);
    expect((await start.boundingBox())!.height).toBe(48);
    const rows = app.region("Targets").locator("summary");
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(3)).toBeInViewport({ ratio: 1 });

    if (height > 700) {
      const week = page.getByRole("list", { name: "Workouts, 0 of 4 done" });
      await expect(week.getByRole("listitem")).toHaveCount(4);
      const other = week.getByRole("button").first();
      await other.click();
      const preview = app.sheet(/^Preview · /);
      await expect(preview).toContainText("Upper is next.");
      await preview.getByRole("button", { name: "Close" }).click();
      await expect(other).toBeFocused();
      await expect(app.button("Start Upper")).toBeVisible();
    }

    // Undoing a discard changes only the words of the save state.
    await start.click();
    await app.button(/^Today, workout/).click();
    await expect(page.getByText("Saved on this device")).toBeVisible();
    const top = (await rows.first().boundingBox())!.y;
    await app.button("Discard workout").click();
    await app
      .sheet("Discard this workout?")
      .getByRole("button", { name: "Discard workout" })
      .click();
    await expect(start).toBeVisible();
    await app.button("Undo").click();
    await expect(app.button("Resume workout")).toBeVisible();
    expect((await rows.first().boundingBox())!.y).toBe(top);
    await expect(page.getByText("Saved on this device")).toBeVisible();
    expect((await rows.first().boundingBox())!.y).toBe(top);
  });

test("a short phone lists the week in a sheet", async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  const [first, second] = await focusedWeek(app);
  const row = app.button(/^Workouts · 0 of 4 done/);
  await row.click();
  const list = app.sheet("Workouts");
  await expect(list.getByRole("listitem")).toHaveCount(4);
  await list.getByRole("button").filter({ hasText: second.name }).click();
  await expect(app.sheet(`Preview · ${second.name}`)).toBeVisible();
  await page.goBack();
  await list.getByRole("button").filter({ hasText: first.name }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(app.button(`Start ${first.name}`)).toBeVisible();
});

test("the saved plan shows its week, time and notes", async ({ app }, info) => {
  const { page } = app;
  const days = await focusedWeek(app);
  await app.tab("Plan");
  await expect(page.getByText(/^4 days · 60 min limit/)).toBeVisible();
  const block = app.region("Block");
  await expect(block.getByRole("listitem")).toHaveCount(5);
  await page.screenshot({ path: info.outputPath("plan.png") });
  await block.getByRole("button", { name: /^Deload timing/ }).click();
  const timing = app.sheet("Deload timing");
  await timing.getByRole("button", { name: /^Skip the deload/ }).click();
  await expect(block.getByRole("listitem")).toHaveCount(4);
  await expect(block).toContainText("No deload (lighter week) planned");

  const notes = page.getByRole("group").filter({ hasText: /^Plan notes/ });
  if (await notes.count()) {
    await notes.locator("summary").click();
    await expect(notes.getByRole("listitem").first()).toBeVisible();
  }
  const saved = await app.savedPlan();
  expect(saved.days).toEqual(days.map((day) => day.name));
  await page.screenshot({ path: info.outputPath("plan-open.png") });
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
]) {
  test(`every screen fits ${width} × ${height} through a workout`, async ({
    app,
  }, info) => {
    const { page, workout } = app;
    await page.setViewportSize({ width, height });
    const [day] = await focusedWeek(app);
    const shot = (name: string) =>
      page.screenshot({ path: info.outputPath(`${name}.png`) });
    const check = async (name: string) => {
      expect(await fits(page), name).toBe(true);
      await shot(name);
    };
    await expect(app.button(`Start ${day.name}`)).toBeInViewport({ ratio: 1 });
    await check("today");

    await app.start(day.name);
    const [lift] = day.lifts;
    await workout.logAll(lift, { kg: "25", rir: "2" });
    await app.button(/^Today, workout/).click();
    await expect(app.button("Resume workout")).toBeInViewport({ ratio: 1 });
    await expect(app.region("Targets")).toContainText(
      `${lift.sets} of ${lift.sets} logged`,
    );
    await check("active");
    await app.button("Resume workout").click();
    await app.button("Finish").click();
    await app
      .sheet("Finish early?")
      .getByRole("button", { name: /^Finish and skip/ })
      .click();

    // Finishing early keeps the result and every explanation.
    await expect(workout.summary(day.name)).toBeVisible();
    await expect(app.region("Next workout")).toBeVisible();
    const best = app.region("Best sets").getByRole("listitem");
    await expect(best).toHaveCount(day.lifts.length);
    expect(await seen(best.first())).toMatch(/25 kg × \d+$/);
    await expect(best.last()).toContainText("Skipped");
    await check("summary");
    const change = app.region(`Next ${day.name}`).getByRole("group").first();
    await expect(change).toContainText("25 kg");
    await change.locator("summary").click();
    await expect(change.getByText(/in reserve\./)).toBeVisible();
    await shot("summary-open");

    await app.button("Done").click();
    // Finishing the day turns its place in the week into a way to its log.
    await app.button(/^Workouts · 1 of 4 done/).click();
    await app
      .sheet("Workouts")
      .getByRole("button", {
        name: new RegExp(`${escape(day.name)}\\s*Done`),
      })
      .click();
    await expect(app.region(lift.name)).toBeVisible();
    await check("session");
    await app.tab("History");
    await check("history");
    await app.tab("Plan");
    await check("plan");
  });
}
