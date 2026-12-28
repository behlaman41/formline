// Setup: moving through it, volume remedies, what review says, worker faults.
import { auditScreen } from "../audit.mjs";

const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `setup-${id}`, owner: "setup", title, run, ...more });
const large = (e) => e.kind === "plain" || e.kind === "text200";
const TITLES = ["Choose your goal", "Set muscle priorities|Muscle priorities", "Plan your time", "Equipment and effort"];
const heading = (t) => t.page.locator("main h1").first();
const title = async (t) => (await heading(t).innerText()).trim();
const on = (n, text) => new RegExp(TITLES[n]).test(text);
export async function toStep(t, step, { seed = true } = {}) {
  if (seed) await t.seed(null);
  for (let i = 0; i < step; i++) await t.tap("Continue", { settle: 450 });
}
/** The app's own Back. The phone's is judged in "system-back". */
const stepBack = (t, settle = 600) => t.tap(t.page.locator(".fs-nav button, .fs-back").first(), { settle });
const radio = (t, name) => t.page.getByRole("radio", { name: new RegExp(`^${name}`) }).first();
const warning = (t) => t.region("Volume time warning");
const slider = (t) => t.page.getByRole("slider", { name: "Time per session" });
const minutes = async (t, value) => {
  await slider(t).evaluate((el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, String(value));
  await t.settle(300);
};
/** Two days of 45 minutes, seven days, … through the real controls. */
const days = (t, n) => t.tap(t.page.getByRole("radiogroup", { name: "Days per week" }).getByRole("radio", { name: new RegExp(`^${n}`) }));
const solved = (t) => t.page.waitForFunction(() => !/Estimating|Checking|Working out/i.test(document.querySelector("main").innerText), null, { timeout: 15000 });

add("goal", "Goal: switch, lighter tint, nothing moves", async (t) => {
  await toStep(t, 0);
  const at = t.probe("chosen", "S01.E I13.E", "Tapping a goal chooses it, and only it", () => t.page.getByRole("radio", { checked: true }).evaluateAll((all) => all.map((el) => (el.getAttribute("aria-label") || el.closest("label")?.innerText || "").split("\n")[0]).join(" + ")), (v) => /Specialize/.test(v) && !/\+/.test(v.replace(/Choose myself|Use past lifts/g, "").replace(/ \+ $/, "")));
  await at.wrong("before the tap");
  await t.film("film", "S01.C I13.C", "Heading, goals and Continue stand still through two switches", { goal: "main input[type=radio]", heading: "main h1", foot: ".fs-foot button" }, async () => {
    await t.tap(radio(t, "Specialize"), { settle: 150 });
    await t.tap(radio(t, "Build muscle"), { settle: 150 }).catch(() => t.tap(t.page.getByRole("radio").first(), { settle: 150 }));
    await t.tap(radio(t, "Specialize"), { settle: 0 });
  }, { ms: 1400 });
  await at.now();
});

add("priorities", "Priorities: change a level, come back to the chip", async (t) => {
  await toStep(t, 1);
  const chip = t.page.getByRole("button", { name: /^Rear delts/ }).first();
  await t.visible(chip);
  const name = await chip.getAttribute("aria-label");
  const still = await t.anchors("still", "S02.C I12.C", "The chips stay where they are when one is chosen and cleared", { chip, next: t.page.getByRole("button", { name: /^(Biceps|Triceps)/ }).first() });
  const pressed = t.probe("chosen", "S02.E I12.E", "A chip says that it is chosen", () => chip.evaluate((el) => `${el.getAttribute("aria-pressed")} · ${el.getAttribute("aria-label") || el.innerText}`), (v) => v.startsWith("true"));
  await pressed.wrong("before the tap");
  await t.tap(chip);
  await pressed.now();
  await still.now();
  await still.prove();
  const opener = t.page.getByRole("button", { name: /^Adjust all muscles/ });
  const back = t.probe("focus-back", "S02.E I05.E", "Closing “All muscles” gives focus back to what opened it, and changes nothing", async () => ({ focus: await t.focus(), open: await t.sheet().count(), chip: await chip.getAttribute("aria-pressed") }), (v) => /all muscles/i.test(v.focus) && !v.open && v.chip === "true");
  await t.tap(opener);
  await back.wrong("while it is open");
  await t.back();
  await back.now();
  await t.tap(chip);
  const cleared = t.probe("cleared", "S02.E I12.E", "A second tap clears it", () => chip.getAttribute("aria-pressed"), (v) => v === "false");
  cleared.judgeOnly("still chosen", "true");
  await cleared.now();
  await t.observe("name", "S02.E", "The chip’s spoken name before anything", name ?? (await chip.innerText()), { image: false });
});

add("time", "Time: weekdays, limits, back and forth", async (t) => {
  await toStep(t, 2);
  await minutes(t, 95);
  const text = t.probe("value", "S03.E I07.E", "The time is said in minutes to everybody", async () => ({ seen: (await t.page.locator("main").innerText()).match(/\b95\b/)?.[0] ?? "", said: await slider(t).getAttribute("aria-valuetext") }), (v) => v.seen === "95" && /95 min/.test(v.said ?? ""));
  text.judgeOnly("60 shown", { seen: "", said: "60 minutes" });
  await text.now();
  const toggle = t.page.getByRole("switch", { name: /Choose weekdays/ });
  const seven = t.probe("seven-days", "S03.C S03.E I12.E", "All seven weekdays are on screen at once, each at least 44 px high and wide", async () => t.page.locator("label, button").evaluateAll((all) => all.filter((el) => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test((el.getAttribute("aria-label") || el.querySelector("input")?.getAttribute("aria-label") || el.innerText).trim()) && el.getBoundingClientRect().width).map((el) => { const b = el.getBoundingClientRect(); return { w: Math.round(b.width * 10) / 10, h: Math.round(b.height), in: b.left >= 0 && b.right <= innerWidth }; })), (v) => v.length >= 7 && v.slice(0, 7).every((b) => b.w >= 43.5 && b.h >= 43.5 && b.in), { budget: "7 in view, each ≥ 44 × 44 px" });
  await seven.wrong("before the switch");
  await t.tap(toggle, { settle: 600 });
  await seven.now();
  const limit = t.page.getByRole("combobox", { name: /time limit$/ }).first();
  await limit.selectOption("45");
  await t.settle(300);
  const kept = t.probe("kept", "S03.E I04.E", "Continue and Back keep the time, the weekdays and the limit", async () => ({ limit: await limit.inputValue({ timeout: 500 }).catch(() => ""), time: await slider(t).inputValue({ timeout: 500 }).catch(() => ""), weekdays: await toggle.isChecked({ timeout: 500 }).catch(() => false) }), (v) => v.limit === "45" && v.weekdays);
  await t.tap("Continue", { settle: 700 });
  await kept.wrong("on the next step");
  await stepBack(t);
  await kept.now();
});

add("rapid-back", "Back while plans are being worked out", async (t) => {
  await toStep(t, 2);
  const seen = [];
  const right = t.probe("lands", "S04.C I04.C I13.E", "After quick changes and Back in the middle of the calculation, the screen is the one asked for, with its heading and its Continue", async () => ({ title: await title(t), foot: await t.page.locator(".fs-foot button").allInnerTexts() }), (v) => on(2, v.title) && v.foot.some((x) => /Continue/.test(x)));
  for (const n of [75, 50, 90]) {
    await minutes(t, n);
    await t.tap("Continue", { settle: 0 });
    await t.page.waitForTimeout(60);
    seen.push(await title(t));
    if (n === 90) await right.wrong("on step 4, before Back");
    await stepBack(t, 0);
    await t.page.waitForTimeout(120);
  }
  await t.settle(700);
  await right.now();
  // The newest answer must win: 90 minutes, worked out alone, says the same.
  const count = async () => (await t.page.locator(".fs-vol-option").allInnerTexts()).map((x) => x.match(/\d+ of \d+|Fits[^.]*/i)?.[0] ?? x.replace(/\s+/g, " ").slice(0, 60)).join(" | ");
  await t.tap("Continue", { settle: 0 });
  await solved(t);
  await t.settle(1500);
  const raced = await count();
  const alone = {};
  for (const n of [50, 90]) {
    await t.seed(null);
    await toStep(t, 2, { seed: false });
    await minutes(t, n);
    await t.tap("Continue", { settle: 0 });
    await solved(t);
    await t.settle(1500);
    alone[n] = await count();
  }
  let shown = alone[50];
  const newest = t.probe("newest", "S04.E I13.E", "What is shown afterwards belongs to the last time chosen, not to an earlier one", async () => shown, (v) => v === alone[90], { budget: "the same as 90 min worked out alone" });
  await newest.wrong("the answer for 50 min");
  shown = raced;
  await newest.now();
});

add("system-back", "The phone’s own Back in the middle of Setup", async (t) => {
  await toStep(t, 2);
  await minutes(t, 95);
  const held = t.probe("held", "S03.E I04.E", "After the phone’s Back, one step earlier or later, the time that was set is still there", async () => {
    if (!(await t.page.locator("main h1").count())) return { where: "Formline was left", time: "" };
    if (!(await slider(t).count())) for (let i = 0; i < 3 && !(await slider(t).count()); i++) await t.tap("Continue", { settle: 500 }).catch(() => {});
    return { where: "Setup", time: await slider(t).inputValue({ timeout: 500 }).catch(() => "") };
  }, (v) => v.time === "95");
  held.judgeOnly("the first value again", { where: "Setup", time: "60" });
  await t.page.goBack().catch(() => {});
  await t.settle(600);
  if (!t.page.url().startsWith(t.server.url)) {
    // Left altogether. Opening the app again is what a person would do next.
    await t.page.goto(t.server.url);
    await t.settle(800);
  }
  await held.now();
});

add("calculating", "While sets are being worked out", async (t) => {
  // The worker does its work, only the question reaches it later.
  await t.page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    window.__hold = 0;
    Worker.prototype.postMessage = function (...message) {
      if (window.__hold) setTimeout(() => send.apply(this, message), window.__hold);
      else send.apply(this, message);
    };
  });
  await toStep(t, 2);
  await minutes(t, 45);
  await t.tap("Continue", { settle: 0 });
  await solved(t);
  await t.settle(1200);
  const read = async () => ({ cards: (await t.page.locator(".fs-vol-option").allInnerTexts()).map((x) => x.replace(/\s+/g, " ")), spoken: await t.page.locator(".fs-vol-option input").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label"))), busy: await t.page.locator(".fs-volume").getAttribute("aria-busy") });
  const old = await read();
  const proxy = "The app’s own worker, asked 4 s late, because on this machine it answers too fast to be seen";
  const honest = t.probe("no-old-numbers", "I04.E I04.B S04.E", "After the time was changed, no card shows a number of sets until the new one is there, and it is said that they are being worked out", read, (v) => v.cards.length >= 3 && v.cards.every((x) => !/\d+ (of \d+ )?sets/.test(x)) && v.spoken.every((x) => /Calculating/.test(x)) && v.busy === "true", { proxy });
  await honest.wrong("with the numbers for 45 minutes");
  await t.page.evaluate(() => (window.__hold = 4000));
  await stepBack(t);
  await minutes(t, 100);
  await t.tap("Continue", { settle: 700 });
  await honest.now();
  const still = await t.anchors("arrive", "I04.C S04.C", "The cards do not move when the numbers arrive", { first: t.page.locator(".fs-vol-option").nth(0), last: t.page.locator(".fs-vol-option").nth(2), foot: t.page.locator(".fs-foot button").last() });
  const came = t.probe("arrived", "I04.E", "Then the numbers for the new time are there", read, (v) => v.busy !== "true" && v.cards.every((x) => /\d+ (of \d+ )?sets/.test(x)) && v.cards.join() !== old.cards.join(), { proxy });
  await came.wrong("while waiting");
  await came.now({ within: 7000 });
  await still.now();
  await still.prove();
  const building = t.probe("building", "I04.E S04.E", "“Build my plan” says that it is building until the plan is there", async () => ({ button: await t.page.locator(".fs-foot button").last().innerText({ timeout: 500 }).catch(() => ""), busy: await t.page.locator(".fs-foot button").last().getAttribute("aria-busy", { timeout: 500 }).catch(() => null) }), (v) => /Building/.test(v.button) && v.busy === "true", { proxy });
  await building.wrong("before the tap");
  await t.tap("Build my plan", { settle: 400 });
  await building.now();
});

add("worker-blocked", "The planner’s worker cannot start", async (t) => {
  await t.page.addInitScript(() => {
    window.Worker = class {
      constructor() {
        window.__blocked = (window.__blocked ?? 0) + 1;
        throw new Error("Workers are blocked");
      }
    };
  });
  await toStep(t, 3);
  const options = t.probe("estimate", "S04.E I13.E", "Step 4 still shows sets and time for every level", async () => ({ blocked: await t.page.evaluate(() => window.__blocked ?? 0), levels: (await t.page.locator(".fs-vol-option").allInnerTexts()).filter((x) => /\d+ sets/.test(x)).length }), (v) => v.blocked > 0 && v.levels >= 3);
  options.judgeOnly("no numbers", { blocked: 1, levels: 0 });
  await options.now({ within: 15000 });
  const built = t.probe("built", "S04.E S05.E", "“Build my plan” still builds one", async () => t.button("Accept plan").count(), (n) => n === 1);
  await built.wrong("before the tap");
  await t.tap("Build my plan", { settle: 0 });
  await built.now({ within: 20000 });
});

add("volume", "Volume: remedies, no scroll of its own, the same count on review", async (t) => {
  await toStep(t, 3);
  await solved(t);
  await t.settle(800);
  const level = (name) => t.page.locator(".fs-vol-option").filter({ hasText: name }).first();
  await level("High").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await t.settle(300);
  await t.film("no-scroll", "S04.C I13.C", "Choosing High opens the warning without moving the levels or the footer", { high: ".fs-vol-option:nth-of-type(3)", heading: ".fs-vol-option", foot: ".fs-foot button" }, () => t.tap(level("High"), { settle: 0 }), { ms: 1200 });
  const gone = t.probe("remedies", "S04.E I13.E", "Each remedy in the warning ends the shortage, and says what is chosen now", async () => ({ warning: await warning(t).count(), checked: await t.page.locator(".fs-vol-option input:checked").count(), focus: await t.focus() }), (v) => v.warning === 0 && v.checked === 1 && !/^nothing/.test(v.focus));
  await gone.wrong("with the warning open");
  const add_ = warning(t).getByRole("button", { name: /^Add \d+ min/ }).first();
  const label = await add_.innerText();
  await t.tap(add_, { settle: 1500 });
  await gone.now({ within: 5000 });
  const says = async () => (await level("High").innerText()).replace(/\s+/g, " ");
  const sets = +(await says()).match(/(\d+) sets/)?.[1];
  await t.tap("Build my plan", { settle: 0 });
  await t.visible(t.button("Accept plan"), 20000);
  await t.settle(400);
  const match = t.probe("same-count", "S04.E S05.E", "The weekly sets on review are those that step 4 promised", async () => ({ promised: sets, review: [...new Set((await t.page.locator("main").innerText()).match(/\d+(?= sets\s*(\/|a|per)\s*week)/gi) ?? [])].map(Number) }), (v) => v.review.length > 0 && v.review.includes(v.promised));
  match.judgeOnly("another number", { promised: sets, review: [sets - 1] });
  await match.now();
  await t.observe("remedy", "S04.E", "The remedy that was taken", label, { image: false });
});

add("remedies-large", "Every remedy of the warning at large text", async (t) => {
  const audit = async (name) => {
    await warning(t).evaluate((el) => el.scrollIntoView({ block: "start" }));
    await t.settle(300);
    await auditScreen(t, `remedy-${name}`, "S04", { also: ["I13"] });
    const reach = t.probe(`reach-${name}`, "S04.E", "Each remedy can be scrolled fully into view above the footer", () => warning(t).getByRole("button").evaluateAll((all) => all.map((el) => {
      el.scrollIntoView({ block: "center" });
      const b = el.getBoundingClientRect();
      const foot = document.querySelector(".fs-foot").getBoundingClientRect().top;
      const head = document.querySelector(".fs-scroll").getBoundingClientRect().top;
      return { name: el.innerText.trim(), room: Math.round(Math.min(b.top - head, foot - b.bottom)) };
    })), (v) => v.length > 0 && v.every((b) => b.room >= 0));
    await reach.sabotage("a footer over the whole pane", () => t.page.evaluate(() => (document.querySelector(".fs-foot").style.translate = "0 -420px")), () => t.page.evaluate(() => (document.querySelector(".fs-foot").style.translate = "")));
    await reach.now();
  };
  const high = () => t.tap(t.page.locator(".fs-vol-option").filter({ hasText: "High" }), { settle: 1800 });
  await toStep(t, 3);
  await high();
  await t.visible(warning(t));
  await audit("standard-and-minutes");
  await t.tap(warning(t).getByText(/^See all \d+ short muscles/), { settle: 400 }).catch(() => {});
  // Per weekday.
  await toStep(t, 2);
  await t.tap(t.page.getByRole("switch", { name: /Choose weekdays/ }), { settle: 500 });
  await t.page.getByRole("combobox", { name: /time limit$/ }).first().selectOption("45");
  await t.tap("Continue", { settle: 900 });
  await high();
  await t.visible(warning(t));
  await audit("weekdays");
  // Nothing but more days would do.
  await toStep(t, 2);
  await days(t, 2);
  await minutes(t, 45);
  await t.tap("Continue", { settle: 900 });
  await high();
  await t.visible(warning(t));
  await audit("more-days");
  const leads = t.probe("change-days", "S04.C S04.E", "“Change days and time” leads to that step", () => title(t), (v) => on(2, v));
  await leads.wrong("before the tap");
  await t.tap(warning(t).getByRole("button", { name: "Change days and time" }), { settle: 700 });
  await leads.now();
}, { envs: large });

add("adjust", "Review: Adjust and back", async (t) => {
  await toStep(t, 3);
  await solved(t);
  await t.tap("Build my plan", { settle: 0 });
  await t.visible(t.button("Accept plan"), 20000);
  await t.settle(500);
  const gap = t.page.locator(".fs-review-gap");
  const says = t.probe("gap", "S05.E", "Review says what does not fit, above Accept, with Adjust next to it", async () => ({ text: (await gap.count()) ? (await gap.innerText()).replace(/\s+/g, " ").slice(0, 120) : "", above: (await gap.count()) ? (await gap.boundingBox()).y < (await t.button("Accept plan").boundingBox()).y : false }), (v) => /\d+ of \d+ sets fit/.test(v.text) && v.above);
  await says.now();
  const facts = async () => t.page.locator(".fs-session").allInnerTexts();
  const before = JSON.stringify(await facts());
  const there = t.probe("adjust", "S05.C S05.E", "Adjust leads to “Training volume”, with focus on that heading and it in view", () => t.page.evaluate(() => { const el = document.activeElement; const b = el?.getBoundingClientRect(); return { focus: el?.textContent.trim().slice(0, 40), top: Math.round(b?.top ?? -1), high: innerHeight }; }), (v) => /Training volume/.test(v.focus) && v.top >= 0 && v.top < v.high * 0.6);
  await there.wrong("on review");
  await t.tap(gap.getByRole("button", { name: "Adjust" }), { settle: 900 });
  await there.now({ within: 1500 });
  const same = t.probe("unchanged", "S05.E S05.C", "Going on without a change gives the same review", async () => JSON.stringify(await facts()), (v) => v === before && v !== "[]");
  await same.wrong("on step 4");
  await t.tap(t.page.locator(".fs-foot button").last(), { settle: 0 });
  await t.visible(t.button("Accept plan"), 20000);
  await t.settle(400);
  await same.now();
  await t.tap(gap.getByRole("button", { name: "Adjust" }), { settle: 900 });
  await t.tap(t.page.locator(".fs-vol-option").filter({ hasText: "Lean" }), { settle: 900 });
  await t.tap(t.page.locator(".fs-foot button").last(), { settle: 0 });
  await t.visible(t.button("Accept plan"), 20000);
  await t.settle(400);
  await says.wrong("after Lean, where everything fits");
  const fits = t.probe("fixed", "S05.E", "With Lean the gap is gone from review", () => gap.count(), (n) => n === 0);
  fits.judgeOnly("a gap", 1);
  await fits.now();
});

add("review-edit", "Review: edit, back and accept without losing anything", async (t) => {
  await toStep(t, 3);
  await solved(t);
  await t.tap("Build my plan", { settle: 0 });
  await t.visible(t.button("Accept plan"), 20000);
  await t.settle(400);
  const names = () => t.page.locator(".fs-session").allInnerTexts().then((all) => all.map((x) => x.replace(/\s+/g, " ")).join(" | "));
  const before = await names();
  const back = t.probe("back", "S05.C S05.E I04.C", "Edit time, on, and back to the plan gives the same workouts", names, (v) => v === before && v !== "");
  await t.tap(/^Edit time/, { settle: 700 });
  await back.wrong("on the time step");
  await t.tap("Continue", { settle: 900 });
  await t.tap(t.page.locator(".fs-foot button").last(), { settle: 0 });
  await t.visible(t.button("Accept plan"), 20000);
  await t.settle(400);
  await back.now();
  const started = t.probe("accepted", "S05.E S06.E", "Accepting starts exactly this plan, once", async () => { const s = (await t.db())?.state; return { days: s?.plan?.days.length ?? 0, history: s?.history?.length ?? -1 }; }, (v) => v.days === 4 && v.history === 0);
  await started.wrong("before accepting");
  const at = await t.button("Accept plan").boundingBox();
  await t.page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await t.page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await t.settle(1200);
  await started.now({ within: 3000 });
  const through = t.probe("double-tap", "S05.D I01.D I02.E", "The second tap of a double tap on Accept does nothing on the screen that follows", () => t.page.evaluate(() => location.hash), (v) => v === "#/today", { budget: "Today stays open" });
  through.judgeOnly("another tab", "#/plan");
  await through.now();
});

add("returning", "Returning user: starting weights", async (t) => {
  await t.seed("month", { route: "#/plan" });
  await t.tap("New plan");
  await t.tap(t.sheet().getByRole("button", { name: "Build a new plan" }), { settle: 800 });
  const group = t.page.getByRole("radiogroup", { name: "Starting weights" });
  await t.visible(group);
  await group.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const said = t.probe("choice", "S01.E", "Starting weights can come from past lifts, and the choice holds after going on and back", () => group.locator("input:checked").evaluate((el) => el.closest("label").innerText.trim(), null, { timeout: 500 }).catch(() => "not on this step"), (v) => /Use past lifts/.test(v));
  await t.tap(group.getByRole("radio", { name: "Choose myself" }));
  await said.wrong("with “Choose myself”");
  const still = await t.anchors("still", "S01.C", "Changing it moves nothing", { group, goal: t.page.locator("main h1") });
  await t.tap(group.getByRole("radio", { name: "Use past lifts" }));
  await still.now();
  await still.prove();
  await t.tap("Continue", { settle: 600 });
  await stepBack(t);
  await said.now();
  for (let i = 0; i < 3; i++) await t.tap("Continue", { settle: 500 });
  await solved(t);
  await t.tap("Build my plan", { settle: 0 });
  await t.visible(t.button("Accept plan"), 20000);
  const saved = t.probe("weights", "S05.E S06.E", "The new plan opens with past weights on lifts that were trained, and the history stays", async () => { const s = (await t.db())?.state; return { history: s.history.length, block: s.plan.id ?? s.plan.createdAt ?? "", kg: (await t.region("Targets").innerText({ timeout: 500 }).catch(() => "")).match(/\d+(\.\d+)? kg/g)?.length ?? 0 }; }, (v) => v.history > 0 && v.kg > 0);
  await saved.wrong("on review, before accepting");
  await t.tap("Accept plan", { settle: 1200 });
  await saved.now({ within: 3000 });
});

add("equipment", "Equipment: off and on, stations, exercises to avoid", async (t) => {
  await toStep(t, 3);
  const box = t.page.getByRole("checkbox", { name: /^Barbell/ }).first();
  const was = await box.isChecked();
  const on_ = t.probe("toggle", "S04.E I14.E", "One tap on the row turns equipment off, one more turns it on", () => box.isChecked(), (v) => v === was);
  const still = await t.anchors("still", "S04.C I14.C", "The rows stay in place", { row: box, foot: t.page.locator(".fs-foot button").last() });
  await t.tap(box, { settle: 900 });
  await on_.wrong("after one tap");
  await still.now();
  await still.prove();
  await t.tap(box, { settle: 900 });
  await on_.now();
  const opener = t.button(/^Exercises to avoid/);
  await t.tap(opener);
  const field = t.sheet().getByRole("searchbox").or(t.sheet().getByRole("textbox")).first();
  const none = t.probe("no-results", "S04.E I16.E", "A search without results says so, and clearing it brings the list back", async () => ({ text: (await t.sheet().innerText()).replace(/\s+/g, " ").match(/no (exercises|results|match)[^.]*/i)?.[0] ?? "", rows: await t.sheet().locator("input[type=checkbox], li").count() }), (v) => v.text !== "");
  await none.wrong("before typing");
  await t.tap(field);
  await field.fill("zzzz");
  await t.settle(300);
  await none.now();
  await field.fill("");
  await t.settle(300);
  const all = t.probe("cleared", "S04.E I16.E", "Clearing brings every row back", () => t.sheet().locator("input[type=checkbox]").count(), (n) => n > 10);
  all.judgeOnly("an empty list", 0);
  await all.now();
  const focus = t.probe("focus-back", "S04.E I05.E", "Closing gives focus back to the row that opened it", () => t.focus(), (v) => /Exercises to avoid/.test(v));
  await focus.wrong("inside the sheet");
  await t.back();
  await focus.now();
});
export default cases;
