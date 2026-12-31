// The split builder: from “Build from scratch” to Today (S27), and putting its days
// and lifts somewhere else (I26). The probes are those of “Extension · Split
// builder” in direction.md.
import { readWords } from "../words.mjs";
import { r1, uncovered } from "../kit.mjs";
import { keyboard } from "./typing.mjs";

const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `builder-${id}`, owner: "builder", title, run, ...more });
const large = (e) => e.kind === "plain" || e.kind === "text200";
const whole = (e) => e.kind !== "reduced";
const chrome = (e) => e.engine === "chrome" && e.kind === "plain";
const flat = (text) => text.replace(/\s+/g, " ").trim();
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ------------------------------------------------------------------ the screen
export const open = (t, draft, options = {}) => t.seed(options.state ?? null, { route: "#/build", draft });
/** The same, entered from the first screen, so the phone’s Back stays in the app. */
const enter = async (t, draft) => {
  await t.seed(null, { draft });
  await t.tap(t.page.getByRole("button", { name: /^Resume split/ }), { settle: 1000 });
};
export const dayButton = (t, n) => t.page.getByRole("group", { name: "Days" }).getByRole("button", { name: new RegExp(`^Day ${n}\\b`) });
/** Leg Press is not Leg Press Calf Raise. */
export const lift = (t, name) => t.page.locator("main").getByRole("button", { name: new RegExp(`^${escape(name)}(?= \\d| In day|$)`) }).first();
export const listed = (t, id) => t.page.locator(`[data-pane] button[data-item="${id}"]`).first();
/**
 * Touches a row where it can be seen. With large text a row is higher than the
 * room for the list, and its middle can be under the foot. `reach: false`
 * does not scroll first.
 */
const tapRow = async (t, id, { settle = 350, reach = true } = {}) => {
  await uncovered(t.page);
  const row = listed(t, id);
  await row.waitFor({ state: "attached", timeout: 5000 });
  const spot = () => row.evaluate((el) => { const b = el.getBoundingClientRect(); for (const x of [0.5, 0.3]) for (let y = Math.max(b.top, 0) + 4; y < Math.min(b.bottom, innerHeight) - 3; y += 4) if (el.contains(document.elementFromPoint(b.x + b.width * x, y)) && el.contains(document.elementFromPoint(b.x + b.width * x, y + 6))) return [b.x + b.width * x, y + 3]; return null; });
  let at = await spot();
  if (!at && reach) { await row.evaluate((el) => el.scrollIntoView({ block: "start" })); await t.settle(200); at = await spot(); }
  if (!at) return false;
  await t.page.touchscreen.tap(...at);
  await t.settle(settle);
  return true;
};
const weekRow = (t, id) => t.page.locator(`.bw-day[data-item="${id}"]`);
const primary = (t) => t.page.locator("main .ui-primary, .fl-page .ui-primary").first();
const undo = (t, root = t.page.locator("main")) => root.locator(".ui-status:not([inert])").getByRole("button", { name: "Undo" }).first();
/** A finger can reach it without scrolling first. */
const undoSeen = async (t, rows) => {
  const seen = t.probe("undo-seen", rows, "The message with its Undo is in the window at once, without scrolling", async () => { await undo(t).waitFor({ state: "attached", timeout: 500 }).catch(() => {}); return (await undo(t).count()) ? undo(t).evaluate((el) => { const b = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) ? "in the window" : `at ${Math.round(b.top)} px of ${innerHeight}`; }) : "no Undo"; }, (v) => v === "in the window");
  await seen.now();
  await seen.sabotage("Undo pushed out of the window", () => undo(t).evaluate((el) => (el.style.translate = "0 900px")), () => undo(t).evaluate((el) => (el.style.translate = "")));
};
const pane = (t) => t.page.locator("[data-pane]").first();
const scrollTo = async (t, top) => { await pane(t).evaluate((el, top) => (el.scrollTop = top), top); await t.settle(400); };

/** What is stored for the builder. */
export const stored = (t) =>
  t.page.evaluate(() => {
    const text = localStorage.getItem("formline-builder:device");
    return text ? JSON.parse(text).draft : null;
  });
/** The split without the places in it. */
const split = (d) => d && { days: d.plan.days.map((day) => [day.id, day.name, day.slots.map((s) => [s.id, s.exerciseId, s.sets])]), done: Object.keys(d.done ?? {}).sort() };
const splitText = async (t) => JSON.stringify(split(await stored(t)));
const names = (d) => d.plan.days.map((day) => day.name);
const states = (t, d) => d.plan.days.map((day) => t.fx.mod.builder_days_done.dayState(d, day));
const WORD = { empty: "Add lifts", open: "Started", changed: "Changed", done: "Done" };

/** Where someone is, and what the screen says they can do next. */
const where = (t) =>
  t.page.evaluate(() => {
    const seen = (el) => { const b = el?.getBoundingClientRect(); return Boolean(b && b.width && b.top >= -0.5 && b.bottom <= innerHeight + 0.5 && el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))); };
    const text = (el) => (el?.innerText ?? "").replace(/\s+/g, " ").trim();
    const all = [...document.querySelectorAll("main .ui-primary, .fl-page .ui-primary")].filter((el, i, list) => list.indexOf(el) === i);
    const week = document.querySelector(".bw-days");
    return {
      view: week ? "week" : document.querySelector('[role=radiogroup][aria-label="Find lifts by"], [role=searchbox], input[type=search]') ? "lifts" : document.querySelector(".sb") ? "day" : location.hash,
      day: document.querySelector('[role=group][aria-label="Days"] button[aria-label$="selected"]')?.getAttribute("aria-label")?.match(/^Day \d/)?.[0] ?? "",
      title: text(document.querySelector("h1")),
      filter: document.querySelector('[role=radiogroup][aria-label="Find lifts by"] input:checked')?.closest("label")?.innerText.trim() ?? "",
      query: document.querySelector("main input[type=search], main [role=searchbox]")?.value ?? "",
      shortlist: text(document.querySelector(".qn-shape[aria-pressed=true]")),
      top: Math.round(document.querySelector("[data-pane]")?.scrollTop ?? 0),
      primary: all.map(text).join(" + "),
      reach: all.length === 1 && seen(all[0]),
    };
  });

/** Taps one after another without waiting for the app, as a quick thumb does. */
async function quick(t, targets, pause = 0, moving = false) {
  await uncovered(t.page);
  const spots = [];
  for (const target of targets) {
    const box = await target.boundingBox();
    if (!box || (!moving && !(await inWindow(t, target)))) throw new Error("A target of the quick taps is not on screen");
    spots.push([box.x + box.width * 0.3, box.y + box.height / 2]);
  }
  for (const [x, y] of spots) {
    await t.page.touchscreen.tap(x, y);
    if (pause) await t.page.waitForTimeout(pause);
  }
}
/**
 * A double tap, and how far apart its two touches were for the app: by the
 * time of the input itself, not by when a busy machine got round to it. The
 * app takes the second one for 300 ms, counted from when it handled the first.
 * Pairs that are slower than 250 ms are
 * made again.
 */
const DOUBLE = 250;
async function doubleTap(t, set, target, after = 900) {
  for (let go = 0; go < 8; go++) {
    await set();
    await t.page.evaluate(() => { window.__taps = []; addEventListener("pointerdown", (e) => window.__taps.push(e.timeStamp), true); });
    await quick(t, [target(), target()], 40);
    await t.settle(after);
    const [a, b] = await t.page.evaluate(() => window.__taps);
    if (b - a <= DOUBLE) return Math.round(b - a);
  }
  throw new Error("This machine is too busy for two touches within 250 ms");
}
const inWindow = (t, loc) => loc.evaluate((el) => { const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.x + b.width * 0.3, b.y + b.height / 2); return Boolean(hit && el.contains(hit)); });

/** No words on top of each other, none broken in the middle, none cut off. */
export async function words(t, id, rows) {
  const read = () => readWords(t.page);
  const fits = t.probe(`${id}-words`, rows, "No words lie on top of each other, are broken in the middle or are cut off", read, (v) => v.texts > 3 && !v.over.length && !v.broken.length && !v.cut.length, { budget: "none, 1 px allowed" });
  // The app’s own rules forbid a <style> put into the page.
  const styled = (css) => () => t.page.evaluate((css) => { const s = new CSSStyleSheet(); s.replaceSync(css); document.adoptedStyleSheets = [s]; }, css);
  const mend = () => t.page.evaluate(() => { document.adoptedStyleSheets = []; });
  await fits.sabotage("lines pushed onto each other", styled("#root :is(b,h1,h2,h3,p,span,button), dialog[open] :is(b,h1,h2,h3,p,span,button){line-height:.2!important;max-width:40px!important;white-space:normal!important;overflow-wrap:anywhere!important}"), mend);
  await fits.sabotage("words broken after every few letters", styled("#root :is(b,h1,h2,span,button), dialog[open] :is(b,h1,h2,span,button){max-width:26px!important;word-break:break-all!important;white-space:normal!important}"), mend);
  await fits.now();
}

