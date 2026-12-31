import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Plan, State } from "../../src/model";
import type { App } from "./app";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const UPPER = [
  "Barbell Bench Press",
  "Seated Cable Row",
  "Lat Pulldown",
  "Dumbbell Lateral Raise",
  "Cable Curl",
  "Triceps Pushdown",
];
export const LOWER = [
  "Back Squat",
  "Romanian Deadlift",
  "Leg Extension",
  "Seated Leg Curl",
  "Standing Calf Raise",
];

/** The four-day week that design/builder/proposal.md builds, by library id. */
const arms = ["db-lateral-raise", "cable-curl", "triceps-pushdown"];
const pulls = ["seated-cable-row", "lat-pulldown"];
const three = (...ids: string[]): [string, number][] =>
  ids.map((id) => [id, 3]);
export const WEEK: [string, [string, number][]][] = [
  ["Upper A", three("barbell-bench-press", ...pulls, ...arms)],
  [
    "Lower A",
    three(
      "back-squat",
      "romanian-deadlift",
      "leg-extension",
      "seated-leg-curl",
      "standing-calf-raise",
    ),
  ],
  ["Upper B", three("incline-dumbbell-press", ...pulls, ...arms)],
  [
    "Lower B",
    [
      ["romanian-deadlift", 4],
      ...three(
        "back-squat",
        "leg-extension",
        "lying-leg-curl",
        "standing-calf-raise",
      ),
    ],
  ],
];
export const liftsOf = (plan: Plan) =>
  plan.days.map((day) => [
    day.name,
    day.slots.map((slot) => [slot.exerciseId, slot.sets]),
  ]);

/** Fonts are in, and two frames have been drawn since. */
export const settled = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });
/**
 * Two touches on one spot, 120 ms apart on the page's own clock or as asked. That clock
 * stands still while `landed` comes up, so a slow machine cannot turn the
 * second touch into a deliberate one. Needs `clock.install` before the app opens.
 */
export async function doubleTap(
  page: Page,
  button: Locator,
  landed: Locator,
  apart = 120,
) {
  await settled(page);
  const box = (await button.boundingBox())!;
  // Not in the middle, which is the seam between two tabs on Today.
  const [x, y] = [box.x + box.width * 0.3, box.y + box.height / 2];
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
  await page.touchscreen.tap(x, y);
  await page.clock.runFor(apart);
  await expect(landed).toBeVisible();
  // For the report: what the second touch would reach without protection.
  const under = await page.evaluate(
    ([x, y]) =>
      document
        .elementsFromPoint(x, y)
        .map((node) => node.closest("button, a, .ui-scrim"))
        .find(Boolean)
        ?.textContent?.trim() || "no control with text",
    [x, y],
  );
  test.info().annotations.push({ type: "second tap over", description: under });
  await page.touchscreen.tap(x, y);
  await page.clock.resume();
  await settled(page);
}

/** Builds a split the way a thumb does, and counts what the page received. */
export class BuilderScreen {
  /** Taps this helper made. `received` is what the page itself saw. */
  taps = 0;
  /** Lifts and buttons that had to be scrolled to first. */
  reaches = 0;

  constructor(readonly app: App) {}

  get page(): Page {
    return this.app.page;
  }

  /**
   * Counts real touches and typing in the page, from the next load on. The
   * count is the page's own, so a tap this helper forgot would show.
   */
  async watchHands() {
    await this.page.addInitScript(() => {
      const hands = { taps: 0, keys: 0, drags: 0 };
      Object.assign(window, { hands });
      const on = (type: string, count: () => void) =>
        addEventListener(type, (event) => event.isTrusted && count(), {
          capture: true,
          passive: true,
        });
      on("touchstart", () => hands.taps++);
      on("touchmove", () => hands.drags++);
      on("keydown", () => hands.keys++);
    });
  }
  received() {
    return this.page.evaluate(
      () =>
        (
          window as unknown as {
            hands: { taps: number; keys: number; drags: number };
          }
        ).hands,
    );
  }

