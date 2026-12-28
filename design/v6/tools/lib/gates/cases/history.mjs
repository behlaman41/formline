// History, past workouts and trends: where Back leads, and what they say.
const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `history-${id}`, owner: "history", title, run, ...more });
const pane = (t) => t.page.locator(".fl-scroll");
const top = (t) => pane(t).evaluate((el) => Math.round(el.scrollTop * 10) / 10);
const item = (t, n) => t.page.locator("[data-item]").nth(n).getByRole("button");
const backLabel = (t) => t.page.locator(".fl-back").innerText({ timeout: 800 }).catch(() => "none");
const hash = (t) => t.page.evaluate(() => location.hash);

add("row-four", "Back to the scrolled row four", async (t) => {
  await t.seed("long", { route: "#/history" });
  const row = item(t, 3);
  await pane(t).evaluate((el) => (el.scrollTop = 170));
  await t.settle(200);
  const was = { top: await top(t), y: (await row.boundingBox()).y };
  const name = (await row.innerText()).split("\n")[0];
  for (const way of ["the app’s Back", "the phone’s Back"]) {
    const read = async () => {
      const box = await row.boundingBox().catch(() => null);
      return { scroll: Math.abs((await top(t)) - was.top), row: box ? Math.round(Math.abs(box.y - was.y) * 10) / 10 : null, focus: await t.focus() };
    };
    const back = t.probe(way.includes("app") ? "app-back" : "phone-back", "S13.C I04.C I04.E", `${way} returns to row four at the same height, with focus on it`, read, (v) => v.scroll <= 1 && v.row !== null && v.row <= 1 && v.focus.includes(name), { budget: "≤ 1 px" });
    await t.tap(row, { settle: 600 });
    await back.wrong("in the workout that was opened");
    if (way.includes("app")) await t.tap(t.page.locator(".fl-back"), { settle: 600 });
    else await t.back();
    await back.now();
  }
});

add("exercises", "Exercises after Back from a trend", async (t) => {
  await t.seed("long", { route: "#/history" });
  const nav = t.page.getByRole("navigation", { name: "History view" });
  const still = await t.anchors("switch-still", "S13.C I11.C", "The switch and the title stand still between the two lists and after Back", { nav, title: t.page.locator("main h1") });
  await t.tap(nav.getByRole("link", { name: "Exercises" }));
  const first = item(t, 0);
  const name = (await first.innerText()).split("\n")[0];
  const back = t.probe("back", "S13.E S15.C I04.E", "Back from a trend leads to Exercises, on the same row", async () => ({ hash: await hash(t), focus: await t.focus(), marked: await nav.locator("[aria-current]").innerText({ timeout: 500 }).catch(() => "") }), (v) => v.hash === "#/exercises" && v.focus.includes(name) && /Exercises/.test(v.marked));
  await t.tap(first, { settle: 600 });
  await back.wrong("in the trend");
  const said = await backLabel(t);
  await t.tap(t.page.locator(".fl-back"), { settle: 600 });
  await back.now();
  await still.now();
  await still.prove();
  await t.observe("label", "S15.E", "What Back is called in a trend that was opened from Exercises", said, { image: false });
});

add("origins", "Back twice, and from an address", async (t) => {
  await t.seed("long", { route: "#/exercises" });
  const path = [];
  const go = async () => path.push(`${(await hash(t)).replace(/[^#/a-z].*/, "…")} (${await backLabel(t)})`);
  await t.tap(item(t, 0), { settle: 600 });
  await go();
  await t.tap(item(t, 0), { settle: 600 });
  await go();
  const there = t.probe("trend", "S14.C I04.C", "A workout opened from a trend goes back to that trend, then to Exercises", async () => ({ now: await hash(t), path: [...path] }), (v) => v.now === "#/exercises" && /Trend/.test(v.path[1]));
  await there.wrong("in the workout");
  await t.tap(t.page.locator(".fl-back"), { settle: 600 });
  await go();
  await there.wrong("in the trend");
  await t.tap(t.page.locator(".fl-back"), { settle: 600 });
  await there.now();
  const link = `#/session/${t.fx.meta.latestSessionId}`;
  await t.seed("month", { route: link });
  const home = t.probe("address", "S14.E I04.E", "A workout opened by its address goes back to History, not out of the app", () => hash(t), (v) => v === "#/history");
  await home.wrong("in the workout");
  await t.tap(t.page.locator(".fl-back"), { settle: 600 });
  await home.now();
});