// ------------------------------------------------------------------------- S27
/** On the first screen. Older builds call it “Build my own” or “Build my own split”. */
const OWN = /^(Build my own( split)?|Build from scratch)$/;
add("entry-setup", "From the first screen of Setup into an empty week, out and back", async (t) => {
  await t.seed(null);
  const own = t.button(OWN);
  const opened = t.probe("opened", "S27.E S27.D", "“Build my own split” and a number of days open Day 1, empty, on Browse from its top, and the way on is in reach", async () => ({ ...(await where(t)), hint: await t.page.getByText("Tap a lift to add").count(), days: await t.page.getByRole("group", { name: "Days" }).getByRole("button").count() }), (v) => v.view === "lifts" && v.day === "Day 1" && v.days === 6 && v.filter === "Browse" && v.top === 0 && v.hint === 1);
  await t.visible(own);
  await opened.wrong("on the first screen of Setup");
  await t.tap(own, { settle: 600 });
  const asks = t.probe("asks-days", "S27.E", "It asks for the number of days, 2 to 6, and says that only Save plan makes it active", async () => ({ text: flat(await t.sheet().innerText({ timeout: 300 }).catch(() => "")), days: await t.sheet().getByRole("button", { name: /^\d days$/ }).count() }), (v) => v.days === 5 && /Only Save plan makes it active/.test(v.text));
  await asks.now();
  await t.tap(t.sheet().getByRole("button", { name: "6 days" }), { settle: 900 });
  await asks.wrong("once it is answered");
  await opened.now({ within: 1500 });
  const log = t.probe("no-plan", "S27.E", "Nothing of it is a plan before Save", async () => ({ log: Boolean((await t.db())?.state), draft: Boolean(await stored(t)) }), (v) => !v.log && v.draft);
  log.judgeOnly("a plan already", { log: true, draft: true });
  await log.now();
  await tapRow(t, "barbell-bench-press");
  await t.tap("Back", { settle: 800 });
  const resume = t.page.getByRole("button", { name: /^Resume split/ });
  const told = t.probe("resume-offered", "S27.E S27.C", "Leaving keeps the draft. The first screen offers it with how far it is, and to delete it", async () => ({ resume: flat((await resume.locator("b").allInnerTexts()).join(" ")), kept: flat((await resume.locator("small").allInnerTexts()).join(" ")), over: await t.page.getByRole("button", { name: "Delete draft" }).count() }), (v) => v.resume === "Resume split · 1 of 6 days" && /^Your unfinished draft, (saved )?on this device\.$/.test(v.kept) && v.over === 1);
  await told.now({ within: 1500 });
  await t.tap(resume, { settle: 900 });
  await told.wrong("in the builder");
  const same = t.probe("resumed", "S27.C S27.E", "Resume opens the same day with the lift that was picked", async () => ({ ...(await where(t)), lifts: (await stored(t)).plan.days[0].slots.length }), (v) => v.view === "lifts" && v.day === "Day 1" && v.lifts === 1);
  same.judgeOnly("an empty day", { view: "lifts", day: "Day 1", lifts: 0 });
  await same.now();
  await t.tap("Back", { settle: 800 });
  await t.tap(t.page.getByRole("button", { name: "Delete draft" }), { settle: 600 });
  const kept = t.probe("over-asks", "S27.E", "Deleting the draft asks before it takes it away, and Keep draft keeps it", async () => ({ open: await t.sheet().count(), lifts: (await stored(t))?.plan.days[0].slots.length ?? 0 }), (v) => !v.open && v.lifts === 1);
  await kept.wrong("while it asks");
  await t.tap(t.sheet().getByRole("button", { name: "Keep draft" }), { settle: 700 });
  await kept.now();
  await t.tap(t.page.getByRole("button", { name: "Delete draft" }), { settle: 600 });
  await t.tap(t.sheet().getByRole("button", { name: "Delete draft" }), { settle: 700 });
  await t.tap(OWN, { settle: 600 });
  await t.tap(t.sheet().getByRole("button", { name: "2 days" }), { settle: 900 });
  const gone = t.probe("started-over", "S27.E", "Deleting the draft and a number of days put an empty split in its place", async () => { const d = await stored(t); return { days: d?.plan.days.length ?? 0, lifts: d?.plan.days.flatMap((x) => x.slots).length ?? -1 }; }, (v) => v.days === 2 && v.lifts === 0);
  gone.judgeOnly("still there", { days: 6, lifts: 1 });
  await gone.now();
}, { envs: large });

add("entry-plan", "From Plan into the builder, with a plan and a log", async (t) => {
  await t.seed("month", { route: "#/plan" });
  const was = JSON.stringify((await t.state()).plan);
  await t.tap("New plan", { settle: 600 });
  await t.tap(OWN, { settle: 600 });
  const ways = t.probe("ways", "S27.E I26.E", "The sheet offers days and a copy of the plan; a template is a start of its own", async () => (await t.sheet().getByRole("button").allInnerTexts()).map(flat).join(" | "), (v) => /\b2 \| 3 \| 4 \| 5 \| 6\b/.test(v) && /Copy current plan/.test(v));
  await ways.now();
  await t.tap(t.sheet().getByRole("button", { name: "Copy current plan" }), { settle: 1000 });
  await ways.wrong("once it is answered");
  const copied = t.probe("copied", "S27.E I26.E", "The copy has the days and lifts of the plan, and the plan itself is as it was", async () => { const [d, s] = [await stored(t), await t.state()]; const lifts = (p) => JSON.stringify(p.days.map((x) => x.slots.map((y) => [y.exerciseId, y.sets]))); return { same: Boolean(d) && lifts(d.plan) === lifts(s.plan), plan: JSON.stringify(s.plan) === was, at: (await where(t)).view }; }, (v) => v.same && v.plan && ["week", "day", "lifts"].includes(v.at));
  copied.judgeOnly("an empty split", { same: false, plan: true, at: "lifts" });
  await copied.now({ within: 1500 });
  // From Week to a day, to the question, and by its Cancel to Plan.
  await t.back();
  await t.settle(500);
  const asked = t.probe("back-question", "S27.C", "Back leaves the builder for the question it was opened from, which has the draft now", async () => ({ hash: await t.page.evaluate(() => location.hash), resume: await t.page.getByRole("button", { name: /^Resume split/ }).count() }), (v) => v.hash.startsWith("#/new") && v.resume === 1);
  await asked.wrong("on a day");
  await t.back();
  await t.settle(500);
  await asked.now();
  await t.tap("Cancel", { settle: 700 });
  const home = t.probe("back", "S27.C", "Cancel leads to Plan, which has not changed", async () => ({ hash: await t.page.evaluate(() => location.hash), plan: JSON.stringify((await t.state()).plan) === was }), (v) => v.hash.startsWith("#/plan") && v.plan);
  home.judgeOnly("still in the builder", { hash: "#/build", plan: true });
  await home.now();
});

const WAYS = [
  ["day", "Finish and go to Day 2", "a started day"],
  ["dayDone", "Go to Day 2", "a finished day"],
  ["skipped", "Finish and go to Day 2", "the last day, after Day 2 was skipped"],
  ["lastDay", "Finish & review week", "the last open day"],
  ["allDone", "Review week", "a day of a finished week"],
  ["week", "Save plan", "Week"],
];
for (const [id, part] of [["way-on", WAYS.slice(0, 3)], ["way-on-last", WAYS.slice(3)]]) add(id, `The primary names what comes next, ${id === "way-on" ? "on a day" : "at the end of the week"}`, async (t) => {
  for (const [draft, words, what] of part) {
    await open(t, draft);
    const at = await where(t);
    const says = t.probe(`${draft}-says`, "S27.E S27.D", `On ${what} the one primary says “${words}”, whole and in reach without scrolling`, () => where(t), (v) => v.primary === words && v.reach, { budget: "one primary, in the window" });
    await says.now();
    await says.sabotage("the primary pushed below the window", () => primary(t).evaluate((el) => (el.style.translate = "0 90px")), () => primary(t).evaluate((el) => (el.style.translate = "")));
    if (draft === "week") continue;
    const from = at.day;
    await t.tap(primary(t), { settle: 800 });
    const to = words.match(/Day \d/)?.[0] ?? "week";
    const leads = t.probe(`${draft}-leads`, "S27.E S27.C", `It leads there: ${to === "week" ? "Week" : `${to}, from its top`}`, () => where(t), (v) => (to === "week" ? v.view === "week" : v.day === to && v.day !== from) && v.top === 0);
    leads.judgeOnly("still on the day before", { ...at, day: from });
    await leads.now({ within: 1200 });
  }
}, { envs: whole });
add("way-on-empty", "What an empty day offers", async (t) => {
  await open(t, "blank");
  const empty = t.probe("empty-says", "S27.E", "An empty day has no way on that could be taken for finishing it. “See day” is second, and becomes “Review day” with the first lift", async () => { const v = await where(t); return { primary: v.primary, see: await t.button("See day").count() }; }, (v) => !v.primary && v.see === 1);
  await empty.now();
  await tapRow(t, "barbell-bench-press");
  await empty.wrong("with one lift");
  const review = t.probe("first-lift", "S27.E", "With one lift the primary says “Review day”", async () => (await where(t)).primary, (v) => v === "Review day");
  await review.now();
  await tapRow(t, "barbell-bench-press");
  await review.wrong("after the lift was taken back");
}, { envs: whole });

add("next-from-top", "The next day opens at its top, on Browse, without what was looked for", async (t) => {
  await open(t, "day");
  await t.tap("Add lifts", { settle: 600 });
  await t.tap(t.page.getByRole("radiogroup", { name: "Find lifts by" }).locator("label").filter({ hasText: /^Search$/ }), { settle: 400 });
  await t.page.getByRole("searchbox", { name: "Search lifts" }).fill("curl");
  await t.settle(400);
  await scrollTo(t, 120);
  const fresh = t.probe("fresh", "S27.C S27.E", "Day 2 opens on Browse at the top, without the query or the shortlist of Day 1", () => where(t), (v) => v.view === "lifts" && v.day === "Day 2" && v.top === 0 && v.filter === "Browse" && !v.query && !v.shortlist);
  await fresh.wrong("on Day 1, in the results for “curl”");
  await t.page.evaluate(() => document.activeElement?.blur());
  await t.tap(/^Review day$/, { settle: 600 });
  await t.tap("Finish and go to Day 2", { settle: 900 });
  await fresh.now();
  const heading = t.probe("focus", "S27.E", "Focus is on the heading of the new day, not on a lift or on nothing", async () => { const f = await t.focus(); return { focus: f, name: (await where(t)).title }; }, (v) => v.focus.startsWith("h1"));
  heading.judgeOnly("focus lost", { focus: "nothing", name: "Day 2" });
  await heading.now();
}, { envs: large });

