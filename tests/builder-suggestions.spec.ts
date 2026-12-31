// "Review my week": a second opinion on a finished split, for when someone asks.
// What it says is the reviewer's own business and tested in review.test.ts. Here
// the reviewer is asked what it would say about the draft that is stored, and the
// sheet has to show that, do that, and take it back.
import type { Locator, Page } from "@playwright/test";
import { dayState, finishDay } from "../src/builder/days-done";
import { exercise, type Profile } from "../src/model";
import { createDraft, type Draft } from "../src/builder/model";
import {
  applyFinding,
  keepFinding,
  review,
  unkeepFinding,
  type Finding,
  type Review,
} from "../src/builder/review";
import { reviewWeek } from "../src/builder/week-observations";
import { BuilderScreen, doubleTap, liftsOf, settled } from "./support/builder";
import { expectAccess } from "./support/builder-access";
import { App } from "./support/app";
import { expect, test } from "./support/test";

const DRAFT = "formline-builder:device";
const PHONES = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];

/* Weeks, as day names and library ids. Three sets, unless it says otherwise. */
type Split = [name: string, lifts: string][];
const liftsIn = (day: string) =>
  day
    .split(", ")
    .filter(Boolean)
    .map((lift): [id: string, sets: number] => {
      const [id, sets = "3"] = lift.split(" ");
      return [id, +sets];
    });

/** Too much in some places and too little in others, so there is a lot to say. */
const UNEVEN: Split = [
  [
    "Push A",
    "incline-barbell-press, push-up, machine-chest-press, db-lateral-raise, triceps-pushdown",
  ],
  [
    "Posterior",
    "deadlift, pull-up, cable-pullover, seated-leg-curl, lat-pulldown, seated-cable-row, cable-fly",
  ],
  [
    "Arms",
    "barbell-curl, hammer-curl, overhead-triceps-ext, triceps-pushdown, machine-lateral-raise, upright-row",
  ],
  [
    "Squats",
    "back-squat, bulgarian-split-squat, goblet-squat, seated-calf-raise, leg-press-calf-raise",
  ],
  [
    "Push B",
    "incline-barbell-press, push-up, machine-chest-press, cable-fly, db-lateral-raise, overhead-triceps-ext",
  ],
  [
    "Pull",
    "pull-up, lat-pulldown, seated-cable-row, cable-pullover, machine-shrug, preacher-curl",
  ],
];
/** Counted by hand. The Deadlift is no back work, and two lifts count twice. */
const UNEVEN_SETS = {
  Back: 24,
  Hamstrings: 3,
  // Split squats train both, and hammer curls do too.
  Quads: 9,
  Glutes: 3,
  Biceps: 9,
  Forearms: 3,
};
/** The same person's week after a coach went over it. No muscle is short. */
const EVEN: Split = [
  [
    "Push A",
    "incline-barbell-press, machine-chest-press, cable-fly, db-lateral-raise, triceps-pushdown, leg-press-calf-raise 4",
  ],
  [
    "Posterior",
    "romanian-deadlift, pull-up, seated-cable-row, seated-leg-curl, cable-pullover",
  ],
  [
    "Arms",
    "barbell-curl 4, incline-db-curl, overhead-triceps-ext, triceps-pushdown, machine-lateral-raise, upright-row",
  ],
  [
    "Squats",
    "back-squat, bulgarian-split-squat, leg-extension, standing-calf-raise 6",
  ],
  [
    "Push B",
    "incline-barbell-press, machine-chest-press, cable-fly, db-lateral-raise, overhead-triceps-ext",
  ],
  [
    "Pull",
    "lat-pulldown, seated-cable-row, leg-press, seated-leg-curl, cable-pullover, preacher-curl",
  ],
];
/** On weekdays, with an arm day right before a day that presses and pulls. */
const ARMS_FIRST = (legs: string, calves = ""): Split => [
  [
    "Arms",
    "barbell-curl, incline-db-curl, overhead-triceps-ext, triceps-pushdown, db-lateral-raise",
  ],
  [
    "Upper A",
    "barbell-bench-press, seated-cable-row, incline-dumbbell-press, lat-pulldown, machine-lateral-raise",
  ],
  [
    "Legs A",
    `back-squat, romanian-deadlift, ${legs}, seated-leg-curl${calves}`,
  ],
  [
    "Upper B",
    "incline-barbell-press, pull-up, pec-deck, cable-pullover, cable-lateral-raise",
  ],
  [
    "Legs B",
    `hack-squat, stiff-leg-deadlift, leg-extension, lying-leg-curl${calves}`,
  ],
];
const weekdays = (
  minutes: number,
  days = [0, 1, 2, 4, 5],
): Partial<Profile> => ({
  schedule: days.map((weekday) => ({ weekday, minutes })),
});
/** No thigh work but a curl. Day 1 has two bench presses in an own order. */
const NO_QUADS: Split = [
  [
    "Upper A",
    "cable-fly, barbell-bench-press, dumbbell-bench-press, seated-cable-row, triceps-pushdown",
  ],
  [
    "Pull",
    "pull-up, seated-cable-row, cable-pullover, barbell-curl, hammer-curl, seated-leg-curl",
  ],
  [
    "Upper B",
    "incline-barbell-press 4, machine-chest-press 4, lat-pulldown, machine-lateral-raise, standing-calf-raise 5",
  ],
];

/** A split left in Week, with every day that has lifts marked as done. */
function draftOf(split: Split, profile: Partial<Profile> = {}): Draft {
  const empty = createDraft(split.length, null);
  const days = split.map(([name, lifts], i) => ({
    id: `d${i + 1}`,
    name,
    slots: liftsIn(lifts).map(([exerciseId, sets], j) => ({
      id: `d${i + 1}s${j + 1}`,
      exerciseId,
      sets,
    })),
  }));
  const draft: Draft = {
    ...empty,
    dayId: days[0].id,
    plan: {
      ...empty.plan,
      profile: { ...empty.plan.profile, ...profile },
      days,
    },
  };
  return {
    ...days.reduce((draft, day) => finishDay(draft, day.id), draft),
    dayId: days[0].id,
    view: "week",
  };
}

/** Two things to consider, no change for either, and nothing to sum up. */
const adviceOnly = () =>
  draftOf(ARMS_FIRST("leg-press", ", seated-calf-raise 5"), weekdays(60));
/** No calf work, and no day with the time for it. That cannot be a change. */
const noRoom = () => draftOf(ARMS_FIRST("leg-press 2"), weekdays(40));
/** The same week with some calf work on one day. Still short, still no room. */
const noRoomForMore = () =>
  draftOf(ARMS_FIRST("leg-press 2, standing-calf-raise 5"), weekdays(40));

/**
 * One lift out and another in, for a short muscle. The new one goes to its own
 * place, which is never the one that came free. `now` is that day by hand.
 */
interface Swap {
  what: string;
  week: () => Draft;
  muscle: "hamstrings" | "quads";
  /** From 0. */
  day: number;
  out: string;
  now: string;
  /** What Week counts for the muscle then. */
  counts: [name: string, sets: number];
}
const LEG_PRESS = {
  muscle: "quads",
  day: 0,
  out: "dumbbell-bench-press",
  // After the last compound lift, and before the isolation work.
  now: "cable-fly, barbell-bench-press, seated-cable-row, leg-press 4, triceps-pushdown",
  counts: ["Quads", 4],
} satisfies Partial<Swap>;
const SWAPS: Swap[] = [
  {
    what: "a leg curl that goes last",
    week: () => draftOf(UNEVEN),
    muscle: "hamstrings",
    day: 5,
    out: "lat-pulldown",
    now: "pull-up, seated-cable-row, cable-pullover, machine-shrug, preacher-curl, seated-leg-curl 4",
    counts: ["Hamstrings", 7],
  },
  {
    what: "a leg press that goes after the other compounds",
    week: () => draftOf(NO_QUADS, weekdays(55, [0, 2, 4])),
    ...LEG_PRESS,
  },
  {
    // With five more minutes there is still something to offer for the quads.
    what: "a leg press, with more to add after it",
    week: () => draftOf(NO_QUADS, weekdays(60, [0, 2, 4])),
    ...LEG_PRESS,
  },
];
/** What the review offers for it. */
function offerOf({ muscle, out, day }: Swap, draft: Draft): Finding {
  const finding = review(draft).findings.find(
    (x) => x.kind === "second-day" && x.muscle === muscle,
  )!;
  const { id, slots } = draft.plan.days[day];
  // Not a swap in place, which would leave the new lift where the old one was.
  expect(finding.change!.edits).toMatchObject([
    { kind: "remove", slotId: slots.find((x) => x.exerciseId === out)!.id },
    { kind: "add", dayId: id },
  ]);
  return finding;
}

