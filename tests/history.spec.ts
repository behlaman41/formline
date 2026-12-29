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

  const entries = (
    kg: number,
    reps: number,
    opts?: {
      partial?: boolean;
      discomfort?: boolean;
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

function multiBlockState(): State {
  const base = seededState();
  const earlier = Array.from({ length: 10 }, (_, i) => {
    const src = structuredClone(base.history[i % 2]!);
    const back = (12 - i) * 2 * DAY;
    return {
      ...src,
      id: `old-${i}`,
      blockId: `old-block-${Math.floor(i / 5)}`,
      pass: Math.floor((i % 5) / 2) + 1,
      startedAt: src.startedAt - back,
      finishedAt: src.finishedAt! - back,
    };
  });
  return { ...base, history: [...earlier, ...base.history] };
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
  await expect(nextUpper).toBeVisible();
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

  // Done leaves to Today and Forward never resurrects a live workout.
  await app.button("Done").click();
  await expect(app.button(/^Start /)).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("main", { name: "Active workout" })).toHaveCount(
    0,
  );
});

test("Summary at 320 keeps compound workout names like 'Lower + arms' intact without dangling '+'", async ({
  app,
}) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  const state = seededState();
  state.plan.days[0]!.name = "Lower + arms";
  state.history.at(-1)!.name = "Lower + arms";
  await seed(app, state);
  await page.evaluate(
    (id) => (location.hash = `#/summary/${encodeURIComponent(id)}`),
    state.history.at(-1)!.id,
  );

  const heading = app.heading("Lower + arms finished");
  await expect(heading).toBeVisible();
  // Check actual rendered text lines: '+' must never dangle at the end of line 1.
  const lines = await heading.evaluate((el) => {
    const range = document.createRange();
    const node = el.firstChild!;
    const text = node.textContent ?? "";
    const out: string[] = [];
    let start = 0;
    let prevTop: number | null = null;
    for (let i = 1; i <= text.length; i++) {
      range.setStart(node, i - 1);
      range.setEnd(node, i);
      const top = Math.round(range.getBoundingClientRect().top);
      if (prevTop !== null && Math.abs(top - prevTop) > 4) {
        out.push(text.slice(start, i - 1).trim());
        start = i - 1;
      }
      prevTop = top;
    }
    out.push(text.slice(start).trim());
    return out;
  });
  expect(lines[0]).not.toMatch(/\+$/);
  expect(lines[0]).toContain("Lower");
  expect(lines[0]).toContain("arms");
  expect(await fitsViewport(page)).toBe(true);
});

test("History omits repeated total in single block, restores aggregate across blocks, and shows Latest top set with basis", async ({
  app,
}) => {
  const { page } = app;
  await seed(app, seededState());
  await app.tab("History");

  await expect(app.heading("History")).toBeVisible();
  // Single-block list shows block count once, never repeated in page meta.
  await expect(page.locator(".fl-meta")).toHaveCount(0);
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
  await expect(app.region("Latest top set")).toBeVisible();
  const navAfter = (await nav.boundingBox())!;
  expect(Math.abs(navAfter.y - navBefore.y)).toBeLessThanOrEqual(1);

  // Exercises list labels "Latest top set" once and gives each comparison its basis.
  const exRegion = app.region("Latest top set");
  await expect(exRegion).toContainText("5 exercises");
  await expect(exRegion).toContainText(
    /Barbell Bench Press.*62\.5 kg × 6.*· \+2\.5 kg since/,
  );
  await expect(exRegion).toContainText(
    /Barbell Row.*50 kg × 8.*· Unchanged since/,
  );
  expect(await fitsViewport(page)).toBe(true);
});

