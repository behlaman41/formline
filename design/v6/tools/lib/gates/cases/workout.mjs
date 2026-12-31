// The live workout: logging, undo, rest, discomfort, one-sided work, finishing.
import { sleep } from "../kit.mjs";

const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `workout-${id}`, owner: "workout", title, run, ...more });
const box = (t, name) => t.page.getByRole("textbox", { name });
const weight = (t) => box(t, "Weight");
const reps = (t) => box(t, /^(Reps|Reps per side|Reps, one side)$/);
const setRow = (t, n) => t.page.getByRole("list", { name: "Working sets" }).getByRole("button", { name: new RegExp(`^Set ${n}, `) });
const effort = (t, n) => t.page.getByRole("group", { name: "Reps in reserve" }).getByRole("button", { name: n, exact: true });
export const logged = (state) => state?.active?.entries.reduce((n, e) => n + e.sets.filter((s) => s && s !== "skip").length, 0) ?? 0;
const count = async (t) => logged(await t.state());
const start = (t, state = "workoutFresh", more) => t.seed(state, { route: "#/workout", ...more });
const log = async (t, n, { kg, rep, rir } = {}) => {
  if (kg !== undefined) await weight(t).fill(kg);
  if (rep !== undefined) await reps(t).fill(rep);
  if (rir !== undefined && (await effort(t, rir).getAttribute("aria-pressed")) !== "true") await t.tap(effort(t, rir), { settle: 100 });
  await t.tap(new RegExp(`^Log set ${n}\\b`), { settle: 250 });
};
const rest = async (t) => {
  const text = await t.page.getByRole("timer").innerText({ timeout: 1000 }).catch(() => null);
  if (!text) return null;
  const [m, s] = text.split(":");
  return m * 60 + +s;
};
const frozen = async (t, state, more) => {
  await t.page.clock.install({ time: new Date() });
  await start(t, state, more);
};

for (const gap of [0, 80, 180])
  add(`double-log-${gap}`, `Two taps on Log, ${gap} ms apart`, async (t) => {
    await start(t);
    await weight(t).fill("60");
    const one = t.probe("one-set", "I17.E S08.E", `Two taps on Log ${gap} ms apart store one set, also after a reload`, () => count(t), (n) => n === 1);
    await one.wrong("before logging");
    const { x, y } = await middle(t.button(/^Log set 1\b/));
    await t.page.touchscreen.tap(x, y);
    if (gap) await sleep(gap);
    await t.page.touchscreen.tap(x, y);
    await t.settle(400);
    const lift = t.probe("next-ready", "I17.C S08.C", "The second tap touched nothing else: set 2 is open and Log is where it was", async () => {
      const at = await t.button(/^Log set 2\b/).boundingBox({ timeout: 500 }).catch(() => null);
      return at && { moved: Math.round(Math.abs(at.y + at.height / 2 - y)), dialog: await t.sheet().count() };
    }, (v) => v && v.moved <= 1 && v.dialog === 0);
    await lift.now();
    await t.reload();
    await one.now();
    await log(t, 2, { rir: "2" });
    await one.wrong("after a real second set");
    await lift.wrong("after a real second set");
  });
