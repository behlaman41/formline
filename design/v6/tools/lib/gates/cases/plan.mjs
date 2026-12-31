// Plan and its editor.
const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `plan-${id}`, owner: "plan", title, run, ...more });
const lifts = async (t) => (await t.state()).plan.days.map((d) => d.slots.map((s) => s.exerciseId));
const text = async (t) => JSON.stringify(await lifts(t));
const said = (t) => t.page.locator(".ui-status, .fl-toast").getByRole("button", { name: "Undo" });
const editor = async (t) => {
  await t.seed("month", { route: "#/plan" });
  await t.tap("Edit plan and goals", { settle: 700 });
  await t.visible(t.button("Save changes"));
};
const sessions = (t) => t.page.locator(".fs-session");
const names = (t) => sessions(t).locator("b").allInnerTexts();
const liftRows = (t) => t.sheet().locator(".fs-lift-name");
const planSwap = (t) => t.page.locator("main").getByRole("button", { name: /^Swap / }).first();

async function swapRun(t) {
  await t.seed("month", { route: "#/plan" });
  const was = await text(t);
  const swap = planSwap(t);
  const name = (await swap.getAttribute("aria-label")).replace("Swap ", "");
  const both = async () => { const s = await t.state(); return { plan: JSON.stringify(s.plan.days.map((d) => d.slots.map((x) => x.exerciseId))) === was ? "same" : "changed", excluded: s.plan.profile.excluded.length }; };
  // In the middle of the pane, so that no message has to be scrolled to.
  await swap.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await t.settle(200);
  const still = await t.anchors("still", "S12.C I22.C S16.C", "After swap and Undo the row is where it was", { row: swap });
  await t.tap(swap, { settle: 600 });
  const ready = t.probe("scope-before", "S12.E I22.E", "Before anything is chosen the sheet names the workouts it changes and what excluding means", async () => (await t.sheet().innerText()).replace(/\s+/g, " ").slice(0, 200), (v) => /Changes \w/.test(v) && /in future plans/.test(v));
  ready.judgeOnly("a sheet that only lists lifts", `Swap ${name} Use Dumbbell Bench Press`);
  await ready.now();
  const done = t.probe("applied", "S12.E I22.E S16.E", "The swap changes the plan and excludes the old lift, as the switch said", both, (v) => v.plan === "changed" && v.excluded === 1);
  await done.wrong("before choosing");
  await t.tap(t.sheet().getByRole("switch"), { settle: 250 });
  await t.tap(t.sheet().getByRole("button", { name: /^Use / }), { settle: 700 });
  await done.now();
  const where = t.probe("said-there", "I19.E I19.C I22.E", "The message sits in the list at the lift, not over the screen, with Undo", async () => ({ inline: await t.page.locator("main .ui-status").count(), floating: await t.page.locator(".fl-toast").count(), undo: await said(t).count() }), (v) => v.inline === 1 && v.floating === 0 && v.undo === 1);
  where.judgeOnly("a floating message", { inline: 0, floating: 1, undo: 1 });
  await where.now();
  const undone = t.probe("undone", "S12.E I22.E I19.E", "Undo puts back the plan and the exclusion", both, (v) => v.plan === "same" && v.excluded === 0);
  await undone.wrong("before Undo");
  await t.tap(said(t));
  await undone.now({ within: 1000 });
  await t.settle(400);
  await still.now();
  await still.prove();
}
add("swap-undo", "Swap from Plan, and Undo", swapRun);
add("swap-text200", "Swap at 200 % text", swapRun, { envs: (e) => Boolean(e.text) });

