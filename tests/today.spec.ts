import type { Page } from "@playwright/test";
import type { LoggedSet, SessionFeedback, State } from "../src/model";
import { exercise } from "../src/model";
import { reviewVolume } from "../src/progression";
import { finish, fresh, start } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import type { App } from "./support/app";
import { expect, test } from "./support/test";

const DAY = 86_400_000;

/** Three short days with `count` workouts logged, two days apart. */
function trained(count: number, felt: SessionFeedback): State {
  const now = Date.now();
  const plan = handPlan(
    {
      Push: [
        ["barbell-bench-press", 4],
        ["db-lateral-raise", 4],
      ],
      Pull: [
        ["barbell-row", 4],
        ["lat-pulldown", 4],
      ],
      Legs: [
        ["back-squat", 4],
        ["lying-leg-curl", 4],
      ],
    },
    { buildingPasses: 4 },
  );
  let state = fresh(plan, now - (2 * count + 1) * DAY);
  for (let i = 0; i < count && !reviewVolume(state).offers.length; i++) {
    const at = now - 2 * (count - i) * DAY;
    state = start(state, at);
    for (const entry of state.active!.entries) {
      const set: LoggedSet = {
        kg: 40,
        reps: entry.target.reps,
        rir: entry.target.rir,
      };
      entry.sets = entry.sets.map(() => ({ ...set }));
      const muscle = exercise(entry.slot.exerciseId).muscleGroup;
      state.active!.feedback[muscle] = felt;
      if (i >= plan.days.length && felt.workload === "hard")
        state.active!.recovery[muscle] = "sore";
    }
    state = finish(state, at + 3_000_000);
  }
  return state;
}

const steady: SessionFeedback = { workload: "right", discomfort: false };
const sore: SessionFeedback = {
  workload: "hard",
  discomfort: false,
};

async function open(app: App, state: State) {
  await app.open();
  await app.chooseBackup({
    name: "seed.json",
    content: exportData(state),
  });
  await app.tab("Today");
  await expect(app.button(/^Start /)).toBeVisible();
}

const week = (page: Page) => page.getByRole("list", { name: /^Workouts, / });

test("the first set's extra rep is explained once, until that set is logged", async ({
  app,
}) => {
  const { page, workout } = app;
  await open(app, trained(6, steady));
  const targets = app.region("Targets");
  const rows = targets.locator("summary");
  // Closed, a row is the target alone. Nothing above the list explains it.
  await expect(rows.first()).toHaveText(/4 × \d+\s*$/);
  expect(await targets.innerText()).not.toMatch(/optional|\bor \d/);

  // Opened, it says what must stay in reserve, and says it once.
  await rows.first().click();
  const opened = targets.getByRole("group").first().locator(".nt-body");
  await expect(opened).toContainText(
    /in reserve, even if you try \d+ on set\s1/,
  );
  expect((await opened.innerText()).match(/reserve/g)).toHaveLength(1);
  expect((await targets.innerText()).match(/set\s1\b/g)).toHaveLength(1);

  // It was for that set. The next lift still has its own to come.
  await app.button(/^Start /).click();
  await workout.log(1, { kg: "42.5", rir: "2" });
  await app.button(/^Today, workout/).click();
  await rows.first().click();
  await expect(opened).toContainText("Stop with 2 in reserve.");
  await expect(opened).not.toContainText("even if you try");
  await rows.nth(1).click();
  await expect(
    targets.getByRole("group").nth(1).locator(".nt-body"),
  ).toContainText("even if you try");
  await expect(page.getByText("1 of 4 logged")).toBeVisible();
});

test("a finished block shows its weeks and totals", async ({ app }) => {
  await open(app, trained(15, steady));
  await expect(app.heading("Block complete")).toBeVisible();
  await expect(app.page.locator(".td-marks > span")).toHaveCount(5);
  await expect(
    app.page.getByText(/^4 weeks and a deload \(lighter week\) · .+ to .+$/),
  ).toBeVisible();
  await expect(app.page.getByText(/^15 workouts$/)).toBeVisible();
  await expect(app.page.getByText(/^\d+ sets$/)).toBeVisible();
});

