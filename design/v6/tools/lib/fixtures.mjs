// Deterministic synthetic training data generated through Formline's own
// planner, session, and progression modules.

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

  // 1) About a month of training (~14 workouts, mid-block week 4)
  let monthState = app.fresh(plan, nowAnchor - 26 * DAY);
  let tMonth = nowAnchor - 25 * DAY;
  for (let w = 1; w <= 14; w++) {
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

  const latestSessionId = monthState.history.at(-1)?.id ?? "";
  const firstTrendExerciseId =
    monthState.history.at(-1)?.entries?.[0]?.slot?.exerciseId ?? "bench-press";

  return {
    states: {
      new: null,
      fresh,
      month: monthState,
      offers: offersState,
      deload: deloadState,
      long: longState,
      workoutFresh: startedBase,
      workoutLogging,
      workoutResting,
      workoutLastSet,
      workoutComplete,
    },
    meta: {
      latestSessionId,
      firstTrendExerciseId,
      monthWorkouts: monthState.history.length,
      longWorkouts: longState.history.length,
      offerCount: app.reviewVolume(offersState).offers.length,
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
  },
) {
  server.setAccountMode(accountMode);

  // Clone and patch dynamic rest timer deadline relative to real current Date.now()
  let payloadState = state ? structuredClone(state) : null;
  if (payloadState?.active && restRemainingMs !== null) {
    payloadState.active.restUntil = Date.now() + restRemainingMs;
  }

  const saveId = `look-seed-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const syncLink =
    accountMode === "signed-in"
      ? {
          version: 1,
          accountId: server.demoAccount.id,
          unclaimed: false,
          storeId: server.demoStoreId,
          baseRevision: server.demoRevision,
          baseUpdatedAt: server.demoUpdatedAt,
          cleanSaveId: saveId,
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
    async ({ st, link, mode, sid }) => {
      try {
        localStorage.clear();
        sessionStorage.clear();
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
    { st: payloadState, link: syncLink, mode: accountMode, sid: saveId },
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
  await page.evaluate(
    () =>
      new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      ),
  );
}
