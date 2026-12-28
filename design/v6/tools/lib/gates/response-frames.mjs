// Steps 3 & 4: Unfilmed repeated Response & Frame cadence probes.
//
// - Idle refresh period T measured over 60 rAF callbacks.
// - 1 warm-up + N measured repetitions (default 20) per high-use interaction,
//   per viewport and engine, with NO screenshot overhead.
// - Two passes per interaction: quick tap AND 120 ms hold before release.
// - Separate 5-reload cold runs for cold open, Setup Step 4 estimates (default
//   and Specialize->Balanced), and cold entry.
// - On Chrome, adds a separate unfilmed CDP Tracing presentation-frame check
//   (DrawFrame after gate-down / gate-up) to cross-check rAF & Event Timing proxies.

import { resolveLocator, runSetupSteps } from "../capture.mjs";
import { seedPage } from "../fixtures.mjs";
import { dispatchTouchPress, getHitBox } from "./browser.mjs";
import {
  analyzeRafIntervals,
  BUDGETS,
  measureIdlePeriod,
  round,
  summarizeTimings,
} from "./stats.mjs";

const MAIN_NAV = { role: "navigation", name: "Main" };
const DIALOG = { role: "dialog" };
const TODAY_ROW =
  "details.fl-target > summary, li[data-item] > details > summary";

/**
 * High-use interactions mapped to scorecard rows.
 * Each interaction can execute in-place across repetitions (toggling between A
 * and B states or resetting cheaply) so 20 reps run cleanly and fast.
 */
