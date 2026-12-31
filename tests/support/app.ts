import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page } from "@playwright/test";

export interface Lift {
  name: string;
  sets: number;
  muscle: string;
}
export interface Backup {
  format: string;
  version: number;
  state: {
    history: unknown[];
    active: unknown;
    [key: string]: unknown;
  };
}
export interface Attempt {
  kg?: string;
  reps?: string;
  rir?: "0" | "1" | "2" | "3" | "4+" | "Not sure";
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Drives Formline the way a lifter does. Reads only what is on screen. */
export class App {
  readonly setup: SetupScreen;
  readonly editor: EditorScreen;
  readonly workout: WorkoutScreen;

  constructor(
    readonly page: Page,
    readonly url: string,
  ) {
    this.setup = new SetupScreen(this);
    this.editor = new EditorScreen(this);
    this.workout = new WorkoutScreen(this);
  }

  async open() {
    await this.page.goto(this.url);
  }

  button(name: string | RegExp) {
    return this.page.getByRole("button", {
      name,
      exact: typeof name === "string",
    });
  }
  heading(name: string | RegExp) {
    return this.page.getByRole("heading", {
      name,
      level: 1,
      exact: typeof name === "string",
    });
  }
  sheet(name: string | RegExp) {
    return this.page.getByRole("dialog", { name });
  }
  region(name: string | RegExp) {
    return this.page.getByRole("region", {
      name,
      exact: typeof name === "string",
    });
  }
  toast(text: string | RegExp) {
    return this.page.getByRole("status").getByText(text);
  }

  /**
   * Checks a confirmation is still there once the next screen has settled,
   * rather than for the instant before the screen changes.
   */
  async expectNotice(text: string, landed: Locator) {
    await expect(landed).toBeVisible();
    await this.page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await expect(this.toast(text)).toBeVisible();
  }

  async tab(name: "Today" | "History" | "Plan" | "Settings") {
    await this.page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name })
      .click();
  }

  /**
   * Waits until the app would let the page close without a warning, which it
   * only does once every change is stored.
   */
  async saved() {
    await expect
      .poll(() =>
        this.page.evaluate(() =>
          dispatchEvent(new Event("beforeunload", { cancelable: true })),
        ),
      )
      .toBe(true);
  }

  async reload() {
    await this.saved();
    // A sheet that has just closed is still stepping back in the history, and
    // Chrome drops a reload that meets it. The page never left, so ask again.
    await this.page.reload().catch((error: Error) => {
      if (!error.message.includes("ERR_ABORTED")) throw error;
      return this.page.reload();
    });
  }

  /** Waits for the first visit's download to finish and take over. */
  async readyOffline() {
    const controlled = () =>
      this.page.evaluate(async () => {
        const { serviceWorker } = navigator;
        await serviceWorker.ready;
        if (serviceWorker.controller) return true;
        return new Promise<boolean>((resolve) => {
          serviceWorker.addEventListener(
            "controllerchange",
            () => resolve(true),
            { once: true },
          );
          setTimeout(() => resolve(false), 3000);
        });
      });
    if (await controlled()) return;
    // The worker can take over while this page is still loading, which leaves
    // the page without it until the next launch.
    await this.reload();
    expect(await controlled()).toBe(true);
  }

  /** The Plan tab as day names and "exercise, n sets" lines. */
  async savedPlan() {
    await this.tab("Plan");
    const workouts = this.region("Workouts");
    await expect(workouts).toBeVisible();
    // Opening a day adds swap buttons, so only its own headings are walked.
    const days = workouts.getByRole("heading", { level: 3 });
    for (const row of await days.getByRole("button").all()) {
      if ((await row.getAttribute("aria-expanded")) === "false")
        await row.click();
    }
    return {
      name: await this.page.getByRole("heading", { level: 1 }).innerText(),
      days: await workouts.locator(".fl-day-name").allInnerTexts(),
      lifts: (await workouts.getByRole("listitem").allInnerTexts()).map(
        (text) => text.replace(/\s*\n\s*/g, ", "),
      ),
    };
  }

  /**
   * Today's button that starts a workout, such as "Start Upper A". Never the
   * first screen's "Start with a template", so it is there only with a plan.
   */
  get startWorkout() {
    return this.button(/^Start (?!with a template$)/);
  }

  async start(day: string) {
    await this.button(`Start ${day}`).click();
    await expect(this.workout.screen).toBeVisible();
  }

  /** Exports from Settings and returns the downloaded file. */
  async exportBackup() {
    await this.tab("Settings");
    const downloading = this.page.waitForEvent("download");
    await this.button("Export backup").click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(
      /^formline-\d{4}-\d\d-\d\d\.json$/,
    );
    const path = await download.path();
    return {
      path,
      data: JSON.parse(await readFile(path, "utf8")) as Backup,
    };
  }

  /** Picks a file through the restore control on the current screen. */
  async chooseBackup(file: string | { name: string; content: string }) {
    const choosing = this.page.waitForEvent("filechooser");
    await this.button(/^Restore (a )?backup$/).click();
    const chooser = await choosing;
    await chooser.setFiles(
      typeof file === "string"
        ? file
        : {
            name: file.name,
            mimeType: "application/json",
            buffer: Buffer.from(file.content),
          },
    );
  }
}