  /** One touch. Scrolling there first is noted, because it is effort too. */
  async tap(target: Locator) {
    await expect(target).toBeVisible();
    const away = await target.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const at = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      return !at || !(node === at || node.contains(at) || at.contains(node));
    });
    if (away) {
      this.reaches++;
      await this.reach(target);
    }
    await target.tap();
    this.taps++;
  }

  /** Scrolls there, and lets the page notice, as it has before any thumb. */
  async reach(target: Locator) {
    await target.scrollIntoViewIfNeeded();
    await this.page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
  }

  /* The way in, and back */

  get start() {
    return this.app.button("Build from scratch");
  }
  /** “Start with a template”, which lists them at once. */
  get templates() {
    return this.app.button("Start with a template");
  }
  get templateList() {
    return this.app.sheet("Choose a template");
  }
  /** A row of the list, such as "Upper / Lower · 4 days". */
  template(title: string) {
    return this.templateList.getByRole("button", { name: title });
  }
  /** What a template's own page offers. */
  get pickMyself() {
    return this.app.button("Pick exercises myself");
  }
  get fillAround() {
    return this.app.button("Fill around my priorities");
  }
  /** Start with a template → its page, from the first question. */
  async openTemplate(title: string) {
    await this.tap(this.templates);
    await expect(this.templateList).toBeVisible();
    await this.tap(this.template(title));
    await expect(this.pickMyself).toBeVisible();
    await expect(this.fillAround).toBeVisible();
  }
  get back() {
    return this.app.button("Back");
  }
  async open(days: number) {
    await this.tap(this.start);
    await this.tap(
      this.app
        .sheet("How many days?")
        .getByRole("button", { name: `${days} days`, exact: true }),
    );
    await expect(this.day(1)).toHaveAccessibleName(/, empty, selected$/);
    await expect(this.page.getByRole("dialog")).toHaveCount(0);
  }
  /** Plan → New plan, where the builder is one of the answers. */
  async askForPlan() {
    // Leaving a split that began at that question leads back to it.
    const tabs = this.app.page.getByRole("navigation", { name: "Main" });
    await expect(tabs.or(this.app.setup.asksAgain).first()).toBeVisible();
    if (!(await this.app.setup.asksAgain.isVisible())) {
      await this.app.tab("Plan");
      await this.app.button("New plan").click();
    }
    await expect(this.app.setup.asksAgain).toBeVisible();
  }
  /** Out of a split that began at New plan, and back to the plan. */
  async leave() {
    await this.back.click();
    await expect(this.app.setup.asksAgain).toBeVisible();
    await this.app.button("Cancel").click();
  }
  /** Says how far the draft is, and opens it where it was left. */
  async resume(progress: string) {
    await this.app.button(`Resume split · ${progress}`).click();
    await expect(this.week.or(this.save)).toBeVisible();
  }
  /** Everything picked so far is on the device. */
  async kept() {
    await expect(this.unsaved).toBeHidden();
    await this.app.saved();
  }
  get unsaved() {
    return this.page
      .getByRole("alert")
      .filter({ hasText: "Draft hasn’t saved. Keep this open and retry." });
  }

  /* What stays on screen */

  /** Announced as "Day 1, Upper, 3 exercises, selected". */
  day(n: number) {
    return this.page
      .getByRole("group", { name: "Days" })
      .getByRole("button", { name: new RegExp(`^Day ${n}\\b`) });
  }
  get week() {
    return this.app.button(/^View week\D*\d+ sets?/);
  }
  get minutes() {
    return this.page.getByText(/^~\d+ min/).last();
  }
  /** Out of the lifts. It asks for a review once the day has one. */
  get toDay() {
    return this.app.button(/^(Review|See) day$/);
  }
  get toLifts() {
    return this.app.button("Add lifts");
  }
  /** The one way on from a day, by the exact words it promises. */
  async goOn(words: string) {
    const next = this.app.button(words);
    await expect(next).toBeInViewport({ ratio: 1 });
    await this.tap(next);
  }
  /** Only ever said about a draft that is on this device. */
  get draftSaved() {
    return this.page.getByText(/\bDraft saved\b/);
  }
  get save() {
    return this.app.button("Save plan");
  }
  async expectTotals({ minutes, sets }: { minutes: number; sets: number }) {
    await expect(this.week).toHaveText(
      new RegExp(`^View week\\D*${sets} sets?\\b`),
    );
    await expect(this.minutes).toHaveText(new RegExp(`^~${minutes} min`));
    await expect(this.week).toBeInViewport({ ratio: 1 });
    await expect(this.minutes).toBeInViewport({ ratio: 1 });
  }

  /* Lifts */

  /**
   * Names the day, and opens the lifts that suit it. They come up where the
   * name was, so for 250 ms a second tap there is taken for a double tap. A
   * person needs longer than that to read the first lift.
   */
  async shape(name: "Upper" | "Lower") {
    await this.tap(this.app.button(name));
    const since = await this.page.evaluate(() => performance.now());
    await expect(this.app.heading(name)).toBeVisible();
    await this.page.waitForFunction(
      (since) => performance.now() - since > 250,
      since,
    );
  }
  /** A lift, in the list or in a day. Leg Press is not Leg Press Calf Raise. */
  row(name: string) {
    return this.page.getByRole("button", {
      name: new RegExp(`^${escape(name)}(?= \\d| In day|$)`),
    });
  }
  async pick(names: string[]) {
    for (const name of names) {
      await this.tap(this.row(name));
      await expect(this.row(name)).toHaveAttribute("aria-pressed", "true");
    }
  }
  filter(name: "Browse" | "Muscle" | "Search") {
    return this.page
      .getByRole("radiogroup", { name: "Find lifts by" })
      .locator("label")
      .filter({ hasText: new RegExp(`^${name}$`) });
  }
  get search() {
    return this.page.getByRole("searchbox", { name: "Search lifts" });
  }
  async find(query: string) {
    if (await this.search.isHidden()) await this.filter("Search").tap();
    await this.search.fill(query);
  }

  /* A day */

  get lifts() {
    return this.page.getByRole("list", { name: "Lifts in training order" });
  }
  async expectLifts(names: string[]) {
    await expect(this.lifts.getByRole("listitem")).toHaveText(
      names.map((name) => new RegExp(escape(name))),
    );
  }
  async copyFrom(name: string) {
    await this.tap(this.app.button("Copy from…"));
    await this.tap(
      this.app
        .sheet("Copy a day")
        // By its own name. What a copy does to other names is said after it.
        .getByRole("button", {
          name: new RegExp(`^\\d+\\s*${escape(name)}\\b`),
        }),
    );
    await expect(this.lifts).toBeVisible();
    await expect(this.page.getByRole("dialog")).toHaveCount(0);
  }
  /** The sheet of one lift. */
  async edit(name: string) {
    await this.tap(this.row(name));
    const sheet = this.page.getByRole("dialog", { name, exact: true });
    await expect(sheet).toBeVisible();
    return sheet;
  }
  async swap(from: string, to: string) {
    const sheet = await this.edit(from);
    await this.tap(sheet.getByRole("button", { name: "Swap", exact: true }));
    await this.tap(
      this.app
        .sheet(`Swap ${from}`)
        .getByRole("button", { name: new RegExp(`^${escape(to)}\\b`) }),
    );
    await expect(this.page.getByRole("dialog")).toHaveCount(0);
    await expect(this.row(to)).toBeInViewport({ ratio: 1 });
  }
  async moveTo(name: string, position: number) {
    await this.tap(this.app.button("Reorder"));
    await this.tap(this.row(name));
    await this.tap(this.app.button(new RegExp(`^Position ${position}, now `)));
    await expect(this.row(name)).toBeFocused();
    await expect(this.app.button("Reorder")).toBeVisible();
  }
  async addSet(name: string) {
    const sheet = await this.edit(name);
    await this.tap(sheet.getByRole("button", { name: "More sets" }));
    await this.tap(sheet.getByRole("button", { name: "Done", exact: true }));
    await expect(sheet).toBeHidden();
  }

  /* The week */

  weekDay(name: string) {
    return this.app
      .region("Days")
      .getByRole("button", { name: new RegExp(`\\b${escape(name)}\\b`) });
  }
  muscle(name: string) {
    return this.app
      .region("Direct sets per week")
      .getByRole("button", { name: new RegExp(`^${escape(name)}`) });
  }

  /* What is stored */

  async saved(): Promise<State> {
    return (await this.app.exportBackup()).data.state as unknown as State;
  }

  /** Makes every write of one kind fail until `mend` is called. */
  async breaks(what: "draft" | "log") {
    const stub = await this.page.evaluateHandle((what) => {
      const full = () => {
        throw new DOMException("The disk is full", "QuotaExceededError");
      };
      if (what === "log") {
        const { put } = IDBObjectStore.prototype;
        IDBObjectStore.prototype.put = full;
        return { mend: () => void (IDBObjectStore.prototype.put = put) };
      }
      const { setItem } = Storage.prototype;
      Storage.prototype.setItem = full;
      return { mend: () => void (Storage.prototype.setItem = setItem) };
    }, what);
    return { mend: () => stub.evaluate((stub) => stub.mend()) };
  }
}