export function buildResponseInteractions(meta) {
  const sessionRoute = `#/session/${meta.latestSessionId}`;
  const trendRoute = `#/exercise/${meta.firstTrendExerciseId}`;

  return [
    {
      id: "resp-radio-goal",
      title: "Setup goal radio switch (Balanced <-> Specialize)",
      rows: ["S01", "I01", "I13"],
      fixture: "new",
      route: "#/today",
      setup: [{ waitVisible: { role: "heading", name: /Choose your goal/i } }],
      getStep: (i) => ({
        target: {
          role: "radio",
          name: i % 2 === 0 ? /Specialize/i : /Balanced/i,
          within: { role: "radiogroup", name: "Goal" },
        },
        expectName: i % 2 === 0 ? "Specialize" : "Balanced",
      }),
      verifyAccepted: async (page, step) =>
        page.evaluate((exp) => {
          const radios = [...document.querySelectorAll('input[type="radio"]')];
          const checked = radios.find((r) => r.checked);
          const lbl = checked?.closest("label")?.innerText || "";
          return lbl.toLowerCase().includes(exp.toLowerCase());
        }, step.expectName),
      presentationCheck: true,
    },
    {
      id: "resp-switch-deficit",
      title: "Calorie deficit switch toggle",
      rows: ["S01", "I15"],
      fixture: "new",
      route: "#/today",
      setup: [{ waitVisible: { role: "switch", name: /calorie deficit/i } }],
      getStep: () => ({
        target: { role: "switch", name: /calorie deficit/i },
      }),
      readState: (page) =>
        page.evaluate(() => {
          const sw = document.querySelector('[role="switch"]');
          if (!sw) return null;
          return typeof sw.checked === "boolean"
            ? String(sw.checked)
            : (sw.getAttribute("aria-checked") ?? null);
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      presentationCheck: true,
    },
    {
      id: "resp-chip-muscle",
      title: "Setup priority muscle chip toggle (Chest)",
      rows: ["S02", "I12"],
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "group", name: "Priority muscles" } },
      ],
      getStep: () => ({
        target: {
          role: "button",
          name: /^Chest/i,
          within: { role: "group", name: "Priority muscles" },
        },
      }),
      readState: (page) =>
        page.evaluate(() => {
          const btns = [...document.querySelectorAll('[role="group"] button')];
          const chest = btns.find((b) => /^Chest/i.test(b.innerText.trim()));
          return chest?.getAttribute("aria-pressed") ?? chest?.className ?? null;
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      presentationCheck: true,
    },
    {
      id: "resp-setup-step",
      title: "Setup step forward/back (Priorities <-> Time)",
      rows: ["S02", "S03", "I01", "I04"],
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "heading", name: /muscle priorities|Specialize/i } },
      ],
      getStep: (i) =>
        i % 2 === 0
          ? { target: { role: "button", name: "Continue" }, expectHeading: /Plan your time/i }
          : { target: { role: "button", name: /Priorities/i }, expectHeading: /muscle priorities|Specialize/i },
      verifyAccepted: async (page, step) =>
        page.evaluate((reSrc) => {
          const h = document.querySelector("h1, h2");
          return h ? new RegExp(reSrc, "i").test(h.textContent || "") : false;
        }, step.expectHeading.source),
      settleWaitMs: 220,
      presentationCheck: true,
    },
    {
      id: "resp-segment-days",
      title: "Setup days-per-week segment (4 <-> 5)",
      rows: ["S03", "I11"],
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
      getStep: (i) => ({
        target: {
          role: "radio",
          name: i % 2 === 0 ? /5/ : /4/,
          within: {
            role: "radiogroup",
            name: /Days per week|Training days a week/,
          },
        },
        expectVal: i % 2 === 0 ? "5" : "4",
      }),
      verifyAccepted: async (page, step) =>
        page.evaluate((v) => {
          const groups = [...document.querySelectorAll('[role="radiogroup"]')];
          const g =
            groups.find((el) => /days/i.test(el.getAttribute("aria-label") || el.textContent || "")) ||
            groups[0];
          const checked = g?.querySelector('input[type="radio"]:checked');
          return checked?.closest("label")?.innerText?.includes(v) ?? false;
        }, step.expectVal),
      presentationCheck: true,
    },
    {
      id: "resp-switch-weekdays",
      title: "Setup choose-weekdays switch toggle",
      rows: ["S03", "I15"],
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "switch", name: /Choose weekdays|Specific days/i } },
      ],
      getStep: () => ({
        target: { role: "switch", name: /Choose weekdays|Specific days/i },
      }),
      readState: (page) =>
        page.evaluate(() => {
          const sw = document.querySelector('[role="switch"]');
          if (!sw) return null;
          return typeof sw.checked === "boolean"
            ? String(sw.checked)
            : (sw.getAttribute("aria-checked") ?? null);
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
    },
    {
      id: "resp-checkbox-equipment",
      title: "Setup equipment checkbox toggle (Barbell)",
      rows: ["S04", "I14"],
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "checkbox", name: "Barbell" } },
      ],
      getStep: () => ({
        target: { role: "checkbox", name: "Barbell" },
      }),
      readState: (page) =>
        page.evaluate(() => {
          const cbs = [...document.querySelectorAll('input[type="checkbox"]')];
          const b = cbs.find((c) => /Barbell/i.test(c.closest("label")?.innerText || ""));
          return b ? String(b.checked) : null;
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 240,
    },
    {
      id: "resp-radio-volume",
      title: "Setup volume level switch (Standard <-> High)",
      rows: ["S04", "I13"],
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { scrollTo: { role: "radiogroup", name: "Training volume" } },
      ],
      getStep: (i) => ({
        target: {
          role: "radio",
          name: i % 2 === 0 ? /^High/i : /^Standard/i,
          within: { role: "radiogroup", name: "Training volume" },
        },
        expect: i % 2 === 0 ? "High" : "Standard",
      }),
      verifyAccepted: async (page, step) =>
        page.evaluate((exp) => {
          const c = [...document.querySelectorAll('input[type="radio"]:checked')];
          return c.some((el) =>
            (el.closest("label")?.innerText || "").toLowerCase().startsWith(exp.toLowerCase()),
          );
        }, step.expect),
      settleWaitMs: 240,
    },
    {
      id: "resp-tab-switch",
      title: "Peer tab change (Today <-> History <-> Plan)",
      rows: ["S06", "S13", "S16", "I02"],
      fixture: "month",
      route: "#/today",
      setup: [{ waitVisible: { role: "button", name: /^Start / } }],
      getStep: (i) => {
        const seq = ["History", "Plan", "Today"];
        const name = seq[i % 3];
        return {
          target: { role: "link", name, within: MAIN_NAV },
          expectTab: name,
        };
      },
      verifyAccepted: async (page, step) =>
        page.evaluate((tab) => {
          const nav = document.querySelector('nav[aria-label="Main"]');
          const cur = nav?.querySelector('[aria-current="page"]');
          return cur ? cur.textContent?.trim().includes(tab) : false;
        }, step.expectTab),
      settleWaitMs: 180,
      presentationCheck: true,
    },
    {
      id: "resp-push-back-history",
      title: "Push & Back (History <-> Past session)",
      rows: ["S13", "S14", "I03"],
      fixture: "month",
      route: "#/history",
      setup: [{ waitVisible: { role: "heading", name: "History" } }],
      getStep: (i) =>
        i % 2 === 0
          ? {
              target: [
                { role: "button", name: /Week \d|Deload/i },
                { fallbackCss: ".fl-list .fl-row" },
              ],
              expectHash: "#/session/",
            }
          : {
              target: [
                { role: "button", name: /History|Back/i },
                { role: "link", name: /History/i },
              ],
              expectHash: "#/history",
            },
      verifyAccepted: async (page, step) =>
        page.evaluate((h) => location.hash.startsWith(h), step.expectHash),
      settleWaitMs: 240,
      presentationCheck: true,
    },
    {
      id: "resp-segment-history",
      title: "History segment switch (Workouts <-> Exercises)",
      rows: ["S13", "I11"],
      fixture: "month",
      route: "#/history",
      setup: [{ waitVisible: { role: "heading", name: "History" } }],
      getStep: (i) => ({
        target: {
          role: "link",
          name: i % 2 === 0 ? "Exercises" : "Workouts",
          within: { role: "navigation", name: "History view" },
        },
        expectHash: i % 2 === 0 ? "#/exercises" : "#/history",
      }),
      verifyAccepted: async (page, step) =>
        page.evaluate((h) => location.hash === h, step.expectHash),
      settleWaitMs: 200,
    },
    {
      id: "resp-chart-metric",
      title: "Trend chart metric switch (Weight <-> Total work)",
      rows: ["S15", "I08", "I11"],
      fixture: "month",
      route: trendRoute,
      setup: [{ waitVisible: { role: "slider" } }],
      getStep: (i) => ({
        target: [
          { role: "radio", name: i % 2 === 0 ? /Total work/i : /^Weight/i },
          { role: "button", name: i % 2 === 0 ? /Total work/i : /^Weight/i },
        ],
        expect: i % 2 === 0 ? "total work" : "kg",
      }),
      readState: (page) =>
        page.evaluate(() => {
          const el = document.querySelector('[aria-pressed="true"], input[type="radio"]:checked');
          return el?.textContent?.trim() || el?.closest("label")?.innerText?.trim() || null;
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 180,
    },
    {
      id: "resp-sheet-deload",
      title: "Sheet open & close (Today Deload)",
      rows: ["S06", "S07", "I05"],
      fixture: "month",
      route: "#/today",
      setup: [{ waitVisible: { role: "button", name: /^Deload |· Deload / } }],
      getStep: (i) =>
        i % 2 === 0
          ? {
              target: { role: "button", name: /^Deload |· Deload / },
              expectOpen: true,
            }
          : {
              target: { role: "button", name: "Close", within: DIALOG },
              expectOpen: false,
            },
      verifyAccepted: async (page, step) =>
        page.evaluate(
          (open) => Boolean(document.querySelector("dialog[open]")) === open,
          step.expectOpen,
        ),
      settleWaitMs: 260,
      presentationCheck: true,
    },
    {
      id: "resp-dialog-confirm",
      title: "Dialog open & close (Plan New plan)",
      rows: ["S16", "I01", "I06"],
      fixture: "month",
      route: "#/plan",
      setup: [{ waitVisible: { role: "button", name: "New plan" } }],
      getStep: (i) =>
        i % 2 === 0
          ? { target: { role: "button", name: "New plan" }, expectOpen: true }
          : {
              target: { role: "button", name: "Cancel", within: DIALOG },
              expectOpen: false,
            },
      verifyAccepted: async (page, step) =>
        page.evaluate(
          (open) => Boolean(document.querySelector("dialog[open]")) === open,
          step.expectOpen,
        ),
      settleWaitMs: 240,
      presentationCheck: true,
    },
    {
      id: "resp-expand-today",
      title: "Disclosure expand & collapse (Today lift row)",
      rows: ["S06", "I21"],
      fixture: "month",
      route: "#/today",
      setup: [{ waitVisible: { fallbackCss: TODAY_ROW } }],
      getStep: () => ({ target: { fallbackCss: TODAY_ROW } }),
      readState: (page) =>
        page.evaluate(() => {
          const d = document.querySelector("details.fl-target, li[data-item] > details");
          return d ? String(d.open) : null;
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 200,
    },
    {
      id: "resp-expand-plan",
      title: "Accordion expand & collapse (Plan day)",
      rows: ["S16", "I21"],
      fixture: "month",
      route: "#/plan",
      setup: [
        {
          waitVisible: {
            role: "button",
            name: /exercises?/i,
            within: { role: "region", name: "Workouts" },
            nth: 1,
          },
        },
      ],
      getStep: () => ({
        target: {
          role: "button",
          name: /exercises?/i,
          within: { role: "region", name: "Workouts" },
          nth: 1,
        },
      }),
      readState: (page) =>
        page.evaluate(() => {
          const btns = [...document.querySelectorAll('button[aria-expanded], details > summary')];
          const target = btns.filter((b) => /exercises?/i.test(b.textContent || ""))[1];
          if (!target) return null;
          return target.getAttribute("aria-expanded") ?? String(Boolean(target.closest("details")?.open));
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 220,
    },
    {
      id: "resp-workout-stepper-reps",
      title: "Workout reps stepper (+1 / -1)",
      rows: ["S08", "I09"],
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [{ waitVisible: { role: "button", name: /^Increase reps by/i } }],
      getStep: (i) => ({
        target: {
          role: "button",
          name: i % 2 === 0 ? /^Increase reps by/i : /^Decrease reps by/i,
        },
      }),
      readState: (page) =>
        page.evaluate(() => {
          const inp =
            document.querySelector('input[inputmode="numeric"]') ||
            document.querySelector('input[aria-label*="Reps" i]');
          return inp ? inp.value : null;
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 140,
      presentationCheck: true,
    },
    {
      id: "resp-workout-stepper-weight",
      title: "Workout weight stepper (+ / -)",
      rows: ["S08", "I09"],
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [{ waitVisible: { role: "button", name: /^Increase weight by/i } }],
      getStep: (i) => ({
        target: {
          role: "button",
          name: i % 2 === 0 ? /^Increase weight by/i : /^Decrease weight by/i,
        },
      }),
      readState: (page) =>
        page.evaluate(() => {
          const inp =
            document.querySelector('input[inputmode="decimal"]') ||
            document.querySelector('input[aria-label*="Weight" i]');
          return inp ? inp.value : null;
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 140,
    },
    {
      id: "resp-segment-rir",
      title: "Workout RIR segment switch (2 <-> 1)",
      rows: ["S08", "I11"],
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
          afterMs: 100,
        },
      ],
      getStep: (i) => ({
        target: {
          role: "button",
          name: i % 2 === 0 ? "1" : "2",
          exact: true,
          within: { role: "group", name: "Reps in reserve" },
        },
      }),
      readState: (page) =>
        page.evaluate(() => {
          const g = document.querySelector('[role="group"][aria-label*="reserve" i]');
          const active = g?.querySelector('[aria-pressed="true"]');
          return active?.textContent?.trim() ?? null;
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 160,
    },
    {
      id: "resp-workout-log-undo",
      title: "Workout Log set & Undo cycle",
      rows: ["S08", "I17", "I19"],
      fixture: "workoutFresh",
      route: "#/workout",
      setup: [{ waitVisible: { role: "button", name: /^Log set 1/ } }],
      getStep: (i) =>
        i % 2 === 0
          ? { target: { role: "button", name: /^Log set 1/ }, expectAction: "log" }
          : { target: { role: "button", name: "Undo" }, expectAction: "undo" },
      verifyAccepted: async (page, step) =>
        page.evaluate((act) => {
          const btns = [...document.querySelectorAll("button")];
          if (act === "log") {
            return btns.some((b) => /^Log set 2/i.test(b.innerText.trim()));
          }
          return btns.some((b) => /^Log set 1/i.test(b.innerText.trim()));
        }, step.expectAction),
      // Respect the 500 ms duplicate-log guard on Log set 1
      interRepDelayMs: 560,
      settleWaitMs: 240,
      presentationCheck: true,
    },
    {
      id: "resp-rest-adjust",
      title: "Rest timer +15 / -15 adjustment",
      rows: ["S09", "I18"],
      fixture: "workoutResting",
      restRemainingMs: 110_000,
      route: "#/workout",
      setup: [{ waitVisible: { role: "timer" } }],
      getStep: (i) => ({
        target: {
          role: "button",
          name:
            i % 2 === 0
              ? /Extend rest by 15|\+15/i
              : /Shorten rest by 15|[-−]15/i,
        },
      }),
      readState: (page) =>
        page.evaluate(() => document.querySelector('[role="timer"]')?.textContent?.trim() ?? null),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 140,
    },
    {
      id: "resp-editor-stepper-sets",
      title: "Plan editor sets stepper (+1 / -1)",
      rows: ["S17", "I10"],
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
        {
          tap: { role: "button", name: / sets? · /, within: DIALOG },
          afterMs: 160,
        },
        { waitVisible: { role: "button", name: "More sets", within: DIALOG } },
      ],
      getStep: (i) => ({
        target: {
          role: "button",
          name: i % 2 === 0 ? "More sets" : "Fewer sets",
          within: DIALOG,
        },
      }),
      readState: (page) =>
        page.evaluate(() => {
          const dlg = document.querySelector("dialog[open]");
          return dlg?.innerText ?? null;
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 160,
    },
    {
      id: "resp-swap-scope",
      title: "Swap scope toggle (Just today <-> From now on)",
      rows: ["S12", "I11", "I22"],
      fixture: "workoutFresh",
      route: "#/workout",
      setup: [
        { tap: { role: "button", name: "Set options" }, afterMs: 220 },
        { tap: { role: "button", name: /^Swap exercise/ }, afterMs: 260 },
        { waitVisible: DIALOG },
      ],
      getStep: (i) => ({
        target: [
          {
            role: "radio",
            name: i % 2 === 0 ? "From now on" : "Just today",
            within: DIALOG,
          },
          {
            role: "button",
            name: i % 2 === 0 ? "From now on" : "Just today",
            within: DIALOG,
          },
        ],
      }),
      readState: (page) =>
        page.evaluate(() => {
          const dlg = document.querySelector("dialog[open]");
          return dlg?.innerText.slice(0, 220) ?? null;
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 180,
    },
    {
      id: "resp-swap-apply",
      title: "Swap apply on Plan (reseeded per rep)",
      rows: ["S12", "S16", "I22"],
      fixture: "month",
      route: "#/plan",
      reseedEachRep: true,
      maxReps: 6,
      setup: [
        { tap: { role: "button", name: /^Swap / }, afterMs: 260 },
        { waitVisible: DIALOG },
      ],
      getStep: () => ({
        target: { role: "button", name: /\bUse\b|^Update /i, within: DIALOG },
      }),
      verifyAccepted: async (page) =>
        page.evaluate(() => !document.querySelector("dialog[open]")),
      settleWaitMs: 320,
      presentationCheck: true,
    },
    {
      id: "resp-input-focus-workout",
      title: "Workout weight/reps input focus & selection",
      rows: ["S08", "I16"],
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [{ waitVisible: { fallbackCss: 'input[inputmode="decimal"]' } }],
      getStep: (i) =>
        i % 2 === 0
          ? { target: { fallbackCss: 'input[inputmode="decimal"]' }, expectMode: "decimal" }
          : { target: { fallbackCss: 'input[inputmode="numeric"]' }, expectMode: "numeric" },
      verifyAccepted: async (page, step) =>
        page.evaluate((mode) => {
          const el = document.activeElement;
          return Boolean(el && el.tagName === "INPUT" && el.getAttribute("inputmode") === mode);
        }, step.expectMode),
      settleWaitMs: 120,
    },
    {
      id: "resp-plan-reorder",
      title: "Plan editor reorder day later/earlier",
      rows: ["S17", "I20"],
      fixture: "month",
      route: "#/edit",
      maxReps: 8,
      setup: [
        { waitVisible: { role: "button", name: "Save changes" } },
        { tap: { role: "button", name: "Reorder" }, afterMs: 160 },
        { waitVisible: { role: "button", name: /Move .* later/i } },
      ],
      getStep: (i) => ({
        target: {
          role: "button",
          name: i % 2 === 0 ? /Move .* later/i : /Move .* earlier/i,
        },
      }),
      readState: (page) =>
        page.evaluate(() =>
          [...document.querySelectorAll(".fs-session, [data-day], li")]
            .map((e) => e.textContent?.trim().slice(0, 24))
            .slice(0, 6)
            .join("|"),
        ),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 240,
    },
    {
      id: "resp-account-rename-sheet",
      title: "Manage account Change name sheet open & close",
      rows: ["S24", "I05"],
      fixture: "month",
      accountMode: "signed-in",
      route: "#/account",
      maxReps: 10,
      setup: [{ waitVisible: { role: "button", name: "Change name" } }],
      getStep: (i) =>
        i % 2 === 0
          ? { target: { role: "button", name: "Change name" }, expectOpen: true }
          : {
              target: { role: "button", name: /Close|Cancel/i, within: DIALOG },
              expectOpen: false,
            },
      verifyAccepted: async (page, step) =>
        page.evaluate(
          (open) => Boolean(document.querySelector("dialog[open]")) === open,
          step.expectOpen,
        ),
      settleWaitMs: 240,
    },
    {
      id: "resp-people-switch",
      title: "People sign-ups switch toggle acknowledgement",
      rows: ["S25", "I15"],
      fixture: "month",
      accountMode: "signed-in",
      route: "#/people",
      maxReps: 10,
      setup: [
        { waitVisible: { role: "heading", name: /Invites and people/i } },
        { waitVisible: { role: "switch" } },
      ],
      getStep: () => ({ target: { role: "switch" } }),
      readState: (page) =>
        page.evaluate(() => {
          const sw = document.querySelector('[role="switch"]');
          if (!sw) return null;
          return typeof sw.checked === "boolean"
            ? String(sw.checked)
            : (sw.getAttribute("aria-checked") ?? null);
        }),
      verifyChanged: (before, after) => before !== null && after !== before,
      settleWaitMs: 220,
    },
    {
      id: "resp-finish-confirm",
      title: "Workout Finish confirmation -> Summary (reseeded per rep)",
      rows: ["S10", "S11", "I23"],
      fixture: "workoutComplete",
      route: "#/workout",
      reseedEachRep: true,
      maxReps: 6,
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
      getStep: () => ({
        target: { role: "button", name: "Finish workout", within: DIALOG },
      }),
      verifyAccepted: async (page) =>
        page.evaluate(() => location.hash.startsWith("#/summary/")),
      settleWaitMs: 340,
      presentationCheck: true,
    },
  ];
}

/** Execute one unfilmed repetition of an interaction. */
async function runSingleRep({ page, cdp, interaction, repIndex, holdMs, periodT }) {
  const step = interaction.getStep(repIndex);
  const loc = resolveLocator(page, step.target);
  const box = await getHitBox(loc);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  const beforeState = interaction.readState
    ? await interaction.readState(page)
    : null;

  // Arm in-page press & rAF observer on the actual visual hit container
  await loc.evaluate((el) => {
    const target =
      el.tagName === "INPUT" && el.closest("label") ? el.closest("label") : el;
    window.__gateStartRun(target);
  });

  await dispatchTouchPress(page, cdp, cx, cy, holdMs);

  // Poll via rAF for accepted state up to 1200 ms, then capture 2 trailing frames
  const tDeadline = Date.now() + 1200;
  let accepted = false;
  let acceptedPerf = null;
  while (Date.now() < tDeadline) {
    if (interaction.verifyAccepted) {
      accepted = await interaction.verifyAccepted(page, step);
    } else if (interaction.readState && interaction.verifyChanged) {
      const cur = await interaction.readState(page);
      accepted = interaction.verifyChanged(beforeState, cur);
    } else {
      accepted = true;
    }
    if (accepted) {
      acceptedPerf = await page.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() =>
              requestAnimationFrame((t2) => r(t2)),
            ),
          ),
      );
      break;
    }
    await page.waitForTimeout(8);
  }

  // Wait for transition settle + 2 trailing frames without screenshots
  await page.waitForTimeout(interaction.settleWaitMs ?? 180);
  const raw = await page.evaluate(() => window.__gateStopRun());

  const downAnchor = raw.downPerf ?? raw.downTs;
  const upAnchor = raw.upPerf ?? raw.upTs;

  // Contact-to-first-pressed-pixel proxy (null if no visual press change occurred!)
  let contactProxyMs = null;
  if (raw.pressVisualChanged && downAnchor !== null) {
    const pressAt = raw.pressAfterPaintAt ?? raw.pressDetectedAt;
    if (pressAt !== null) {
      contactProxyMs = round(Math.max(0, pressAt - downAnchor), 1);
    }
  }

  // Release-to-accepted-state proxy: prefer Event Timing click/pointerup if available,
  // and always record double-rAF accepted timestamp relative to upAnchor.
  let releaseRafMs = null;
  if (accepted && acceptedPerf !== null && upAnchor !== null) {
    releaseRafMs = round(Math.max(0, acceptedPerf - upAnchor), 1);
  }
  const clickEvents = (raw.eventTimings || []).filter(
    (e) =>
      (e.name === "click" || e.name === "pointerup") &&
      upAnchor !== null &&
      e.startTime >= (downAnchor ?? 0) - 5,
  );
  const eventTimingReleaseMs = clickEvents.length
    ? round(Math.max(...clickEvents.map((e) => e.duration)), 1)
    : null;
  const downEvents = (raw.eventTimings || []).filter(
    (e) =>
      (e.name === "pointerdown" || e.name === "touchstart") &&
      downAnchor !== null &&
      e.startTime >= downAnchor - 10,
  );
  const eventTimingDownMs = downEvents.length
    ? round(Math.max(...downEvents.map((e) => e.duration)), 1)
    : null;

  const frameStart = downAnchor ?? (raw.rafTimes[0] ?? 0);
  const frameEnd = raw.endPerf;
  const raf = analyzeRafIntervals(raw.rafTimes, periodT, frameStart, frameEnd);

  const longTasks = (raw.longTasks || []).filter(
    (t) =>
      t.start + t.duration >= frameStart &&
      t.start <= frameEnd &&
      t.duration >= BUDGETS.longTaskMs,
  );

  return {
    accepted,
    pressVisualChanged: raw.pressVisualChanged,
    pressAttrSeen: raw.pressAttrSeen,
    contactProxyMs,
    eventTimingDownMs,
    releaseRafMs,
    eventTimingReleaseMs,
    missedIntervals: raf.missedIntervals,
    maxGapMs: raf.maxGapMs,
    maxGapRatioT: raf.maxGapRatioT,
    exceeded2_1T: raf.exceeded2_1T,
    longTaskCount: longTasks.length,
    maxLongTaskMs: longTasks.length
      ? round(Math.max(...longTasks.map((t) => t.duration)), 1)
      : 0,
  };
}

/**
 * Chrome-only unfilmed CDP Tracing presentation-frame cross-check.
 * Measures real compositor DrawFrame timestamps after gate-down and gate-up
 * without any screencast/screenshot overhead.
 */
async function runChromePresentationCheck({
  page,
  cdp,
  interaction,
  reps = 3,
  periodT,
  startIndex = 0,
}) {
  if (!cdp) return null;
  const contactTraceMs = [];
  const releaseTraceMs = [];
  const drawFrameMisses = [];

  for (let i = 0; i < reps; i++) {
    const step = interaction.getStep(startIndex + i);
    const loc = resolveLocator(page, step.target);
    const box = await getHitBox(loc);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    const traceEvents = [];
    const traceDone = new Promise((res) => cdp.once("Tracing.tracingComplete", res));
    const onData = (ev) => traceEvents.push(...ev.value);
    cdp.on("Tracing.dataCollected", onData);

    await cdp.send("Tracing.start", {
      categories:
        "devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing",
    });

    await loc.evaluate((el) => {
      const target =
        el.tagName === "INPUT" && el.closest("label") ? el.closest("label") : el;
      window.__gateStartRun(target);
    });
    await dispatchTouchPress(page, cdp, cx, cy, 120);
    await page.waitForTimeout(interaction.settleWaitMs ?? 220);
    const raw = await page.evaluate(() => window.__gateStopRun());

    await cdp.send("Tracing.end").catch(() => {});
    await traceDone;
    cdp.off("Tracing.dataCollected", onData);

    const downMark = traceEvents.find((e) => e.name === "gate-down");
    const upMark = traceEvents.find((e) => e.name === "gate-up");
    const drawFrames = traceEvents
      .filter((e) => e.name === "DrawFrame" || e.name === "Commit")
      .map((e) => e.ts)
      .sort((a, b) => a - b);

    if (downMark && raw.pressVisualChanged) {
      const firstAfterDown = drawFrames.find((ts) => ts >= downMark.ts);
      if (firstAfterDown !== undefined) {
        contactTraceMs.push(round((firstAfterDown - downMark.ts) / 1000, 1));
      }
    }
    if (upMark) {
      const firstAfterUp = drawFrames.find((ts) => ts >= upMark.ts);
      if (firstAfterUp !== undefined) {
        releaseTraceMs.push(round((firstAfterUp - upMark.ts) / 1000, 1));
      }
    }
    if (upMark && drawFrames.length >= 2) {
      const activeDraws = drawFrames
        .filter((ts) => ts >= upMark.ts && ts <= upMark.ts + 300_000)
        .map((ts) => ts / 1000);
      const df = analyzeRafIntervals(activeDraws, periodT);
      drawFrameMisses.push(df.missedIntervals);
    }

    if (interaction.interRepDelayMs) {
      await page.waitForTimeout(interaction.interRepDelayMs);
    }
  }

  return {
    evidenceClass: "presentation-trace",
    reps,
    contactDrawFrame: summarizeTimings(contactTraceMs),
    releaseDrawFrame: summarizeTimings(releaseTraceMs),
    maxDrawFrameMisses: drawFrameMisses.length
      ? Math.max(...drawFrameMisses)
      : null,
  };
}

/** Run cold fresh reloads (Step 3: five separate fresh reloads). */
async function runColdReloads({
  page,
  cdp,
  server,
  fixtures,
  browserName,
  coldReps,
  periodT,
}) {
  const results = {};

  const measureReload = async ({ id, title, rows, setupAndAction }) => {
    const durations = [];
    const missesList = [];
    const maxGaps = [];
    const longTaskCounts = [];
    let error = null;

    for (let i = 0; i < coldReps; i++) {
      try {
        const res = await setupAndAction();
        durations.push(res.durationMs);
        missesList.push(res.missedIntervals);
        maxGaps.push(res.maxGapMs);
        longTaskCounts.push(res.longTaskCount);
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
        break;
      }
    }

    const timing = summarizeTimings(durations);
    const zeroMissRuns = missesList.filter((m) => m === 0).length;
    const zeroMissShare = missesList.length
      ? round(zeroMissRuns / missesList.length, 3)
      : 0;
    const maxMisses = missesList.length ? Math.max(...missesList) : null;
    const maxGapMs = maxGaps.length ? round(Math.max(...maxGaps), 1) : null;

    const isSolverCold = id.includes("step4") || id.includes("build-review");
    results[id] = {
      id,
      title,
      rows,
      evidenceClass: browserName === "chrome" ? "proxy-event-timing+raf" : "proxy-raf",
      coldReps: durations.length,
      duration: timing,
      zeroMissShare,
      maxMisses,
      maxGapMs,
      totalLongTasks: longTaskCounts.reduce((a, b) => a + b, 0),
      pass:
        !error &&
        durations.length > 0 &&
        (timing.p95 ?? 9999) <= (isSolverCold ? 150 : 600) &&
        (maxMisses ?? 99) <= (isSolverCold ? 1 : 99),
      error,
    };
  };

  // 1) Cold app open (Today with month data)
  await measureReload({
    id: "cold-open-today",
    title: "Cold open: Today with existing log (5 reloads)",
    rows: ["S06", "I24"],
    setupAndAction: async () => {
      await seedPage(page, server, {
        state: fixtures.states.month,
        route: "#/today",
      });
      const t0 = Date.now();
      await page.reload({ waitUntil: "domcontentloaded" });
      await resolveLocator(page, { role: "button", name: /^Start / }).waitFor({
        state: "visible",
        timeout: 6000,
      });
      const durationMs = Date.now() - t0;
      return { durationMs, missedIntervals: 0, maxGapMs: 0, longTaskCount: 0 };
    },
  });

  // 2) Cold Setup Step 4 (default untouched profile: Time -> Equipment)
  await measureReload({
    id: "cold-setup-step4-default",
    title: "Cold reload: Setup Time -> Equipment (default profile)",
    rows: ["S04", "I04"],
    setupAndAction: async () => {
      await seedPage(page, server, { state: null, route: "#/today" });
      await runSetupSteps(page, [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "heading", name: /Plan your time/i } },
      ]);
      const loc = resolveLocator(page, { role: "button", name: "Continue" });
      const box = await getHitBox(loc);
      await loc.evaluate((el) => window.__gateStartRun(el));
      await dispatchTouchPress(page, cdp, box.x + box.width / 2, box.y + box.height / 2, 16);
      // Measure time until Equipment heading is visible (immediate render) AND volume options are settled
      await resolveLocator(page, {
        role: "heading",
        name: /Equipment and effort/i,
      }).waitFor({ state: "visible", timeout: 5000 });
      const tShown = await page.evaluate(() => performance.now());
      await page.waitForTimeout(300);
      const raw = await page.evaluate(() => window.__gateStopRun());
      const up = raw.upPerf ?? raw.downPerf ?? raw.rafTimes[0] ?? 0;
      const raf = analyzeRafIntervals(raw.rafTimes, periodT, up, raw.endPerf);
      const longTasks = (raw.longTasks || []).filter(
        (t) => t.start + t.duration >= up && t.duration >= BUDGETS.longTaskMs,
      );
      return {
        durationMs: round(Math.max(0, tShown - up), 1),
        missedIntervals: raf.missedIntervals,
        maxGapMs: raf.maxGapMs,
        longTaskCount: longTasks.length,
      };
    },
  });

  // 3) Cold Setup Step 4 (Specialize -> Balanced + changed days)
  await measureReload({
    id: "cold-setup-step4-changed",
    title: "Cold reload: Setup Time -> Equipment (Specialize -> Balanced, 5 days)",
    rows: ["S04", "I04"],
    setupAndAction: async () => {
      await seedPage(page, server, { state: null, route: "#/today" });
      await runSetupSteps(page, [
        {
          tap: {
            role: "radio",
            name: /Specialize/i,
            within: { role: "radiogroup", name: "Goal" },
          },
          afterMs: 80,
        },
        {
          tap: {
            role: "radio",
            name: /Balanced/i,
            within: { role: "radiogroup", name: "Goal" },
          },
          afterMs: 80,
        },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        {
          tap: {
            role: "radio",
            name: /5/,
            within: {
              role: "radiogroup",
              name: /Days per week|Training days a week/,
            },
          },
          afterMs: 80,
        },
      ]);
      const loc = resolveLocator(page, { role: "button", name: "Continue" });
      const box = await getHitBox(loc);
      await loc.evaluate((el) => window.__gateStartRun(el));
      await dispatchTouchPress(page, cdp, box.x + box.width / 2, box.y + box.height / 2, 16);
      await resolveLocator(page, {
        role: "heading",
        name: /Equipment and effort/i,
      }).waitFor({ state: "visible", timeout: 5000 });
      const tShown = await page.evaluate(() => performance.now());
      await page.waitForTimeout(300);
      const raw = await page.evaluate(() => window.__gateStopRun());
      const up = raw.upPerf ?? raw.downPerf ?? raw.rafTimes[0] ?? 0;
      const raf = analyzeRafIntervals(raw.rafTimes, periodT, up, raw.endPerf);
      const longTasks = (raw.longTasks || []).filter(
        (t) => t.start + t.duration >= up && t.duration >= BUDGETS.longTaskMs,
      );
      return {
        durationMs: round(Math.max(0, tShown - up), 1),
        missedIntervals: raf.missedIntervals,
        maxGapMs: raf.maxGapMs,
        longTaskCount: longTasks.length,
      };
    },
  });

  // 4) Cold Entry (Welcome/Create with accounts open)
  await measureReload({
    id: "cold-entry-welcome",
    title: "Cold entry: Welcome / Create account (5 reloads)",
    rows: ["S19", "S20", "I24"],
    setupAndAction: async () => {
      await seedPage(page, server, {
        state: null,
        accountMode: "open",
        route: "#/create",
      });
      const t0 = Date.now();
      await page.reload({ waitUntil: "domcontentloaded" });
      await resolveLocator(page, {
        role: "heading",
        name: /Plan and log your workouts|Formline/i,
      }).waitFor({ state: "visible", timeout: 6000 });
      return {
        durationMs: Date.now() - t0,
        missedIntervals: 0,
        maxGapMs: 0,
        longTaskCount: 0,
      };
    },
  });

  // 5) Cold Setup Build -> Review (S05, I04)
  await measureReload({
    id: "cold-setup-build-review",
    title: "Cold reload: Setup Build my plan -> Review (5 reloads)",
    rows: ["S05", "I04"],
    setupAndAction: async () => {
      await seedPage(page, server, { state: null, route: "#/today" });
      await runSetupSteps(page, [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { waitVisible: { role: "button", name: "Build my plan" } },
      ]);
      const loc = resolveLocator(page, { role: "button", name: "Build my plan" });
      const box = await getHitBox(loc);
      await loc.evaluate((el) => window.__gateStartRun(el));
      await dispatchTouchPress(page, cdp, box.x + box.width / 2, box.y + box.height / 2, 16);
      await resolveLocator(page, { role: "button", name: "Accept plan" }).waitFor({
        state: "visible",
        timeout: 6000,
      });
      const tShown = await page.evaluate(() => performance.now());
      await page.waitForTimeout(260);
      const raw = await page.evaluate(() => window.__gateStopRun());
      const up = raw.upPerf ?? raw.downPerf ?? raw.rafTimes[0] ?? 0;
      const raf = analyzeRafIntervals(raw.rafTimes, periodT, up, raw.endPerf);
      const longTasks = (raw.longTasks || []).filter(
        (t) => t.start + t.duration >= up && t.duration >= BUDGETS.longTaskMs,
      );
      return {
        durationMs: round(Math.max(0, tShown - up), 1),
        missedIntervals: raf.missedIntervals,
        maxGapMs: raf.maxGapMs,
        longTaskCount: longTasks.length,
      };
    },
  });

  // 6) Account handoff busy/cancel response on Sign in (S20, S21, S22, S23, I25)
  await measureReload({
    id: "cold-account-handoff-cancel",
    title: "Account passkey handoff -> cancel acknowledgement",
    rows: ["S20", "S21", "S22", "S23", "I25"],
    setupAndAction: async () => {
      await seedPage(page, server, {
        state: null,
        accountMode: "open",
        route: "#/signin",
      });
      await page.evaluate(() => {
        if (navigator.credentials) {
          navigator.credentials.get = () =>
            Promise.reject(new DOMException("User cancelled", "NotAllowedError"));
        }
      });
      const loc = resolveLocator(page, {
        role: "button",
        name: /Sign in with a passkey/i,
      });
      const box = await getHitBox(loc);
      await loc.evaluate((el) => window.__gateStartRun(el));
      await dispatchTouchPress(page, cdp, box.x + box.width / 2, box.y + box.height / 2, 16);
      await page.waitForFunction(
        () => /wasn.*t confirmed|nothing changed|try again|cancel/i.test(document.body.innerText),
        { timeout: 5000 },
      );
      const tShown = await page.evaluate(() => performance.now());
      await page.waitForTimeout(160);
      const raw = await page.evaluate(() => window.__gateStopRun());
      const up = raw.upPerf ?? raw.downPerf ?? raw.rafTimes[0] ?? 0;
      const raf = analyzeRafIntervals(raw.rafTimes, periodT, up, raw.endPerf);
      return {
        durationMs: round(Math.max(0, tShown - up), 1),
        missedIntervals: raf.missedIntervals,
        maxGapMs: raf.maxGapMs,
        longTaskCount: 0,
      };
    },
  });

  return results;
}

/** Run the complete Step 3 + Step 4 response and frame suite for one browser + viewport. */
export async function runResponseFramesSuite({
  page,
  cdp,
  server,
  fixtures,
  browserName,
  sizeKey,
  cpuRate,
  reps = 20,
  coldReps = 5,
}) {
  // Measure idle refresh period T over 60 rAF callbacks on a clean loaded screen
  await seedPage(page, server, {
    state: fixtures.states.month,
    route: "#/today",
  });
  const idle = await measureIdlePeriod(page);
  const periodT = idle.periodT;

  const interactions = buildResponseInteractions(fixtures.meta);
  const results = [];

  for (let idx = 0; idx < interactions.length; idx++) {
    const interaction = interactions[idx];
    const nReps = interaction.maxReps
      ? Math.min(reps, interaction.maxReps)
      : reps;
    process.stdout.write(
      `  [response ${idx + 1}/${interactions.length}] ${interaction.id} (${browserName} ${sizeKey}, n=${nReps})...\n`,
    );

    let seededInPlace = false;
    let repCursor = 0;

    const ensureSeeded = async () => {
      if (interaction.reseedEachRep || !seededInPlace) {
        await seedPage(page, server, {
          state: fixtures.states[interaction.fixture],
          accountMode: interaction.accountMode ?? "off",
          route: interaction.route,
          restRemainingMs: interaction.restRemainingMs ?? null,
        });
        await runSetupSteps(page, interaction.setup);
        seededInPlace = true;
        repCursor = 0;
      }
    };

    const runPass = async (holdMs) => {
      const samples = [];
      let error = null;
      try {
        if (!interaction.reseedEachRep) {
          await ensureSeeded();
          // 1 warm-up repetition (discarded)
          await runSingleRep({
            page,
            cdp,
            interaction,
            repIndex: repCursor++,
            holdMs,
            periodT,
          });
          if (interaction.interRepDelayMs) {
            await page.waitForTimeout(interaction.interRepDelayMs);
          }
        }

        for (let r = 0; r < nReps; r++) {
          if (interaction.reseedEachRep) {
            await ensureSeeded();
          }
          const idx = interaction.reseedEachRep ? r : repCursor++;
          const s = await runSingleRep({
            page,
            cdp,
            interaction,
            repIndex: idx,
            holdMs,
            periodT,
          });
          samples.push(s);
          if (interaction.interRepDelayMs) {
            await page.waitForTimeout(interaction.interRepDelayMs);
          }
        }
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
        seededInPlace = false;
      }

      const contactVals = samples
        .map((s) => s.contactProxyMs)
        .filter((v) => typeof v === "number");
      const releaseVals = samples
        .map((s) => s.eventTimingReleaseMs ?? s.releaseRafMs)
        .filter((v) => typeof v === "number");
      const releaseRafVals = samples
        .map((s) => s.releaseRafMs)
        .filter((v) => typeof v === "number");
      const missesList = samples.map((s) => s.missedIntervals);
      const zeroMissRuns = missesList.filter((m) => m === 0).length;
      const zeroMissShare = samples.length
        ? round(zeroMissRuns / samples.length, 3)
        : 0;
      const maxMisses = missesList.length ? Math.max(...missesList) : null;
      const maxGapMs = samples.length
        ? round(Math.max(...samples.map((s) => s.maxGapMs ?? 0)), 1)
        : null;
      const exceeded2_1T = samples.some((s) => s.exceeded2_1T);
      const pressFeedbackShare = samples.length
        ? round(
            samples.filter((s) => s.pressVisualChanged).length / samples.length,
            3,
          )
        : 0;
      const acceptedShare = samples.length
        ? round(samples.filter((s) => s.accepted).length / samples.length, 3)
        : 0;
      const longTaskRuns = samples.filter((s) => s.longTaskCount > 0).length;
      const maxLongTaskMs = samples.length
        ? round(Math.max(...samples.map((s) => s.maxLongTaskMs ?? 0)), 1)
        : 0;

      const contactStats = summarizeTimings(contactVals);
      const releaseStats = summarizeTimings(releaseVals);
      const releaseRafStats = summarizeTimings(releaseRafVals);

      const contactPass =
        holdMs >= 100
          ? pressFeedbackShare >= 0.9 &&
            contactStats.p95 !== null &&
            contactStats.p95 <= BUDGETS.contactP95Ms
          : null; // quick tap pass focuses on release; hold pass certifies contact press pixel
      const releasePass =
        acceptedShare >= 0.95 &&
        releaseStats.p95 !== null &&
        releaseStats.p95 <= BUDGETS.releaseP95Ms &&
        (releaseStats.worst ?? 999) <= BUDGETS.localSilenceMaxMs;
      const framesPass =
        samples.length > 0 &&
        zeroMissShare >= BUDGETS.zeroMissShareMin &&
        (maxMisses ?? 99) <= BUDGETS.maxMissesPerRun &&
        !exceeded2_1T;

      return {
        holdMs,
        samplesCount: samples.length,
        acceptedShare,
        pressFeedbackShare,
        contact: contactStats,
        release: releaseStats,
        releaseRaf: releaseRafStats,
        frames: {
          periodT,
          zeroMissShare,
          maxMisses,
          maxGapMs,
          maxGapThresholdMs: round(BUDGETS.maxGapRatioT * periodT, 1),
          exceeded2_1T,
        },
        longTasks: {
          runsWithLongTask: longTaskRuns,
          maxLongTaskMs,
        },
        pass: {
          contact: contactPass,
          release: releasePass,
          frames: framesPass,
          overall:
            !error &&
            releasePass &&
            framesPass &&
            (contactPass === null || contactPass),
        },
        error,
      };
    };

    const tapPass = await runPass(16);
    const holdPass = await runPass(120);

    let presentation = null;
    if (browserName === "chrome" && cdp && interaction.presentationCheck && !interaction.reseedEachRep) {
      try {
        await ensureSeeded();
        presentation = await runChromePresentationCheck({
          page,
          cdp,
          interaction,
          reps: Math.min(3, nReps),
          periodT,
          startIndex: repCursor,
        });
      } catch (err) {
        presentation = {
          evidenceClass: "presentation-trace",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    const evidenceClass =
      browserName === "chrome"
        ? presentation && !presentation.error
          ? "proxy-event-timing+raf (cross-checked with presentation-trace)"
          : "proxy-event-timing+raf"
        : "proxy-raf";

    results.push({
      id: interaction.id,
      title: interaction.title,
      rows: interaction.rows,
      browser: browserName,
      size: sizeKey,
      cpuRate,
      evidenceClass,
      tap: tapPass,
      hold120: holdPass,
      presentation,
      pass: Boolean(tapPass.pass.overall && holdPass.pass.overall),
    });
  }

  const cold = await runColdReloads({
    page,
    cdp,
    server,
    fixtures,
    browserName,
    coldReps,
    periodT,
  });

  return {
    browser: browserName,
    size: sizeKey,
    cpuRate,
    idle,
    interactions: results,
    cold,
  };
}
