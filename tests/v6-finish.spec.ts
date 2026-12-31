import type { Page } from "@playwright/test";
import type { State } from "../src/model";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const HOUR = 3_600_000;

/** Words that stick out of the card they are in, or out of the screen. */
const cut = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const walker = document.createTreeWalker(
      document.querySelector("main")!,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const el = text.parentElement!;
      if (!text.textContent?.trim() || el.closest(".fl-sr")) continue;
      const card = el.closest(".fl-card") ?? document.body;
      const edge = card.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const box of range.getClientRects())
        if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5) {
          out.push(`${el.className || el.tagName}: ${text.textContent}`);
          break;
        }
    }
    return out;
  });

/** One finished workout with every kind of answer about how it felt. */
function answered(): State {
  const plan = handPlan(
    {
      "Upper + legs": [
        ["barbell-bench-press", 3],
        ["barbell-row", 3],
        ["romanian-deadlift", 3],
        ["db-lateral-raise", 2],
      ],
      Lower: [["back-squat", 3]],
    },
    { days: 2 },
  );
  const now = Date.now();
  let state = start(fresh(plan, now - 48 * HOUR), now - 24 * HOUR);
  for (const entry of state.active!.entries)
    entry.sets = entry.sets.map(() => ({ kg: 62.5, reps: 8, rir: 2 }));
  state.active!.feedback = {
    hamstrings: { workload: "right", pump: "good" },
    chest: { workload: "hard", pump: "high", discomfort: true },
    back: { workload: "easy", pump: "low", recovery: "sore" },
    side_delts: { discomfort: true },
  };
  state = finish(state, now - 23 * HOUR);
  return state;
}

/** The last week of a block, up to where `done` says stop. */
function throughBlock(done: (state: State) => boolean): State {
  const plan = handPlan(
    { Upper: [["barbell-bench-press", 2]], Lower: [["back-squat", 2]] },
    { buildingPasses: 2 },
  );
  let at = Date.now() - 20 * 24 * HOUR;
  let state = fresh(plan, at);
  while (!done(state)) {
    state = start(state, at);
    for (const entry of state.active!.entries)
      entry.sets = entry.sets.map(() => ({ kg: 60, reps: 6, rir: 2 }));
    state = finish(state, at + HOUR);
    at += 24 * HOUR;
  }
  return state;
}

const seed = async (app: App, state = answered()) => {
  await app.open();
  await app.chooseBackup({ name: "seed.json", content: exportData(state) });
  await app.tab("Today");
  await expect(app.page.locator("main h1")).toBeVisible();
  return state.history.at(-1)!.id;
};

for (const [width, height] of [
  [320, 568],
  [390, 844],
] as const)
  test(`no words are cut on History cards with 200% text at ${width} px`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    const id = await seed(app);
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    for (const [route, ready] of [
      [`session/${id}`, "How it felt"],
      [`summary/${id}`, "Best sets"],
    ] as const) {
      await page.evaluate((to) => (location.hash = `#/${to}`), route);
      await expect(app.region(ready)).toBeVisible();
      expect(await cut(page), route).toEqual([]);
    }
    await page.evaluate(() => (location.hash = "#/history"));
    await expect(app.heading("History")).toBeVisible();
    expect(await cut(page), "workouts").toEqual([]);
    await page.getByRole("link", { name: "Exercises" }).click();
    await expect(app.button(/^Barbell Bench Press/)).toBeVisible();
    expect(await cut(page), "exercises").toEqual([]);
  });

test("the summary replaces the sheet and the workout in one step", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.log(1, { kg: "60", rir: "2" });
  await app.button("Finish").click();
  const sheet = app.sheet("Finish early?");
  await expect(sheet).toBeVisible();
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      const now = `${document.querySelector("dialog[open]") ? "sheet" : "no sheet"}, ${
        document.querySelector(".workout") ? "workout" : "summary"
      }${document.querySelector(".is-leaving") ? ", leaving" : ""}`;
      if (seen.at(-1) !== now) seen.push(now);
    }).observe(document, { childList: true, subtree: true, attributes: true });
  });
  await sheet.getByRole("button", { name: /^Finish and skip/ }).click();
  await expect(app.button("Done")).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { seen: string[] }).seen),
  ).toEqual(["sheet, workout", "no sheet, summary"]);
  await expect(app.heading(/finished$/)).toBeFocused();

  // The sheet left nothing in the history: one Back is one screen.
  await page.goBack();
  await expect(page.locator(".workout")).toHaveCount(0);
  await expect(app.button("Done")).toHaveCount(0);
  await page.goForward();
  await expect(app.button("Done")).toBeVisible();
  await expect(page.locator(".workout")).toHaveCount(0);
});

test("the workout is stored before its summary shows", async ({ app }) => {
  const { page, setup, workout } = app;
  const [day] = await setup.shortPlan(1);
  await app.start(day.name);
  await workout.log(1, { kg: "60", rir: "2" });
  await app.button("Finish").click();
  const sheet = app.sheet("Finish early?");
  await expect(sheet).toBeVisible();
  // The summary is drawn once ahead of time, and leaves nothing behind.
  await page.waitForTimeout(700);
  await expect(page.locator(".fl-summary")).toHaveCount(0);
  await page.evaluate(() => {
    const order: string[] = [];
    Object.assign(window, { order });
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (...args) {
      this.transaction.addEventListener("complete", () => order.push("stored"));
      return put.apply(this, args);
    };
    new MutationObserver((_, watch) => {
      if (!document.querySelector(".fl-summary")) return;
      order.push("shown");
      watch.disconnect();
    }).observe(document.body, { childList: true, subtree: true });
  });
  await sheet.getByRole("button", { name: /^Finish and skip/ }).click();
  await expect(app.button("Done")).toBeVisible();
  await expect(app.region("Best sets")).toBeVisible();
  const order = await page.evaluate(
    () => (window as unknown as { order: string[] }).order,
  );
  expect(order[0]).toBe("stored");
  expect(order).toContain("shown");
});

test("the summary of a deload workout", async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  const lighter = throughBlock((s) => !!s.history.at(-1)?.deload);
  expect(lighter.blockComplete).toBe(false);
  const id = await seed(app, lighter);
  await page.evaluate((to) => (location.hash = `#/summary/${to}`), id);
  await expect(app.heading("Day Upper finished")).toBeVisible();
  await expect(page.locator(".fl-eyebrow")).toHaveText(
    / · Deload \(lighter week\)$/,
  );
  await expect(app.region("Next workout")).toContainText("Lower");
  // Lighter on purpose, so it is not held against the last workout.
  await expect(app.region("Best sets")).not.toContainText(/Unchanged|[+−]\d/);
});

test("the summary of the last workout of a block", async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  const id = await seed(
    app,
    throughBlock((s) => s.blockComplete),
  );
  await page.evaluate((to) => (location.hash = `#/summary/${to}`), id);
  await expect(app.region("Block complete")).toBeVisible();
  await expect(app.region("Next workout")).toHaveCount(0);
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  expect(await cut(page)).toEqual([]);
  await app.button("Done").click();
  await expect(app.heading("Block complete")).toBeVisible();
});

test("what did not change is said once, above the best sets", async ({
  app,
}) => {
  const { page } = app;
  const state = throughBlock((s) => s.history.length === 3);
  const id = await seed(app, state);
  await page.evaluate((to) => (location.hash = `#/summary/${to}`), id);
  const best = app.region("Best sets");
  await expect(best).toContainText("Same as last time");
  await expect(best.getByRole("listitem")).toHaveText(/60 kg × 6$/);
});
