import type { Page } from "@playwright/test";
import type { LoggedSet, State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const DAY = 86_400_000;

function seededState(): State {
  const plan = handPlan(
    {
      Upper: [
        ["barbell-bench-press", 4],
        ["barbell-row", 3],
        ["push-up", 2],
      ],
      Lower: [
        ["back-squat", 3],
        ["dumbbell-row", 2],
      ],
    },
    { buildingPasses: 3 },
  );
  const now = Date.UTC(2026, 11, 25, 10, 0);
  let state = fresh(plan, now - 30 * DAY);

  // Build 4 completed sessions across 2 weeks + 1 deload later, with varied sets.
  const entries = (
    kg: number,
    reps: number,
    opts?: {
      partial?: boolean;
      discomfort?: boolean;
      unequal?: boolean;
      skipLast?: boolean;
    },
  ): LoggedSet[] => [
    { kg, reps, rir: 2 },
    { kg, reps, rir: 2 },
    { kg, reps, rir: 2 },
    {
      kg,
      reps,
      rir: 2,
      ...(opts?.partial ? { partial: true } : {}),
      ...(opts?.discomfort ? { stop: "discomfort" as const } : {}),
    },
  ];

  // Session 1: Upper (week 1)
  state = start(state, now - 14 * DAY);
  state.active!.entries[0]!.sets = entries(60, 6);
  state.active!.entries[1]!.sets = [
    { kg: 50, reps: 8, rir: 2 },
    { kg: 50, reps: 8, rir: 2 },
    { kg: 50, reps: 8, rir: 2 },
  ];
  state.active!.entries[2]!.sets = [
    { kg: 0, reps: 12, rir: 2 },
    { kg: 0, reps: 12, rir: 2 },
  ];
  state = finish(state, now - 14 * DAY + 55 * 60_000);

  // Session 2: Lower (week 1) — includes unilateral unequal sides
  state = start(state, now - 12 * DAY);
  state.active!.entries[0]!.sets = [
    { kg: 80, reps: 6, rir: 2 },
    { kg: 80, reps: 6, rir: 2 },
    { kg: 80, reps: 6, rir: 2 },
  ];
  state.active!.entries[1]!.sets = [
    { kg: 20, reps: 8, rir: 2, sides: { left: 10, right: 8 } },
    { kg: 20, reps: 8, rir: 2, sides: { left: 9, right: 8 } },
  ];
  state = finish(state, now - 12 * DAY + 48 * 60_000);

  // Session 3: Upper (week 2) — weight up on Bench (+2.5 kg), partial on Row
  state = start(state, now - 7 * DAY);
  state.active!.entries[0]!.sets = entries(62.5, 6);
  state.active!.entries[1]!.sets = [
    { kg: 50, reps: 8, rir: 2 },
    { kg: 50, reps: 7, rir: 1 },
    { kg: 50, reps: 4, rir: 0, partial: true },
  ];
  state.active!.entries[2]!.sets = [
    { kg: 0, reps: 13, rir: 2 },
    { kg: 0, reps: 13, rir: 2 },
  ];
  state = finish(state, now - 7 * DAY + 52 * 60_000);

  // Session 4: Lower (week 2)
  state = start(state, now - 5 * DAY);
  state.active!.entries[0]!.sets = [
    { kg: 82.5, reps: 6, rir: 2 },
    { kg: 82.5, reps: 6, rir: 2 },
    { kg: 82.5, reps: 6, rir: 2 },
  ];
  state.active!.entries[1]!.sets = [
    { kg: 22.5, reps: 8, rir: 2 },
    { kg: 22.5, reps: 8, rir: 2 },
  ];
  state = finish(state, now - 5 * DAY + 50 * 60_000);

  // Session 5: Upper (week 3) — partial finish with discomfort on Bench, Row skipped
  state = start(state, now - 1 * DAY);
  state.active!.entries[0]!.sets = entries(62.5, 6, { discomfort: true });
  state.active!.entries[1]!.sets = ["skip", "skip", "skip"];
  state.active!.entries[2]!.sets = [
    { kg: 0, reps: 13, rir: 2 },
    { kg: 0, reps: 13, rir: 2 },
  ];
  state.active!.feedback.chest = { discomfort: true };
  state = finish(state, now - 1 * DAY + 38 * 60_000);

  return state;
}

async function seed(app: App, state: State) {
  await app.open();
  await app.chooseBackup({ name: "seed.json", content: exportData(state) });
  await app.tab("Today");
  await expect(app.button(/^Start /)).toBeVisible();
}

const fitsViewport = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll(".fl-scroll")].every(
        (node) => node.scrollWidth <= node.clientWidth + 1,
      ),
  );