class SetupScreen {
  constructor(private readonly app: App) {}

  /** What a device without a plan asks first. */
  get asks() {
    return this.app.heading("How do you want to start?");
  }
  /** What Plan → New plan asks first. */
  get asksAgain() {
    return this.app.heading("How do you want to start your new plan?");
  }
  /** The three starts, in the order they are offered. */
  get personalized() {
    return this.app.button("Get a personalized split");
  }
  get fromTemplate() {
    return this.app.button("Start with a template");
  }
  get fromScratch() {
    return this.app.button("Build from scratch");
  }
  /** Answers it with the four steps. */
  async suggest() {
    await this.personalized.click();
    await expect(this.app.heading("Choose your goal")).toBeVisible();
  }
  /** Plan → New plan, answered with the four steps. */
  async another() {
    await this.app.button("New plan").click();
    await expect(this.asksAgain).toBeVisible();
    await this.suggest();
  }
  /** Takes a suggested plan in place of the one in use. */
  async replace() {
    await this.app.button("Save plan").click();
    await this.app
      .sheet("Replace your plan?")
      .getByRole("button", { name: "Replace plan" })
      .click();
  }

  /** Finds an option by its visible text, which can differ from its label. */
  async choose(group: string, option: string) {
    const { page } = this.app;
    // Levels for each muscle live in the detail sheet behind the quick grid.
    const detail = group.endsWith(" priority");
    if (detail) await this.app.button(/^Adjust all muscles/).click();
    const groupName =
      group === "Training days a week"
        ? /^(Training days a week|Days per week)$/
        : group;
    await page
      .getByRole("radiogroup", {
        name: groupName,
        exact: typeof groupName === "string",
      })
      .locator("label")
      .filter({ has: page.getByText(option, { exact: true }) })
      .getByRole("radio")
      .check();
    if (detail) {
      const sheet = this.app.sheet("All muscles");
      await sheet.getByRole("button", { name: "Done" }).click();
      await expect(sheet).toBeHidden();
    }
  }

  /** The quick grid on the priorities step. */
  focusTile(muscle: string) {
    return this.app.page
      .getByRole("group", { name: "Priority muscles" })
      .getByRole("button", { name: new RegExp(`^${escape(muscle)}`) });
  }

  async next(heading: string) {
    await this.app.button("Continue").click();
    // The priorities step is titled after the goal when that is Specialize.
    await expect(
      this.app.heading(
        heading === "Set muscle priorities" ||
          heading === "Muscle priorities" ||
          heading === "Specialize" ||
          heading === "Choose your focus"
          ? /^(Set muscle priorities|Muscle priorities|Specialize|Choose your focus)$/
          : heading,
      ),
    ).toBeVisible();
  }

  async toggleEquipment(name: string, on: boolean) {
    await this.app.page.getByRole("checkbox", { name }).setChecked(on);
  }

  async build() {
    await this.app.button("Build my plan").click();
    await expect(this.app.button("Save plan")).toBeVisible();
  }