async function middle(loc) {
  const b = await loc.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

add("edit-and-undo", "Log 60 × 7, correct it, undo", async (t) => {
  await start(t);
  const first = async () => (await t.state()).active.entries[0].sets;
  const right = t.probe("logged-as-typed", "S08.E I17.E", "60 × 7 is stored as typed", first, (s) => s[0]?.kg === 60 && s[0]?.reps === 7);
  await right.wrong("before logging");
  const still = await t.anchors("still", "S08.C I17.C", "Name, Log and Finish stay where they are through log, correction and Undo", { log: t.page.locator(".wk-log-btn, .wk-editor button[type=submit]"), name: t.page.locator(".wk-name"), finish: t.page.locator(".wk-finish") });
  await log(t, 1, { kg: "60", rep: "7", rir: "2" });
  await right.now();
  await t.tap(setRow(t, 1));
  const fixed = t.probe("corrected-once", "S08.E I17.E", "Correcting set 1 to 60 × 6 changes that set and adds none", first, (s) => s[0]?.reps === 6 && s.filter(Boolean).length === 1);
  await fixed.wrong("before correcting");
  await reps(t).fill("6");
  await t.tap(t.page.locator(".wk-editor button[type=submit]"));
  await fixed.now();
  await still.prove();
  await still.now();
  const undone = t.probe("undo-correction", "I17.E S08.E", "Undo brings back 60 × 7", first, (s) => s[0]?.reps === 7);
  await undone.wrong("before Undo");
  await t.tap(/^Undo/);
  await undone.now();
});

add("draft", "What is typed survives leaving and a reload", async (t) => {
  await start(t);
  await weight(t).fill("77.5");
  const kept = t.probe("draft-kept", "S08.E S07.E I16.E", "77.5 typed but not logged is still there after going to Today, back, and a reload", async () => weight(t).inputValue({ timeout: 800 }).catch(() => "no field"), (v) => v === "77.5");
  await t.tap("Today, workout stays open");
  await kept.wrong("on Today, where there is no field");
  await t.tap("Resume workout");
  await t.reload();
  await kept.now();
  const none = t.probe("resume-adds-nothing", "S07.E", "Leaving and resuming logs nothing", () => count(t), (n) => n === 0);
  await none.now();
  await log(t, 1, { rir: "2" });
  await none.wrong("after a real set");
});

add("invalid", "An impossible number", async (t) => {
  await start(t);
  await weight(t).fill("9999");
  const said = t.probe("refused", "I16.E S08.E", "9999 kg is refused, said beside the field and not logged", async () => ({ alert: await t.page.getByRole("alert").count(), logged: await count(t), field: await weight(t).getAttribute("aria-invalid") }), (v) => v.alert > 0 && v.logged === 0);
  await said.wrong("before pressing Log");
  const still = await t.anchors("still", "I16.C S08.C", "The error moves neither the fields nor Log", { log: t.page.locator(".wk-log-btn"), field: t.page.locator(".wk-step-value") });
  await t.tap(/^Log set 1/);
  await said.now();
  await still.prove();
  await still.now();
});

add("undo-rest", "Undo gives back the running rest", async (t) => {
  await frozen(t);
  await log(t, 1, { kg: "60", rir: "2" });
  const whole = await rest(t);
  await t.page.clock.runFor(50_000);
  await log(t, 2, { rir: "2" });
  const back = t.probe("rest-back", "I17.E I18.E S09.E", "Undo of set 2 returns the rest that was running since set 1, not a new one", () => rest(t), (left) => left !== null && left <= whole - 48 && left >= whole - 62, { budget: `about ${whole - 50} s left of ${whole}` });
  await back.wrong("before Undo, with the new rest");
  await t.tap(/^Undo set 2/);
  await back.now();
});

add("rest-clock", "Rest through a locked phone and a reload", async (t) => {
  await frozen(t);
  const look = (state) => t.page.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
  await log(t, 1, { kg: "60", rir: "2" });
  const whole = await rest(t);
  const ends = t.probe("rest-true", "I18.E S09.E", "After 60 s behind a locked screen the clock is right within a second or two of test steps", () => rest(t), (left) => left !== null && Math.abs(left - (whole - 60)) <= 3, { budget: "60 s gone, ± 3 s", proxy: "The page is told it is hidden and its clock jumps. A real phone may also stop the app" });
  await ends.wrong("before locking");
  const still = await t.anchors("still", "I18.C S09.C", "Log and the fields do not move when rest ends", { log: t.page.locator(".wk-log-btn"), field: t.page.locator(".wk-step-value") });
  await look("hidden");
  await t.page.clock.fastForward(60_000);
  await look("visible");
  await t.settle(200);
  await ends.now();
  const reload = t.probe("rest-reload", "I18.E S09.E", "A reload keeps the end of the rest", () => rest(t), (left) => left !== null && left <= whole - 59 && left > whole - 80);
  await reload.judgeOnly("a rest that starts again", whole);
  await t.reload();
  await reload.now();
  await look("hidden");
  await t.page.clock.fastForward(whole * 1000);
  await look("visible");
  const over = t.probe("rest-over", "I18.E S09.E", "“Rest done” is said, the timer is gone", async () => ({ done: await t.page.getByText("Rest done").count(), timer: await t.page.getByRole("timer").count() }), (v) => v.done > 0 && v.timer === 0);
  await over.judgeOnly("still counting", { done: 0, timer: 1 });
  await over.now({ within: 1500 });
  await still.prove();
  await still.now();
});

add("rest-adjust", "±15 and skip", async (t) => {
  await frozen(t, "workoutResting", { restRemainingMs: 100_000 });
  const before = await rest(t);
  const more = t.probe("plus-15", "I18.E S09.E", "+15 twice and −15 once adds 15 s", () => rest(t), (left) => Math.abs(left - before - 15) <= 2, { budget: "+15 s, ± 2 s" });
  await more.wrong("before pressing");
  const still = await t.anchors("still", "I18.C S09.C", "The rest controls, Log and the fields do not move", { log: t.page.locator(".wk-log-btn"), plus: t.page.getByRole("button", { name: /Extend rest/ }), field: t.page.locator(".wk-step-value") });
  for (const name of [/Extend rest/, /Extend rest/, /Shorten rest/]) await t.tap(name, { settle: 120 });
  await more.now();
  await still.prove();
  await still.now();
  const gone = t.probe("skip", "I18.E S09.E", "Skip ends the rest and logs nothing", async () => ({ timer: await t.page.getByRole("timer").count(), logged: await count(t) }), (v) => v.timer === 0 && v.logged === 1);
  await gone.wrong("before Skip");
  await t.tap("Skip");
  await gone.now({ within: 800 });
});

add("failed-write", "A set that cannot be written", async (t) => {
  await start(t);
  await log(t, 1, { kg: "60", rir: "2" });
  await t.stored();
  await t.page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    window.__puts = 0;
    IDBObjectStore.prototype.put = function () { throw new DOMException("The disk is full", "QuotaExceededError"); };
    window.__mend = () => (IDBObjectStore.prototype.put = function (...a) { window.__puts++; return put.apply(this, a); });
  });
  const said = t.probe("said", "I24.E I19.E S08.E S26.E", "A failed save is said, with a way to try again, and the workout goes on", async () => ({
    retry: await t.page.getByRole("alert").getByRole("button", { name: /try again|retry/i }).count(),
    shown: (await setRow(t, 2).getAttribute("aria-label")) ?? "",
    next: await t.button(/^Log set 3/).count(),
  }), (v) => v.retry === 1 && /logged/.test(v.shown) && v.next === 1);
  await said.wrong("before the failure");
  await log(t, 2, { kg: "62.5", rir: "1" });
  await said.now({ within: 3000 });
  const free = t.probe("not-covered", "I19.C I19.E", "The warning does not cover Log", () => covers(t, ".wk-log-btn"), (v) => v === "free");
  await free.sabotage("a bar laid over Log", () => t.page.evaluate(() => {
    const b = document.querySelector(".wk-log-btn").getBoundingClientRect();
    const d = document.createElement("div");
    d.id = "gate-bar";
    d.style.cssText = `position:fixed;z-index:9999;left:0;right:0;top:${b.top}px;height:${b.height}px`;
    document.body.append(d);
  }), () => t.page.evaluate(() => document.getElementById("gate-bar").remove()));
  await free.now();
  const db = async () => ({ sets: logged((await t.db()).state), puts: await t.page.evaluate(() => window.__puts ?? 0) });
  const once = t.probe("written-once", "I24.E I17.E S26.E", "Trying again writes the set, once, and it is there after a reload", db, (v) => v.sets === 2);
  await once.wrong("while the disk is full");
  await t.page.evaluate(() => window.__mend());
  await t.tap(t.page.getByRole("alert").getByRole("button", { name: /try again|retry/i }));
  await t.reload();
  await once.now();
});
export const covers = (t, css) =>
  t.page.evaluate((css) => {
    const el = document.querySelector(css);
    if (!el) return "missing";
    const b = el.getBoundingClientRect();
    for (const fx of [0.05, 0.5, 0.95])
      for (const fy of [0.15, 0.5, 0.85]) {
        const hit = document.elementFromPoint(b.x + b.width * fx, b.y + b.height * fy);
        if (!hit || !el.contains(hit)) return `covered by ${hit?.className || hit?.tagName}`;
      }
    return "free";
  }, css);