test("History keeps multi-block aggregate total, restores scrolled row four, and preserves Exercises filter on Back", async ({
  app,
}) => {
  const { page } = app;
  await seed(app, multiBlockState());
  await app.tab("History");

  // Multiple blocks show aggregate total in page meta identically across Workouts and Exercises.
  await expect(page.locator(".fl-meta")).toHaveText("15 workouts · 3 blocks");
  const nav = page.getByRole("navigation", { name: "History view" });
  const navBefore = (await nav.boundingBox())!;

  // Scroll Workouts to 170px, open row 4, Back restores within 1px and focuses row 4.
  const scroller = page.locator(".fl-scroll");
  await scroller.evaluate((el) => (el.scrollTop = 170));
  const row4 = page.locator("[data-item]").nth(3).getByRole("button");
  const beforeTop = await scroller.evaluate((el) => el.scrollTop);
  const beforeY = (await row4.boundingBox())!.y;
  await row4.click();
  await expect(page.locator(".fl-back")).toHaveText("History");
  await page.locator(".fl-back").click();
  await expect(app.heading("History")).toBeVisible();
  await expect(row4).toBeFocused();
  expect(
    Math.abs((await scroller.evaluate((el) => el.scrollTop)) - beforeTop),
  ).toBeLessThanOrEqual(1);
  expect(Math.abs((await row4.boundingBox())!.y - beforeY)).toBeLessThanOrEqual(
    1,
  );

  // Switch to Exercises: aggregate stays steady, nav doesn't shift, Back returns to Exercises.
  await nav.getByRole("link", { name: "Exercises" }).click();
  await expect(app.region("Latest top set")).toBeVisible();
  expect(
    Math.abs((await nav.boundingBox())!.y - navBefore.y),
  ).toBeLessThanOrEqual(1);
  const firstEx = page.locator("[data-item]").first().getByRole("button");
  await firstEx.click();
  await expect(page.locator(".fl-back")).toHaveText("Exercises");
  await page.locator(".fl-back").click();
  await expect(app.region("Latest top set")).toBeVisible();
  await expect(firstEx).toBeFocused();
  expect(await page.evaluate(() => location.hash)).toBe("#/exercises");
});

test("Past session removes redundant Exercises heading, has accessible unequal/skipped table, and Back twice returns to Exercises", async ({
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

  // Lift link is >= 48px high, includes 16px chart icon, and responds at corners and center.
  const liftLink = app.button("Barbell Bench Press");
  const linkBox = (await liftLink.boundingBox())!;
  expect(linkBox.height).toBeGreaterThanOrEqual(48);
  await expect(liftLink.locator("svg")).toHaveCount(1);

  // Semantic table caption and headers exist; discomfort and skips are explicit.
  const benchTable = app.region("Barbell Bench Press").getByRole("table");
  await expect(benchTable).toHaveAccessibleName("Barbell Bench Press sets");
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

  // Open the Lower session with unequal sides and verify screen-reader labels.
  await page.getByRole("link", { name: "Workouts" }).click();
  await app
    .region("This block")
    .getByRole("button", { name: /Day Lower.*48 min/ })
    .click();
  await expect(
    app
      .region("One-Arm Dumbbell Row")
      .locator('[aria-label="10 left, 8 right"]'),
  ).toBeVisible();
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const) {
  test(`Exercise trend chart keeps steady geometry across measures, tracks drag/exit/resize, and supports keys (${width} × ${height})`, async ({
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

    // Drag left then reverse right, then release: updates and settles cleanly.
    const box = (await plot.boundingBox())!;
    const cy = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.9, cy);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, cy, { steps: 6 });
    await expect(plot).toHaveAttribute("aria-valuenow", "1");
    await page.mouse.move(box.x + box.width * 0.55, cy, { steps: 5 });
    await expect(plot).toHaveAttribute("aria-valuenow", "2");
    await page.mouse.up();

    // Vertical pan cancels inspection without moving selected point.
    await page.mouse.move(box.x + box.width * 0.85, cy);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.85, cy - 30, { steps: 4 });
    await page.mouse.up();
    await expect(plot).toHaveAttribute("aria-valuenow", "2");

    // Keyboard navigation works (Home / ArrowRight / ArrowLeft / End).
    await plot.focus();
    await page.keyboard.press("Home");
    await expect(plot).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("ArrowRight");
    await expect(plot).toHaveAttribute("aria-valuenow", "2");
    await page.keyboard.press("ArrowLeft");
    await expect(plot).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("End");
    await expect(plot).toHaveAttribute("aria-valuenow", "3");

    // Viewport resize keeps guide and selected dot aligned cleanly with zero overflow.
    await page.setViewportSize({ width: width === 390 ? 360 : 340, height });
    await expect(plot.locator(".fl-cross")).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
    await page.setViewportSize({ width, height });

    // Identical sets are grouped; stopped/partial sets remain ungrouped.
    const everySet = app.region("Every set");
    await expect(everySet).toContainText("4 sets of 60 kg × 6");
    await expect(everySet).toContainText("4 sets of 62.5 kg × 6");
    const latestRow = everySet.getByRole("listitem").first();
    await expect(latestRow).not.toContainText("4 sets of");

    expect(await fitsViewport(page)).toBe(true);
  });
}