  /**
   * A real two-day plan cut down in the editor, so tests that need several
   * workouts stay quick. Leaving out bodyweight means every first load is blank.
   * No muscle appears twice, so its feedback and recovery have one source.
   */
  async shortPlan(perDay: number) {
    const { app } = this;
    await app.open();
    await this.suggest();
    await this.next("Set muscle priorities");
    await this.next("Plan your time");
    await this.choose("Training days a week", "2");
    // This fixture relies on the original full-body arrangement and openers.
    // The automatic comparison can instead favor upper/lower by one set.
    await this.choose("Workout style", "Flexible");
    await this.next("Equipment and effort");
    await this.toggleEquipment("Bodyweight", false);
    await this.build();
    const names = await app.editor.dayNames();
    const days: { name: string; lifts: Lift[] }[] = [];
    const used = new Set<string>();
    for (const name of names) {
      const day = await app.editor.openDay(name);
      let kept = 0;
      for (const { name: lift, muscle } of await day.lifts()) {
        if (kept === perDay || used.has(muscle)) await day.remove(lift);
        else {
          kept++;
          used.add(muscle);
        }
      }
      days.push({ name, lifts: await day.lifts() });
      await day.done();
    }
    await app.button("Save plan").click();
    await expect(app.heading(names[0])).toBeVisible();
    return days;
  }
}

class EditorScreen {
  constructor(private readonly app: App) {}

  private get days() {
    return this.app.page.locator(".fs-session");
  }

  dayNames() {
    return this.days.locator("b").allInnerTexts();
  }

  async openDay(name: string) {
    await this.days
      .filter({ has: this.app.page.getByText(name, { exact: true }) })
      .click();
    const sheet = this.openSheet(name);
    await expect(sheet.dialog).toBeVisible();
    return sheet;
  }

  /** A day sheet the app has already opened. */
  openSheet(name: string) {
    return new DaySheet(this.app, this.app.sheet(name));
  }

  /** Every day with its exercises, read by opening each one. */
  async read() {
    const plan: { name: string; lifts: Lift[] }[] = [];
    for (const name of await this.dayNames()) {
      const day = await this.openDay(name);
      plan.push({ name, lifts: await day.lifts() });
      await day.done();
    }
    return plan;
  }
}

class DaySheet {
  constructor(
    private readonly app: App,
    readonly dialog: Locator,
  ) {}

  private row(name: string) {
    return this.dialog.getByRole("button", {
      name: new RegExp(`^${escape(name)}\\s*\\d+ sets? · `),
    });
  }

  async lifts(): Promise<Lift[]> {
    const rows = await this.dialog
      .getByRole("button", { name: / sets? · / })
      .allInnerTexts();
    return rows.map((text) => {
      // The sets of an open lift are only spoken, so they are a line apart.
      const [name, ...detail] = text.split(/\s*\n\s*/);
      const parts = detail.join(" ").split(" · ");
      return { name, sets: parseInt(parts[0]), muscle: parts.at(-1)! };
    });
  }

  private async expand(name: string) {
    const row = this.row(name);
    if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "true");
    return this.dialog.getByRole("group", { name, exact: true });
  }

  /** The line about the last change, for as long as it can be undone. */
  private get said() {
    return this.dialog.getByRole("status").filter({
      has: this.app.page.getByRole("button", { name: "Undo", exact: true }),
    });
  }

  async remove(name: string) {
    const lift = await this.expand(name);
    // Opening a lift can push the last Undo out of view, and the app scrolls
    // back to it a moment after its change. In view, it has nothing to move.
    if (await this.said.count()) {
      await this.said.scrollIntoViewIfNeeded();
      await expect(this.said).toBeInViewport({ ratio: 1 });
    }
    await lift.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(this.row(name)).toHaveCount(0);
    await expect(
      this.said.filter({ hasText: `${name} removed` }),
    ).toBeInViewport({ ratio: 1 });
  }

  async undo() {
    await this.dialog.getByRole("button", { name: "Undo" }).click();
  }

  async addSets(name: string, by: number) {
    const lift = await this.expand(name);
    const label = by > 0 ? "More sets" : "Fewer sets";
    for (let i = 0; i < Math.abs(by); i++)
      await lift.getByRole("button", { name: label }).click();
  }

  async moveDown(name: string) {
    // The arrows are there only while reordering.
    await this.dialog.getByRole("button", { name: "Reorder" }).click();
    await this.dialog
      .getByRole("button", { name: `Move ${name} down`, exact: true })
      .click();
    await this.dialog.getByRole("button", { name: "Done reordering" }).click();
  }

  private async pick(sheet: string, query?: string) {
    const picker = this.app.sheet(sheet);
    await expect(picker).toBeVisible();
    if (query)
      await picker
        .getByRole("searchbox", { name: "Search exercises" })
        .fill(query);
    const choice = picker
      .getByRole("button", { name: / reps$/, disabled: false })
      .first();
    const name = (await choice.innerText()).split(/\s*\n\s*/)[0];
    await choice.click();
    await expect(this.row(name)).toBeVisible();
    return name;
  }

  /** Swaps for the first other exercise offered for the same muscle. */
  async swap(name: string) {
    const lift = await this.expand(name);
    await lift.getByRole("button", { name: "Swap", exact: true }).click();
    return this.pick("Swap exercise");
  }

  async add(query: string) {
    await this.dialog.getByRole("button", { name: "Add exercise" }).click();
    return this.pick("Add exercise", query);
  }

  async rename(name: string) {
    const input = this.dialog.getByRole("textbox", { name: "Day name" });
    await input.fill(name);
    await input.press("Enter");
    return new DaySheet(this.app, this.app.sheet(name));
  }

  async done() {
    await this.dialog
      .getByRole("button", { name: "Done", exact: true })
      .click();
    await expect(this.dialog).toBeHidden();
  }
}

