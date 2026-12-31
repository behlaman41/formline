// Data-driven scene definitions for Formline stills and motion interactions.
//
// Selectors intentionally prefer ARIA roles and visible names over CSS class
// names so scenes survive UI restyling and structural refactors.
//
// To add a still scene: append an object to `buildStillScenes(meta)`.
// To add a motion scene: append an object to `buildMotionScenes(meta)`.

const MAIN_NAV = { role: "navigation", name: "Main" };
const DIALOG = { role: "dialog" };
// A lift row on Today. The first form is the build before the redesign, the
// second the one after, so the same scene captures both.
const TODAY_ROW =
  "details.fl-target > summary, li[data-item] > details > summary";

/** From lift 1, which is done, to the one-arm lift, and its two sides open. */
const ONE_ARM = [
  { waitVisible: { role: "button", name: /^Next · / } },
  { tap: { role: "button", name: /^Next · / }, afterMs: 500 },
  { tap: [{ role: "button", name: "Unequal" }, { role: "radio", name: "Unequal" }], afterMs: 220 },
];

// The split builder. Its drafts are made in lib/drafts.mjs.
const OWN = { role: "button", name: /^(Build my own|Build from scratch)/ };
const LIFTS_BY = { role: "radiogroup", name: "Find lifts by" };
const pickLift = (id) => ({ tap: { fallbackCss: `[data-pane] button[data-item="${id}"]` }, afterMs: 260 });
const weekDay = (n, inside) => ({ fallbackCss: `.bw-day[data-item="day-${n}"] ${inside}` });
const REVIEW = { tap: { role: "button", name: "Review my week" }, afterMs: 700 };
const APPLY = { fallbackCss: "dialog[open] .rv-do" };
const REORDER = { tap: { role: "button", name: "Reorder or remove" }, afterMs: 400 };
const CURL = { tap: { role: "button", name: /^Cable Curl/ }, afterMs: 500 };

function builderStills() {
  const still = (id, title, draft, setup = [], more = {}) => ({ id: `still-builder-${id}`, title: `Split builder: ${title}`, fixture: "new", draft, route: "#/build", setup, ...more });
  const scenes = [
    still("setup", "The way in from Setup", null, [{ waitVisible: OWN }], { route: "#/today" }),
    still("days", "How many days", null, [{ tap: OWN, afterMs: 500 }, { waitVisible: DIALOG }], { route: "#/today" }),
    still("plan", "The way in from Plan", null, [{ tap: { role: "button", name: "New plan" }, afterMs: 500 }, { waitVisible: OWN }], { fixture: "month", route: "#/plan" }),
    still("resume", "A draft waits on the first screen", "states", [{ waitVisible: { role: "button", name: /^Resume split/ } }], { route: "#/today" }),
    still("empty", "First day, empty", "blank"),
    still("picking", "Picking lifts", "blank", [pickLift("barbell-bench-press"), pickLift("seated-cable-row"), pickLift("lat-pulldown")]),
    still("shape", "A named day with its shortlist", "blank", [{ tap: { role: "button", name: "Upper" }, afterMs: 400 }, pickLift("barbell-bench-press")]),
    still("search", "Searching for a lift", "blank", [{ tap: { role: "radio", name: "Search", within: LIFTS_BY }, afterMs: 300 }, { fill: { target: { role: "searchbox", name: "Search lifts" }, value: "curl" }, afterMs: 300 }]),
    still("day", "A day with lifts", "day"),
    still("day-long", "A day with twelve lifts", "long"),
    still("lift", "One lift", "day", [CURL]),
    still("lift-move", "Moving a lift to another day", "day", [CURL, { tap: { role: "button", name: "Move to day", within: DIALOG }, afterMs: 400 }]),
    still("copy", "Copy a day", "copying", [{ tap: { role: "button", name: /^Copy from/ }, afterMs: 500 }]),
    still("next-day", "The day after a finished one", "day", [{ tap: { role: "button", name: "Finish and go to Day 2" }, afterMs: 700 }]),
    still("last-day", "The last day", "lastDay"),
    still("resumed", "A draft that was resumed", "longLifts", [{ tap: { role: "button", name: /^Resume split/ }, afterMs: 900 }], { route: "#/today" }),
    still("week", "Week with every state of a day", "states"),
    still("week-done", "Week, all finished", "week"),
    still("week-dated", "Week on weekdays", "movingDated"),
    still("week-bottom", "Week, the end of the page", "week", [{ scrollContainer: { css: "[data-pane]", y: 9999 }, afterMs: 200 }]),
    still("reorder", "Order of the days, one picked", "moving", [REORDER, { tap: weekDay(1, ".bw-pick"), afterMs: 300 }]),
    still("moved", "A day moved, with Undo", "moving", [REORDER, { tap: weekDay(1, ".bw-pick"), afterMs: 300 }, { tap: weekDay(3, ".bw-pick"), afterMs: 800 }]),
    still("removed", "A day removed, with Undo", "moving", [REORDER, { tap: { role: "button", name: "Remove Lower A" }, afterMs: 800 }]),
    still("save-stopped", "Save with an empty day", "states", [{ tap: { role: "button", name: "Save plan" }, afterMs: 400 }]),
    still("review", "Review with suggestions", "uneven", [REVIEW]),
    still("review-applied", "A suggestion applied, with Undo", "uneven", [REVIEW, { tap: APPLY, afterMs: 700 }]),
    still("review-kept", "A suggestion kept as it is", "uneven", [REVIEW, { tap: { role: "button", name: /^Keep it as it is/, within: DIALOG }, afterMs: 600 }]),
    still("review-undone", "After Undo", "uneven", [REVIEW, { tap: APPLY, afterMs: 700 }, { tap: { role: "button", name: "Undo", within: DIALOG }, afterMs: 700 }]),
    still("review-quiet", "Nothing left to suggest", "quiet", [REVIEW]),
    still("replace", "Saving beside a plan", "undone", [{ tap: { role: "button", name: "Save plan" }, afterMs: 500 }], { fixture: "month" }),
    still("saved", "Today after Save plan", "undone", [{ tap: { role: "button", name: "Save plan" }, afterMs: 1500 }, { waitVisible: { role: "button", name: /^Start Upper A/ } }]),
  ];
  const large = ["setup", "resume", "empty", "picking", "day", "last-day", "week", "reorder", "moved", "review", "review-applied", "copy"];
  return [...scenes, ...scenes.filter(({ id }) => large.some((x) => id === `still-builder-${x}`)).map((scene) => ({ ...scene, id: `${scene.id}-text200`, title: `${scene.title}, at 200 % text`, textScale: 2 }))];
}

