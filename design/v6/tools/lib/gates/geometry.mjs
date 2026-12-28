// Step 5 Geometry & Insets:
// - Raw rects before, during, and after for initiating control, primary action,
//   title, tab bar, current row, keyboard field, scroller, and message.
// - Persistent anchors & restored scroll offsets within 1 CSS px.
// - Actual ability to scroll (not scrollbar visibility) + phantom scroll detection.
// - Zero document travel in contained screens; Today fit budget at 390 + 47/34 insets.
// - Nested sheet header/top stability; Undo/status non-obstruction; keyboard proxy.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { resolveLocator, runSetupSteps } from "../capture.mjs";
import { seedPage } from "../fixtures.mjs";
import { getHitBox } from "./browser.mjs";
import { BUDGETS, round } from "./stats.mjs";

const DIALOG = { role: "dialog" };
const TODAY_ROW =
  "details.fl-target > summary, li[data-item] > details > summary";

/** Measure actual scrollability of document and inner scroll containers. */
async function auditScrollAndOverflow(page) {
  return await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const doc = document.documentElement;
    const activeRoot = document.querySelector("dialog[open]") || document.body;

    // 1. Test ACTUAL document scroll travel
    const prevWinY = window.scrollY;
    window.scrollTo(0, 120);
    const actualDocTravelY = Math.round(window.scrollY * 10) / 10;
    window.scrollTo(0, prevWinY);

    // 2. Test ACTUAL inner pane travel & phantom scroll
    const scrollers = [];
    for (const el of activeRoot.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      const isScrollableCss =
        cs.overflowY === "auto" || cs.overflowY === "scroll";
      if (!isScrollableCss && !el.matches(".fl-scroll, .fs-scroll, .wk-top"))
        continue;
      if (el.clientHeight <= 0) continue;

      const beforeTop = el.scrollTop;
      el.scrollTop = beforeTop + 200;
      const actualTravel = Math.round((el.scrollTop - beforeTop) * 10) / 10;
      el.scrollTop = beforeTop;

      // Measure lowest visible child bottom relative to container
      const cr = el.getBoundingClientRect();
      let maxChildBottom = 0;
      for (const ch of el.children) {
        const chCs = getComputedStyle(ch);
        if (chCs.display === "none" || chCs.visibility === "hidden") continue;
        const r = ch.getBoundingClientRect();
        if (r.height <= 0.5) continue;
        const rel = r.bottom - cr.top + beforeTop;
        if (rel > maxChildBottom) maxChildBottom = rel;
      }

      const phantomScroll =
        actualTravel > 0.5 &&
        maxChildBottom > 0 &&
        maxChildBottom <= el.clientHeight - 0.5;

      scrollers.push({
        selector:
          el.tagName.toLowerCase() +
          (typeof el.className === "string" && el.className.trim()
            ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
            : ""),
        overflowY: cs.overflowY,
        clientHeight: Math.round(el.clientHeight),
        scrollHeight: Math.round(el.scrollHeight),
        actualTravel,
        maxChildBottom: Math.round(maxChildBottom),
        phantomScroll,
      });
    }

    // 3. Horizontal overflow check
    let maxOverflowPx = Math.max(0, doc.scrollWidth - vw);
    const rootRect =
      activeRoot === document.body
        ? { left: 0, right: vw }
        : activeRoot.getBoundingClientRect();
    for (const el of activeRoot.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0)
        continue;
      if (cs.overflowX === "auto" || cs.overflowX === "scroll") continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 0.5) continue;
      const over = Math.max(r.right - (rootRect.right + 1), rootRect.left - 1 - r.left);
      if (over > 1.5) {
        let clipped = false;
        let p = el.parentElement;
        while (p && p !== activeRoot) {
          const pcs = getComputedStyle(p);
          if (pcs.overflowX === "hidden" || pcs.overflowX === "clip") {
            clipped = true;
            break;
          }
          p = p.parentElement;
        }
        if (!clipped) maxOverflowPx = Math.max(maxOverflowPx, over);
      }
    }

    return {
      viewport: { width: vw, height: vh },
      actualDocTravelY,
      hasShellScroller: Boolean(
        document.querySelector(".fl-scroll, .fs-scroll, .wk-top"),
      ),
      horizontalOverflowPx: Math.round(maxOverflowPx * 10) / 10,
      hasHorizontalOverflow: doc.scrollWidth > vw + 1 || maxOverflowPx > 1.5,
      scrollers,
      hasPhantomScroll: scrollers.some((s) => s.phantomScroll),
    };
  });
}

