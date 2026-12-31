import type { Page } from "@playwright/test";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { State } from "../src/model";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

/* A name gets a line of its own before a word in it is broken. */

// The longest words that the library has.
const LONG = [
  "skullcrusher",
  "bodyweight-squat",
  "bulgarian-split-squat",
  "db-romanian-deadlift",
  "db-overhead-triceps-ext",
];
function trained(): State {
  const plan = handPlan(
    {
      Shoulders: LONG.map((id): [string, number] => [id, 2]),
      Hamstrings: LONG.slice(0, 3).map((id): [string, number] => [id, 2]),
    },
    { buildingPasses: 3 },
  );
  for (const [i, name] of ["Shoulders", "Hamstrings"].entries())
    plan.days[i].name = name;
  let state = start(fresh(plan, 1000), Date.now() - 7_200_000);
  for (const entry of state.active!.entries)
    entry.sets = entry.sets.map(() => ({ kg: 62.5, reps: 8, rir: 2 }));
  state = finish(state, Date.now() - 3_600_000);
  return state;
}

/** Words on more than one line that would fit on one of their own. */
const broken = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const parent = node.parentElement!;
      // A heading that is said once more below it is a pixel high.
      if (
        parent.closest(".fl-sr, .wk-sr, script, style") ||
        parent.getBoundingClientRect().height <= 1
      )
        continue;
      for (const word of node.textContent!.matchAll(/[^\s\-–/·]{3,}/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const parts = [...range.getClientRects()].filter((box) => box.width);
        const lines = new Set(parts.map((box) => Math.round(box.top)));
        const width = parts.reduce((sum, box) => sum + box.width, 0);
        if (lines.size > 1 && width <= innerWidth - 36)
          found.push(`${word[0]} in ${parent.className || parent.tagName}`);
      }
    }
    return found;
  });

for (const width of [320, 390])
  test(`no word of a name is broken at ${width} with text at 200%`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.addInitScript(() => {
      const large = () =>
        document.documentElement?.style.setProperty("font-size", "200%");
      large();
      addEventListener("DOMContentLoaded", large);
    });
    const state = trained();
    const load = async (state: State, app: App) => {
      await app.open();
      await app.chooseBackup({ name: "log.json", content: exportData(state) });
      await app.saved();
    };
    const whole = async (where: string) =>
      expect(await broken(page), where).toEqual([]);
    const go = (hash: string) =>
      page.evaluate((to) => void (location.hash = to), hash);

    await load(state, app);
    await expect(app.heading("Hamstrings")).toBeVisible();
    await whole("Today");
    // A wider phone has them side by side.
    if (width === 320) {
      await app.button(/^Workouts/).click();
      await whole("the week");
      await app.button("Close").click();
    }
    await page
      .locator(".td-lineup summary", { hasText: "EZ-Bar Skullcrusher" })
      .click();
    await app.button("Swap EZ-Bar Skullcrusher").click();
    await expect(app.sheet("Swap EZ-Bar Skullcrusher")).toBeVisible();
    await whole("a swap on Today");
    await app
      .button(/^Start with /)
      .first()
      .click();
    await expect(app.workout.screen).toBeVisible();
    await whole("the workout");
    await app.button("Set options").click();
    await app.button(/^Swap exercise/).click();
    await expect(app.button(/^Restore /)).toBeVisible();
    await whole("a swap that can be restored");
    await app.button("Close").click();
    await app.button(/Show all exercises/).click();
    await whole("the exercises of the workout");
    await app.button("Close").click();
    await app.button("Finish").click();
    await whole("Finish");
    await app.button("Skip this workout").click();
    await expect(app.heading("Hamstrings skipped")).toBeVisible();
    await whole("the summary");
    await app.button("Done").click();

    const [{ id }] = state.history;
    for (const [hash, title] of [
      ["#/history", "History"],
      ["#/exercises", "History"],
      [`#/session/${encodeURIComponent(id)}`, "Shoulders"],
      [`#/summary/${encodeURIComponent(id)}`, "Shoulders finished"],
      ["#/exercise/skullcrusher", "EZ-Bar Skullcrusher"],
    ]) {
      await go(hash);
      await expect(app.heading(title)).toBeVisible();
      await whole(hash);
    }
  });
