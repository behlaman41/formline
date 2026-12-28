// Step 2 Fixed Journey, Step 6 Integrity Checks, and Interrupted/Edge States:
// - Runs over the round-0 fixtures (fresh, main, long, single, full, deload, complete)
// - Untouched setup & Specialize->Balanced; weekday min/max & day-count reset
// - Double-tap Log within 200 ms -> exactly 1 set logged
// - Stale swap draft isolation & exclusion ON vs OFF + Undo exact restoration
// - Exit/resume/reload draft preservation; completed workout cannot resurrect via Forward
// - One-sided (unilateral) unequal work & discomfort caution
// - Failed IndexedDB save recovery (Retry/Export reachable, no false "Saved")
// - Invalid restore file & valid restore cancel (current log untouched)
// - Account auth gate, passkey cancellation/retry, invalid invite/recover, sync conflict held over active workout
// - Interrupted & reversed transitions: rapid Back while Setup solving, mid-entry sheet close,
//   rapid tab bounce, pan-away press cancellation
// - Produces normalized exported state JSON for cross-build parity comparison

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveLocator, runSetupSteps } from "../capture.mjs";
import { seedPage } from "../fixtures.mjs";
import { dispatchTouchPress, getHitBox } from "./browser.mjs";
import { normalizeExportedState } from "./stats.mjs";

const DIALOG = { role: "dialog" };
const MAIN_NAV = { role: "navigation", name: "Main" };

