// The timed actions: which rows each one speaks for, how to get there, what to
// press each time and what on screen says that the app took it.
import { account } from "./cases/account-tools.mjs";
import { dayButton, listed, open as builder } from "./cases/builder.mjs";
import { passkeyProxy, passkeys, realServer, visit } from "./real-server.mjs";

const role = (t, kind, name, root = t.page) => root.getByRole(kind, { name, exact: typeof name === "string" }).first();
/** Accepted when what this reads has changed. */
const changes = (read) => ({ read: String(read) });
const when = (test, arg) => ({ test: String(test), arg });
const dialogs = (open) => when((open) => Boolean(document.querySelector("dialog[open]:not(.is-leaving)")) === open, open);
const setup = (step) => async (t) => {
  await t.seed(null);
  for (let i = 0; i < step; i++) await t.tap("Continue", { settle: 500 });
};
const workout = (state, more) => (t) => t.seed(state, { route: "#/workout", ...more });
const checked = () => [...document.querySelectorAll("input:checked")].map((el) => (el.closest("label")?.innerText ?? "").trim()).join("|");
const switches = () => [...document.querySelectorAll("[role=switch]")].map((el) => el.checked ?? el.getAttribute("aria-checked")).join();
const heading = (re) => when((source) => new RegExp(source, "i").test(document.querySelector("h1")?.textContent ?? ""), re);
const field = (label) => ({ read: `() => [...document.querySelectorAll("input")].find((el) => /${label}/i.test(el.getAttribute("aria-label") ?? el.labels?.[0]?.textContent ?? ""))?.value` });

const TYPED = "Desktop key presses into the real field. A phone’s own keyboard adds its own delay before the page hears of a key";
/** Types into an empty field and takes it back, over and over. */
const typing = (field, keys) => {
  let text = "";
  let at = 0; // goes on from the warm-up to the repetitions
  const after = keys.map((key) => (text = key === "Backspace" ? text.slice(0, -1) : text + key));
  return {
    keys: TYPED, rest: 330,
    step: () => { const i = at++ % keys.length; return { key: keys[i], accept: { test: "(want) => document.activeElement.value === want", arg: after[i] } }; },
    into: async (t) => { at = 0; await t.tap(field(t)); await t.page.keyboard.press("ControlOrMeta+A"); await t.page.keyboard.press("Backspace"); },
  };
};
const weight = typing((t) => t.page.locator(".wk-step-value input").nth(0), ["8", "2", ".", "5", "Backspace", "Backspace", "Backspace", "Backspace"]);
const repetitions = typing((t) => t.page.locator(".wk-step-value input").nth(1), ["1", "2", "Backspace", "Backspace"]);
const named = typing((t) => t.page.getByRole("textbox", { name: "Your name" }), ["N", "o", "o", "r", "Backspace", "Backspace", "Backspace", "Backspace"]);
/** The real server, a new invite or recovery link for every repetition. */
let guests = 0; // no two people here may have one name
const entry = (open) => ({
  open: async (t) => {
    t.site = null;
    const site = await realServer(t);
    t.admin = await site.admin();
    t.keys = await passkeys(t);
  },
  each: async (t) => { await t.page.context().clearCookies(); await t.keys.forget(); await open(t); },
});
const busyNow = when(() => document.querySelector(".ac-form .ui-primary")?.getAttribute("aria-busy") === "true" || !document.querySelector(".ac-form"));

