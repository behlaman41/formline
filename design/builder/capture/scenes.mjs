// What to photograph, in the order a lifter meets it. Everything is named the
// way it is spoken or written, so a restyle does not break a scene. When a
// word in the app changes, change it in `ui`.

import { seedPage } from "../../v6/tools/lib/fixtures.mjs";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const button = (name) => (p) => p.getByRole("button", { name });
const sheetButton = (name) => (p) =>
  p.getByRole("dialog").last().getByRole("button", { name });

export const ui = {
  build: button(/^Build my own/),
  count: (n) => sheetButton(new RegExp(`^${n}( days)?$`)),
  countSheet: (p) => p.getByRole("dialog", { name: /How many days/ }),
  useTemplate: sheetButton("Use a template"),
  templateSheet: (p) => p.getByRole("dialog", { name: "Use a template" }),
  copyPlan: sheetButton("Copy current plan"),
  template: (name) => sheetButton(new RegExp(`^${esc(name)} · `)),
  day: (n) => {
    const name = new RegExp(`^Day ${n}\\b`);
    return ["button", "radio", "tab", "link"].map(
      (role) => (p) => p.getByRole(role, { name }),
    );
  },
  week: button(/^View week\b/),
  // Out of the lifts. It asks for a review once the day has one.
  seeDay: button(/^(Review|See) day$/),
  // Whole, because an empty day in Week says it too.
  addLifts: button(/^Add lifts$/),
  // The one way on from a day: first it is finished, later only left.
  finish: button(/^Finish (and go to Day \d+|& review week)$/),
  goOn: button(/^(Go to Day \d+|Review week)$/),
  save: button("Save plan"),
  shape: (name) => (p) => p.getByRole("button", { name, exact: true }),
  copyDay: button(/^Copy from/),
  // By its number and name. Below them a row says what other days become.
  copyFrom: (name) => sheetButton(new RegExp(`^\\d+\\s*${esc(name)}\\b`)),
  filter: (name) =>
    ["button", "radio", "tab", "link"].map(
      (role) => (p) => p.getByRole(role, { name, exact: true }),
    ),
  searchBox: (p) => p.getByRole("searchbox"),
  // In Day the training position is part of what is spoken.
  row: (name) => button(new RegExp(`^(\\d+\\s*)?${esc(name)}\\b`)),
  sheet: (name) => (p) => p.getByRole("dialog", { name }),
  anySheet: (p) => p.getByRole("dialog"),
  inSheet: sheetButton,
  heading: (name) => (p) => p.getByRole("heading", { name }),
  reorder: button(/^Reorder/),
  // “Position 1, now Back Squat” in Day, “Move Lower B to 1, now Upper A” in Week.
  place: (n) => button(new RegExp(`^Position ${n}\\b|\\bto ${n}, now`)),
  undo: button(/^Undo/),
  resume: [button(/^Resume split/), button(/^Resume/)],
  menu: button("Day options"),
  title: (p) => p.getByRole("heading", { level: 1 }),
  settings: button(/ · \d+ min$/),
  text: (words) => (p) => p.getByText(words),
  muscle: (name) => (p) =>
    p
      .getByRole("region", { name: "Direct sets per week" })
      .getByRole("button", { name: new RegExp(`^${esc(name)}`) }),
  close: [sheetButton(/^Close/), sheetButton(/^Cancel/)],
  back: [button(/^Back/), button(/^(Close|Leave)/)],
};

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

const PRESSES = ["Incline Dumbbell Press", "Machine Chest Press"];

/* Ways of getting somewhere */

async function seed(t, fixture, route = "#/today") {
  if (!t.context) await t.open();
  await seedPage(t.page, t.server, {
    state: fixture ? t.fixtures.states[fixture] : null,
    route,
  });
}
async function begin(t, days) {
  await t.tap(ui.build, "Build my own");
  await t.tap(ui.count(days), `${days} days`);
  await t.find(ui.seeDay);
}
/** Plan → New plan → Build my own. */
async function askForStart(t) {
  await t.tap(button(/^New plan/), "New plan");
  await t.tap(ui.build, "Build my own");
  await t.find(ui.countSheet);
}
/** The same question, for a plan with more sets than the builder takes. */
async function tooManySets(t) {
  if (!t.context) await t.open();
  const state = structuredClone(t.fixtures.states.month);
  state.plan.days[0].slots[0].sets = 12;
  await seedPage(t.page, t.server, { state, route: "#/plan" });
  await askForStart(t);
}
/** Plan, for someone whose settings rule lifts out. */
async function seedProfile(t, change) {
  const { month } = t.fixtures.states;
  const profile = { ...month.plan.profile, ...change };
  t.fixtures = {
    states: { month: { ...month, plan: { ...month.plan, profile } } },
  };
  await seed(t, "month", "#/plan");
}
async function gone(t) {
  await t.page.getByRole("dialog").last().waitFor({ state: "hidden" });
  // The panel still covers what is below it while it slides away.
  await t.settle();
}
const picked = (t, name) =>
  t.page
    .locator('button[aria-pressed="true"]')
    .filter({ hasText: name })
    .first()
    .waitFor();
async function pick(t, names) {
  for (const name of names) {
    await t.tap(ui.row(name), name);
    await picked(t, name);
  }
}
async function day(t, n) {
  await t.tap(ui.day(n), `Day ${n}`);
  await t.settle();
}
async function shape(t, name) {
  await t.tap(ui.shape(name), name);
  await t.find(ui.heading(new RegExp(`^${name}`)));
}
async function copy(t, name) {
  await t.tap(ui.copyDay, "Copy from…");
  await t.tap(ui.copyFrom(name), `Copy ${name}`);
  await gone(t);
  await t.find(ui.addLifts);
}
async function swap(t, from, to) {
  await t.tap(ui.row(from), from);
  await t.tap(ui.inSheet("Swap"), "Swap");
  await t.tap(ui.inSheet(new RegExp(`^${esc(to)}`)), to);
  await gone(t);
}
/** Opens the draft again, as after closing the app. */
async function resume(t, storage, how = {}) {
  await t.open({ storage, ...how });
  await enter(t);
}
async function enter(t) {
  const plan = button(/^New plan/);
  if (!(await t.shows(ui.resume, [plan]))) await t.tap(plan, "New plan");
  await t.tap(ui.resume, "Resume split");
  await t.find([ui.seeDay, ui.addLifts, ui.save]);
  await t.settle();
}
async function toWeek(t) {
  if (await t.shows(ui.save, [ui.week])) return;
  await t.tap(ui.week, "Week");
  await t.find(ui.save);
}
async function toDay(t, n) {
  await day(t, n);
  if (await t.shows(ui.seeDay, [ui.addLifts]))
    await t.tap(ui.seeDay, "See day");
  await t.find(ui.addLifts);
}
async function toLifts(t, n) {
  await day(t, n);
  if (await t.shows(ui.addLifts, [ui.seeDay]))
    await t.tap(ui.addLifts, "Add lifts");
  await t.find(ui.seeDay);
}
/** Scrolls the longest pane on top and returns how far it went. */
const scroll = (t, to) =>
  t.page.evaluate((to) => {
    const root =
      [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
    const pane = [...root.querySelectorAll("*")]
      .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY))
      .sort(
        (a, b) =>
          b.scrollHeight - b.clientHeight - (a.scrollHeight - a.clientHeight),
      )[0];
    if (!pane) return 0;
    pane.scrollTop = to === "end" ? pane.scrollHeight : to;
    return pane.scrollTop;
  }, to);
const shell = {
  title: ui.title,
  "day 1": ui.day(1),
  Week: ui.week,
};

/* Starting points. Each is built once per run, by hand, then restored. */

export const bases = {
  async blank(t) {
    await seed(t, null);
    await begin(t, 4);
  },
  async picked(t) {
    await seed(t, null);
    await begin(t, 4);
    await shape(t, "Upper");
    await pick(t, UPPER);
  },
  async week(t) {
    await fourDays(t, null);
  },
  /** The same, with the reorder and the extra set the proposal ends on. */
  async proposal(t) {
    await fourDays(t, null);
    await t.tap(ui.reorder, "Reorder");
    await t.tap(ui.row(LOWER[1]), LOWER[1]);
    await t.tap(ui.place(1), "Position 1");
    await t.settle();
    await t.tap(ui.row(LOWER[1]), LOWER[1]);
    await t.tap(ui.inSheet("More sets"), "More sets");
    await t.tap(ui.inSheet("Done"), "Done");
    await gone(t);
  },
  /** Too much for the back on day 1, and days that suit a row or do not. */
  async effects(t) {
    await seed(t, null);
    // The fifth stays empty, which keeps gaps from being said first.
    await begin(t, 5);
    const days = [
      ["Lat Pulldown", "Cable Pullover", "One-Arm Dumbbell Row", UPPER[1]],
      [UPPER[4], UPPER[0]],
      [LOWER[0]],
      ["Lat Pulldown"],
    ];
    for (const [i, lifts] of days.entries()) {
      if (i) await day(t, i + 1);
      await pick(t, lifts);
    }
  },
  /** Three presses on day 1. An empty day keeps gaps from being said first. */
  async presses(t) {
    await seed(t, null);
    await begin(t, 3);
    await shape(t, "Upper");
    await pick(t, [UPPER[0], UPPER[1], ...PRESSES]);
  },
  /** The same week, with a block and twelve workouts behind it. */
  async replacing(t) {
    await seed(t, "month", "#/plan");
    await t.tap(button(/^New plan/), "New plan");
    await fourDays(t, "month");
  },
  async six(t) {
    await seed(t, null);
    await begin(t, 6);
    for (const [n, name, lifts] of [
      [1, "Upper", UPPER.slice(0, 4)],
      [2, "Lower", LOWER],
    ]) {
      if (n > 1) await day(t, n);
      await shape(t, name);
      await pick(t, lifts);
    }
    for (const [n, name] of [
      [3, "Upper"],
      [4, "Lower"],
      [5, "Upper"],
      [6, "Lower"],
    ]) {
      await day(t, n);
      await copy(t, name);
    }
  },
};
async function fourDays(t, fixture) {
  if (!fixture) await seed(t, null);
  await begin(t, 4);
  await shape(t, "Upper");
  await pick(t, UPPER);
  await day(t, 2);
  await shape(t, "Lower");
  await pick(t, LOWER);
  await day(t, 3);
  await copy(t, "Upper");
  await swap(t, "Barbell Bench Press", "Incline Dumbbell Press");
  await day(t, 4);
  await copy(t, "Lower");
  await swap(t, "Seated Leg Curl", "Lying Leg Curl");
}