test("changing the plan before the next block leads back to that block", async ({
  app,
}) => {
  const { page, editor } = app;
  await open(app, trained(15, steady));
  await app.button("Edit the plan first").click();
  const [first] = await editor.dayNames();
  const day = await editor.openDay(first);
  await day.rename("Heavy day");
  await app.sheet("Heavy day").getByRole("button", { name: "Done" }).click();
  await app.button("Save changes").click();
  await expect(app.heading("Block complete")).toBeVisible();
  await expect(page).toHaveURL(/#\/today$/);
  await app.button("Start next block").click();
  await expect(app.button("Start Heavy day")).toBeVisible();

  // From Plan, the same edit ends on Plan as ever.
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  await app.button("Save changes").click();
  await expect(app.region("Workouts")).toBeVisible();
});

test("the week keeps its numbers, and a done day leads to its log and back", async ({
  app,
}) => {
  const { page } = app;
  await open(app, trained(1, steady));
  await expect(week(page).getByRole("listitem")).toHaveText([
    /^Day 1/,
    /^Day 2.*Next.*Day Pull/,
    /^Day 3/,
  ]);
  const done = week(page).getByRole("button", { name: /Day Push.*Done/ });
  await done.click();
  await expect(app.region("Barbell Bench Press")).toBeVisible();
  await app.button("Today").click();
  await expect(done).toBeFocused();
  await expect(app.button("Start Day Pull")).toBeVisible();
});

test("set changes are announced beside the week and wait for an answer", async ({
  app,
}) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  await open(app, trained(12, sore));
  const link = app.button(/^\d suggested set changes?$/);
  await expect(link).toBeInViewport({ ratio: 1 });
  const count = parseInt((await link.innerText()).match(/\d+/)![0]);
  const offers = app.region("Suggested set changes").getByRole("group");
  await expect(offers).toHaveCount(count);

  await link.click();
  const heading = page.getByRole("heading", { name: "Suggested set changes" });
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(heading).toBeFocused();
  // What would change, why, and both answers, together.
  const offer = offers.first();
  await expect(offer.getByRole("heading")).toHaveText(
    /^.+ on Day \w+: 4 to 3 sets$/,
  );
  await expect(offer).toContainText("stayed sore twice in a row");
  await expect(offer.getByRole("button")).toHaveText([
    "Remove one set",
    "Keep 4 sets",
  ]);

  // The link counts what is still open, not what was answered.
  await offer.getByRole("button", { name: "Keep 4 sets" }).click();
  await expect(link).toHaveText(new RegExp(`^${count - 1} suggested`));
  await offer.getByRole("button", { name: "Undo" }).click();
  await expect(link).toHaveText(new RegExp(`^${count} suggested`));

  // Nothing is decided by training first, nor by closing the app.
  await app.button(/^Start /).click();
  await app.button(/^Today, workout/).click();
  await expect(offers).toHaveCount(0);
  await app.reload();
  await app.button(/^Today, workout/).click();
  await app.button("Discard workout").click();
  await app
    .sheet("Discard this workout?")
    .getByRole("button", { name: "Discard workout" })
    .click();
  await expect(offers).toHaveCount(count);
});

test.describe("an answered offer", () => {
  test.use({
    reducedMotion: "no-preference",
    contextOptions: { reducedMotion: "no-preference" },
  });
  test("keeps its height while Undo comes and goes", async ({ app }) => {
    await open(app, trained(12, sore));
    const offer = app.page.locator(".td-offer").first();
    await offer.getByRole("button", { name: "Keep 4 sets" }).waitFor();
    const heights = await offer.evaluate(async (node) => {
      const seen = new Set<string>();
      const look = () =>
        seen.add(node.getBoundingClientRect().height.toFixed());
      look();
      node.querySelectorAll("button")[1].click();
      const until = performance.now() + 14_000;
      let after = 0;
      // Undo stays for ten seconds, and then a moment longer to see it go.
      while (performance.now() < until && after < 30) {
        await new Promise((done) => requestAnimationFrame(done));
        look();
        if (node.querySelector(".td-answered")) after++;
      }
      return [...seen];
    });
    expect(heights).toHaveLength(1);
    await expect(offer.locator(".ui-status")).toHaveCount(0);
    await expect(offer.locator(".td-answered")).toHaveText("Kept 4 sets");
  });
});

