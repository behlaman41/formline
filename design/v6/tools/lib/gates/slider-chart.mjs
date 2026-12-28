// Step 4 Direct Manipulation: Time slider two-second sweeps both ways,
// one-frame-adjusted painted center accuracy (<= 2 CSS px + 1 frame travel),
// exact 20/120 endpoints, multiples of 5, settle <= 100 ms, reversal 60->95->65,
// vertical pan cancel, keyboard, plus Exercise Trend chart scrub & metric stability.

import { resolveLocator, runSetupSteps } from "../capture.mjs";
import { seedPage } from "../fixtures.mjs";
import { getHitBox } from "./browser.mjs";
import {
  analyzeRafIntervals,
  BUDGETS,
  measureIdlePeriod,
  round,
} from "./stats.mjs";

async function readTimeSliderState(page) {
  return await page.evaluate(() => {
    const input = document.querySelector('input[type="range"]');
    if (!input) return null;
    const root = input.closest(".fl-slider") || input.parentElement;
    const visualThumb = root?.querySelector(".fl-slider-thumb");
    const lane = root?.querySelector(".fl-slider-lane") || input;
    const lr = lane.getBoundingClientRect();
    const min = parseFloat(input.min || "20");
    const max = parseFloat(input.max || "120");
    const val = parseFloat(input.value || "60");
    const inset = 14;
    const laneLeft = lr.left + inset;
    const laneWidth = Math.max(1, lr.width - inset * 2);

    let thumbCenterX;
    let source;
    if (visualThumb) {
      const tr = visualThumb.getBoundingClientRect();
      thumbCenterX = tr.left + tr.width / 2;
      source = "visual-thumb-rect";
    } else {
      const frac = max > min ? (val - min) / (max - min) : 0;
      thumbCenterX = laneLeft + frac * laneWidth;
      source = "native-range-value";
    }

    // Read visible numeric output (e.g. "65 min" or <output>)
    const outputEl =
      root?.parentElement?.querySelector("output, .fs-time-val, [data-time-out]") ||
      input.closest("section, .fs-field, .fs-card")?.querySelector("output, strong");
    const outputText = (
      input.getAttribute("aria-valuetext") ||
      outputEl?.textContent ||
      String(val)
    ).trim();

    return {
      val,
      min,
      max,
      laneLeft,
      laneWidth,
      centerY: lr.top + lr.height / 2,
      thumbCenterX,
      source,
      outputText,
    };
  });
}

/**
 * Perform a smooth continuous drag across `waypoints` over `durationMs`,
 * sampling the painted thumb center on every rAF and comparing against the
 * latest accepted pointer X adjusted by one frame of travel.
 */
