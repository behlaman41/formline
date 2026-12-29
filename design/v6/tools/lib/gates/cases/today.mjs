// Today: offers, discard and Undo, deload, previews, swaps, long days.
const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `today-${id}`, owner: "today", title, run, ...more });
const rows = (t) => t.page.locator("main .td-lineup summary, main details.fl-target > summary");

add("optional-reps", "Optional reps on Today and in the workout", async (t) => {
  // Said once, inside an opened lift, and not on every closed row.
  const tip = /even if you try\s+\d+|or \d+ on set\s\d|optional/gi;
  const read = async () => ({ closed: (await rows(t).allInnerTexts()).join(" ").match(tip)?.length ?? 0, all: (await t.region("Targets").innerText()).match(tip)?.length ?? 0 });
  const said = t.probe("said", "S06.E S08.E", "An optional rep is explained once, in the opened lift it is for, and the closed rows stay plain", read, (v) => v.closed === 0 && v.all === 1);
  await t.seed("fresh");
  await t.tap(rows(t).first(), { settle: 500 });
  await said.wrong("a first week, which has none");
  await t.seed("month");
  await said.wrong("before a lift is opened");
  await t.tap(rows(t).first(), { settle: 500 });
  await said.now();
  await t.tap(/^Start /, { settle: 700 });
  const there = t.probe("in-workout", "S08.E", "The workout shows the same optional rep on that set", async () => (await t.page.getByRole("list", { name: "Working sets" }).innerText()).match(/.{0,8}optional/i)?.[0] ?? "nothing", (v) => v !== "nothing");
  there.judgeOnly("a list without it", "nothing");
  await there.now();
});

add("offers", "Offers: pending, answered, undone", async (t) => {
  await t.seed("offers");
  const sets = async () => { const s = await t.state(); return JSON.stringify(s.plan.days.map((d) => d.slots.map((x) => x.sets))); };
  const before = await sets();
  const offer = t.page.locator(".td-offer").first();
  await t.visible(offer);
  const waits = t.probe("waits", "S06.E", "An offer changes nothing until it is answered, also after a reload", async () => (await sets()) === before, (same) => same);
  await t.reload();
  await waits.now();
  await offer.scrollIntoViewIfNeeded();
  await t.settle(200);
  const second = t.page.locator(".td-offer").nth(1);
  const targets = { title: offer.locator("h3") };
  if (await second.count()) targets.next = second.locator("h3");
  const still = await t.anchors("still", "S06.C I19.C", "Answering an offer moves neither it nor the next one", targets);
  const answered = t.probe("answered", "S06.E I19.E", "The answer is said where the question was, with Undo", async () => ({ buttons: await offer.locator(".td-pair button").count(), undo: await offer.getByRole("button", { name: "Undo" }).count(), changed: (await sets()) !== before }), (v) => v.buttons === 0 && v.undo === 1 && v.changed);
  await answered.wrong("before answering");
  await t.tap(offer.locator(".td-pair button").first());
  await answered.now({ within: 800 });
  await still.now();
  await still.prove();
  await waits.wrong("after accepting");
  const back = t.probe("undone", "S06.E I19.E", "Undo gives back the sets and the question", async () => ({ same: (await sets()) === before, buttons: await offer.locator(".td-pair button").count() }), (v) => v.same && v.buttons === 2);
  await back.wrong("before Undo");
  await t.tap(offer.getByRole("button", { name: "Undo" }));
  await back.now({ within: 800 });
});

add("discard-undo", "Discard, cancel, Undo", async (t) => {
  await t.today("workoutLogging");
  const active = async () => JSON.stringify((await t.state()).active?.entries.map((e) => e.sets) ?? null);
  const before = await active();
  const kept = t.probe("cancel", "S07.E I06.E", "Leaving the question by its button, by Escape and by Back discards nothing", active, (v) => v === before);
  for (const way of ["button", "Escape", "Back"]) {
    await t.tap("Discard workout");
    if (way === "button") await t.tap(t.sheet().getByRole("button", { name: /^(Keep|Cancel)/ }));
    else if (way === "Escape") await t.page.keyboard.press("Escape");
    else await t.page.goBack();
    await t.settle(450);
  }
  await kept.now();
  const still = await t.anchors("still", "S07.C I19.C", "After discard and Undo the lifts are where they were", { row: rows(t).first() });
  await t.tap("Discard workout");
  await t.tap(t.sheet().getByRole("button", { name: "Discard workout" }), { settle: 600 });
  await kept.wrong("after really discarding");
  const undo = t.probe("undone", "S07.E I19.E", "Undo gives the whole workout back", active, (v) => v === before);
  await undo.wrong("before Undo");
  await t.tap("Undo");
  await undo.now({ within: 1000 });
  await t.settle(400);
  await still.now();
  await still.prove();
});