add("steady-picks", "Picking, taking back and changing the day move nothing", async (t) => {
  await open(t, "blank");
  await scrollTo(t, 260);
  const rows = await t.page.locator("[data-pane] button[data-item]").evaluateAll((all) => { const box = document.querySelector("[data-pane]").getBoundingClientRect(); return all.filter((el) => { const b = el.getBoundingClientRect(); const seen = (y) => el.contains(document.elementFromPoint(b.x + b.width / 2, y)); return b.top >= box.top + 4 && b.bottom <= box.bottom - 4 && seen(b.top + 3) && seen(b.bottom - 3); }).map((el) => el.dataset.item); }); // Not one that a heading covers in part: touching it would scroll the list.
  if (rows.length < 2) throw new Error(`Only ${rows.length} whole rows in view`);
  const [one, two, last] = [listed(t, rows[0]), listed(t, rows[1]), listed(t, rows.at(-1))];
  const targets = { row: one, below: last, days: dayButton(t, 1), "way on": t.page.locator(".sb-acts button").last(), "View week": t.page.locator(".sb-week") };
  const still = await t.anchors("still", "S27.C", "Rows, day numbers, “View week” and the way on are where they were after a pick, a second one, and taking one back", targets);
  const css = { row: `[data-pane] button[data-item="${rows[0]}"]`, below: `[data-pane] button[data-item="${rows.at(-1)}"]`, days: ".sb-days", "way on": ".sb-acts button:last-child" };
  await t.film("film", "S27.C", "The same in every frame of two picks and one taken back", css, async () => {
    await t.tap(one, { settle: 120 });
    await t.tap(two, { settle: 120 });
    await t.tap(two, { settle: 0 });
  }, { ms: 1300 });
  await still.now();
  await still.prove();
  const count = t.probe("counts", "S27.E S27.D", "Two taps on one lift leave it out, and the other is in once", async () => (await stored(t)).plan.days[0].slots.map((s) => s.exerciseId), (v) => v.length === 1 && v[0] === rows[0]);
  await count.now();
  await t.tap(two);
  await count.wrong("with both picked");
  const other = await t.anchors("day-still", "S27.C I26.C", "Another day number changes only the marks: no row and no way on moves", { row: one, below: last, "way on": targets["way on"] });
  await t.tap(dayButton(t, 2), { settle: 600 });
  await other.now();
  await other.prove();
  const changed = t.probe("day-changed", "S27.E", "Day 2 is chosen, and none of the lifts of Day 1 are marked in it", async () => ({ day: (await where(t)).day, marked: await t.page.locator('[data-pane] button[data-item][aria-pressed="true"]').count() }), (v) => v.day === "Day 2" && !v.marked);
  await changed.now();
  await t.tap(dayButton(t, 1), { settle: 600 });
  await changed.wrong("back on Day 1");
}, { envs: (e) => e.kind === "plain" });

add("quick-picks", "Six lifts at speed", async (t) => {
  await open(t, "blank");
  const visible = async () => { const out = []; for (const row of await t.page.locator("[data-pane] button[data-item]").all()) { if (await inWindow(t, row)) out.push(row); if (out.length === 6) break; } return out; };
  let rows = await visible();
  const ids = [];
  const picks = t.probe("each-once", "S27.D S27.E", "Six picks as fast as a machine can tap each count once, in the order of the taps", async () => (await stored(t)).plan.days[0].slots.map((s) => s.exerciseId), (v) => v.length === 6 && JSON.stringify(v) === JSON.stringify(ids), { proxy: "Simulated touches without a pause. A real thumb is slower" });
  // Fewer than six rows fit on the small screen, so it takes two goes there.
  while (ids.length < 6) {
    const now = rows.slice(0, 6 - ids.length);
    for (const row of now) ids.push(await row.getAttribute("data-item"));
    await quick(t, now);
    await t.settle(200);
    if (ids.length < 6) {
      await picks.wrong(`after ${ids.length} picks`);
      await scrollTo(t, (await pane(t).evaluate((el) => el.scrollTop)) + 200);
      rows = [];
      for (const row of await visible()) if (!ids.includes(await row.getAttribute("data-item"))) rows.push(row);
      if (!rows.length) throw new Error("No new rows came into view");
    }
  }
  if (!picks.record.witnesses.length) picks.judgeOnly("one lost", ids.slice(1));
  await picks.now({ within: 800 });
}, { envs: (e) => e.kind === "plain" });

add("double-taps", "A double tap on the way on", async (t) => {
  let apart = null;
  const proxy = "Simulated touches, at most 250 ms apart by their own time";
  const finish = t.button("Finish and go to Day 2");
  await open(t, "day");
  const once = t.probe("finish-twice", "S27.D S27.E", "A double tap on “Finish and go to Day 2” finishes Day 1 and stops on Day 2. The second tap picks no lift there", async () => { const d = await stored(t); return { apart, done: Object.keys(d.done ?? {}).length, lifts: d.plan.days.map((x) => x.slots.length).join(), at: (await where(t)).day }; }, (v) => v.done === 1 && v.lifts === "6,0,0,0,0,0" && v.at === "Day 2", { proxy });
  await once.wrong("before the tap");
  apart = await doubleTap(t, () => open(t, "day"), () => finish);
  await once.now();
  await open(t, "lastDay");
  const week = t.button("Finish & review week");
  const unsaved = t.probe("review-twice", "S27.D S27.E", "A double tap on “Finish & review week” stops in Week. The second tap, where Save plan now is, saves nothing", async () => ({ apart, at: (await where(t)).view, plan: Boolean((await t.db())?.state), draft: Boolean(await stored(t)) }), (v) => v.at === "week" && !v.plan && v.draft, { proxy });
  apart = null;
  await unsaved.wrong("before the tap");
  apart = await doubleTap(t, () => open(t, "lastDay"), () => week);
  await unsaved.now();
}, { envs: large });

add("resume", "Reload, and Back with Resume, in every view", async (t) => {
  const views = {
    list: async () => { await open(t, "longLifts"); await scrollTo(t, 420); },
    muscle: async () => { await open(t, "day"); await t.tap("Add lifts", { settle: 500 }); await t.tap(t.page.getByRole("radiogroup", { name: "Find lifts by" }).locator("label").filter({ hasText: /^Muscle$/ }), { settle: 400 }); await t.tap(t.page.getByRole("group", { name: "Muscle" }).getByRole("button", { name: "Back" }), { settle: 400 }); await scrollTo(t, 90); },
    day: async () => { await open(t, "long"); await scrollTo(t, 150); },
    week: async () => { await enter(t, "week"); await scrollTo(t, 200); },
  };
  for (const [name, go] of Object.entries(views)) {
    await go();
    const was = await where(t);
    const same = t.probe(`${name}-reload`, "S27.C S27.E", `Reload returns to the same day, view and place (${name})`, () => where(t), (v) => v.view === was.view && v.day === was.day && v.filter === was.filter && Math.abs(v.top - was.top) <= 1, { budget: "≤ 1 px" });
    const split = await splitText(t);
    await t.settle(400);
    await t.reload();
    await same.now({ within: 1500 });
    same.record.what += `, ${was.top} px down`;
    const whole = t.probe(`${name}-kept`, "S27.E", `And nothing of the split is lost (${name})`, () => splitText(t), (v) => v === split);
    await whole.now({ image: false });
    whole.judgeOnly("another split", "{}");
    // Out by the app's own way, and in again by Resume. Every Back in Week leads
    // to a day first, so from there the address leads out.
    if (name === "week") await t.page.evaluate(() => { location.hash = "#/today"; });
    else await t.tap("Back", { settle: 700 });
    await t.settle(400);
    const resume = t.page.getByRole("button", { name: /^Resume split/ });
    const again = t.probe(`${name}-resume`, "S27.C S27.E", `Leaving and Resume return to the same day, view and place (${name})`, () => where(t), (v) => v.view === was.view && v.day === was.day && Math.abs(v.top - was.top) <= 1, { budget: "≤ 1 px" });
    await same.wrong("out of the builder");
    await again.wrong("out of the builder");
    await t.tap(resume, { settle: 1100 });
    await again.now({ within: 1000 });
  }
}, { envs: large });

add("states", "Week and the day bar say how far each day is", async (t) => {
  await open(t, "states");
  const rows = () => t.page.locator(".bw-day[data-item]").evaluateAll((all) => all.map((el) => { const state = el.querySelector(".bw-state"); return { name: el.querySelector("b").innerText, says: (state ?? el.querySelector(".bw-empty"))?.innerText.trim(), mark: Boolean(state?.querySelector("svg")), time: /~\d+ min/.test(el.innerText.replace(/\s+/g, " ")), apart: !state || !/min|set/.test(state.innerText) }; }));
  const says = t.probe("week-says", "S27.E I26.E", "Every day says its state in a word, apart from its sets and time: Done (with a mark), Add lifts, Changed, Started", rows, (v) => v.map((x) => x.says).join() === "Done,Add lifts,Changed,Started,Add lifts,Add lifts" && v.every((x) => x.apart) && v[0].mark && !v[2].mark);
  await says.now();
  await says.sabotage("the words of the states taken away", () => t.page.evaluate(() => document.querySelectorAll(".bw-state").forEach((el) => (el.style.display = "none", el.dataset.was = el.innerHTML, el.replaceChildren()))), () => t.page.evaluate(() => document.querySelectorAll(".bw-state").forEach((el) => (el.style.display = "", (el.innerHTML = el.dataset.was)))));
  const progress = t.probe("progress", "S27.E", "Week counts the finished days", async () => flat((await t.page.locator(".bw-progress").allInnerTexts()).join(" ")), (v) => v === "1 of 6 done");
  progress.judgeOnly("the started ones counted too", "3 of 6 done");
  await progress.now();
  const label = t.probe("week-link", "S27.E", "“View week” cannot be read as a week number", async () => flat((await t.page.locator(".sb-week").allInnerTexts()).join(" ")), (v) => /^View week \d+ sets?/.test(v) && !/week \d+$/i.test(v));
  await label.wrong("in Week, where it is not");
  await t.tap(weekRow(t, "day-2").getByRole("button").first(), { settle: 800 });
  const opens = t.probe("empty-opens", "S27.E S27.C", "An empty day in Week opens on its lifts, from the top", () => where(t), (v) => v.view === "lifts" && v.day === "Day 2" && v.top === 0);
  opens.judgeOnly("on the empty day", { view: "day", day: "Day 2", top: 0 });
  await opens.now();
  await label.now();
  const bar = t.probe("bar-says", "S27.E I26.E", "The day bar says the same of every day, to eyes as a mark and to a screen reader in words", () => t.page.getByRole("group", { name: "Days" }).getByRole("button").evaluateAll((all) => all.map((el) => `${document.getElementById(el.getAttribute("aria-describedby"))?.textContent ?? "empty"}/${el.querySelector("i")?.dataset.is}`)), (v) => v.join() === "Done/done,empty/empty,Changed/changed,Started/open,empty/empty,empty/empty");
  await bar.now();
  await tapRow(t, "back-squat");
  await bar.wrong("with a lift on Day 2");
}, { envs: large });