/** One of two lifts with the same job makes way. `now` is that day by hand. */
const SAME_JOB: {
  what: string;
  week: () => Draft;
  day: number;
  now: string;
}[] = [
  {
    what: "goes to its own place",
    week: () => draftOf(UNEVEN),
    day: 3,
    now: "back-squat, bulgarian-split-squat, leg-extension, seated-calf-raise, leg-press-calf-raise",
  },
  {
    // Another press, so it belongs right where the old one was.
    what: "stays in the same place",
    week: () =>
      draftOf([
        ["Push", "barbell-bench-press, push-up, pec-deck, triceps-pushdown"],
        ["Pull", "pull-up, seated-cable-row, barbell-curl, seated-leg-curl"],
        [
          "Legs",
          "back-squat, romanian-deadlift, standing-calf-raise, db-lateral-raise",
        ],
      ]),
    day: 0,
    now: "barbell-bench-press, incline-dumbbell-press, pec-deck, triceps-pushdown",
  },
];

const changesIn = ({ findings }: Review) => findings.filter((x) => x.change);
const adviceIn = ({ findings }: Review) => findings.filter((x) => !x.change);
/** One of each kind of certainty. */
const oneOfEach = (findings: Finding[]) => [
  ...new Map(findings.map((x) => [x.sure, x])).values(),
];

const stored = (page: Page): Promise<Draft> =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).draft as Draft,
    DRAFT,
  );
/** What a suggestion may change. New lifts get random IDs, so none are here. */
const essence = (draft: Draft) => ({
  lifts: liftsOf(draft.plan),
  days: draft.plan.days.map((day) => dayState(draft, day)),
  kept: [...(draft.kept ?? [])].sort(),
});
const expectDraft = (page: Page, draft: Draft) =>
  expect.poll(async () => essence(await stored(page))).toEqual(essence(draft));

/** The swap as it is stored: one new lift in its place, and all else untouched. */
async function expectSwapped(page: Page, before: Draft, swap: Swap) {
  await expect
    .poll(async () => liftsOf((await stored(page)).plan)[swap.day][1])
    .toEqual(liftsIn(swap.now));
  const after = await stored(page);
  const known = before.plan.days.flatMap((day) => day.slots.map((x) => x.id));
  const isNew = (x: { id: string }) => !known.includes(x.id);
  // It is a lift of its own, not the old one under another name.
  expect(after.plan.days[swap.day].slots.filter(isNew)).toHaveLength(1);
  expect(
    after.plan.days.map((day) => day.slots.filter((x) => !isNew(x))),
  ).toEqual(
    before.plan.days.map((day, i) =>
      day.slots.filter((x) => i !== swap.day || x.exerciseId !== swap.out),
    ),
  );
  expect(essence(after).days).toEqual(
    before.plan.days.map((_, i) => (i === swap.day ? "changed" : "done")),
  );
  return after;
}
/** The very same lifts, by their IDs too, in their order and with their marks. */
const expectBack = (page: Page, { plan, done, kept }: Draft) =>
  expect
    .poll(async () => {
      const now = await stored(page);
      return { plan: now.plan, done: now.done, kept: now.kept };
    })
    .toEqual({ plan, done, kept });

/** All of it can be seen, and not only what its scroller cuts it off to. */
const isShown = (target: Locator) =>
  target.evaluate((node) => {
    const { top, bottom } = node.getBoundingClientRect();
    const pane = node.closest(".ui-panel-body")!.getBoundingClientRect();
    return top >= pane.top && bottom <= pane.bottom;
  });

const oneLine = (text: string | null) =>
  (text ?? "").replace(/\s+/g, " ").trim();

/** The sheet, found by what the reviewer says and by the names of its controls. */
class ReviewSheet {
  readonly builder: BuilderScreen;

  constructor(readonly app: App) {
    this.builder = new BuilderScreen(app);
  }
  get page() {
    return this.app.page;
  }
  get opener() {
    return this.app.button("Review my week");
  }
  get sheet() {
    return this.app.sheet("Review my week");
  }
  /** What Week itself says below the days, one thing at a time. */
  get look() {
    return this.app.region("Worth a look");
  }

  /** Opens Week on a split that is stored on the device already. */
  async start(draft: Draft) {
    // A reload that cuts this question off is an error in WebKit.
    const asked = this.page.waitForResponse("**/healthz");
    await this.app.open();
    await (await asked).finished();
    await this.app.saved();
    await this.page.evaluate(
      ([key, draft]) =>
        localStorage.setItem(
          key as string,
          JSON.stringify({ version: 1, base: null, draft }),
        ),
      [DRAFT, draft] as const,
    );
    await this.app.reload();
    const { days } = draft.plan;
    const filled = days.filter((day) => day.slots.length).length;
    await this.builder.resume(`${filled} of ${days.length} days`);
    await expect(this.builder.save).toBeVisible();
  }
  async open() {
    await this.builder.tap(this.opener);
    await expect(this.sheet).toBeVisible();
  }
  async close() {
    await this.builder.tap(
      this.sheet.getByRole("button", { name: "Close", exact: true }),
    );
    await expect(this.sheet).toBeHidden();
  }

  /* One finding */

  readonly KEEP = /^Keep it as it is\b/;
  readonly RESTORE = /^Suggest again\b/;

  private around(finding: Finding, control: RegExp) {
    return (
      this.sheet
        .locator("li, article, section, [role=group], [role=listitem]")
        .filter({ hasText: finding.text })
        .filter({ has: this.page.getByRole("button", { name: control }) })
        // The innermost, because a list can be in a section too.
        .last()
    );
  }
  card(finding: Finding) {
    return this.around(finding, this.KEEP);
  }
  /** The place of a finding among those that were kept. */
  keptCard(finding: Finding) {
    return this.around(finding, this.RESTORE);
  }
  /** By the start of its name, which can go on to say where. */
  action(finding: Finding) {
    const text = finding.change!.action.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return this.card(finding).getByRole("button", {
      name: new RegExp(`^${text}(?!\\w)`),
    });
  }
  keep(finding: Finding) {
    return this.card(finding).getByRole("button", { name: this.KEEP });
  }
  restore(finding: Finding) {
    return this.keptCard(finding).getByRole("button", { name: this.RESTORE });
  }
  why(finding: Finding) {
    return this.card(finding)
      .locator("summary, button[aria-expanded]")
      .filter({ hasText: /^\s*Why\b/ });
  }
  /** What was done, with its Undo beside it. */
  said(finding: Finding) {
    return this.sheet
      .getByRole("status")
      .filter({ hasText: finding.change!.done });
  }
  get undo() {
    return this.sheet
      .getByRole("status")
      .getByRole("button", { name: "Undo", exact: true });
  }

  /* All of them */