test("Summary shows counts, next workout immediately, discomfort above advice, Best sets, See every set, and Next day targets", async ({
  app,
}) => {
  const { page } = app;
  const state = seededState();
  const latest = state.history.at(-1)!;
  await seed(app, state);
  await page.evaluate((id) => (location.hash = `#/summary/${id}`), latest.id);

  await expect(app.heading("Day Upper finished")).toBeVisible();
  // Discomfort banner is expanded and visible above optional advice.
  const caution = app.region("Discomfort reported");
  await expect(caution).toBeVisible();
  await expect(caution).toContainText("Barbell Bench Press");
  // Next workout is shown immediately.
  const nextCard = app.region("Next workout");
  await expect(nextCard).toContainText("Day Lower");
  await expect(nextCard).toContainText(/\d+\s*min/);

  // Best sets distinguishes logged vs Skipped.
  const best = app.region("Best sets");
  await expect(best).toContainText("Barbell Bench Press");
  await expect(best).toContainText("Skipped");

  // See every set sits between Best sets and Next Day Upper.
  const seeAll = app.button("See every set");
  await expect(seeAll).toBeVisible();
  const bestBox = (await best.boundingBox())!;
  const seeAllBox = (await seeAll.boundingBox())!;
  const nextUpper = app.region("Next Day Upper");
  const nextUpperBox = (await nextUpper.boundingBox())!;
  expect(seeAllBox.y).toBeGreaterThanOrEqual(bestBox.y + bestBox.height - 2);
  expect(nextUpperBox.y).toBeGreaterThanOrEqual(
    seeAllBox.y + seeAllBox.height - 2,
  );

  // Next Day Upper says it is lighter because week 4 is deload, and Bench is expanded for discomfort.
  await expect(nextUpper).toContainText("Next Day Upper is lighter");
  const benchDisclosure = nextUpper
    .locator("details")
    .filter({ hasText: "Barbell Bench Press" });
  await expect(benchDisclosure).toHaveAttribute("open", "");

  // Done is >= 48px high.
  const doneBox = (await app.button("Done").boundingBox())!;
  expect(doneBox.height).toBeGreaterThanOrEqual(48);
  expect(await fitsViewport(page)).toBe(true);
});

test("History formats rows without repeating single-block total and keeps selector steady", async ({
  app,
}) => {
  const { page } = app;
  await seed(app, seededState());
  await app.tab("History");

  await expect(app.heading("History")).toBeVisible();
  // Single-block list shows block count once, never repeated in page meta.
  await expect(page.getByText(/workouts logged/)).toHaveCount(0);
  await expect(app.region("This block")).toContainText("5 workouts");
  await expect(app.region("This block")).toContainText(
    "Week 3 · 6 of 9 sets · 38 min",
  );
  await expect(app.region("This block")).toContainText(
    "Week 2 · 5 sets · 50 min",
  );

  const nav = page.getByRole("navigation", { name: "History view" });
  const navBefore = (await nav.boundingBox())!;
  await nav.getByRole("link", { name: "Exercises" }).click();
  await expect(app.region("Most recent first")).toBeVisible();
  const navAfter = (await nav.boundingBox())!;
  expect(Math.abs(navAfter.y - navBefore.y)).toBeLessThanOrEqual(1);

  // Exercises list shows latest top set once with comparison.
  await expect(app.region("Most recent first")).toContainText(
    /Barbell Bench Press.*62\.5 kg × 6 · \+2\.5 kg/,
  );
  expect(await fitsViewport(page)).toBe(true);
});