function builderMotions() {
  const film = (id, title, draft, setup, target, settleWaitMs = 600) => ({ id: `motion-builder-${id}`, title: `Split builder: ${title}`, fixture: "new", draft, route: "#/build", setup, action: { kind: "tap", target }, settleWaitMs });
  return [
    film("pick", "Pick a lift", "blank", [], { fallbackCss: '[data-pane] button[data-item="barbell-bench-press"]' }),
    film("finish-day", "Finish a day", "day", [], { role: "button", name: "Finish and go to Day 2" }, 800),
    film("week", "Open Week", "day", [], { fallbackCss: ".sb-week" }),
    film("move-day", "Move a day", "moving", [REORDER, { tap: weekDay(1, ".bw-pick"), afterMs: 300 }], weekDay(3, ".bw-pick"), 900),
    film("review-sheet", "Open the review", "uneven", [], { role: "button", name: "Review my week" }, 700),
    film("apply", "Apply a suggestion", "uneven", [REVIEW], APPLY, 800),
    film("save", "Save plan", "undone", [], { role: "button", name: "Save plan" }, 1100),
  ];
}

/** The four steps of a first plan come after the question how to start. Builds
 *  up to 0.9.0 begin with them. */
const SUGGEST = { tap: { role: "button", name: /^(Suggest a plan|Get a personalized split)/ }, ifThere: true, afterMs: 500 };
const inSteps = ({ fixture, route, setup = [], action }) =>
  fixture === "new" &&
  route === "#/today" &&
  [...setup.map((step) => step.tap ?? step.waitVisible), action?.target].some(
    (target) => target && (target.name === "Continue" || ["radio", "switch"].includes(target.role) || String(target.name).includes("Choose your goal")),
  );
const pastStart = (scenes) =>
  scenes.map((scene) => (inSteps(scene) ? { ...scene, setup: [SUGGEST, ...(scene.setup ?? [])] } : scene));

/**
 * Every still screen & state to capture at each viewport size, browser, and theme.
 */