  /** What is folded away or left for later, but for the reasons. */
  get folds() {
    return this.sheet
      .locator('details:not([open]) > summary, button[aria-expanded="false"]')
      .filter({ hasNotText: /^\s*Why\b/, visible: true })
      .or(this.more);
  }
  async unfold() {
    const rows = this.sheet
      .getByRole("button", { name: this.KEEP })
      .or(this.sheet.getByRole("button", { name: this.RESTORE }));
    // More than there can be, so that one that stays shut fails below.
    for (let i = 0; i < 10 && (await this.folds.count()); i++) {
      const had = await rows.count();
      await this.builder.tap(this.folds.first());
      await expect.poll(() => rows.count()).toBeGreaterThan(had);
    }
    await expect(this.folds).toHaveCount(0);
  }
  /** Everything the reviewer says, in its order, and nothing besides. */
  async expectShows(expected: Review) {
    const { headline, findings, kept } = expected;
    // With only advice there is always a line above it.
    const considers = findings.length > 1 ? "A few things" : "One thing";
    const says =
      headline ??
      (findings.length && !changesIn(expected).length
        ? `${considers} to consider.`
        : null);
    if (says)
      await expect(this.sheet.getByText(says, { exact: true })).toBeVisible();
    await this.unfold();
    await expect(
      this.sheet.getByRole("button", { name: this.KEEP }),
    ).toHaveCount(findings.length);
    await expect(
      this.sheet.getByRole("button", { name: this.RESTORE }),
    ).toHaveCount(kept.length);
    const text = oneLine(await this.sheet.textContent());
    const places = findings.map((x) => text.indexOf(oneLine(x.text)));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    for (const finding of kept)
      await expect(this.restore(finding)).toBeVisible();
  }
  /** Advice has nothing to press but its reason and the way to put it away. */
  async expectOnlyAdvice(finding: Finding) {
    const names = await this.card(finding)
      .getByRole("button")
      .evaluateAll((all) => all.map((node) => node.textContent!.trim()));
    expect(names.filter((name) => !/^(Why|Keep)\b/.test(name))).toEqual([]);
  }
  /** Opens what it is behind, if anything. */
  async apply(finding: Finding) {
    await expect(this.sheet).toBeVisible();
    if (!(await this.action(finding).isVisible())) await this.unfold();
    await this.builder.tap(this.action(finding));
    await expect(this.said(finding)).toBeVisible();
  }
  /** Focus that is lost lands on the page, on the sheet as a whole, or on what
      is folded away. */
  async expectFocusInside() {
    await expect
      .poll(() =>
        this.sheet.evaluate((node) => {
          const { activeElement } = document;
          return (
            activeElement !== node &&
            node.contains(activeElement) &&
            activeElement!.checkVisibility()
          );
        }),
      )
      .toBe(true);
  }

  /* Under a thumb. Playwright scrolls before its own taps, these do not. */

  get more() {
    return this.sheet.getByRole("button", { name: /^Show \d+ more$/ });
  }
  /** What the last touch set off is over, and the next one counts. */
  async rest() {
    await expect(this.page.locator(".ui-tapped")).toHaveCount(0);
    await settled(this.page);
  }
  /** Brings it to the middle, where nothing has to scroll to show an answer. */
  async place(target: Locator) {
    await target.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await this.rest();
    await expect(target).toBeInViewport({ ratio: 1 });
  }
  /** One raw touch, right where it is. */
  async touch(target: Locator) {
    const { x, y, width, height } = (await target.boundingBox())!;
    await this.page.touchscreen.tap(x + width / 2, y + height / 2);
  }
  async top(target: Locator) {
    return (await target.boundingBox())!.y;
  }
  /** On the screen, and in the list that scrolls. */
  async spot(target: Locator) {
    const scroll = await target.evaluate(
      (node) => node.closest(".ui-panel-body")!.scrollTop,
    );
    return { top: await this.top(target), scroll };
  }
  async expectSpot(
    target: Locator,
    was: Awaited<ReturnType<ReviewSheet["spot"]>>,
  ) {
    const is = await this.spot(target);
    const says = `from ${JSON.stringify(was)} to ${JSON.stringify(is)}`;
    expect.soft(Math.abs(is.top - was.top), says).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(is.scroll - was.scroll), says).toBeLessThanOrEqual(1);
  }
  async textSize(size: string) {
    await this.page.evaluate(
      (size) => (document.documentElement.style.fontSize = size),
      size,
    );
  }

  /** Lines of text that show in part, with where they are from the top edge. */
  cutLines() {
    return this.sheet.locator(".ui-panel-body").evaluate((pane) => {
      const { top, bottom } = pane.getBoundingClientRect();
      const cut: string[] = [];
      const texts = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode;
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const line of range.getClientRects()) {
          const { x, y, width, height } = line;
          // What only a screen reader gets is as good as not there.
          if (width < 2 || line.bottom <= top || line.bottom > bottom) continue;
          const seen = [0.2, 0.35, 0.5, 0.65, 0.8].map((part) => {
            const at = y + height * part;
            const hit =
              at > top ? document.elementFromPoint(x + width / 2, at) : null;
            return text.parentElement!.contains(hit);
          });
          if (new Set(seen).size > 1)
            cut.push(`${Math.round(y - top)}: ${text.textContent}`);
        }
      }
      return cut;
    });
  }

  /* By keyboard */

  /** Only with Tab, so that everything on the way can be left again. */
  async tabTo(target: Locator) {
    const there = () =>
      target.evaluate((node) => node === document.activeElement);
    for (let i = 0; i < 40 && !(await there()); i++)
      await this.page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport({ ratio: 1 });
  }
  /** Opens the other changes. Says how many are in the list then. */
  async openChanges() {
    const fold = this.folds.first();
    await this.place(fold);
    await this.touch(fold);
    await expect(this.more).toBeVisible();
    await this.rest();
    return this.sheet.getByRole("button", { name: this.KEEP }).count();
  }
}

test("it waits until every day has lifts", async ({ app }) => {
  const screen = new ReviewSheet(app);
  await screen.start(draftOf([...EVEN.slice(0, -1), ["Pull", ""]]));
  await expect(screen.opener).toHaveCount(0);
});

test("it says so when there is nothing to change", async ({ app }) => {
  const screen = new ReviewSheet(app);
  const draft = draftOf(EVEN);
  expect(review(draft).findings).toEqual([]);
  // It is complete, so no short muscle or long day went unsaid.
  expect(reviewWeek(draft)).toEqual([]);
  await screen.start(draft);
  await screen.open();
  await screen.expectShows(review(draft));
  // An empty sheet would look broken.
  await expect(
    screen.sheet
      .locator("p")
      .filter({ hasText: /\w/, hasNotText: "Review my week", visible: true }),
  ).not.toHaveCount(0);
  await screen.builder.tap(app.button("Back to my week"));
  await expect(screen.sheet).toBeHidden();
  await expect(screen.builder.save).toBeVisible();
});

test("it leads with two changes, and folds away the rest and the reasons", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const draft = draftOf(UNEVEN);
  const said = review(draft);
  const [first, second, third] = changesIn(said);
  const advice = adviceIn(said);
  // The week is there to have all of these.
  expect(third).toBeDefined();
  expect(advice.length).toBeGreaterThan(0);
  expect(said.headline).toBeTruthy();

  await screen.start(draft);
  await screen.open();
  for (const finding of [first, second]) {
    await expect(screen.action(finding)).toBeVisible();
    await expect(screen.card(finding).getByText(finding.why)).toBeHidden();
  }
  for (const finding of [third, ...advice])
    await expect(screen.card(finding)).toBeHidden();

  await screen.expectShows(said);
  for (const finding of changesIn(said))
    await expect(screen.action(finding)).toBeVisible();
  for (const finding of advice) await screen.expectOnlyAdvice(finding);
  // One change alters the others, so there is no way to take all of them.
  await expect(
    screen.sheet.getByRole("button", {
      name: /^(apply|accept|do|fix|make|use)\b.*\b(all|every\w*)\b/i,
    }),
  ).toHaveCount(0);

  // A reason comes with how sure it is, and no two kinds of sure read alike.
  const reasons = oneOfEach(said.findings);
  const sureness = new Set<string>();
  for (const finding of reasons) {
    const card = screen.card(finding);
    await screen.builder.tap(screen.why(finding));
    await expect(card.getByText(finding.why)).toBeVisible();
    // All that is left once everything else it says is taken out.
    const { text, why, place, change } = finding;
    let rest = oneLine(await card.textContent());
    for (const part of [text, why, change?.action, place])
      if (part) rest = rest.replaceAll(oneLine(part), "");
    sureness.add(oneLine(rest));
  }
  expect(sureness.size).toBe(reasons.length);
  // Reading changes nothing.
  await expectDraft(app.page, draft);
});