add("swap-keep", "Swap without excluding", async (t) => {
  await t.seed("month", { route: "#/plan" });
  await t.tap(planSwap(t), { settle: 600 });
  const sw = t.sheet().getByRole("switch", { name: /^Avoid .* in future plans/ });
  const was = await text(t);
  const none = t.probe("not-excluded", "S12.E I22.E I15.E", "With the switch off the swap happens and the old lift stays allowed", async () => ({ excluded: (await t.state()).plan.profile.excluded.length, changed: (await text(t)) !== was }), (v) => v.excluded === 0 && v.changed);
  await none.wrong("before choosing");
  if (await sw.isChecked()) await t.tap(sw);
  await t.tap(t.sheet().getByRole("button", { name: /^Use / }), { settle: 700 });
  await none.now();
});

add("swap-avoided", "Choosing a lift that was excluded", async (t) => {
  await t.seed("month", { route: "#/plan" });
  const before = await t.state();
  await t.tap(planSwap(t), { settle: 600 });
  await t.tap(t.sheet().getByRole("switch", { name: /^Avoid .* in future plans/ }), { settle: 250 });
  await t.tap(t.sheet().getByRole("button", { name: /^Use / }), { settle: 700 });
  const after = await t.state();
  const [out] = after.plan.profile.excluded;
  const slot = before.plan.days.flatMap((d) => d.slots).find((s) => s.exerciseId === out).id;
  const lift = (state) => state.plan.days.flatMap((d) => d.slots).find((s) => s.id === slot)?.exerciseId;
  const into = lift(after);
  const exercise = (id) => t.fx.mod.exercise(id).name;
  t.fixture += ` · ${exercise(out)} replaced by ${exercise(into)} and excluded, through the app`;
  const now = async () => { const s = await t.state(); return { lift: lift(s), excluded: s.plan.profile.excluded }; };
  await t.tap(t.page.locator("main").getByRole("button", { name: `Swap ${exercise(into)}` }).first(), { settle: 600 });
  const fold = t.sheet().locator("details").filter({ hasText: /avoid/i });
  const named = new RegExp(`(^|[Uu]se )${exercise(out).replace(/[()]/g, "\\$&")}`);
  const avoided = fold.getByRole("button", { name: named });
  const apart = t.probe("kept-apart", "S12.E I22.E", "The excluded lift is not among the suggestions. It stands in its own list, which says that using it allows it again", async () => ({ all: await t.sheet().getByRole("button", { name: named }).count(), apart: await avoided.count(), says: /allows? it again/i.test(await fold.innerText()), open: await fold.evaluate((el) => el.open) }), (v) => v.open && v.all === 1 && v.apart === 1 && v.says);
  await apart.wrong("before opening the list");
  await t.tap(fold.locator("summary"), { settle: 500 });
  await apart.now();
  const used = t.probe("used", "S12.E I22.E S16.E", "Choosing it puts it into the plan and off the excluded list, and the lift it replaces stays allowed", now, (v) => v.lift === out && v.excluded.length === 0);
  await used.wrong("before choosing");
  await t.tap(avoided, { settle: 700 });
  await used.now({ within: 1000 });
  const tells = t.probe("said", "I22.E I19.E", "The message says that the lift is allowed again", async () => (await t.page.locator("main .ui-status, .fl-toast").allInnerTexts()).join(" ").replace(/\s+/g, " "), (v) => /allowed again/.test(v) && v.includes(exercise(out)));
  tells.judgeOnly("only the swap", `Replaced ${exercise(into)} Undo`);
  await tells.now();
  const undone = t.probe("undone", "S12.E I22.E I19.E", "Undo brings back the other lift and the exclusion", now, (v) => v.lift === into && v.excluded.length === 1 && v.excluded[0] === out);
  await undone.wrong("before Undo");
  await t.tap(said(t));
  await undone.now({ within: 1000 });
}, { envs: (e) => e.kind === "plain" || Boolean(e.text) });