add("session", "A past workout: partial and skipped", async (t) => {
  await t.seed("summaryPartial", { route: `#/session/${t.fx.meta.partialSessionId}` });
  const state = await t.state();
  const session = state.history.find((s) => s.id === t.fx.meta.partialSessionId);
  const want = session.entries.reduce((n, e) => n + e.sets.filter((s) => s?.reps > 0).length, 0);
  const text = async () => (await t.page.locator("main").innerText()).replace(/\s+/g, " ");
  const says = t.probe("counts", "S14.E", "It says how many sets were logged, and what was not", async () => ({ text: (await text()).match(/\d+ (of \d+ )?sets?( logged)?/i)?.[0] ?? "", missing: /not logged|skipped|not done|no sets/i.test(await text()) }), (v) => v.text.startsWith(String(want)) && v.missing, { budget: `${want} sets` });
  says.judgeOnly("another number", { text: `${want + 1} sets`, missing: true });
  await says.now();
  const tables = t.probe("tables", "S14.E", "Sets stand in tables with headed columns", () => t.page.getByRole("table").evaluateAll((all) => all.map((el) => el.querySelectorAll("th").length)), (v) => v.length > 0 && v.every((n) => n >= 2));
  await tables.sabotage("column heads turned into plain cells", () => t.page.evaluate(() => document.querySelectorAll("main th").forEach((el) => el.replaceWith(Object.assign(document.createElement("td"), { className: "gate-th", textContent: el.textContent })))));
  await t.page.reload();
  await t.settle(600);
  await tables.now();
});

add("summary", "Summary: discomfort first, next workout, Done", async (t) => {
  await t.seed("summaryDiscomfort", { route: `#/summary/${t.fx.meta.discomfortSessionId}` });
  const place = async (rx) => t.page.locator("main").getByText(rx).first().evaluate((el) => Math.round(el.getBoundingClientRect().top + document.querySelector(".fl-scroll, main").scrollTop)).catch(() => null);
  const order = t.probe("order", "S11.E", "Reported discomfort stands above advice and Best sets", async () => ({ discomfort: await place(/discomfort/i), best: await place(/^Best sets/) }), (v) => v.discomfort !== null && (v.best === null || v.discomfort < v.best));
  order.judgeOnly("discomfort at the end", { discomfort: 900, best: 300 });
  await order.now();
  const next = t.probe("next", "S11.E", "It names the workout that comes next, the same as Today does", async () => { const s = await t.state(); const day = s.plan.days.find((d) => d.id === s.nextDayId); return { next: day.name, said: (await t.region("Next workout").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 120) }; }, (v) => v.said.includes(v.next));
  next.judgeOnly("another day", { next: "Lower", said: "Next workout Upper" });
  await next.now();
  const done = t.button("Done");
  const reach = t.probe("done", "S11.E S11.C", "Done is in reach without scrolling", async () => { const b = await done.boundingBox(); return b && { top: Math.round(b.y), bottom: Math.round(b.y + b.height), high: t.env.height }; }, (v) => v && v.bottom <= v.high && v.top > v.high / 2);
  reach.judgeOnly("below the window", { top: 900, bottom: 950, high: t.env.height });
  await reach.now();
  const leaves = t.probe("leaves", "S11.C", "Done leads to Today, and the phone’s Back does not bring the finished workout back to life", async () => ({ hash: await hash(t), log: await t.page.locator(".wk-log-btn").count() }), (v) => v.hash === "#/today" && v.log === 0);
  await leaves.wrong("on the summary");
  await t.tap(done, { settle: 700 });
  await leaves.now();
});

