// Deterministic synthetic training data generated through Formline's own
// planner, session, and progression modules.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./build.mjs";
import { buildDrafts } from "./drafts.mjs";

const DAY = 24 * 3_600_000;
const HOUR = 3_600_000;

function realisticKg(ex) {
  if (ex.type === "bodyweight") return 0;
  if (/squat|deadlift|press|row|pulldown|leg-press/i.test(ex.id)) return 60;
  if (/curl|lateral|fly|extension|raise|face-pull/i.test(ex.id)) return 12.5;
  return 35;
}

function logOneWorkout(app, state, startedAt, opts = {}) {
  const {
    workload = "right",
    recovery = "ready",
    pump = "good",
    repBonus = 0,
    rirOverride = null,
  } = opts;
  const trainedBefore = new Set(
    state.history.flatMap((s) =>
      s.entries
        .filter((e) => e.sets.some((x) => x && x !== "skip"))
        .map((e) => app.exercise(e.slot.exerciseId).muscleGroup),
    ),
  );
  let next = app.start(state, startedAt);
  const session = structuredClone(next.active);
  for (const entry of session.entries) {
    const ex = app.exercise(entry.slot.exerciseId);
    const kg = entry.target.kg ?? realisticKg(ex);
    entry.sets = Array.from({ length: entry.target.sets }, () => ({
      kg,
      reps: Math.max(1, entry.target.reps + repBonus),
      rir: rirOverride !== null ? rirOverride : entry.target.rir,
    }));
    const m = ex.muscleGroup;
    session.feedback[m] = { workload, discomfort: false, pump };
    if (recovery && trainedBefore.has(m)) session.recovery[m] = recovery;
  }
  return app.finish({ ...next, active: session }, startedAt + 52 * 60_000);
}