add("undo-expiry", "Undo goes after ten seconds", async (t) => {
  await t.seed("month", { route: "#/plan" });
  await t.tap(planSwap(t), { settle: 600 });
  await t.tap(t.sheet().getByRole("button", { name: /^Use / }), { settle: 0 });
  const began = Date.now();
  await t.visible(said(t));
  const eight = t.probe("still-there", "I19.E", "Undo is still offered after 8.5 s", () => said(t).count(), (n) => n === 1, { budget: "≥ 8.5 s" });
  await t.page.waitForTimeout(Math.max(0, 8500 - (Date.now() - began)));
  await eight.now({ image: false });
  const gone = t.probe("gone", "I19.E I19.C", "It is gone after 12 s", async () => ({ undo: await said(t).count(), focus: await t.focus() }), (v) => v.undo === 0, { budget: "10 s in the app, looked at after 12 s" });
  await gone.wrong("at 8.5 s");
  await t.page.waitForTimeout(Math.max(0, 12_000 - (Date.now() - began)));
  await gone.now();
  await eight.wrong("at 12 s");
});

add("allow-again", "Allow an avoided lift again", async (t) => {
  await t.seed("month", { route: "#/plan" });
  await t.tap(planSwap(t), { settle: 600 });
  await t.tap(t.sheet().getByRole("switch", { name: /^Avoid .* in future plans/ }));
  await t.tap(t.sheet().getByRole("button", { name: /^Use / }), { settle: 700 });
  const excluded = async () => (await t.state()).plan.profile.excluded.length;
  const fold = t.page.locator("summary").filter({ hasText: /Exercises you avoid/ });
  const allowed = t.probe("allowed", "S12.E S16.E", "“Allow again” takes the lift off the list", excluded, (n) => n === 0);
  await allowed.wrong("before pressing");
  await t.tap(fold);
  await t.tap(t.page.getByRole("button", { name: /^Allow .* again/ }));
  await allowed.now({ within: 1000 });
  const back = t.probe("undone", "S12.E S16.E I19.E", "Undo puts it back on", excluded, (n) => n === 1);
  await back.wrong("before Undo");
  await t.tap(said(t));
  await back.now({ within: 1000 });
});

add("fold", "Opening and closing a day", async (t) => {
  await t.seed("month", { route: "#/plan" });
  const day = t.page.getByRole("region", { name: "Workouts" }).locator("button[aria-expanded]").nth(1);
  await day.scrollIntoViewIfNeeded();
  await day.evaluate((el) => el.setAttribute("data-gate-row", ""));
  await t.settle(200);
  const state = t.probe("said", "S16.E I21.E", "Screen readers hear that it is open", () => day.getAttribute("aria-expanded"), (v) => v === "true");
  await state.wrong("closed");
  await t.film("open", "S16.C I21.C", "The day’s row stays under the finger while it opens", { row: "[data-gate-row]", tabs: "nav[aria-label=Main]" }, () => t.tap(day, { settle: 0 }));
  await t.settle(300);
  await state.now();
  await t.film("close", "S16.C I21.C", "The day’s row stays under the finger while it closes", { row: "[data-gate-row]", tabs: "nav[aria-label=Main]" }, () => t.tap(day, { settle: 0 }));
});

add("locked", "Plan while a workout is open", async (t) => {
  await t.seed("month", { route: "#/plan" });
  const lock = t.probe("locked", "S16.E", "While a workout is open the editor is locked and the reason is on the screen", async () => ({ off: await t.button("Edit plan and goals").isDisabled(), why: (await t.page.locator("main").innerText()).match(/[^\n]*(finish|open workout|in progress)[^\n]*/i)?.[0] ?? "" }), (v) => v.off && v.why !== "");
  await lock.wrong("without a workout");
  await t.today("workoutLogging");
  await t.tab("Plan");
  await lock.now();
});