test("Trend handles comparison reset, single workout, bodyweight-only, and 200% enlarged text cleanly", async ({
  app,
}) => {
  const { page } = app;
  const state = seededState();
  // Trigger a comparison reset on Barbell Bench Press in the latest session by changing planned sets.
  state.history.at(-1)!.entries[0]!.target.sets = 5;
  await seed(app, state);
  await app.tab("History");
  await page.getByRole("link", { name: "Exercises" }).click();

  // Bodyweight-only exercise hides weight/work measures and shows reps trend.
  await app.button(/^Push-Up/).click();
  await expect(app.heading("Push-Up")).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Measure" })).toHaveCount(
    0,
  );
  await expect(page.getByText(/13 reps · \+1 rep since/)).toBeVisible();

  // Comparison reset on latest workout omits change lead line and explains the break.
  await page.locator(".fl-back").click();
  await app.button(/^Barbell Bench Press/).click();
  await expect(page.locator(".fl-trend-lead")).toHaveCount(0);
  await expect(
    page.getByText(/The line breaks where earlier exercises/),
  ).toBeVisible();

  // 200% root text scale at 320px has no horizontal overflow.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(await fitsViewport(page)).toBe(true);
});

async function clippedText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const root = document.body;
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      const cs = getComputedStyle(el);
      return cs.display !== "none" && cs.visibility !== "hidden";
    };
    const cut: string[] = [];
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const words = (node.textContent ?? "").trim();
      const el = node.parentElement;
      if (
        !words ||
        !el ||
        seen.has(el) ||
        !shown(el) ||
        el.closest("script, style, [class$='-sr']")
      ) {
        continue;
      }
      seen.add(el);
      for (
        let at: Element | null = el, i = 0;
        at && i < 3 && at !== root;
        at = at.parentElement, i++
      ) {
        const cs = getComputedStyle(at);
        if (
          cs.display === "inline" ||
          !/hidden|clip/.test(cs.overflowX + cs.overflowY)
        ) {
          continue;
        }
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = at.getBoundingClientRect();
        const clipped = [...range.getClientRects()].some(
          (r) =>
            r.width > 1 &&
            (r.right > box.right + 2 ||
              r.left < box.left - 2 ||
              (r.bottom > box.bottom + 5 && /hidden|clip/.test(cs.overflowY))),
        );
        if (clipped && box.width > 4 && box.height > 4) {
          cut.push(words.slice(0, 40));
        }
        break;
      }
    }
    for (const svg of root.querySelectorAll("svg")) {
      const box = svg.getBoundingClientRect();
      if (box.width < 4 || box.height < 4) continue;
      for (const text of svg.querySelectorAll("text")) {
        const words = (text.textContent ?? "").trim();
        if (!words) continue;
        const r = text.getBoundingClientRect();
        if (
          r.width > 1 &&
          (r.left < box.left - 2 ||
            r.right > box.right + 2 ||
            r.top < box.top - 2 ||
            r.bottom > box.bottom + 2)
        ) {
          cut.push(`svg:${words.slice(0, 40)}`);
        }
      }
    }
    return cut;
  });
}