/** Generate all realistic training fixtures used across stills and motions. */
export function buildFixtures(app) {
  const profile = app.applySetup(
    {
      ...app.defaultProfile(),
      goal: "balanced",
      experience: "intermediate",
      days: 4,
      minutes: 60,
      volume: "standard",
    },
    {},
  );
  const plan = app.generatePlan(profile);

  // Anchor dates relative to a recent timestamp so date labels look realistic.
  const nowAnchor = Date.now();
  const freshStart = nowAnchor - 2 * HOUR;
  const fresh = app.fresh(plan, freshStart);

  // 1) About a month of training (12 workouts = 3 full weeks, so Day 1 Upper
  //    with 5 lifts and 4-set Barbell Bench Press is next).
  let monthState = app.fresh(plan, nowAnchor - 26 * DAY);
  let tMonth = nowAnchor - 25 * DAY;
  for (let w = 1; w <= 12; w++) {
    if (monthState.blockComplete) monthState = app.nextBlock(monthState, tMonth);
    monthState = logOneWorkout(app, monthState, tMonth, {
      workload: "right",
      recovery: w > 4 ? "ready" : undefined,
      repBonus: w % 4 === 0 ? 1 : 0,
    });
    tMonth += (w % 4 === 0 ? 2.5 : 1.5) * DAY;
  }
  // Resolve any accidental offers on `month` so `month` is clean mid-block
  for (const offer of app.reviewVolume(monthState).offers) {
    if (app.canApply(monthState, offer)) {
      monthState = app.decide(monthState, offer, false);
    }
  }

  // 2) Mid-block with volume offers guaranteed on Today
  // Hard workload + sore recovery across two passes reliably earns volume
  // adjustment offers on the standard 4-day plan.
  let offersState = app.fresh(plan, nowAnchor - 24 * DAY);
  let tOffers = nowAnchor - 23 * DAY;
  for (let w = 1; w <= 16; w++) {
    if (offersState.blockComplete) {
      offersState = app.nextBlock(offersState, tOffers);
    }
    offersState = logOneWorkout(app, offersState, tOffers, {
      workload: "hard",
      recovery: "sore",
      pump: "high",
      repBonus: -1,
      rirOverride: 0,
    });
    tOffers += 2 * DAY;
    const rev = app.reviewVolume(offersState);
    if (rev.offers.length > 0 && !offersState.blockComplete) {
      break;
    }
  }

  // 3) Deload week state
  let deloadState = structuredClone(monthState);
  let tDeload = nowAnchor - 2 * DAY;
  let guard = 0;
  while (
    !(deloadState.pass > deloadState.buildingPasses && !deloadState.blockComplete) &&
    guard < 20
  ) {
    if (deloadState.blockComplete) {
      deloadState = app.nextBlock(deloadState, tDeload);
    }
    deloadState = logOneWorkout(app, deloadState, tDeload);
    tDeload += DAY;
    guard++;
  }

  // 4) Long log (~120 workouts across ~7 blocks for History fling + long-log views)
  let longState = app.fresh(plan, nowAnchor - 240 * DAY);
  let tLong = nowAnchor - 239 * DAY;
  for (let w = 1; w <= 120; w++) {
    if (longState.blockComplete) longState = app.nextBlock(longState, tLong);
    if (w % 14 === 0) {
      for (const offer of app.reviewVolume(longState).offers) {
        if (app.canApply(longState, offer)) {
          longState = app.decide(longState, offer, w % 28 === 0);
        }
      }
    }
    longState = logOneWorkout(app, longState, tLong, {
      workload: w % 5 === 0 ? "easy" : "right",
      recovery: w > 4 ? "ready" : undefined,
      repBonus: w % 6 === 0 ? 1 : 0,
    });
    tLong += 1.9 * DAY;
  }

  // 5) Active workout states derived from monthState
  const startedBase = app.start(structuredClone(monthState), nowAnchor - 12 * 60_000);

  // Logging: first set logged, rest timer cleared, ready on set 2
  const workoutLogging = structuredClone(startedBase);
  {
    const e0 = workoutLogging.active.entries[0];
    const ex0 = app.exercise(e0.slot.exerciseId);
    const kg = e0.target.kg ?? realisticKg(ex0);
    e0.sets[0] = { kg, reps: e0.target.reps, rir: e0.target.rir };
    workoutLogging.active.restUntil = null;
  }

  // Resting: first set logged, rest timer active (~85s remaining; refreshed at seed time)
  const workoutResting = structuredClone(workoutLogging);
  workoutResting.active.restUntil = nowAnchor + 85_000;

  // Last set: all sets except the final set of exercise 1 logged
  const workoutLastSet = structuredClone(startedBase);
  {
    const e0 = workoutLastSet.active.entries[0];
    const ex0 = app.exercise(e0.slot.exerciseId);
    const kg = e0.target.kg ?? realisticKg(ex0);
    for (let i = 0; i < Math.max(1, e0.sets.length - 1); i++) {
      e0.sets[i] = { kg, reps: e0.target.reps, rir: e0.target.rir };
    }
    workoutLastSet.active.restUntil = null;
  }

  // Complete: every set of every exercise logged + feedback filled, ready to Finish
  const workoutComplete = structuredClone(startedBase);
  {
    for (const entry of workoutComplete.active.entries) {
      const ex = app.exercise(entry.slot.exerciseId);
      const kg = entry.target.kg ?? realisticKg(ex);
      entry.sets = entry.sets.map(() => ({
        kg,
        reps: entry.target.reps,
        rir: entry.target.rir,
      }));
      workoutComplete.active.feedback[ex.muscleGroup] = {
        workload: "right",
        discomfort: false,
        pump: "good",
      };
    }
    workoutComplete.active.restUntil = null;
  }

  // 6) Additional states for full scorecard coverage
  // Block complete state
  let completeState = structuredClone(deloadState);
  let tComp = nowAnchor - 4 * DAY;
  let cGuard = 0;
  while (!completeState.blockComplete && cGuard < 10) {
    completeState = logOneWorkout(app, completeState, tComp);
    tComp += DAY;
    cGuard++;
  }

  // Return gap state (last workout 14 days ago)
  const returnGapState = structuredClone(monthState);
  for (const s of returnGapState.history) {
    s.startedAt -= 14 * DAY;
    if (s.finishedAt) s.finishedAt -= 14 * DAY;
  }

  // Partial finished session (only 2 sets logged, rest skipped)
  let partialState = structuredClone(startedBase);
  {
    const e0 = partialState.active.entries[0];
    const ex0 = app.exercise(e0.slot.exerciseId);
    const kg = e0.target.kg ?? realisticKg(ex0);
    e0.sets[0] = { kg, reps: e0.target.reps, rir: e0.target.rir };
    e0.sets[1] = { kg, reps: e0.target.reps, rir: e0.target.rir };
    partialState = app.finish(partialState, nowAnchor - 2 * 60_000);
  }
  const partialSessionId = partialState.history.at(-1)?.id ?? "";

  // Discomfort history + active workout with caution on lift 1
  let discomfortFinished = structuredClone(monthState);
  {
    const next = app.start(structuredClone(monthState), nowAnchor - 3 * DAY);
    const s = structuredClone(next.active);
    for (const entry of s.entries) {
      const ex = app.exercise(entry.slot.exerciseId);
      const kg = entry.target.kg ?? realisticKg(ex);
      entry.sets = entry.sets.map(() => ({
        kg,
        reps: entry.target.reps,
        rir: entry.target.rir,
      }));
      s.feedback[ex.muscleGroup] = {
        workload: "right",
        discomfort: entry === s.entries[0],
        pump: "good",
      };
    }
    discomfortFinished = app.finish({ ...next, active: s }, nowAnchor - 3 * DAY + 45 * 60_000);
  }
  const discomfortSessionId = discomfortFinished.history.at(-1)?.id ?? "";
  // Active workout whose first exercise has prior discomfort logged
  let workoutDiscomfort = structuredClone(discomfortFinished);
  {
    // Advance until Day 1 (Upper) is next again so lift 1 triggers discomfort caution
    let tD = nowAnchor - 2 * DAY;
    let g = 0;
    while (
      workoutDiscomfort.nextDayId !== monthState.plan.days[0].id &&
      g < 8
    ) {
      if (workoutDiscomfort.blockComplete) {
        workoutDiscomfort = app.nextBlock(workoutDiscomfort, tD);
      }
      workoutDiscomfort = logOneWorkout(app, workoutDiscomfort, tD);
      tD += 0.4 * DAY;
      g++;
    }
    workoutDiscomfort = app.start(workoutDiscomfort, nowAnchor - 5 * 60_000);
  }

  // One-sided work: the lifter swaps the barbell row for a one-arm dumbbell row
  // from now on (the app's own swap), then starts the workout.
  const oneArmPlan = app.swapFromNowOn(
    structuredClone(monthState),
    "barbell-row",
    "dumbbell-row",
  );
  const oneArmStarted = app.start(oneArmPlan, nowAnchor - 12 * 60_000);
  const oneArmAt = oneArmStarted.active.entries.findIndex(
    (e) => app.exercise(e.slot.exerciseId).isUnilateral,
  );
  // The app opens a workout at its first unfinished lift, so the lifts before
  // the row are done.
  const workoutUnequal = structuredClone(oneArmStarted);
  for (const entry of workoutUnequal.active.entries.slice(0, Math.max(0, oneArmAt))) {
    const kg = entry.target.kg ?? realisticKg(app.exercise(entry.slot.exerciseId));
    entry.sets = entry.sets.map(() => ({ kg, reps: entry.target.reps, rir: entry.target.rir }));
  }
  if (oneArmAt < 0) throw new Error("The one-arm row did not get into the plan");

  // A day of eight lifts: the next workout of the same plan is "Full body A".
  let eightLifts = structuredClone(monthState);
  let tEight = nowAnchor - 3 * DAY;
  for (let i = 0; i < 8; i++) {
    const day = eightLifts.plan.days.find((d) => d.id === eightLifts.nextDayId);
    if (day?.slots.length >= 8 && !eightLifts.blockComplete) break;
    if (eightLifts.blockComplete) eightLifts = app.nextBlock(eightLifts, tEight);
    eightLifts = logOneWorkout(app, eightLifts, tEight);
    tEight += 0.9 * DAY;
  }

  // Nobody has an opinion on extra sets here: offers as they first appear.
  // Round-0 exact fixtures from design/v6/round-0/fixtures.json (for §7 step 2 fixed journey)
  const round0 = {};
  const r0Path = join(REPO_ROOT, "design/v6/round-0/fixtures.json");
  if (existsSync(r0Path)) {
    try {
      const raw = JSON.parse(readFileSync(r0Path, "utf8"));
      for (const [k, jsonStr] of Object.entries(raw)) {
        try {
          round0[k] = app.importData(jsonStr);
        } catch {
          // ignore if incompatible with an older build
        }
      }
    } catch {
      // ignore
    }
  }

  const latestSessionId = monthState.history.at(-1)?.id ?? "";
  const firstTrendExerciseId =
    monthState.history.at(-1)?.entries?.[0]?.slot?.exerciseId ?? "bench-press";
  const singleHistory = logOneWorkout(
    app,
    structuredClone(fresh),
    nowAnchor - DAY,
  );
  const singleTrendExerciseId =
    singleHistory.history[0]?.entries?.[0]?.slot?.exerciseId ?? "bench-press";

  const by = "the app’s own planner and session functions";
  const how = {
    fresh: `a new four-day plan, nothing logged (${by})`,
    month: `twelve logged workouts, week 4, five lifts next (${by})`,
    eightLifts: `the month, trained on until the eight-lift day is next (${by})`,
    offers: `hard, sore weeks until the app offers a change of sets (${by})`,
    deload: `trained on until the lighter week (${by})`,
    complete: `trained on until the block is over (${by})`,
    returnGap: "the month, every date 14 days earlier",
    long: `120 workouts over several blocks (${by})`,
    workoutFresh: `the month, next workout started (${by})`,
    workoutLogging: "the started workout with set 1 logged, rest over",
    workoutResting: "the started workout with set 1 logged, rest running",
    workoutLastSet: "the started workout with all but the last set of lift 1 logged",
    workoutComplete: "the started workout with every set logged",
    workoutUnequal: `the month, barbell row swapped for a one-arm dumbbell row with the app’s own swap, workout started, the lift before it done (${by})`,
    workoutDiscomfort: `discomfort reported on lift 1, trained on until that day is next, started (${by})`,
    summaryPartial: `finished after two sets (${by})`,
    summaryDiscomfort: `finished with discomfort on lift 1 (${by})`,
    ...Object.fromEntries(
      Object.keys(round0).map((k) => [
        `round0${k[0].toUpperCase()}${k.slice(1)}`,
        `round-0 fixture “${k}”, read by the app’s own importData`,
      ]),
    ),
    single: "round-0 fixture “single”, read by the app’s own importData",
    main: "round-0 fixture “main”, read by the app’s own importData",
  };

  return {
    how,
    ...buildDrafts(app),
    states: {
      new: null,
      eightLifts,
      fresh,
      single: round0.single ?? singleHistory,
      month: monthState,
      main: round0.main ?? monthState,
      offers: offersState,
      deload: deloadState,
      complete: completeState,
      returnGap: returnGapState,
      long: longState,
      workoutFresh: startedBase,
      workoutLogging,
      workoutResting,
      workoutLastSet,
      workoutComplete,
      workoutUnequal,
      workoutDiscomfort,
      summaryPartial: partialState,
      summaryDiscomfort: discomfortFinished,
      round0Fresh: round0.fresh ?? fresh,
      round0Single: round0.single ?? singleHistory,
      round0Main: round0.main ?? monthState,
      round0Full: round0.full ?? workoutComplete,
      round0Long: round0.long ?? longState,
      round0Deload: round0.deload ?? deloadState,
      round0Complete: round0.complete ?? completeState,
    },
    meta: {
      latestSessionId,
      blockEndSessionId: completeState.history.at(-1)?.id ?? "",
      partialSessionId,
      discomfortSessionId,
      firstTrendExerciseId,
      singleTrendExerciseId,
      monthWorkouts: monthState.history.length,
      longWorkouts: longState.history.length,
      offerCount: app.reviewVolume(offersState).offers.length,
      hasBuilder: Boolean(app.builder_model),
      hasRound0Fixtures: Object.keys(round0).length === 7,
      round0FixtureKeys: Object.keys(round0),
    },
  };
}