add("editor-lift", "Remove a lift, Undo", async (t) => {
  await editor(t);
  await t.tap(sessions(t).first(), { settle: 600 });
  const list = () => liftRows(t).locator("b").allInnerTexts();
  const before = JSON.stringify(await list());
  const gone = t.probe("removed", "S17.E I20.E", "Remove takes out that lift only and says so with Undo", async () => ({ left: (await list()).length, undo: await t.sheet().getByRole("button", { name: "Undo" }).count() }), (v) => v.left === JSON.parse(before).length - 1 && v.undo === 1);
  await gone.wrong("before Remove");
  await t.tap(liftRows(t).nth(1));
  const still = await t.anchors("neighbour", "S17.C I20.C", "The lift above does not move when the next one is removed and brought back", { above: liftRows(t).first() });
  await t.tap(t.sheet().getByRole("button", { name: "Remove", exact: true }));
  await gone.now({ within: 800 });
  const back = t.probe("undone", "S17.E I20.E I19.E", "Undo brings it back in its place", async () => JSON.stringify(await list()), (v) => v === before);
  await back.wrong("before Undo");
  await t.tap(t.sheet().getByRole("button", { name: "Undo" }));
  await back.now({ within: 800 });
  await still.now();
  await still.prove();
});

add("editor-day", "Remove a workout, Undo", async (t) => {
  await editor(t);
  const before = JSON.stringify(await names(t));
  const undo = t.page.getByRole("button", { name: "Undo" }).first();
  await t.tap(sessions(t).nth(1), { settle: 600 });
  const gone = t.probe("removed", "S17.E I20.E", "Remove day takes out one workout, and Undo is in view", async () => ({ days: await sessions(t).count(), undo: await undo.isVisible().catch(() => false) }), (v) => v.days === JSON.parse(before).length - 1 && v.undo);
  await gone.wrong("before Remove day");
  await t.tap(t.sheet().getByRole("button", { name: "Remove day" }), { settle: 700 });
  await gone.now();
  const back = t.probe("undone", "S17.E I20.E I19.E", "Undo brings the workout back in its place", async () => JSON.stringify(await names(t)), (v) => v === before);
  await back.wrong("before Undo");
  await t.tap(undo);
  await back.now({ within: 1000 });
});

add("editor-sets", "More sets, past the time limit", async (t) => {
  await editor(t);
  await t.tap(sessions(t).first(), { settle: 600 });
  await t.tap(liftRows(t).nth(1));
  const time = async () => (await t.sheet().locator(".fs-time").innerText()).replace(/\s+/g, " ");
  const over = t.probe("over-said", "I10.E S17.E", "Going past the time limit is said", time, (v) => /over/.test(v));
  await over.wrong("within the limit");
  const more = t.sheet().getByRole("button", { name: "More sets" });
  const still = await t.anchors("still", "I10.C S17.C", "The set keys and the lift’s name stay put while the warning comes", { more, name: liftRows(t).nth(1) });
  for (let i = 0; i < 5 && !(await more.isDisabled()); i++) await t.tap(more, { settle: 150 });
  await over.now();
  await still.now();
  await still.prove();
});

add("editor-reorder", "Reorder workouts", async (t) => {
  await editor(t);
  const before = await names(t);
  const order = t.probe("order", "I20.E S17.E", "“Later” swaps two workouts, says so to screen readers, and focus stays on the arrow", async () => ({ order: (await names(t)).join(), said: await t.page.getByText(/moved to Day 2/).count(), focus: await t.focus() }), (v) => v.order.startsWith(`${before[1]},${before[0]}`) && v.said > 0 && /later/.test(v.focus));
  await t.tap("Reorder");
  await t.page.locator(".fs-session-row, .fs-session").nth(1).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await t.settle(200);
  await order.wrong("before moving");
  const still = await t.anchors("others", "I20.C S17.C", "The workouts not involved do not move", { third: t.page.locator(".fs-session-row, .fs-session").nth(2) });
  await t.button(`Move ${before[0]} later`).press("Enter");
  await t.settle(600);
  await order.now();
  await still.now();
  await still.prove();
});