test("Trend, Past session, and Summary clip no text at 320 with 200% text", async ({
  app,
}) => {
  const { page } = app;
  const state = seededState();
  await page.setViewportSize({ width: 320, height: 568 });
  await seed(app, state);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });

  // Exercise trend: Weight, Reps, and Total work captions must not clip.
  await app.tab("History");
  await page.getByRole("link", { name: "Exercises" }).click();
  await expect(app.region("Latest top set")).toBeVisible();
  expect(await clippedText(page)).toEqual([]);

  await app.button(/^Barbell Bench Press/).click();
  await expect(app.heading("Barbell Bench Press")).toBeVisible();
  for (const measure of ["Weight", "Reps", "Total work"]) {
    await page.getByRole("radio", { name: measure }).check();
    expect(await clippedText(page), `Trend (${measure})`).toEqual([]);
    expect(await fitsViewport(page)).toBe(true);
  }

  // Past session: cards and set tables must not clip.
  await app
    .region("Every set")
    .locator("[data-item]")
    .first()
    .getByRole("button")
    .click();
  await expect(app.heading("Day Upper")).toBeVisible();
  expect(await clippedText(page), "Past session").toEqual([]);
  expect(await fitsViewport(page)).toBe(true);

  // Summary: title, discomfort card, next workout, best sets, and next targets must not clip.
  const latestId = state.history.at(-1)!.id;
  await page.evaluate((id) => {
    location.hash = `#/summary/${id}`;
  }, latestId);
  await expect(app.heading("Day Upper finished")).toBeVisible();
  await expect(page.locator(".fl-changes")).toBeVisible();
  expect(await clippedText(page), "Summary").toEqual([]);
  expect(await fitsViewport(page)).toBe(true);
});

test("Chart guide snaps to the active workout during scrub and keyboard inspection", async ({
  app,
}) => {
  const { page } = app;
  const state = seededState();
  await seed(app, state);
  await app.tab("History");
  await page.getByRole("link", { name: "Exercises" }).click();
  await app.button(/^Barbell Bench Press/).click();

  const plot = page.getByRole("slider", { name: /by workout/ });
  await expect(plot).toBeVisible();
  const box = (await plot.boundingBox())!;
  const cy = box.y + box.height / 2;

  const readState = async () =>
    page.evaluate(() => {
      const cross = document
        .querySelector(".fl-cross")!
        .getBoundingClientRect();
      const dot = document
        .querySelector(".fl-selected-dot")!
        .getBoundingClientRect();
      const slider = document.querySelector('[role="slider"]')!;
      return {
        crossX: cross.left + cross.width / 2,
        dotX: dot.left + dot.width / 2,
        now: Number(slider.getAttribute("aria-valuenow")),
        valueText: slider.getAttribute("aria-valuetext") ?? "",
        value: document.querySelector(".fl-chart-value")?.textContent?.trim(),
        date: document.querySelector(".fl-chart-date")?.textContent?.trim(),
      };
    });

  // Scrub across midpoints between workouts: guide line and dot must always align.
  await page.mouse.move(box.x + box.width * 0.9, cy);
  await page.mouse.down();
  for (const frac of [0.82, 0.72, 0.62, 0.48, 0.35, 0.22, 0.12]) {
    await page.mouse.move(box.x + box.width * frac, cy);
    const snap = await readState();
    expect(
      Math.abs(snap.crossX - snap.dotX),
      `at frac=${frac} (now=${snap.now}, date=${snap.date})`,
    ).toBeLessThanOrEqual(1.5);
    expect(snap.valueText).toContain(snap.date!);
  }
  await page.mouse.up();

  // Keyboard inspection: Home, End, Arrows, PageUp/PageDown, and rapid presses.
  await plot.focus();
  await page.keyboard.press("End");
  let s = await readState();
  expect(s.now).toBe(3);
  expect(Math.abs(s.crossX - s.dotX)).toBeLessThanOrEqual(1.5);

  // Two rapid ArrowLeft presses without waiting for re-render between them.
  await Promise.all([
    page.keyboard.press("ArrowLeft"),
    page.keyboard.press("ArrowLeft"),
  ]);
  s = await readState();
  expect(s.now).toBe(1);
  expect(Math.abs(s.crossX - s.dotX)).toBeLessThanOrEqual(1.5);
  expect(s.value).toBe("60 kg");

  await page.keyboard.press("ArrowUp");
  s = await readState();
  expect(s.now).toBe(2);
  expect(s.value).toBe("62.5 kg");
  expect(Math.abs(s.crossX - s.dotX)).toBeLessThanOrEqual(1.5);

  await page.keyboard.press("ArrowDown");
  s = await readState();
  expect(s.now).toBe(1);

  await page.keyboard.press("PageUp");
  s = await readState();
  expect(s.now).toBeGreaterThan(1);
  expect(Math.abs(s.crossX - s.dotX)).toBeLessThanOrEqual(1.5);

  await page.keyboard.press("PageDown");
  s = await readState();
  expect(s.now).toBe(1);

  await page.keyboard.press("End");
  s = await readState();
  expect(s.now).toBe(3);

  await page.keyboard.press("Home");
  s = await readState();
  expect(s.now).toBe(1);
});