add("summary-full", "Summary: everything done, and the end of a block", async (t) => {
  const open = async (state, pick) => {
    await t.seed(state);
    const s = await t.state();
    const session = pick(s);
    await t.seed(state, { route: `#/summary/${session.id}` });
    return { s, session };
  };
  const sets = (x) => x.entries.reduce((n, e) => n + e.sets.filter((q) => q && (q.reps ?? 0) > 0).length, 0);
  const planned = (x) => x.entries.reduce((n, e) => n + e.sets.length, 0);
  const line = t.page.locator(".fl-facts-line");
  let want = 0;
  const full = t.probe("mark", "S11.E", "A workout with every set logged has the mark and the plain number of sets; one with sets missing has neither", async () => ({ mark: await line.locator(".fl-done-mark").count(), words: (await line.innerText()).replace(/\s+/g, " ") }), (v) => v.mark === 1 && v.words.startsWith(`${want} set`));
  const { session: part } = await open("summaryPartial", (s) => s.history.find((x) => x.id === t.fx.meta.partialSessionId));
  want = sets(part);
  await full.wrong("a workout with sets missing");
  const over = t.probe("block-end", "S11.E", "After the last workout of a block it says the block is complete, and names no next workout", async () => ({ over: await t.region("Block complete").count(), next: await t.region("Next workout").count() }), (v) => v.over === 1 && v.next === 0);
  await over.wrong("in the middle of a block");
  // Compared here from the stored sets: the same best set as in the last workout with this lift.
  const best = (x, id) => x.entries.filter((e) => e.slot.exerciseId === id).flatMap((e) => e.sets.filter((q) => q && (q.reps ?? 0) > 0)).sort((a, b) => b.kg - a.kg || b.reps - a.reps)[0];
  const lifts = (x) => [...new Set(x.entries.map((e) => e.slot.exerciseId))];
  const unchanged = (st, x) => {
    const before = st.history.slice(0, st.history.findIndex((y) => y.id === x.id)).reverse();
    return lifts(x).filter((id) => { const now = best(x, id); const old = before.map((y) => best(y, id)).find(Boolean); return now && old && now.kg === old.kg && now.reps === old.reps; }).length;
  };
  // One with lifts that did not change, else the line below has nothing to say.
  const { s, session } = await open("long", (st) => st.history.findLast((x) => !x.deload && sets(x) === planned(x) && unchanged(st, x) > 0) ?? st.history.findLast((x) => sets(x) === planned(x)));
  want = sets(session);
  await full.now();
  const same = unchanged(s, session);
  const ids = lifts(session);
  const region = t.region("Best sets");
  const said = t.probe("unchanged", "S11.E", "What did not change is said once above Best sets, with the right number, and not on the rows", async () => { const words = (await region.innerText()).replace(/\s+/g, " "); return { said: /Same as last time/.test(words) ? ids.length : Number(words.match(/(\d+) unchanged/)?.[1] ?? 0), rows: (await region.getByRole("listitem").allInnerTexts()).filter((x) => /unchanged|same/i.test(x)).length }; }, (v) => v.said === same && v.rows === 0, { budget: `${same} of ${ids.length}` });
  said.judgeOnly("another number", { said: same + 1, rows: 0 });
  await said.now();
  await open("complete", (st) => st.history.at(-1));
  await over.now();
});

add("trend", "Trend: measure and date agree", async (t) => {
  await t.seed("month", { route: `#/exercise/${t.fx.meta.firstTrendExerciseId}` });
  const plot = t.page.locator(".fl-plot").first();
  await t.visible(plot);
  const measure = t.page.getByRole("radio").or(t.page.getByRole("tab"));
  const still = await t.anchors("still", "S15.C I11.C I08.C", "Changing the measure moves neither the chart nor the title", { plot, title: t.page.locator("main h1") });
  const said = async () => (await t.page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 400);
  const was = await said();
  const agree = t.probe("changes", "S15.E", "Another measure changes the numbers and the mark on the switch", async () => ({ changed: (await said()) !== was, checked: await measure.evaluateAll((all) => all.findIndex((el) => el.checked || el.getAttribute("aria-selected") === "true")) }), (v) => v.changed && v.checked === 1);
  await agree.wrong("before the tap");
  await t.tap(measure.nth(1), { settle: 600 });
  await agree.now();
  await still.now();
  await still.prove();
});