add("discomfort", "Discomfort at 60 kg × 3", async (t) => {
  await start(t);
  await log(t, 1, { kg: "60", rep: "3" });
  const asked = t.sheet("What ended set 1?");
  await t.visible(asked);
  const limit = t.probe("limit-next-set", "S09.E I17.E", "After discomfort at 60 kg × 3 the target, the fields, set 2 and Log all say 60 kg × 3, and a note says why (the small phone’s note leaves the number to the target above it)", async () => ({
    note: (await t.page.getByRole("note").innerText({ timeout: 500 }).catch(() => "")).slice(0, 90),
    target: await t.page.getByRole("button", { name: /^Limit 60 kg × 3/ }).count(),
    kg: await weight(t).inputValue({ timeout: 500 }).catch(() => ""),
    reps: await reps(t).inputValue({ timeout: 500 }).catch(() => ""),
    set2: (await setRow(t, 2).getAttribute("aria-label", { timeout: 500 }).catch(() => "")) ?? "",
  }), (v) => /discomfort on\s+set 1/.test(v.note) && v.target === 1 && v.kg === "60" && v.reps === "3" && /60 kg × 3/.test(v.set2));
  await limit.wrong("before saying it was discomfort");
  await t.tap(asked.getByRole("button", { name: "Discomfort" }), { settle: 250 });
  await t.tap(asked.getByRole("button", { name: /^(Continue|Done|Keep)/ }), { settle: 500 });
  await limit.now({ within: 800 });
  if (await t.page.getByRole("timer").count()) await t.tap("Skip");
  const seen = t.probe("caution-in-view", "S09.C S09.E", "Limit, note, set 2 and Log are all in view together", () =>
    t.page.evaluate(() => {
      const inView = (el) => { if (!el) return "missing"; const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return b.top >= 0 && b.bottom <= innerHeight && hit && (el.contains(hit) || hit.contains(el)) ? "seen" : "hidden"; };
      return { limit: inView(document.querySelector(".wk-target")), note: inView(document.querySelector("[role=note]")), set2: inView(document.querySelectorAll(".wk-log-row")[1]), log: inView(document.querySelector(".wk-log-btn")) };
    }), (v) => Object.values(v).every((x) => x === "seen"));
  await seen.sabotage("the note pushed out of the window", () => t.page.evaluate(() => (document.querySelector("[role=note]").style.translate = "0 900px")), () => t.page.evaluate(() => (document.querySelector("[role=note]").style.translate = "")));
  await seen.now();
  const over = t.probe("over-limit-said", "S09.E", "Going past the limit is possible and said", () => t.page.getByText("Over your limit").count(), (n) => n > 0);
  await over.wrong("at the limit");
  await t.tap(/^Increase reps/, { settle: 150 });
  await over.now();
  await t.tap(/^Decrease reps/, { settle: 150 });
  const kept = t.probe("limit-reload", "S09.E", "The limit is still there after a reload", () => t.page.getByRole("button", { name: /^Limit 60 kg × 3/ }).count(), (n) => n === 1);
  kept.judgeOnly("a build that forgot it", 0);
  await t.reload();
  await kept.now();
});