for (const [week, draftOfWeek, kinds] of [
  ["without a headline", adviceOnly, ["bent-knee", "back-to-back"]],
  ["with no room for a short muscle", noRoom, ["second-day", "back-to-back"]],
] as const)
  test(`advice alone, ${week}, can be read, kept and let back`, async ({
    app,
  }) => {
    const { page } = app;
    const screen = new ReviewSheet(app);
    const { builder } = screen;
    const draft = draftOfWeek();
    const said = review(draft);
    // The week is there to have these, and nothing that could be changed.
    expect(changesIn(said)).toEqual([]);
    expect(said.findings.map((x) => x.kind)).toEqual(
      expect.arrayContaining([...kinds]),
    );
    expect(!said.headline).toBe(draftOfWeek === adviceOnly);

    await screen.start(draft);
    await screen.open();
    // It is what someone came for, so it is not folded away.
    for (const finding of said.findings)
      await expect(screen.card(finding)).toBeVisible();
    await screen.expectShows(said);
    for (const finding of said.findings) {
      await screen.expectOnlyAdvice(finding);
      const reason = screen.card(finding).getByText(finding.why);
      await expect(reason).toBeHidden();
      await builder.tap(screen.why(finding));
      await expect(reason).toBeVisible();
    }
    await expectDraft(page, draft);

    // Down to none, and back up in the same order.
    let kept = draft;
    for (const { id } of said.findings) {
      const finding = review(kept).findings.find((x) => x.id === id)!;
      await builder.tap(screen.keep(finding));
      kept = keepFinding(kept, id);
      await expectDraft(page, kept);
      await screen.expectShows(review(kept));
      await screen.expectFocusInside();
      // Nothing in the plan changed, so there is nothing to undo.
      await expect(screen.undo).toHaveCount(0);
    }
    expect(review(kept).findings).toEqual([]);
    for (const { id } of said.findings) {
      const finding = review(kept).kept.find((x) => x.id === id)!;
      await builder.tap(screen.restore(finding));
      kept = unkeepFinding(kept, id);
      await expectDraft(page, kept);
      await screen.expectShows(review(kept));
      await screen.expectFocusInside();
    }
    expect(review(kept)).toEqual(said);
    await builder.tap(app.button("Back to my week"));
    await expect(screen.sheet).toBeHidden();
  });

test("with no room, a short muscle that has some work is left to Week", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const forCalves = ({ findings, kept }: Review) =>
    [...findings, ...kept].filter((x) => x.muscle === "calves");
  // With nothing at all it is said, and there is nothing to tap for it.
  const [advice, ...others] = forCalves(review(noRoom()));
  expect(advice).toMatchObject({ kind: "second-day", dayIds: [] });
  expect(advice.change).toBeUndefined();
  expect(others).toEqual([]);

  const draft = noRoomForMore();
  const said = review(draft);
  expect(forCalves(said)).toEqual([]);
  // It is short all the same, which Week says by itself.
  expect(reviewWeek(draft).map((x) => x.id)).toContainEqual(
    expect.stringMatching(/^low:calves:5:/),
  );
  await screen.start(draft);
  await expect(screen.builder.muscle("Calves")).toHaveText(/\D5 direct sets$/);
  await screen.open();
  await screen.expectShows(said);
  await expect(
    screen.sheet.getByRole("heading", { name: advice.place, exact: true }),
  ).toHaveCount(0);
});

for (const swap of SWAPS)
  test(`a lift makes way for ${swap.what}, and comes back`, async ({ app }) => {
    const { page } = app;
    const screen = new ReviewSheet(app);
    const { builder } = screen;
    const draft = swap.week();
    const finding = offerOf(swap, draft);
    await screen.start(draft);
    const before = await stored(page);
    expect(before.plan.days).toEqual(draft.plan.days);
    await screen.open();
    await screen.expectShows(review(draft));
    await screen.apply(finding);
    await screen.expectShows(review(await expectSwapped(page, before, swap)));
    await builder.tap(screen.undo);
    await expect(screen.said(finding)).toBeHidden();
    await expectBack(page, before);
    await screen.expectShows(review(draft));

    // Made for good, the day shows it in the same place.
    await screen.apply(finding);
    await expectSwapped(page, before, swap);
    await screen.close();
    const [muscle, sets] = swap.counts;
    await expect(builder.muscle(muscle)).toHaveText(
      new RegExp(`\\D${sets} direct sets$`),
    );
    const day = builder.weekDay(draft.plan.days[swap.day].name);
    await expect(day).toHaveText(/Changed$/);
    await builder.tap(day);
    await builder.expectLifts(
      liftsIn(swap.now).map(([id]) => exercise(id).name),
    );
  });

test("a finished day reads Changed once its only lift made way for another", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { builder } = screen;
  const draft = draftOf(
    [
      ["Rear", "reverse-pec-deck"],
      ["Push", "incline-barbell-press, cable-fly, machine-lateral-raise"],
      ["Pull", "pull-up, seated-cable-row, barbell-curl"],
    ],
    weekdays(20, [0, 2, 4]),
  );
  const [{ id: slotId }] = draft.plan.days[0].slots;
  const finding = changesIn(review(draft)).find(
    ({ change }) =>
      change!.edits.length === 2 &&
      change!.edits.every((x) =>
        x.kind === "remove" ? x.slotId === slotId : x.kind === "add",
      ),
  )!;
  const day = builder.weekDay("Rear");
  await screen.start(draft);
  await expect(day).toHaveText(/Done$/);
  await screen.open();
  await screen.apply(finding);
  await expect(day).toHaveText(/Changed$/);
  await builder.tap(screen.undo);
  await expect(screen.said(finding)).toBeHidden();
  await expect(day).toHaveText(/Done$/);
});

test("a change is made, counted again and taken back, with the mark of its day", async ({
  app,
}) => {
  const { page } = app;
  const screen = new ReviewSheet(app);
  const { builder } = screen;
  const draft = draftOf(UNEVEN);
  expect(new Set(essence(draft).days)).toEqual(new Set(["done"]));
  await screen.start(draft);
  await screen.open();
  // Before the change, because its Undo only stays for ten seconds.
  await screen.unfold();

  // The first one, and one from behind the fold.
  const changes = changesIn(review(draft));
  for (const finding of [changes[0], changes.at(-1)!]) {
    const changed = applyFinding(draft, finding);
    expect(essence(changed).days).toContain("changed");
    await screen.apply(finding);
    await expect(screen.undo).toBeInViewport({ ratio: 1 });
    await expectDraft(page, changed);
    await screen.expectShows(review(changed));
    await builder.tap(screen.undo);
    await expect(screen.said(finding)).toBeHidden();
    await expectDraft(page, draft);
    await screen.expectShows(review(draft));
  }

  // Outside the sheet the week says the same.
  const [finding] = changes;
  const changed = applyFinding(draft, finding);
  await screen.apply(finding);
  await screen.close();
  for (const reloads of [false, true]) {
    if (reloads) await app.reload();
    for (const [i, { name }] of draft.plan.days.entries())
      await expect(builder.weekDay(name)).toHaveText(
        essence(changed).days[i] === "changed" ? /Changed$/ : /Done$/,
      );
  }
});

test("one change after another ends with none left to make", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  await screen.start(draftOf(UNEVEN));
  await screen.open();
  let draft = await stored(app.page);
  let made = 0;
  for (let next; (next = changesIn(review(draft))[0]); made++) {
    expect(made).toBeLessThan(20);
    await screen.apply(next);
    await expectDraft(app.page, applyFinding(draft, next));
    // As it is stored, because a new lift has an ID of its own.
    draft = await stored(app.page);
  }
  expect(made).toBeGreaterThan(2);
  await screen.expectShows(review(draft));
});

test("with nothing left to suggest it says how much Week still has to check", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { builder, look } = screen;
  await screen.start(
    draftOf([
      [
        "Push A",
        "barbell-bench-press, machine-lateral-raise, triceps-pushdown",
      ],
      ["Pull", "pull-up, seated-cable-row, seated-leg-curl, barbell-curl"],
      ["Legs", "back-squat, romanian-deadlift, standing-calf-raise 5"],
      [
        "Push B",
        "incline-barbell-press, db-lateral-raise, overhead-triceps-ext",
      ],
      ["Pull B", "pull-up, lat-pulldown, seated-cable-row, hammer-curl"],
      ["Legs B", "hack-squat, leg-extension, seated-calf-raise 5"],
    ]),
  );
  await screen.open();
  let draft = await stored(app.page);
  for (let next; (next = review(draft).findings[0]);) {
    if (next.change) {
      await screen.apply(next);
      await expectDraft(app.page, applyFinding(draft, next));
      // A number alone on the next line is hard to read.
      expect(await screen.said(next).textContent()).not.toMatch(/day \d/i);
    } else {
      await screen.unfold();
      await builder.tap(screen.keep(next));
      await expectDraft(app.page, keepFinding(draft, next.id));
    }
    draft = await stored(app.page);
  }
  const note = screen.sheet.getByText(
    /^Week still has \d+ things? to check\.$/,
  );
  await expect(note).toBeVisible();
  const count = +(await note.textContent())!.match(/\d+/)![0];
  expect(count).toBeGreaterThan(1);
  await builder.tap(app.button("Back to my week"));
  await expect(screen.sheet).toBeHidden();
  await expect(look.getByText(`${count - 1} more to check`)).toBeVisible();
});

