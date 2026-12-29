// Every screen and sheet, judged as a whole: targets, hits, names, contrast,
// cut text, sideways and empty travel. Also with insets and at 200 % text.
import { auditScreen } from "../audit.mjs";
import { account, passkey, answerOptions, refuse } from "./account-tools.mjs";

const envs = (e) => e.kind !== "reduced";
const S = [];
/** What must be on screen, so that no other screen is judged by mistake. */
const IS = {
  "setup-goal": "Choose your goal", "setup-priorities": "Muscle priorities|Set muscle priorities", "setup-all-muscles": "^All muscles", "setup-time": "Plan your time", "setup-weekdays": "Sunday|Sun\\b",
  "setup-equipment": "Equipment and effort", "setup-volume-short": "Add \\d+ min|Use Standard", "setup-stations": "Benches, racks", "setup-avoid": "^Exercises to avoid", "setup-review": "Accept plan",
  "today-fresh": "Start Upper", "today-month": "Start Upper", "today-eight-lifts": "Start Full body A", "today-long": "Start", "today-offers": "suggested set changes?|Your call", "today-active": "Resume workout", "today-deload": "Deload|deload", "today-block-end": "Start next block", "today-return": "Start Upper",
  "today-row-open": "in reserve", "today-deload-sheet": "Deload timing", "today-discard": "Discard this workout",
  "workout-fresh": "Log set 1", "workout-logging": "Log set 2", "workout-one-arm": "One side", "workout-unequal": "left[\\s\\S]*right", "workout-caution": "iscomfort", "workout-done": "of \\d+ sets logged", "workout-rest": "Rest\\s*\\d:", "workout-options": "options", "finish-early": "Finish early", "finish-all": "Finish workout\\?", "swap-in-workout": "Just today",
  "summary-partial": "finished", "summary-discomfort": "iscomfort", "summary-full": "finished", "summary-block-end": "Block complete", plan: "Workouts", "plan-swap": "Exclude", "plan-new": "Build a new plan", editor: "Save changes", "editor-day": "Remove day", "editor-reorder": "Done",
  history: "Week \\d", "history-exercises": "Latest top set|kg", "history-empty": "No workouts|first workout|nothing", "past-session": "kg", trend: "Total work", "settings-local": "Export backup", "settings-signed-in": "Alex Rivera|Backed up",
  welcome: "Create account", "welcome-invite-only": "Sign in", "sign-up": "Your name", "sign-up-cancelled": "Try again", "sign-in": "^Sign in", join: "Join Formline", "join-dead": "doesn’t work|no longer|invite", recover: "Create new passkey", account: "Delete account", people: "Maya Lin", "sync-question": "Choose what to keep",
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
  await t.seed(null);
  for (let i = 0; i < step; i++) await t.tap("Continue", { settle: 500 });
};
const first = (t) => t.page.locator("main .td-lineup summary, details.fl-target > summary").first();

// Setup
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
  await t.visible(t.button("Accept plan"), 15000);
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
screen("plan", "plan-new", "S16", ["I06"], async (t) => {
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
screen("account", "join-dead", "S22", [], async (t) => {
  await passkey(t, "refuse");
  await refuse(t, "code_invalid", 404);
  await account(t, { state: null, mode: "open", route: "#/join/abc" });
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
export default S;