add("editor-cancel", "Leaving with changes", async (t) => {
  await editor(t);
  const sets = JSON.stringify(t.fx.states.month.plan.days.map((d) => d.slots.map((s) => s.sets)));
  const n = await sessions(t).count();
  await t.tap(sessions(t).first(), { settle: 600 });
  await t.tap(liftRows(t).nth(1));
  await t.tap(t.sheet().getByRole("button", { name: "More sets" }));
  await t.tap(t.sheet().getByRole("button", { name: "Done" }), { settle: 600 });
  const ask = t.probe("asks", "S17.E I06.E", "Leaving with changes asks first, by the way back to Plan and by the phone’s Back", async () => (await t.sheet().innerText({ timeout: 300 }).catch(() => "")).split("\n")[0], (v) => /Discard your changes/.test(v));
  await ask.wrong("before leaving");
  await t.tap("Plan");
  await ask.now({ within: 600 });
  await t.tap(t.sheet().getByRole("button", { name: "Keep editing" }));
  const stays = t.probe("keep-editing", "S17.E", "“Keep editing” keeps the editor open", async () => ({ days: await sessions(t).count(), save: await t.button("Save changes").count() }), (v) => v.days === n && v.save === 1);
  await stays.now();
  await t.back();
  await ask.now({ within: 800 });
  await t.tap(t.sheet().getByRole("button", { name: "Discard changes" }), { settle: 700 });
  await stays.wrong("after discarding");
  const same = t.probe("discarded", "S17.E", "Discarding leaves the saved plan as it was", async () => JSON.stringify((await t.state()).plan.days.map((d) => d.slots.map((s) => s.sets))), (v) => v === sets);
  same.judgeOnly("a plan with one more set", sets.replace(/\d/, "9"));
  await same.now();
});

add("editor-names", "Rename and save", async (t) => {
  await editor(t);
  const list = await names(t);
  await t.tap(sessions(t).first(), { settle: 600 });
  const field = t.sheet().getByRole("textbox", { name: "Day name" });
  const kept = t.probe("saved", "S17.E S16.E I16.E", "The new name is stored after saving, and no other day changed", async () => (await t.state()).plan.days.map((d) => d.name).join(), (v) => v === ["Heavy day", ...list.slice(1)].join());
  await kept.wrong("before renaming");
  await field.fill("Heavy day");
  await field.press("Enter");
  await t.settle(300);
  await t.tap(t.sheet().getByRole("button", { name: "Done" }), { settle: 600 });
  await t.tap("Save changes", { settle: 900 });
  await kept.now({ within: 1500 });
});

add("editor-weekdays", "Weekdays and minutes", async (t) => {
  await editor(t);
  const words = async () => (await t.page.locator(".fs-days").innerText()).replace(/\s+/g, " ");
  const invented = t.probe("no-invented-dates", "S17.E", "Without chosen weekdays no weekday is shown on a workout", words, (v) => !/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(v));
  await invented.now();
  await t.tap(/^Choose weekdays/, { settle: 500 });
  await invented.wrong("after choosing weekdays");
  await t.tap(sessions(t).first(), { settle: 600 });
  const menu = t.sheet().locator("select").first();
  if (await menu.count()) {
    const options = await menu.evaluate((el) => [...el.options].map((o) => o.value));
    const now = await menu.inputValue();
    const other = options.find((v) => v !== now && v);
    const picked = t.probe("menu", "I10.E", "The minutes menu keeps what is picked", () => menu.inputValue(), (v) => v === other, { proxy: "The phone’s own menu wheel is not opened. The value is set the way it would report it" });
    await picked.wrong("before picking");
    await menu.selectOption(other);
    await picked.now();
  }
});