add("one-arm", "A real one-arm row", async (t) => {
  await start(t, "workoutUnequal");
  await t.tap(/^Next · /, { settle: 600 });
  const name = t.probe("really-one-arm", "S09.E", "The open lift is a one-arm row the app itself put into the plan", async () => (await t.page.locator(".wk-name").innerText()).trim(), (v) => /one-arm|single|dumbbell row/i.test(v));
  name.judgeOnly("the old fixture", "Barbell Bench Press");
  await name.now();
  const sides = () => t.page.getByRole("textbox", { name: /^(Left|Right) reps$/ }).evaluateAll((all) => all.map((el) => el.value));
  const open = t.probe("sides-open", "S09.E", "Unequal opens a field for each side", sides, (v) => v.length === 2);
  await open.wrong("before choosing Unequal");
  await weight(t).fill("22.5");
  await reps(t).fill("10");
  await t.tap(/^Unequal/);
  await open.now();
  const typed = t.probe("left-only", "S09.E I09.E", "One less on the left leaves the right side alone", sides, (v) => +v[0] === +v[1] - 1);
  await typed.wrong("before pressing minus on the left");
  const still = await t.anchors("still", "S09.C I09.C", "Neither side’s field moves while stepping", { left: box(t, "Left reps"), right: box(t, "Right reps") });
  await t.tap(/^Decrease left reps/, { settle: 150 });
  await typed.now();
  await still.prove();
  await still.now();
  const stored = t.probe("sides-stored", "S09.E", "Left 9, right 10 is stored for the set", async () => (await t.state()).active.entries[1].sets[0], (s) => s?.sides?.left === 9 && s?.sides?.right === 10);
  await stored.wrong("before logging");
  if (await effort(t, "2").count()) await t.tap(effort(t, "2"), { settle: 100 });
  await t.tap(/^Log set 1/);
  await stored.now({ within: 1000 });
});