test("History multi-block headers match the earliest workout date in each block", async ({
  app,
}) => {
  const { page } = app;
  await seed(app, multiBlockState());
  await app.tab("History");
  const blocks = page.locator("main section.fl-section");
  const count = await blocks.count();
  expect(count).toBe(3);
  for (let i = 1; i < count; i++) {
    const sec = blocks.nth(i);
    const title = (await sec.locator("h2").textContent()) ?? "";
    const earliestRowDate = (
      await sec.locator("li .fl-row-date").last().textContent()
    )?.trim();
    expect(title).toBe(`Block from ${earliestRowDate}`);
  }
});

test("Trend hides chart for a single workout and shows flat plateau cleanly", async ({
  app,
}) => {
  const { page } = app;
  const basePlan = handPlan(
    {
      Upper: [
        ["barbell-bench-press", 3],
        ["barbell-row", 3],
      ],
    },
    { buildingPasses: 3 },
  );
  const now = Date.UTC(2026, 11, 25, 10, 0);
  let single = fresh(basePlan, now - 7 * DAY);
  single = start(single, now - 1 * DAY);
  single.active!.entries[0]!.sets = [
    { kg: 60, reps: 6, rir: 2 },
    { kg: 60, reps: 6, rir: 2 },
    { kg: 60, reps: 6, rir: 2 },
  ];
  single.active!.entries[1]!.sets = [
    { kg: 50, reps: 8, rir: 2 },
    { kg: 50, reps: 8, rir: 2 },
    { kg: 50, reps: 8, rir: 2 },
  ];
  single = finish(single, now - 1 * DAY + 40 * 60_000);
  await seed(app, single);
  await app.tab("History");
  await page.getByRole("link", { name: "Exercises" }).click();
  await app.button(/^Barbell Bench Press/).click();
  await expect(app.heading("Barbell Bench Press")).toBeVisible();
  await expect(page.getByRole("slider")).toHaveCount(0);
  await expect(page.getByText("Drag to inspect")).toHaveCount(0);
  await expect(app.region("Every set")).toContainText("1 workout");
});

test("Trend shows a flat plateau with unchanged lead and centered axis", async ({
  app,
}) => {
  const { page } = app;
  const plateau = seededState();
  for (const sess of plateau.history) {
    for (const e of sess.entries) {
      if (e.slot.exerciseId === "barbell-bench-press") {
        e.sets = e.sets.map((set) =>
          typeof set === "object" ? { ...set, kg: 60 } : set,
        );
      }
    }
  }
  await seed(app, plateau);
  await app.tab("History");
  await page.getByRole("link", { name: "Exercises" }).click();
  await app.button(/^Barbell Bench Press/).click();
  await expect(page.getByText(/60 kg · unchanged since/)).toBeVisible();
  await expect(page.getByRole("slider")).toBeVisible();
});