add("direct-sets", "Direct and indirect sets a week against the lifts in the editor", async (t) => {
  await t.seed("month", { route: "#/plan" });
  const { exercises, exercise } = t.fx.mod;
  const list = t.region("Direct sets per week");
  const shown = Object.fromEntries(await list.getByRole("listitem").evaluateAll((all) => all.map((el) => [el.firstElementChild.textContent.trim(), Number(el.querySelector(".fl-num").textContent)])));
  // “Also trained”: which lifts help a muscle, with their sets.
  const helps = await t.region("Also trained").locator("details").evaluateAll((all) => Object.fromEntries(all.map((el) => [el.querySelector("summary strong").textContent.trim(), { total: parseInt(el.querySelector("summary .fl-num").textContent, 10), lifts: el.querySelector(".nt-body").textContent.replace(/\s+/g, " ").trim() }])));
  await t.tap("Edit plan and goals", { settle: 700 });
  await t.visible(t.button("Save changes"));
  const names = exercises.map((x) => x.name).sort((a, b) => b.length - a.length);
  /** Sets a week of every lift, as the editor shows them. */
  let each = {};
  /** What the editor itself shows, day by day. */
  const sums = async () => {
    const out = {};
    each = {};
    for (let i = 0; i < (await sessions(t).count()); i++) {
      await t.tap(sessions(t).nth(i), { settle: 500 });
      for (const row of await t.sheet().getByRole("button", { name: / sets? · / }).all()) {
        const said = ((await row.getAttribute("aria-label")) ?? (await row.innerText())).replace(/\s+/g, " ");
        const name = names.find((n) => said.includes(n));
        const sets = Number(said.match(/(\d+) sets?\b/)?.[1]);
        if (!name || !sets) throw new Error(`Cannot read the editor’s row “${said}”`);
        const muscle = t.fx.mod.muscleName(exercises.find((x) => x.name === name).muscleGroup);
        out[muscle] = (out[muscle] ?? 0) + sets;
        each[name] = (each[name] ?? 0) + sets;
      }
      await t.back();
    }
    return out;
  };
  let edited = await sums();
  const sorted = (o) => JSON.stringify(Object.entries(o).sort());
  const same = t.probe("same", "S16.E S17.E", "For every muscle, Plan’s direct sets are the sets of its lifts in the editor", async () => ({ plan: shown, editor: edited }), (v) => Object.keys(v.plan).length > 3 && sorted(v.plan) === sorted(v.editor));
  await same.now();
  const helping = () => {
    const out = {};
    for (const [name, sets] of Object.entries(each))
      for (const m of t.fx.mod.movements.overlaps(exercises.find((x) => x.name === name).id)) {
        const at = (out[t.fx.mod.muscleName(m)] ??= { total: 0, lifts: {} });
        at.total += sets;
        at.lifts[name] = sets;
      }
    return out;
  };
  const also = t.probe("same-indirect", "S16.E", "For every muscle, “Also trained” has the sets of the lifts in the editor that help it, lift by lift, and keeps them out of the direct sets", async () => ({ plan: helps, editor: helping() }), (v) => Object.keys(v.plan).length > 1 && sorted(Object.fromEntries(Object.entries(v.plan).map(([m, x]) => [m, x.total]))) === sorted(Object.fromEntries(Object.entries(v.editor).map(([m, x]) => [m, x.total]))) && Object.entries(v.editor).every(([m, x]) => Object.entries(x.lifts).every(([name, sets]) => new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · ${sets} sets?`).test(v.plan[m].lifts))));
  await also.now({ image: false });
  // A lift that helps another muscle, so that both sums must differ.
  const helper = names.find((name) => each[name] && t.fx.mod.movements.overlaps(exercises.find((x) => x.name === name).id).length);
  let row = null;
  for (let i = 0; i < (await sessions(t).count()) && !row; i++) {
    await t.tap(sessions(t).nth(i), { settle: 500 });
    const lift = t.sheet().getByRole("button", { name: new RegExp(`${helper}.* sets? · `) });
    if (await lift.count()) row = lift.first();
    else await t.back();
  }
  await t.tap(row, { settle: 300 });
  await t.tap(t.sheet().getByRole("button", { name: "More sets" }), { settle: 300 });
  await t.back();
  edited = await sums();
  await same.wrong("one more set in the editor, not saved");
  await also.wrong("one more set in the editor, not saved");
});
export default cases;
