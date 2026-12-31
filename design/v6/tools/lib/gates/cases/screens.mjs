// Every screen and sheet, judged as a whole: targets, hits, names, contrast,
// cut text, sideways and empty travel. Also with insets and at 200 % text.
import { auditScreen } from "../audit.mjs";
import { lift, listed, open as builder } from "./builder.mjs";
import { account, passkey, answerOptions, refuse } from "./account-tools.mjs";

const envs = (e) => e.kind !== "reduced";
const S = [];
/** What must be on screen, so that no other screen is judged by mistake. */
const IS = {
  "setup-start": "Build my own split|Build from scratch", "setup-goal": "Choose your goal", "setup-priorities": "Muscle priorities|Set muscle priorities", "setup-all-muscles": "^All muscles", "setup-time": "Plan your time", "setup-weekdays": "Sunday|Sun\\b",
  "setup-equipment": "Equipment and effort", "setup-volume-short": "Add \\d+ min|Use Standard", "setup-stations": "Benches, racks", "setup-avoid": "^Exercises to avoid", "setup-review": "Save plan",
  "today-fresh": "Start Upper", "today-month": "Start Upper", "today-eight-lifts": "Start Full body A", "today-long": "Start", "today-offers": "suggested set changes?|Your call", "today-active": "Resume workout", "today-deload": "Deload|deload", "today-block-end": "Start next block", "today-return": "Start Upper",
  "today-row-open": "in reserve", "today-deload-sheet": "Deload timing", "today-discard": "Discard this workout",
  "workout-fresh": "Log set 1", "workout-logging": "Log set 2", "workout-one-arm": "One side", "workout-unequal": "left[\\s\\S]*right", "workout-caution": "iscomfort", "workout-done": "of \\d+ sets logged", "workout-rest": "Rest\\s*\\d:", "workout-options": "options", "finish-early": "Finish early", "finish-all": "Finish workout\\?", "swap-in-workout": "This workout",
  "summary-partial": "finished", "summary-discomfort": "iscomfort", "summary-full": "finished", "summary-block-end": "Block complete", plan: "Workouts", "plan-swap": "in future plans", "plan-new": "start your new plan", editor: "Save changes", "editor-day": "Remove day", "editor-reorder": "Done",
  history: "Week \\d", "history-exercises": "Latest top set|kg", "history-empty": "No workouts|first workout|nothing", "past-session": "kg", trend: "Total work", "settings-local": "Export backup", "settings-signed-in": "Alex Rivera|Backed up",
  welcome: "Create account", "welcome-invite-only": "Sign in", "sign-up": "Your name", "sign-up-cancelled": "Try again", "sign-in": "^Sign in", join: "Join Formline|invited you to Formline", "join-dead": "doesn’t work|no longer|invite", recover: "Create new passkey", account: "Delete account", people: "Maya Lin", "sync-question": "Choose what to keep",
  "builder-days": "How many days", "builder-setup-resume": "Resume split", "builder-start-over": "Keep draft", "builder-template": "It names the days|Choose a template", "builder-empty": "Tap a lift to add", "builder-picked": "Review day", "builder-search": "Adding to", "builder-muscle": "All muscles", "builder-day": "Finish and go to Day 2", "builder-day-done": "Go to Day 2", "builder-last-day": "Finish & review week",
  "builder-order": "Choose a number for", "builder-menu": "Rename this day", "builder-name": "Save name", "builder-copy": "Copy lifts into", "builder-lift": "Smallest weight increase", "builder-lift-move": "goes last", "builder-lift-swap": "Same movement", "builder-lift-moved": "moved to",
  "builder-week": "Started[\\s\\S]*Save plan", "builder-week-full": "Review my week", "builder-week-dated": "Mon|Tue", "builder-week-edit": "Tap a day to move it", "builder-week-place": "Tap its new place", "builder-week-moved": "is now", "builder-week-removed": "removed", "builder-week-muscle": "direct sets? a week", "builder-week-stopped": "or remove the day",
  "builder-review": "Keep it as it is", "builder-review-applied": "Undo", "builder-review-kept": "Suggest again", "builder-review-quiet": "Nothing (else )?to suggest", "builder-replace": "Replace your plan",
};
/** row, further rows for the targets, how to get there. */
const screen = (owner, id, row, also, open) =>
  S.push({
    id: `screen-${id}`,
    owner,
    title: `Whole screen: ${id}`,
    envs,
    async run(t) {
      await open(t);
      await t.settle(450);
      const words = await t.page.evaluate(() => ([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.querySelector("#root")).innerText);
      if (!IS[id] || !new RegExp(IS[id], "im").test(words)) throw new Error(`Not on “${id}”. The screen says: ${words.replace(/\s+/g, " ").slice(0, 120)}`);
      await auditScreen(t, id, row, { also });
    },
  });
const setupTo = async (t, step) => {
  await t.steps();
  for (let i = 0; i < step; i++) await t.tap("Continue", { settle: 500 });
};
const first = (t) => t.page.locator("main .td-lineup summary, details.fl-target > summary").first();

// Setup
screen("setup", "setup-start", "S01", ["I05"], (t) => t.seed(null));
screen("setup", "setup-goal", "S01", ["I13", "I15"], (t) => setupTo(t, 0));
screen("setup", "setup-priorities", "S02", ["I12"], (t) => setupTo(t, 1));
screen("setup", "setup-all-muscles", "S02", ["I11"], async (t) => {
  await setupTo(t, 1);
  await t.tap(/^Adjust all muscles/);
});
screen("setup", "setup-time", "S03", ["I07"], (t) => setupTo(t, 2));
screen("setup", "setup-weekdays", "S03", ["I12", "I15", "I10"], async (t) => {
  await setupTo(t, 2);
  await t.tap(t.page.getByRole("switch", { name: /Choose weekdays/ }));
});
screen("setup", "setup-equipment", "S04", ["I14", "I13"], (t) => setupTo(t, 3));
screen("setup", "setup-volume-short", "S04", ["I13"], async (t) => {
  await setupTo(t, 3);
  await t.tap(t.page.locator(".fs-vol-option").filter({ hasText: "High" }));
  await t.settle(1500);
  await t.page.getByRole("region", { name: "Volume time warning" }).scrollIntoViewIfNeeded().catch(() => {});
});
screen("setup", "setup-stations", "S04", ["I14"], async (t) => {
  await setupTo(t, 3);
  await t.tap(/^Benches, racks|stations/i);
});
screen("setup", "setup-avoid", "S04", ["I16", "I14"], async (t) => {
  await setupTo(t, 3);
  await t.tap(/^Exercises to avoid/);
});
screen("setup", "setup-review", "S05", [], async (t) => {
  await setupTo(t, 3);
  await t.settle(1500);
  await t.tap("Build my plan", { settle: 0 });
  await t.visible(t.button("Save plan"), 15000);
});
// Today
for (const [name, state] of [["today-fresh", "fresh"], ["today-month", "month"], ["today-eight-lifts", "eightLifts"], ["today-long", "long"], ["today-offers", "offers"]])
  screen("today", name, "S06", ["I02"], (t) => t.seed(state));
for (const [name, state] of [["today-active", "workoutLogging"], ["today-deload", "deload"], ["today-block-end", "complete"], ["today-return", "returnGap"]])
  screen("today", name, "S07", [], (t) => t.today(state));
screen("today", "today-row-open", "S06", ["I21"], async (t) => {
  await t.seed("month");
  await t.tap(first(t));
});
screen("today", "today-deload-sheet", "S07", ["I05"], async (t) => {
  await t.seed("month");
  await t.tap(t.page.locator("[data-deload]").or(t.page.getByRole("button", { name: /Deload/ })));
});
screen("today", "today-discard", "S07", ["I06"], async (t) => {
  await t.today("workoutLogging");
  await t.tap("Discard workout");
});
// Workout
for (const [name, state, row] of [["workout-fresh", "workoutFresh", "S08"], ["workout-logging", "workoutLogging", "S08"], ["workout-one-arm", "workoutUnequal", "S09"], ["workout-caution", "workoutDiscomfort", "S09"], ["workout-done", "workoutComplete", "S10"]])
  screen("workout", name, row, ["I09", "I11", "I17"], async (t) => {
    await t.seed(state, { route: "#/workout" });
    if (state === "workoutUnequal") await t.tap(/^Next · /, { settle: 600 });
  });
screen("workout", "workout-unequal", "S09", ["I09", "I11"], async (t) => {
  await t.seed("workoutUnequal", { route: "#/workout" });
  await t.tap(/^Next · /, { settle: 600 });
  await t.tap(/^Unequal/);
});
screen("workout", "workout-rest", "S09", ["I18"], (t) => t.seed("workoutResting", { route: "#/workout", restRemainingMs: 170_000 }));
screen("workout", "workout-options", "S08", ["I05"], async (t) => {
  await t.seed("workoutLogging", { route: "#/workout" });
  await t.tap("Set options");
});
screen("workout", "finish-early", "S10", ["I23"], async (t) => {
  await t.seed("workoutLogging", { route: "#/workout" });
  await t.tap("Finish");
});
screen("workout", "finish-all", "S10", ["I23"], async (t) => {
  await t.seed("workoutComplete", { route: "#/workout" });
  await t.tap(/^Finish/);
});
screen("workout", "swap-in-workout", "S12", ["I22"], async (t) => {
  await t.seed("workoutFresh", { route: "#/workout" });
  await t.tap("Set options");
  await t.tap(/^Swap exercise/);
});
screen("history", "summary-partial", "S11", [], (t) => t.seed("summaryPartial", { route: `#/summary/${t.fx.meta.partialSessionId}` }));
screen("history", "summary-discomfort", "S11", [], (t) => t.seed("summaryDiscomfort", { route: `#/summary/${t.fx.meta.discomfortSessionId}` }));
for (const [name, state] of [["summary-full", "month"], ["summary-block-end", "complete"]])
  screen("history", name, "S11", [], async (t) => {
    await t.seed(state);
    const id = (await t.state()).history.findLast((s) => s.entries.every((e) => e.sets.every((q) => q && (q.reps ?? 0) > 0)) || state === "complete").id;
    await t.seed(state, { route: `#/summary/${id}` });
  });
// Plan
screen("plan", "plan", "S16", ["I21"], (t) => t.seed("month", { route: "#/plan" }));
screen("plan", "plan-swap", "S12", ["I22", "I15"], async (t) => {
  await t.seed("month", { route: "#/plan" });
  await t.tap(/^Swap /);
});
screen("plan", "plan-new", "S16", [], async (t) => {
  await t.seed("month", { route: "#/plan" });
  await t.tap("New plan");
});
screen("plan", "editor", "S17", ["I20"], (t) => t.seed("month", { route: "#/edit" }));
screen("plan", "editor-day", "S17", ["I10"], async (t) => {
  await t.seed("month", { route: "#/edit" });
  await t.tap(t.page.locator(".fs-session"));
  await t.tap(t.sheet().getByRole("button", { name: / sets? · / }));
});
screen("plan", "editor-reorder", "S17", ["I20"], async (t) => {
  await t.seed("month", { route: "#/edit" });
  await t.tap("Reorder");
});
// History
screen("history", "history", "S13", ["I11", "I03"], (t) => t.seed("long", { route: "#/history" }));
screen("history", "history-exercises", "S13", ["I11"], (t) => t.seed("long", { route: "#/exercises" }));
screen("history", "history-empty", "S13", ["I24"], (t) => t.seed("fresh", { route: "#/history" }));
screen("history", "past-session", "S14", [], (t) => t.seed("month", { route: `#/session/${t.fx.meta.latestSessionId}` }));
screen("history", "trend", "S15", ["I08"], (t) => t.seed("month", { route: `#/exercise/${t.fx.meta.firstTrendExerciseId}` }));
// Settings and accounts
screen("account", "settings-local", "S18", [], (t) => t.seed("month", { route: "#/settings" }));
screen("account", "settings-signed-in", "S18", [], (t) => account(t, { route: "#/settings" }));
screen("account", "welcome", "S19", [], (t) => account(t, { state: null, mode: "open", route: "#/today" }));
screen("account", "welcome-invite-only", "S19", [], (t) => account(t, { state: null, mode: "closed", route: "#/today" }));
screen("account", "sign-up", "S20", ["I16"], (t) => account(t, { state: null, mode: "open", route: "#/create" }));
screen("account", "sign-up-cancelled", "S20", ["I25"], async (t) => {
  await passkey(t, "refuse");
  await answerOptions(t);
  await account(t, { state: null, mode: "open", route: "#/create" });
  await t.page.getByRole("textbox", { name: "Your name" }).fill("Alex");
  await t.tap("Create account");
  await t.visible(t.page.getByRole("alert"));
});
screen("account", "sign-in", "S21", [], (t) => account(t, { state: null, mode: "open", route: "#/signin" }));
screen("account", "join", "S22", [], (t) => account(t, { state: null, mode: "open", route: "#/join/abc" }));
/** Newer versions say so as soon as the link is opened, without a form. */
const deadOnOpening = async (t) => Boolean(await t.page.getByRole("heading", { name: /doesn’t work/ }).count());
screen("account", "join-dead", "S22", [], async (t) => {
  await passkey(t, "refuse");
  await refuse(t, "code_invalid", 404);
  await t.page.route("**/api/join/invite", (route) => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "code_invalid" }) }));
  await account(t, { state: null, mode: "open", route: "#/join/abc" });
  await t.settle(600);
  if (await deadOnOpening(t)) return;
  await t.page.getByRole("textbox", { name: "Your name" }).fill("Alex");
  await t.tap("Create passkey and join", { settle: 700 });
});
screen("account", "recover", "S23", [], (t) => account(t, { state: null, mode: "open", route: "#/recover/abc" }));
screen("account", "account", "S24", ["I24"], async (t) => {
  await account(t, { route: "#/account" });
  await t.visible(t.button("Delete account"));
});
screen("account", "people", "S25", ["I15"], async (t) => {
  await account(t, { route: "#/people" });
  await t.visible(t.page.getByText("Maya Lin"));
});
screen("account", "sync-question", "S26", [], async (t) => {
  await account(t, { route: "#/today", paused: { kind: "ask", reason: "both" } });
  await t.visible(t.sheet());
});
// The split builder
const review = async (t, draft = "uneven") => { await builder(t, draft); await t.tap(t.page.getByRole("button", { name: "Review my week" }), { settle: 800 }); };
const weekDay = (t, n) => t.page.locator(`.bw-day[data-item="day-${n}"]`);
const reorder = async (t) => { await builder(t, "moving"); await t.tap("Reorder or remove"); };
const openLift = async (t) => { await builder(t, "day"); await t.tap(lift(t, "Cable Curl"), { settle: 600 }); };
const filter = (t, name) => t.tap(t.page.getByRole("radiogroup", { name: "Find lifts by" }).locator("label").filter({ hasText: name }));
const B = (id, also, open) => screen("builder", `builder-${id}`, "S27", also, open);
B("days", ["I05"], async (t) => { await t.seed(null); await t.tap(/^(Build my own|Build from scratch)/); });
B("setup-resume", [], (t) => t.seed(null, { draft: "states" }));
B("start-over", ["I06"], async (t) => { await t.seed(null, { draft: "states" }); await t.tap("Delete draft"); });
B("template", ["I05"], async (t) => {
  await t.seed(null);
  // Newer builds list the templates straight from the first screen.
  const direct = t.page.getByRole("button", { name: "Start with a template" });
  if (await direct.count()) return t.tap(direct);
  await t.tap(/^Build my own/);
  await t.tap(t.sheet().getByRole("button", { name: "Use a template" }));
});
B("empty", ["I11", "I12"], (t) => builder(t, "blank"));
B("picked", ["I12"], async (t) => { await builder(t, "blank"); await t.tap(listed(t, "barbell-bench-press")); await t.tap(listed(t, "seated-cable-row")); });
B("search", ["I16"], async (t) => { await builder(t, "blank"); await filter(t, /^Search$/); await t.page.getByRole("searchbox", { name: "Search lifts" }).fill("curl"); });
B("muscle", ["I11"], async (t) => { await builder(t, "blank"); await filter(t, /^Muscle$/); await t.tap(t.page.getByRole("group", { name: "Muscle" }).getByRole("button", { name: "Back" })); });
B("day", [], (t) => builder(t, "day"));
B("day-done", [], (t) => builder(t, "dayDone"));
B("last-day", [], (t) => builder(t, "lastDay"));
B("order", ["I20"], async (t) => { await builder(t, "day"); await t.tap("Reorder"); await t.tap(lift(t, "Cable Curl")); });
B("menu", ["I05"], async (t) => { await builder(t, "copying"); await t.tap("Day options"); });
B("name", ["I16"], async (t) => { await builder(t, "day"); await t.tap(/^Rename /); });
B("copy", ["I26", "I05"], async (t) => { await builder(t, "copying"); await t.tap(/^Copy from…/); });
B("lift", ["I10"], openLift);
B("lift-swap", ["I22"], async (t) => { await openLift(t); await t.tap(t.sheet().getByRole("button", { name: "Swap", exact: true })); });
B("lift-move", ["I26"], async (t) => { await openLift(t); await t.tap(t.sheet().getByRole("button", { name: "Move to day" })); });
B("lift-moved", ["I26", "I19"], async (t) => { await builder(t, "moving"); await t.tap(weekDay(t, 1).getByRole("button"), { settle: 700 }); await t.tap(lift(t, "Cable Curl"), { settle: 600 }); await t.tap(t.sheet().getByRole("button", { name: "Move to day" })); await t.tap(t.sheet().getByRole("button", { name: /Lower A/ }), { settle: 700 }); });
B("week", [], (t) => builder(t, "states"));
B("week-full", [], (t) => builder(t, "week"));
B("week-dated", ["I26"], (t) => builder(t, "movingDated"));
B("week-edit", ["I26", "I20"], reorder);
B("week-place", ["I26", "I20"], async (t) => { await reorder(t); await t.tap(weekDay(t, 1).locator(".bw-pick")); });
B("week-moved", ["I26", "I19"], async (t) => { await reorder(t); await t.tap(weekDay(t, 1).locator(".bw-pick")); await t.tap(weekDay(t, 3).locator(".bw-pick"), { settle: 700 }); });
B("week-removed", ["I26", "I19"], async (t) => { await reorder(t); await t.tap(weekDay(t, 2).getByRole("button", { name: /^Remove / }), { settle: 700 }); });
B("week-muscle", ["I05"], async (t) => { await builder(t, "week"); await t.tap(t.page.locator('[data-muscle="biceps"]')); });
B("week-stopped", ["I24"], async (t) => { await builder(t, "states"); await t.tap("Save plan"); });
B("review", ["I05"], (t) => review(t));
B("review-applied", ["I19"], async (t) => { await review(t); await t.tap(t.sheet().locator(".rv-do"), { settle: 700 }); });
B("review-kept", ["I21"], async (t) => { await review(t); await t.tap(t.sheet().getByRole("button", { name: /^Keep it as it is/ }), { settle: 600 }); await t.tap(t.sheet().locator("summary").filter({ hasText: "Kept as it is" })); });
B("review-quiet", [], (t) => review(t, "quiet"));
B("replace", ["I06"], async (t) => { await builder(t, "undone", { state: "month" }); await t.tap("Save plan"); });
export default S;