/* Scenes */

const RECALL = "the one where I face the pad and open my arms";
const RECALLED = "Reverse Pec Deck";
async function remember(t, words) {
  if (!(await t.shows(ui.searchBox, ui.filter("Search"))))
    await t.tap(ui.filter("Search"), "Search");
  const box = await t.find(ui.searchBox);
  await box.fill(words);
  await t.settle();
  return box;
}

// 40 characters, the most the field takes.
const LONG = "Heavy upper body and arms with shoulders";

export const scenes = [
  /* 1 Entry */
  {
    id: "entry-setup",
    group: "1 Entry",
    title: "First setup screen, day count, empty Day 1",
    async play(t) {
      await seed(t, null);
      await t.find(ui.build);
      await t.still("setup", "First setup screen");
      await t.record(
        "count-open",
        "The day count opens",
        () => t.tap(ui.build),
        {
          done: ui.countSheet,
          follow: { title: ui.title },
        },
      );
      await t.still("count", "How many days?");
      await t.record(
        "count-pick",
        "4 opens Day 1",
        () => t.tap(ui.count(4), "4 days"),
        { done: ui.seeDay },
      );
      await t.still("lifts-empty", "Day 1, nothing picked");
      t.check(
        "arriving opens no keyboard",
        !(await t.focused()).startsWith("input"),
        await t.focused(),
      );
      await t.tap(ui.shape("More"), "More");
      await t.still("day-names", "More names for the day");
    },
  },
  {
    id: "entry-day-empty",
    group: "1 Entry",
    title: "An empty Day and the copy list with nothing to copy",
    from: "blank",
    async play(t, storage) {
      await resume(t, storage);
      await t.tap(ui.seeDay, "See day");
      await t.find(ui.addLifts);
      await t.still("day-empty", "Day view, nothing picked");
      await toWeek(t);
      await t.still("week-empty", "Week with four empty days");
      await t.tap(button(/^2\s*Day 2\b/), "Day 2 in Week");
      await t.find(ui.seeDay);
      t.check("an empty day in Week opens its lifts", await chosen(t, 2));
    },
  },
  {
    id: "entry-plan",
    group: "1 Entry",
    title: "The way in for someone who has a plan",
    async play(t) {
      await seed(t, "month", "#/plan");
      await t.find(button(/^New plan/));
      await scroll(t, "end");
      await t.still("plan", "Plan, New plan");
      await t.tap(button(/^New plan/), "New plan");
      await t.find(ui.build);
      await t.still("new-plan", "New plan offers both ways");
    },
  },
  {
    id: "entry-live",
    group: "1 Entry",
    title: "A live workout keeps the builder away",
    async play(t) {
      // The app opens on the workout itself, so leave it for Plan by hand.
      await seed(t, "workoutLogging", "#/workout");
      await t.find(button(/^Log set/));
      await t.page.evaluate(() => (location.hash = "#/plan"));
      const start = await t.find(button(/^New plan/));
      t.check("New plan is off during a workout", await start.isDisabled());
      await start.scrollIntoViewIfNeeded();
      await t.still("plan-live", "Plan during a workout");
    },
  },
  {
    id: "entry-resume",
    group: "1 Entry",
    title: "Resume after closing the app, start over, discard",
    from: "picked",
    async play(t, storage) {
      await t.open({ storage });
      await t.find(ui.resume);
      await t.still("resume", "Resume split");
      await t.tap(button("Start over"), "Start over");
      await t.find(ui.anySheet);
      await t.still("start-over", "Starting over asks first");
      await t.tap(ui.inSheet("Replace draft"), "Replace draft");
      await t.find(ui.countSheet);
      await t.still("start-over-count", "The count says what it replaces");
      await t.page.keyboard.press("Escape");
      await gone(t);
      t.check("backing out keeps the draft", await t.has(ui.resume));
      await t.tap(ui.resume, "Resume split");
      await t.find(ui.seeDay);
      for (const name of UPPER)
        t.check(`${name} is still there`, await t.has(ui.row(name)));
      t.check(
        "resuming opens no keyboard",
        !(await t.focused()).startsWith("input"),
        await t.focused(),
      );
      await t.still("resumed", "Back in the list, six lifts in the day");
    },
  },

  {
    id: "start-template",
    group: "1 Entry",
    title: "A template names the days",
    async play(t) {
      await seed(t, null);
      await t.tap(ui.build, "Build my own");
      await t.find(ui.countSheet);
      await t.record(
        "templates-open",
        "The templates take the place of the numbers",
        () => t.tap(ui.useTemplate, "Use a template"),
        { done: ui.templateSheet },
      );
      await t.still("templates", "Five templates");
      if (await scroll(t, "end"))
        await t.still("templates-end", "The last of the templates");
      await t.record(
        "templates-back",
        "Back to the numbers",
        () => t.tap(ui.inSheet("Back"), "Back"),
        { done: ui.countSheet },
      );
      await t.tap(ui.useTemplate, "Use a template");
      await t.record(
        "template-pick",
        "Upper / Lower opens Upper A",
        () => t.tap(ui.template("Upper / Lower"), "Upper / Lower"),
        { done: ui.seeDay },
      );
      await t.still("template-lifts", "Upper A, nothing picked");
      await toWeek(t);
      await t.still("template-week", "Four named days, all empty");
    },
  },
  {
    id: "start-template-draft",
    group: "1 Entry",
    title: "A template in place of a draft",
    from: "picked",
    async play(t, storage) {
      await t.open({ storage });
      await t.tap(button("Start over"), "Start over");
      await t.tap(ui.inSheet("Replace draft"), "Replace draft");
      await t.tap(ui.useTemplate, "Use a template");
      await t.find(ui.templateSheet);
      await t.still("templates-replace", "The templates say what they replace");
      await t.page.keyboard.press("Escape");
      await t.find(ui.countSheet);
      await t.page.keyboard.press("Escape");
      await gone(t);
      t.check("backing out keeps the draft", await t.has(ui.resume));
    },
  },
  {
    id: "start-template-large",
    group: "1 Entry",
    title: "Templates at 200% text",
    async play(t) {
      await t.open({ scale: 2 });
      await seed(t, null);
      await t.tap(ui.build, "Build my own");
      await t.find(ui.countSheet);
      await t.still("count-large", "The day count at 200% text");
      await scroll(t, "end");
      await t.still("count-large-end", "The rest of it");
      await t.tap(ui.useTemplate, "Use a template");
      await t.find(ui.templateSheet);
      await t.still("templates-large", "Templates at 200% text");
      await scroll(t, "end");
      await t.still("templates-large-end", "The last of them at 200% text");
    },
  },
  {
    id: "start-template-reduced",
    group: "1 Entry",
    title: "Templates with reduced motion",
    async play(t) {
      await t.open({ reduced: true });
      await seed(t, null);
      await t.tap(ui.build, "Build my own");
      await t.record(
        "templates-open-reduced",
        "The templates come up without moving",
        () => t.tap(ui.useTemplate, "Use a template"),
        { done: ui.templateSheet },
      );
    },
  },

  {
    id: "start-copy",
    group: "1 Entry",
    title: "The plan in use, copied",
    async play(t) {
      await seed(t, "month", "#/plan");
      const plan = await t.page.getByRole("heading", { level: 1 }).innerText();
      await askForStart(t);
      await t.still("count-plan", "The day count for someone with a plan");
      await t.record(
        "copy-plan",
        "The copy opens in Week",
        () => t.tap(ui.copyPlan, "Copy current plan"),
        { done: ui.save },
      );
      await t.still("copied-week", "The copied split");
      await scroll(t, "end");
      await t.still("copied-week-end", "The rest of it");
      await t.tap(button(/^(Back to )?Day 1$/), "Back to Day 1");
      await t.find(ui.addLifts);
      await t.still("copied-day", "Its first day");
      await toWeek(t);
      await t.tap(ui.save, "Save plan");
      await t.find(ui.anySheet);
      await t.still("copied-replace", "Saving it asks before replacing");
      await t.page.keyboard.press("Escape");
      await gone(t);
      await t.page.evaluate(() => (location.hash = "#/plan"));
      await t.find(button(/^New plan/));
      t.check("the plan in use is still there", await t.has(ui.heading(plan)));
    },
  },
  {
    id: "start-copy-draft",
    group: "1 Entry",
    title: "Copying the plan in place of a draft",
    from: "replacing",
    async play(t, storage) {
      await t.open({ storage });
      await t.page.goto(`${t.server.url}#/plan`);
      await t.tap(button(/^New plan/), "New plan");
      await t.tap(button("Start over"), "Start over");
      await t.tap(ui.inSheet("Replace draft"), "Replace draft");
      await t.find(ui.copyPlan);
      await t.still("count-plan-replace", "The count says what goes");
    },
  },
  {
    id: "start-copy-stuck",
    group: "1 Entry",
    title: "A plan that a split cannot hold",
    async play(t) {
      await tooManySets(t);
      await t.still("copy-stuck", "Why it can’t be copied yet");
      t.check("no button to copy it", !(await t.has(ui.copyPlan)));
    },
  },
  {
    id: "start-copy-large",
    group: "1 Entry",
    title: "Copying at 200% text",
    async play(t) {
      await t.open({ scale: 2 });
      await tooManySets(t);
      await t.still("copy-stuck-large", "Why not, at 200% text");
      await scroll(t, "end");
      await t.still("copy-stuck-large-end", "The rest of it");
      await t.page.keyboard.press("Escape");
      await gone(t);
      await seed(t, "month", "#/plan");
      await askForStart(t);
      await t.still("count-plan-large", "Both shortcuts at 200% text");
      await t.tap(ui.copyPlan, "Copy current plan");
      await t.find(ui.save);
      await t.still("copied-week-large", "The copied split at 200% text");
    },
  },
  {
    id: "start-copy-reduced",
    group: "1 Entry",
    title: "Copying with reduced motion",
    async play(t) {
      await t.open({ reduced: true });
      await seed(t, "month", "#/plan");
      await askForStart(t);
      await t.record(
        "copy-plan-reduced",
        "The copy opens without moving",
        () => t.tap(ui.copyPlan, "Copy current plan"),
        { done: ui.save },
      );
    },
  },

  /* 2 Lifts */
  {
    id: "lifts-pick",
    group: "2 Lifts",
    title: "Picking three in a row, then all of Upper",
    from: "blank",
    async play(t, storage) {
      await resume(t, storage);
      await t.record(
        "name-upper",
        "Upper names the day",
        () => shape(t, "Upper"),
        {
          still: { "day 1": ui.day(1), Week: ui.week, "See day": ui.seeDay },
        },
      );
      await t.still("lifts-upper", "Upper shortlist");
      const spots = [];
      for (const name of UPPER.slice(0, 3)) {
        const row = await t.find(ui.row(name));
        const at = await row.boundingBox();
        spots.push([at.x + at.width / 2, at.y + at.height / 2]);
      }
      // Without waiting for the screen in between, as a thumb would.
      await t.record(
        "pick-three",
        "Three lifts picked in rhythm",
        async () => {
          for (const [x, y] of spots) await t.page.touchscreen.tap(x, y);
          await picked(t, UPPER[2]);
        },
        {
          still: {
            ...shell,
            "See day": ui.seeDay,
            "first row": ui.row(UPPER[0]),
            "fourth row": ui.row(UPPER[3]),
          },
        },
      );
      for (const name of UPPER.slice(0, 3))
        t.check(`${name} was picked by the quick taps`, await pressed(t, name));
      await t.still("lifts-three", "Three lifts, as in the proposal");
      await pick(t, UPPER.slice(3));
      await t.still("lifts-six", "All six of Upper");
      await scroll(t, 900);
      await t.still("lifts-library", "Further down the library");
    },
  },
  {
    id: "lifts-toggle",
    group: "2 Lifts",
    title: "Five quick taps on one row",
    from: "blank",
    async play(t, storage) {
      await resume(t, storage);
      const name = UPPER[0];
      const at = await (await t.find(ui.row(name))).boundingBox();
      await t.record(
        "toggle-fast",
        "One row tapped five times without a pause",
        async () => {
          for (let i = 0; i < 5; i++)
            await t.page.touchscreen.tap(
              at.x + at.width / 2,
              at.y + at.height / 2,
            );
          await picked(t, name);
        },
        { still: { ...shell, row: ui.row(name), "See day": ui.seeDay } },
      );
      t.check("five taps leave it picked", await pressed(t, name));
    },
  },
  {
    id: "lifts-days",
    group: "2 Lifts",
    title: "The day selector, interrupted",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toLifts(t, 1);
      await t.still("lifts-in-day", "Lifts already in the day");
      await t.record("day-switch", "Day 1 to Day 3", () => t.tap(ui.day(3)), {
        still: { ...shell, "day 3": ui.day(3), "See day": ui.seeDay },
      });
      const spots = [];
      for (const n of [1, 4, 2]) {
        const at = await (await t.find(ui.day(n))).boundingBox();
        spots.push([at.x + at.width / 2, at.y + at.height / 2]);
      }
      await t.record(
        "day-interrupt",
        "Day 3 to 1, 4 and 2 before the line arrives",
        async () => {
          for (const [x, y] of spots) await t.page.touchscreen.tap(x, y);
        },
        { still: { ...shell, "day 4": ui.day(4), "See day": ui.seeDay } },
      );
      const two = await t.find(ui.day(2));
      t.check(
        "the last day tapped wins",
        await two.evaluate(
          (el) =>
            /selected/i.test(el.getAttribute("aria-label") ?? "") ||
            el.matches(
              '[aria-pressed="true"], [aria-current]:not([aria-current="false"]), [aria-selected="true"], [aria-checked="true"], :checked',
            ),
        ),
      );
      await t.record("see-day", "Lifts to Day", () => t.tap(ui.seeDay), {
        done: ui.addLifts,
        still: shell,
      });
      await t.record(
        "add-lifts",
        "Day back to Lifts",
        () => t.tap(ui.addLifts),
        {
          done: ui.seeDay,
          still: shell,
        },
      );
      await t.tap(ui.row(LOWER[0]), "A lift in the day");
      await t.find(ui.anySheet);
      t.check("a lift already in the day opens instead of going away", true);
      await t.still("lifts-in-day-open", "It opens from the list");
    },
  },
  {
    id: "lifts-muscle",
    group: "2 Lifts",
    title: "Muscle filter",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      await t.tap(ui.filter("Muscle"), "Muscle");
      await t.settle();
      await t.still("muscle", "Muscle, before choosing");
      const back = ["button", "radio", "tab", "option"].map(
        (role) => (p) => p.getByRole(role, { name: /^Hamstrings\b/ }),
      );
      await t.tap(back, "Hamstrings");
      await t.settle();
      await t.still("muscle-chosen", "Muscle, hamstrings");
    },
  },
  {
    id: "search",
    group: "2 Lifts",
    title: "Search with the keyboard up",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      await toLifts(t, 2);
      await t.tap(ui.filter("Search"), "Search");
      const box = await t.find(ui.searchBox);
      t.check(
        "Search puts the cursor in the field",
        await box.evaluate((el) => el === document.activeElement),
      );
      await t.keyboard(true);
      await t.still("search-empty", "Search, keyboard up");
      const top = t.keyboardTop();
      for (const [name, ways] of [
        ["the day selector", ui.day(2)],
        ["Week", ui.week],
        ["the field", ui.searchBox],
      ]) {
        const loc = await t.has(ways);
        const at = loc && (await loc.boundingBox());
        t.check(
          `${name} is above the keyboard`,
          at && at.y >= 0 && at.y + at.height <= top + 1,
          at
            ? `ends at ${Math.round(at.y + at.height)}, keyboard at ${top}`
            : "missing",
        );
      }
      for (const [id, words, lift] of [
        ["search-rdl", "RDL", "Romanian Deadlift"],
        ["search-db", "DB bench", "Dumbbell Bench Press"],
      ]) {
        await box.fill(words);
        const row = await t.has(ui.row(lift), 2500);
        t.check(`“${words}” finds ${lift}`, row);
        await t.still(id, `“${words}”`);
        if (row && id === "search-rdl") {
          await t.record(
            "search-pick",
            "A pick keeps the query",
            () => t.tap(ui.row(lift)),
            {
              still: { field: ui.searchBox, row: ui.row(lift), Week: ui.week },
            },
          );
          t.check(
            "the query stays after a pick",
            (await box.inputValue()) === words,
          );
          await t.still("search-picked", "Picked, query kept");
        }
      }
      await box.fill("belt squat");
      await t.settle();
      await t.still("search-missing", "“belt squat” is not in the library");
    },
  },
  {
    id: "search-hidden",
    group: "2 Lifts",
    title: "A lift the settings rule out",
    async play(t) {
      await seedProfile(t, {
        excluded: ["lat-pulldown"],
        equipment: ["dumbbell", "cable", "machine", "bodyweight"],
      });
      await t.tap(button(/^New plan/), "New plan");
      await begin(t, 3);
      await t.still("lifts-history", "The list for someone with a history");
      await t.tap(ui.filter("Search"), "Search");
      const box = await t.find(ui.searchBox);
      await box.fill("bench");
      await t.settle();
      await t.still("search-equipment", "“bench” without a barbell");
      await box.fill("lat pulldown");
      await t.settle();
      await t.still("search-avoided", "“lat pulldown” on the avoid list");
    },
  },
  {
    id: "unresolved",
    group: "2 Lifts",
    title: "A name that is not in the library, kept, matched",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      await t.tap(ui.filter("Search"), "Search");
      await (await t.find(ui.searchBox)).fill("Belt squat");
      await t.tap(button(/^Keep/), "Keep in draft");
      await t.settle();
      await t.still("uncounted-lifts", "Kept, one lift uncounted");
      t.check(
        "says that a lift is uncounted",
        await t.has(ui.text(/1 lift uncounted/), 1500),
      );
      const see = await t.has(ui.seeDay);
      if (!see) await t.page.keyboard.press("Escape");
      await t.tap(ui.seeDay, "See day");
      await t.find(ui.addLifts);
      await scroll(t, "end");
      await t.still("uncounted-day", "In the day");
      await t.tap([ui.row("Belt squat"), button(/Belt squat/)], "Belt squat");
      await t.find(ui.anySheet);
      await t.still("uncounted-open", "Choosing what it really is");
      await t.tap(ui.close, "Close");
      await gone(t);
      await toWeek(t);
      await t.still("uncounted-week", "Week does not count it");
    },
  },
  {
    id: "recall",
    group: "2 Lifts",
    title: "Finding a lift by what it looks like",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      await toLifts(t, 2);
      const box = await remember(t, "");
      await box.focus();
      await t.keyboard(true);
      await t.record(
        "recall-type",
        "Typing what is remembered",
        () => box.pressSequentially(RECALL, { delay: 20 }),
        {
          done: ui.row(RECALLED),
          still: { field: ui.searchBox, Week: ui.week, "day 1": ui.day(1) },
        },
      );
      await t.still("recall-found", "The lift, with the keyboard up");
      const row = await t.find(ui.row(RECALLED));
      t.check("nothing is picked by itself", !(await pressed(t, RECALLED)));
      const at = await row.boundingBox();
      const days = await (await t.find(ui.day(1))).boundingBox();
      t.check(
        "the whole result is above the days",
        at.y + at.height <= days.y + 1,
        `ends at ${Math.round(at.y + at.height)}, days at ${Math.round(days.y)}`,
      );
      await t.record(
        "recall-toggle",
        "Picked, taken back and picked in one go",
        async () => {
          for (let i = 0; i < 3; i++)
            await t.page.touchscreen.tap(at.x + at.width / 2, at.y + 20);
          await picked(t, RECALLED);
        },
        {
          still: {
            field: ui.searchBox,
            row: ui.row(RECALLED),
            Week: ui.week,
          },
        },
      );
      t.check("the words stay", (await box.inputValue()) === RECALL);
      await t.still("recall-picked", "Picked, words kept");
      await t.keyboard(false);
      await t.page.keyboard.press("Enter");
      await remember(t, "open my arms");
      await t.still("recall-several", "Three lifts it can mean");
      await scroll(t, "end");
      await t.still("recall-none", "Below them, none of these");
      await remember(t, "curl");
      await t.still("recall-names", "Results for a name");
      await t.tap(ui.seeDay, "See day");
      await t.tap(ui.row(RECALLED), RECALLED);
      await t.find(ui.sheet(RECALLED));
      await t.still("recall-details", "The same words in lift details");
    },
  },
  {
    id: "recall-hidden",
    group: "2 Lifts",
    title: "A remembered lift the settings rule out",
    async play(t) {
      await seedProfile(t, {
        excluded: ["db-reverse-fly"],
        equipment: ["dumbbell", "bodyweight"],
      });
      await t.tap(button(/^New plan/), "New plan");
      await begin(t, 3);
      await remember(t, RECALL);
      await t.still("recall-equipment", "The lift needs machines");
      await remember(t, "open my arms");
      await t.still("recall-avoided", "One avoided, two without equipment");
      await scroll(t, "end");
      await t.still("recall-avoided-end", "The rest of it");
    },
  },
  {
    id: "recall-match",
    group: "2 Lifts",
    title: "A description kept in the draft, matched later",
    from: "blank",
    async play(t, storage) {
      await resume(t, storage);
      await remember(t, "Open my arms");
      await t.tap(button(/^Keep/), "Keep in draft");
      await t.still("recall-kept", "Kept, uncounted");
      await t.tap(ui.seeDay, "See day");
      await t.tap(button(/^\d* ?Open my arms/), "Open my arms");
      await t.find(ui.anySheet);
      await t.settle();
      const box = await t.find((p) =>
        p.getByRole("searchbox", { name: "Search the library" }),
      );
      await box.fill("open my arms");
      await t.still("recall-library", "The library says what each looks like");
    },
  },
  {
    id: "recall-large",
    group: "6 Extremes",
    title: "Finding a lift by description at 200 %",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage, { scale: 2 });
      await toLifts(t, 2);
      const box = await remember(t, RECALL);
      await box.focus();
      await t.keyboard(true);
      await t.still("recall-large-keys", "Keyboard up at 200 %");
      await t.keyboard(false);
      await t.page.keyboard.press("Enter");
      await t.still("recall-large", "The result at 200 %");
      const long = "Dumbbell Overhead Triceps Extension";
      await remember(t, long);
      await t.tap(ui.row(long), long);
      await picked(t, long);
      await t.still("recall-large-long", "The longest name at 200 %");
      await t.tap(ui.seeDay, "See day");
      await t.tap(ui.row(long), long);
      await t.find(ui.sheet(long));
      await t.still("recall-large-details", "Its details at 200 %");
    },
  },
  {
    id: "recall-reduced",
    group: "6 Extremes",
    title: "Picking a described lift with reduced motion",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage, { reduced: true });
      await toLifts(t, 2);
      await remember(t, RECALL);
      await t.record(
        "recall-pick-reduced",
        "The mark is simply there",
        () => t.tap(ui.row(RECALLED), RECALLED),
        {
          still: { field: ui.searchBox, row: ui.row(RECALLED), Week: ui.week },
        },
      );
      t.check("one tap picks it", await pressed(t, RECALLED));
    },
  },

  /* 3 Day */
  {
    id: "day",
    group: "3 Day",
    title: "Upper, Lower and the copied days",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toDay(t, 1);
      await t.still("day-upper", "Upper A");
      await toDay(t, 4);
      await t.still("day-copy", "Lower B, copied and changed");
    },
  },
  {
    id: "finish",
    group: "3 Day",
    title: "Reviewed, finished, on to a fresh day",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      await reads(t, ui.seeDay, "Review day");
      await t.record("finish-review", "Review day", () => t.tap(ui.seeDay), {
        done: ui.finish,
        still: shell,
      });
      await leadsTo(t, 2);
      t.check("lifts can still be added", await t.has(ui.addLifts));
      await t.still("finish-day", "Six lifts, one way on");
      await t.record(
        "finish-next",
        "Finished, Day 2 opens",
        () => t.tap(ui.finish, "Finish"),
        { done: ui.seeDay, still: { "day 1": ui.day(1), Week: ui.week } },
      );
      await reads(t, ui.seeDay, "See day");
      t.check("Day 2 is chosen", await chosen(t, 2));
      await marked(t, 1, "done");
      await marked(t, 2, "empty");
      const top = await listTop(t);
      t.check("the fresh day starts at the top", top === 0, `${top} px`);
      await t.still("finish-fresh", "Day 2, fresh, Day 1 ticked");
      await t.tap(ui.seeDay, "See day");
      await t.find(ui.addLifts);
      t.check("an empty day cannot be finished", !(await t.has(ui.finish)));
      await toDay(t, 1);
      await reads(t, ui.goOn, "Go to Day 2");
      await t.still("finish-done", "Day 1 again, already finished");
      await toLifts(t, 1);
      await pick(t, PRESSES.slice(0, 1));
      // Another lift takes the check away.
      await marked(t, 1, "changed");
      await toDay(t, 1);
      await leadsTo(t, 2);
      await t.still("finish-changed", "Changed, to be finished again");
    },
  },
  {
    id: "finish-last",
    group: "3 Day",
    title: "The last day finished, then Week",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await finishUpTo(t, 4);
      await t.still("finish-last", "Three days ticked, the last one open");
      await t.record(
        "finish-week",
        "Finished, Week opens",
        () => t.tap(ui.finish, "Finish"),
        { done: ui.save },
      );
      const days = await t.find((p) => p.getByRole("region", { name: "Days" }));
      const rows = (await days.innerText()).replace(/\s+/g, " ");
      t.check(
        "Week says every day is done",
        /\b4 of 4 done\b/.test(rows),
        rows,
      );
      await t.still("finish-all", "Week with every day finished");
      await t.tap(button(/^4\s*Lower B\b/), "Lower B");
      await reads(t, ui.goOn, "Review week");
      for (let n = 1; n <= 4; n++) await marked(t, n, "done");
      await t.still("finish-all-day", "The last day, with every tick");
    },
  },
  {
    id: "finish-large",
    group: "6 Extremes",
    title: "Finishing days at 200 %",
    from: "week",
    async play(t, storage) {
      await resume(t, storage, { scale: 2 });
      await toDay(t, 1);
      await t.still("finish-large", "The way on at 200 %");
      // There is room for one of its two halves.
      await finishUpTo(t, 4, "Review week");
      await t.still("finish-large-last", "The last day at 200 %");
      await t.tap(ui.finish, "Finish");
      await answers(t, ui.save);
      await t.still("finish-large-week", "Week, all finished, at 200 %");
    },
  },
  {
    id: "copy",
    group: "3 Day",
    title: "Copying a day into an empty one",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      await day(t, 2);
      await t.record("copy-open", "Copy from… opens", () => t.tap(ui.copyDay), {
        done: ui.anySheet,
        still: shell,
      });
      await t.still("copy-sources", "Days to copy from");
      await t.record(
        "copy-done",
        "The copy lands",
        () => t.tap(ui.copyFrom("Upper"), "Copy Upper"),
        { done: ui.addLifts, still: { "day 1": ui.day(1), Week: ui.week } },
      );
      await t.still("copy-result", "Upper B");
    },
  },
  {
    id: "rename",
    group: "3 Day",
    title: "Renaming a day from its title",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      await rename(t, LONG);
      await t.still("rename-done", "A long name");
    },
  },
  {
    id: "editor",
    group: "3 Day",
    title: "Editing one lift, previewed, done and cancelled",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toDay(t, 4);
      const lift = "Romanian Deadlift";
      await t.record("editor-open", "A lift opens", () => t.tap(ui.row(lift)), {
        done: ui.sheet(lift),
        still: { "day 1": ui.day(1) },
      });
      await t.still("editor", "Lift details");
      const more = ui.inSheet(/^More sets/);
      await t.record(
        "editor-sets",
        "Two quick sets more",
        async () => {
          const at = await (await t.find(more)).boundingBox();
          for (let i = 0; i < 2; i++)
            await t.page.touchscreen.tap(
              at.x + at.width / 2,
              at.y + at.height / 2,
            );
        },
        { still: { "More sets": more, Done: ui.inSheet("Done") } },
      );
      await t.still("editor-preview", "Five sets, not saved yet");
      for (let i = 0; i < 3; i++) await t.tap(more, "More sets");
      await t.still("editor-many", "Eight sets");
      await t.tap(ui.close, "Close");
      await gone(t);
      t.check(
        "closing without Done changes nothing",
        /\b3 ×/.test(await (await t.find(ui.row(lift))).innerText()),
        (await (await t.find(ui.row(lift))).innerText()).replace(/\s+/g, " "),
      );
      t.check(
        "focus is back on the lift",
        (await t.focused()).includes(lift),
        await t.focused(),
      );
      // Another lift, because the app ignores a tap for 250 ms on the very spot
      // where a sheet was just closed.
      const other = LOWER[0];
      const spots = [];
      for (const name of [lift, other]) {
        const at = await (await t.find(ui.row(name))).boundingBox();
        spots.push([at.x + at.width / 2, at.y + at.height / 2]);
      }
      await t.record(
        "editor-interrupt",
        "Dismissed halfway in, another lift opened halfway out",
        async () => {
          await t.page.touchscreen.tap(...spots[0]);
          // Halfway through the motion on purpose.
          await t.page.waitForTimeout(100);
          await t.page.keyboard.press("Escape");
          await t.page.waitForTimeout(60);
          await t.page.touchscreen.tap(...spots[1]);
        },
        { still: { "day 1": ui.day(1) } },
      );
      t.check(
        "the lift tapped last is open",
        await t.has(ui.sheet(other)),
        await t.focused(),
      );
      await t.still("editor-after-interrupt", "After the interruption");
      if (await t.has(ui.anySheet)) await t.page.keyboard.press("Escape");
      await gone(t);
      await t.tap(ui.row(lift), lift);
      await t.tap(more, "More sets");
      await t.record(
        "editor-done",
        "Done closes",
        () => t.tap(ui.inSheet("Done")),
        {
          still: { "day 1": ui.day(1), Week: ui.week },
        },
      );
      await gone(t);
      await t.still("editor-saved", "One set more, with Undo");
    },
  },
  {
    id: "swap",
    group: "3 Day",
    title: "Swap, Move to day",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toDay(t, 1);
      const lift = UPPER[0];
      await t.tap(ui.row(lift), lift);
      await t.record(
        "swap-open",
        "Swap replaces the view",
        () => t.tap(ui.inSheet("Swap")),
        {
          done: ui.sheet(/^Swap/),
        },
      );
      await t.still("swap", "Same movement first");
      await t.tap(ui.inSheet(/^Back/), "Back");
      await t.tap(ui.inSheet("Move to day"), "Move to day");
      await t.find(ui.sheet(/^Move/));
      await t.still("move", "Other days with their minutes");
      await t.tap(ui.inSheet(/Lower A/), "Lower A");
      await gone(t);
      await t.still("moved", "Moved, with Undo");
      await t.tap(ui.undo, "Undo");
      await t.find(ui.row(lift));
      await t.settle();
      t.check(
        "Undo brings the lift back first",
        (await order(t))[0]?.includes(lift),
        (await order(t)).join(" | "),
      );
      t.check(
        "focus after Undo is on the lift",
        (await t.focused()).includes(lift),
        await t.focused(),
      );
    },
  },
  {
    id: "move-compare",
    group: "3 Day",
    title: "Every other day for one lift, before and after",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toDay(t, 1);
      await t.tap(ui.row(UPPER[4]), UPPER[4]);
      await t.find(ui.sheet(UPPER[4]));
      await t.record("move-open", "The other days", () => toMoves(t), {
        done: ui.sheet(`Move ${UPPER[4]}`),
      });
      await t.still("move-curl", "Cable Curl, before and after");
      const says = async (name, words) => {
        const text = await (await t.find(ui.inSheet(name))).innerText();
        t.check(`${name} says ${words}`, text.includes(words), text);
      };
      await says(/Lower A/, "~46 → ~53 min");
      await says(/Lower A/, "Biceps 0 → 3 sets");
      await scroll(t, "end");
      await t.still("move-curl-end", "The last day");
      await t.tap(ui.inSheet("Back"), "Back");
      await t.find(ui.sheet(UPPER[4]));
      await t.settle();
      await t.tap(ui.inSheet("More sets"), "More sets");
      await toMoves(t);
      await t.still("move-pending", "With a set that is not saved yet");
      await t.record(
        "move-done",
        "It leaves for Lower A",
        () => t.tap(ui.inSheet(/Lower A/), "Lower A"),
        {
          done: ui.undo,
          still: { Week: ui.week },
          // On the small phone its two lines scroll the list a little, so that
          // Undo is whole.
          follow: { "row above": ui.row(UPPER[3]) },
        },
      );
      await t.still("move-done", "Moved, with its set and Undo");
    },
  },
  {
    id: "move-effects",
    group: "3 Day",
    title: "A match, and what else a move brings",
    from: "effects",
    async play(t, storage) {
      await resume(t, storage);
      await toDay(t, 1);
      await t.tap(ui.row(UPPER[1]), UPPER[1]);
      await toMoves(t);
      await t.still("move-effects", "A match, and a row after a curl");
      await t.tap(ui.close, "Close");
      await gone(t);
      await toWeek(t);
      await t.tap(button("Compare days"), "Compare days");
      await t.find(ui.anySheet);
      await t.still("move-advice", "Opened from advice in Week");
    },
  },
  {
    id: "remove",
    group: "3 Day",
    title: "Remove and Undo",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toDay(t, 1);
      const lift = UPPER[2];
      const before = await order(t);
      await t.tap(ui.row(lift), lift);
      await t.record(
        "remove",
        "The row goes away",
        () => t.tap(ui.inSheet(/^Remove/)),
        {
          done: ui.undo,
          still: {
            "row above": ui.row(UPPER[1]),
            Week: ui.week,
            "day 1": ui.day(1),
          },
        },
      );
      await t.still("removed", "Removed, Undo in its place");
      await t.record("remove-undo", "Undo", () => t.tap(ui.undo), {
        done: ui.row(lift),
        still: { "row above": ui.row(UPPER[1]), Week: ui.week },
      });
      const after = await order(t);
      t.check(
        "Undo restores the order",
        String(after) === String(before),
        after.join(" | "),
      );
      t.check(
        "focus after Undo is on the lift",
        (await t.focused()).includes(lift),
        await t.focused(),
      );
      await t.still("remove-undone", "Back in its place");
    },
  },
  {
    id: "reorder",
    group: "3 Day",
    title: "Reorder with two taps",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toDay(t, 4);
      const lift = LOWER[1];
      await t.tap(ui.reorder, "Reorder");
      await t.settle();
      await t.still("reorder", "Which lift?");
      await t.tap(ui.row(lift), lift);
      await t.settle();
      await t.still("reorder-place", "Where to?");
      await t.record(
        "reorder-move",
        "It moves to 1",
        () => t.tap(ui.place(1), "Position 1"),
        {
          still: { "day 1": ui.day(1), Week: ui.week, title: ui.title },
        },
      );
      await t.still("reordered", "The hinge comes first");
      t.check(
        "it is first now",
        (await order(t))[0]?.includes(lift),
        (await order(t)).join(" | "),
      );
      t.check(
        "the moved lift keeps focus",
        (await t.focused()).includes(lift),
        await t.focused(),
      );
    },
  },

  /* 4 Week */
  {
    id: "week",
    group: "4 Week",
    title: "Totals, a muscle, training settings",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toDay(t, 1);
      await t.record("week-open", "Week opens", () => t.tap(ui.week), {
        done: ui.save,
      });
      await t.still("week", "Four days and their totals");
      await t.record(
        "muscle-open",
        "Chest shows where its sets are",
        () =>
          t.tap((p) => p.getByRole("button", { name: /^Chest\b/ }), "Chest"),
        { still: { "Save plan": ui.save } },
      );
      await t.still("week-muscle", "Chest, by day");
      if (await t.has(ui.anySheet)) {
        await t.page.keyboard.press("Escape");
        await gone(t);
      }
      await scroll(t, 420);
      await t.still("week-middle", "Direct sets");
      await scroll(t, "end");
      await t.still("week-end", "The end of Week");
      t.check(
        "Save plan stays in view",
        await (
          await t.find(ui.save)
        ).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= innerHeight;
        }),
      );
    },
  },
  {
    id: "repeat",
    group: "4 Week",
    title: "Three chest presses, another lift, kept",
    from: "presses",
    async play(t, storage) {
      await resume(t, storage);
      await toWeek(t);
      await t.still("repeat-week", "Three chest presses on Upper");
      await openRepeat(t);
      await t.still("repeat-sheet", "What is there and what else there is");
      await t.record(
        "repeat-which",
        "Cable Fly asks what it replaces",
        () => t.tap(ui.inSheet(/^Cable Fly/), "Cable Fly"),
        { done: ui.sheet("Use Cable Fly") },
      );
      await t.still("repeat-which", "Which lift it replaces");
      await t.tap(ui.inSheet("Back"), "Back");
      await t.find(ui.sheet("Three chest presses"));
      await t.settle();
      t.check(
        "Back returns to what there is",
        (await t.focused()).includes("Three chest presses"),
        await t.focused(),
      );
      await t.tap(ui.inSheet(/^Cable Fly/), "Cable Fly");
      await t.tap(ui.inSheet(/^Machine Chest Press/), "Machine Chest Press");
      await gone(t);
      await t.still("repeat-swapped", "Replaced, with Undo at its day");
      await t.tap(ui.undo, "Undo");
      await t.find(ui.text("Three chest presses, 9 sets."));
      await openRepeat(t);
      await t.tap(ui.inSheet("Keep as is"), "Keep as is");
      await gone(t);
      t.check(
        "what was kept is not said again",
        !(await t.has(ui.text("Three chest presses, 9 sets."))),
      );
      await t.still("repeat-kept", "Kept as it is");
    },
  },
  {
    id: "move-large",
    group: "6 Extremes",
    title: "Comparing days at 200 %",
    from: "effects",
    async play(t, storage) {
      await resume(t, storage, { scale: 2 });
      await toDay(t, 1);
      await t.tap(ui.row(UPPER[1]), UPPER[1]);
      await t.tap(ui.inSheet("More sets"), "More sets");
      await toMoves(t);
      await t.still("move-large", "The numbers at 200 %");
      await scroll(t, 300);
      await t.still("move-large-days", "The days at 200 %");
      await scroll(t, "end");
      await t.still("move-large-end", "The last day at 200 %");
    },
  },
  {
    id: "move-reduced",
    group: "6 Extremes",
    title: "Comparing days with reduced motion",
    from: "week",
    async play(t, storage) {
      await resume(t, storage, { reduced: true });
      await toDay(t, 1);
      await t.tap(ui.row(UPPER[4]), UPPER[4]);
      await t.find(ui.sheet(UPPER[4]));
      await t.record(
        "move-reduced-open",
        "The other days, reduced motion",
        () => toMoves(t),
        { done: ui.sheet(`Move ${UPPER[4]}`) },
      );
      await t.still("move-reduced", "Other days, reduced motion");
      await t.record(
        "move-reduced-done",
        "It leaves, reduced motion",
        () => t.tap(ui.inSheet(/Lower A/), "Lower A"),
        { done: ui.undo, still: { Week: ui.week } },
      );
    },
  },
  {
    id: "repeat-large",
    group: "6 Extremes",
    title: "Repeated lifts at 200 %",
    from: "presses",
    async play(t, storage) {
      await resume(t, storage, { scale: 2 });
      await toWeek(t);
      const more = await t.find(button("See other chest lifts"));
      await more.scrollIntoViewIfNeeded();
      await t.still("repeat-large-week", "Three chest presses at 200 %");
      await openRepeat(t);
      await t.still("repeat-large-sheet", "What is there at 200 %");
      await scroll(t, "end");
      await t.still("repeat-large-others", "Other lifts at 200 %");
      await t.tap(ui.inSheet(/^Cable Fly/), "Cable Fly");
      await t.find(ui.sheet("Use Cable Fly"));
      await t.still("repeat-large-which", "Which lift at 200 %");
    },
  },
  {
    id: "repeat-reduced",
    group: "6 Extremes",
    title: "Repeated lifts with reduced motion",
    from: "presses",
    async play(t, storage) {
      await resume(t, storage, { reduced: true });
      await toWeek(t);
      await t.record(
        "repeat-reduced-open",
        "The sheet opens, reduced motion",
        () => openRepeat(t),
        { still: { "Save plan": ui.save } },
      );
      await t.still("repeat-reduced", "Repeated lifts, reduced motion");
    },
  },
  {
    id: "room",
    group: "4 Week",
    title: "Room for rear delts in 45 minutes on Upper A",
    from: "proposal",
    async play(t, storage) {
      await resume(t, storage);
      await toWeek(t);
      const muscle = await t.find(ui.muscle("Rear delts"));
      await muscle.scrollIntoViewIfNeeded();
      await t.settle();
      const top = await paneTop(t);
      await t.tap(ui.muscle("Rear delts"), "Rear delts");
      await t.find(ui.inSheet("Find room"));
      await t.still("room-muscle", "Rear delts, with both ways on");
      await t.record(
        "room-open",
        "Find room opens",
        () => t.tap(ui.inSheet("Find room"), "Find room"),
        { done: ui.sheet("Find room for rear delts") },
      );
      await t.still("room-ask", "Lift, day, time and scope");
      await t.tap(ui.inSheet(/Change$/), "Change");
      await t.find(ui.sheet("Lifts for rear delts"));
      await t.still("room-lifts", "Another exact lift");
      await t.tap(ui.inSheet("Back"), "Back");
      await t.find(ui.sheet("Find room for rear delts"));
      await atMinutes(t, 45);
      await t.record(
        "room-options",
        "The options come up",
        () => t.tap(ui.inSheet("See options"), "See options"),
        { done: ui.sheet("45 min on Upper A") },
      );
      await t.still("room-choices", "What fits, and what does not");
      await scroll(t, "end");
      await t.still("room-choices-end", "The end of the options");
      await t.record(
        "room-preview",
        "One option in full",
        () => t.tap(ui.inSheet(SWAP_AND_MOVE), "Replace and move"),
        { done: ui.inSheet("Apply") },
      );
      await t.still("room-choice", "The whole change");
      const words = await (await t.find(ui.anySheet)).innerText();
      for (const says of ["~56 → ~42 min", "~46 → ~60 min", "+3", "−3"])
        t.check(`the preview says ${says}`, words.includes(says), words);
      await scroll(t, "end");
      await t.still("room-choice-end", "Its end");
      await t.record(
        "room-apply",
        "Applied, with Undo below the muscles",
        () => t.tap(ui.inSheet("Apply"), "Apply"),
        { done: ui.undo, still: { "Save plan": ui.save } },
      );
      await t.still("room-applied", "Rear delts at 3, with Undo");
      await t.record("room-undo", "Undo", () => t.tap(ui.undo, "Undo"));
      t.check(
        "focus after Undo is on the muscle",
        (await t.focused()).includes("Rear delts"),
        await t.focused(),
      );
      const back = await paneTop(t);
      t.check(
        "Undo restores the place",
        Math.abs(back - top) <= 1,
        `${top} → ${back}`,
      );
      await t.still("room-undone", "As it was");
    },
  },
  {
    id: "room-every",
    group: "4 Week",
    title: "The same 45 minutes on every day",
    from: "proposal",
    async play(t, storage) {
      await resume(t, storage);
      await toRoom(t, "Rear delts");
      await atMinutes(t, 45);
      await t.tap(everyDay, "Every day");
      await t.still("room-every-ask", "Every day");
      await t.tap(ui.inSheet("See options"), "See options");
      await t.find(ui.sheet("45 min on every day"));
      await t.still("room-every", "Why the move no longer fits");
      await scroll(t, "end");
      await t.still("room-every-end", "The end of the options");
      await t.tap(ui.inSheet(SWAP_AND_MOVE), "Replace and move");
      await t.find(ui.inSheet("Apply anyway"));
      await t.still("room-every-choice", "Every day that is over");
      await scroll(t, "end");
      await t.still("room-every-choice-end", "Its end");
    },
  },
  {
    id: "room-uncounted",
    group: "4 Week",
    title: "Nothing is certain with an uncounted lift",
    from: "proposal",
    async play(t, storage) {
      await resume(t, storage);
      await toLifts(t, 2);
      await t.tap(ui.filter("Search"), "Search");
      await (await t.find(ui.searchBox)).fill("belt squat");
      await t.tap(button(/^Keep/), "Keep in draft");
      await t.page.keyboard.press("Escape");
      await toWeek(t);
      await toRoom(t, "Rear delts");
      await t.tap(ui.inSheet("See options"), "See options");
      await t.find(ui.text(/counted yet, so no time/));
      await t.still("room-uncounted", "May fit, and why it is not sure");
      await t.tap(ui.inSheet(/^Add/), "Add");
      await t.find(ui.inSheet("Apply"));
      await t.still("room-uncounted-choice", "No claim that it fits");
    },
  },
  {
    id: "room-six",
    group: "6 Extremes",
    title: "Room in a week of six with a long name",
    from: "six",
    async play(t, storage) {
      await resume(t, storage);
      await toLifts(t, 1);
      await rename(t, LONG);
      await toWeek(t);
      await t.tap(ui.muscle("Rear delts"), "Rear delts");
      await t.find(ui.inSheet("Find room"));
      await t.still("room-six-muscle", "Both ways on, long name");
      await t.tap(ui.inSheet("Find room"), "Find room");
      await t.find(ui.inSheet("See options"));
      await t.tap(
        (p) => p.getByRole("dialog").locator("label").filter({ hasText: "1" }),
        "Day 1",
      );
      await atMinutes(t, 45);
      await t.still("room-six-ask", "Six days");
      await t.tap(ui.inSheet("See options"), "See options");
      await t.find(ui.inSheet(/^(Add|Replace)/));
      await t.still("room-six-choices", "Options with a long name");
      await t.tap(ui.inSheet(/^(Add|Replace)/), "The first");
      await t.find(ui.inSheet(/^Apply/));
      await t.still("room-six-choice", "One of them in full");
    },
  },
  {
    id: "room-large",
    group: "6 Extremes",
    title: "Find room at 200 %",
    from: "proposal",
    async play(t, storage) {
      await resume(t, storage, { scale: 2 });
      await toWeek(t);
      await t.tap(ui.muscle("Rear delts"), "Rear delts");
      await t.find(ui.inSheet("Find room"));
      await t.still("room-large-muscle", "Rear delts at 200 %");
      await t.tap(ui.inSheet("Find room"), "Find room");
      await t.find(ui.inSheet("See options"));
      await t.still("room-large-ask", "What is asked at 200 %");
      await scroll(t, "end");
      await t.still("room-large-ask-end", "Its end at 200 %");
      await atMinutes(t, 45);
      await t.tap(ui.inSheet("See options"), "See options");
      await t.find(ui.sheet("45 min on Upper A"));
      await t.still("room-large-choices", "Options at 200 %");
      await t.tap(ui.inSheet(SWAP_AND_MOVE), "Replace and move");
      await t.find(ui.inSheet("Apply"));
      await t.still("room-large-choice", "The change at 200 %");
      await scroll(t, "end");
      await t.still("room-large-choice-end", "Its end at 200 %");
      await t.tap(ui.inSheet("Apply"), "Apply");
      await gone(t);
      await t.still("room-large-applied", "Applied at 200 %");
    },
  },
  {
    id: "room-reduced",
    group: "6 Extremes",
    title: "Find room with reduced motion",
    from: "proposal",
    async play(t, storage) {
      await resume(t, storage, { reduced: true });
      await toRoom(t, "Rear delts");
      await atMinutes(t, 45);
      await t.record(
        "room-reduced-options",
        "The options, reduced motion",
        () => t.tap(ui.inSheet("See options"), "See options"),
        { done: ui.sheet("45 min on Upper A") },
      );
      await t.tap(ui.inSheet(SWAP_AND_MOVE), "Replace and move");
      await t.find(ui.inSheet("Apply"));
      await t.record(
        "room-reduced-apply",
        "Applied, reduced motion",
        () => t.tap(ui.inSheet("Apply"), "Apply"),
        { done: ui.undo, still: { "Save plan": ui.save } },
      );
      await t.still("room-reduced", "Applied, reduced motion");
    },
  },
  {
    id: "week-reorder",
    group: "4 Week",
    title: "Reorder, add and remove days",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toWeek(t);
      await t.tap(ui.reorder, "Reorder");
      await t.settle();
      await t.still("week-reorder", "Which day?");
      await t.tap(button(/Lower B/), "Lower B");
      await t.settle();
      await t.still("week-reorder-place", "Where to?");
      await t.record(
        "week-reorder-move",
        "Lower B becomes day 1",
        () => t.tap(ui.place(1)),
        {
          still: { "Save plan": ui.save },
        },
      );
      await t.still("week-reordered", "Lower B first");
      await t.record(
        "week-remove",
        "A day goes away",
        () => t.tap(button("Remove Upper A"), "Remove Upper A"),
        { done: ui.undo, still: { "Save plan": ui.save } },
      );
      await t.still("week-removed", "Removed, Undo in its place");
      await t.tap(ui.undo, "Undo");
      await t.find(button(/^Upper A/));
      await t.tap(button("Done"), "Done");
      await t.tap(button("Add day"), "Add day");
      await t.settle();
      t.check("Add day adds a fifth", await t.has(button(/^5\b/)));
      await t.still("week-five", "A fifth, empty day");
    },
  },
  {
    id: "settings",
    group: "4 Week",
    title: "Training settings, from the list",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toLifts(t, 1);
      await t.tap(ui.settings, "Full gym · 60 min");
      await t.find(ui.anySheet);
      await t.still("settings", "Training settings");
      await scroll(t, 420);
      await t.still("settings-middle", "Further down");
      await scroll(t, "end");
      await t.still("settings-end", "The end of settings");
    },
  },
  {
    id: "save",
    group: "4 Week",
    title: "Saving a first plan",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toWeek(t);
      await t.tap(ui.save, "Save plan");
      await t.find(button("Start Upper A"));
      await t.still("saved-today", "Today, Start Upper A");
    },
  },
  {
    id: "save-blocked",
    group: "4 Week",
    title: "Save before every day has a lift",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      await toWeek(t);
      await t.still("week-partial", "One day of four");
      const save = await t.find(ui.save);
      if (await save.isEnabled()) {
        await t.tap(ui.save, "Save plan");
        await t.settle();
        await t.still("save-blocked", "What Save says");
      }
      t.check("nothing was saved", !(await t.has(button(/^Start /))));
    },
  },
  {
    id: "replace",
    group: "4 Week",
    title: "Replacing the current block, cancelled and confirmed",
    from: "replacing",
    async play(t, storage) {
      await replaceable(t, storage);
      await t.still("replace-week", "Week with a history");
      await scroll(t, "end");
      await t.still("replace-weights", "Starting weights");
      await t.record("replace-ask", "Save asks once", () => t.tap(ui.save), {
        done: ui.anySheet,
      });
      await t.still("replace", "Ends the current block, in red");
      t.check(
        "the red button has no focus",
        !(await t.focused()).startsWith("button"),
        await t.focused(),
      );
      await t.tap(ui.inSheet(/^Cancel/), "Cancel");
      await gone(t);
      t.check("Cancel stays on Week", await t.has(ui.save));
      t.check(
        "focus is back on Save plan",
        (await t.focused()).includes("Save plan"),
        await t.focused(),
      );
      await t.tap(ui.save, "Save plan");
      await t.find(ui.anySheet);
      await t.tap(
        (p) => p.getByRole("dialog").locator(".ui-danger"),
        "Confirm",
      );
      await t.find(button(/^Start Upper A/));
      await t.still("replaced", "Today after replacing");
    },
  },
  {
    id: "fail-draft",
    group: "5 Trouble",
    title: "The draft cannot be stored",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      const lift = await t.find(ui.row("Machine Chest Press"));
      await lift.scrollIntoViewIfNeeded();
      await t.fail("draft");
      await t.record(
        "draft-fails",
        "The message arrives",
        () => t.tap(ui.row("Machine Chest Press")),
        {
          done: ui.text(/Draft hasn.t saved/),
          still: { "day 1": ui.day(1), Week: ui.week, "See day": ui.seeDay },
        },
      );
      await t.still("draft-failed-lifts", "Draft hasn’t saved, in Lifts");
      await t.tap(ui.seeDay, "See day");
      await t.still("draft-failed-day", "In Day");
      await toWeek(t);
      await t.still("draft-failed-week", "In Week");
      await t.fail(null);
      await t.tap(button(/^(Retry|Try again)/), "Retry");
      await t.page
        .getByText(/Draft hasn.t saved/)
        .first()
        .waitFor({ state: "hidden" });
      t.check("Retry clears the message", true);
    },
  },
  {
    id: "fail-plan",
    group: "5 Trouble",
    title: "The plan cannot be stored",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toWeek(t);
      await t.fail("plan");
      await t.tap(ui.save, "Save plan");
      await t.page.waitForFunction(() => window.__failed > 0);
      await t.find((p) => p.getByRole("alert"));
      await t.still("plan-failed", "The plan was not saved");
      t.check("does not claim a plan", !(await t.has(button(/^Start /))));
      await t.fail(null);
      await t.tap(button(/^(Retry|Try again|Save plan)/), "Retry");
      await t.find(button("Start Upper A"));
      t.check("Retry saves the plan", true);
    },
  },

  /* 6 Extremes */
  {
    id: "six-days",
    group: "6 Extremes",
    title: "Six days",
    from: "six",
    async play(t, storage) {
      await resume(t, storage);
      await toLifts(t, 6);
      await t.still("six-lifts", "Six days in the selector");
      await toDay(t, 5);
      await t.still("six-day", "Upper C");
      await toWeek(t);
      await t.still("six-week", "Week of six");
      await scroll(t, "end");
      await t.still("six-week-end", "Its end");
    },
  },
  {
    id: "long-names",
    group: "6 Extremes",
    title: "Long names everywhere",
    from: "picked",
    async play(t, storage) {
      await resume(t, storage);
      await rename(t, LONG);
      await t.still("long-lifts", "Lifts");
      await day(t, 2);
      await t.tap(ui.copyDay, "Copy from…");
      await t.find(ui.anySheet);
      await t.still("long-copy", "Copy a day");
      await t.page.keyboard.press("Escape");
      await gone(t);
      await toDay(t, 1);
      await t.tap(ui.row(UPPER[3]), UPPER[3]);
      await t.find(ui.anySheet);
      await t.still("long-editor", "Lift details");
      await t.page.keyboard.press("Escape");
      await gone(t);
      await toWeek(t);
      await t.still("long-week", "Week");
    },
  },
  {
    id: "large-text",
    group: "6 Extremes",
    title: "Text at 200 %",
    from: "week",
    async play(t, storage) {
      await resume(t, storage, { scale: 2 });
      await toLifts(t, 1);
      await t.still("large-lifts", "Lifts at 200 %");
      await t.tap(ui.filter("Search"), "Search");
      await (await t.find(ui.searchBox)).fill("curl");
      await t.keyboard(true);
      await t.still("large-search", "Search, keyboard up, at 200 %");
      await t.keyboard(false);
      await t.page.keyboard.press("Escape");
      await toDay(t, 1);
      await t.still("large-day", "Day at 200 %");
      await t.tap(ui.row(UPPER[3]), UPPER[3]);
      await t.find(ui.anySheet);
      await t.still("large-editor", "Lift details at 200 %");
      await t.page.keyboard.press("Escape");
      await gone(t);
      await toWeek(t);
      await t.still("large-week", "Week at 200 %");
      await scroll(t, 500);
      await t.still("large-week-middle", "Direct sets at 200 %");
    },
  },
  {
    id: "reduced-motion",
    group: "6 Extremes",
    title: "Reduced motion",
    from: "week",
    async play(t, storage) {
      await resume(t, storage, { reduced: true });
      await toLifts(t, 1);
      await t.record(
        "reduced-day",
        "Day 1 to 3, reduced motion",
        () => t.tap(ui.day(3)),
        {
          still: { ...shell, "See day": ui.seeDay },
        },
      );
      await toDay(t, 1);
      await t.record(
        "reduced-editor",
        "A lift opens, reduced motion",
        () => t.tap(ui.row(UPPER[0])),
        {
          done: ui.anySheet,
          still: { "day 1": ui.day(1) },
        },
      );
      await t.still("reduced-editor-open", "Lift details, reduced motion");
      await t.page.keyboard.press("Escape");
      await gone(t);
      await t.tap(ui.reorder, "Reorder");
      await t.tap(ui.row(UPPER[2]), UPPER[2]);
      await t.record("reduced-reorder", "Reorder, reduced motion", () =>
        t.tap(ui.place(1)),
      );
      await t.still("reduced-reordered", "Reordered, reduced motion");
    },
  },
  {
    id: "keyboard-focus",
    group: "6 Extremes",
    title: "A hardware keyboard",
    from: "week",
    async play(t, storage) {
      await resume(t, storage);
      await toLifts(t, 1);
      const key = t.engine === "webkit" ? "Alt+Tab" : "Tab";
      const stops = [];
      for (let i = 0; i < 9; i++) {
        await t.page.keyboard.press(key);
        stops.push(await t.focused());
      }
      await t.still("focus-lifts", "Focus ring in Lifts");
      const ringed = await t.page.evaluate(() => {
        const el = document.activeElement;
        const on = [el, el?.closest("label"), el?.parentElement].filter(
          Boolean,
        );
        return on.some((x) => {
          const cs = getComputedStyle(x);
          return (
            (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) ||
            cs.boxShadow !== "none"
          );
        });
      });
      t.check("the focused control shows it", ringed, stops.at(-1));
      t.check(
        "Tab reaches different controls",
        new Set(stops).size >= 6,
        stops.join(" → "),
      );
      await toDay(t, 1);
      await (await t.find(ui.row(UPPER[1]))).focus();
      await t.page.keyboard.press("Enter");
      await t.find(ui.sheet(UPPER[1]));
      t.check(
        "focus moves into the sheet",
        await t.page.evaluate(() =>
          Boolean(document.activeElement?.closest("dialog[open]")),
        ),
        await t.focused(),
      );
      await t.still("focus-editor", "Focus in the sheet");
      await t.page.keyboard.press("Escape");
      await gone(t);
      t.check(
        "Escape returns focus to the lift",
        (await t.focused()).includes(UPPER[1]),
        await t.focused(),
      );
    },
  },
];