async function runSmoothSliderSweep({
  page,
  cdp,
  waypoints, // [{ x, ms }]
  y,
  periodT,
}) {
  const stepMs = 16;
  const totalMs = waypoints.at(-1).ms;
  const steps = Math.max(10, Math.round(totalMs / stepMs));

  const interpX = (t) => {
    for (let i = 1; i < waypoints.length; i++) {
      const a = waypoints[i - 1];
      const b = waypoints[i];
      if (t <= b.ms) {
        const p = b.ms === a.ms ? 1 : (t - a.ms) / (b.ms - a.ms);
        return a.x + (b.x - a.x) * Math.max(0, Math.min(1, p));
      }
    }
    return waypoints.at(-1).x;
  };

  // Start in-page rAF sampler & long-task observer
  await page.evaluate(() => {
    window.__sliderSweep = {
      active: true,
      fingerX: null,
      fingerTs: null,
      prevFingerX: null,
      prevFingerTs: null,
      samples: [],
      rafTimes: [],
      longTasks: [],
      values: [],
    };
    window.__sliderUpdateFinger = (x) => {
      const s = window.__sliderSweep;
      s.prevFingerX = s.fingerX;
      s.prevFingerTs = s.fingerTs;
      s.fingerX = x;
      s.fingerTs = performance.now();
    };
    const obs = (() => {
      try {
        const o = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            window.__sliderSweep.longTasks.push({
              start: e.startTime,
              duration: e.duration,
            });
          }
        });
        o.observe({ type: "longtask", buffered: false });
        return o;
      } catch {
        return null;
      }
    })();
    window.__sliderObs = obs;

    const readNow = () => {
      const input = document.querySelector('input[type="range"]');
      if (!input) return null;
      const root = input.closest(".fl-slider") || input.parentElement;
      const vt = root?.querySelector(".fl-slider-thumb");
      const lane = root?.querySelector(".fl-slider-lane") || input;
      const lr = lane.getBoundingClientRect();
      const val = parseFloat(input.value || "60");
      const min = parseFloat(input.min || "20");
      const max = parseFloat(input.max || "120");
      const inset = 14;
      const laneLeft = lr.left + inset;
      const laneWidth = Math.max(1, lr.width - inset * 2);
      let thumbX;
      let source;
      if (vt) {
        const tr = vt.getBoundingClientRect();
        thumbX = tr.left + tr.width / 2;
        source = "visual-thumb-rect";
      } else {
        thumbX = laneLeft + ((val - min) / (max - min)) * laneWidth;
        source = "native-range-value";
      }
      return { thumbX, val, source, laneLeft, laneWidth };
    };

    const tick = (t) => {
      const s = window.__sliderSweep;
      if (!s.active) return;
      s.rafTimes.push(t);
      if (s.fingerX !== null) {
        const info = readNow();
        if (info) {
          const dt = s.prevFingerTs !== null ? Math.max(1, s.fingerTs - s.prevFingerTs) : 16.67;
          const dx = s.prevFingerX !== null ? Math.abs(s.fingerX - s.prevFingerX) : 0;
          const speedPxPerMs = dx / dt;
          const clampedFinger = Math.max(
            info.laneLeft,
            Math.min(info.laneLeft + info.laneWidth, s.fingerX),
          );
          s.samples.push({
            t,
            fingerX: clampedFinger,
            thumbX: info.thumbX,
            val: info.val,
            source: info.source,
            speedPxPerMs,
            rawErrPx: Math.abs(info.thumbX - clampedFinger),
          });
          s.values.push(info.val);
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  const startX = waypoints[0].x;
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: startX, y, id: 1 }],
    });
  } else {
    await page.mouse.move(startX, y);
    await page.mouse.down();
  }
  await page.evaluate((x) => window.__sliderUpdateFinger(x), startX);
  await page.waitForTimeout(24);

  const t0 = Date.now();
  for (let i = 1; i <= steps; i++) {
    const targetElapsed = (totalMs * i) / steps;
    const x = interpX(targetElapsed);
    if (cdp) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y, id: 1 }],
      });
    } else {
      await page.mouse.move(x, y);
    }
    await page.evaluate((fx) => window.__sliderUpdateFinger(fx), x);
    const wait = Math.max(0, targetElapsed - (Date.now() - t0));
    if (wait > 0) await page.waitForTimeout(wait);
  }

  // Record final pre-release value and release
  const preRelease = await readTimeSliderState(page);
  const tUpStart = await page.evaluate(() => performance.now());
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  } else {
    await page.mouse.up();
  }

  // Measure settle time after release: time until thumb reaches snapped stop within 0.6 px
  const settle = await page.evaluate((upStart) => {
    return new Promise((resolve) => {
      const deadline = performance.now() + 350;
      let settledAt = null;
      let lastVal = null;
      let postReleaseValChanges = 0;

      const check = () => {
        const input = document.querySelector('input[type="range"]');
        if (!input) return resolve({ settleMs: null, finalVal: null, postReleaseValChanges: 0 });
        const root = input.closest(".fl-slider") || input.parentElement;
        const vt = root?.querySelector(".fl-slider-thumb");
        const lane = root?.querySelector(".fl-slider-lane") || input;
        const lr = lane.getBoundingClientRect();
        const val = parseFloat(input.value || "60");
        if (lastVal !== null && val !== lastVal) postReleaseValChanges++;
        lastVal = val;

        const min = parseFloat(input.min || "20");
        const max = parseFloat(input.max || "120");
        const inset = 14;
        const targetX = lr.left + inset + ((val - min) / (max - min)) * Math.max(1, lr.width - inset * 2);
        const curX = vt ? vt.getBoundingClientRect().left + vt.getBoundingClientRect().width / 2 : targetX;

        if (settledAt === null && Math.abs(curX - targetX) <= 0.6) {
          settledAt = performance.now();
        }
        if (performance.now() < deadline) {
          requestAnimationFrame(check);
        } else {
          resolve({
            settleMs: settledAt !== null ? Math.round((settledAt - upStart) * 10) / 10 : null,
            finalVal: val,
            postReleaseValChanges,
          });
        }
      };
      requestAnimationFrame(check);
    });
  }, tUpStart);

  const sweepData = await page.evaluate(() => {
    window.__sliderSweep.active = false;
    window.__sliderObs?.disconnect();
    return {
      samples: window.__sliderSweep.samples,
      rafTimes: window.__sliderSweep.rafTimes,
      longTasks: window.__sliderSweep.longTasks,
      values: window.__sliderSweep.values,
    };
  });

  // Skip the first 4 frames (deadzone / horizontal lead engagement) when scoring tracking error
  const steady = sweepData.samples.slice(4);
  const adjustedErrors = steady.map((s) => {
    const oneFrameTravel = s.speedPxPerMs * periodT;
    const allowed = BUDGETS.sliderTolerancePx + oneFrameTravel;
    const excess = Math.max(0, s.rawErrPx - allowed);
    return { ...s, oneFrameTravel, allowed, excess };
  });

  // Detect sticky steps: thumb stationary (<0.3 px delta) for >= 3 consecutive samples while finger moved > 4 px
  let stickyCount = 0;
  let runStart = 0;
  for (let i = 1; i < steady.length; i++) {
    if (Math.abs(steady[i].thumbX - steady[runStart].thumbX) < 0.3) {
      const span = i - runStart;
      const fingerMoved = Math.abs(steady[i].fingerX - steady[runStart].fingerX);
      if (span >= 3 && fingerMoved > 4.0) {
        stickyCount++;
        runStart = i;
      }
    } else {
      runStart = i;
    }
  }

  const maxRawErrPx = steady.length
    ? round(Math.max(...steady.map((s) => s.rawErrPx)), 1)
    : null;
  const maxAdjustedExcessPx = adjustedErrors.length
    ? round(Math.max(...adjustedErrors.map((s) => s.excess)), 1)
    : null;
  const allMultiplesOfFive = sweepData.values.every(
    (v) => Number.isInteger(v) && v >= 20 && v <= 120 && v % 5 === 0,
  );
  const raf = analyzeRafIntervals(sweepData.rafTimes, periodT);
  const longTasks = sweepData.longTasks.filter(
    (t) => t.duration >= BUDGETS.longTaskMs,
  );

  return {
    source: steady[0]?.source ?? preRelease?.source ?? "unknown",
    samples: steady.length,
    maxRawErrPx,
    maxAdjustedExcessPx,
    withinBudget: maxAdjustedExcessPx !== null && maxAdjustedExcessPx <= 0.1,
    stickyStepCount: stickyCount,
    allMultiplesOfFive,
    minValueSeen: sweepData.values.length ? Math.min(...sweepData.values) : null,
    maxValueSeen: sweepData.values.length ? Math.max(...sweepData.values) : null,
    finalValue: settle.finalVal,
    settleMs: settle.settleMs,
    settlePass: settle.settleMs !== null && settle.settleMs <= BUDGETS.sliderSettleMs,
    postReleaseValChanges: settle.postReleaseValChanges,
    raf,
    longTaskCount: longTasks.length,
    maxLongTaskMs: longTasks.length
      ? round(Math.max(...longTasks.map((t) => t.duration)), 1)
      : 0,
  };
}