test("what someone keeps stays away after a reload, until they let it back", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { builder, page } = screen;
  const draft = draftOf(UNEVEN);
  const said = review(draft);
  // A change and a piece of advice.
  const finds = [changesIn(said)[0], adviceIn(said)[0]];
  await screen.start(draft);
  await screen.open();
  await screen.unfold();
  let kept = draft;
  for (const { id } of finds) {
    const finding = review(kept).findings.find((x) => x.id === id)!;
    await builder.tap(screen.keep(finding));
    kept = keepFinding(kept, id);
    await expectDraft(page, kept);
    await screen.expectShows(review(kept));
  }
  await app.reload();
  await screen.open();
  await screen.expectShows(review(kept));

  for (const { id } of finds) {
    const finding = review(kept).kept.find((x) => x.id === id)!;
    await builder.tap(screen.restore(finding));
    kept = unkeepFinding(kept, id);
    await expectDraft(page, kept);
    await screen.expectShows(review(kept));
  }
  await app.reload();
  await screen.open();
  await screen.expectShows(said);
});

test("what is kept in the review is kept on Week, and the other way round", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { builder, look, page } = screen;
  // So short that one repeat less does not solve the longest day.
  const draft = draftOf(UNEVEN, { minutes: 50 });
  // A day that takes too long is what Week says first, and the review says it.
  const [long, next] = reviewWeek(draft);
  const finding = review(draft).findings.find(
    ({ kind, dayIds }) => kind === "time" && dayIds[0] === long.dayIds[0],
  )!;
  expect(long.id).toMatch(/^time:/);
  expect(finding).toBeDefined();
  const kept = keepFinding(draft, finding.id);
  const expectLook = async (says: string, not: string) => {
    await expect(look.getByText(says, { exact: true })).toBeVisible();
    await expect(look.getByText(not, { exact: true })).toHaveCount(0);
  };
  await screen.start(draft);
  await expectLook(long.text, next.text);

  await screen.open();
  await screen.unfold();
  await builder.tap(screen.keep(finding));
  await expectDraft(page, kept);
  await screen.close();
  // Only that one is gone, and it stays away.
  await expectLook(next.text, long.text);
  await app.reload();
  await expectLook(next.text, long.text);

  await screen.open();
  await screen.unfold();
  await builder.tap(screen.restore(finding));
  await expectDraft(page, draft);
  await screen.close();
  await expectLook(long.text, next.text);

  await builder.tap(look.getByRole("button", { name: /^Keep as is\b/ }));
  await expectLook(next.text, long.text);
  await expectDraft(page, kept);
  await screen.open();
  await screen.expectShows(review(kept));
});

test("only the draft changes, and Save asks for none of it", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { builder } = screen;
  const draft = draftOf(UNEVEN);
  const [first] = changesIn(review(draft));
  await screen.start(draft);
  await screen.open();
  await screen.apply(first);
  await expectDraft(app.page, applyFinding(draft, first));
  // As it is stored, because a new lift has an ID of its own.
  const applied = await stored(app.page);
  const [next] = review(applied).findings;
  const changed = keepFinding(applied, next.id);
  expect(review(changed).findings.length).toBeGreaterThan(0);
  await screen.unfold();
  await builder.tap(screen.keep(next));
  await expectDraft(app.page, changed);
  await screen.close();

  // There is still no plan, only a split to go on with.
  await app.reload();
  await expect(builder.save).toBeVisible();
  await app.page.goBack();
  await expect(builder.save).toBeHidden();
  await expect(builder.week).toBeVisible();
  await app.page.goBack();
  await expect(app.button("Resume split · 6 of 6 days")).toBeVisible();
  await expect(app.button("Start Push A")).toHaveCount(0);
  await builder.resume("6 of 6 days");
  await builder.tap(builder.week);
  await builder.tap(builder.save);
  await expect(app.button("Start Push A")).toBeVisible();
  const state = await builder.saved();
  expect(liftsOf(state.plan)).toEqual(liftsOf(changed.plan));
  // Nothing about the review goes with the plan.
  for (const place of [state, state.plan])
    for (const key of ["kept", "done"]) expect(place).not.toHaveProperty(key);
});

test("the week counts a set where a lift trains, before and after a swap", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { builder } = screen;
  const draft = draftOf(UNEVEN);
  const expectSets = async (sets: Record<string, number>) => {
    for (const [muscle, n] of Object.entries(sets))
      await expect(builder.muscle(muscle)).toHaveText(
        new RegExp(`\\D${n} direct sets$`),
      );
  };
  await screen.start(draft);
  await expectSets(UNEVEN_SETS);

  const deadlift = draft.plan.days
    .flatMap((day) => day.slots)
    .find((slot) => slot.exerciseId === "deadlift")!;
  const swap = changesIn(review(draft)).find(({ change }) =>
    change!.edits.some((x) => x.kind === "swap" && x.slotId === deadlift.id),
  )!;
  await screen.open();
  await screen.apply(swap);
  await screen.close();
  // The back loses nothing with the Deadlift, because it never counted.
  await expectSets({ ...UNEVEN_SETS, Hamstrings: 6 });
});

/** Without its first lateral raise there is no way left to help the back. */
const PRESSES =
  "barbell-bench-press, push-up, machine-chest-press, db-lateral-raise";
const lastWay = () =>
  draftOf(
    [
      ["Push A", PRESSES],
      ["Push B", PRESSES],
      ["Arms", "db-lateral-raise 5, cable-lateral-raise 5, triceps-pushdown"],
    ],
    { minutes: 40 },
  );

test("a row that becomes advice in a closed list does not take the focus along", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { builder } = screen;
  const draft = lastWay();
  const changes = changesIn(review(draft));
  const at = changes.findIndex((x) => x.id.startsWith("same-job:d3"));
  const [finding, next] = changes.slice(at);
  const kept = keepFinding(draft, finding.id);
  // The one that would get the focus is still said, without a change.
  expect(next.change).toBeDefined();
  expect(adviceIn(review(kept)).map((x) => x.id)).toContain(next.id);
  await screen.start(draft);
  await screen.open();
  if (!(await screen.keep(finding).isVisible()))
    await builder.tap(screen.folds.first());
  await builder.tap(screen.keep(finding));
  await expectDraft(app.page, kept);
  await screen.expectFocusInside();
  await expect(
    screen.sheet.getByRole("heading", { name: "Review my week" }),
  ).toBeFocused();
});

test("Undo opens the list that a suggestion comes back to", async ({ app }) => {
  const screen = new ReviewSheet(app);
  const { builder } = screen;
  const draft = draftOf(UNEVEN);
  const [first] = changesIn(review(draft));
  const kept = keepFinding(draft, first.id);
  const [, second] = changesIn(review(kept));
  await screen.start(kept);
  await screen.open();
  await builder.tap(screen.action(second));
  await expect(screen.said(second)).toBeVisible();
  // Let back, the first one takes a place among the two that are in sight.
  await builder.tap(
    screen.sheet.locator("summary").filter({ hasText: "Kept as it is" }),
  );
  // The change can have given it other counts to speak of.
  const row = screen.sheet.locator(`[data-finding="${first.id}"]`);
  await builder.tap(row.getByRole("button", { name: screen.RESTORE }));
  await expect(row.getByRole("button", { name: screen.KEEP })).toBeVisible();
  await builder.tap(screen.undo);
  await expectDraft(app.page, draft);
  expect(changesIn(review(draft))[2].id).toBe(second.id);
  await expect(screen.action(second)).toBeVisible();
  await expect(screen.action(second)).toBeFocused();
  await screen.expectFocusInside();
});