add("edit-finished", "Changing a finished day opens it, Undo finishes it again", async (t) => {
  await open(t, "dayDone");
  const was = await splitText(t);
  const state = async () => ({ state: states(t, await stored(t))[0], says: (await where(t)).primary });
  const opened = t.probe("opened", "S27.E", "A lift taken off a finished day makes it “Changed”, and the way on says Finish again", state, (v) => v.state === "changed" && /^Finish/.test(v.says));
  await opened.wrong("before the change");
  const row = lift(t, "Cable Curl");
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  // With 200 % text the lift is as high as the list, and is never all in view.
  const next = t.env.kind !== "text200" && await t.anchors("still", "S27.C I26.C", "After Undo the lift and the day bar are where they were", { lift: row, days: dayButton(t, 1) });
  await t.tap(row, { settle: 600 });
  await t.tap(t.sheet().getByRole("button", { name: "Remove", exact: true }), { settle: 700 });
  await opened.now();
  await undoSeen(t, "S27.C S27.E");
  const back = t.probe("undone", "S27.E", "Undo brings the lift back to its place and the day is Done again", async () => ({ same: (await splitText(t)) === was, ...(await state()) }), (v) => v.same && v.state === "done" && /^Go to/.test(v.says));
  await back.wrong("before Undo");
  await t.tap(undo(t), { settle: 700 });
  await back.now();
  const focus = t.probe("focus", "S27.E", "Focus goes to the lift that came back", () => t.focus(), (v) => /Cable Curl/.test(v));
  focus.judgeOnly("focus lost", "nothing");
  await focus.now({ within: 500 });
  if (next) { await next.now(); await next.prove(); }
}, { envs: large });

add("reload-steps", "Reload after a finish, a skip and an edit", async (t) => {
  await open(t, "day");
  await t.tap("Finish and go to Day 2", { settle: 800 });
  const read = async () => { const d = await stored(t); return { states: states(t, d).join(), lifts: d.plan.days.map((x) => x.slots.length).join(), at: (await where(t)).day }; };
  const step = async (id, what, wanted, wrong) => {
    await t.settle(300);
    await t.reload();
    const probe = t.probe(id, "S27.E", what, read, (v) => JSON.stringify(v) === JSON.stringify(wanted));
    probe.judgeOnly("as it was one step before", wrong);
    await probe.now({ within: 1000 });
  };
  const finished = { states: "done,empty,empty,empty,empty,empty", lifts: "6,0,0,0,0,0", at: "Day 2" };
  await step("after-finish", "After a finish and a reload Day 1 is Done and Day 2 is open", finished, { ...finished, states: "open,empty,empty,empty,empty,empty", at: "Day 1" });
  await t.tap(dayButton(t, 3), { settle: 500 });
  await tapRow(t, "back-squat");
  const skipped = { states: "done,empty,open,empty,empty,empty", lifts: "6,0,1,0,0,0", at: "Day 3" };
  await step("after-skip", "After a skipped day and a reload Day 3 has its lift and Day 2 is still empty", skipped, finished);
  await t.tap(dayButton(t, 1), { settle: 500 });
  if ((await where(t)).view === "lifts") await t.tap("Review day", { settle: 500 });
  await t.tap(lift(t, "Cable Curl"), { settle: 600 });
  await t.tap(t.sheet().getByRole("button", { name: "Remove", exact: true }), { settle: 700 });
  await step("after-edit", "After an edit and a reload Day 1 is Changed, with one lift less", { states: "changed,empty,open,empty,empty,empty", lifts: "5,0,1,0,0,0", at: "Day 1" }, { ...skipped, at: "Day 1" });
});

add("storage-full", "No room on the device", async (t) => {
  await open(t, "day");
  const claims = async () => ({ saved: await t.page.getByText(/\bDraft saved\b/).count(), alert: flat((await t.page.getByRole("alert").allInnerTexts()).join(" ")), retry: await t.page.getByRole("alert").getByRole("button", { name: /Retry|Try again/ }).count() });
  const honest = (id, at) => t.probe(id, "S27.E", `${at}: nothing says “Draft saved”, and the warning is there with its retry`, claims, (v) => !v.saved && /hasn’t saved/.test(v.alert) && v.retry === 1);
  const [list, day, week, mended] = [honest("full-list", "In the lifts"), honest("full-day", "On the day"), honest("full-week", "In Week"), t.probe("retry", "S27.E", "With room again the retry stores everything, and says so", async () => ({ ...(await claims()), lifts: (await stored(t)).plan.days[0].slots.length }), (v) => v.saved === 1 && !v.alert && v.lifts === 7)];
  for (const probe of [list, day]) await probe.wrong("while there is room");
  await t.page.evaluate(() => { const { setItem } = Storage.prototype; window.__room = () => (Storage.prototype.setItem = setItem); Storage.prototype.setItem = () => { throw new DOMException("The disk is full", "QuotaExceededError"); }; });
  await t.tap("Add lifts", { settle: 500 });
  await tapRow(t, "back-squat");
  await list.now();
  await t.tap("Review day", { settle: 600 });
  await day.now();
  await t.tap(t.page.locator(".sb-week"), { settle: 800 });
  await week.now();
  await mended.wrong("while it is full");
  await t.page.evaluate(() => window.__room());
  await t.tap(t.page.getByRole("alert").getByRole("button", { name: /Retry|Try again/ }), { settle: 600 });
  await mended.now();
  await week.wrong("after the retry");
}, { envs: large });