/**
 * Seed IndexedDB (`formline` -> `snapshots`) and localStorage on `page`,
 * then reload/navigate to the requested route and wait for first paint.
 */
export async function seedPage(
  page,
  server,
  {
    state = null,
    accountMode = "off",
    route = "#/today",
    restRemainingMs = null,
    dirtySync = false,
    insets = null,
    reducedMotion = null,
    textScale = null,
    draft = null,
  },
) {
  // The builder writes its draft once more when it is left. On a picture of the
  // same address no app is running that could put an old draft back.
  if (draft || /#\/build/.test(page.url()))
    await page.goto(`${server.url}/icons/icon-192.png`, { waitUntil: "load" });
  server.setAccountMode(accountMode);
  if (accountMode === "conflict" && state) {
    // Provide a distinct valid backup document so Formline opens the real SyncPrompt
    const remoteState = structuredClone(state);
    remoteState.active = null;
    if (remoteState.plan) {
      remoteState.plan.name = `${remoteState.plan.name} (other device)`;
    }
    server.setRemoteSyncData({
      format: "formline-backup",
      version: 1,
      state: remoteState,
    });
  }

  // Optional simulated safe-area insets (e.g. { top: 47, bottom: 34 })
  await page.unroute("**/*.css").catch(() => {});
  if (insets && (insets.top || insets.bottom)) {
    const topPx = `${insets.top ?? 0}px`;
    const bottomPx = `${insets.bottom ?? 0}px`;
    await page.route("**/*.css", async (r) => {
      const resp = await r.fetch();
      let css = await resp.text();
      css = css
        .replace(/env\(\s*safe-area-inset-top(?:\s*,[^)]+)?\)/g, topPx)
        .replace(/env\(\s*safe-area-inset-bottom(?:\s*,[^)]+)?\)/g, bottomPx);
      await r.fulfill({
        status: resp.status(),
        headers: { ...resp.headers(), "content-type": "text/css; charset=utf-8" },
        body: css,
      });
    });
  }

  if (reducedMotion === "reduce" || reducedMotion === "no-preference") {
    await page.emulateMedia({ reducedMotion });
  }

  // Clone and patch dynamic rest timer deadline relative to real current Date.now()
  let payloadState = state ? structuredClone(state) : null;
  if (payloadState?.active && restRemainingMs !== null) {
    payloadState.active.restUntil = Date.now() + restRemainingMs;
  }

  const saveId = `look-seed-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const syncLink =
    accountMode === "signed-in" || accountMode === "conflict"
      ? {
          version: 1,
          accountId: server.demoAccount.id,
          unclaimed: false,
          storeId: server.demoStoreId,
          baseRevision: server.demoRevision,
          baseUpdatedAt: server.demoUpdatedAt,
          cleanSaveId: dirtySync || accountMode === "conflict" ? "older-save-id" : saveId,
          sent: null,
          replacing: null,
          paused: null,
          signedIn: server.demoAccount,
          endedByServer: false,
          lastSyncAt: Date.now() - 120_000,
          lastUploadAt: Date.now() - 120_000,
          seenSecurityAt: "2026-12-27T08:45:00.000Z",
        }
      : null;

  // Ensure we are on the app origin before touching IDB / localStorage
  if (!page.url().startsWith(server.url)) {
    await page.goto(server.url, { waitUntil: "domcontentloaded" });
  }

  await page.evaluate(
    async ({ st, link, mode, sid, draft }) => {
      try {
        localStorage.clear();
        sessionStorage.clear();
        if (draft) localStorage.setItem("formline-builder:device", draft);
        if (mode === "off") {
          localStorage.setItem(
            "formline-accounts",
            JSON.stringify({ found: false, at: Date.now() }),
          );
        } else {
          localStorage.setItem(
            "formline-accounts",
            JSON.stringify({ found: true, at: Date.now() }),
          );
        }
      } catch {
        // ignore storage errors
      }

      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("formline", 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains("snapshots")) {
            req.result.createObjectStore("snapshots");
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("snapshots", "readwrite");
        const store = tx.objectStore("snapshots");
        store.clear();
        if (st !== null) {
          store.put(
            {
              version: 1,
              revision: 1,
              savedAt: Date.now(),
              saveId: sid,
              state: st,
            },
            "current",
          );
        }
        if (link) {
          store.put(link, "sync");
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { st: payloadState, link: syncLink, mode: accountMode, sid: saveId, draft },
  );

  // Navigate cleanly via a full load to the target hash route so React mounts fresh
  const targetUrl = `${server.url}${route.startsWith("#") ? route : `#/${route}`}`;
  await page.goto("about:blank");
  await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  // Wait for Loading screen to clear if present
  await page
    .waitForFunction(
      () => {
        const body = document.body?.innerText?.trim() ?? "";
        return (
          body.length > 0 &&
          body !== "Loading…" &&
          body !== "One moment…"
        );
      },
      { timeout: 6000 },
    )
    .catch(() => {});
  if (textScale && textScale !== 1) {
    await page.evaluate((pct) => {
      document.documentElement.style.fontSize = `${pct}%`;
    }, Math.round(textScale * 100));
  }
  await page.evaluate(
    () =>
      new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      ),
  );
}