add("steppers", "Ten taps, 9 → 10, fractions, ends", async (t) => {
  await start(t);
  await weight(t).fill("5");
  await reps(t).fill("9");
  const values = async () => [await weight(t).inputValue(), await reps(t).inputValue()].join(" × ");
  await t.film("wells-9-10", "I09.C S08.C", "From 9 to 10 no field, key or label moves in any frame", { field: ".wk-step-value", log: ".wk-log-btn", keys: ".wk-step-keys" }, () => t.tap(/^Increase reps/, { settle: 0 }), { ms: 400 });
  const ten = t.probe("ten-taps", "I09.E I09.D S08.E", "Ten quick taps add exactly ten", values, (v) => v === "5 × 20");
  await ten.wrong("before the ten taps");
  const at = await middle(t.button(/^Increase reps/));
  for (let i = 0; i < 10; i++) await t.page.touchscreen.tap(at.x, at.y);
  await t.settle(200);
  await ten.now();
  const half = t.probe("fractions", "I09.E", "One step down from 5 kg is 2.5 kg, then 0, and never below", values, (v) => v.startsWith("0 ×"));
  await half.wrong("at 5 kg");
  for (let i = 0; i < 4; i++) if (!(await t.button(/^Decrease weight/).isDisabled())) await t.tap(/^Decrease weight/, { settle: 60 });
  await half.now();
});