add("save", "Save plan on a new device lands on Today", async (t) => {
  await enter(t, "undone");
  const saved = t.probe("today", "S27.E", "Save plan works without Finish, needs no further question and opens Today with the first day", async () => ({ hash: await t.page.evaluate(() => location.hash), title: await t.page.locator("h1").first().innerText(), start: await t.page.getByRole("button", { name: /^Start Upper A/ }).count(), draft: Boolean(await stored(t)) }), (v) => /^#\/?(today)?$/.test(v.hash) && v.start === 1 && !v.draft);
  await saved.wrong("in Week");
  const was = split(await stored(t)).days;
  const apart = await doubleTap(t, () => enter(t, "undone"), () => t.button("Save plan"), 1500);
  await saved.now({ within: 5000 });
  const second = t.probe("second-tap", "S27.D S27.E", "The second touch of a double tap on Save plan presses nothing on Today, where the tabs now are", async () => ({ apart, hash: await t.page.evaluate(() => location.hash) }), (v) => /^#\/?(today)?$/.test(v.hash), { proxy: "Simulated touches, at most 250 ms apart by their own time" });
  second.judgeOnly("on another tab", { apart, hash: "#/history" });
  await second.now({ image: false });
  const same = t.probe("whole", "S27.E", "The plan has every day, lift and set of the split. A double tap on Save started no workout", async () => { const s = await t.state(); return { same: JSON.stringify(s.plan.days.map((d) => [d.id, d.name, d.slots.map((x) => [x.id, x.exerciseId, x.sets])])) === JSON.stringify(was), workout: Boolean(s.active), logged: s.history.length }; }, (v) => v.same && !v.workout && !v.logged);
  same.judgeOnly("a workout started", { same: true, workout: true, logged: 0 });
  await same.now();
  // Today is the first page of the app then, so Back may also leave it.
  await t.page.goBack({ waitUntil: "load", timeout: 3000 }).catch(() => {});
  await t.page.waitForTimeout(600);
  const left = !t.page.url().includes("#/");
  if (left) await t.page.goForward({ waitUntil: "load" });
  await t.settle(900);
  const over = t.probe("no-way-back", "S27.E S27.C", "Back does not bring the saved draft up again", async () => ({ left, builder: await t.page.locator(".sb, .bw-days").count(), draft: Boolean(await stored(t)), at: await t.page.evaluate(() => location.hash) }), (v) => !v.builder && !v.draft && v.at === "#/today");
  over.judgeOnly("the builder again", { left: false, builder: 1, draft: true, at: "#/build" });
  await over.now();
}, { envs: large });

add("save-replace", "Save plan beside a plan asks first", async (t) => {
  await open(t, "undone", { state: "month" });
  const state = async () => { const s = await t.state(); return { names: s.plan.days.map((d) => d.name).join(), name: s.plan.name, history: s.history.length }; };
  const was = JSON.stringify(await state());
  await t.tap("Save plan", { settle: 700 });
  const asks = t.probe("asks", "S27.E", "It says what the next workout will be, that the block ends and that History stays", async () => flat(await t.sheet().innerText({ timeout: 300 }).catch(() => "")), (v) => /Replace your plan\?/.test(v) && /next workout will be Upper A/.test(v) && /ends the current block/.test(v) && /stay in History/.test(v));
  await asks.now();
  await t.tap(t.sheet().getByRole("button", { name: "Cancel" }), { settle: 700 });
  await asks.wrong("after Cancel");
  const kept = t.probe("cancelled", "S27.E I26.E", "Cancel changes neither the plan nor the draft", async () => ({ same: JSON.stringify(await state()) === was, draft: Boolean(await stored(t)), at: (await where(t)).view }), (v) => v.same && v.draft && v.at === "week");
  await kept.now();
  await t.tap("Save plan", { settle: 700 });
  await t.tap(t.sheet().getByRole("button", { name: "Replace plan" }), { settle: 1200 });
  await kept.wrong("after agreeing");
  const done = t.probe("replaced", "S27.E", "Replace plan makes the split the plan, keeps every logged workout and opens Today", async () => ({ ...(await state()), start: await t.page.getByRole("button", { name: /^Start Upper A/ }).count(), draft: Boolean(await stored(t)) }), (v) => v.name === "My split" && v.history === JSON.parse(was).history && v.start === 1 && !v.draft);
  done.judgeOnly("the old plan", { ...JSON.parse(was), start: 1, draft: false });
  await done.now({ within: 3000 });
});

add("save-stopped", "Save plan with an empty day", async (t) => {
  await open(t, "states");
  const stopped = t.probe("says-why", "S27.E", "Save says which day is empty and leads there. Nothing is saved", async () => ({ text: flat((await t.page.getByRole("alert").allInnerTexts()).join(" ")), way: await t.page.getByRole("alert").getByRole("button", { name: "Add lifts" }).count(), plan: Boolean((await t.db())?.state) }), (v) => /Add a lift to Day 2, or remove the day/.test(v.text) && v.way === 1 && !v.plan);
  await stopped.wrong("before Save");
  await t.tap("Save plan", { settle: 600 });
  await stopped.now();
  await t.tap(t.page.getByRole("alert").getByRole("button", { name: "Add lifts" }), { settle: 800 });
  const there = t.probe("leads", "S27.E", "“Add lifts” opens the list of that day", () => where(t), (v) => v.view === "lifts" && v.day === "Day 2");
  there.judgeOnly("another day", { view: "lifts", day: "Day 1" });
  await there.now();
}, { envs: large });

const sheetBody = (t) => t.sheet("Review my week");
const findings = (t) => sheetBody(t).locator("[data-finding]");
add("review", "Review my week: apply, Undo, keep", async (t) => {
  await open(t, "uneven");
  const was = await splitText(t);
  const opener = t.page.getByRole("button", { name: "Review my week" });
  const shown = t.probe("opens", "S27.E", "“Review my week” opens a sheet with suggestions. Each says where, what and why, with a way to apply and one to keep", async () => ({ open: await sheetBody(t).count(), rows: await findings(t).evaluateAll((all) => all.filter((el) => el.checkVisibility()).map((el) => ({ place: el.querySelector("h3")?.innerText, why: Boolean(el.querySelector(".rv-why")), acts: el.querySelectorAll(".rv-actions button").length }))) }), (v) => v.open === 1 && v.rows.length === 2 && v.rows.every((x) => x.place && x.why && x.acts === 2));
  await shown.wrong("in Week");
  await t.tap(opener, { settle: 800 });
  await shown.now();
  const intact = t.probe("asks-only", "S27.E", "Opening it changes nothing", () => splitText(t), (v) => v === was);
  await intact.now({ image: false });
  const first = await findings(t).first().getAttribute("data-finding");
  const row = sheetBody(t).locator(`[data-finding="${first}"]`);
  if (!(await row.locator(".rv-do").evaluate((el) => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }))) {
    await row.locator(".rv-do").evaluate((el) => el.scrollIntoView({ block: "center" }));
    await t.settle(300);
  }
  const still = await t.anchors("still", "S27.C", "After Undo the suggestion, its button and the top of the sheet are where they were", { button: row.locator(".rv-do"), head: sheetBody(t).getByRole("button", { name: "Close" }) });
  const top = await t.anchors("sheet-still", "S27.C", "The sheet keeps its top edge when a suggestion goes", { close: sheetBody(t).getByRole("button", { name: "Close" }) });
  const said = sheetBody(t).locator(".rv-said .ui-status:not([inert])").getByRole("button", { name: "Undo" });
  const applied = t.probe("applied", "S27.E", "Apply changes the draft once, says what was done and offers Undo", async () => ({ changed: (await splitText(t)) !== was, undo: await said.count(), says: flat((await sheetBody(t).locator(".rv-said").allInnerTexts()).join(" ")) }), (v) => v.changed && v.undo === 1 && v.says.replace("Undo", "").trim().length > 8);
  await applied.wrong("before Apply");
  await t.tap(row.locator(".rv-do"), { settle: 700 });
  await applied.now();
  await intact.wrong("after Apply");
  await top.now();
  await top.prove();
  const reach = t.probe("undo-reach", "S27.C S27.E", "Undo is in view without scrolling, and has the focus", async () => ({ seen: await said.evaluate((el) => { const b = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }), focus: await t.focus() }), (v) => v.seen && /Undo/.test(v.focus));
  await reach.sabotage("Undo pushed out of view and without focus", () => said.evaluate((el) => (el.style.translate = "0 900px", el.blur())), () => said.evaluate((el) => (el.style.translate = "", el.focus({ preventScroll: true }))));
  await reach.now();
  await t.tap(said, { settle: 800 });
  const undone = t.probe("undone", "S27.E", "Undo puts the week back exactly, and the suggestion with it", async () => ({ same: (await splitText(t)) === was, row: await row.locator(".rv-do").count() }), (v) => v.same && v.row === 1);
  undone.judgeOnly("still changed", { same: false, row: 0 });
  await undone.now();
  await still.now();
  await still.prove();
  const place = flat(await row.locator("h3").innerText());
  await t.tap(row.getByRole("button", { name: /^Keep it as it is/ }), { settle: 700 });
  const kept = t.probe("kept", "S27.E", "Keep changes no lift. The suggestion goes to “Kept as it is”, and can be suggested again", async () => ({ same: JSON.stringify(split(await stored(t)).days) === JSON.stringify(JSON.parse(was).days), kept: ((await stored(t)).kept ?? []).length, fold: flat((await sheetBody(t).locator("summary").filter({ hasText: "Kept as it is" }).allInnerTexts()).join(" ")) }), (v) => v.same && v.kept === 1 && /Kept as it is 1/.test(v.fold));
  await kept.now();
  const focus = t.probe("keep-focus", "S27.E", "Focus goes on to the next suggestion", () => t.focus(), (v) => /^h3/.test(v));
  focus.judgeOnly("focus lost", "nothing");
  await focus.now();
  await t.tap(sheetBody(t).locator("summary").filter({ hasText: "Kept as it is" }), { settle: 500 });
  await t.tap(sheetBody(t).getByRole("button", { name: `Suggest again: ${place}` }), { settle: 700 });
  await kept.wrong("after “Suggest again”");
  await t.tap(sheetBody(t).getByRole("button", { name: "Close" }), { settle: 700 });
  const back = t.probe("closed", "S27.C S27.E", "Close leads back to Week, with focus on what opened the sheet", async () => ({ open: await t.sheet().count(), focus: await t.focus() }), (v) => !v.open && /Review my week/.test(v.focus));
  back.judgeOnly("still open", { open: 1, focus: "nothing" });
  await back.now();
}, { envs: large });

add("review-all", "Taking every suggestion, one after the other", async (t) => {
  await open(t, "uneven");
  await t.tap(t.page.getByRole("button", { name: "Review my week" }), { settle: 800 });
  const texts = [];
  let rounds = 0;
  for (; rounds < 25; rounds++) {
    const next = sheetBody(t).locator(".rv-do").first();
    if (!(await next.count())) break;
    const before = await splitText(t);
    await t.tap(next, { settle: 450 });
    if ((await splitText(t)) === before) throw new Error(`Suggestion ${rounds + 1} changed nothing`);
    texts.push(flat(await sheetBody(t).locator(".rv-said").first().innerText()));
  }
  const ends = t.probe("ends", "S27.E", "The suggestions come to an end, and the sheet says so with a way back to the week", async () => ({ rounds, headline: flat(await sheetBody(t).locator(".rv-headline").innerText({ timeout: 300 }).catch(() => "")), back: await sheetBody(t).getByRole("button", { name: "Back to my week" }).count(), open: await sheetBody(t).locator(".rv-do").count() }), (v) => v.rounds < 25 && !v.open && v.back === 1 && v.headline.length > 5, { budget: "fewer than 25 changes" });
  await ends.now();
  await t.tap(sheetBody(t).getByRole("button", { name: "Back to my week" }), { settle: 700 });
  await ends.wrong("in Week");
  const sound = t.probe("can-save", "S27.E", "The week it leaves can be saved: no empty day, no lift twice on a day", async () => { const d = await stored(t); return { problem: t.fx.mod.builder_model.saveProblem(d), changes: d.plan.days.map((x) => x.slots.length).join() }; }, (v) => v.problem === null);
  sound.judgeOnly("an empty day", { problem: "Add a lift to Day 2, or remove the day.", changes: "5,0" });
  await sound.now({ image: false });
  await t.observe("said", "S27.E", "What was said of each change", texts, { image: false });
}, { envs: chrome });

add("review-quiet", "Nothing left to suggest", async (t) => {
  await open(t, "quiet");
  await t.tap(t.page.getByRole("button", { name: "Review my week" }), { settle: 800 });
  const says = t.probe("says", "S27.E", "It says that there is nothing else to suggest, and leads back", async () => ({ text: flat(await sheetBody(t).locator(".rv-headline").innerText({ timeout: 300 }).catch(() => "")), back: await sheetBody(t).getByRole("button", { name: "Back to my week" }).count(), offers: await sheetBody(t).locator(".rv-do").count() }), (v) => /^Nothing (else )?to suggest/.test(v.text) && v.back === 1 && !v.offers);
  await says.now();
  await t.tap(sheetBody(t).getByRole("button", { name: "Back to my week" }), { settle: 700 });
  await says.wrong("in Week");
}, { envs: large });

for (const way of ["over", "shrink"])
  add(`search-${way}`, `Searching with a keyboard (${way === "over" ? "it covers the page" : "it makes the window shorter"})`, async (t) => {
    const proxy = way === "over" ? "The page is told that a keyboard covers it (visualViewport), as on an iPhone. No real keyboard" : "The window is made shorter, as some Android browsers do. No real keyboard";
    await open(t, "blank");
    if (way === "over") await keyboard.install(t);
    const field = t.page.getByRole("searchbox", { name: "Search lifts" });
    await t.tap(t.page.getByRole("radiogroup", { name: "Find lifts by" }).locator("label").filter({ hasText: /^Search$/ }), { settle: 300 });
    const focused = t.probe("field-focus", "S27.E", "Search puts the cursor into its field, which is what opens a phone’s keyboard", () => t.focus(), (v) => /^input/.test(v), { proxy });
    await focused.now({ image: false });
    await keyboard.open(t, way);
    await field.fill("curl");
    await t.settle(400);
    const first = t.page.locator("[data-pane] button[data-item]").first();
    const seen = () => t.page.evaluate(() => {
      const left = Math.round(window.visualViewport.height);
      const whole = (el) => { const b = el?.getBoundingClientRect(); return Boolean(b && b.width && b.top >= -0.5 && b.bottom <= left + 0.5 && [b.y + b.height / 2, b.bottom - 2].every((y) => el.contains(document.elementFromPoint(b.x + b.width / 2, y)))); };
      return { left, field: whole(document.querySelector("main input")), lifts: [...document.querySelectorAll("[data-pane] button[data-item]")].filter(whole).length, days: whole(document.querySelector('[role=group][aria-label="Days"] button')) };
    });
    const above = t.probe("above", "S27.E S27.C", "Field, at least one result and the day bar stay above the keyboard", seen, (v) => v.field && v.lifts >= 1 && v.days, { proxy, budget: "inside what the keyboard leaves" });
    await above.now();
    await above.sabotage("the foot pushed under the keyboard", () => t.page.locator(".sb-foot").evaluate((el) => (el.style.translate = "0 300px")), () => t.page.locator(".sb-foot").evaluate((el) => (el.style.translate = "")));
    // Where nothing of a result can be seen there is nothing to pick.
    const id = await first.getAttribute("data-item");
    const could = await tapRow(t, id, { reach: false, settle: 400 });
    const typing = t.probe("pick-keeps", "S27.C S27.E", "A pick leaves the keyboard, the query and the results as they are", async () => ({ focus: await t.focus(), query: await field.inputValue({ timeout: 300 }).catch(() => ""), lifts: (await stored(t)).plan.days[0].slots.length }), (v) => /^input/.test(v.focus) && v.query === "curl" && v.lifts === 1, { proxy });
    await typing.now();
    await t.page.evaluate(() => document.activeElement?.blur());
    await keyboard.close(t, way);
    if (!could) await tapRow(t, id);
    await typing.wrong("with the keyboard gone");
    await focused.wrong("with the keyboard gone");
    const back = t.probe("way-on", "S27.E", "With the keyboard gone the way on is back and in reach", () => where(t), (v) => v.primary === "Review day" && v.reach, { proxy });
    await back.now();
    await back.sabotage("the way on hidden", () => primary(t).evaluate((el) => (el.style.visibility = "hidden")), () => primary(t).evaluate((el) => (el.style.visibility = "")));
  }, { envs: large });

add("system-back", "The phone’s own Back in the builder", async (t) => {
  await open(t, "week");
  const state = async () => ({ sheets: await t.sheet().count(), view: (await where(t)).view });
  await t.tap(t.page.getByRole("button", { name: "Review my week" }), { settle: 700 });
  const closes = t.probe("closes-sheet", "S27.C S27.E", "Back closes the sheet and stays in Week", state, (v) => !v.sheets && v.view === "week");
  await closes.wrong("while it is open");
  await t.back();
  await closes.now();
  await open(t, "day");
  await t.tap("Day options", { settle: 600 });
  await t.back();
  const day = t.probe("closes-menu", "S27.C S27.E", "Back closes “Day options” and stays on the day", state, (v) => !v.sheets && v.view === "day");
  day.judgeOnly("out of the builder", { sheets: 0, view: "#/today" });
  await day.now();
  await t.tap(t.page.locator(".sb-week"), { settle: 700 });
  const link = t.page.locator(".fl-back");
  const own = t.probe("week-back", "S27.C", "Week’s own Back says which day it leads to, and leads there", async () => ({ says: flat((await link.allInnerTexts()).join(" ")), ...(await where(t)) }), (v) => v.view === "day" && v.day === "Day 1");
  await own.wrong("in Week");
  const says = t.probe("week-back-says", "S27.E", "It is named after that day", async () => flat((await link.allInnerTexts()).join(" ")), (v) => /Day 1$/.test(v));
  await says.now({ image: false });
  await t.tap(link, { settle: 700 });
  await says.wrong("on the day");
  await own.now();
});

add("text-fit", "Words in every view of the builder", async (t) => {
  const views = [
    ["empty", () => open(t, "blank")],
    ["picked", async () => { await open(t, "blank"); await tapRow(t, "barbell-bench-press"); await tapRow(t, "seated-cable-row"); }],
    ["day", () => open(t, "day")],
    ["last-day", () => open(t, "lastDay")],
    ["week", () => open(t, "states")],
    ["week-dated", () => open(t, "movingDated")],
    ["reorder", async () => { await open(t, "moving"); await t.tap("Reorder or remove", { settle: 500 }); await t.tap(weekRow(t, "day-1").locator(".bw-pick"), { settle: 300 }); }],
    ["review", async () => { await open(t, "uneven"); await t.tap(t.page.getByRole("button", { name: "Review my week" }), { settle: 800 }); }],
    ["applied", async () => { await open(t, "uneven"); await t.tap(t.page.getByRole("button", { name: "Review my week" }), { settle: 800 }); await t.tap(sheetBody(t).locator(".rv-do"), { settle: 700 }); }],
  ];
  for (const [id, go] of views) { await go(); await words(t, id, id === "reorder" ? "I26.E" : "S27.E"); }
}, { envs: (e) => e.width === 320 });

// ------------------------------------------------------------------------- I26
const editing = (t) => t.tap("Reorder or remove", { settle: 500 });
const pick = (t, id) => weekRow(t, id).locator(".bw-pick");
const order = async (t) => (await stored(t)).plan.days.map((d) => d.id.slice(4)).join("");
/** Do Week, what is stored and the numbers beside the days say the same? */
const agreement = async (t) => {
  const d = await stored(t);
  const is = states(t, d);
  const rows = await t.page.locator(".bw-day[data-item]").evaluateAll((all) => all.map((el) => ({ id: el.dataset.item, place: el.querySelector(".bw-place").innerText.trim(), name: el.querySelector("b").innerText.trim(), state: (el.querySelector(".bw-state") ?? el.querySelector(".bw-empty"))?.innerText.trim() })));
  const place = (i) => { const at = d.plan.profile.schedule?.[i]; return at ? t.fx.mod.weekdayNames[at.weekday][1] : `${i + 1}`; };
  const wrong = d.plan.days.flatMap((day, i) => { const r = rows[i]; return r?.id === day.id && r.name === day.name && r.state === WORD[is[i]] && r.place === place(i) ? [] : [`${i + 1}: ${JSON.stringify(r)}`]; });
  return { days: rows.length, wrong, names: names(d).join() };
};

for (const [draft, kind] of [["copying", "without weekdays"], ["copyingDated", "on weekdays"]])
  add(draft === "copying" ? "copy-day" : "copy-day-dated", `Copy a day into an empty one, ${kind}`, async (t) => {
    await open(t, draft);
    const before = split(await stored(t));
    await t.tap(/^Copy from…/, { settle: 700 });
    const offers = t.probe("names-sources", "I26.E", "“Copy from…” opens “Copy a day”, which names each day that has lifts, with its lifts and time", async () => (await t.sheet("Copy a day").getByRole("button").allInnerTexts()).map(flat).filter((x) => /lift/.test(x)), (v) => v.length === 2 && /^1 Upper.*6 lifts · ~\d+ min/.test(v[0]) && /^2 Lower.*5 lifts · ~\d+ min/.test(v[1]));
    await offers.now();
    const warns = t.probe("names-change", "I26.E", "It says which names the copy changes, before it is made", async () => flat(await t.sheet().innerText({ timeout: 1500 }).catch(() => "")), (v) => /Day 3 becomes Upper B/.test(v) && /Upper becomes Upper A/.test(v));
    await warns.now({ image: false });
    await t.back();
    const nothing = t.probe("cancelled", "I26.E", "Closing it copies nothing", () => splitText(t), (v) => v === JSON.stringify(before));
    await nothing.now({ image: false });
    await offers.wrong("closed");
    await warns.wrong("closed");
    await t.tap(/^Copy from…/, { settle: 700 });
    await t.tap(t.sheet("Copy a day").getByRole("button", { name: /^1\s*Upper/ }), { settle: 800 });
    await nothing.wrong("after a copy");
    const copy = t.probe("copied", "I26.E", "Only the chosen day got lifts. They are the source’s, under ids of their own", async () => { const d = split(await stored(t)).days; return { same: JSON.stringify(d[2][2].map((s) => s.slice(1))) === JSON.stringify(d[0][2].map((s) => s.slice(1))), own: !d[2][2].some((s) => d[0][2].some((o) => o[0] === s[0])), others: [0, 1, 3].every((i) => JSON.stringify(d[i][2]) === JSON.stringify(before.days[i][2])) }; }, (v) => v.same && v.own && v.others);
    copy.judgeOnly("the ids shared", { same: true, own: false, others: true });
    await copy.now();
    const own = t.probe("own-state", "I26.E", "The copy is Started, though its source is Done", async () => states(t, await stored(t)).join(), (v) => v === "done,open,open,empty");
    own.judgeOnly("finished with its source", "done,open,done,empty");
    await own.now({ image: false });
    await t.tap(lift(t, "Cable Curl"), { settle: 600 });
    await t.tap(t.sheet().getByRole("button", { name: "More sets" }), { settle: 200 });
    await t.tap(t.sheet().getByRole("button", { name: "Done", exact: true }), { settle: 700 });
    const apart = t.probe("apart", "I26.E", "One more set in the copy leaves its source and its mark alone", async () => { const d = await stored(t); return { copy: d.plan.days[2].slots.find((s) => s.exerciseId === "cable-curl").sets, source: d.plan.days[0].slots.find((s) => s.exerciseId === "cable-curl").sets, state: states(t, d)[0] }; }, (v) => v.copy === 4 && v.source === 3 && v.state === "done");
    apart.judgeOnly("both changed", { copy: 4, source: 4, state: "changed" });
    await apart.now();
    await t.tap(undo(t), { settle: 600 });
    await apart.wrong("after Undo");
    await t.tap(t.page.locator(".sb-week"), { settle: 700 });
    const agrees = t.probe("agrees", "I26.E", "Number or weekday, name and state are the same in Week as in what is stored", () => agreement(t), (v) => v.days === 4 && !v.wrong.length);
    await agrees.now();
    await agrees.sabotage("one name changed on screen", () => t.page.locator(".bw-day b").first().evaluate((el) => ((el.dataset.was = el.innerText), (el.innerText = "Legs"))), () => t.page.locator(".bw-day b").first().evaluate((el) => (el.innerText = el.dataset.was)));
    await t.reload();
    const kept = t.probe("reload", "I26.E", "A reload keeps the copy, the names and what was finished", async () => { const d = await stored(t); return { names: names(d).join(), states: states(t, d).join() }; }, (v) => v.names === "Upper A,Lower,Upper B,Day 4" && v.states === "done,open,open,empty");
    kept.judgeOnly("before the copy", { names: "Upper,Lower,Day 3,Day 4", states: "done,open,empty,empty" });
    await kept.now({ image: false });
  }, { envs: draft === "copying" ? large : undefined });

/** One frame after the other: where each row is, and which one is in front. */
const travel = async (t, action, ids, front, ms = 900) => {
  await t.page.evaluate(({ ids, front, ms }) => {
    const frames = []; const start = performance.now(); window.__travel = null;
    const look = () => {
      const at = Object.fromEntries(ids.map((id) => { const b = document.querySelector(`.bw-day[data-item="${id}"]`)?.getBoundingClientRect(); return [id, b ? [Math.round(b.top * 10) / 10, b.bottom, b.left, b.width] : null]; }));
      const mine = at[front];
      let covered = null;
      if (mine) for (const id of ids) { const o = at[id]; if (id === front || !o) continue; const [top, bottom] = [Math.max(mine[0], o[0]) + 3, Math.min(mine[1], o[1]) - 3]; if (bottom - top < 6) continue; const hit = document.elementFromPoint(mine[2] + mine[3] * 0.4, (top + bottom) / 2)?.closest(".bw-day[data-item]"); covered = covered || Boolean(hit && hit.dataset.item !== front); }
      frames.push({ at: Object.fromEntries(Object.entries(at).map(([id, b]) => [id, b?.[0] ?? null])), covered });
      if (performance.now() - start < ms) requestAnimationFrame(look); else window.__travel = frames;
    };
    requestAnimationFrame(look);
  }, { ids, front, ms });
  await action();
  await t.page.waitForFunction(() => window.__travel);
  const frames = await t.page.evaluate(() => window.__travel);
  const turns = {};
  for (const id of ids) {
    const path = frames.map((f) => f.at[id]).filter((y) => y !== null);
    let dir = 0; let back = 0;
    // From the first real step on. The jump that starts a FLIP is not seen.
    for (let i = 1; i < path.length; i++) { const by = path[i] - path[i - 1]; if (Math.abs(by) < 0.6) continue; if (dir && Math.sign(by) !== dir) back = Math.max(back, Math.abs(by)); else dir = Math.sign(by); }
    turns[id.slice(4)] = r1(back);
  }
  const went = frames.some((f) => f.at[front] !== frames[0].at[front] && f.at[front] !== frames.at(-1).at[front]);
  return { frames: frames.length, turns, travelled: went, behind: frames.filter((f) => f.covered).length, overlaps: frames.filter((f) => f.covered !== null).length };
};

for (const [draft, kind] of [["moving", "without weekdays"], ["movingDated", "on weekdays"]])
  add(draft === "moving" ? "move-day" : "move-day-dated", `Move a day in Week, ${kind}`, async (t) => {
    await open(t, draft);
    const was = await splitText(t);
    const places = () => t.page.locator(".bw-place").allInnerTexts();
    const [labels] = [await places()];
    await editing(t);
    const cancelled = t.probe("cancel", "I26.E", "Picking a day, picking it again and “Done” change nothing", async () => ({ same: (await splitText(t)) === was, editing: await t.page.locator(".bw-pick").count() }), (v) => v.same && !v.editing);
    await t.tap(pick(t, "day-1"), { settle: 300 });
    await cancelled.wrong("while a day is picked");
    const says = t.probe("says-where", "I26.E", "Before the second tap each place says which day would go there, to a screen reader too", async () => ({ how: flat((await t.page.locator(".bw-how").allInnerTexts()).join(" ")), names: await t.page.locator(".bw-pick").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label"))), picked: await pick(t, "day-1").getAttribute("aria-pressed") }), (v) => v.how === "Tap its new place" && v.picked === "true" && v.names.slice(1).every((n) => /^Move Upper A to .+, now /.test(n)));
    await says.now();
    await t.tap(pick(t, "day-1"), { settle: 300 });
    await says.wrong("with nothing picked");
    await t.tap(t.page.locator(".bw-head").getByRole("button", { name: "Done" }), { settle: 400 });
    await cancelled.now({ image: false });
    await editing(t);
    // With 200 % text a day and its new place are never in the window together.
    // Someone has to scroll in between, so nothing can be said about staying.
    const fits = t.env.kind !== "text200";
    const rows = { moved: pick(t, "day-1"), second: pick(t, "day-2"), last: pick(t, "day-4") };
    const still = fits && await t.anchors("undo-still", "I26.C", "After Undo every day is where it was", rows);
    await t.tap(pick(t, "day-1"), { settle: 300 });
    let seen;
    const smooth = fits && t.probe("travels", "I26.C I26.D", "The day that moves stays in front and travels to its place. No day turns back on its way", async () => seen, (v) => v.frames >= 10 && v.travelled && !v.behind && Object.values(v.turns).every((n) => n <= 1), { budget: "≤ 1 px backwards, never behind another day" });
    if (fits) {
      smooth.judgeOnly("a day that goes behind another and one that turns back", { frames: 30, travelled: true, overlaps: 6, behind: 4, turns: { 1: 0, 2: 14 } });
      seen = await travel(t, () => t.tap(pick(t, "day-3"), { settle: 0 }), ["day-1", "day-2", "day-3", "day-4"], "day-1");
      await smooth.now();
    } else await t.tap(pick(t, "day-3"), { settle: 900 });
    await undoSeen(t, "I26.C I26.E");
    const moved = t.probe("moved", "I26.E", "The day is third, and the marks went with their days", async () => ({ order: await order(t), states: states(t, await stored(t)).join() }), (v) => v.order === "2314" && v.states === "done,open,done,open");
    await moved.now({ image: false });
    const told = t.probe("told", "I26.E", "A message at the day says where it is now, with Undo, and the day has the focus", async () => ({ says: flat((await t.page.locator(".bw-said .ui-status:not([inert])").allInnerTexts()).join(" ")), focus: await t.focus() }), (v) => /^Upper A is now .+Undo$/.test(v.says) && /Upper A/.test(v.focus));
    await told.now();
    const same = t.probe("agrees", "I26.E", "Weekdays or numbers stay with their place, names and states with their day", async () => ({ ...(await agreement(t)), places: (await places()).join() }), (v) => v.days === 4 && !v.wrong.length && v.places === labels.join());
    await same.now({ image: false });
    await same.sabotage("the first place renamed", () => t.page.locator(".bw-place").first().evaluate((el) => ((el.dataset.was = el.innerText), (el.innerText = "9"))), () => t.page.locator(".bw-place").first().evaluate((el) => (el.innerText = el.dataset.was)));
    const back = t.probe("undone", "I26.E", "Undo puts the week back exactly", () => splitText(t), (v) => v === was);
    await back.wrong("before Undo");
    await t.tap(undo(t), { settle: 900 });
    await back.now();
    await moved.wrong("after Undo");
    await told.wrong("after Undo");
    if (still) { await still.now(); await still.prove(); }
    await t.tap(pick(t, "day-2"), { settle: 300 });
    await t.tap(pick(t, "day-1"), { settle: 900 });
    await t.reload();
    const kept = t.probe("reload", "I26.E", "A reload keeps the new order, the names and what was finished", async () => { const d = await stored(t); return { order: await order(t), names: names(d).join(), states: states(t, d).join() }; }, (v) => v.order === "2134" && v.names === "Lower A,Upper A,Upper B,Lower B" && v.states === "done,done,open,open");
    kept.judgeOnly("the old order", { order: "1234", names: "Upper A,Lower A,Upper B,Lower B", states: "done,done,open,open" });
    await kept.now({ image: false });
  }, { envs: draft === "moving" ? (e) => large(e) : undefined });

add("move-quick", "Pick and place in quick succession, then a double tap on Undo", async (t) => {
  await open(t, "moving");
  const was = await splitText(t);
  await editing(t);
  const at = t.probe("one-move", "I26.D", "Two quick taps make one move", () => order(t), (v) => v === "2314", { proxy: "Simulated touches 60 ms apart" });
  await at.wrong("before the taps");
  await quick(t, [pick(t, "day-1"), pick(t, "day-3")], 40);
  await t.settle(900);
  await at.now();
  const apart = await doubleTap(t, async () => {
    if ((await splitText(t)) === was) { if (await t.page.locator('.bw-pick[aria-pressed="true"]').count()) await t.tap(t.page.locator('.bw-pick[aria-pressed="true"]')); await uncovered(t.page); await quick(t, [pick(t, "day-1"), pick(t, "day-3")], 40); await t.settle(900); }
    await t.visible(undo(t));
  }, () => undo(t), 1000);
  const back = t.probe("one-undo", "I26.D I26.E", "A double tap on Undo undoes once. No day is removed, picked or moved by the second tap", async () => ({ apart, same: (await splitText(t)) === was, picked: await t.page.locator('.bw-pick[aria-pressed="true"]').count(), sheets: await t.sheet().count() }), (v) => v.same && !v.picked && !v.sheets, { proxy: "Simulated touches, at most 250 ms apart by their own time" });
  back.judgeOnly("another day gone", { same: false, picked: 0, sheets: 0 });
  await back.now();
  // The other way round while the first move is still on its way.
  // Undo is on its way too. A touch that misses it proves nothing, so again.
  let hit = false;
  for (let go = 0; go < 6 && !hit; go++) {
    if ((await splitText(t)) !== was) { await t.tap(undo(t), { settle: 1100 }); }
    if (await t.page.locator('.bw-pick[aria-pressed="true"]').count()) await t.tap(t.page.locator('.bw-pick[aria-pressed="true"]'));
    await quick(t, [pick(t, "day-1"), pick(t, "day-4")], 60);
    await t.page.waitForTimeout(90 + go * 30);
    await t.page.evaluate(() => { window.__undo = false; addEventListener("click", (e) => { if (e.target.closest("button")?.innerText.trim() === "Undo") window.__undo = true; }, { capture: true, once: true }); });
    await quick(t, [undo(t)], 0, true);
    await t.settle(1100);
    hit = await t.page.evaluate(() => window.__undo);
  }
  if (!hit) throw new Error("No touch hit Undo while the days were travelling");
  const half = t.probe("reversed-halfway", "I26.C I26.D", "Undo while the days are still travelling leaves every day at its old place", async () => ({ same: (await splitText(t)) === was, tops: await t.page.locator(".bw-day[data-item]").evaluateAll((all) => all.map((el) => getComputedStyle(el).transform)) }), (v) => v.same && v.tops.every((x) => x === "none" || x === "matrix(1, 0, 0, 1, 0, 0)"));
  half.judgeOnly("a day left on its way", { same: true, tops: ["matrix(1, 0, 0, 1, 0, 12)"] });
  await half.now();
}, { envs: (e) => e.kind === "plain" });

add("remove-day", "Remove a day, and Undo", async (t) => {
  await open(t, "moving");
  const was = await splitText(t);
  await editing(t);
  const rows = { first: pick(t, "day-1"), removed: pick(t, "day-2"), third: pick(t, "day-3"), last: pick(t, "day-4") };
  // Large text puts Remove of the second day below the window.
  if (t.env.kind === "text200") { await weekRow(t, "day-2").getByRole("button", { name: /^Remove / }).evaluate((el) => el.scrollIntoView({ block: "center" })); await t.settle(300); }
  const still = await t.anchors("undo-still", "I26.C", "Undo puts the day back, and every other day is where it was", rows);
  const above = await t.anchors("above-still", "I26.C", "The day above does not move when one goes", { first: rows.first });
  const gone = t.probe("removed", "I26.E", "“Remove” takes out that day only, says so in its place and offers Undo", async () => ({ order: await order(t), says: flat((await t.page.locator(".bw-day.is-gone").allInnerTexts()).join(" ")) }), (v) => v.order === "134" && /^Lower A removed\s*Undo$/.test(v.says));
  await gone.wrong("before Remove");
  await t.tap(weekRow(t, "day-2").getByRole("button", { name: /^Remove / }), { settle: 800 });
  await gone.now();
  await undoSeen(t, "I26.C I26.E");
  await above.now({ image: false });
  await above.prove();
  const focus = t.probe("focus", "I26.E", "Focus goes to Undo, or stays near it, and is not lost", () => t.focus(), (v) => v !== "nothing" && !/^dialog/.test(v));
  focus.judgeOnly("focus lost", "nothing");
  await focus.now({ image: false });
  await t.tap(undo(t), { settle: 900 });
  const back = t.probe("undone", "I26.E", "Undo brings back the day with its lifts, its name and its mark", async () => ({ same: (await splitText(t)) === was, focus: await t.focus() }), (v) => v.same && /Lower A/.test(v.focus));
  back.judgeOnly("without its mark", { same: false, focus: "button · Lower A" });
  await back.now();
  await still.now();
  await still.prove();
  // To the fewest that a week can have.
  for (const id of ["day-1", "day-2"]) await t.tap(weekRow(t, id).getByRole("button", { name: /^Remove / }), { settle: 800 });
  const least = t.probe("two-stay", "I26.E", "Two days always remain: Remove is off, and the screen says why", async () => ({ days: await t.page.locator(".bw-day[data-item]").count(), off: await t.page.getByRole("button", { name: /^Remove / }).evaluateAll((all) => all.filter((el) => el.disabled).length), why: await t.page.getByText("Two days is the fewest.").count() }), (v) => v.days === 2 && v.off === 2 && v.why === 1);
  await least.now();
  await t.tap(undo(t), { settle: 900 });
  await least.wrong("after Undo");
}, { envs: large });

add("remove-expiry", "The place of a removed day closes only after its message", async (t) => {
  await open(t, "moving");
  await editing(t);
  const line = t.page.locator(".bw-day.is-gone");
  await t.tap(weekRow(t, "day-2").getByRole("button", { name: /^Remove / }), { settle: 0 });
  const began = Date.now();
  await t.page.evaluate(() => document.activeElement?.blur());
  const undoable = t.probe("holds", "I26.C I26.E", "After 8.5 s the message and its Undo still hold the place", async () => ({ line: await line.count(), undo: await undo(t).count() }), (v) => v.line === 1 && v.undo === 1, { budget: "≥ 8.5 s" });
  await t.page.waitForTimeout(Math.max(0, 8500 - (Date.now() - began)));
  await undoable.now();
  await t.page.waitForTimeout(Math.max(0, 12_500 - (Date.now() - began)));
  await undoable.wrong("after 12.5 s");
  const closed = t.probe("closes", "I26.C", "After it the days close up, with no gap where the day was", () => t.page.locator(".bw-day[data-item]").evaluateAll((all) => all.slice(1).map((el, i) => Math.round((el.getBoundingClientRect().top - all[i].getBoundingClientRect().bottom) * 10) / 10)), (v) => v.length === 2 && Math.max(...v) - Math.min(...v) <= 1, { budget: "the same distance between all days, 1 px allowed" });
  closed.judgeOnly("a gap of 44 px", [45, 1]);
  await closed.now();
}, { envs: chrome });

add("move-lift", "Move a lift to another day, and Undo", async (t) => {
  await open(t, "moving");
  await t.tap(weekRow(t, "day-1").getByRole("button").first(), { settle: 800 });
  const was = await splitText(t);
  const row = lift(t, "Cable Curl");
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await t.settle(200);
  const still = t.env.kind !== "text200" && await t.anchors("undo-still", "I26.C", "After Undo the lift is where it was", { lift: row });
  await t.tap(row, { settle: 600 });
  await t.tap(t.sheet().getByRole("button", { name: "Move to day" }), { settle: 600 });
  const sheet = t.sheet("Move Cable Curl");
  const says = t.probe("says", "I26.E", "The sheet names every other day with its time after the move and against the limit, and marks a day that has the lift already", async () => ({ days: (await sheet.locator(".be-day").allInnerTexts()).map(flat), off: await sheet.locator(".be-day").evaluateAll((all) => all.filter((el) => el.disabled).length) }), (v) => v.days.length === 3 && v.days.filter((x) => /Already has this lift/.test(x)).length === 1 && v.off === 1 && v.days.filter((x) => /~\d+ → ~\d+ min · /.test(x)).length === 2);
  await says.now();
  await t.tap(sheet.getByRole("button", { name: /Lower A/ }), { settle: 800 });
  await says.wrong("closed");
  const moved = t.probe("moved", "I26.E", "The lift is last on the other day and gone from this one. Both days, which were finished, are Changed", async () => { const d = await stored(t); return { from: d.plan.days[0].slots.some((s) => s.exerciseId === "cable-curl"), last: d.plan.days[1].slots.at(-1).exerciseId, states: states(t, d).join() }; }, (v) => !v.from && v.last === "cable-curl" && v.states === "changed,changed,open,open");
  await moved.now();
  await undoSeen(t, "I26.C I26.E");
  const back = t.probe("undone", "I26.E", "Undo puts it back to its place, and both days are Done again", () => splitText(t), (v) => v === was);
  await back.wrong("before Undo");
  await t.tap(undo(t), { settle: 900 });
  await back.now();
  await moved.wrong("after Undo");
  if (still) { await still.now(); await still.prove(); }
}, { envs: large });

add("move-keys", "Move, remove and Undo with keys alone", async (t) => {
  await open(t, "moving");
  const was = await splitText(t);
  const proxy = "Desktop keys. A screen reader’s own gestures need a phone";
  /** Tab until the control with that name has the focus. */
  const reach = async (name) => {
    for (let i = 0; i < 60; i++) {
      if (name.test((await t.focus()).replace(/^\S+ · /, ""))) return i;
      await t.page.keyboard.press(t.engine === "webkit" ? "Alt+Tab" : "Tab");
    }
    throw new Error(`Tab never reached ${name}. It stopped at ${await t.focus()}`);
  };
  const press = async (name) => { await reach(name); await t.page.keyboard.press("Enter"); await t.settle(800); };
  await press(/^Reorder or remove$/);
  await press(/^Upper A, now/);
  await press(/^Move Upper A to .*, now Upper B/);
  const moved = t.probe("moved", "I26.E", "The day moves with Tab and Enter, and keeps the focus", async () => ({ order: await order(t), focus: await t.focus() }), (v) => v.order === "2314" && /Upper A/.test(v.focus), { proxy });
  await moved.now();
  const ring = t.probe("focus-seen", "I26.E", "The focused day shows a ring or another edge", () => t.page.evaluate(() => { const el = document.activeElement; const c = getComputedStyle(el); return { ring: el.matches(":focus-visible"), outline: `${c.outlineStyle} ${c.outlineWidth}`, shadow: c.boxShadow }; }), (v) => (v.ring && !/^none|0px$/.test(v.outline)) || v.shadow !== "none", { proxy });
  ring.judgeOnly("no ring", { ring: true, outline: "none 0px", shadow: "none" });
  await t.page.keyboard.press(t.engine === "webkit" ? "Alt+Tab" : "Tab");
  await ring.now();
  await press(/^Undo$/);
  const back = t.probe("undone", "I26.E", "Undo is reached with Tab. The week is back and the day has the focus", async () => ({ same: (await splitText(t)) === was, focus: await t.focus() }), (v) => v.same && /Upper A/.test(v.focus), { proxy });
  back.judgeOnly("focus lost", { same: true, focus: "nothing" });
  await back.now();
  await moved.wrong("after Undo");
  await press(/^Remove Lower A$/);
  await press(/^Undo$/);
  const again = t.probe("removed-back", "I26.E", "The same for Remove: the day comes back with the focus on it", async () => ({ same: (await splitText(t)) === was, focus: await t.focus() }), (v) => v.same && /Lower A/.test(v.focus), { proxy });
  again.judgeOnly("focus lost", { same: true, focus: "nothing" });
  await again.now();
});

export default cases;