test("Past session removes redundant Exercises heading, links lifts to trend, and Back twice returns to Exercises", async ({
  app,
}) => {
  const { page } = app;
  await seed(app, seededState());
  await app.tab("History");
  await page.getByRole("link", { name: "Exercises" }).click();
  await app.button(/^Barbell Bench Press/).click();
  await expect(app.heading("Barbell Bench Press")).toBeVisible();

  // Open a session from Trend -> Back goes to Trend -> Back again goes to Exercises.
  await app
    .region("Every set")
    .locator("[data-item]")
    .first()
    .getByRole("button")
    .click();
  await expect(app.heading("Day Upper")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Exercises" })).toHaveCount(0);

  // Lift link is >= 48px high and includes a 16px chart icon.
  const liftLink = app.button("Barbell Bench Press");
  const linkBox = (await liftLink.boundingBox())!;
  expect(linkBox.height).toBeGreaterThanOrEqual(48);
  await expect(liftLink.locator("svg")).toHaveCount(1);

  // Full set table retains discomfort and skips.
  await expect(app.region("Barbell Bench Press")).toContainText(
    "Stopped for discomfort",
  );
  await expect(app.region("Barbell Row")).toContainText("Skipped");

  // Back twice: Session -> Trend -> Exercises.
  await expect(page.locator(".fl-back")).toHaveText("Trend");
  await page.locator(".fl-back").click();
  await expect(app.heading("Barbell Bench Press")).toBeVisible();
  await page.locator(".fl-back").click();
  await expect(app.heading("History")).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe("#/exercises");
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const) {
  test(`Exercise trend chart keeps steady geometry across measures, tracks scrub, and supports keys (${width} × ${height})`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    await seed(app, seededState());
    await app.tab("History");
    await page.getByRole("link", { name: "Exercises" }).click();
    await app.button(/^Barbell Bench Press/).click();

    await expect(page.getByText("Drag to inspect")).toBeVisible();
    await expect(page.getByText(/62\.5 kg · \+2\.5 kg since/)).toBeVisible();

    const plot = page.getByRole("slider", { name: /by workout/ });
    const plotBefore = (await plot.boundingBox())!;
    const gridXBefore = await plot
      .locator(".fl-grid")
      .first()
      .getAttribute("x1");

    // Switch to Total work: lead line updates, plot top & axis box X stay steady!
    await page
      .getByRole("radiogroup", { name: "Measure" })
      .getByRole("radio", { name: "Total work" })
      .check();
    await expect(page.getByText(/total work ·/)).toBeVisible();
    const plotAfterWork = (await plot.boundingBox())!;
    const gridXAfterWork = await plot
      .locator(".fl-grid")
      .first()
      .getAttribute("x1");
    expect(Math.abs(plotAfterWork.y - plotBefore.y)).toBeLessThanOrEqual(1);
    expect(gridXAfterWork).toBe(gridXBefore);

    // Switch to Reps: still steady!
    await page
      .getByRole("radiogroup", { name: "Measure" })
      .getByRole("radio", { name: "Reps" })
      .check();
    await expect(page.getByText(/6 reps · unchanged since/)).toBeVisible();
    const plotAfterReps = (await plot.boundingBox())!;
    expect(Math.abs(plotAfterReps.y - plotBefore.y)).toBeLessThanOrEqual(1);

    // Keyboard navigation works (Home / End / ArrowLeft / ArrowRight).
    await plot.focus();
    await page.keyboard.press("Home");
    await expect(plot).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("ArrowRight");
    await expect(plot).toHaveAttribute("aria-valuenow", "2");
    await page.keyboard.press("End");
    await expect(plot).toHaveAttribute("aria-valuenow", "3");

    // Identical sets are grouped; stopped/partial sets remain ungrouped.
    const everySet = app.region("Every set");
    await expect(everySet).toContainText("4 sets of 60 kg × 6");
    await expect(everySet).toContainText("4 sets of 62.5 kg × 6");
    // Session 5 had discomfort on set 4 so it must NOT be merged.
    const latestRow = everySet.getByRole("listitem").first();
    await expect(latestRow).not.toContainText("4 sets of");

    expect(await fitsViewport(page)).toBe(true);
  });
}

test("Bodyweight-only exercise hides weight/work measures and shows reps trend", async ({
  app,
}) => {
  const { page } = app;
  await seed(app, seededState());
  await app.tab("History");
  await page.getByRole("link", { name: "Exercises" }).click();
  await app.button(/^Push-Up/).click();

  await expect(app.heading("Push-Up")).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Measure" })).toHaveCount(
    0,
  );
  await expect(page.getByText(/13 reps · \+1 rep since/)).toBeVisible();
});