add("trend-keys", "Trend: the chart with keys", async (t) => {
  await t.seed("month", { route: `#/exercise/${t.fx.meta.firstTrendExerciseId}` });
  const plot = t.page.locator(".fl-plot");
  await t.visible(plot);
  await t.settle(300);
  const read = () => t.page.evaluate(() => {
    const plot = document.querySelector(".fl-plot");
    const x = (el) => { const b = el?.getBoundingClientRect(); return b && b.height ? Math.round((b.x + b.width / 2) * 10) / 10 : null; };
    const dot = x(document.querySelector(".fl-selected-dot"));
    const cross = document.querySelector(".fl-cross");
    const points = [...document.querySelectorAll(".fl-plot-points > *")].map(x).filter((v) => v !== null);
    const near = points.reduce((best, p, i) => (Math.abs(p - dot) < Math.abs(points[best] - dot) ? i : best), 0);
    return {
      now: +plot.getAttribute("aria-valuenow"), max: +plot.getAttribute("aria-valuemax"), said: plot.getAttribute("aria-valuetext"),
      value: document.querySelector(".fl-chart-value").innerText.replace(/\s+/g, " ").trim(), date: document.querySelector(".fl-chart-date").innerText.trim(),
      dotOn: near + 1, points: points.length, guide: cross && getComputedStyle(cross).opacity !== "0" ? Math.round(Math.abs(x(cross) - dot)) : "hidden",
      focus: document.activeElement === plot, scroll: document.querySelector(".fl-scroll")?.scrollTop ?? 0,
    };
  });
  // Every part of the chart has to name the same workout.
  const agrees = (v, n) => v.now === n && v.said.startsWith(v.date.replace(" · Deload", "")) && v.said.includes(v.value) && (v.points < v.max || v.dotOn === n) && (v.guide === "hidden" || v.guide <= 1) && v.focus;
  await plot.focus();
  const { max, scroll } = await read();
  if (max < 3) throw new Error("Too few points to step through");
  const steps = [["ArrowLeft", max - 1, "one workout back"], ["Home", 1, "to the first"], ["ArrowLeft", 1, "and stops there"], ["ArrowRight", 2, "one workout on"], ["End", max, "to the last"], ["ArrowRight", max, "and stops there"]];
  for (const [i, [key, want, what]] of steps.entries()) {
    const step = t.probe(`key-${i + 1}-${key}`, "I08.E S15.E", `${key} goes ${what}: number, date, dot, guide and spoken text all name that workout`, read, (v) => agrees(v, want) && v.scroll === scroll, { budget: `workout ${want} of ${max}, page not scrolled`, proxy: "A desktop’s arrow keys. A phone’s screen reader has its own gesture for this" });
    if (want !== (await read()).now) await step.wrong("before the key");
    else step.judgeOnly("one further", { ...(await read()), now: want === 1 ? max : 1 });
    await t.page.keyboard.press(key);
    await t.settle(250);
    await step.now({ image: i < 2 });
  }
  const still = await t.anchors("still", "I08.C S15.C", "Stepping through with keys moves neither the title nor the chart", { plot, title: t.page.locator("main h1") });
  await t.page.keyboard.press("Home");
  await t.settle(300);
  await still.now();
  await still.prove();
  const ring = t.probe("ring", "I08.E S15.E", "The chart shows that the keys go to it", () => plot.evaluate((el) => { const c = getComputedStyle(el); return { outline: c.outlineStyle === "none" ? 0 : parseFloat(c.outlineWidth), shadow: c.boxShadow }; }), (v) => v.outline >= 2 || v.shadow !== "none", { budget: "a ring of 2 px or more" });
  await ring.now();
  await plot.evaluate((el) => el.blur());
  await ring.wrong("without focus");
});
/** A log made from one of the known ones, for one case. */
const made = async (t, from, key, how, change, options) => {
  const state = structuredClone(t.fx.states[from]);
  change(state);
  t.fx.states[key] = state;
  t.fx.how[key] = `“${from}”, ${how}`;
  await t.seed(key, options);
  return state;
};
const ofLift = (state, id) => state.history.flatMap((s) => s.entries.filter((e) => e.slot.exerciseId === id).map((entry) => ({ session: s, entry })));

add("trend-pages", "Trend: Page keys and quick presses", async (t) => {
  await t.seed("long", { route: `#/exercise/${t.fx.meta.firstTrendExerciseId}` });
  const plot = t.page.locator(".fl-plot");
  await t.visible(plot);
  await plot.focus();
  const now = () => plot.getAttribute("aria-valuenow", { timeout: 500 }).then(Number, () => "the chart is gone");
  const max = Number(await plot.getAttribute("aria-valuemax"));
  const two = t.probe("quick", "I08.E", "Two presses right after each other go two workouts back", now, (v) => v === max - 2, { budget: `workout ${max - 2} of ${max}` });
  await two.wrong("before the keys");
  await Promise.all([t.page.keyboard.press("ArrowLeft"), t.page.keyboard.press("ArrowLeft")]);
  await two.now({ within: 400 });
  if (!(await plot.count())) await t.reload();
  await plot.focus();
  await t.page.keyboard.press("End");
  await t.settle(200);
  const alive = t.probe("walk", "I08.E S15.E", "Going through every workout with the arrow, lighter weeks included, ends at the first one with the chart still there", async () => ({ at: await now(), error: await t.page.getByText("This screen couldn’t open").count() }), (v) => v.at === 1 && v.error === 0);
  await alive.wrong("at the last workout");
  for (let i = 1; i < max; i++) await t.page.keyboard.press("ArrowLeft");
  await alive.now({ within: 600 });
  if (!(await plot.count())) {
    await t.reload();
    await plot.focus();
  } else await t.page.keyboard.press("End");
  await t.settle(200);
  const page = t.probe("page-down", "I08.E", "Page Down goes back by several workouts, Page Up returns", now, (v) => v < max - 1 && v >= 1, { budget: `below ${max - 1} of ${max}` });
  await page.wrong("before the key");
  await t.page.keyboard.press("PageDown");
  await page.now({ within: 400 });
  const up = t.probe("page-up", "I08.E", "Page Up goes back to the last workout", now, (v) => v === max);
  await up.wrong("before the key");
  await t.page.keyboard.press("PageUp");
  await up.now({ within: 400, image: false });
});

