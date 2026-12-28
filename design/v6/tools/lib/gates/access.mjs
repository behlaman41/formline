// Step 6 Access, Contrast, Focus, Reduced Motion & 200% Text suite:
// - 44x44 target check + corner & center hit tests + non-overlap check
// - WCAG 2.1 text contrast (>= 4.5:1) & essential boundary/focus contrast (>= 3.0:1)
// - Accessible names, keyboard operation, native modal containment, Escape/backdrop/focus return
// - Reduced motion (static + mid-flight preference change)
// - 200% text scaling at 320x568 without lost functions or horizontal overflow

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { resolveLocator, runSetupSteps } from "../capture.mjs";
import { seedPage } from "../fixtures.mjs";
import { getHitBox } from "./browser.mjs";
import { BUDGETS, round } from "./stats.mjs";

const DIALOG = { role: "dialog" };

/**
 * In-page audit of:
 *  1) Every independent interactive target: >= 44x44, 5-point hit test (center + 4 corners), non-overlap
 *  2) Text contrast >= 4.5:1 (with alpha compositing) & essential boundary contrast >= 3.0:1
 *  3) Accessible names on all interactive elements
 */
async function auditScreenAccess(page) {
  return await page.evaluate(() => {
    const activeRoot = document.querySelector("dialog[open]") || document.body;

    // Color parsing & WCAG 2.1 luminance
    const parseRgba = (str) => {
      if (!str || str === "transparent") return [0, 0, 0, 0];
      const m = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
      if (!m) return null;
      return [
        Number(m[1]),
        Number(m[2]),
        Number(m[3]),
        m[4] !== undefined ? Number(m[4]) : 1,
      ];
    };
    const composite = (fg, bg) => {
      const a = fg[3];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
        1,
      ];
    };
    const relLum = ([r, g, b]) => {
      const f = (c) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const contrast = (c1, c2) => {
      const l1 = relLum(c1);
      const l2 = relLum(c2);
      const hi = Math.max(l1, l2);
      const lo = Math.min(l1, l2);
      return (hi + 0.05) / (lo + 0.05);
    };
    const resolveBg = (el) => {
      const layers = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const bg = parseRgba(getComputedStyle(cur).backgroundColor);
        if (bg && bg[3] > 0.005) {
          layers.push(bg);
          if (bg[3] >= 0.999) break;
        }
        cur = cur.parentElement;
      }
      let out = [240, 241, 237, 1]; // fallback canvas #F0F1ED
      for (let i = layers.length - 1; i >= 0; i--) {
        out = composite(layers[i], out);
      }
      return out;
    };

    const isSrOnly = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 2 && r.height <= 2) return true;
      const cs = getComputedStyle(el);
      if (cs.clip === "rect(0px, 0px, 0px, 0px)" || cs.clipPath === "inset(50%)")
        return true;
      return Boolean(el.closest('[class$="-sr"], .sr-only'));
    };

    const isVisible = (el) => {
      const cs = getComputedStyle(el);
      if (
        cs.display === "none" ||
        cs.visibility === "hidden" ||
        Number(cs.opacity) < 0.02
      )
        return false;
      if (isSrOnly(el)) return false;
      const closedDetails = el.closest("details:not([open])");
      if (
        closedDetails &&
        !closedDetails.querySelector(":scope > summary")?.contains(el)
      )
        return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };

    const describe = (el) => {
      const tag = el.tagName.toLowerCase();
      const cls =
        typeof el.className === "string" && el.className.trim()
          ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
          : "";
      const name = (
        el.getAttribute("aria-label") ||
        el.innerText ||
        el.getAttribute("placeholder") ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 48);
      return { selector: `${tag}${cls}`, role: el.getAttribute("role") || tag, name };
    };

    // ==================== 1. TARGETS: SIZE + 5-POINT HIT TEST + OVERLAP ====================
    const rawCandidates = activeRoot.querySelectorAll(
      "a[href], button, summary, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=switch], [role=checkbox], [role=radio], [role=slider], [role=tab]",
    );
    const seen = new Set();
    const targets = [];
    for (const el of rawCandidates) {
      let hitEl = el;
      if (el.tagName === "INPUT") {
        const lbl = el.closest("label");
        if (lbl) hitEl = lbl;
      }
      if (seen.has(hitEl)) continue;
      seen.add(hitEl);
      if (!isVisible(hitEl)) continue;
      const r = hitEl.getBoundingClientRect();
      if (r.width <= 2 && r.height <= 2) continue;
      targets.push({ el, hitEl, info: describe(hitEl) });
    }

    const smallTargets = [];
    const cornerHitFailures = [];
    const missingNames = [];
    const targetRects = [];

    for (const { el, hitEl, info } of targets) {
      // Accessible name check
      const accName = (
        el.getAttribute("aria-label") ||
        hitEl.getAttribute("aria-label") ||
        (el.getAttribute("aria-labelledby")
          ? document.getElementById(el.getAttribute("aria-labelledby"))?.textContent
          : "") ||
        hitEl.innerText ||
        el.getAttribute("title") ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim();
      if (!accName) {
        missingNames.push(info);
      }

      // Scroll into view for accurate viewport hit-testing
      try {
        hitEl.scrollIntoView({ block: "nearest", inline: "nearest" });
      } catch {
        // ignore
      }
      const r = hitEl.getBoundingClientRect();
      targetRects.push({ hitEl, info, r });

      if (r.width < 43.95 || r.height < 43.95) {
        smallTargets.push({
          ...info,
          width: Math.round(r.width * 10) / 10,
          height: Math.round(r.height * 10) / 10,
        });
      }

      // 5-point hit test: center + 4 corners inset by 2 px (for elements within viewport)
      if (
        r.top >= 0 &&
        r.bottom <= window.innerHeight &&
        r.left >= 0 &&
        r.right <= window.innerWidth &&
        r.width >= 6 &&
        r.height >= 6
      ) {
        const inset = Math.min(3, r.width / 4, r.height / 4);
        const pts = [
          ["center", r.left + r.width / 2, r.top + r.height / 2],
          ["tl", r.left + inset, r.top + inset],
          ["tr", r.right - inset, r.top + inset],
          ["bl", r.left + inset, r.bottom - inset],
          ["br", r.right - inset, r.bottom - inset],
        ];
        const failedPts = [];
        for (const [label, px, py] of pts) {
          const topEl = document.elementFromPoint(px, py);
          if (!topEl) {
            failedPts.push(`${label}:null`);
            continue;
          }
          // Pass if hit lands on target, descendant, ancestor label, or slider hit overlay
          const ok =
            hitEl.contains(topEl) ||
            topEl.contains(hitEl) ||
            (el.type === "range" && topEl.closest(".fl-slider") === el.closest(".fl-slider"));
          if (!ok) {
            failedPts.push(`${label}:${describe(topEl).selector}`);
          }
        }
        if (failedPts.length > 0) {
          cornerHitFailures.push({ ...info, failedPts });
        }
      }
    }

    // Check pairwise overlaps between independent targets
    const overlaps = [];
    for (let i = 0; i < targetRects.length; i++) {
      for (let j = i + 1; j < targetRects.length; j++) {
        const a = targetRects[i];
        const b = targetRects[j];
        if (a.hitEl.contains(b.hitEl) || b.hitEl.contains(a.hitEl)) continue;
        const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (ix > 2 && iy > 2) {
          overlaps.push({
            a: a.info.name || a.info.selector,
            b: b.info.name || b.info.selector,
            overlapPx: `${Math.round(ix)}x${Math.round(iy)}`,
          });
        }
      }
    }

    // ==================== 2. TEXT & ESSENTIAL BOUNDARY CONTRAST ====================
    const textContrastFailures = [];
    const boundaryContrastFailures = [];
    let textNodesChecked = 0;
    let boundariesChecked = 0;

    // Text contrast across visible elements with direct text
    const walker = document.createTreeWalker(activeRoot, NodeFilter.SHOW_TEXT);
    const checkedTextEls = new Set();
    let tn;
    while ((tn = walker.nextNode())) {
      const txt = tn.textContent?.trim();
      if (!txt) continue;
      const el = tn.parentElement;
      if (!el || checkedTextEls.has(el)) continue;
      checkedTextEls.add(el);
      if (!isVisible(el)) continue;
      const cs = getComputedStyle(el);
      const fgRaw = parseRgba(cs.color);
      if (!fgRaw || fgRaw[3] < 0.05) continue;
      const bg = resolveBg(el);
      // Account for element/ancestor opacity
      let effectiveOpacity = 1;
      let cur = el;
      while (cur && cur.nodeType === 1) {
        effectiveOpacity *= parseFloat(getComputedStyle(cur).opacity || "1");
        cur = cur.parentElement;
      }
      const fg = composite([fgRaw[0], fgRaw[1], fgRaw[2], fgRaw[3] * effectiveOpacity], bg);
      const ratio = Math.round(contrast(fg, bg) * 100) / 100;
      textNodesChecked++;
      if (ratio < 4.5) {
        if (textContrastFailures.length < 15) {
          textContrastFailures.push({
            ...describe(el),
            text: txt.slice(0, 36),
            ratio,
            fg: cs.color,
            bg: `rgb(${Math.round(bg[0])},${Math.round(bg[1])},${Math.round(bg[2])})`,
          });
        }
      }
    }

    // Essential boundary contrast on visible inputs, buttons with borders, switches, checkboxes/radios
    for (const { el, hitEl, info } of targets) {
      const checkBorder = (node) => {
        const cs = getComputedStyle(node);
        const bw = parseFloat(cs.borderTopWidth || "0");
        if (bw < 0.8 || cs.borderTopStyle === "none") return;
        const bc = parseRgba(cs.borderTopColor);
        if (!bc || bc[3] < 0.05) return;
        const parentBg = resolveBg(node.parentElement || node);
        const selfBg = resolveBg(node);
        // Only treat border as essential if element fill doesn't already give >= 3:1 against parentBg
        const fillContrast = contrast(selfBg, parentBg);
        if (fillContrast >= 3.0) return;
        const borderComp = composite(bc, parentBg);
        const bRatio = Math.round(contrast(borderComp, parentBg) * 100) / 100;
        boundariesChecked++;
        if (bRatio < 3.0 && boundaryContrastFailures.length < 12) {
          boundaryContrastFailures.push({
            ...info,
            ratio: bRatio,
            borderColor: cs.borderTopColor,
          });
        }
      };
      if (
        el.tagName === "INPUT" &&
        (el.type === "text" || el.type === "search" || el.type === "number" || el.type === "email")
      ) {
        checkBorder(el);
      } else if (hitEl.matches("button, select, textarea, [role=switch]")) {
        checkBorder(hitEl);
      }
    }

    return {
      targetCount: targets.length,
      smallTargets,
      cornerHitFailures,
      overlaps: overlaps.slice(0, 8),
      missingNames: missingNames.slice(0, 8),
      textNodesChecked,
      textContrastFailures,
      boundariesChecked,
      boundaryContrastFailures,
    };
  });
}