test("a discard that is interrupted keeps the workout as it was", async ({
  app,
}) => {
  const { page, workout } = app;
  await open(app, trained(3, steady));
  await app.button(/^Start /).click();
  await workout.log(1, { kg: "42.5", rir: "2" });
  await app
    .button(/^Next exercise|^Dumbbell Lateral Raise/)
    .first()
    .click();
  await workout.fill({ kg: "7.5", reps: "11", rir: "1" });
  await app.button(/^Today, workout/).click();

  const discard = app.button("Discard workout");
  const ask = app.sheet("Discard this workout?");
  // The question's place in the history follows a moment later. A reload in that
  // same instant, which no hand can do, makes Chrome miscount and leave the app.
  const placed = async () => {
    await expect
      .poll(() => page.evaluate(() => history.state?.formline?.layer))
      .toBe(1);
    await page.waitForTimeout(150);
  };
  const dismissals = [
    () => page.keyboard.press("Escape"),
    () => page.goBack(),
    () => page.mouse.click(10, 10),
    () => ask.getByRole("button", { name: "Cancel" }).click(),
  ];
  for (const dismiss of dismissals) {
    await discard.click();
    await expect(ask).toBeVisible();
    await placed();
    await dismiss();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(discard).toBeFocused();
    // A second tap in the same spot straight away is taken for a slip.
    await page.waitForTimeout(400);
  }
  // Asked again and again, faster than it can leave.
  for (let i = 0; i < 6; i++)
    await page.keyboard.press(i % 2 ? "Escape" : "Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Closing the app over the question answers nothing.
  await discard.click();
  await expect(ask).toBeVisible();
  await placed();
  await app.reload();

  // The same lift, with what was typed and not logged yet.
  await expect(app.heading("Dumbbell Lateral Raise")).toBeVisible();
  await expect(workout.weight).toHaveValue("7.5");
  await expect(workout.effort("1")).toHaveAttribute("aria-pressed", "true");
  await app.button(/^Today, workout/).click();
  await expect(app.region("Targets")).toContainText("1 of 4 logged");
});

test("a swap made from the preview shows in its row, under the same edge", async ({
  app,
}) => {
  const { page } = app;
  await open(app, trained(3, steady));
  const tile = week(page).getByRole("button", { name: /Day Pull/ });
  await tile.click();
  const preview = app.sheet("Preview · Day Pull");
  const lift = preview.getByRole("group").first();
  await lift.locator("summary").click();
  const edge = async () =>
    Math.round((await page.locator("dialog .ui-panel").boundingBox())!.y);
  const top = await edge();
  await lift.getByRole("button", { name: "Swap Barbell Row" }).click();
  const swap = app.sheet("Swap Barbell Row");
  await expect(swap).toBeVisible();
  expect(await edge()).toBe(top);

  await swap.locator(".swap-choices button").first().click();
  await expect(preview).toBeVisible();
  expect(await edge()).toBe(top);
  await expect(lift.locator("summary")).not.toContainText("Barbell Row");
  const said = preview.locator(".ui-status");
  await expect(said).toContainText("Barbell Row");
  await said.getByRole("button", { name: "Undo" }).click();
  await expect(lift.locator("summary")).toContainText("Barbell Row");
  await preview.getByRole("button", { name: "Close" }).click();
  await expect(tile).toBeFocused();
  await expect(app.button("Start Day Push")).toBeVisible();
});

test("a lift opened and closed quickly ends as last asked, and stays put", async ({
  app,
}) => {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(app, trained(3, steady));
  const targets = app.region("Targets");
  for (const row of [
    targets.locator("summary").first(),
    targets.locator("summary").last(),
  ]) {
    const { y } = (await row.boundingBox())!;
    // Each tap lands while the last one is still moving.
    for (let i = 0; i < 5; i++)
      await row.click({ force: true, noWaitAfter: true });
    await expect(row.locator("..")).toHaveAttribute("open", "");
    await expect(row).toBeFocused();
    await row.press("Enter");
    await expect(row.locator("..")).not.toHaveAttribute("open", "");
    await expect(row).toBeFocused();
    await page.waitForTimeout(300);
    expect((await row.boundingBox())!.y).toBeCloseTo(y, 0);
  }
});

test("a lift that was just tapped is the one under the finger, before anything is drawn", async ({
  app,
}) => {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(app, trained(3, steady));
  const row = app.region("Targets").locator("summary").first();
  await row.scrollIntoViewIfNeeded();
  const under = await row.evaluate(async (row: HTMLElement) => {
    const frame = () => new Promise(requestAnimationFrame);
    const { left, top, width, height } = row.getBoundingClientRect();
    const mine: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      row.click();
      const hit = document.elementFromPoint(left + width / 2, top + height / 2);
      mine.push(row.contains(hit));
      // The rows below are on their way by the next tap.
      await frame();
      await frame();
    }
    return mine;
  });
  expect(under).toEqual(Array(6).fill(true));
});