/** Run complete Time slider & Chart inspection direct-manipulation suite. */
export async function runSliderChartSuite({
  page,
  cdp,
  server,
  fixtures,
  browserName,
  sizeKey,
  cpuRate,
}) {
  await seedPage(page, server, { state: null, route: "#/today" });
  const idle = await measureIdlePeriod(page);
  const periodT = idle.periodT;

  // Navigate to Setup Step 3 (Plan your time)
  await runSetupSteps(page, [
    { tap: { role: "button", name: "Continue" } },
    { tap: { role: "button", name: "Continue" } },
    { waitVisible: { role: "slider", name: "Time per session" } },
  ]);

  const init = await readTimeSliderState(page);
  const leftEdge = init.laneLeft;
  const rightEdge = init.laneLeft + init.laneWidth;
  const y = init.centerY;
  const xFor = (min) => leftEdge + ((min - 20) / 100) * init.laneWidth;

  // 1) Two-second sweep upward: 20 -> 120 (hits 120 exact endpoint)
  // First move slider to 20 via keyboard Home so we sweep full range
  const sliderLoc = resolveLocator(page, {
    role: "slider",
    name: "Time per session",
  });
  await sliderLoc.focus();
  await page.keyboard.press("Home");
  await page.waitForTimeout(80);
  const hitMinViaHome = (await readTimeSliderState(page))?.val === 20;

  const sweepUp = await runSmoothSliderSweep({
    page,
    cdp,
    waypoints: [
      { x: leftEdge, ms: 0 },
      { x: rightEdge + 6, ms: 2000 },
    ],
    y,
    periodT,
  });
  const hitMaxEndpoint = sweepUp.finalValue === 120;

  // 2) Two-second sweep downward: 120 -> 20 (hits 20 exact endpoint)
  const sweepDown = await runSmoothSliderSweep({
    page,
    cdp,
    waypoints: [
      { x: rightEdge, ms: 0 },
      { x: leftEdge - 6, ms: 2000 },
    ],
    y,
    periodT,
  });
  const hitMinEndpoint = sweepDown.finalValue === 20;

  // 3) Reversal probe (S03/I07): 60 -> 95 -> 65, verify no queued response & settle <= 100 ms
  await sliderLoc.focus();
  await page.keyboard.press("Home");
  for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowRight"); // 20 + 40 = 60
  await page.waitForTimeout(80);
  const sweepReverse = await runSmoothSliderSweep({
    page,
    cdp,
    waypoints: [
      { x: xFor(60), ms: 0 },
      { x: xFor(95), ms: 650 },
      { x: xFor(65) + 3, ms: 1300 }, // release slightly off-stop to test snap settle <= 100ms
    ],
    y,
    periodT,
  });
  const reverseLandedCorrectly =
    Math.abs((sweepReverse.finalValue ?? 0) - 65) <= 5 &&
    sweepReverse.postReleaseValChanges === 0;

  // 4) Vertical pan cancellation: drag vertically > 24 px from slider -> value must not change
  const valBeforeVert = (await readTimeSliderState(page))?.val;
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: xFor(valBeforeVert), y, id: 1 }],
    });
    for (let dy = 4; dy <= 32; dy += 4) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: xFor(valBeforeVert) + 1, y: y - dy, id: 1 }],
      });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  } else {
    await page.mouse.move(xFor(valBeforeVert), y);
    await page.mouse.down();
    await page.mouse.move(xFor(valBeforeVert) + 1, y - 32, { steps: 8 });
    await page.mouse.up();
  }
  await page.waitForTimeout(120);
  const valAfterVert = (await readTimeSliderState(page))?.val;
  const verticalCancelPass = valBeforeVert === valAfterVert;

  // 5) Keyboard check (ArrowRight +5, ArrowLeft -5, End 120, Home 20)
  await sliderLoc.focus();
  await page.keyboard.press("End");
  const keyEnd = (await readTimeSliderState(page))?.val;
  await page.keyboard.press("ArrowLeft");
  const keyLeft = (await readTimeSliderState(page))?.val;
  await page.keyboard.press("Home");
  const keyHome = (await readTimeSliderState(page))?.val;
  await page.keyboard.press("ArrowRight");
  const keyRight = (await readTimeSliderState(page))?.val;
  const keyboardPass =
    keyEnd === 120 && keyLeft === 115 && keyHome === 20 && keyRight === 25;

  const sliderPass = Boolean(
    sweepUp.withinBudget &&
      sweepDown.withinBudget &&
      sweepReverse.withinBudget &&
      sweepUp.stickyStepCount === 0 &&
      sweepDown.stickyStepCount === 0 &&
      hitMaxEndpoint &&
      hitMinEndpoint &&
      sweepUp.allMultiplesOfFive &&
      sweepDown.allMultiplesOfFive &&
      sweepReverse.allMultiplesOfFive &&
      sweepReverse.settlePass &&
      reverseLandedCorrectly &&
      verticalCancelPass &&
      keyboardPass &&
      sweepUp.longTaskCount === 0 &&
      sweepDown.longTaskCount === 0 &&
      !sweepUp.raf.exceeded2_1T &&
      !sweepDown.raf.exceeded2_1T,
  );

  // ==================== EXERCISE TREND CHART (S15, I08) ====================
  let chart = null;
  try {
    const trendRoute = `#/exercise/${fixtures.meta.firstTrendExerciseId}`;
    await seedPage(page, server, {
      state: fixtures.states.month,
      route: trendRoute,
    });
    const chartLoc = resolveLocator(page, { role: "slider" });
    await chartLoc.waitFor({ state: "visible", timeout: 5000 });
    const chartBox = await getHitBox(chartLoc);

    const beforeRect = await chartLoc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        y: r.y,
        height: r.height,
        val: el.getAttribute("aria-valuenow"),
        text: el.getAttribute("aria-valuetext"),
      };
    });

    // Scrub right-to-left across chart
    await page.evaluate(() => {
      window.__chartLongTasks = [];
      try {
        window.__chartObs = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            window.__chartLongTasks.push(e.duration);
          }
        });
        window.__chartObs.observe({ type: "longtask", buffered: false });
      } catch {
        // ignore
      }
    });

    const cy = chartBox.y + chartBox.height / 2;
    const x1 = chartBox.x + chartBox.width * 0.85;
    const x2 = chartBox.x + chartBox.width * 0.15;
    const seenTexts = new Set();
    if (cdp) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: x1, y: cy, id: 1 }],
      });
      for (let i = 1; i <= 16; i++) {
        const fx = x1 + ((x2 - x1) * i) / 16;
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: fx, y: cy, id: 1 }],
        });
        await page.waitForTimeout(20);
        const txt = await chartLoc.getAttribute("aria-valuetext");
        if (txt) seenTexts.add(txt);
      }
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } else {
      await page.mouse.move(x1, cy);
      await page.mouse.down();
      for (let i = 1; i <= 16; i++) {
        const fx = x1 + ((x2 - x1) * i) / 16;
        await page.mouse.move(fx, cy);
        await page.waitForTimeout(20);
        const txt = await chartLoc.getAttribute("aria-valuetext");
        if (txt) seenTexts.add(txt);
      }
      await page.mouse.up();
    }

    const chartLongTasks = await page.evaluate(() => {
      window.__chartObs?.disconnect();
      return (window.__chartLongTasks || []).filter((d) => d >= 50);
    });

    // Keyboard inspection on chart
    await chartLoc.focus();
    const beforeKeyVal = await chartLoc.getAttribute("aria-valuenow");
    await page.keyboard.press("ArrowRight");
    const afterKeyRight = await chartLoc.getAttribute("aria-valuenow");
    await page.keyboard.press("Home");
    const afterKeyHome = await chartLoc.getAttribute("aria-valuenow");
    await page.keyboard.press("End");
    const afterKeyEnd = await chartLoc.getAttribute("aria-valuenow");
    const chartKeyPass =
      afterKeyHome !== afterKeyEnd &&
      (afterKeyRight !== beforeKeyVal || afterKeyHome !== beforeKeyVal);

    // Metric switch (Weight -> Total work): plot Y rect must stay within 1 CSS px!
    const plotBeforeSwitch = await chartLoc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        y: Math.round(r.y * 100) / 100,
        height: Math.round(r.height * 100) / 100,
      };
    });
    const workBtn = resolveLocator(page, [
      { role: "radio", name: /Total work/i },
      { role: "button", name: /Total work/i },
    ]);
    const wBox = await getHitBox(workBtn);
    await page.mouse.click(wBox.x + wBox.width / 2, wBox.y + wBox.height / 2);
    await page.waitForTimeout(160);
    const plotAfterSwitch = await chartLoc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        y: Math.round(r.y * 100) / 100,
        height: Math.round(r.height * 100) / 100,
      };
    });
    const metricPlotShiftPx = round(
      Math.abs(plotAfterSwitch.y - plotBeforeSwitch.y),
      2,
    );
    const metricHeightShiftPx = round(
      Math.abs(plotAfterSwitch.height - plotBeforeSwitch.height),
      2,
    );

    chart = {
      scrubDistinctPoints: seenTexts.size,
      longTaskCount: chartLongTasks.length,
      keyboardPass: chartKeyPass,
      metricPlotShiftPx,
      metricHeightShiftPx,
      plotStablePass:
        metricPlotShiftPx <= BUDGETS.anchorDeltaPx &&
        metricHeightShiftPx <= BUDGETS.anchorDeltaPx,
      pass:
        seenTexts.size >= 2 &&
        chartLongTasks.length === 0 &&
        chartKeyPass &&
        metricPlotShiftPx <= BUDGETS.anchorDeltaPx &&
        metricHeightShiftPx <= BUDGETS.anchorDeltaPx,
    };
  } catch (err) {
    chart = {
      pass: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  return {
    browser: browserName,
    size: sizeKey,
    cpuRate,
    periodT,
    timeSlider: {
      rows: ["S03", "I07"],
      source: sweepUp.source,
      hitMinViaHome,
      hitMaxEndpoint,
      hitMinEndpoint,
      sweepUp,
      sweepDown,
      sweepReverse,
      reverseLandedCorrectly,
      verticalCancelPass,
      keyboardPass,
      pass: sliderPass,
    },
    chart: {
      rows: ["S15", "I08"],
      ...chart,
    },
  };
}