async function pressed(t, name) {
  const row = await t.has(ui.row(name));
  return row && (await row.getAttribute("aria-pressed")) === "true";
}
/**
 * What a button is called, to the word, and what of that can be seen on it: an
 * arrow stands for some words and large text leaves some out. Case is left to
 * the styles. Nothing seen may reach out of the button.
 */
async function reads(t, ways, words, shown = words) {
  const it = await t.find(ways);
  const same = it.and(t.page.getByRole("button", { name: words, exact: true }));
  const { text, fits } = await it.evaluate((el) => {
    const edge = el.getBoundingClientRect();
    const all = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const seen = [];
    let fits = true;
    for (let node; (node = all.nextNode());) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const boxes = [...range.getClientRects()].filter((r) => r.width > 1);
      if (!boxes.length || !node.parentElement.checkVisibility()) continue;
      seen.push(node.data);
      fits &&= boxes.every(
        (r) =>
          r.left >= edge.left - 1 &&
          r.right <= edge.right + 1 &&
          r.top >= edge.top - 1 &&
          r.bottom <= edge.bottom + 1,
      );
    }
    return { text: seen.join(" ").replace(/\s+/g, " ").trim(), fits };
  });
  t.check(
    `it is called ${words}`,
    (await same.count()) === 1,
    (await it.getAttribute("aria-label")) ?? text,
  );
  t.check(
    `it shows ${shown}`,
    text.toLowerCase() === shown.toLowerCase(),
    text,
  );
  t.check(`${shown} fits its button`, fits);
}
/**
 * Until what a tap opened answers all over. The app covers the spot that was
 * tapped for 300 ms, and an audit before that finds a button under something.
 */
