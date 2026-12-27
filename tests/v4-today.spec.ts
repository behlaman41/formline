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

/** The four-day priority plan with fixed weekdays used in the V4 designs. */
async function focusedWeek(app: App) {
  const { page, setup, editor } = app;
  await app.open();
  await setup.choose("Goal", "Specialize");
  await setup.next("Set muscle priorities");
  await setup.choose("Side delts priority", "Focus");
  await setup.choose("Calves priority", "Focus");
  await setup.next("Plan your time");
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  await setup.next("Equipment and effort");
  await setup.build();
  const days = await editor.read();
  await app.button("Accept plan").click();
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
  await expect(
    lineup.getByRole("heading", { name: `${first.name} lineup` }),
  ).toBeVisible();
  await expect(lineup.locator(".fl-lift strong")).toHaveText(
    first.lifts.map((lift) => lift.name),
  );
  await page.screenshot({ path: info.outputPath("today.png") });

  const week = app.region("This week");
  await expect(week.getByRole("button")).toHaveCount(days.length);
  const other = week.getByRole("button").filter({ hasText: second.name });
  await other.click();
  await expect(other).toHaveAttribute("aria-pressed", "true");
  await expect(lineup.locator(".fl-lift strong")).toHaveText(
    second.lifts.map((lift) => lift.name),
  );
  await expect(lineup).toContainText("Targets as they stand today.");
  // Looking ahead never changes which workout starts.
  await expect(app.heading(first.name)).toBeVisible();
  await expect(app.button(`Start ${first.name}`)).toBeVisible();

  const lift = lineup.getByRole("group").first();
  await expect(lift.getByText(/in reserve\.$/).first()).toBeHidden();
  await lift.locator("summary").click();
  await expect(lift.getByText(/in reserve\.$/).first()).toBeVisible();
  await expect(lift.getByText(/^Not logged yet\./)).toBeVisible();

  const deload = app.button(/^Deload After week/);
  await deload.click();
  const timing = app.sheet("Deload timing");
  await expect(timing).toBeVisible();
  await timing.getByRole("button", { name: "Close" }).click();
  await expect(deload).toBeFocused();
});

test("the saved plan shows its week, time and notes", async ({ app }, info) => {
  const { page } = app;
  const days = await focusedWeek(app);
  await app.tab("Plan");
  await expect(page.getByText(/4 days a week, 60 min available/)).toBeVisible();
  const block = app.region("Block");
  await expect(block.getByRole("listitem")).toHaveCount(5);
  await page.screenshot({ path: info.outputPath("plan.png") });
  await block.getByRole("button", { name: /^Deload timing/ }).click();
  const timing = app.sheet("Deload timing");
  await timing.getByRole("button", { name: /^Skip the deload/ }).click();
  await expect(block.getByRole("listitem")).toHaveCount(4);
  await expect(block).toContainText("No lighter week");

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
    await app.button(/^Home/).click();
    await expect(app.button("Resume workout")).toBeInViewport({ ratio: 1 });
    await expect(app.region("Targets")).toContainText(
      `${lift.sets} of ${lift.sets} logged`,
    );
    await check("active");
    await app.button("Resume workout").click();
    await app.button("Finish").click();
    await app
      .sheet("Finish early?")
      .getByRole("button", { name: "Finish and skip the rest" })
      .click();

    // Finishing early keeps the result and every explanation.
    await expect(workout.summary(day.name)).toBeVisible();
    await expect(app.region("For next time")).toContainText(lift.name);
    const best = app.region("Best sets").getByRole("listitem");
    await expect(best).toHaveCount(day.lifts.length);
    expect(await seen(best.first())).toMatch(/25 kg × \d+$/);
    await expect(best.last()).toContainText("Skipped");
    await check("summary");
    const change = app
      .region(`Next time you do ${day.name}`)
      .getByRole("group")
      .first();
    await expect(change).toContainText("25 kg");
    await change.locator("summary").click();
    await expect(change.getByText(/in reserve\./)).toBeVisible();
    await shot("summary-open");

    await app.button("Done").click();
    await app
      .region("This week")
      .getByRole("button", { name: new RegExp(`${day.name} Done`) })
      .click();
    await expect(app.region("Exercises")).toBeVisible();
    await check("session");
    await app.tab("History");
    await check("history");
    await app.tab("Plan");
    await check("plan");
  });
}