class WorkoutScreen {
  constructor(private readonly app: App) {}

  get screen() {
    return this.app.page.getByRole("main", { name: "Active workout" });
  }
  get weight() {
    return this.app.page.getByRole("textbox", { name: "Weight" });
  }
  get reps() {
    return this.app.page.getByRole("textbox", { name: "Reps" });
  }
  /** Ledger row, announced as "Set 1, logged. 60 kg × 8, 2 in reserve. ...". */
  set(n: number) {
    return this.app.page
      .getByRole("list", { name: "Working sets" })
      .getByRole("button", { name: new RegExp(`^Set ${n}, `) });
  }
  effort(rir: NonNullable<Attempt["rir"]>) {
    return this.app.page
      .getByRole("group", { name: "Reps in reserve" })
      .getByRole("button", { name: rir, exact: true });
  }

  async fill({ kg, reps, rir }: Attempt) {
    if (kg !== undefined) await this.weight.fill(kg);
    if (reps !== undefined) await this.reps.fill(reps);
    // Tapping a chosen answer clears it, so leave one that is already there.
    if (rir !== undefined) {
      const effort = this.effort(rir);
      if ((await effort.getAttribute("aria-pressed")) !== "true")
        await effort.click();
      await expect(effort).toHaveAttribute("aria-pressed", "true");
    }
  }

  async log(n: number, attempt: Attempt) {
    await this.fill(attempt);
    await this.app.button(`Log set ${n}`).click();
  }

  /** Logs every set of the open exercise at its target reps. */
  async logAll(lift: Lift, attempt: Attempt, sets = lift.sets) {
    await expect(this.app.heading(lift.name)).toBeVisible();
    for (let n = 1; n <= sets; n++) await this.log(n, attempt);
    await expect(this.app.heading(`${lift.name} complete`)).toBeVisible();
  }

  async answer(question: string, answer: string) {
    // Recovery is optional and waits folded in one row.
    if (question.endsWith(" recovery")) {
      const row = this.app.page
        .locator("summary")
        .filter({ hasText: new RegExp(question, "i") });
      if ((await row.locator("..").getAttribute("open")) === null)
        await row.click();
    }
    const choice = this.app.page
      .getByRole("group", { name: question })
      .getByRole("button", { name: answer, exact: true });
    await choice.click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
  }

  /** The large button under a completed exercise, not the arrow beside it. */
  async nextExercise() {
    await this.screen.getByRole("button", { name: /^Next · / }).click();
  }

  /** The screen shown straight after a workout. */
  summary(day: string) {
    return this.app.heading(`${day} finished`);
  }

  /** Confirms the end of a workout in which every set is accounted for. */
  async finish() {
    await this.app.button("Finish workout").click();
    await this.app
      .sheet("Finish workout?")
      .getByRole("button", { name: "Finish workout" })
      .click();
  }
}