add("trend-states", "Trend: a plateau, one workout, a new comparison", async (t) => {
  const id = t.fx.meta.firstTrendExerciseId;
  const route = `#/exercise/${id}`;
  const read = async () => ({ chart: await t.page.getByRole("slider").count(), cue: /Drag to inspect/.test(await t.page.locator("main").innerText()), lead: (await t.page.locator(".fl-trend-lead").allInnerTexts()).join(" "), breaks: /line breaks where/i.test(await t.page.locator("main").innerText()), rising: await t.page.locator(".fl-trend-lead.is-up").count() });
  const flat = t.probe("plateau", "S15.E", "The same weight and reps every time read as unchanged, not as a gain", read, (v) => v.chart === 1 && /unchanged/i.test(v.lead) && !v.rising);
  const one = t.probe("single", "S15.E", "One workout shows its sets, without a chart, a measure switch or an invitation to drag", async () => ({ ...(await read()), measures: await t.page.getByRole("radio").count(), sets: await t.region("Every set").count() }), (v) => v.chart === 0 && !v.cue && v.measures === 0 && v.sets === 1);
  const reset = t.probe("reset", "S15.E", "After the planned sets changed no gain is claimed, and it says why the line breaks", read, (v) => v.chart === 1 && v.lead === "" && v.breaks);
  await made(t, "month", "gate-rising", "with 5 kg more in the last workout of the lift", (state) => { const last = ofLift(state, id).at(-1).entry; last.sets = last.sets.map((x) => (x?.reps ? { ...x, kg: x.kg + 5 } : x)); }, { route });
  for (const probe of [flat, one, reset]) await probe.wrong("a lift that went up");
  await made(t, "month", "gate-plateau", "every set of the lift made the same", (state) => {
    const first = ofLift(state, id)[0].entry.sets.find((x) => x?.reps);
    for (const { entry } of ofLift(state, id)) entry.sets = entry.sets.map((x) => (x?.reps ? { ...x, kg: first.kg, reps: first.reps } : x));
  }, { route });
  await flat.now();
  await made(t, "month", "gate-single", "with only the first workout that has the lift", (state) => { const { session } = ofLift(state, id)[0]; state.history = [session]; }, { route });
  await one.now();
  await made(t, "month", "gate-reset", "with one more planned set in the last workout of the lift", (state) => { const last = ofLift(state, id).at(-1).entry; (last.target ?? last.slot).sets += 2; }, { route });
  await reset.now();
});

add("blocks", "History: the dates of several blocks", async (t) => {
  await t.seed("long", { route: "#/history" });
  const { history, blockId, blockComplete } = t.fx.states.long;
  const first = new Map();
  for (const s of history) first.set(s.blockId, Math.min(first.get(s.blockId) ?? Infinity, t.fx.mod.at(s)));
  const want = [...first].filter(([b]) => blockComplete || b !== blockId).map(([, at]) => `Block from ${t.fx.mod.dateText(at)}`).reverse();
  const heads = t.probe("headers", "S13.E", "Each earlier block is named after its first workout, newest block first", async () => (await t.page.locator("main h2").allTextContents()).filter((x) => /^Block from/.test(x)), (v) => v.length > 0 && JSON.stringify(v) === JSON.stringify(want), { budget: want.join(", ") });
  heads.judgeOnly("named after the last workout", want.map((x) => x.replace(/\d+/, (n) => +n + 1)));
  await heads.now();
});
export default cases;