test("the same answer on two rows of one day is read out twice", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { builder, sheet } = screen;
  const draft = draftOf(UNEVEN);
  const [first] = changesIn(review(draft));
  const kept = keepFinding(draft, first.id);
  const second = changesIn(review(kept)).find((x) => x.place === first.place)!;
  await screen.start(draft);
  await screen.open();
  await screen.unfold();
  await builder.tap(screen.keep(first));
  const told = sheet
    .getByRole("status")
    .filter({ hasText: `Kept as it is: ${first.place}` });
  await expect(told).toHaveCount(1);
  // A screen reader speaks of what is put in, not of what is there already.
  const added = await told.evaluateHandle((node) => {
    const added: string[] = [];
    new MutationObserver((all) => {
      for (const { addedNodes } of all)
        for (const one of addedNodes) added.push(one.textContent!);
    }).observe(node, { childList: true, subtree: true });
    return added;
  });
  await builder.tap(screen.keep(second));
  await expectDraft(app.page, keepFinding(kept, second.id));
  expect(await added.jsonValue()).toEqual([`Kept as it is: ${first.place}`]);
});

test("once the last Undo is gone nothing promises one", async ({ app }) => {
  const { page } = app;
  const screen = new ReviewSheet(app);
  let draft = draftOf(UNEVEN);
  for (let next; (next = changesIn(review(draft)))[1];)
    draft = applyFinding(draft, next[0]);
  const [last] = changesIn(review(draft));
  expect(changesIn(review(applyFinding(draft, last)))).toEqual([]);
  await page.clock.install();
  await screen.start(draft);
  await screen.open();
  const promise = screen.sheet.getByText(/You can undo each one right after/);
  await screen.apply(last);
  await expect(promise).toBeVisible();
  await page.clock.runFor(11_000);
  await expect(screen.undo).toHaveCount(0);
  await expect(promise).toHaveCount(0);
});

test("what another window lets be said again is said on Week too", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { builder, page } = screen;
  const draft = draftOf(UNEVEN, { minutes: 50 });
  const [long] = reviewWeek(draft);
  const finding = review(draft).findings.find(
    ({ kind, dayIds }) => kind === "time" && dayIds[0] === long.dayIds[0],
  )!;
  await screen.start(draft);
  const other = new ReviewSheet(
    new App(await page.context().newPage(), app.url),
  );
  await other.app.open();
  await other.builder.resume("6 of 6 days");
  const says = other.look.getByText(long.text, { exact: true });
  await expect(says).toBeVisible();

  await page.bringToFront();
  await screen.open();
  await screen.unfold();
  await builder.tap(screen.keep(finding));
  await expect(says).toHaveCount(0);
  await screen.unfold();
  await builder.tap(screen.restore(finding));
  await expectDraft(page, draft);
  await expect(says).toBeVisible();

  // Anything the other window stores leaves it so.
  await other.page.bringToFront();
  await other.page.locator("[data-pane]").evaluate((node) => {
    node.scrollTop = 120;
  });
  await expect
    .poll(async () => (await stored(page)).weekScroll)
    .toBeGreaterThan(100);
  await expectDraft(page, draft);
  expect((await stored(page)).dismissed ?? []).toEqual([]);
});

test("two rows answered at once both count, and Undo takes back only the change", async ({
  app,
}) => {
  const screen = new ReviewSheet(app);
  const { page } = app;
  const draft = draftOf(UNEVEN);
  const [first, second] = changesIn(review(draft));
  await screen.start(draft);
  await screen.open();
  await screen.unfold();

  // Both within one task, so nothing can be drawn between the two.
  const [keep, apply] = await Promise.all(
    [screen.keep(second), screen.action(first)].map((x) => x.elementHandle()),
  );
  await page.evaluate(
    (all) => {
      for (const node of all) (node as HTMLElement).click();
    },
    [keep!, apply!],
  );
  const kept = keepFinding(draft, second.id);
  await expect(screen.said(first)).toBeVisible();
  await expectDraft(page, applyFinding(kept, first));
  await screen.builder.tap(screen.undo);
  await expectDraft(page, kept);
  await screen.expectShows(review(kept));
});

test.describe("when the draft cannot be stored", () => {
  // The smallest phone, where the warning takes the most room from the rows.
  test.use({ viewport: PHONES[1], reducedMotion: "no-preference" });

  test("what is put away on Week meanwhile is kept in the review at once", async ({
    app,
  }) => {
    const { page } = app;
    const screen = new ReviewSheet(app);
    const { builder, look } = screen;
    const draft = draftOf(UNEVEN, { minutes: 50 });
    const [long] = reviewWeek(draft);
    const finding = review(draft).findings.find(
      ({ kind, dayIds }) => kind === "time" && dayIds[0] === long.dayIds[0],
    )!;
    const kept = keepFinding(draft, finding.id);
    await screen.start(draft);
    const storage = await builder.breaks("draft");
    // The first is what fails to be stored, and the second meets the error.
    const [, next] = reviewWeek(draft);
    await screen.open();
    const [change] = changesIn(review(draft));
    await screen.apply(change);
    await builder.tap(screen.undo);
    await screen.close();
    await expect(builder.unsaved).toBeVisible();

    await builder.tap(look.getByRole("button", { name: /^Keep as is\b/ }));
    await expect(look.getByText(next.text, { exact: true })).toBeVisible();
    await expect(builder.unsaved).toBeVisible();
    await screen.open();
    await screen.expectShows(review(kept));
    await screen.close();
    await storage.mend();
    await builder.tap(app.button("Try again"));
    await expect(builder.unsaved).toHaveCount(0);
    await expectDraft(page, kept);
  });

  test("the review says so until a retry has stored every answer", async ({
    app,
  }) => {
    const { page } = app;
    const screen = new ReviewSheet(app);
    const { builder, sheet } = screen;
    const draft = draftOf(UNEVEN);
    const [first, second] = changesIn(review(draft));
    await screen.start(draft);
    await expect(builder.draftSaved).toBeVisible();
    await screen.open();
    await screen.unfold();

    // In the sheet itself, because it covers the warning that Week has.
    const warning = sheet
      .getByRole("alert")
      .filter({ hasText: "Draft hasn’t saved. Keep this open and retry." });
    const retry = warning.getByRole("button", {
      name: "Try again",
      exact: true,
    });
    const storage = await builder.breaks("draft");
    /** It shows the answer, and says that the device does not have it. */
    const expectUnsaved = async (now: Draft) => {
      await expect(warning).toBeInViewport({ ratio: 1 });
      await expect(retry).toBeInViewport({ ratio: 1 });
      await expect(builder.draftSaved).toHaveCount(0);
      await screen.expectShows(review(now));
      expect(essence(await stored(page))).toEqual(essence(draft));
    };

    await screen.apply(first);
    await expect(warning).toBeInViewport({ ratio: 1 });
    // The warning must not cost anyone the way back.
    await expect(screen.undo).toBeInViewport({ ratio: 1 });
    await expectUnsaved(applyFinding(draft, first));
    await builder.tap(screen.undo);
    await expect(screen.said(first)).toBeHidden();
    await expectUnsaved(draft);

    await builder.tap(screen.keep(second));
    const kept = keepFinding(draft, second.id);
    await expectUnsaved(kept);
    // Made again, so that there is a change to store as well as an answer.
    const again = review(kept).findings.find((x) => x.id === first.id)!;
    await screen.apply(again);
    const changed = applyFinding(kept, again);
    await expectUnsaved(changed);
    // The storage is still full.
    await builder.tap(retry);
    await expectUnsaved(changed);

    await storage.mend();
    await builder.tap(retry);
    await expect(warning).toHaveCount(0);
    await expectDraft(page, changed);
    await screen.expectShows(review(changed));
    await screen.close();
    await expect(builder.unsaved).toHaveCount(0);
    await expect(builder.draftSaved).toBeVisible();

    await app.reload();
    await expect(builder.draftSaved).toBeVisible();
    await expectDraft(page, changed);
    await screen.open();
    await screen.expectShows(review(changed));
  });
});