async function answers(t, ways) {
  const it = await t.find(ways);
  const open = await it.evaluate(async (el) => {
    // Closer together than the covered spot is wide.
    const spots = Array.from({ length: 19 }, (_, i) => (i + 1) / 20);
    for (const end = performance.now() + 1000; performance.now() < end;) {
      const { x, y, width, height } = el.getBoundingClientRect();
      const mine = (part) =>
        el.contains(
          document.elementFromPoint(x + width * part, y + height / 2),
        );
      if (spots.every(mine)) return true;
      await new Promise((next) => requestAnimationFrame(next));
    }
    return false;
  });
  t.check("what leads on can be tapped within a second", open);
}
/** The way on from a day that is reviewed, to the next one that is not. */
const leadsTo = (t, n) =>
  reads(t, ui.finish, `Finish and go to Day ${n}`, `Finish Day ${n}`);
const dayName = async (t, n) =>
  (await (await t.find(ui.day(n))).getAttribute("aria-label")) ?? "";
const chosen = async (t, n) => /\bselected\b/.test(await dayName(t, n));
/** How far a day is, in what is read after its name and in the mark beside it. */
const STATES = {
  empty: ["", "ring"],
  open: ["Started", "dot"],
  changed: ["Changed", "dot"],
  done: ["Done", "check"],
};
async function marked(t, n, state) {
  await t.settle();
  const [says, mark] = STATES[state];
  const it = await t.find(ui.day(n));
  const same = it.and(
    t.page.getByRole("button", { description: says || /^$/, exact: true }),
  );
  const seen = await it.evaluate((el) => {
    const i = el.querySelector("i");
    const svg = i?.querySelector("svg");
    if (!svg) return "no mark";
    const all = {
      ring: getComputedStyle(i, "::before").opacity,
      dot: getComputedStyle(i, "::after").opacity,
      check: getComputedStyle(svg).opacity,
    };
    const there = i.checkVisibility() && i.getBoundingClientRect().width > 0;
    return Object.keys(all)
      .filter((key) => there && Number(all[key]) > 0)
      .map((key) => (all[key] === "1" ? key : `${key} at ${all[key]}`))
      .join(" and ");
  });
  t.check(
    `Day ${n} is described as ${says || "nothing more"}`,
    (await same.count()) === 1,
    (await it.getAttribute("aria-describedby")) ?? "no description",
  );
  t.check(`Day ${n} has a ${mark}`, seen === mark, seen);
}
/** How far the lifts are scrolled. */
const listTop = (t) =>
  t.page.evaluate(
    () => document.querySelector(".sb [data-pane]")?.scrollTop ?? -1,
  );