export const interactions = [
  { id: "type-weight", rows: "I16 S08", ...weight, open: async (t) => { await workout("workoutFresh")(t); await weight.into(t); } },
  { id: "type-reps", rows: "I16 S08", ...repetitions, open: async (t) => { await workout("workoutFresh")(t); await repetitions.into(t); } },
  { id: "type-name", rows: "I16 S22", ...named, open: async (t) => { await account(t, { state: null, mode: "open", route: "#/join/an-invite-code" }); await named.into(t); } },
  {
    id: "chart-key", rows: "I08 S15", keys: "Desktop arrow keys, as with a keyboard or a screen reader’s slider gesture", rest: 330,
    open: async (t) => { await t.seed("month", { route: `#/exercise/${t.fx.meta.firstTrendExerciseId}` }); await t.page.locator(".fl-plot").focus(); },
    step: (t, i) => ({ key: i % 2 ? "ArrowRight" : "ArrowLeft", accept: changes(() => [document.querySelector(".fl-chart-value")?.innerText, document.querySelector(".fl-chart-date")?.innerText, document.querySelector(".fl-plot").getAttribute("aria-valuenow")].join()) }),
  },
  {
    id: "join", rows: "S22 I25", reps: 10, rest: 900, passkey: passkeyProxy,
    ...entry(async (t) => { await visit(t, await t.site.invite(t.admin)); await t.page.getByRole("textbox", { name: "Your name" }).fill(`Guest ${++guests}`); await t.page.keyboard.press("Tab"); }),
    step: (t) => ({ target: role(t, "button", "Create passkey and join"), accept: busyNow }),
  },
  {
    id: "recover", rows: "S23 I25", reps: 10, rest: 900, passkey: passkeyProxy,
    ...entry(async (t) => {
      // Ten links an hour for one account, so each round has somebody else.
      const friend = await t.site.friend(t.admin, `Guest ${++guests}`);
      await visit(t, await t.site.recovery(t.admin, friend.account));
    }),
    step: (t) => ({ target: role(t, "button", "Create new passkey"), accept: busyNow }),
  },
  { id: "goal", rows: "S01 I13", open: setup(0), step: (t, i) => ({ target: role(t, "radio", i % 2 ? /^Balanced/ : /^Specialize/), accept: changes(checked) }) },
  { id: "deficit-switch", rows: "S01 I15", open: setup(0), step: (t) => ({ target: role(t, "switch", /calorie deficit/i), accept: changes(switches) }) },
  {
    id: "priority-chip", rows: "S02 I12", open: setup(1),
    step: (t) => ({ target: role(t, "button", /^Chest/, t.page.getByRole("group", { name: "Priority muscles" })), accept: changes(() => [...document.querySelectorAll("[role=group] button[aria-pressed]")].map((b) => b.getAttribute("aria-pressed")).join()) }),
  },
  { id: "setup-step", rows: "S02 S03 I04 I01", open: setup(1), rest: 420, step: (t, i) => (i % 2 ? { target: role(t, "button", /Priorities/), accept: heading("priorities") } : { target: role(t, "button", "Continue"), accept: heading("time") }) },
  { id: "days-segment", rows: "S03 I11", open: setup(2), step: (t, i) => ({ target: role(t, "radio", i % 2 ? /^4/ : /^5/, t.page.getByRole("radiogroup", { name: /Days per week|Training days a week/ })), accept: changes(checked) }) },
  { id: "weekdays-switch", rows: "S03 I15", open: setup(2), step: (t) => ({ target: role(t, "switch", /Choose weekdays|Specific days/), accept: changes(switches) }) },
  {
    id: "weekday-chip", rows: "S03 I12",
    open: async (t) => { await setup(2)(t); await t.tap(role(t, "switch", /Choose weekdays|Specific days/)); },
    step: (t) => ({ target: t.page.locator("[role=group] label:has(input[type=checkbox])").nth(6), accept: changes(() => [...document.querySelectorAll("[role=group] input[type=checkbox]")].map((el) => el.checked).join()) }),
  },
  { id: "equipment-checkbox", rows: "S04 I14", open: setup(3), rest: 420, step: (t) => ({ target: role(t, "checkbox", /^Barbell/), accept: changes(() => [...document.querySelectorAll("input[type=checkbox]")].map((el) => el.checked).join()) }) },
  { id: "volume-card", rows: "S04 I13", open: setup(3), rest: 420, step: (t, i) => ({ target: role(t, "radio", i % 2 ? /^Standard/ : /^High/, t.page.getByRole("radiogroup", { name: "Training volume" })), accept: changes(checked) }) },
  {
    id: "tab", rows: "I02 S06 S13 S16", open: (t) => t.seed("month"), rest: 420,
    step: (t, i) => { const name = ["History", "Plan", "Today"][i % 3]; return { target: role(t, "link", name, t.page.getByRole("navigation", { name: "Main" })), accept: when((n) => document.querySelector('nav[aria-label="Main"] [aria-current]')?.textContent.trim() === n && document.querySelector("main")?.innerText.trim().length > 40, name) }; },
    after: null,
  },
  {
    id: "push-and-back", rows: "S13 S14 I03", open: (t) => t.seed("long", { route: "#/history" }), rest: 480,
    step: (t, i) => (i % 2 ? { target: t.page.locator(".fl-back"), accept: when(() => document.querySelector("h1")?.textContent === "History") } : { target: t.page.locator("[data-item] button, [data-item] a, .fl-list .fl-row").nth(2), accept: when(() => Boolean(document.querySelector(".fl-back")) && document.querySelector("h1")?.textContent !== "History") }),
  },
  { id: "history-view", rows: "S13 I11", open: (t) => t.seed("month", { route: "#/history" }), rest: 420, step: (t, i) => ({ target: role(t, "link", i % 2 ? "Workouts" : "Exercises", t.page.getByRole("navigation", { name: "History view" })), accept: changes(() => document.querySelector('nav[aria-label="History view"] [aria-current]')?.textContent) }) },
  { id: "chart-metric", rows: "S15 I08", open: (t) => t.seed("month", { route: `#/exercise/${t.fx.meta.firstTrendExerciseId}` }), step: (t, i) => ({ target: role(t, "radio", i % 2 ? /^(Top set|Weight|Best)/i : /Total work/i).or(role(t, "button", i % 2 ? /^(Top set|Weight|Best)/i : /Total work/i)), accept: changes(() => (document.querySelector("main input:checked")?.closest("label")?.innerText ?? "") + [...document.querySelectorAll("main [aria-pressed=true]")].map((el) => el.innerText).join()) }) },
  {
    id: "deload-sheet", rows: "S07 I05", open: (t) => t.seed("month"), rest: 480,
    step: (t, i) => (i % 2 ? { target: role(t, "button", "Close", t.sheet()), accept: dialogs(false) } : { target: t.page.getByRole("button", { name: /Deload/ }).first(), accept: dialogs(true) }),
  },
  { id: "new-plan-dialog", rows: "S16 I06", open: (t) => t.seed("month", { route: "#/plan" }), rest: 480, step: (t, i) => (i % 2 ? { target: role(t, "button", "Cancel", t.sheet()), accept: dialogs(false) } : { target: role(t, "button", "New plan"), accept: dialogs(true) }) },
  { id: "today-row", rows: "S06 I21", open: (t) => t.seed("month"), rest: 420, step: (t) => ({ target: t.page.locator("main .td-lineup summary, details.fl-target > summary").first(), accept: changes(() => document.querySelector("main .td-lineup details, details.fl-target")?.open) }) },
  { id: "plan-day", rows: "S16 I21", open: (t) => t.seed("month", { route: "#/plan" }), rest: 420, step: (t) => ({ target: t.page.getByRole("region", { name: "Workouts" }).locator("button[aria-expanded]").nth(1), accept: changes(() => [...document.querySelectorAll("main button[aria-expanded]")].map((b) => b.getAttribute("aria-expanded")).join()) }) },
  { id: "reps-stepper", rows: "S08 I09", open: workout("workoutLogging"), rest: 220, step: (t, i) => ({ target: role(t, "button", i % 2 ? /^Decrease reps/ : /^Increase reps/), accept: field("reps") }) },
  { id: "weight-stepper", rows: "S08 I09", open: workout("workoutLogging"), rest: 220, step: (t, i) => ({ target: role(t, "button", i % 2 ? /^Decrease weight/ : /^Increase weight/), accept: field("weight") }) },
  { id: "rir", rows: "S08 I11", open: async (t) => { await workout("workoutLogging")(t); await t.tap(role(t, "button", "2", t.page.getByRole("group", { name: "Reps in reserve" }))); }, step: (t, i) => ({ target: role(t, "button", i % 2 ? "2" : "1", t.page.getByRole("group", { name: "Reps in reserve" })), accept: changes(() => document.querySelector('[role=group][aria-label*="reserve" i] [aria-pressed=true]')?.textContent) }) },
  {
    // Log refuses a second tap for half a second, so each pair waits it out.
    id: "log-and-undo", rows: "S08 I17", open: workout("workoutFresh"), rest: 620,
    step: (t, i) => (i % 2 ? { target: t.page.getByRole("button", { name: /^Undo/ }).first(), accept: when(() => [...document.querySelectorAll("button")].some((b) => /^Log set 1\b/.test(b.getAttribute("aria-label") ?? b.innerText.trim()))) } : { target: role(t, "button", /^Log set 1/), accept: when(() => [...document.querySelectorAll("button")].some((b) => /^Log set 2\b/.test(b.getAttribute("aria-label") ?? b.innerText.trim()))) }),
  },
  { id: "rest-adjust", rows: "S09 I18", open: workout("workoutResting", { restRemainingMs: 175_000 }), rest: 220, step: (t, i) => ({ target: role(t, "button", i % 2 ? /Shorten rest|^[-−]15/ : /Extend rest|^\+15/), accept: { read: `() => { const [m, s] = (document.querySelector("[role=timer]")?.innerText ?? "0:00").split(":"); return m * 60 + +s; }`, differs: "(was, now) => Math.abs(now - was) >= 10" } }) },
  {
    id: "editor-sets", rows: "S17 I10",
    open: async (t) => { await t.seed("month", { route: "#/edit" }); await t.tap(t.page.locator(".fs-session")); await t.tap(t.sheet().getByRole("button", { name: / sets? · / })); },
    step: (t, i) => ({ target: role(t, "button", i % 2 ? "Fewer sets" : "More sets", t.sheet()), accept: changes(() => document.querySelector("dialog[open]")?.innerText) }),
  },
  { id: "editor-reorder", rows: "S17 I20", rest: 480, open: async (t) => { await t.seed("month", { route: "#/edit" }); await t.tap("Reorder"); }, step: (t, i) => ({ target: role(t, "button", i % 2 ? /^Move Upper earlier/ : /^Move Upper later/), accept: changes(() => [...document.querySelectorAll(".fs-session, .fs-session-row")].map((el) => el.innerText.slice(0, 30)).join("|")) }) },
  {
    id: "swap-scope", rows: "S12 I22 I11", open: async (t) => { await workout("workoutFresh")(t); await t.tap("Set options"); await t.tap(/^Swap exercise/, { settle: 600 }); },
    step: (t, i) => ({ target: role(t, "radio", i % 2 ? "Just today" : "From now on", t.sheet()), accept: changes(checked) }),
  },
  {
    id: "swap-apply", rows: "S12 I22 I19", reps: 10, rest: 520, open: (t) => t.seed("month", { route: "#/plan" }),
    each: async (t) => { await t.seed("month", { route: "#/plan" }); await t.tap(/^Swap /, { settle: 600 }); },
    step: (t) => ({ target: role(t, "button", /^Use /, t.sheet()), accept: when(() => !document.querySelector("dialog[open]:not(.is-leaving)") && /Undo/.test(document.querySelector("main")?.innerText + (document.querySelector(".fl-toast")?.innerText ?? ""))) }),
  },
  {
    id: "finish", rows: "S10 S11 I23", reps: 10, rest: 520, open: workout("workoutComplete"),
    each: async (t) => { await workout("workoutComplete")(t); await t.tap(/^Finish/, { settle: 600 }); },
    step: (t) => ({ target: role(t, "button", "Finish workout", t.sheet()), accept: when(() => !document.querySelector("dialog[open]:not(.is-leaving)") && /finished/i.test(document.querySelector("h1")?.textContent ?? "")) }),
  },
  { id: "account-sheet", rows: "S24 I05", rest: 480, open: async (t) => { await account(t, { route: "#/account" }); await t.visible(t.button("Change name")); }, step: (t, i) => (i % 2 ? { target: role(t, "button", "Close", t.sheet()), accept: dialogs(false) } : { target: role(t, "button", "Change name"), accept: dialogs(true) }) },
  { id: "sign-ups-switch", rows: "S25 I15", open: async (t) => { await account(t, { route: "#/people" }); await t.visible(t.page.getByText("Maya Lin")); }, step: (t) => ({ target: role(t, "switch", /./), accept: { read: "() => { const s = document.querySelector('[role=switch]'); return `${s.checked ?? s.getAttribute('aria-checked')} ${s.getAttribute('aria-busy')} ${s.closest('section')?.innerText}`; }" } }) },
  { id: "to-sign-in", rows: "S19 S20 S21 I25", rest: 480, open: (t) => account(t, { state: null, mode: "open", route: "#/create" }), step: (t, i) => (i % 2 ? { target: t.page.getByRole("button", { name: /Create (an )?account|Back|New here/ }).first(), accept: when(() => !/^Sign in/.test(document.querySelector("h1")?.textContent ?? "Sign in")) } : { target: role(t, "button", "Sign in"), accept: heading("^Sign in") }) },
  { id: "settings-open-account", rows: "S18 S24 I03", rest: 480, open: (t) => account(t, { route: "#/settings" }), step: (t, i) => (i % 2 ? { target: t.page.locator(".fl-back"), accept: heading("^Settings") } : { target: t.page.getByRole("button", { name: /Manage account|Account|Alex Rivera/ }).or(t.page.getByRole("link", { name: /Manage account|Account|Alex Rivera/ })).first(), accept: heading("Account|Alex") }) },
  { id: "sync-question", rows: "S26 I24", rest: 480, open: (t) => account(t, { route: "#/today", paused: { kind: "ask", reason: "both" } }).then(() => t.tap(t.sheet().getByRole("button", { name: "Decide later" }), { settle: 700 })), step: (t, i) => (i % 2 ? { target: role(t, "button", "Decide later", t.sheet()), accept: dialogs(false) } : { target: role(t, "button", "Choose"), accept: dialogs(true) }) },
  { id: "review-build", rows: "S05 I04", reps: 6, rest: 600, open: setup(3), each: async (t) => { await setup(3)(t); await t.settle(1800); }, step: (t) => ({ target: role(t, "button", "Build my plan"), accept: when(() => /Accept plan/.test(document.querySelector("#root")?.innerText ?? "") || Boolean(document.querySelector("[aria-busy=true], .fs-primary[disabled]")) || /Building|Working/.test(document.querySelector(".fs-foot")?.innerText ?? "")) }) },
  // The split builder, with as much in it as anyone would put there.
  {
    id: "builder-pick", rows: "S27 I12", open: (t) => builder(t, "longLifts"),
    // Goblet Squat is in none of the days. The second tap takes it back.
    step: (t) => ({ target: listed(t, "goblet-squat"), accept: changes(() => [...document.querySelectorAll('[data-item="goblet-squat"]')].map((el) => el.getAttribute("aria-pressed")).join()) }),
  },
  { id: "builder-day-number", rows: "S27", rest: 420, open: (t) => builder(t, "longLifts"), step: (t, i) => ({ target: dayButton(t, i % 2 ? 1 : 2), accept: changes(() => document.querySelector('[role=group][aria-label="Days"] button[aria-label$="selected"]')?.getAttribute("aria-label")) }) },
  {
    id: "builder-finish-day", rows: "S27", reps: 10, rest: 520, open: (t) => builder(t, "long"), each: (t) => builder(t, "long"),
    step: (t) => ({ target: role(t, "button", "Finish and go to Day 6"), accept: when(() => /^Day 6/.test(document.querySelector('[role=group][aria-label="Days"] button[aria-label$="selected"]')?.getAttribute("aria-label") ?? "")) }),
  },
  {
    id: "builder-week", rows: "S27 I03", rest: 520, open: (t) => builder(t, "long"),
    step: (t, i) => (i % 2 ? { target: t.page.locator(".fl-back"), accept: when(() => Boolean(document.querySelector(".sb")) && !document.querySelector(".bw-days")) } : { target: t.page.locator(".sb-week"), accept: when(() => document.querySelectorAll(".bw-day").length === 6) }),
  },
  {
    id: "builder-review-sheet", rows: "S27 I05", rest: 520, open: (t) => builder(t, "uneven"),
    step: (t, i) => (i % 2 ? { target: role(t, "button", "Close", t.sheet()), accept: dialogs(false) } : { target: role(t, "button", "Review my week"), accept: dialogs(true) }),
  },
  {
    id: "builder-apply", rows: "S27 I19", rest: 620,
    open: async (t) => { await builder(t, "uneven"); await t.tap("Review my week", { settle: 800 }); },
    step: (t, i) => (i % 2 ? { target: t.sheet().locator(".rv-said .ui-status:not([inert])").getByRole("button", { name: "Undo" }).first(), accept: when(() => !document.querySelector(".rv-said .ui-status:not([inert]) button")) } : { target: t.sheet().locator(".rv-do").first(), accept: when(() => Boolean(document.querySelector(".rv-said .ui-status:not([inert]) button"))) }),
  },
  { id: "builder-move-day", rows: "I26 I20", rest: 620, open: async (t) => { await builder(t, "moving"); await t.tap("Reorder or remove"); }, each: async (t) => t.tap(t.page.locator(".bw-pick").first(), { settle: 200 }), step: (t) => ({ target: t.page.locator(".bw-pick").nth(2), accept: changes(() => [...document.querySelectorAll(".bw-day[data-item]")].map((el) => el.dataset.item).join()) }) },
  {
    id: "builder-save", rows: "S27", reps: 10, rest: 700, open: (t) => builder(t, "week"), each: (t) => builder(t, "week"),
    step: (t) => ({ target: role(t, "button", "Save plan"), accept: when(() => Boolean(document.querySelector(".ui-primary[aria-busy=true]")) || !document.querySelector(".bw-days")) }),
  },
];