export async function runAccessSuite({
  page,
  server,
  fixtures,
  browserName,
  sizeKey,
  evidenceDir,
}) {
  if (evidenceDir) mkdirSync(evidenceDir, { recursive: true });

  // ==================== 1. SCREEN-BY-SCREEN HIT, CONTRAST & NAME AUDITS ====================
  const screens = [
    { id: "setup-goal", rows: ["S01", "I13", "I15"], fixture: "new", route: "#/today", setup: [] },
    {
      id: "setup-priorities",
      rows: ["S02", "I12"],
      fixture: "new",
      route: "#/today",
      setup: [{ tap: { role: "button", name: "Continue" } }],
    },
    {
      id: "setup-time-weekdays",
      rows: ["S03", "I07", "I11", "I12", "I15"],
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "switch", name: /Choose weekdays|Specific days/i }, afterMs: 200 },
      ],
    },
    {
      id: "setup-equipment",
      rows: ["S04", "I13", "I14"],
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
      ],
    },
    {
      id: "setup-review",
      rows: ["S05"],
      fixture: "new",
      route: "#/today",
      setup: [
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Continue" } },
        { tap: { role: "button", name: "Build my plan" }, afterMs: 260 },
        { waitVisible: { role: "button", name: "Accept plan" } },
      ],
    },
    { id: "today-main", rows: ["S06", "I01", "I02", "I21"], fixture: "month", route: "#/today", setup: [] },
    { id: "workout-live", rows: ["S08", "I09", "I11", "I17"], fixture: "workoutLogging", route: "#/workout", setup: [] },
    {
      id: "workout-finish-early",
      rows: ["S10", "I05", "I23"],
      fixture: "workoutLogging",
      route: "#/workout",
      setup: [
        { tap: { role: "button", name: "Finish", exact: true }, afterMs: 240 },
        { waitVisible: DIALOG },
      ],
    },
    {
      id: "summary",
      rows: ["S11"],
      fixture: "month",
      route: `#/summary/${fixtures.meta.latestSessionId}`,
      setup: [],
    },
    {
      id: "swap-plan",
      rows: ["S12", "I15", "I22"],
      fixture: "month",
      route: "#/plan",
      setup: [
        { tap: { role: "button", name: /^Swap / }, afterMs: 260 },
        { waitVisible: DIALOG },
      ],
    },
    { id: "history-workouts", rows: ["S13", "I11"], fixture: "month", route: "#/history", setup: [] },
    {
      id: "history-session",
      rows: ["S14"],
      fixture: "month",
      route: `#/session/${fixtures.meta.latestSessionId}`,
      setup: [],
    },
    {
      id: "history-trend",
      rows: ["S15", "I08"],
      fixture: "month",
      route: `#/exercise/${fixtures.meta.firstTrendExerciseId}`,
      setup: [],
    },
    { id: "plan", rows: ["S16", "I21"], fixture: "month", route: "#/plan", setup: [] },
    { id: "plan-editor", rows: ["S17", "I10", "I20"], fixture: "month", route: "#/edit", setup: [] },
    {
      id: "settings",
      rows: ["S18"],
      fixture: "month",
      accountMode: "signed-in",
      route: "#/settings",
      setup: [],
    },
    {
      id: "welcome",
      rows: ["S19", "S20"],
      fixture: "new",
      accountMode: "open",
      route: "#/create",
      setup: [],
    },
    {
      id: "signin",
      rows: ["S21", "I25"],
      fixture: "new",
      accountMode: "open",
      route: "#/signin",
      setup: [],
    },
    {
      id: "account-join",
      rows: ["S22"],
      fixture: "new",
      accountMode: "open",
      route: "#/join/demo-invite-code",
      setup: [],
    },
    {
      id: "account-recover",
      rows: ["S23"],
      fixture: "new",
      accountMode: "open",
      route: "#/recover/demo-recovery-code",
      setup: [],
    },
    {
      id: "account-manage",
      rows: ["S24"],
      fixture: "month",
      accountMode: "signed-in",
      route: "#/account",
      setup: [{ waitVisible: { role: "heading", name: "Account" } }],
    },
    {
      id: "account-people",
      rows: ["S25"],
      fixture: "month",
      accountMode: "signed-in",
      route: "#/people",
      setup: [{ waitVisible: { role: "heading", name: /Invites and people/i } }],
    },
    {
      id: "account-sync-conflict",
      rows: ["S26", "I25"],
      fixture: "month",
      accountMode: "conflict",
      dirtySync: true,
      route: "#/today",
      setup: [{ waitMs: 500 }],
    },
  ];

  const screenAudits = [];
  for (const sc of screens) {
    try {
      await seedPage(page, server, {
        state: fixtures.states[sc.fixture],
        accountMode: sc.accountMode ?? "off",
        route: sc.route,
      });
      await runSetupSteps(page, sc.setup);
      const a = await auditScreenAccess(page);
      screenAudits.push({
        id: sc.id,
        rows: sc.rows,
        ...a,
        pass:
          a.smallTargets.length === 0 &&
          a.cornerHitFailures.length === 0 &&
          a.overlaps.length === 0 &&
          a.missingNames.length === 0 &&
          a.textContrastFailures.length === 0 &&
          a.boundaryContrastFailures.length === 0,
      });
    } catch (err) {
      screenAudits.push({
        id: sc.id,
        rows: sc.rows,
        pass: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // ==================== 2. MODAL CONTAINMENT, FOCUS RETURN, ESCAPE & BACKDROP ====================
  const focusChecks = [];
  try {
    await seedPage(page, server, { state: fixtures.states.month, route: "#/today" });
    const openerLoc = resolveLocator(page, {
      role: "button",
      name: /^Deload |· Deload /,
    });
    await openerLoc.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(260);

    const openState = await page.evaluate(() => {
      const dlg = document.querySelector("dialog[open]");
      const active = document.activeElement;
      const inside = Boolean(dlg && active && dlg.contains(active));
      const isCloseBtn =
        active?.tagName === "BUTTON" &&
        /close/i.test(active.getAttribute("aria-label") || active.textContent || "");
      return {
        dialogOpen: Boolean(dlg),
        focusInsideDialog: inside,
        focusedTag: active?.tagName?.toLowerCase() ?? null,
        focusedCloseBtn: isCloseBtn,
      };
    });

    // Tab 6 times inside dialog and verify focus never escapes dialog
    let escapedDialog = false;
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      const inDlg = await page.evaluate(() => {
        const dlg = document.querySelector("dialog[open]");
        return Boolean(dlg && dlg.contains(document.activeElement));
      });
      if (!inDlg) escapedDialog = true;
    }

    // Dismiss via Escape and verify focus returns to opener!
    await page.keyboard.press("Escape");
    await page.waitForTimeout(260);
    const afterEscape = await page.evaluate(() => {
      const dlg = document.querySelector("dialog[open]");
      const active = document.activeElement;
      return {
        dialogClosed: !dlg,
        focusReturnedToOpener: Boolean(
          active && /Deload/i.test(active.textContent || active.getAttribute("aria-label") || ""),
        ),
      };
    });

    // Open again and dismiss via backdrop click (near top left outside panel) — verify no tap-through
    const ob = await getHitBox(openerLoc);
    await page.mouse.click(ob.x + ob.width / 2, ob.y + ob.height / 2);
    await page.waitForTimeout(260);
    const hashBeforeBackdrop = await page.evaluate(() => location.hash);
    await page.mouse.click(12, 12);
    await page.waitForTimeout(260);
    const afterBackdrop = await page.evaluate((hBefore) => ({
      dialogClosed: !document.querySelector("dialog[open]"),
      noTapThrough: location.hash === hBefore,
    }), hashBeforeBackdrop);

    focusChecks.push({
      id: "access-modal-focus-containment",
      title: "Sheet focus containment, Escape close, opener focus return & backdrop no tap-through",
      rows: ["S06", "S07", "S10", "I05", "I06"],
      ...openState,
      escapedDialog,
      ...afterEscape,
      afterBackdrop,
      pass:
        openState.dialogOpen &&
        openState.focusInsideDialog &&
        !openState.focusedCloseBtn &&
        !escapedDialog &&
        afterEscape.dialogClosed &&
        afterEscape.focusReturnedToOpener &&
        afterBackdrop.dialogClosed &&
        afterBackdrop.noTapThrough,
    });
  } catch (err) {
    focusChecks.push({
      id: "access-modal-focus-containment",
      title: "Sheet focus containment, Escape close, opener focus return & backdrop no tap-through",
      rows: ["S06", "S07", "S10", "I05", "I06"],
      pass: false,
      error: String(err),
    });
  }

  // Keyboard activation check (Space/Enter single activation, no double fire)
  try {
    await seedPage(page, server, {
      state: fixtures.states.workoutLogging,
      route: "#/workout",
    });
    const incReps = resolveLocator(page, {
      role: "button",
      name: /^Increase reps by/i,
    });
    const readReps = () =>
      page.evaluate(() =>
        Number(
          (
            document.querySelector('input[inputmode="numeric"]') ||
            document.querySelector('input[aria-label*="Reps" i]')
          )?.value,
        ),
      );
    const before = await readReps();
    await incReps.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(80);
    const afterEnter = await readReps();
    await page.keyboard.press("Space");
    await page.waitForTimeout(80);
    const afterSpace = await readReps();
    focusChecks.push({
      id: "access-keyboard-single-activation",
      title: "Keyboard Enter & Space produce exactly one increment each (no double fire)",
      rows: ["S08", "I01", "I09"],
      before,
      afterEnter,
      afterSpace,
      pass: afterEnter === before + 1 && afterSpace === before + 2,
    });
  } catch (err) {
    focusChecks.push({
      id: "access-keyboard-single-activation",
      title: "Keyboard Enter & Space produce exactly one increment each",
      rows: ["S08", "I01", "I09"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 3. REDUCED MOTION (STATIC + MID-FLIGHT CHANGE) ====================
  const reducedMotionChecks = [];
  try {
    await seedPage(page, server, {
      state: fixtures.states.month,
      route: "#/today",
      reducedMotion: "reduce",
    });
    const staticRm = await page.evaluate(() => {
      const matches = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const btn = document.querySelector("button");
      const dur = btn ? parseFloat(getComputedStyle(btn).transitionDuration || "0") : 0;
      const scrollBeh = getComputedStyle(document.documentElement).scrollBehavior;
      return { matches, sampleTransitionDurSec: dur, scrollBehavior: scrollBeh };
    });

    // Mid-flight preference change: start with no-preference, open Deload sheet,
    // switch to reduce 40 ms into the 220 ms entry animation, verify clean final state!
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.waitForTimeout(40);
    const deloadLoc = resolveLocator(page, {
      role: "button",
      name: /^Deload |· Deload /,
    });
    const db = await getHitBox(deloadLoc);
    await page.mouse.click(db.x + db.width / 2, db.y + db.height / 2);
    await page.waitForTimeout(40);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForTimeout(100);
    const midFlightOpen = await page.evaluate(() => {
      const dlg = document.querySelector("dialog[open]");
      if (!dlg) return { open: false };
      const cs = getComputedStyle(dlg);
      const running = dlg
        .getAnimations({ subtree: true })
        .filter((a) => a.playState === "running").length;
      return {
        open: true,
        opacity: parseFloat(cs.opacity || "1"),
        transform: cs.transform,
        runningAnimations: running,
      };
    });
    // Now close while reduced motion is active -> must close cleanly without stuck ghost
    const closeLoc = resolveLocator(page, {
      role: "button",
      name: "Close",
      within: DIALOG,
    });
    const cb = await getHitBox(closeLoc);
    await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2);
    await page.waitForTimeout(80);
    const afterReducedClose = await page.evaluate(
      () => !document.querySelector("dialog[open]"),
    );

    // Restore no-preference
    await page.emulateMedia({ reducedMotion: "no-preference" });

    reducedMotionChecks.push({
      id: "access-reduced-motion",
      title: "Reduced motion honored statically and on mid-flight preference change",
      rows: ["S06", "I05", "I06", "I07", "I11"],
      staticRm,
      midFlightOpen,
      afterReducedClose,
      pass:
        staticRm.matches &&
        staticRm.scrollBehavior !== "smooth" &&
        midFlightOpen.open &&
        midFlightOpen.opacity >= 0.99 &&
        midFlightOpen.runningAnimations === 0 &&
        afterReducedClose,
    });
  } catch (err) {
    await page.emulateMedia({ reducedMotion: "no-preference" }).catch(() => {});
    reducedMotionChecks.push({
      id: "access-reduced-motion",
      title: "Reduced motion honored statically and on mid-flight preference change",
      rows: ["S06", "I05", "I06", "I07", "I11"],
      pass: false,
      error: String(err),
    });
  }

  // ==================== 4. 200% TEXT AT 320x568 WITHOUT LOST FUNCTIONS ====================
  const text200Checks = [];
  if (sizeKey === "320x568") {
    const textScreens = [
      {
        id: "text200-setup-time",
        rows: ["S03", "I12"],
        fixture: "new",
        route: "#/today",
        setup: [
          { tap: { role: "button", name: "Continue" } },
          { tap: { role: "button", name: "Continue" } },
          { tap: { role: "switch", name: /Choose weekdays|Specific days/i }, afterMs: 180 },
        ],
        requiredAction: { role: "button", name: "Continue" },
      },
      {
        id: "text200-setup-equipment",
        rows: ["S04"],
        fixture: "new",
        route: "#/today",
        setup: [
          { tap: { role: "button", name: "Continue" } },
          { tap: { role: "button", name: "Continue" } },
          { tap: { role: "button", name: "Continue" } },
        ],
        requiredAction: { role: "button", name: "Build my plan" },
      },
      {
        id: "text200-today",
        rows: ["S06"],
        fixture: "month",
        route: "#/today",
        setup: [],
        requiredAction: { role: "button", name: /^Start / },
      },
      {
        id: "text200-workout",
        rows: ["S08"],
        fixture: "workoutLogging",
        route: "#/workout",
        setup: [],
        requiredAction: { role: "button", name: /^Log set / },
      },
      {
        id: "text200-finish",
        rows: ["S10"],
        fixture: "workoutLogging",
        route: "#/workout",
        setup: [
          { tap: { role: "button", name: "Finish", exact: true }, afterMs: 240 },
          { waitVisible: DIALOG },
        ],
        requiredAction: { role: "button", name: /Keep training/i, within: DIALOG },
      },
      {
        id: "text200-swap",
        rows: ["S12", "I22"],
        fixture: "month",
        route: "#/plan",
        setup: [
          { tap: { role: "button", name: /^Swap / }, afterMs: 260 },
          { waitVisible: DIALOG },
        ],
        requiredAction: { role: "button", name: /\bUse\b|^Update /i, within: DIALOG },
      },
      {
        id: "text200-plan-editor",
        rows: ["S17"],
        fixture: "month",
        route: "#/edit",
        setup: [],
        requiredAction: { role: "button", name: "Save changes" },
      },
      {
        id: "text200-settings",
        rows: ["S18"],
        fixture: "month",
        accountMode: "signed-in",
        route: "#/settings",
        setup: [],
        requiredAction: { role: "button", name: /Export backup/i },
      },
      {
        id: "text200-welcome",
        rows: ["S19", "S20"],
        fixture: "new",
        accountMode: "open",
        route: "#/create",
        setup: [],
        requiredAction: { role: "button", name: /Create account/i },
      },
    ];

    for (const ts of textScreens) {
      try {
        await seedPage(page, server, {
          state: fixtures.states[ts.fixture],
          accountMode: ts.accountMode ?? "off",
          route: ts.route,
          textScale: 2.0,
        });
        await runSetupSteps(page, ts.setup);
        // Re-ensure 200% font size after any route transitions
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "200%";
        });
        await page.waitForTimeout(100);

        const reqLoc = resolveLocator(page, ts.requiredAction);
        let actionReachable = false;
        try {
          const box = await getHitBox(reqLoc);
          actionReachable = box.width >= 40 && box.height >= 40;
        } catch {
          actionReachable = false;
        }

        const overflow = await page.evaluate(() => {
          const vw = window.innerWidth;
          const docOver = Math.max(0, document.documentElement.scrollWidth - vw);
          const dlg = document.querySelector("dialog[open]");
          const dlgOver = dlg ? Math.max(0, dlg.scrollWidth - dlg.clientWidth) : 0;
          return {
            docOverflowPx: Math.round(docOver * 10) / 10,
            dialogOverflowPx: Math.round(dlgOver * 10) / 10,
          };
        });

        let imgPath = null;
        if (evidenceDir) {
          imgPath = join(evidenceDir, `${ts.id}-${browserName}-320.png`);
          await page.screenshot({ path: imgPath, animations: "disabled" });
        }

        text200Checks.push({
          id: ts.id,
          rows: ts.rows,
          actionReachable,
          ...overflow,
          imagePath: imgPath,
          pass:
            actionReachable &&
            overflow.docOverflowPx <= 2 &&
            overflow.dialogOverflowPx <= 2,
        });
      } catch (err) {
        text200Checks.push({
          id: ts.id,
          rows: ts.rows,
          pass: false,
          error: String(err),
        });
      }
    }
  }

  return {
    browser: browserName,
    size: sizeKey,
    screenAudits,
    focusChecks,
    reducedMotionChecks,
    text200Checks,
  };
}