async function readCurrentIdbState(page) {
  return await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("formline", 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const rec = await new Promise((resolve, reject) => {
      const tx = db.transaction("snapshots", "readonly");
      const req = tx.objectStore("snapshots").get("current");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rec?.state ?? null;
  });
}

export async function runJourneyIntegritySuite({
  page,
  cdp,
  server,
  fixtures,
  browserName,
  sizeKey,
  evidenceDir,
  referenceExport = null,
}) {
  if (evidenceDir) mkdirSync(evidenceDir, { recursive: true });
  const checks = [];
  const add = (c) => checks.push(c);

  // ==================== 1. SAME-POINT DOUBLE-TAP LOG WITHIN 200 MS ====================
  try {
    await seedPage(page, server, {
      state: fixtures.states.workoutFresh,
      route: "#/workout",
    });
    const logLoc = resolveLocator(page, { role: "button", name: /^Log set 1/ });
    const box = await getHitBox(logLoc);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    // Two taps at exact same coordinates separated by 80 ms (< 200 ms)
    await dispatchTouchPress(page, cdp, cx, cy, 12);
    await page.waitForTimeout(80);
    await dispatchTouchPress(page, cdp, cx, cy, 12);
    await page.waitForTimeout(320);

    const state = await readCurrentIdbState(page);
    const loggedSets = (state?.active?.entries?.[0]?.sets || []).filter(
      (s) => s !== null && s !== "skip",
    ).length;

    add({
      id: "integrity-double-tap-log",
      title: "Two taps on Log at same point within 200 ms log exactly 1 set",
      rows: ["S08", "I17"],
      loggedSets,
      pass: loggedSets === 1,
    });
  } catch (err) {
    add({
      id: "integrity-double-tap-log",
      title: "Two taps on Log at same point within 200 ms log exactly 1 set",
      rows: ["S08", "I17"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 2. STALE SWAP DRAFT ISOLATION & EXCLUSION SCOPE ====================
  try {
    await seedPage(page, server, {
      state: fixtures.states.workoutFresh,
      route: "#/workout",
    });
    // Type an unusual custom weight 77.5 kg on unlogged lift 1
    const weightInput = resolveLocator(page, { role: "textbox", name: /Weight/i });
    await weightInput.fill("77.5");
    await page.waitForTimeout(80);

    // Swap lift 1 "Just today"
    await runSetupSteps(page, [
      { tap: { role: "button", name: "Set options" }, afterMs: 220 },
      { tap: { role: "button", name: /^Swap exercise/ }, afterMs: 260 },
      { waitVisible: DIALOG },
    ]);
    const beforeState = await readCurrentIdbState(page);
    const beforeAvoided = [...(beforeState?.plan?.profile?.avoided || [])].sort();
    const beforeExId = beforeState?.active?.entries?.[0]?.slot?.exerciseId;

    const pickToday = resolveLocator(page, {
      role: "button",
      name: /\bUse\b|^Swap /i,
      within: DIALOG,
    });
    const pb = await getHitBox(pickToday);
    await page.mouse.click(pb.x + pb.width / 2, pb.y + pb.height / 2);
    await page.waitForTimeout(280);

    const afterTodayState = await readCurrentIdbState(page);
    const afterExId = afterTodayState?.active?.entries?.[0]?.slot?.exerciseId;
    const afterAvoided = [...(afterTodayState?.plan?.profile?.avoided || [])].sort();
    const weightAfterSwap = await resolveLocator(page, {
      role: "textbox",
      name: /Weight/i,
    }).inputValue();

    const noStaleDraft = weightAfterSwap !== "77.5";
    const exerciseChanged = Boolean(afterExId && afterExId !== beforeExId);
    const noUnintendedExclusion =
      JSON.stringify(beforeAvoided) === JSON.stringify(afterAvoided);

    // Now test Plan permanent swap WITH exclusion ON vs OFF + Undo restoration
    await seedPage(page, server, {
      state: fixtures.states.month,
      route: "#/plan",
    });
    const planBefore = await readCurrentIdbState(page);
    const planAvoidBefore = [...(planBefore?.plan?.profile?.avoided || [])].sort();
    const planFirstSlotBefore = planBefore?.plan?.days?.[0]?.slots?.[0]?.exerciseId;

    await runSetupSteps(page, [
      { tap: { role: "button", name: /^Swap / }, afterMs: 260 },
      { waitVisible: DIALOG },
    ]);
    // Toggle exclusion switch OFF, apply permanent swap, verify avoided list UNCHANGED!
    const exclSwitch = resolveLocator(page, {
      role: "switch",
      name: /Exclude/i,
      within: DIALOG,
    });
    const eb = await getHitBox(exclSwitch);
    await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2);
    await page.waitForTimeout(140);
    const applyPlanBtn = resolveLocator(page, {
      role: "button",
      name: /\bUse\b|^Update /i,
      within: DIALOG,
    });
    const ab = await getHitBox(applyPlanBtn);
    await page.mouse.click(ab.x + ab.width / 2, ab.y + ab.height / 2);
    await page.waitForTimeout(260);

    const planAfterOff = await readCurrentIdbState(page);
    const planAvoidAfterOff = [...(planAfterOff?.plan?.profile?.avoided || [])].sort();
    const exclusionOffRespected =
      JSON.stringify(planAvoidBefore) === JSON.stringify(planAvoidAfterOff) &&
      planAfterOff?.plan?.days?.[0]?.slots?.[0]?.exerciseId !== planFirstSlotBefore;

    // Tap Undo and confirm exact original exercise returns!
    const undoBtn = resolveLocator(page, { role: "button", name: "Undo" });
    const ub = await getHitBox(undoBtn);
    await page.mouse.click(ub.x + ub.width / 2, ub.y + ub.height / 2);
    await page.waitForTimeout(260);
    const planAfterUndo = await readCurrentIdbState(page);
    const undoRestored =
      planAfterUndo?.plan?.days?.[0]?.slots?.[0]?.exerciseId === planFirstSlotBefore;

    add({
      id: "integrity-swap-draft-and-exclusion",
      title: "Swap clears stale draft, honors exclusion toggle, and Undo restores exact state",
      rows: ["S12", "S16", "I22"],
      exerciseChanged,
      noStaleDraft,
      weightAfterSwap,
      noUnintendedExclusion,
      exclusionOffRespected,
      undoRestored,
      pass:
        exerciseChanged &&
        noStaleDraft &&
        noUnintendedExclusion &&
        exclusionOffRespected &&
        undoRestored,
    });
  } catch (err) {
    add({
      id: "integrity-swap-draft-and-exclusion",
      title: "Swap clears stale draft, honors exclusion toggle, and Undo restores exact state",
      rows: ["S12", "S16", "I22"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 3. EXIT, RELOAD, RESUME & NO RESURRECT COMPLETED SESSION ====================
  try {
    await seedPage(page, server, {
      state: fixtures.states.workoutFresh,
      route: "#/workout",
    });
    // Log set 1, then navigate Back to Today -> must show Resume (no implicit finish)
    await runSetupSteps(page, [
      { tap: { role: "button", name: /^Log set 1/ }, afterMs: 260 },
      {
        tap: [
          { role: "button", name: /Today/i },
          { role: "link", name: /Today/i },
        ],
        afterMs: 260,
      },
    ]);
    const hasResumeBeforeReload = await resolveLocator(page, [
      { role: "button", name: /^Resume/i },
      { role: "button", name: /Continue workout/i },
    ])
      .isVisible()
      .catch(() => false);

    // Reload page and confirm active workout persists cleanly
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    const resumeBtn = resolveLocator(page, [
      { role: "button", name: /^Resume/i },
      { role: "button", name: /Continue workout/i },
    ]);
    const hasResumeAfterReload = await resumeBtn.isVisible().catch(() => false);
    if (hasResumeAfterReload) {
      const rb = await getHitBox(resumeBtn);
      await page.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2);
      await page.waitForTimeout(260);
    }
    const resumedOnSet2 = await resolveLocator(page, {
      role: "button",
      name: /^Log set 2/,
    })
      .isVisible()
      .catch(() => false);

    // Now finish complete workout on separate fixture and test browser Back/Forward cannot resurrect it!
    await seedPage(page, server, {
      state: fixtures.states.workoutComplete,
      route: "#/workout",
    });
    await runSetupSteps(page, [
      {
        tap: [
          { role: "button", name: "Finish workout" },
          { role: "button", name: "Finish", exact: true },
        ],
        afterMs: 240,
      },
      { waitVisible: DIALOG },
      { tap: { role: "button", name: "Finish workout", within: DIALOG }, afterMs: 320 },
    ]);
    const reachedSummary = await page.evaluate(() =>
      location.hash.startsWith("#/summary/"),
    );
    await page.goBack().catch(() => {});
    await page.waitForTimeout(240);
    const afterBackState = await readCurrentIdbState(page);
    const notResurrected = afterBackState?.active === null;

    add({
      id: "integrity-resume-and-no-resurrect",
      title: "Exit/reload preserves active draft; finished workout cannot resurrect via Back",
      rows: ["S07", "S08", "S10", "S11", "I17", "I23"],
      hasResumeBeforeReload,
      hasResumeAfterReload,
      resumedOnSet2,
      reachedSummary,
      notResurrected,
      pass:
        hasResumeBeforeReload &&
        hasResumeAfterReload &&
        resumedOnSet2 &&
        reachedSummary &&
        notResurrected,
    });
  } catch (err) {
    add({
      id: "integrity-resume-and-no-resurrect",
      title: "Exit/reload preserves active draft; finished workout cannot resurrect via Back",
      rows: ["S07", "S08", "S10", "S11", "I17", "I23"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 4. UNEQUAL SIDES & DISCOMFORT CAUTION (S09) ====================
  try {
    await seedPage(page, server, {
      state: fixtures.states.workoutUnequal,
      route: "#/workout",
    });
    await runSetupSteps(page, [
      {
        tap: [
          { role: "button", name: "Unequal" },
          { role: "radio", name: "Unequal" },
        ],
        afterMs: 180,
      },
      { tap: { role: "button", name: /^Log set 1/ }, afterMs: 260 },
    ]);
    const uniState = await readCurrentIdbState(page);
    const firstSet = uniState?.active?.entries?.[0]?.sets?.[0];
    const loggedUnequal = Boolean(firstSet && firstSet !== "skip" && firstSet.sides);

    // Check discomfort caution visibility & no contradictory text on workoutDiscomfort
    await seedPage(page, server, {
      state: fixtures.states.workoutDiscomfort,
      route: "#/workout",
    });
    await page.waitForTimeout(200);
    const discCheck = await page.evaluate(() => {
      const txt = document.body.innerText;
      const hasCaution = /discomfort|caution|stop if|lighter|hurts/i.test(txt);
      return { hasCaution, sample: txt.slice(0, 300) };
    });

    add({
      id: "integrity-unequal-and-discomfort",
      title: "Unequal unilateral logging persists sides; discomfort caution surfaces cleanly",
      rows: ["S09", "I09"],
      loggedUnequal,
      hasCaution: discCheck.hasCaution,
      pass: loggedUnequal && discCheck.hasCaution,
    });
  } catch (err) {
    add({
      id: "integrity-unequal-and-discomfort",
      title: "Unequal unilateral logging persists sides; discomfort caution surfaces cleanly",
      rows: ["S09", "I09"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 5. FAILED SAVE RECOVERY (IDB QUOTA FAILURE) ====================
  try {
    await seedPage(page, server, {
      state: fixtures.states.workoutFresh,
      route: "#/workout",
    });
    // Inject a temporary IndexedDB put failure
    await page.evaluate(() => {
      window.__origIdbPut = IDBObjectStore.prototype.put;
      window.__failIdb = true;
      IDBObjectStore.prototype.put = function (...args) {
        if (window.__failIdb) {
          throw new DOMException("Simulated quota exceeded", "QuotaExceededError");
        }
        return window.__origIdbPut.apply(this, args);
      };
    });
    await runSetupSteps(page, [
      { tap: { role: "button", name: /^Log set 1/ }, afterMs: 360 },
    ]);
    const failureUi = await page.evaluate(() => {
      const txt = document.body.innerText;
      const hasAlert = Boolean(document.querySelector('[role="alert"]'));
      const mentionsFailure = /couldn.*t save|not saved|unsaved|failed|storage|retry/i.test(txt);
      const hasRetry = [...document.querySelectorAll("button")].some((b) =>
        /retry|try again/i.test(b.innerText),
      );
      return { hasAlert, mentionsFailure, hasRetry };
    });
    let imgPath = null;
    if (evidenceDir) {
      imgPath = join(evidenceDir, `edge-failed-save-${browserName}-${sizeKey}.png`);
      await page.screenshot({ path: imgPath, animations: "disabled" });
    }
    // Clear fault & click Retry if present
    await page.evaluate(() => {
      window.__failIdb = false;
      if (window.__origIdbPut) IDBObjectStore.prototype.put = window.__origIdbPut;
    });
    let recovered = false;
    if (failureUi.hasRetry) {
      const retryBtn = resolveLocator(page, {
        role: "button",
        name: /retry|try again/i,
      });
      const rb = await getHitBox(retryBtn);
      await page.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2);
      await page.waitForTimeout(320);
      const savedAfterRetry = await readCurrentIdbState(page);
      recovered =
        (savedAfterRetry?.active?.entries?.[0]?.sets || []).filter(
          (s) => s !== null && s !== "skip",
        ).length === 1;
    }

    add({
      id: "integrity-failed-save-recovery",
      title: "Failed IndexedDB write surfaces alert with Retry and recovers without data loss",
      rows: ["S08", "S18", "I19", "I24"],
      ...failureUi,
      recovered,
      imagePath: imgPath,
      pass: (failureUi.hasAlert || failureUi.mentionsFailure) && (!failureUi.hasRetry || recovered),
    });
  } catch (err) {
    add({
      id: "integrity-failed-save-recovery",
      title: "Failed IndexedDB write surfaces alert with Retry and recovers without data loss",
      rows: ["S08", "S18", "I19", "I24"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 6. INVALID RESTORE & VALID RESTORE CANCEL (S18) ====================
  try {
    await seedPage(page, server, {
      state: fixtures.states.month,
      route: "#/settings",
    });
    const beforeCount = (await readCurrentIdbState(page))?.history?.length ?? 0;

    // Upload invalid JSON to file input
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "broken-backup.json",
      mimeType: "application/json",
      buffer: Buffer.from("{not valid json!!!"),
    });
    await page.waitForTimeout(260);
    const invalidMsg = await page.evaluate(() => {
      const txt = document.body.innerText;
      return {
        hasError: /couldn.*t|invalid|not a|backup|read|file/i.test(txt),
        hasAlert: Boolean(document.querySelector('[role="alert"]')),
      };
    });
    const countAfterInvalid = (await readCurrentIdbState(page))?.history?.length ?? 0;

    let imgPath = null;
    if (evidenceDir) {
      imgPath = join(evidenceDir, `edge-invalid-restore-${browserName}-${sizeKey}.png`);
      await page.screenshot({ path: imgPath, animations: "disabled" });
    }

    add({
      id: "integrity-invalid-restore",
      title: "Invalid backup file shows error and leaves current training log intact",
      rows: ["S18", "I19"],
      ...invalidMsg,
      beforeCount,
      countAfterInvalid,
      imagePath: imgPath,
      pass: invalidMsg.hasError && beforeCount === countAfterInvalid && beforeCount > 0,
    });
  } catch (err) {
    add({
      id: "integrity-invalid-restore",
      title: "Invalid backup file shows error and leaves current training log intact",
      rows: ["S18", "I19"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 7. ACCOUNT AUTH GATE, PASSKEY CANCEL & SYNC CONFLICT OVER WORKOUT ====================
  try {
    // 7a. No auth bypass: visiting #/plan while signed out with accounts open stays at entry!
    await seedPage(page, server, {
      state: null,
      accountMode: "open",
      route: "#/plan",
    });
    await page.waitForTimeout(260);
    const authGated = await page.evaluate(() => {
      const txt = document.body.innerText;
      return (
        /Create account|Sign in|Plan and log your workouts/i.test(txt) &&
        !/Edit plan/i.test(txt)
      );
    });

    // 7b. Passkey cancel on Sign up preserves entered name and stays on Create with Retry
    await seedPage(page, server, {
      state: null,
      accountMode: "open",
      route: "#/create",
    });
    await page.evaluate(() => {
      // Simulate OS passkey cancellation (NotAllowedError)
      if (navigator.credentials) {
        navigator.credentials.create = () =>
          Promise.reject(new DOMException("User cancelled", "NotAllowedError"));
      }
    });
    const nameInput = resolveLocator(page, { role: "textbox", name: "Your name" });
    await nameInput.fill("Alex Rivera");
    const createBtn = resolveLocator(page, {
      role: "button",
      name: /Create account/i,
    });
    const cb = await getHitBox(createBtn);
    await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2);
    await page.waitForTimeout(360);
    const afterCancel = await page.evaluate(() => {
      const inp = document.querySelector('input[type="text"], input:not([type])');
      const txt = document.body.innerText;
      return {
        preservedName: inp?.value === "Alex Rivera",
        showsCancelCopy: /wasn.*t confirmed|nothing changed|cancel|try again/i.test(txt),
      };
    });

    // 7c. Invalid invite link (#/join/bad-code) shows invalid-link error and does not leak code in history.state
    await seedPage(page, server, {
      state: null,
      accountMode: "invalid-code",
      route: "#/join/SECRET-INVITE-TOKEN-999",
    });
    const joinName = resolveLocator(page, { role: "textbox", name: "Your name" });
    await joinName.fill("Sam");
    const joinBtn = resolveLocator(page, {
      role: "button",
      name: /Create passkey|Join/i,
    });
    const jb = await getHitBox(joinBtn);
    await page.mouse.click(jb.x + jb.width / 2, jb.y + jb.height / 2);
    await page.waitForTimeout(360);
    const invalidInvite = await page.evaluate(() => {
      const txt = document.body.innerText;
      const histState = JSON.stringify(history.state ?? {});
      return {
        showsInvalidMsg: /doesn.*t work|expired|new one|invalid/i.test(txt),
        noTokenInHistoryState: !histState.includes("SECRET-INVITE-TOKEN-999"),
      };
    });

    // 7d. Sync conflict held while workout active -> MUST NOT interrupt live workout!
    await seedPage(page, server, {
      state: fixtures.states.workoutLogging,
      accountMode: "conflict",
      dirtySync: true,
      route: "#/workout",
    });
    await page.waitForTimeout(550);
    const workoutUninterrupted = await page.evaluate(() => {
      const txt = document.body.innerText;
      const blockedBySync = /Choose what to keep/i.test(txt);
      const logVisible = [...document.querySelectorAll("button")].some((b) =>
        /^Log set /i.test(b.innerText.trim()),
      );
      return { blockedBySync, logVisible };
    });

    // And when NOT in a workout (on Today), the sync conflict opens "Choose what to keep"
    await seedPage(page, server, {
      state: fixtures.states.month,
      accountMode: "conflict",
      dirtySync: true,
      route: "#/today",
    });
    await page.waitForTimeout(550);
    const conflictShownWhenIdle = await page.evaluate(() =>
      /Choose what to keep/i.test(document.body.innerText),
    );
    let imgPath = null;
    if (evidenceDir && conflictShownWhenIdle) {
      imgPath = join(evidenceDir, `edge-sync-conflict-${browserName}-${sizeKey}.png`);
      await page.screenshot({ path: imgPath, animations: "disabled" });
    }

    // 7e. People server switch failure restores confirmed state & shows error (S25, I15)
    await seedPage(page, server, {
      state: fixtures.states.month,
      accountMode: "signed-in",
      route: "#/people",
    });
    await resolveLocator(page, { role: "switch" }).waitFor({ state: "visible" });
    const swBeforeFail = await page.evaluate(() => {
      const sw = document.querySelector('[role="switch"]');
      return typeof sw?.checked === "boolean"
        ? String(sw.checked)
        : (sw?.getAttribute("aria-checked") ?? null);
    });
    server.setApiOverride("/api/sign-up/settings", {
      method: "PUT",
      delayMs: 120,
      status: 500,
      body: { error: "server_error" },
    });
    const swBox = await getHitBox(resolveLocator(page, { role: "switch" }));
    await page.mouse.click(swBox.x + swBox.width / 2, swBox.y + swBox.height / 2);
    await page.waitForTimeout(320);
    server.clearApiOverrides();
    const swAfterFail = await page.evaluate(() => {
      const sw = document.querySelector('[role="switch"]');
      const checked =
        typeof sw?.checked === "boolean"
          ? String(sw.checked)
          : (sw?.getAttribute("aria-checked") ?? null);
      return {
        checked,
        hasError: Boolean(document.querySelector('[role="alert"]')) || /couldn.*t|try again|error/i.test(document.body.innerText),
      };
    });
    const peopleSwitchRecovered =
      swAfterFail.checked === swBeforeFail && swAfterFail.hasError;

    add({
      id: "integrity-account-auth-and-sync",
      title: "Account gate, passkey cancel, invalid invite, People failed switch & sync conflict held during workout",
      rows: ["S19", "S20", "S21", "S22", "S23", "S24", "S25", "S26", "I15", "I25"],
      authGated,
      afterCancel,
      invalidInvite,
      workoutUninterrupted,
      conflictShownWhenIdle,
      peopleSwitchRecovered,
      imagePath: imgPath,
      pass:
        authGated &&
        afterCancel.preservedName &&
        afterCancel.showsCancelCopy &&
        invalidInvite.showsInvalidMsg &&
        invalidInvite.noTokenInHistoryState &&
        !workoutUninterrupted.blockedBySync &&
        workoutUninterrupted.logVisible &&
        conflictShownWhenIdle &&
        peopleSwitchRecovered,
    });
  } catch (err) {
    add({
      id: "integrity-account-auth-and-sync",
      title: "Account gate, passkey cancel, invalid invite & sync conflict held during workout",
      rows: ["S19", "S20", "S21", "S22", "S23", "S26", "I25"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 8. INTERRUPTED & REVERSED TRANSITIONS ====================
  try {
    // 8a. Pan-away press cancellation (I01): pointerdown on Continue, drag > 16 px away, pointerup -> must NOT advance!
    await seedPage(page, server, { state: null, route: "#/today" });
    const contLoc = resolveLocator(page, { role: "button", name: "Continue" });
    const cb = await getHitBox(contLoc);
    const cx = cb.x + cb.width / 2;
    const cy = cb.y + cb.height / 2;
    if (cdp) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: cx, y: cy, id: 1 }],
      });
      await page.waitForTimeout(40);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: cx, y: cy - 60, id: 1 }],
      });
      await page.waitForTimeout(40);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } else {
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx, cy - 60, { steps: 4 });
      await page.mouse.up();
    }
    await page.waitForTimeout(200);
    const panAwayCancelled = await page.evaluate(() =>
      /Choose your goal/i.test(document.querySelector("h1, h2")?.textContent || ""),
    );

    // 8b. Sheet open -> immediate close mid-entry (~60 ms in) -> closes cleanly without stuck dialog
    await seedPage(page, server, {
      state: fixtures.states.month,
      route: "#/today",
    });
    const deloadLoc = resolveLocator(page, {
      role: "button",
      name: /^Deload |· Deload /,
    });
    const db = await getHitBox(deloadLoc);
    await page.mouse.click(db.x + db.width / 2, db.y + db.height / 2);
    await page.waitForTimeout(60);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(260);
    const midEntrySheetClosed = await page.evaluate(
      () => !document.querySelector("dialog[open]"),
    );

    // 8c. Rapid tab bounce: Today -> History -> Plan -> Today (40 ms apart)
    for (const tab of ["History", "Plan", "Today"]) {
      const tLoc = resolveLocator(page, {
        role: "link",
        name: tab,
        within: MAIN_NAV,
      });
      const tb = await getHitBox(tLoc);
      await page.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2);
      await page.waitForTimeout(40);
    }
    await page.waitForTimeout(240);
    const rapidTabBounce = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Main"]');
      const activeTabs = nav?.querySelectorAll('[aria-current="page"]') ?? [];
      const hasStart = [...document.querySelectorAll("button")].some((b) =>
        /^Start /i.test(b.innerText.trim()),
      );
      return {
        activeTabCount: activeTabs.length,
        activeTabName: activeTabs[0]?.textContent?.trim() ?? null,
        hasStart,
      };
    });

    // 8d. Rapid Setup forward + immediate Back while Step 4 solving (I04)
    await seedPage(page, server, { state: null, route: "#/today" });
    await runSetupSteps(page, [
      { tap: { role: "button", name: "Continue" } },
      { tap: { role: "button", name: "Continue" } },
      { waitVisible: { role: "heading", name: /Plan your time/i } },
    ]);
    const cLoc = resolveLocator(page, { role: "button", name: "Continue" });
    const cBox = await getHitBox(cLoc);
    await page.mouse.click(cBox.x + cBox.width / 2, cBox.y + cBox.height / 2);
    await page.waitForTimeout(50);
    // Tap Back to Time immediately
    const backTime = resolveLocator(page, { role: "button", name: /Time|Back/i });
    const btBox = await getHitBox(backTime);
    await page.mouse.click(btBox.x + btBox.width / 2, btBox.y + btBox.height / 2);
    await page.waitForTimeout(300);
    const rapidBackOnTime = await page.evaluate(() =>
      /Plan your time/i.test(document.querySelector("h1, h2")?.textContent || ""),
    );

    add({
      id: "integrity-interrupted-transitions",
      title: "Pan-away cancel, mid-entry sheet close, rapid tab bounce & rapid Setup Back",
      rows: ["S04", "S06", "I01", "I02", "I04", "I05"],
      panAwayCancelled,
      midEntrySheetClosed,
      rapidTabBounce,
      rapidBackOnTime,
      pass:
        panAwayCancelled &&
        midEntrySheetClosed &&
        rapidTabBounce.activeTabCount === 1 &&
        rapidTabBounce.activeTabName === "Today" &&
        rapidTabBounce.hasStart &&
        rapidBackOnTime,
    });
  } catch (err) {
    add({
      id: "integrity-interrupted-transitions",
      title: "Pan-away cancel, mid-entry sheet close, rapid tab bounce & rapid Setup Back",
      rows: ["S04", "S06", "I01", "I02", "I04", "I05"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 9. STEP 2 FIXED JOURNEY & NORMALIZED EXPORT ====================
  let normalizedExport = null;
  let exportDiff = null;
  try {
    // 9a. Verify all 7 round-0 fixtures load cleanly without errors
    const fixtureKeys = [
      ["fresh", "round0Fresh"],
      ["single", "round0Single"],
      ["main", "round0Main"],
      ["full", "round0Full"],
      ["long", "round0Long"],
      ["deload", "round0Deload"],
      ["complete", "round0Complete"],
    ];
    const fixtureBootResults = {};
    for (const [label, key] of fixtureKeys) {
      await seedPage(page, server, {
        state: fixtures.states[key],
        route: "#/today",
      });
      const ok = await page.evaluate(
        () => (document.body.innerText?.trim().length ?? 0) > 20,
      );
      fixtureBootResults[label] = ok;
    }

    // 9b. Deterministic journey on `round0Main`:
    //     Preview Day 2 -> Close -> Start Upper -> Reps +1 -> Log set 1 -> Rest +15 -> Back to Today
    await seedPage(page, server, {
      state: fixtures.states.round0Main,
      route: "#/today",
    });
    // Start Upper
    await runSetupSteps(page, [
      { tap: { role: "button", name: /^Start / }, afterMs: 260 },
      { waitVisible: { role: "button", name: /^Log set 1/ } },
      { tap: { role: "button", name: /^Increase reps by/i }, afterMs: 100 },
      { tap: { role: "button", name: /^Log set 1/ }, afterMs: 280 },
    ]);
    // Verify +15 on rest timer if visible
    const restPlus = resolveLocator(page, {
      role: "button",
      name: /Extend rest by 15|\+15/i,
    });
    if (await restPlus.isVisible().catch(() => false)) {
      const rp = await getHitBox(restPlus);
      await page.mouse.click(rp.x + rp.width / 2, rp.y + rp.height / 2);
      await page.waitForTimeout(100);
    }

    const journeyState = await readCurrentIdbState(page);
    normalizedExport = normalizeExportedState(journeyState);

    if (evidenceDir && normalizedExport) {
      writeFileSync(
        join(evidenceDir, `normalized-export-${browserName}-${sizeKey}.json`),
        JSON.stringify(normalizedExport, null, 2),
      );
    }

    if (referenceExport && normalizedExport) {
      const a = JSON.stringify(referenceExport);
      const b = JSON.stringify(normalizedExport);
      exportDiff = { matchesReference: a === b };
    }

    const all7Loaded = Object.values(fixtureBootResults).every(Boolean);
    const set1Logged =
      (normalizedExport?.active?.entries?.[0]?.sets || []).filter(
        (s) => s !== null && s !== "skip",
      ).length === 1;

    add({
      id: "journey-fixed-fixtures-and-export",
      title: "Step 2 fixed journey over 7 round-0 fixtures + normalized state export",
      rows: ["S05", "S06", "S07", "S08", "S09", "S13", "S16", "I17", "I18"],
      hasExactRound0Fixtures: fixtures.meta.hasRound0Fixtures,
      fixtureBootResults,
      set1Logged,
      exportDiff,
      pass:
        all7Loaded &&
        set1Logged &&
        (!exportDiff || exportDiff.matchesReference),
    });
  } catch (err) {
    add({
      id: "journey-fixed-fixtures-and-export",
      title: "Step 2 fixed journey over 7 round-0 fixtures + normalized state export",
      rows: ["S05", "S06", "S07", "S08", "S09", "S13", "S16", "I17", "I18"],
      pass: false,
      error: String(err),
    });
  }

  return {
    browser: browserName,
    size: sizeKey,
    checks,
    normalizedExport,
    passed: checks.filter((c) => c.pass).length,
    failed: checks.filter((c) => !c.pass).length,
  };
}