for (const viewport of PHONES)
  test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("a double tap does one thing, and nothing to what moves up", async ({
      app,
    }) => {
      const { page } = app;
      const screen = new ReviewSheet(app);
      const { builder } = screen;
      const draft = draftOf(UNEVEN);
      const [first] = changesIn(review(draft));
      await page.clock.install();
      await screen.start(draft);
      await screen.open();

      await builder.reach(screen.keep(first));
      const kept = keepFinding(draft, first.id);
      // Until then it was behind the fold.
      const promoted = changesIn(review(kept))[1];
      await doubleTap(page, screen.keep(first), screen.card(promoted));
      await expectDraft(page, kept);

      const [next] = changesIn(review(kept));
      const changed = applyFinding(kept, next);
      await builder.reach(screen.action(next));
      await doubleTap(page, screen.action(next), screen.said(next));
      await expectDraft(page, changed);
      await expect(screen.undo).toBeVisible();
    });

    test("it works by keyboard, and the focus is never lost", async ({
      app,
    }) => {
      const { page } = app;
      const { keyboard } = page;
      const screen = new ReviewSheet(app);
      const draft = draftOf(UNEVEN);
      const [first, second] = changesIn(review(draft));
      await screen.start(draft);
      await screen.opener.focus();
      await keyboard.press("Enter");
      await expect(
        screen.sheet.getByRole("heading", { name: "Review my week" }),
      ).toBeFocused();

      await screen.tabTo(screen.why(first));
      await keyboard.press("Enter");
      await expect(screen.card(first).getByText(first.why)).toBeVisible();
      await screen.tabTo(screen.action(first));
      await keyboard.press("Enter");
      await expect(screen.said(first)).toBeVisible();
      await expectDraft(page, applyFinding(draft, first));
      await screen.expectFocusInside();
      await screen.tabTo(screen.undo);
      await keyboard.press("Enter");
      await expectDraft(page, draft);
      await screen.expectFocusInside();

      await screen.tabTo(screen.keep(second));
      await keyboard.press("Enter");
      await expectDraft(page, keepFinding(draft, second.id));
      await screen.expectFocusInside();
      await keyboard.press("Escape");
      await expect(screen.sheet).toBeHidden();
      await expect(screen.opener).toBeFocused();
    });

    test("everything can be read and reached, also with large text", async ({
      app,
    }) => {
      const { page } = app;
      const screen = new ReviewSheet(app);
      const draft = draftOf(UNEVEN);
      const said = review(draft);
      const kept = keepFinding(draft, said.findings[0].id);
      await screen.start(kept);
      await expectAccess(page, "Week with a review to ask for");
      for (const size of ["100%", "200%"]) {
        await screen.textSize(size);
        await screen.open();
        await expectAccess(page, `Review at ${size}`);
        await screen.unfold();
        await screen.builder.tap(screen.why(changesIn(review(kept))[0]));
        await expectAccess(page, `Review unfolded at ${size}`);
        await screen.close();
      }
    });
  });