/**
 * Finishes every day before this one, in order, and stays on it. `last` is what
 * can be seen of the way on from the last day.
 */
async function finishUpTo(t, n, last) {
  await toDay(t, 1);
  for (let day = 2; day <= n; day++) {
    await marked(t, day - 1, "open");
    await leadsTo(t, day);
    await t.tap(ui.finish, `Finish Day ${day - 1}`);
    await t.find(ui.heading(DAYS[day - 1]));
    await marked(t, day - 1, "done");
  }
  await reads(t, ui.finish, "Finish & review week", last);
  await answers(t, ui.finish);
}
const DAYS = ["Upper A", "Lower A", "Upper B", "Lower B"];
/** The lifts of the day in training order. */
const order = (t) =>
  t.page
    .getByRole("list", { name: /in training order/ })
    .getByRole("listitem")
    .allInnerTexts()
    .then((all) => all.map((s) => s.replace(/\s+/g, " ").slice(0, 50)));

async function rename(t, name) {
  await t.tap(button(/^Rename /), "The title");
  const box = await t.find((p) => p.getByRole("textbox"));
  await box.fill(name);
  await t.still(`${t.scene}-field`, "Naming the day");
  await t.tap(ui.inSheet("Save name"), "Save name");
  await gone(t);
  await t.find(ui.heading(name));
}
async function toMoves(t) {
  await t.tap(ui.inSheet("Move to day"), "Move to day");
  await t.find(ui.sheet(/^Move/));
}
const SWAP_AND_MOVE = /^Replace Dumbbell Lateral Raise and move 2 lifts/;
const everyDay = (p) =>
  p.getByRole("dialog").locator("label").filter({ hasText: "Every day" });
async function toRoom(t, muscle) {
  await toWeek(t);
  await t.tap(ui.muscle(muscle), muscle);
  await t.tap(ui.inSheet("Find room"), "Find room");
  await t.find(ui.inSheet("See options"));
}
async function atMinutes(t, minutes) {
  const slider = await t.find((p) => p.getByRole("slider"));
  await slider.fill(`${minutes}`);
  await t.settle();
}
const paneTop = (t) =>
  t.page.evaluate(
    () => document.querySelector(".bw [data-pane]")?.scrollTop ?? -1,
  );
async function openRepeat(t) {
  await t.tap(button("See other chest lifts"), "See other chest lifts");
  await t.find(ui.sheet("Three chest presses"));
}
async function replaceable(t, storage) {
  await t.open({ storage });
  await t.page.goto(`${t.server.url}#/plan`);
  await enter(t);
  await toWeek(t);
}