add("rir", "Quick changes of reps in reserve", async (t) => {
  await start(t);
  const chosen = () => t.page.getByRole("group", { name: "Reps in reserve" }).locator("[aria-pressed=true]").allInnerTexts();
  const last = t.probe("last-wins", "I11.E I11.D S08.E", "0, 1, 2, 3 tapped in a row leaves 3 alone chosen", chosen, (v) => v.length === 1 && v[0].trim() === "3");
  await last.wrong("before tapping");
  for (const n of ["0", "1", "2", "3"]) {
    const p = await middle(effort(t, n));
    await t.page.touchscreen.tap(p.x, p.y);
  }
  await t.settle(300);
  await last.now();
  const clear = t.probe("clears", "I11.E", "Tapping the chosen answer again clears it", chosen, (v) => v.length === 0);
  await clear.wrong("while 3 is chosen");
  await t.tap(effort(t, "3"));
  await clear.now();
  await t.film("plate", "I11.C", "Moving the plate moves no label", { first: "[role=group][aria-label*=reserve] button:nth-of-type(1)", last: "[role=group][aria-label*=reserve] button:nth-of-type(4)", log: ".wk-log-btn" }, () => t.tap(effort(t, "1"), { settle: 0 }), { ms: 450 });
});

add("finish-once", "Finishing happens once and stays finished", async (t) => {
  await t.today("workoutLogging");
  await t.tap("Resume workout", { settle: 600 });
  await weight(t).fill("77.5");
  const sheet = t.sheet(/Finish early/);
  const open = t.probe("ways-out", "S10.E I23.E I06.E", "Escape, Back and “Keep training” all leave the workout as it was, with focus back on Finish", async () => out, (v) => v.length === 3 && v.every((x) => x === "77.5 Finish 1"));
  const out = [];
  open.judgeOnly("a way out that lost the draft", ["77.5 Finish 1", " Finish 1", "77.5 Finish 1"]);
  const still = await t.anchors("still", "S10.C I23.C", "After each way out nothing on the workout has moved", { log: t.page.locator(".wk-log-btn"), name: t.page.locator(".wk-name") });
  for (const way of ["Escape", "Back", "Keep"]) {
    await t.tap(t.page.locator(".wk-finish"));
    await t.visible(sheet);
    if (way === "Escape") await t.page.keyboard.press("Escape");
    else if (way === "Back") await t.page.goBack();
    else await t.tap(sheet.getByRole("button", { name: /^Keep training/ }));
    await t.settle(450);
    out.push(`${await weight(t).inputValue()} ${(await t.focus()).includes("Finish") ? "Finish" : "elsewhere"} ${await count(t)}`);
  }
  await open.now();
  await still.prove();
  await still.now();
  const before = (await t.state()).history.length;
  const once = t.probe("once", "S10.E I23.E S11.E", "Two taps on Finish add exactly one workout to History, and nothing brings the old one back: not Back, not Forward, not a reload", async () => { const s = await t.state(); return { added: s.history.length - before, active: Boolean(s.active), live: await t.page.locator("main.workout").count() }; }, (v) => v.added === 1 && !v.active && v.live === 0);
  await once.wrong("before finishing");
  await t.tap(t.page.locator(".wk-finish"));
  const save = t.probe("later-is-offered", "S10.E I23.E", "Every way to end is there on entry, without scrolling", () => sheet.getByRole("button").evaluateAll((all) => all.filter((b) => { const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return hit && b.contains(hit); }).map((b) => b.innerText.trim()).filter(Boolean)), (v) => v.some((x) => /Keep training/.test(x)) && v.some((x) => /^Finish and skip/.test(x)) && v.some((x) => /later/i.test(x)));
  await save.sabotage("the choices pushed below the window", () => sheet.locator(".ui-panel").evaluate((el) => (el.style.translate = "0 420px")), () => sheet.locator(".ui-panel").evaluate((el) => (el.style.translate = "")));
  await save.now();
  const p = await middle(sheet.getByRole("button", { name: /^Finish and skip/ }));
  await t.page.touchscreen.tap(p.x, p.y);
  await t.page.touchscreen.tap(p.x, p.y);
  await t.settle(700);
  await t.back();
  await t.page.evaluate(() => history.forward());
  await t.settle(400);
  await t.reload();
  await once.now();
});