for (const [viewport, size] of [
  [PHONES[0], "100%"],
  [PHONES[1], "100%"],
  [PHONES[1], "200%"],
] as const)
  test.describe(`the list stays put at ${viewport.width} × ${viewport.height} and ${size} text`, () => {
    test.use({ viewport });

    /** The sheet at this text size, with its second list open. */
    const begin = async (screen: ReviewSheet, draft: Draft) => {
      await screen.start(draft);
      await screen.textSize(size);
      await screen.open();
      return screen.openChanges();
    };

    test("Show more puts the next suggestion where it was itself", async ({
      app,
    }) => {
      const { page } = app;
      const screen = new ReviewSheet(app);
      const draft = draftOf(UNEVEN);
      const changes = changesIn(review(draft));
      const shown = await begin(screen, draft);
      const [last, next] = changes.slice(shown - 1);
      // There is more to show, or this would say nothing.
      expect(next).toBeDefined();
      await expect(screen.card(next)).toHaveCount(0);

      await screen.place(screen.more);
      const above = screen.keep(last);
      const [was, wasAbove] = [
        await screen.top(screen.more),
        await screen.top(above),
      ];
      // Each frame, because a jump that is taken back is still a jump.
      const seen = await above.evaluateHandle((node) => {
        const seen: number[] = [];
        const look = () => {
          seen.push(node.getBoundingClientRect().top);
          requestAnimationFrame(look);
        };
        look();
        return seen;
      });
      await screen.touch(screen.more);
      await expect(screen.card(next)).toBeVisible();
      await screen.rest();

      const near = (y: number, was: number) => Math.abs(y - was) <= 1;
      expect(
        (await seen.jsonValue()).filter((y) => !near(y, wasAbove)),
        `the row above, which was at ${wasAbove}`,
      ).toEqual([]);
      const is = await screen.top(screen.card(next));
      expect(near(is, was), `from ${was} to ${is}`).toBe(true);
      await screen.expectFocusInside();
      await expectDraft(page, draft);
    });

    test("Undo puts a suggestion back under the thumb", async ({ app }) => {
      const { page } = app;
      const screen = new ReviewSheet(app);
      const draft = draftOf(UNEVEN);
      const changes = changesIn(review(draft));
      await begin(screen, draft);
      for (let i = 0; i < 10 && (await screen.more.count()); i++) {
        await screen.place(screen.more);
        await screen.touch(screen.more);
        await screen.rest();
      }
      await expect(screen.more).toHaveCount(0);

      // From the end of the list, and from its start.
      for (const finding of [changes.at(-1)!, changes[0]]) {
        const action = screen.action(finding);
        await screen.place(action);
        const was = await screen.top(action);
        await screen.touch(action);
        await expect(screen.said(finding)).toBeVisible();
        await screen.rest();
        await expectDraft(page, applyFinding(draft, finding));
        // Within reach as it is, without a scroll.
        await expect(screen.undo).toBeInViewport({ ratio: 1 });

        await screen.touch(screen.undo);
        await expect(screen.said(finding)).toBeHidden();
        await expect(action).toBeVisible();
        await screen.rest();
        const is = await screen.top(action);
        expect
          .soft(
            Math.abs(is - was),
            `“${finding.change!.action}” went from ${was} to ${is}`,
          )
          .toBeLessThanOrEqual(1);
        await screen.expectFocusInside();
        await expectDraft(page, draft);
      }
    });

    for (const swap of SWAPS) {
      test(`Undo leaves no trace of ${swap.what}`, async ({ app }) => {
        const { page } = app;
        const screen = new ReviewSheet(app);
        const draft = swap.week();
        const finding = offerOf(swap, draft);
        await screen.start(draft);
        const before = await stored(page);
        await screen.textSize(size);
        await screen.open();
        await screen.unfold();
        const action = screen.action(finding);
        await screen.place(action);
        const was = await screen.spot(action);

        await screen.touch(action);
        await expect(screen.said(finding)).toBeVisible();
        await screen.rest();
        await expectSwapped(page, before, swap);
        await screen.expectFocusInside();
        // Within reach as it is, without a scroll.
        await expect(screen.undo).toBeInViewport({ ratio: 1 });

        await screen.touch(screen.undo);
        await expect(screen.said(finding)).toBeHidden();
        await expect(action).toBeVisible();
        await screen.rest();
        await screen.expectSpot(action, was);
        await screen.expectFocusInside();
        await expectBack(page, before);
        await screen.expectShows(review(draft));
      });

      test(`the keys make way for ${swap.what}, and lead back`, async ({
        app,
      }) => {
        const { page } = app;
        const { keyboard } = page;
        const screen = new ReviewSheet(app);
        const draft = swap.week();
        const finding = offerOf(swap, draft);
        await screen.start(draft);
        const before = await stored(page);
        await screen.textSize(size);
        await screen.opener.focus();
        await keyboard.press("Enter");
        const action = screen.action(finding);
        await expect(screen.sheet).toBeVisible();
        for (let i = 0; i < 3 && !(await action.isVisible()); i++) {
          await screen.tabTo(screen.folds.first());
          await keyboard.press("Enter");
          await screen.rest();
        }
        await screen.tabTo(action);
        await screen.rest();
        const was = await screen.spot(action);

        await keyboard.press("Enter");
        await expect(screen.said(finding)).toBeVisible();
        const after = await expectSwapped(page, before, swap);
        // A row that offers more keeps the focus, or else it goes to Undo.
        const more = review(after).findings.find((x) => x.id === finding.id);
        const next = more ? screen.action(more) : screen.undo;
        await expect(next).toBeFocused();
        await expect(next).toBeInViewport({ ratio: 1 });
        await screen.tabTo(screen.undo);
        await keyboard.press("Enter");
        await expect(screen.said(finding)).toBeHidden();
        await expect(action).toBeFocused();
        await expect(action).toBeInViewport({ ratio: 1 });
        await screen.rest();
        // Undo had the focus already, so nobody has scrolled in between.
        if (!more) await screen.expectSpot(action, was);
        await expectBack(page, before);
      });
    }

    test("a suggestion with more to offer stays where it was tapped", async ({
      app,
    }) => {
      const { page } = app;
      const screen = new ReviewSheet(app);
      const swap = SWAPS.at(-1)!;
      const draft = swap.week();
      const finding = offerOf(swap, draft);
      await screen.start(draft);
      const before = await stored(page);
      await screen.textSize(size);
      await screen.open();
      await screen.unfold();
      const action = screen.action(finding);
      const row = page.locator(`[data-finding="${finding.id}"]`);
      // As high as it goes with its button in sight, so it could go off the top.
      await (size === "100%" ? row : action).evaluate((node) => {
        node.scrollIntoView({ block: "start" });
        // As clear of the edge as what has the focus is kept.
        node.closest(".ui-panel-body")!.scrollTop -= 24;
      });
      await screen.rest();
      await expect(action).toBeInViewport({ ratio: 1 });
      // The button, once the start of a long row is out of sight.
      const held = (await isShown(row.getByRole("heading"))) ? row : null;
      const was = await screen.top(held ?? action);
      await screen.touch(action);
      await expect(screen.said(finding)).toBeVisible();
      await screen.rest();
      const after = await expectSwapped(page, before, swap);
      const more = review(after).findings.find((x) => x.id === finding.id)!;
      expect(more.change).toBeDefined();
      await expect(screen.undo).toBeInViewport({ ratio: 1 });
      // Its button can be tapped right away, with the Undo just below it.
      await expect(screen.action(more)).toBeInViewport({ ratio: 1 });
      // It moves only for the Undo to be in sight, or where the list begins.
      const { top, scroll } = await screen.spot(held ?? screen.action(more));
      expect(top).toBeLessThanOrEqual(was + 1);
      if (size === "100%" && viewport === PHONES[0] && scroll > 0)
        expect(top, `was ${was}`).toBeGreaterThanOrEqual(was - 1);
      await screen.expectFocusInside();
    });

    for (const { what, week, day, now } of SAME_JOB)
      for (const by of ["touch", "keys"])
        test(`a swap for a lift with the same job ${what} and comes back, by ${by}`, async ({
          app,
        }) => {
          const { page } = app;
          const screen = new ReviewSheet(app);
          const draft = week();
          const { id } = draft.plan.days[day];
          const finding = changesIn(review(draft)).find(
            (x) => x.kind === "same-job" && x.dayIds[0] === id,
          )!;
          const stays = what.startsWith("stays");
          expect(finding.change!.edits.map((x) => x.kind)).toEqual(
            stays ? ["swap"] : ["remove", "add"],
          );
          await screen.start(draft);
          const before = await stored(page);
          await screen.textSize(size);
          await screen.open();
          const action = screen.action(finding);
          const press = async (target: Locator) => {
            if (by === "touch") {
              if (!(await isShown(target))) await screen.place(target);
              await screen.touch(target);
              return screen.rest();
            }
            await screen.tabTo(target);
            await page.keyboard.press("Enter");
            await screen.rest();
          };
          // Only as far as needed, or the keys have a very long way to go.
          for (let i = 0; i < 3 && !(await action.isVisible()); i++)
            await press(screen.folds.first());
          await screen.place(action);
          if (by === "keys") await screen.tabTo(action);
          await screen.rest();
          const was = await screen.spot(action);

          await press(action);
          await expect(screen.said(finding)).toBeVisible();
          await screen.rest();
          await expect
            .poll(async () => liftsOf((await stored(page)).plan)[day][1])
            .toEqual(liftsIn(now));
          await expect(screen.undo).toBeInViewport({ ratio: 1 });
          await screen.expectFocusInside();
          if (by === "keys") await expect(screen.undo).toBeFocused();

          await press(screen.undo);
          await expect(screen.said(finding)).toBeHidden();
          await expect(action).toBeVisible();
          await screen.rest();
          await screen.expectSpot(action, was);
          await screen.expectFocusInside();
          if (by === "keys") await expect(action).toBeFocused();
          await expectBack(page, before);
        });

    test("a long day with no first step can only be put away, and let back", async ({
      app,
    }) => {
      const { page } = app;
      const screen = new ReviewSheet(app);
      const draft = draftOf(UNEVEN, { minutes: 30 });
      const said = review(draft);
      const finding = said.findings.find((x) =>
        x.text.endsWith("Move a lift to another day, or allow more time."),
      )!;
      expect(finding).toMatchObject({ kind: "time" });
      expect(finding.change).toBeUndefined();
      const next = said.findings[said.findings.indexOf(finding) + 1];
      await screen.start(draft);
      await screen.textSize(size);
      await screen.open();
      await screen.unfold();
      await screen.expectOnlyAdvice(finding);

      const keep = screen.keep(finding);
      await screen.place(keep);
      const heading = (x: Finding) => screen.card(x).getByRole("heading");
      const read = await isShown(heading(finding));
      const was = await screen.top(screen.card(finding));
      await screen.touch(keep);
      await expect(screen.card(finding)).toHaveCount(0);
      await screen.rest();
      // The next one is where it was. If the heading there was out of sight, in
      // large text, it moves down for as far as it takes to read its own.
      await expect(heading(next)).toBeFocused();
      await expect(heading(next)).toBeInViewport({ ratio: 1 });
      const is = await screen.top(screen.card(next));
      if (read)
        expect(Math.abs(is - was), `from ${was} to ${is}`).toBeLessThanOrEqual(
          1,
        );
      // Nothing in the plan changed, so there is nothing to undo.
      await expect(screen.undo).toHaveCount(0);
      const kept = keepFinding(draft, finding.id);
      await expectDraft(page, kept);

      await screen.unfold();
      const restore = screen.restore(finding);
      await screen.place(restore);
      await screen.touch(restore);
      await expect(screen.card(finding)).toHaveCount(1);
      await screen.rest();
      await screen.expectFocusInside();
      await expectDraft(page, draft);
      await screen.expectShows(said);
    });
  });

for (const viewport of PHONES)
  for (const size of ["100%", "200%"])
    test(`no answer leaves half a line at the top, at ${viewport.width} × ${viewport.height} and ${size} text`, async ({
      app,
    }) => {
      const { page } = app;
      await page.setViewportSize(viewport);
      const screen = new ReviewSheet(app);
      const draft = draftOf(UNEVEN);
      await screen.start(draft);
      await screen.textSize(size);
      await screen.open();
      const pane = screen.sheet.locator(".ui-panel-body");
      const scroll = () => pane.evaluate((node) => node.scrollTop);
      const wrong: string[] = [];
      const look = async (after: string) => {
        await screen.rest();
        for (const line of await screen.cutLines())
          wrong.push(`${after}, ${line}`);
      };
      let scrolled = 0;
      let now = draft;
      // From wherever the last answer left the list, as a thumb would go on.
      for (let turn = 0; turn < 4; turn++) {
        const [finding] = changesIn(review(now));
        const action = screen.action(finding);
        await screen.builder.tap(action);
        await expect(screen.said(finding)).toBeVisible();
        await look(`Apply ${turn}`);
        if (await scroll()) scrolled++;
        await screen.touch(screen.undo);
        await expect(screen.said(finding)).toBeHidden();
        await look(`Undo ${turn}`);
        await screen.builder.tap(action);
        await expect(screen.said(finding)).toBeVisible();
        now = applyFinding(now, finding);
        const [next] = changesIn(review(now));
        await screen.builder.tap(screen.keep(next));
        await expect(screen.card(next)).toHaveCount(0);
        now = keepFinding(now, next.id);
        await look(`Keep ${turn}`);
        await expectDraft(page, now);
      }
      // With the list at its top there would be nothing to cut.
      expect(scrolled).toBeGreaterThan(0);
      expect(wrong).toEqual([]);

      // What was left out is there again as soon as someone scrolls.
      await pane.evaluate((node) => {
        node.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
        node.scrollTop = 1;
      });
      await screen.rest();
      await expect(screen.sheet.locator("[data-cover] [data-on]")).toHaveCount(
        0,
      );
    });