add("deload", "Skip the deload and undo it", async (t) => {
  await t.seed("month");
  const skip = async () => Boolean((await t.state()).skipDeload);
  const opener = t.page.locator("[data-deload]").or(t.page.getByRole("button", { name: /Deload/ })).first();
  const looked = t.probe("looking", "S07.E I05.E", "Opening and closing Deload timing changes nothing and gives focus back", async () => ({ skip: await skip(), focus: /Deload/.test(await t.focus()) }), (v) => !v.skip && v.focus);
  await looked.wrong("before, with focus elsewhere");
  await t.tap(opener);
  await t.tap(t.sheet().getByRole("button", { name: "Close" }));
  await looked.now();
  const done = t.probe("skipped", "S07.E", "“Skip the deload” does so and says so", async () => ({ skip: await skip(), words: /no lighter week|no deload|skipped|Week 4 of 4/i.test(await t.page.locator("main").innerText()) }), (v) => v.skip && v.words);
  await done.wrong("before");
  await t.tap(opener);
  await t.tap(t.sheet().getByRole("button", { name: /^Skip the deload/ }), { settle: 700 });
  await done.now();
  const undo = t.probe("undone", "S07.E I19.E", "Undo brings the deload back", skip, (v) => !v);
  await undo.wrong("before Undo");
  await t.tap("Undo");
  await undo.now({ within: 1000 });
});

add("preview-swap", "Swap from the preview of another day", async (t) => {
  await t.seed("month");
  const startName = async () => (await t.page.getByRole("button", { name: /^Start /, includeHidden: true }).first().innerText()).trim();
  const start = await startName();
  // On a small phone the week is one row that opens a list, else it is tiles.
  const list = t.page.getByRole("button", { name: /^Workouts · / });
  const path = [];
  if (await list.count()) {
    await t.tap(list);
    path.push("list");
    await t.tap(t.sheet("Workouts").getByRole("button").filter({ hasText: "Full body B" }));
  } else await t.tap(t.page.locator("button.td-tile").last());
  const preview = t.sheet(/^Preview · /);
  await t.visible(preview);
  path.push("preview");
  const none = t.probe("no-start", "S06.E", "The preview says which workout is really next and offers no Start of its own", async () => ({ text: (await preview.innerText()).match(/\w[\w +]* is next/)?.[0] ?? "", starts: await preview.getByRole("button", { name: /^Start/ }).count() }), (v) => v.text !== "" && v.starts === 0);
  none.judgeOnly("a preview with a Start", { text: "", starts: 1 });
  await none.now();
  const row = preview.locator("details").nth(1);
  await t.tap(row.locator("summary"));
  const swap = row.getByRole("button", { name: /^Swap / });
  await swap.scrollIntoViewIfNeeded();
  await t.settle(200);
  const still = await t.anchors("back-in-place", "S12.C I05.C I06.C", "Swap and Back return to the same row at the same height", { row: swap });
  await t.tap(swap, { settle: 600 });
  path.push("swap");
  const back = t.probe("path", "S12.E I06.E", `The way there is ${path.join(" → ")}, and Back leads to the preview with the row still open`, async () => ({ preview: await preview.count(), open: await row.getAttribute("open", { timeout: 300 }).catch(() => null) }), (v) => v.preview === 1 && v.open !== null);
  await back.wrong("in the swap sheet");
  await t.tap(t.sheet().getByRole("button", { name: "Back" }), { settle: 600 });
  await back.now();
  await still.now();
  await still.prove();
  const plan = async () => JSON.stringify((await t.state()).plan.days.map((d) => d.slots.map((s) => s.exerciseId)));
  const was = await plan();
  const swapped = t.probe("applied", "S12.E I22.E", "A swap chosen there changes the plan, not which workout is next", async () => ({ changed: (await plan()) !== was, start: await startName().catch(() => "") }), (v) => v.changed && v.start === start);
  await swapped.wrong("before choosing");
  await t.tap(swap, { settle: 600 });
  await t.tap(t.sheet().getByRole("button", { name: /^Use / }), { settle: 800 });
  await swapped.now({ within: 800 });
  const undone = t.probe("undone", "S12.E I22.E", "Undo takes it back", async () => (await plan()) === was, (v) => v);
  await undone.wrong("before Undo");
  const inSheet = t.sheet().getByRole("button", { name: "Undo" });
  if (!(await inSheet.count()) && (await t.sheet().count())) await t.tap(t.sheet().getByRole("button", { name: "Close" }));
  await t.tap((await inSheet.count()) ? inSheet : "Undo");
  await undone.now({ within: 1000 });
});