export function buildStillScenes(meta) {
  const sessionRoute = `#/session/${meta.latestSessionId}`;
  const trendRoute = `#/exercise/${meta.firstTrendExerciseId}`;

  return pastStart([
    // --- Setup steps ---
    {
      id: "still-setup-goal",
      title: "Setup: Choose your goal",
      fixture: "new",
      route: "#/today",
      setup: [{ waitVisible: { role: "heading", name: /Choose your goal/i } }],
    },
    {
      id: "still-setup-priorities",
      title: "Setup: Muscle priorities",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "heading", name: /muscle priorities|Specialize/i } },
      ],
    },
    {
      id: "still-setup-time",
      title: "Setup: Plan your time",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "heading", name: /Plan your time/i } },
      ],
    },
    {
      id: "still-setup-equipment",
      title: "Setup: Equipment and effort",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "heading", name: /Equipment and effort/i } },
      ],
    },
    {
      id: "still-setup-volume",
      title: "Setup: Training volume levels",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { scrollTo: { role: "heading", name: /Training volume/i } },
      ],
    },
    {
      id: "still-setup-review",
      title: "Setup: Plan review",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Build my plan" }, afterMs: 220 },
        { waitVisible: { role: "button", name: "Save plan" } },
      ],
    },

    // --- Plan editor ---
    {
      id: "still-plan-editor",
      title: "Plan editor (existing plan)",
      fixture: "month",
      route: "#/edit",
      setup: [{ waitVisible: { role: "button", name: "Save changes" } }],
    },
    {
      id: "still-plan-editor-day",
      title: "Plan editor: Day sheet",
      fixture: "month",
      route: "#/edit",
      setup: [
        { waitVisible: { role: "button", name: "Save changes" } },
        {
          tap: [
            { role: "button", name: /exercises?/i },
            { fallbackCss: ".fs-session" },
          ],
          afterMs: 260,
        },
        { waitVisible: DIALOG },
      ],
    },

    // --- Today ---
    {
      id: "still-today-fresh",
      title: "Today: Fresh new user",
      fixture: "fresh",
      route: "#/today",
      setup: [{ waitVisible: { role: "button", name: /^Start / } }],
    },
    {
      id: "still-today-midblock",
      title: "Today: Mid-block (1 month)",
      fixture: "month",
      route: "#/today",
      setup: [{ waitVisible: { role: "button", name: /^Start / } }],
    },
    {
      id: "still-today-insets",
      title: "Today: Mid-block with 47/34 safe-area insets",
      fixture: "month",
      route: "#/today",
      insets: { top: 47, bottom: 34 },
      setup: [{ waitVisible: { role: "button", name: /^Start / } }],
    },
    {
      id: "still-today-active",
      title: "Today: Active workout in progress",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        {
          tap: [
            { role: "button", name: /Today/i },
            { role: "link", name: /Today/i },
          ],
          afterMs: 260,
        },
        {
          waitVisible: [
            { role: "button", name: /^Resume/i },
            { role: "button", name: /Continue workout/i },
          ],
        },
      ],
    },
    {
      id: "still-today-deload",
      title: "Today: Deload week",
      fixture: "deload",
      route: "#/today",
      setup: [{ waitVisible: { role: "button", name: /^Start / } }],
    },
    {
      id: "still-today-complete",
      title: "Today: Block complete",
      fixture: "complete",
      route: "#/today",
      setup: [{ waitVisible: { role: "button", name: /Start next block/i } }],
    },
    {
      id: "still-today-return-gap",
      title: "Today: Return after 14-day gap",
      fixture: "returnGap",
      route: "#/today",
      setup: [{ waitVisible: { role: "button", name: /^Start / } }],
    },
    {
      id: "still-today-offers",
      title: "Today: With volume offers",
      fixture: "offers",
      route: "#/today",
      setup: [
        { waitVisible: { role: "button", name: /^Start / } },
        {
          scrollTo: [
            { role: "button", name: /Add one set|Remove one set/i },
            { role: "heading", name: /Suggested set changes|Your call/i },
          ],
        },
      ],
    },
    {
      id: "still-today-preview",
      title: "Today: Day 2 preview sheet",
      fixture: "month",
      route: "#/today",
      setup: [
        { waitVisible: { role: "button", name: /^Start / } },
        {
          tap: [
            { role: "button", name: /Day 2|Lower/i },
            { role: "button", name: /Workouts/i },
          ],
          afterMs: 260,
        },
        { waitVisible: DIALOG },
      ],
    },

    // --- Extra Setup states ---
    {
      id: "still-setup-priorities-selected",
      title: "Setup: Priorities with muscles selected",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        {
          tap: {
            role: "button",
            name: /^Chest/i,
            within: { role: "group", name: "Priority muscles" },
          },
          afterMs: 140,
        },
        {
          tap: {
            role: "button",
            name: /^Rear delts/i,
            within: { role: "group", name: "Priority muscles" },
          },
          afterMs: 140,
        },
      ],
    },
    {
      id: "still-setup-time-weekdays",
      title: "Setup: Time with weekdays chosen",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        {
          tap: { role: "switch", name: /Choose weekdays|Specific days/i },
          afterMs: 220,
        },
      ],
    },
    {
      id: "still-setup-volume-high",
      title: "Setup: High volume shortfall & remedies",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { scrollTo: { role: "radiogroup", name: "Training volume" } },
        {
          tap: {
            role: "radio",
            name: /^High/i,
            within: { role: "radiogroup", name: "Training volume" },
          },
          afterMs: 320,
        },
      ],
    },

    // The planner answers within a few frames here, so its question is held back.
    {
      id: "still-setup-calculating",
      title: "Setup: Volume while sets are being worked out",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        // Numbers for the first choice are known. Then another number of days.
        { tap: { role: "button", name: "Continue" }, afterMs: 1500 },
        { tap: { fallbackCss: ".fs-nav button, .fs-back" }, afterMs: 600 },
        { tap: { role: "radio", name: /^5/, within: { role: "radiogroup", name: "Days per week" } }, afterMs: 400 },
        { holdWorker: 15000 },
        { tap: { role: "button", name: "Continue" }, afterMs: 900 },
      ],
    },
    {
      id: "still-setup-building",
      title: "Setup: Building the plan",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" }, afterMs: 1500 },
        { holdWorker: 15000 },
        { tap: { role: "button", name: "Build my plan" }, afterMs: 700 },
      ],
    },

    // --- Workout ---
    {
      id: "still-workout-fresh",
      title: "Workout: Set 1 fresh (0 logged)",
      fixture: "workoutFresh",
      route: "#/workout",
      setup: [{ waitVisible: { role: "button", name: /^Log set 1/ } }],
    },
    {
      id: "still-workout-logging",
      title: "Workout: Set 2 logging (1 of 4 logged)",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [{ waitVisible: { role: "button", name: /^Log set 2/ } }],
    },
    {
      id: "still-workout-resting",
      title: "Workout: Rest timer active (Set 2 of 4)",
      fixture: "workoutResting",
      restRemainingMs: 85_000,
      route: "#/workout",
      setup: [{ waitVisible: { role: "timer" } }],
    },
    {
      id: "still-workout-last-set",
      title: "Workout: Final set (Set 4 of 4)",
      fixture: "workoutLastSet",
      route: "#/workout",
      setup: [{ waitVisible: { role: "button", name: /^Log set 4/ } }],
    },
    {
      id: "still-workout-discomfort",
      title: "Workout: Discomfort caution on lift",
      fixture: "workoutDiscomfort",
      route: "#/workout",
      setup: [{ waitVisible: { role: "button", name: /^Log set / } }],
    },
    {
      id: "still-workout-ending-early",
      title: "Workout: Ending early dialog",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        { tap: { role: "button", name: "Finish", exact: true }, afterMs: 260 },
        { waitVisible: DIALOG },
      ],
    },

    // --- Finish & summary ---
    {
      id: "still-workout-finish",
      title: "Workout: Finish complete dialog",
      fixture: "workoutComplete",
      route: "#/workout",
      setup: [
        {
          tap: [
            { role: "button", name: "Finish workout" },
            { role: "button", name: "Finish", exact: true },
          ],
          afterMs: 260,
        },
        { waitVisible: DIALOG },
      ],
    },
    {
      id: "still-summary",
      title: "Workout summary (full)",
      fixture: "month",
      route: `#/summary/${meta.latestSessionId}`,
      setup: [{ waitVisible: { role: "heading", level: 1 } }],
    },
    {
      id: "still-summary-block-end",
      title: "Workout summary (last workout of a block)",
      fixture: "complete",
      route: `#/summary/${meta.blockEndSessionId}`,
      setup: [{ waitVisible: { role: "region", name: "Block complete" } }],
    },
    {
      id: "still-summary-partial",
      title: "Workout summary (partial finish)",
      fixture: "summaryPartial",
      route: `#/summary/${meta.partialSessionId}`,
      setup: [{ waitVisible: { role: "heading", level: 1 } }],
    },
    {
      id: "still-summary-discomfort",
      title: "Workout summary (with discomfort)",
      fixture: "summaryDiscomfort",
      route: `#/summary/${meta.discomfortSessionId}`,
      setup: [{ waitVisible: { role: "heading", level: 1 } }],
    },

    // --- History ---
    {
      id: "still-history-empty",
      title: "History: Empty state",
      fixture: "fresh",
      route: "#/history",
      setup: [{ waitVisible: { role: "heading", name: "History" } }],
    },
    {
      id: "still-history-workouts",
      title: "History: Workouts (1 month)",
      fixture: "month",
      route: "#/history",
      setup: [{ waitVisible: { role: "heading", name: "History" } }],
    },
    {
      id: "still-history-long",
      title: "History: Workouts (long log)",
      fixture: "long",
      route: "#/history",
      setup: [{ waitVisible: { role: "heading", name: "History" } }],
    },
    {
      id: "still-history-exercises",
      title: "History: Exercises",
      fixture: "month",
      route: "#/exercises",
      setup: [{ waitVisible: { role: "heading", name: "History" } }],
    },
    {
      id: "still-history-session",
      title: "History: Past session",
      fixture: "month",
      route: sessionRoute,
      setup: [{ waitVisible: { role: "heading", level: 1 } }],
    },
    {
      id: "still-history-trend",
      title: "History: Exercise trend (Weight)",
      fixture: "month",
      route: trendRoute,
      setup: [{ waitVisible: { role: "slider" } }],
    },
    {
      id: "still-history-trend-work",
      title: "History: Exercise trend (Total work)",
      fixture: "month",
      route: trendRoute,
      setup: [
        { waitVisible: { role: "slider" } },
        {
          tap: [
            { role: "radio", name: /Total work/i },
            { role: "button", name: /Total work/i },
          ],
          afterMs: 180,
        },
      ],
    },

    // --- Plan ---
    {
      id: "still-plan",
      title: "Plan tab",
      fixture: "month",
      route: "#/plan",
      setup: [
        {
          waitVisible: [
            { role: "button", name: "Edit plan and goals" },
            { role: "button", name: "Edit plan" },
          ],
        },
      ],
    },
    {
      id: "still-plan-active-lock",
      title: "Plan tab (locked while workout active)",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        { tap: [{ role: "button", name: /Today/i }, { role: "link", name: /Today/i }], afterMs: 400 },
        { tap: { role: "link", name: "Plan", within: MAIN_NAV }, afterMs: 400 },
        { waitVisible: { role: "heading", level: 1 } },
      ],
    },

    // --- Swap sheet (from Today, Plan, mid-workout) ---
    {
      id: "still-swap-today",
      title: "Swap sheet (from Today)",
      fixture: "month",
      route: "#/today",
      setup: [
        { tap: { fallbackCss: TODAY_ROW }, afterMs: 160 },
        { tap: { role: "button", name: /Swap/i }, afterMs: 280 },
        { waitVisible: DIALOG },
      ],
    },
    {
      id: "still-swap-plan",
      title: "Swap sheet (from Plan)",
      fixture: "month",
      route: "#/plan",
      setup: [
        { tap: { role: "button", name: /^Swap / }, afterMs: 280 },
        { waitVisible: DIALOG },
      ],
    },
    {
      id: "still-swap-workout",
      title: "Swap sheet (mid-workout)",
      fixture: "workoutFresh",
      route: "#/workout",
      setup: [
        { tap: { role: "button", name: "Set options" }, afterMs: 260 },
        { tap: { role: "button", name: /^Swap exercise/ }, afterMs: 280 },
        { waitVisible: DIALOG },
      ],
    },

    // --- Settings ---
    {
      id: "still-settings-local",
      title: "Settings (local only)",
      fixture: "month",
      accountMode: "off",
      route: "#/settings",
      setup: [{ waitVisible: { role: "button", name: /Export backup/i } }],
    },
    {
      id: "still-settings-signed-in",
      title: "Settings (signed in)",
      fixture: "month",
      accountMode: "signed-in",
      route: "#/settings",
      setup: [{ waitVisible: { role: "button", name: "Manage account" } }],
    },
    {
      id: "still-account-sync-conflict",
      title: "Account: Sync conflict (Choose what to keep)",
      fixture: "month",
      accountMode: "conflict",
      dirtySync: true,
      route: "#/today",
      setup: [
        { waitMs: 500 },
        { waitVisible: { role: "heading", name: /Choose what to keep/i } },
      ],
    },

    // --- Account screens ---
    {
      id: "still-account-welcome",
      title: "Account: Welcome",
      fixture: "new",
      accountMode: "open",
      route: "#/create",
      setup: [{ waitVisible: { role: "heading", name: /Plan and log your workouts|Create account/i } }],
    },
    {
      id: "still-account-signup",
      title: "Account: Sign up (ready)",
      fixture: "new",
      accountMode: "open",
      route: "#/create",
      setup: [
        { waitVisible: { role: "textbox", name: "Your name" } },
        {
          fill: {
            target: { role: "textbox", name: "Your name" },
            value: "Alex Rivera",
          },
        },
      ],
    },
    {
      id: "still-account-signin",
      title: "Account: Sign in",
      fixture: "new",
      accountMode: "open",
      route: "#/signin",
      setup: [{ waitVisible: { role: "heading", name: /^Sign in$/i } }],
    },
    {
      id: "still-account-join",
      title: "Account: Join via invite",
      fixture: "new",
      accountMode: "open",
      route: "#/join/demo-invite-code",
      setup: [{ waitVisible: { role: "heading", name: /Join Formline|invited you to Formline/i } }],
    },
    {
      id: "still-account-recover",
      title: "Account: Recover account",
      fixture: "new",
      accountMode: "open",
      route: "#/recover/demo-recovery-code",
      setup: [{ waitVisible: { role: "heading", name: /Recover .*account/i } }],
    },
    {
      id: "still-account-closed",
      title: "Account: Sign-ups closed",
      fixture: "new",
      accountMode: "closed",
      route: "#/create",
      setup: [{ waitVisible: { text: /New accounts are closed/i } }],
    },
    {
      id: "still-account-full",
      title: "Account: Instance full",
      fixture: "new",
      accountMode: "full",
      route: "#/create",
      setup: [{ waitVisible: { text: /This Formline is full/i } }],
    },
    {
      id: "still-account-manage",
      title: "Account: Manage account",
      fixture: "month",
      accountMode: "signed-in",
      route: "#/account",
      setup: [
        { waitVisible: { role: "heading", name: "Account" } },
        { waitVisible: { text: /iPhone 16 Pro/i } },
      ],
    },
    {
      id: "still-account-people",
      title: "Account: Admin, invites and people",
      fixture: "month",
      accountMode: "signed-in",
      route: "#/people",
      setup: [
        { waitVisible: { role: "heading", name: /^(Invites and people|Admin)$/i } },
        { waitVisible: { text: /Maya Lin/i } },
      ],
    },
    // --- States that the redesign added ---
    {
      id: "still-today-eight-lifts",
      title: "Today: A day of eight lifts",
      fixture: "eightLifts",
      route: "#/today",
      setup: [{ waitVisible: { role: "button", name: /^Start / } }],
    },
    {
      id: "still-today-deload-skipped",
      title: "Today: Deload skipped, with Undo",
      fixture: "month",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: /Deload/ }, afterMs: 300 },
        { tap: { role: "button", name: /^Skip the deload/, within: DIALOG }, afterMs: 600 },
        { waitVisible: { role: "button", name: "Undo" } },
      ],
    },
    {
      id: "still-today-discarded",
      title: "Today: Workout discarded, with Undo",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        { tap: { role: "button", name: /Today/i }, afterMs: 500 },
        { tap: { role: "button", name: "Discard workout" }, afterMs: 400 },
        { tap: { role: "button", name: "Discard workout", within: DIALOG }, afterMs: 700 },
        { waitVisible: { role: "button", name: "Undo" } },
      ],
    },
    {
      id: "still-workout-unequal",
      title: "Workout: Unequal sides on a one-arm lift",
      fixture: "workoutUnequal",
      route: "#/workout",
      setup: ONE_ARM,
    },
    {
      id: "still-plan-swapped",
      title: "Plan: Lift swapped, with Undo",
      fixture: "month",
      route: "#/plan",
      setup: [
        { tap: { role: "button", name: /^Swap / }, afterMs: 400 },
        { tap: { role: "button", name: /^Use /, within: DIALOG }, afterMs: 700 },
        { waitVisible: { role: "button", name: "Undo" } },
      ],
    },
    {
      id: "still-account-invite-dead",
      title: "Account: Invite that no longer works",
      fixture: "new",
      accountMode: "invalid-code",
      route: "#/join/dead-code",
      setup: [
        // Newer versions say so as soon as the link is opened, without a form.
        { waitVisible: { role: "heading", name: /Join Formline|doesn’t work/i } },
        { fill: { target: { role: "textbox", name: "Your name" }, value: "Alex Rivera" }, ifThere: true },
        { tap: { role: "button", name: "Create passkey and join" }, afterMs: 700, ifThere: true },
        { waitVisible: { role: "heading", name: /doesn’t work/i } },
      ],
    },
    ...(meta.hasBuilder ? builderStills() : []),
  ]);
}