add("save-for-later", "Save for later", async (t) => {
  await start(t, "workoutLogging");
  await t.tap(t.page.locator(".wk-finish"));
  const kept = t.probe("kept-open", "I23.E S10.E S07.E", "Save for later ends nothing: Today offers Resume with the same sets", async () => ({ resume: await t.button("Resume workout").count(), logged: await count(t) }), (v) => v.resume === 1 && v.logged === 1);
  await kept.wrong("with the question open");
  await t.tap(t.sheet().getByRole("button", { name: /later/i }));
  await kept.now({ within: 1000 });
});

add("already-skipped", "All sets done or skipped", async (t) => {
  await start(t, "workoutComplete");
  await t.tap(/^Finish/);
  const words = t.probe("says-done", "S10.E", "With nothing left, the question does not talk of skipping", async () => (await t.sheet().innerText({ timeout: 800 }).catch(() => "")).replace(/\s+/g, " "), (v) => /Finish workout\?/.test(v) && !/skip/i.test(v.replace(/Skipped sets/, "")));
  words.judgeOnly("the words for unfinished sets", "Finish early? Finish and skip 3 sets");
  await words.now();
});

add("swap-today", "This workout, restore, every workout", async (t) => {
  await start(t);
  const planned = async () => (await t.state()).plan.days[0].slots[0].exerciseId;
  const open = async () => (await t.state()).active.entries[0].slot.exerciseId;
  const [plan0, open0] = [await planned(), await open()];
  const go = async (scope) => {
    await t.tap("Set options");
    await t.tap(/^Swap exercise/, { settle: 600 });
    if (scope) await t.tap(t.sheet().getByRole("radio", { name: scope }), { settle: 250 });
  };
  const both = async () => ({ plan: (await planned()) === plan0 ? "same" : "changed", open: (await open()) === open0 ? "same" : "changed", excluded: (await t.state()).plan.profile.excluded.length });
  await go("Every workout");
  const words = t.probe("scope-said", "S12.E I22.E", "Changing the scope changes the sentence about what happens", async () => (await t.sheet().locator(".swap-scope p").first().innerText()).trim(), (v) => /plan stays the same/i.test(v));
  await words.wrong("with “Every workout” chosen");
  const still = await t.anchors("scope-still", "S12.C I22.C", "Switching the scope twice leaves its choices in place", { scope: t.sheet().getByRole("radiogroup") });
  await t.tap(t.sheet().getByRole("radio", { name: "This workout" }), { settle: 300 });
  await words.now();
  await still.prove();
  await still.now();
  const today = t.probe("today-only", "S12.E I22.E", "“This workout” changes the open workout, not the plan, and excludes nothing", both, (v) => v.open === "changed" && v.plan === "same" && v.excluded === 0);
  await today.wrong("before choosing");
  await t.tap(t.sheet().getByRole("button", { name: /^Use / }));
  await today.now({ within: 1200 });
  await go();
  const restored = t.probe("restored", "S12.E I22.E", "Restore brings the planned lift back", both, (v) => v.open === "same" && v.plan === "same");
  await restored.wrong("while swapped");
  await t.tap(t.sheet().getByRole("button", { name: /^Restore / }));
  await restored.now({ within: 1200 });
  await go("Every workout");
  const lasting = t.probe("lasting", "S12.E I22.E", "“Every workout” changes both", both, (v) => v.open === "changed" && v.plan === "changed");
  await lasting.wrong("before choosing");
  await t.tap(t.sheet().getByRole("button", { name: /^Use / }));
  await lasting.now({ within: 1200 });
  const undone = t.probe("undone", "S12.E I22.E I19.E", "Undo takes both back", both, (v) => v.open === "same" && v.plan === "same" && v.excluded === 0);
  await undone.wrong("before Undo");
  await t.tap(/^Undo/);
  await undone.now({ within: 1200 });
});

export default cases;
