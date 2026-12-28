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
  const want = session.entries.reduce((n, e) => n + e.sets.filter((s) => s && !s.skipped).length, 0);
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
export default cases;