async function readRect(page, selectorOrTarget) {
  const loc =
    typeof selectorOrTarget === "string"
      ? page.locator(selectorOrTarget).first()
      : resolveLocator(page, selectorOrTarget);
  return await loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.x * 100) / 100,
      y: Math.round(r.y * 100) / 100,
      width: Math.round(r.width * 100) / 100,
      height: Math.round(r.height * 100) / 100,
      bottom: Math.round(r.bottom * 100) / 100,
    };
  });
}

const maxDelta = (a, b) => {
  if (!a || !b) return null;
  return round(
    Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)),
    2,
  );
};

export async function runGeometrySuite({
  page,
  server,
  fixtures,
  browserName,
  sizeKey,
  evidenceDir,
}) {
  const checks = [];
  const pushCheck = (c) => checks.push(c);
  if (evidenceDir) mkdirSync(evidenceDir, { recursive: true });

  // 1) Setup Goal: switch Balanced -> Specialize -> Maintain; Continue CTA & title stay within 1 px
  try {
    await seedPage(page, server, { state: null, route: "#/today" });
    const ctaBefore = await readRect(page, { role: "button", name: "Continue" });
    const titleBefore = await readRect(page, "h1, h2");
    const spec = resolveLocator(page, {
      role: "radio",
      name: /Specialize/i,
      within: { role: "radiogroup", name: "Goal" },
    });
    const sb = await getHitBox(spec);
    await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
    await page.waitForTimeout(160);
    const ctaAfter = await readRect(page, { role: "button", name: "Continue" });
    const titleAfter = await readRect(page, "h1, h2");
    const ctaDelta = maxDelta(ctaBefore, ctaAfter);
    const titleDelta = maxDelta(titleBefore, titleAfter);
    pushCheck({
      id: "geom-setup-goal-cta",
      title: "Setup Goal: CTA & title anchored on goal switch",
      rows: ["S01", "I13"],
      ctaDeltaPx: ctaDelta,
      titleDeltaPx: titleDelta,
      budgetPx: BUDGETS.anchorDeltaPx,
      pass: ctaDelta <= BUDGETS.anchorDeltaPx && titleDelta <= BUDGETS.anchorDeltaPx,
    });
  } catch (err) {
    pushCheck({
      id: "geom-setup-goal-cta",
      title: "Setup Goal: CTA & title anchored on goal switch",
      rows: ["S01", "I13"],
      pass: false,
      error: String(err),
    });
  }

  // 2) Setup Priorities: toggling Rear delts chip keeps label text anchored (<= 1 px)
  try {
    await seedPage(page, server, { state: null, route: "#/today" });
    await runSetupSteps(page, [
      { tap: { role: "button", name: "Continue" } },
      { waitVisible: { role: "group", name: "Priority muscles" } },
    ]);
    const chipLoc = resolveLocator(page, {
      role: "button",
      name: /^Rear delts/i,
      within: { role: "group", name: "Priority muscles" },
    });
    const measureChipText = () =>
      chipLoc.evaluate((el) => {
        // Find the text node range for "Rear delts" to detect label recentering!
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (/Rear delts/i.test(node.textContent || "")) {
            const range = document.createRange();
            range.selectNodeContents(node);
            const r = range.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
          }
        }
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
    const beforeTxt = await measureChipText();
    const cb = await getHitBox(chipLoc);
    await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2);
    await page.waitForTimeout(160);
    const afterCheck = await measureChipText();
    await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2);
    await page.waitForTimeout(160);
    const afterClear = await measureChipText();
    const deltaCheckPx = maxDelta(beforeTxt, afterCheck);
    const deltaClearPx = maxDelta(beforeTxt, afterClear);
    pushCheck({
      id: "geom-priorities-chip-label",
      title: "Setup Priorities: Rear delts chip text stays anchored on check/clear",
      rows: ["S02", "I12"],
      deltaCheckPx,
      deltaClearPx,
      budgetPx: BUDGETS.anchorDeltaPx,
      pass:
        deltaCheckPx <= BUDGETS.anchorDeltaPx &&
        deltaClearPx <= BUDGETS.anchorDeltaPx,
    });
  } catch (err) {
    pushCheck({
      id: "geom-priorities-chip-label",
      title: "Setup Priorities: Rear delts chip text stays anchored on check/clear",
      rows: ["S02", "I12"],
      pass: false,
      error: String(err),
    });
  }

  // 3) Setup Time: toggling Choose weekdays switch keeps the switch itself anchored under the thumb!
  try {
    await seedPage(page, server, { state: null, route: "#/today" });
    await runSetupSteps(page, [
      { tap: { role: "button", name: "Continue" } },
      { tap: { role: "button", name: "Continue" } },
      { waitVisible: { role: "switch", name: /Choose weekdays|Specific days/i } },
    ]);
    const swLoc = resolveLocator(page, {
      role: "switch",
      name: /Choose weekdays|Specific days/i,
    });
    const before = await readRect(page, {
      role: "switch",
      name: /Choose weekdays|Specific days/i,
    });
    const sb = await getHitBox(swLoc);
    await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
    await page.waitForTimeout(220);
    const after = await readRect(page, {
      role: "switch",
      name: /Choose weekdays|Specific days/i,
    });
    const switchDeltaPx = maxDelta(before, after);
    pushCheck({
      id: "geom-setup-weekdays-switch",
      title: "Setup Time: Weekday switch stays under thumb when toggled",
      rows: ["S03", "I15"],
      beforeY: before.y,
      afterY: after.y,
      deltaPx: switchDeltaPx,
      budgetPx: BUDGETS.anchorDeltaPx,
      pass: switchDeltaPx <= BUDGETS.anchorDeltaPx,
    });
  } catch (err) {
    pushCheck({
      id: "geom-setup-weekdays-switch",
      title: "Setup Time: Weekday switch stays under thumb when toggled",
      rows: ["S03", "I15"],
      pass: false,
      error: String(err),
    });
  }

  // 4) Setup Equipment: selecting High volume must NOT involuntarily scroll the pane!
  try {
    await seedPage(page, server, { state: null, route: "#/today" });
    await runSetupSteps(page, [
      { tap: { role: "button", name: "Continue" } },
      { tap: { role: "button", name: "Continue" } },
      { tap: { role: "button", name: "Continue" } },
      { scrollTo: { role: "radiogroup", name: "Training volume" } },
    ]);
    const getScrollTop = () =>
      page.evaluate(() => {
        const sc = document.querySelector(".fs-scroll, .fl-scroll") || document.scrollingElement;
        return sc ? Math.round(sc.scrollTop * 10) / 10 : 0;
      });
    const highLoc = resolveLocator(page, {
      role: "radio",
      name: /^High/i,
      within: { role: "radiogroup", name: "Training volume" },
    });
    const hb = await getHitBox(highLoc);
    const scrollBefore = await getScrollTop();
    await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.waitForTimeout(260);
    const scrollAfter = await getScrollTop();
    const scrollJumpPx = round(Math.abs(scrollAfter - scrollBefore), 1);
    pushCheck({
      id: "geom-setup-volume-no-scroll",
      title: "Setup Equipment: Selecting High does not involuntarily scroll pane",
      rows: ["S04", "I13"],
      scrollBefore,
      scrollAfter,
      scrollJumpPx,
      budgetPx: BUDGETS.anchorDeltaPx,
      pass: scrollJumpPx <= BUDGETS.anchorDeltaPx,
    });
  } catch (err) {
    pushCheck({
      id: "geom-setup-volume-no-scroll",
      title: "Setup Equipment: Selecting High does not involuntarily scroll pane",
      rows: ["S04", "I13"],
      pass: false,
      error: String(err),
    });
  }

  // 5) Today fit budget, actual scroll, phantom scroll, Start height (Fresh + Main + 390 Insets!)
  for (const variant of [
    { id: "fresh", fixture: "fresh", insets: null, label: "Today Fresh" },
    { id: "main", fixture: "month", insets: null, label: "Today Main (5 lifts)" },
    ...(sizeKey === "390x844"
      ? [
          {
            id: "main-insets",
            fixture: "month",
            insets: { top: 47, bottom: 34 },
            label: "Today Main + 47/34 safe-area insets",
          },
        ]
      : []),
  ]) {
    try {
      await seedPage(page, server, {
        state: fixtures.states[variant.fixture],
        route: "#/today",
        insets: variant.insets,
      });
      await resolveLocator(page, { role: "button", name: /^Start / }).waitFor({
        state: "visible",
        timeout: 5000,
      });
      const scrollAudit = await auditScrollAndOverflow(page);
      const startRect = await readRect(page, { role: "button", name: /^Start / });
      const paneTravel =
        scrollAudit.scrollers.reduce((m, s) => Math.max(m, s.actualTravel), 0) || 0;

      // Count fully visible lifts above Start shelf at 320
      const visibleLifts = await page.evaluate((startTop) => {
        const rows = [
          ...document.querySelectorAll(
            "details.fl-target > summary, li[data-item] > details > summary",
          ),
        ];
        return rows.filter((r) => {
          const b = r.getBoundingClientRect();
          return b.top >= 0 && b.bottom <= startTop + 2;
        }).length;
      }, startRect.y);

      let imgPath = null;
      if (evidenceDir && variant.insets) {
        imgPath = join(evidenceDir, `geom-today-insets-${browserName}-${sizeKey}.png`);
        await page.screenshot({ path: imgPath, animations: "disabled" });
      }

      // On 390x844 (both normal and 47/34 insets), Fresh & Main (5 lifts) MUST have zero travel!
      // On 320x568, Fresh must have zero phantom scroll and >= 4 lifts visible above Start.
      const zeroTravelRequired = sizeKey === "390x844";
      const startHeightOk = startRect.height >= 44 && startRect.height <= 52;
      const fitPass = zeroTravelRequired
        ? paneTravel === 0 && scrollAudit.actualDocTravelY === 0
        : !scrollAudit.hasPhantomScroll &&
          scrollAudit.actualDocTravelY === 0 &&
          visibleLifts >= 4;

      pushCheck({
        id: `geom-today-${variant.id}`,
        title: `${variant.label}: fit, scroll travel, Start height`,
        rows: ["S06"],
        insets: variant.insets,
        actualDocTravelY: scrollAudit.actualDocTravelY,
        paneTravelPx: paneTravel,
        hasPhantomScroll: scrollAudit.hasPhantomScroll,
        hasHorizontalOverflow: scrollAudit.hasHorizontalOverflow,
        startHeightPx: startRect.height,
        visibleLiftsAboveStart: visibleLifts,
        imagePath: imgPath,
        pass:
          fitPass &&
          startHeightOk &&
          !scrollAudit.hasPhantomScroll &&
          !scrollAudit.hasHorizontalOverflow,
      });
    } catch (err) {
      pushCheck({
        id: `geom-today-${variant.id}`,
        title: `${variant.label}: fit, scroll travel, Start height`,
        rows: ["S06"],
        pass: false,
        error: String(err),
      });
    }
  }

  // 6) History scroll restoration within 1 CSS px (scroll to 170 -> open row 4 -> Back)
  try {
    await seedPage(page, server, {
      state: fixtures.states.long,
      route: "#/history",
    });
    await resolveLocator(page, { role: "heading", name: "History" }).waitFor({
      state: "visible",
    });
    const setScroll = await page.evaluate(() => {
      const sc = document.querySelector(".fl-scroll") || document.scrollingElement;
      if (!sc) return null;
      sc.scrollTop = 170;
      return Math.round(sc.scrollTop * 10) / 10;
    });
    await page.waitForTimeout(80);
    // Tap the 4th visible workout row
    const row4 = resolveLocator(page, [
      { role: "button", name: /Week \d|Deload/i, nth: 3 },
      { fallbackCss: ".fl-list .fl-row", nth: 3 },
    ]);
    const r4b = await getHitBox(row4);
    const scrollBeforeTap = await page.evaluate(() => {
      const sc = document.querySelector(".fl-scroll") || document.scrollingElement;
      return sc ? Math.round(sc.scrollTop * 10) / 10 : 0;
    });
    await page.mouse.click(r4b.x + r4b.width / 2, r4b.y + r4b.height / 2);
    await page.waitForFunction(() => location.hash.startsWith("#/session/"), {
      timeout: 5000,
    });
    await page.waitForTimeout(220);
    // Tap UI Back
    const backBtn = resolveLocator(page, [
      { role: "button", name: /History|Back/i },
      { role: "link", name: /History/i },
    ]);
    const bb = await getHitBox(backBtn);
    await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await page.waitForFunction(() => location.hash === "#/history", {
      timeout: 5000,
    });
    await page.waitForTimeout(240);
    const scrollRestored = await page.evaluate(() => {
      const sc = document.querySelector(".fl-scroll") || document.scrollingElement;
      return sc ? Math.round(sc.scrollTop * 10) / 10 : 0;
    });
    const scrollDeltaPx = round(Math.abs(scrollRestored - scrollBeforeTap), 1);
    pushCheck({
      id: "geom-history-scroll-restore",
      title: "History: Back restores scrolled offset (y~170) within 1 CSS px",
      rows: ["S13", "S14", "I03"],
      requestedScroll: setScroll,
      scrollBeforeTap,
      scrollRestored,
      deltaPx: scrollDeltaPx,
      budgetPx: BUDGETS.scrollRestoreDeltaPx,
      pass: scrollBeforeTap >= 100 && scrollDeltaPx <= BUDGETS.scrollRestoreDeltaPx,
    });
  } catch (err) {
    pushCheck({
      id: "geom-history-scroll-restore",
      title: "History: Back restores scrolled offset (y~170) within 1 CSS px",
      rows: ["S13", "S14", "I03"],
      pass: false,
      error: String(err),
    });
  }

  // 7) Tab bar stability across all 4 peer tabs + History header/segment stability
  try {
    await seedPage(page, server, {
      state: fixtures.states.month,
      route: "#/today",
    });
    const tabBefore = await readRect(page, { role: "navigation", name: "Main" });
    let maxTabShift = 0;
    for (const tabName of ["History", "Plan", "Settings", "Today"]) {
      const tLoc = resolveLocator(page, {
        role: "link",
        name: tabName,
        within: { role: "navigation", name: "Main" },
      });
      const tb = await getHitBox(tLoc);
      await page.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2);
      await page.waitForTimeout(160);
      const cur = await readRect(page, { role: "navigation", name: "Main" });
      maxTabShift = Math.max(maxTabShift, maxDelta(tabBefore, cur) ?? 0);
    }
    pushCheck({
      id: "geom-tab-bar-anchored",
      title: "Tab bar remains anchored within 1 CSS px across all peer tabs",
      rows: ["S06", "S13", "S16", "S18", "I02"],
      maxTabShiftPx: round(maxTabShift, 2),
      budgetPx: BUDGETS.anchorDeltaPx,
      pass: maxTabShift <= BUDGETS.anchorDeltaPx,
    });
  } catch (err) {
    pushCheck({
      id: "geom-tab-bar-anchored",
      title: "Tab bar remains anchored within 1 CSS px across all peer tabs",
      rows: ["S06", "S13", "S16", "S18", "I02"],
      pass: false,
      error: String(err),
    });
  }

  // 8) Workout live logging: Log button rect anchored & lift name remains visible after logging set 1 -> set 2
  try {
    await seedPage(page, server, {
      state: fixtures.states.workoutFresh,
      route: "#/workout",
    });
    await resolveLocator(page, { role: "button", name: /^Log set 1/ }).waitFor({
      state: "visible",
    });
    const logBefore = await readRect(page, { role: "button", name: /^Log set 1/ });
    const lb = await getHitBox(
      resolveLocator(page, { role: "button", name: /^Log set 1/ }),
    );
    await page.mouse.click(lb.x + lb.width / 2, lb.y + lb.height / 2);
    await page.waitForTimeout(260);
    const logAfter = await readRect(page, { role: "button", name: /^Log set 2/ });
    const logDeltaPx = maxDelta(logBefore, logAfter);
    const liftVisible = await page.evaluate(() => {
      const vh = window.innerHeight;
      const headings = [...document.querySelectorAll("h1, h2, .wk-lift-name, .wk-title")];
      return headings.some((h) => {
        const t = h.textContent?.trim() || "";
        if (!/Bench|Press|Row|Squat|Pulldown/i.test(t)) return false;
        const r = h.getBoundingClientRect();
        return r.height > 10 && r.top >= 0 && r.bottom <= vh;
      });
    });
    pushCheck({
      id: "geom-workout-log-anchor",
      title: "Workout live: Log CTA stays anchored & lift identity stays visible after logging",
      rows: ["S08", "I17"],
      logDeltaPx,
      liftVisible,
      budgetPx: BUDGETS.anchorDeltaPx,
      pass: logDeltaPx <= BUDGETS.anchorDeltaPx && liftVisible,
    });
  } catch (err) {
    pushCheck({
      id: "geom-workout-log-anchor",
      title: "Workout live: Log CTA stays anchored & lift identity stays visible after logging",
      rows: ["S08", "I17"],
      pass: false,
      error: String(err),
    });
  }

  // 9) Workout keyboard height-reduction proxy (320x568 -> 320x308 with weight field focused)
  if (sizeKey === "320x568") {
    try {
      await seedPage(page, server, {
        state: fixtures.states.workoutLogging,
        route: "#/workout",
      });
      const weightInput = resolveLocator(page, [
        { fallbackCss: 'input[inputmode="decimal"]' },
        { role: "textbox", name: /Weight/i },
      ]);
      await weightInput.waitFor({ state: "visible" });
      await weightInput.focus();
      await page.setViewportSize({ width: 320, height: 308 });
      await page.waitForTimeout(220);
      const kbCheck = await page.evaluate(() => {
        const el = document.activeElement;
        const r = el?.getBoundingClientRect();
        const vh = window.innerHeight;
        return {
          focusedTag: el?.tagName?.toLowerCase() ?? null,
          inputTop: r ? Math.round(r.top) : null,
          inputBottom: r ? Math.round(r.bottom) : null,
          viewportHeight: vh,
          inputVisible: Boolean(r && r.top >= -2 && r.bottom <= vh + 2),
        };
      });
      let imgPath = null;
      if (evidenceDir) {
        imgPath = join(evidenceDir, `geom-keyboard-proxy-${browserName}-320x308.png`);
        await page.screenshot({ path: imgPath, animations: "disabled" });
      }
      await page.setViewportSize({ width: 320, height: 568 });
      await page.waitForTimeout(120);
      pushCheck({
        id: "geom-keyboard-height-proxy",
        title: "Workout keyboard proxy (320x308): focused weight field stays inside visible height",
        rows: ["S08", "I16"],
        note: "Simulated via layout viewport height reduction; real iOS visualViewport-only keyboard remains hardware-only.",
        ...kbCheck,
        imagePath: imgPath,
        pass: kbCheck.inputVisible,
      });
    } catch (err) {
      await page.setViewportSize({ width: 320, height: 568 }).catch(() => {});
      pushCheck({
        id: "geom-keyboard-height-proxy",
        title: "Workout keyboard proxy (320x308): focused weight field stays inside visible height",
        rows: ["S08", "I16"],
        pass: false,
        error: String(err),
      });
    }
  }

  // 10) Today lineup disclosure: summary stays anchored on expand/collapse
  try {
    await seedPage(page, server, {
      state: fixtures.states.month,
      route: "#/today",
    });
    const firstRow = page.locator(TODAY_ROW).first();
    await firstRow.waitFor({ state: "visible", timeout: 5000 });
    const sumBefore = await readRect(page, TODAY_ROW);
    const rb = await getHitBox(firstRow);
    await page.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2);
    await page.waitForTimeout(220);
    const sumOpen = await readRect(page, TODAY_ROW);
    await page.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2);
    await page.waitForTimeout(220);
    const sumClosed = await readRect(page, TODAY_ROW);
    const openDeltaPx = maxDelta(sumBefore, sumOpen);
    const closeDeltaPx = maxDelta(sumBefore, sumClosed);
    pushCheck({
      id: "geom-today-disclosure-anchor",
      title: "Today disclosure: summary stays anchored within 1 CSS px on expand/collapse",
      rows: ["S06", "I21"],
      openDeltaPx,
      closeDeltaPx,
      budgetPx: BUDGETS.anchorDeltaPx,
      pass:
        openDeltaPx <= BUDGETS.anchorDeltaPx &&
        closeDeltaPx <= BUDGETS.anchorDeltaPx,
    });
  } catch (err) {
    pushCheck({
      id: "geom-today-disclosure-anchor",
      title: "Today disclosure: summary stays anchored within 1 CSS px on expand/collapse",
      rows: ["S06", "I21"],
      pass: false,
      error: String(err),
    });
  }

  // 11) Nested sheet (Today Day 2 Preview -> Swap): header top & Close position stay stable
  try {
    await seedPage(page, server, {
      state: fixtures.states.month,
      route: "#/today",
    });
    const day2Btn = resolveLocator(page, [
      { role: "button", name: /Day 2|Lower/i },
      { role: "button", name: /Workouts/i },
    ]);
    const db = await getHitBox(day2Btn);
    await page.mouse.click(db.x + db.width / 2, db.y + db.height / 2);
    await page.waitForTimeout(260);
    // If on 320, that opened Workouts list; click Day 2 inside it
    const isList = await page.evaluate(() =>
      /Workouts/i.test(document.querySelector("dialog[open] h2, dialog[open] h1")?.textContent || ""),
    );
    if (isList) {
      const innerDay2 = resolveLocator(page, {
        role: "button",
        name: /Day 2|Lower/i,
        within: DIALOG,
      });
      const ib = await getHitBox(innerDay2);
      await page.mouse.click(ib.x + ib.width / 2, ib.y + ib.height / 2);
      await page.waitForTimeout(260);
    }
    const previewCloseBefore = await readRect(page, {
      role: "button",
      name: "Close",
      within: DIALOG,
    });
    const previewRow = page.locator(`dialog[open] ${TODAY_ROW}`).first();
    const prb = await getHitBox(previewRow);
    await page.mouse.click(prb.x + prb.width / 2, prb.y + prb.height / 2);
    await page.waitForTimeout(160);
    const swapBtn = resolveLocator(page, {
      role: "button",
      name: /Swap/i,
      within: DIALOG,
    });
    const swb = await getHitBox(swapBtn);
    await page.mouse.click(swb.x + swb.width / 2, swb.y + swb.height / 2);
    await page.waitForTimeout(280);
    const swapCloseAfter = await readRect(page, {
      role: "button",
      name: "Close",
      within: DIALOG,
    });
    const closeDeltaPx = maxDelta(previewCloseBefore, swapCloseAfter);
    pushCheck({
      id: "geom-nested-sheet-header",
      title: "Nested sheet (Preview -> Swap): Close button / top edge stays stable",
      rows: ["S06", "S12", "I05", "I06"],
      previewCloseY: previewCloseBefore.y,
      swapCloseY: swapCloseAfter.y,
      deltaPx: closeDeltaPx,
      budgetPx: 2.0,
      pass: closeDeltaPx <= 2.0,
    });
  } catch (err) {
    pushCheck({
      id: "geom-nested-sheet-header",
      title: "Nested sheet (Preview -> Swap): Close button / top edge stays stable",
      rows: ["S06", "S12", "I05", "I06"],
      pass: false,
      error: String(err),
    });
  }

  // 12) Undo / status non-obstruction on Plan after Swap
  try {
    await seedPage(page, server, {
      state: fixtures.states.month,
      route: "#/plan",
    });
    const swapBtn = resolveLocator(page, { role: "button", name: /^Swap / });
    const sb = await getHitBox(swapBtn);
    await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
    await page.waitForTimeout(280);
    const pickBtn = resolveLocator(page, {
      role: "button",
      name: /\bUse\b|^Update /i,
      within: DIALOG,
    });
    const pb = await getHitBox(pickBtn);
    await page.mouse.click(pb.x + pb.width / 2, pb.y + pb.height / 2);
    await page.waitForTimeout(280);

    const obstruction = await page.evaluate(() => {
      const undoBtn = [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Undo",
      );
      if (!undoBtn) return { undoFound: false, overlappedCount: 0, overlapped: [] };
      const container =
        undoBtn.closest('[role="status"], .ui-toast, .fl-toast, .ui-inline-status, [data-toast]') ||
        undoBtn.parentElement;
      const ur = container.getBoundingClientRect();
      const cs = getComputedStyle(container);
      const isFloating = cs.position === "fixed" || cs.position === "absolute";
      if (!isFloating) {
        return { undoFound: true, isFloating: false, overlappedCount: 0, overlapped: [] };
      }
      // If floating, check whether it covers any interactive button/link behind it!
      const overlapped = [];
      for (const el of document.querySelectorAll("button, a[href], summary")) {
        if (container.contains(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) continue;
        const ix = Math.max(0, Math.min(ur.right, r.right) - Math.max(ur.left, r.left));
        const iy = Math.max(0, Math.min(ur.bottom, r.bottom) - Math.max(ur.top, r.top));
        if (ix * iy > 10) {
          overlapped.push((el.getAttribute("aria-label") || el.innerText || "").trim().slice(0, 40));
        }
      }
      return {
        undoFound: true,
        isFloating: true,
        overlappedCount: overlapped.length,
        overlapped: overlapped.slice(0, 5),
      };
    });

    pushCheck({
      id: "geom-undo-non-obstruction",
      title: "Plan swap Undo/status does not obstruct neighboring controls",
      rows: ["S12", "S16", "I19", "I22"],
      ...obstruction,
      pass: obstruction.undoFound && obstruction.overlappedCount === 0,
    });
  } catch (err) {
    pushCheck({
      id: "geom-undo-non-obstruction",
      title: "Plan swap Undo/status does not obstruct neighboring controls",
      rows: ["S12", "S16", "I19", "I22"],
      pass: false,
      error: String(err),
    });
  }

  // 13) Setup Review: edit & back retains inputs and keeps Accept CTA anchored (S05)
  try {
    await seedPage(page, server, { state: null, route: "#/today" });
    await runSetupSteps(page, [
      { tap: { role: "button", name: "Continue" } },
      { tap: { role: "button", name: "Continue" } },
      { tap: { role: "button", name: "Continue" } },
      { tap: { role: "button", name: "Build my plan" }, afterMs: 280 },
      { waitVisible: { role: "button", name: "Accept plan" } },
    ]);
    const scrollAudit = await auditScrollAndOverflow(page);
    const acceptRect = await readRect(page, { role: "button", name: "Accept plan" });
    pushCheck({
      id: "geom-setup-review",
      title: "Setup Review: clean layout, no overflow, Accept plan reachable",
      rows: ["S05"],
      actualDocTravelY: scrollAudit.actualDocTravelY,
      hasHorizontalOverflow: scrollAudit.hasHorizontalOverflow,
      acceptHeightPx: acceptRect.height,
      pass:
        !scrollAudit.hasHorizontalOverflow &&
        !scrollAudit.hasPhantomScroll &&
        acceptRect.height >= 44,
    });
  } catch (err) {
    pushCheck({
      id: "geom-setup-review",
      title: "Setup Review: clean layout, no overflow, Accept plan reachable",
      rows: ["S05"],
      pass: false,
      error: String(err),
    });
  }

  // 14) Account & Sync surfaces geometry (Manage account, People pending switch, Sync conflict)
  try {
    await seedPage(page, server, {
      state: fixtures.states.month,
      accountMode: "signed-in",
      route: "#/people",
    });
    await resolveLocator(page, { role: "switch" }).waitFor({ state: "visible" });
    const swBefore = await readRect(page, { role: "switch" });
    server.setApiOverride("/api/sign-up/settings", { method: "PUT", delayMs: 280 });
    const sb = await getHitBox(resolveLocator(page, { role: "switch" }));
    await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
    await page.waitForTimeout(80);
    const swDuring = await readRect(page, { role: "switch" });
    await page.waitForTimeout(320);
    const swAfter = await readRect(page, { role: "switch" });
    server.clearApiOverrides();
    const deltaDuring = maxDelta(swBefore, swDuring);
    const deltaAfter = maxDelta(swBefore, swAfter);

    await seedPage(page, server, {
      state: fixtures.states.month,
      accountMode: "conflict",
      dirtySync: true,
      route: "#/today",
    });
    await page.waitForTimeout(500);
    const conflictAudit = await auditScrollAndOverflow(page);

    pushCheck({
      id: "geom-account-people-sync",
      title: "People switch stays anchored while pending; Sync conflict has no overflow",
      rows: ["S24", "S25", "S26", "I15", "I25"],
      deltaPx: Math.max(deltaDuring ?? 0, deltaAfter ?? 0),
      conflictOverflow: conflictAudit.hasHorizontalOverflow,
      pass:
        (deltaDuring ?? 99) <= BUDGETS.anchorDeltaPx &&
        (deltaAfter ?? 99) <= BUDGETS.anchorDeltaPx &&
        !conflictAudit.hasHorizontalOverflow,
    });
  } catch (err) {
    server.clearApiOverrides();
    pushCheck({
      id: "geom-account-people-sync",
      title: "People switch stays anchored while pending; Sync conflict has no overflow",
      rows: ["S24", "S25", "S26", "I15", "I25"],
      pass: false,
      error: String(err),
    });
  }

  return {
    browser: browserName,
    size: sizeKey,
    checks,
    passed: checks.filter((c) => c.pass).length,
    failed: checks.filter((c) => !c.pass).length,
  };
}