add("eight-lifts", "A day of eight lifts", async (t) => {
  const read = () =>
    t.page.evaluate(() => {
      const all = [...document.querySelectorAll("main .td-lineup summary, main details.fl-target > summary")];
      const start = [...document.querySelectorAll("button")].find((b) => /^Start /.test(b.getAttribute("aria-label") ?? b.innerText));
      const s = start.getBoundingClientRect();
      const pane = document.querySelector(".fl-scroll");
      pane.scrollTop = 1e6;
      const last = all.at(-1).getBoundingClientRect();
      const hit = document.elementFromPoint(last.x + last.width / 2, last.bottom - 4);
      const out = { lifts: all.length, start: s.top >= 0 && s.bottom <= innerHeight, lastFree: Boolean(hit && all.at(-1).contains(hit)), cut: all.filter((a) => [...a.querySelectorAll("strong")].some((n) => n.scrollWidth > n.clientWidth + 1)).length };
      pane.scrollTop = 0;
      return out;
    });
  await t.seed("month");
  const all = t.probe("reachable", "S06.E S06.C", "All eight lifts can be reached, none under the footer, names whole, Start in view on entry", read, (v) => v.lifts === 8 && v.start && v.lastFree && v.cut === 0);
  await all.wrong("a five-lift day");
  await t.seed("eightLifts");
  await all.now();
});

add("rows", "Opening the first and last lift", async (t) => {
  await t.seed("eightLifts");
  const tag = (loc, name) => loc.evaluate((el, name) => el.setAttribute(name, ""), name);
  await tag(rows(t).first(), "data-gate-first");
  await t.film("first", "S06.C I21.C", "The first row stays under the finger while it opens", { row: "[data-gate-first]", tabs: "nav[aria-label=Main]" }, () => t.tap(rows(t).first(), { settle: 0 }));
  await t.tap(rows(t).first());
  await t.page.evaluate(() => (document.querySelector(".fl-scroll").scrollTop = 1e6));
  await t.settle(200);
  const last = rows(t).last();
  await t.film("last-open", "S06.C I21.C", "Opening the last row at the end of the pane moves neither the tab bar nor Start", { tabs: "nav[aria-label=Main]", foot: ".fl-footer" }, () => t.tap(last, { settle: 0 }));
  await t.settle(300);
  const whole = t.probe("last-shown", "I21.E S06.E", "What the last row opened can be reached by scrolling to the end, and pressed", () => last.evaluate((el) => { const d = el.closest("details"); document.querySelector(".fl-scroll").scrollTop = 1e6; const b = d.querySelector("button")?.getBoundingClientRect(); const hit = b && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { open: d.open, swap: Boolean(hit && d.contains(hit)) }; }), (v) => v.open && v.swap);
  await whole.now({ within: 800 });
  await t.tap(last);
  await whole.wrong("closed again");
});

add("block-end", "The end of a block", async (t) => {
  await t.seed("complete");
  const block = async () => { const s = await t.state(); return { id: s.blockId, over: s.blockComplete, pass: s.pass }; };
  const old = await block();
  const same = t.probe("nothing-by-itself", "S07.E", "Opening Today at the end of a block, and a reload, start nothing", block, (v) => v.id === old.id && v.over);
  await t.reload();
  await same.now();
  const next = t.probe("next-block", "S07.E", "“Start next block” starts one at week 1", block, (v) => v.id !== old.id && !v.over && v.pass === 1);
  await next.wrong("before pressing");
  await t.tap(/^Start next block/, { settle: 700 });
  if (await t.sheet().count()) await t.tap(t.sheet().getByRole("button", { name: /Start/ }));
  await next.now({ within: 1000 });
  await same.wrong("after pressing");
});