/** Every lift that does not answer 1 px inside one of its corners. */
const deafCorners = (page: Page) =>
  page
    .getByRole("region", { name: "Targets" })
    .locator("summary")
    .evaluateAll((rows) =>
      rows.flatMap((row, i) => {
        row.scrollIntoView({ block: "center" });
        const { left, right, top, bottom } = row.getBoundingClientRect();
        return [
          [left + 1, top + 1],
          [right - 1, top + 1],
          [left + 1, bottom - 1],
          [right - 1, bottom - 1],
        ].flatMap(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          // Desktop WebKit draws its scroll bar over the right edge.
          return row.contains(hit) ||
            (x > left + 1 && hit?.matches(".fl-scroll"))
            ? []
            : [`${i + 1}: ${hit?.className || hit?.tagName}`];
        });
      }),
    );

for (const [width, height, text] of [
  [390, 844, 1],
  [320, 568, 1],
  [320, 568, 2],
])
  test(`a lift answers up to its corners at ${width} × ${height}, text × ${text}`, async ({
    app,
  }) => {
    const { page, workout } = app;
    await page.setViewportSize({ width, height });
    await open(app, trained(6, steady));
    const enlarge = () =>
      page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size * 100}%`;
      }, text);
    await enlarge();
    const targets = app.region("Targets");

    // Really tapped, right below what is above the list.
    const row = targets.getByRole("group").first();
    for (const side of ["left", "right"] as const) {
      await row.locator("summary").scrollIntoViewIfNeeded();
      const box = (await row.locator("summary").boundingBox())!;
      const x = side === "left" ? box.x + 1 : box.x + box.width - 1;
      const bar = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)!.matches(".fl-scroll"),
        [x, box.y + 1],
      );
      await page.touchscreen.tap(bar ? x - 16 : x, box.y + 1);
      if (side === "left") await expect(row).toHaveAttribute("open", "");
      else await expect(row).not.toHaveAttribute("open", "");
    }
    await expect.poll(() => deafCorners(page)).toEqual([]);
    await row.locator("summary").click();
    await expect
      .poll(() => deafCorners(page), "with the first one open")
      .toEqual([]);

    // Also with a set logged, which adds a note to its row.
    await app.button(/^Start /).click();
    await page.evaluate(() => (document.documentElement.style.fontSize = ""));
    await workout.log(1, { kg: "42.5", rir: "2" });
    await app.button(/^Today, workout/).click();
    await enlarge();
    await expect.poll(() => deafCorners(page), "during a workout").toEqual([]);
  });