/**
 * Every motion interaction to record, measure, and turn into a filmstrip.
 */
export function buildMotionScenes(meta) {
  const sessionRoute = `#/session/${meta.latestSessionId}`;
  const trendRoute = `#/exercise/${meta.firstTrendExerciseId}`;

  return pastStart([
    // ==================== 1. TAB CHANGES ====================
    {
      id: "motion-tab-today-to-history",
      title: "Tab: Today -> History",
      fixture: "month",
      route: "#/today",
      action: {
        kind: "tap",
        target: { role: "link", name: "History", within: MAIN_NAV },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-tab-history-to-plan",
      title: "Tab: History -> Plan",
      fixture: "month",
      route: "#/history",
      action: {
        kind: "tap",
        target: { role: "link", name: "Plan", within: MAIN_NAV },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-tab-plan-to-settings",
      title: "Tab: Plan -> Settings",
      fixture: "month",
      accountMode: "signed-in",
      route: "#/plan",
      action: {
        kind: "tap",
        target: { role: "link", name: "Settings", within: MAIN_NAV },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-tab-settings-to-today",
      title: "Tab: Settings -> Today",
      fixture: "month",
      accountMode: "signed-in",
      route: "#/settings",
      action: {
        kind: "tap",
        target: { role: "link", name: "Today", within: MAIN_NAV },
      },
      settleWaitMs: 420,
    },

    // ==================== 1b. SWIPING BETWEEN TABS ====================
    ...[
      ["today-to-history", "Today -> History, dragged most of the way", "#/today", [[0.85, 0], [0.25, 420]]],
      ["history-to-plan", "History -> Plan, a flick", "#/history", [[0.8, 0], [0.35, 110]]],
      ["plan-to-settings", "Plan -> Settings, a flick", "#/plan", [[0.8, 0], [0.35, 110]]],
      ["settings-to-plan", "Settings -> Plan, dragged most of the way", "#/settings", [[0.15, 0], [0.75, 420]]],
      ["springs-back", "History, let go too soon", "#/history", [[0.75, 0], [0.45, 260], [0.46, 420]]],
      ["end", "Today, nothing before it", "#/today", [[0.2, 0], [0.85, 380], [0.86, 480]]],
    ].map(([id, title, route, stops]) => ({
      id: `motion-swipe-${id}`,
      title: `Swipe: ${title}`,
      fixture: "month",
      route,
      // The screens beside it are drawn once the app has nothing else to do.
      setup: [{ waitVisible: { role: "navigation", name: "Main" } }, { waitMs: 1500 }],
      action: { kind: "swipe", target: { role: "main" }, stops },
      settleWaitMs: 520,
    })),

    {
      id: "motion-setup-calculating",
      title: "Setup: Numbers arriving after a changed week (held back 0.9 s)",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        // Numbers for the first choice are known. Then another number of days.
        { tap: { role: "button", name: "Continue" }, afterMs: 1500 },
        { tap: { fallbackCss: ".fs-nav button, .fs-back" }, afterMs: 600 },
        { tap: { role: "radio", name: /^5/, within: { role: "radiogroup", name: "Days per week" } }, afterMs: 400 },
        { holdWorker: 900 },
      ],
      action: { kind: "tap", target: { role: "button", name: "Continue" } },
      settleWaitMs: 1700,
    },

    // ==================== 2. PUSH NAVIGATIONS & BACK ====================
    {
      id: "motion-push-session",
      title: "Push: History -> Past session",
      fixture: "month",
      route: "#/history",
      action: {
        kind: "tap",
        target: [
          { role: "button", name: /Week \d|Deload/i },
          { fallbackCss: ".fl-list .fl-row" },
        ],
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-back-session",
      title: "Back: Past session -> History",
      fixture: "month",
      route: sessionRoute,
      action: {
        kind: "tap",
        target: { fallbackCss: ".fl-back" },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-push-trend",
      title: "Push: Exercises -> Exercise trend",
      fixture: "month",
      route: "#/exercises",
      action: {
        kind: "tap",
        target: [
          { role: "button", name: /kg|reps|workouts/i },
          { fallbackCss: ".fl-list .fl-row" },
        ],
      },
      settleWaitMs: 450,
    },
    {
      id: "motion-back-trend",
      title: "Back: Exercise trend -> Exercises",
      fixture: "month",
      route: trendRoute,
      action: {
        kind: "tap",
        // Its own Back. By name this found the History tab, in rounds one and two.
        target: { fallbackCss: ".fl-back" },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-push-plan-editor",
      title: "Push: Plan -> Plan editor",
      fixture: "month",
      route: "#/plan",
      action: {
        kind: "tap",
        target: { role: "button", name: "Edit plan and goals" },
      },
      settleWaitMs: 450,
    },
    {
      id: "motion-back-plan-editor",
      title: "Back: Plan editor -> Plan",
      fixture: "month",
      route: "#/edit",
      setup: [{ waitVisible: { role: "button", name: "Save changes" } }],
      action: {
        kind: "tap",
        target: { role: "button", name: "Plan" },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-push-manage-account",
      title: "Push: Settings -> Manage account",
      fixture: "month",
      accountMode: "signed-in",
      route: "#/settings",
      setup: [{ waitVisible: { role: "button", name: "Manage account" } }],
      action: {
        kind: "tap",
        target: { role: "button", name: "Manage account" },
      },
      settleWaitMs: 450,
    },
    {
      id: "motion-back-manage-account",
      title: "Back: Manage account -> Settings",
      fixture: "month",
      accountMode: "signed-in",
      route: "#/account",
      setup: [{ waitVisible: { role: "heading", name: "Account" } }],
      action: {
        kind: "tap",
        target: { fallbackCss: ".fl-back" },
      },
      settleWaitMs: 420,
    },

    // ==================== 3. SHEETS & DIALOGS (OPEN + CLOSE) ====================
    {
      id: "motion-sheet-swap-open",
      title: "Sheet open: Swap exercise",
      fixture: "month",
      route: "#/plan",
      action: {
        kind: "tap",
        target: { role: "button", name: /^Swap / },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-swap-close",
      title: "Sheet close: Swap exercise",
      fixture: "month",
      route: "#/plan",
      setup: [
        { tap: { role: "button", name: /^Swap / }, afterMs: 320 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Close", within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-sheet-deload-open",
      title: "Sheet open: Deload timing",
      fixture: "month",
      route: "#/today",
      setup: [{ scrollTo: { role: "button", name: /^Deload |· Deload / } }],
      action: {
        kind: "tap",
        target: { role: "button", name: /^Deload |· Deload / },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-deload-close",
      title: "Sheet close: Deload timing",
      fixture: "month",
      route: "#/today",
      setup: [
        { scrollTo: { role: "button", name: /^Deload |· Deload / } },
        { tap: { role: "button", name: /^Deload |· Deload / }, afterMs: 320 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Close", within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-sheet-all-muscles-open",
      title: "Sheet open: All muscles (Setup)",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "button", name: /^Adjust all muscles/ } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: /^Adjust all muscles/ },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-all-muscles-close",
      title: "Sheet close: All muscles (Setup)",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: /^Adjust all muscles/ }, afterMs: 320 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Done", within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-sheet-stations-open",
      title: "Sheet open: Benches, racks & stations",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "button", name: /Benches, racks and stations/i } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: /Benches, racks and stations/i },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-stations-close",
      title: "Sheet close: Benches, racks & stations",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        {
          tap: { role: "button", name: /Benches, racks and stations/i },
          afterMs: 320,
        },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: /This is what I have|Close/i, within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-sheet-avoid-open",
      title: "Sheet open: Exercises to avoid",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "button", name: /Exercises to avoid/i } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: /Exercises to avoid/i },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-avoid-close",
      title: "Sheet close: Exercises to avoid",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: /Exercises to avoid/i }, afterMs: 320 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Done", within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-sheet-editor-day-open",
      title: "Sheet open: Plan editor day",
      fixture: "month",
      route: "#/edit",
      setup: [{ waitVisible: { role: "button", name: "Save changes" } }],
      action: {
        kind: "tap",
        target: [
          { role: "button", name: /exercises?/i },
          { fallbackCss: ".fs-session" },
        ],
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-editor-day-close",
      title: "Sheet close: Plan editor day",
      fixture: "month",
      route: "#/edit",
      setup: [
        { waitVisible: { role: "button", name: "Save changes" } },
        {
          tap: [
            { role: "button", name: /exercises?/i },
            { fallbackCss: ".fs-session" },
          ],
          afterMs: 320,
        },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Done", within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-sheet-workout-list-open",
      title: "Sheet open: Workout exercise list",
      fixture: "workoutLogging",
      route: "#/workout",
      action: {
        kind: "tap",
        target: [
          { role: "button", name: /exercise \d+ of|exercises/i },
          { fallbackCss: ".wk-title" },
        ],
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-workout-list-close",
      title: "Sheet close: Workout exercise list",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        {
          tap: [
            { role: "button", name: /exercise \d+ of|exercises/i },
            { fallbackCss: ".wk-title" },
          ],
          afterMs: 320,
        },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Close", within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-sheet-workout-options-open",
      title: "Sheet open: Workout set options",
      fixture: "workoutLogging",
      route: "#/workout",
      action: {
        kind: "tap",
        target: { role: "button", name: "Set options" },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-workout-options-close",
      title: "Sheet close: Workout set options",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        { tap: { role: "button", name: "Set options" }, afterMs: 320 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Close", within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-sheet-workout-target-open",
      title: "Sheet open: Workout target details",
      fixture: "workoutLogging",
      route: "#/workout",
      action: {
        kind: "tap",
        target: { role: "button", name: /^Target / },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-workout-target-close",
      title: "Sheet close: Workout target details",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        { tap: { role: "button", name: /^Target / }, afterMs: 320 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Close", within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-sheet-workout-finish-open",
      title: "Dialog open: Finish workout",
      fixture: "workoutLogging",
      route: "#/workout",
      action: {
        kind: "tap",
        target: { role: "button", name: "Finish", exact: true },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-sheet-workout-finish-close",
      title: "Dialog close: Finish workout",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        { tap: { role: "button", name: "Finish", exact: true }, afterMs: 320 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Close", within: DIALOG },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-dialog-confirm-open",
      title: "Dialog open: Discard workout",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [{ tap: { role: "button", name: /Today/i }, afterMs: 500 }],
      action: {
        kind: "tap",
        target: { role: "button", name: "Discard workout" },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-dialog-confirm-close",
      title: "Dialog close: Discard workout",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        { tap: { role: "button", name: /Today/i }, afterMs: 500 },
        { tap: { role: "button", name: "Discard workout" }, afterMs: 320 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Cancel", within: DIALOG },
      },
      settleWaitMs: 380,
    },

    // ==================== 4. SETUP STEP FORWARD & BACK ====================
    {
      id: "motion-setup-forward",
      title: "Setup: Step forward (Priorities -> Time)",
      fixture: "new",
      route: "#/today",
      setup: [{ tap: { role: "button", name: "Continue" } }],
      action: {
        kind: "tap",
        target: { role: "button", name: "Continue" },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-setup-back",
      title: "Setup: Step back (Time -> Priorities)",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: /Priorities/i },
      },
      settleWaitMs: 420,
    },

    // ==================== 5. SLIDERS & STEPPERS ====================
    {
      id: "motion-slider-time-slow",
      title: "Slider: Time per session (slow touch drag)",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "slider", name: "Time per session" } },
      ],
      action: {
        kind: "dragSlider",
        target: { role: "slider", name: "Time per session" },
        fromPct: 0.4,
        toPct: 0.9,
        steps: 18,
        stepDelayMs: 25,
      },
      settleWaitMs: 220,
    },
    {
      id: "motion-slider-time-fast",
      title: "Slider: Time per session (fast touch drag)",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "slider", name: "Time per session" } },
      ],
      action: {
        kind: "dragSlider",
        target: { role: "slider", name: "Time per session" },
        fromPct: 0.4,
        toPct: 0.9,
        steps: 12,
        stepDelayMs: 8,
      },
      settleWaitMs: 260,
    },
    {
      id: "motion-slider-trend-scrub",
      title: "Slider: Exercise trend chart scrub",
      fixture: "month",
      route: trendRoute,
      setup: [{ waitVisible: { role: "slider" } }],
      action: {
        kind: "dragChart",
        target: { role: "slider" },
        fromPct: 0.9,
        toPct: 0.15,
        steps: 14,
        stepDelayMs: 20,
      },
      settleWaitMs: 240,
    },
    {
      id: "motion-stepper-workout-weight",
      title: "Stepper: Workout weight increase",
      fixture: "workoutLogging",
      route: "#/workout",
      action: {
        kind: "tap",
        target: { role: "button", name: /^Increase weight by/i },
      },
      settleWaitMs: 320,
    },
    {
      id: "motion-stepper-workout-reps",
      title: "Stepper: Workout reps increase",
      fixture: "workoutLogging",
      route: "#/workout",
      action: {
        kind: "tap",
        target: { role: "button", name: /^Increase reps by/i },
      },
      settleWaitMs: 320,
    },
    {
      id: "motion-stepper-editor-sets",
      title: "Stepper: Plan editor sets increase",
      fixture: "month",
      route: "#/edit",
      setup: [
        { waitVisible: { role: "button", name: "Save changes" } },
        {
          tap: [
            { role: "button", name: /exercises?/i },
            { fallbackCss: ".fs-session" },
          ],
          afterMs: 300,
        },
        {
          tap: { role: "button", name: / sets? · /, within: DIALOG },
          afterMs: 180,
        },
        { waitVisible: { role: "button", name: "More sets", within: DIALOG } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "More sets", within: DIALOG },
      },
      settleWaitMs: 320,
    },

    // ==================== 6. CHOOSING OPTIONS (INC. CHANGING EXISTING) ====================
    {
      id: "motion-option-goal",
      title: "Option: Change goal radio (Balanced -> Specialize)",
      fixture: "new",
      route: "#/today",
      action: {
        kind: "tap",
        target: {
          role: "radio",
          name: /Specialize/i,
          within: { role: "radiogroup", name: "Goal" },
        },
      },
      settleWaitMs: 360,
    },
    {
      id: "motion-option-muscle-chip",
      title: "Option: Toggle muscle priority chip",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "group", name: "Priority muscles" } },
      ],
      action: {
        kind: "tap",
        target: {
          role: "button",
          name: /^Chest/i,
          within: { role: "group", name: "Priority muscles" },
        },
      },
      settleWaitMs: 360,
    },
    {
      id: "motion-option-days",
      title: "Option: Change training days segment (4 -> 5)",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        {
          waitVisible: {
            role: "radiogroup",
            name: /Days per week|Training days a week/,
          },
        },
      ],
      action: {
        kind: "tap",
        target: {
          role: "radio",
          name: /5/,
          within: {
            role: "radiogroup",
            name: /Days per week|Training days a week/,
          },
        },
      },
      settleWaitMs: 360,
    },
    {
      id: "motion-option-experience",
      title: "Option: Change lifting experience segment",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { scrollTo: { role: "radiogroup", name: "Lifting experience" } },
      ],
      action: {
        kind: "tap",
        target: {
          role: "radio",
          name: /Advanced/i,
          within: { role: "radiogroup", name: "Lifting experience" },
        },
      },
      settleWaitMs: 360,
    },
    {
      id: "motion-option-equipment-checkbox",
      title: "Option: Toggle equipment checkbox tile",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "checkbox", name: "Barbell" } },
      ],
      action: {
        kind: "tap",
        target: { role: "checkbox", name: "Barbell" },
      },
      settleWaitMs: 360,
    },
    {
      id: "motion-option-volume-level",
      title: "Option: Change training volume level",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { scrollTo: { role: "radiogroup", name: "Training volume" } },
      ],
      action: {
        kind: "tap",
        target: {
          role: "radio",
          name: /^High/i,
          within: { role: "radiogroup", name: "Training volume" },
        },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-option-switch",
      title: "Option: Toggle switch (Calorie deficit)",
      fixture: "new",
      route: "#/today",
      action: {
        kind: "tap",
        target: { role: "switch", name: /calorie deficit/i },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-option-history-segment",
      title: "Option: History segmented switch (Workouts -> Exercises)",
      fixture: "month",
      route: "#/history",
      action: {
        kind: "tap",
        target: {
          role: "link",
          name: "Exercises",
          within: { role: "navigation", name: "History view" },
        },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-option-workout-rir",
      title: "Option: Change RIR chip in workout (2 -> 1)",
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        {
          tap: {
            role: "button",
            name: "2",
            exact: true,
            within: { role: "group", name: "Reps in reserve" },
          },
          afterMs: 140,
        },
      ],
      action: {
        kind: "tap",
        target: {
          role: "button",
          name: "1",
          exact: true,
          within: { role: "group", name: "Reps in reserve" },
        },
      },
      settleWaitMs: 340,
    },
    {
      id: "motion-option-check-row",
      title: "Option: Toggle checkbox row in Avoid sheet",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: /Exercises to avoid/i }, afterMs: 320 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "checkbox", within: DIALOG, nth: 0 },
      },
      settleWaitMs: 340,
    },

    // ==================== 7. PRESSING EACH RANK OF BUTTON ====================
    {
      id: "motion-button-primary",
      title: "Button press: Primary (Continue)",
      fixture: "new",
      route: "#/today",
      action: {
        kind: "press",
        target: { role: "button", name: "Continue" },
        holdMs: 120,
      },
      settleWaitMs: 360,
    },
    {
      id: "motion-button-secondary",
      title: "Button press: Secondary (New plan)",
      fixture: "month",
      route: "#/plan",
      action: {
        kind: "press",
        target: { role: "button", name: "New plan" },
        holdMs: 120,
      },
      settleWaitMs: 360,
    },
    {
      id: "motion-button-text-link",
      title: "Button press: Text/link (Change name)",
      fixture: "month",
      accountMode: "signed-in",
      route: "#/account",
      setup: [{ waitVisible: { role: "button", name: "Change name" } }],
      action: {
        kind: "press",
        target: { role: "button", name: "Change name" },
        holdMs: 120,
      },
      settleWaitMs: 360,
    },
    {
      id: "motion-button-icon",
      title: "Button press: Icon (Swap exercise)",
      fixture: "month",
      route: "#/plan",
      action: {
        kind: "press",
        target: { role: "button", name: /^Swap / },
        holdMs: 120,
      },
      settleWaitMs: 360,
    },
    {
      id: "motion-button-danger",
      title: "Button press: Danger (Sign out everywhere)",
      fixture: "month",
      accountMode: "signed-in",
      route: "#/account",
      setup: [{ scrollTo: { role: "button", name: "Sign out everywhere" } }],
      action: {
        kind: "press",
        target: { role: "button", name: "Sign out everywhere" },
        holdMs: 120,
      },
      settleWaitMs: 360,
    },

    // ==================== 8. WORKOUT LIFECYCLE ====================
    {
      id: "motion-workout-start",
      title: "Workout: Start workout from Today",
      fixture: "month",
      route: "#/today",
      action: {
        kind: "tap",
        target: { role: "button", name: /^Start / },
      },
      settleWaitMs: 460,
    },
    {
      id: "motion-workout-log-set",
      title: "Workout: Log set 1",
      fixture: "workoutFresh",
      route: "#/workout",
      action: {
        kind: "tap",
        target: { role: "button", name: "Log set 1" },
      },
      settleWaitMs: 480,
    },
    {
      id: "motion-rest-start",
      title: "Workout: Rest timer starting & ticking",
      fixture: "workoutLogging",
      route: "#/workout",
      action: {
        kind: "tap",
        target: { role: "button", name: /^Log set 2/ },
      },
      settleWaitMs: 750,
    },
    {
      id: "motion-rest-end",
      title: "Workout: Rest timer ending -> Rest done",
      fixture: "workoutResting",
      restRemainingMs: 550,
      route: "#/workout",
      action: {
        kind: "wait",
        waitMs: 900,
      },
      settleWaitMs: 120,
    },
    {
      id: "motion-workout-finish",
      title: "Workout: Confirm finish -> Summary",
      fixture: "workoutComplete",
      route: "#/workout",
      setup: [
        {
          tap: [
            { role: "button", name: "Finish workout" },
            { role: "button", name: "Finish", exact: true },
          ],
          afterMs: 300,
        },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Finish workout", within: DIALOG },
      },
      settleWaitMs: 480,
    },

    // ==================== 9. TOAST APPEAR & LEAVE ====================
    {
      id: "motion-toast-appear",
      title: "Toast: Appearing (accept volume offer)",
      fixture: "offers",
      route: "#/today",
      setup: [
        { scrollTo: { role: "button", name: /Add one set|Remove one set/i } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: /Add one set|Remove one set/i },
      },
      settleWaitMs: 450,
    },
    {
      id: "motion-toast-leave",
      title: "Message leaving by itself (10 s after an offer was accepted)",
      fixture: "offers",
      route: "#/today",
      setup: [
        { scrollTo: { role: "button", name: /Add one set|Remove one set/i } },
        // With Undo it stays 10 s. Filmed from 9.4 s on.
        {
          tap: { role: "button", name: /Add one set|Remove one set/i },
          afterMs: 9400,
        },
      ],
      action: {
        kind: "wait",
        waitMs: 1400,
      },
      settleWaitMs: 120,
    },

    // ==================== 10. EXPANDING & COLLAPSING SECTIONS ====================
    {
      id: "motion-expand-today-row",
      title: "Expand: Today exercise lineup row",
      fixture: "month",
      route: "#/today",
      setup: [{ scrollTo: { fallbackCss: TODAY_ROW } }],
      action: {
        kind: "tap",
        target: { fallbackCss: TODAY_ROW },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-collapse-today-row",
      title: "Collapse: Today exercise lineup row",
      fixture: "month",
      route: "#/today",
      setup: [
        { scrollTo: { fallbackCss: TODAY_ROW } },
        { tap: { fallbackCss: TODAY_ROW }, afterMs: 240 },
      ],
      action: {
        kind: "tap",
        target: { fallbackCss: TODAY_ROW },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-expand-plan-day",
      title: "Expand: Plan day accordion",
      fixture: "month",
      route: "#/plan",
      setup: [
        {
          scrollTo: {
            role: "button",
            name: /exercises?/i,
            within: { role: "region", name: "Workouts" },
            nth: 1,
          },
        },
      ],
      action: {
        kind: "tap",
        target: {
          role: "button",
          name: /exercises?/i,
          within: { role: "region", name: "Workouts" },
          nth: 1,
        },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-collapse-plan-day",
      title: "Collapse: Plan day accordion",
      fixture: "month",
      route: "#/plan",
      setup: [
        {
          scrollTo: {
            role: "button",
            name: /exercises?/i,
            within: { role: "region", name: "Workouts" },
            nth: 0,
          },
        },
      ],
      action: {
        kind: "tap",
        target: {
          role: "button",
          name: /exercises?/i,
          within: { role: "region", name: "Workouts" },
          nth: 0,
        },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-expand-setup-effort",
      title: "Expand: Setup effort and block length",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { scrollTo: { role: "button", name: /^Effort and block length/ } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: /^Effort and block length/ },
      },
      settleWaitMs: 380,
    },
    {
      id: "motion-collapse-setup-effort",
      title: "Collapse: Setup effort and block length",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { scrollTo: { role: "button", name: /^Effort and block length/ } },
        {
          tap: { role: "button", name: /^Effort and block length/ },
          afterMs: 240,
        },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: /^Effort and block length/ },
      },
      settleWaitMs: 380,
    },

    // ==================== 11. SCROLLING LONG HISTORY (TOUCH FLING) ====================
    {
      id: "motion-scroll-history-fling",
      title: "Scroll: History long log (touch fling)",
      fixture: "long",
      route: "#/history",
      setup: [{ waitVisible: { role: "heading", name: "History" } }],
      action: {
        kind: "fling",
        target: [
          { fallbackCss: ".fl-scroll" },
          { role: "main" },
        ],
        distanceY: -540,
        steps: 6,
        stepDelayMs: 10,
      },
      settleWaitMs: 750,
    },

    // ==================== 12. TEXT FIELD FOCUS ====================
    {
      id: "motion-input-focus-workout",
      title: "Focus: Workout weight input",
      fixture: "workoutLogging",
      route: "#/workout",
      action: {
        kind: "focus",
        target: { role: "textbox", name: /Weight/i },
      },
      settleWaitMs: 340,
    },
    {
      id: "motion-input-focus-search",
      title: "Focus: Avoid sheet search field",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: /Exercises to avoid/i }, afterMs: 320 },
        { waitVisible: { role: "searchbox", name: "Search exercises", within: DIALOG } },
      ],
      action: {
        kind: "focus",
        target: { role: "searchbox", name: "Search exercises", within: DIALOG },
      },
      settleWaitMs: 340,
    },
    // ==================== 13. ADDITIONAL ROUND-2 MOTIONS ====================
    {
      id: "motion-swap-apply-plan",
      title: "Swap: Apply replacement on Plan",
      fixture: "month",
      route: "#/plan",
      setup: [
        { tap: { role: "button", name: /^Swap / }, afterMs: 300 },
        { waitVisible: DIALOG },
      ],
      action: {
        kind: "tap",
        target: [
          { role: "button", name: /\bUse\b|^Update /i, within: DIALOG },
        ],
      },
      settleWaitMs: 480,
    },
    {
      id: "motion-plan-reorder",
      title: "Plan editor: Reorder workout day",
      fixture: "month",
      route: "#/edit",
      setup: [
        { waitVisible: { role: "button", name: "Save changes" } },
        { tap: { role: "button", name: "Reorder" }, afterMs: 160 },
        { waitVisible: { role: "button", name: /Move .* later/i } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: /Move .* later/i },
      },
      settleWaitMs: 420,
    },
    // ==================== 14. WELCOME OPENING & ONBOARDING MOTION ====================
    {
      id: "motion-welcome-opening",
      title: "Opening: Fresh open logo draw and entry arrival",
      fixture: "new",
      accountMode: "open",
      route: "#/create",
      setup: [
        { waitVisible: { role: "heading", name: /Plan and log your workouts|Create account/i } },
      ],
      action: {
        kind: "reload",
      },
      settleWaitMs: 1100,
    },
    {
      id: "motion-join-opening",
      title: "Opening: Invited person logo draw and join arrival",
      fixture: "new",
      accountMode: "open",
      route: "#/join/demo-invite-code",
      setup: [
        { waitVisible: { role: "heading", name: /invited you to Formline/i } },
      ],
      action: {
        kind: "reload",
      },
      settleWaitMs: 1100,
    },
    {
      id: "motion-welcome-closed-opening",
      title: "Opening: Invite-only Welcome logo draw and Sign in arrival",
      fixture: "new",
      accountMode: "closed",
      route: "#/create",
      setup: [
        { waitVisible: { role: "heading", name: /Plan and log your workouts|Create account/i } },
      ],
      action: {
        kind: "reload",
      },
      settleWaitMs: 1100,
    },
    {
      id: "motion-welcome-to-signin",
      title: "Entry: Welcome -> Sign in",
      fixture: "new",
      accountMode: "open",
      route: "#/create",
      setup: [
        { waitVisible: { role: "button", name: "Sign in" } },
        { waitMs: 950 },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Sign in" },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-signin-to-welcome",
      title: "Entry: Sign in -> Welcome (no opening replay)",
      fixture: "new",
      accountMode: "open",
      route: "#/signin",
      setup: [
        { waitVisible: { role: "button", name: "Create account" } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Create account" },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-setup-goal-to-priorities",
      title: "Setup: Step 1 -> Step 2 (Goal -> Priorities)",
      fixture: "new",
      route: "#/today",
      setup: [{ waitVisible: { role: "heading", name: /Choose your goal/i } }],
      action: {
        kind: "tap",
        target: { role: "button", name: "Continue" },
      },
      settleWaitMs: 420,
    },
    {
      id: "motion-setup-build-plan",
      title: "Setup: Build my plan -> Review arrival",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" }, afterMs: 900 },
        { waitVisible: { role: "button", name: "Build my plan" } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Build my plan" },
      },
      settleWaitMs: 800,
    },
    {
      id: "motion-setup-accept-to-today",
      title: "Onboarding: Save plan -> First arrival on Today",
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" }, afterMs: 900 },
        { tap: { role: "button", name: "Build my plan" }, afterMs: 650 },
        { waitVisible: { role: "button", name: "Save plan" } },
      ],
      action: {
        kind: "tap",
        target: { role: "button", name: "Save plan" },
      },
      settleWaitMs: 750,
    },
    ...(meta.hasBuilder ? builderMotions() : []),
  ]);
}