add("block-panel", "Block complete: what the block came to", async (t) => {
  await t.seed("complete");
  const s = await t.state();
  // Counted here from the stored workouts, not with the app's own function.
  const all = s.history.filter((x) => x.blockId === s.blockId);
  const done = (x) => x.entries.reduce((n, e) => n + e.sets.filter((q) => q && (q.reps ?? 0) > 0).length, 0);
  const want = { workouts: all.length, sets: all.reduce((n, x) => n + done(x), 0), weeks: new Set(all.filter((x) => !x.deload).map((x) => x.pass)).size, deload: all.some((x) => x.deload) };
  const panel = t.page.locator(".td-totals");
  const read = async () => {
    const words = (await panel.innerText({ timeout: 800 }).catch(() => "")).replace(/\s+/g, " ");
    return { words, workouts: Number(words.match(/(\d+) workouts?/)?.[1]), sets: Number(words.match(/(\d+) sets?/)?.[1]), weeks: Number(words.match(/(\d+) weeks?/)?.[1]), deload: /a deload/.test(words), marks: await panel.locator(".td-marks > span").count() };
  };
  const sums = t.probe("sums", "S07.E", "The panel counts this block's weeks, workouts and sets as they are stored, with one mark for each week and one for the deload", read, (v) => v.workouts === want.workouts && v.sets === want.sets && v.weeks === want.weeks && v.deload === want.deload && v.marks === want.weeks + (want.deload ? 1 : 0), { budget: JSON.stringify(want) });
  await sums.sabotage("one workout more", () => t.page.evaluate(() => { const b = document.querySelector(".td-sums b"); b.dataset.was = b.textContent; b.firstChild.data = String(Number(b.textContent) + 1); }), () => t.page.evaluate(() => { const b = document.querySelector(".td-sums b"); b.firstChild.data = b.dataset.was; }));
  await sums.now();
  const fits = t.probe("fits", "S07.C", "Marks and words of the panel stay inside it, and the marks do not touch", () => panel.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const parts = [...el.querySelectorAll(".td-marks > span, p, b")].map((x) => x.getBoundingClientRect());
    const marks = [...el.querySelectorAll(".td-marks > span")].map((x) => x.getBoundingClientRect());
    return { out: parts.filter((b) => b.left < box.left - 0.5 || b.right > box.right + 0.5 || b.bottom > box.bottom + 0.5).length, touch: marks.filter((b, i) => i && b.left < marks[i - 1].right).length, narrowest: Math.round(Math.min(...marks.map((b) => b.width))) };
  }), (v) => v.out === 0 && v.touch === 0);
  await fits.sabotage("a mark pushed out", () => t.page.evaluate(() => (document.querySelector(".td-marks > span:last-child").style.transform = "translateX(80px)")), () => t.page.evaluate(() => document.querySelector(".td-marks > span:last-child").removeAttribute("style")));
  await fits.now();
}, { envs: (e) => e.kind === "plain" || e.kind === "text200" });

add("return-gap", "Back after two weeks", async (t) => {
  await t.seed("month");
  const said = t.probe("said", "S07.E", "After two weeks away Today says so, and starts nothing by itself", async () => ({ words: (await t.page.locator("main").innerText()).match(/[^\n]*(\d+ days|two weeks|2 weeks|a while|Welcome back)[^\n]*/i)?.[0] ?? "", active: Boolean((await t.state()).active) }), (v) => v.words !== "" && !v.active);
  await said.wrong("without a gap");
  await t.seed("returnGap");
  await said.now();
});

add("done-day", "A finished day in the week", async (t) => {
  await t.seed("single");
  const list = t.page.getByRole("button", { name: /^Workouts · / });
  if (await list.count()) await t.tap(list);
  const done = t.page.locator("button.is-done, .td-days button").first();
  const log = t.probe("opens-log", "S06.E S14.E", "The finished day leads to its log", async () => ({ route: await t.page.evaluate(() => location.hash.split("/")[1]), sheet: await t.sheet().count() }), (v) => v.route === "session" && v.sheet === 0);
  await log.wrong("before");
  await t.tap(done, { settle: 700 });
  await log.now();
});

export default cases;
