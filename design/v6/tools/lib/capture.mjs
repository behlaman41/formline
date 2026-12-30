// Captures stills (with DOM layout/target audits) and motion filmstrips +
// frame/trace metrics on Chrome (CDP screencast + Tracing) and WebKit
// (rapid screenshots + rAF cadence).

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";

import { finger } from "./finger.mjs";
import { uncovered } from "./gates/kit.mjs";

const round = (n, d = 1) =>
  n === null || n === undefined || Number.isNaN(n)
    ? null
    : Math.round(n * 10 ** d) / 10 ** d;

/** Injected into every browser context so metrics & input observers are always ready. */
export const LOOK_INIT_SCRIPT = () => {
  // Emulate installed PWA standalone mode where supported
  try {
    if (!matchMedia("(display-mode: standalone)").matches) {
      Object.defineProperty(navigator, "standalone", {
        value: true,
        configurable: true,
      });
    }
  } catch {
    // ignore
  }

  window.__look = {
    longTasks: [],
    layoutShifts: [],
    rafTimes: [],
    rafActive: false,
    rafId: 0,
    lastInputAt: null,
    lastRangeEventAt: null,
  };

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__look.longTasks.push({
          start: entry.startTime,
          duration: entry.duration,
        });
      }
    }).observe({ type: "longtask", buffered: false });
  } catch {
    // WebKit does not support longtask observer
  }

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__look.layoutShifts.push({
          start: entry.startTime,
          value: entry.value,
          hadRecentInput: Boolean(entry.hadRecentInput),
        });
      }
    }).observe({ type: "layout-shift", buffered: false });
  } catch {
    // WebKit does not support layout-shift observer
  }

  window.__lookStart = () => {
    window.__look.longTasks.length = 0;
    window.__look.layoutShifts.length = 0;
    window.__look.rafTimes.length = 0;
    window.__look.lastInputAt = null;
    window.__look.lastRangeEventAt = null;
    window.__look.rafActive = true;
    const tick = (t) => {
      if (!window.__look.rafActive) return;
      window.__look.rafTimes.push(t);
      window.__look.rafId = requestAnimationFrame(tick);
    };
    window.__look.rafId = requestAnimationFrame(tick);
    return {
      perfNow: performance.now(),
      epochSec: Date.now() / 1000,
    };
  };

  window.__lookStop = () => {
    window.__look.rafActive = false;
    if (window.__look.rafId) cancelAnimationFrame(window.__look.rafId);
    return {
      longTasks: window.__look.longTasks.slice(),
      layoutShifts: window.__look.layoutShifts.slice(),
      rafTimes: window.__look.rafTimes.slice(),
      endPerfNow: performance.now(),
      endEpochSec: Date.now() / 1000,
    };
  };
};

/**
 * Resolve a tolerant target descriptor (prefers roles & accessible names over
 * class names) into a Playwright Locator.
 */
export function resolveLocator(page, target) {
  if (!target) throw new Error("Empty target descriptor");
  if (Array.isArray(target)) {
    // Return first descriptor that matches a visible element lazily via .or()
    let loc = resolveLocator(page, target[0]);
    for (let i = 1; i < target.length; i++) {
      loc = loc.or(resolveLocator(page, target[i]));
    }
    return loc.first();
  }

  const root = target.within ? resolveLocator(page, target.within) : page;
  let loc;
  if (target.role) {
    const opts = {};
    if (target.name !== undefined) opts.name = target.name;
    if (target.exact !== undefined) opts.exact = target.exact;
    if (target.level !== undefined) opts.level = target.level;
    loc = root.getByRole(target.role, opts);
  } else if (target.label !== undefined) {
    loc = root.getByLabel(target.label, { exact: target.exact });
  } else if (target.text !== undefined) {
    loc = root.getByText(target.text, { exact: target.exact });
  } else if (target.fallbackCss) {
    loc = root.locator(target.fallbackCss);
  } else {
    throw new Error(`Unsupported target descriptor: ${JSON.stringify(target)}`);
  }

  if (typeof target.nth === "number") return loc.nth(target.nth);
  return loc.first();
}

/**
 * Find the real interactive hit box of a locator (if an <input> is visually
 * hidden inside a <label>, returns the enclosing <label>'s bounding box).
 */
async function resolveHitBox(locator) {
  await locator.waitFor({ state: "attached", timeout: 5000 });
  try {
    await locator.scrollIntoViewIfNeeded({ timeout: 2500 });
  } catch {
    // Element may be a visually hidden input inside a visible label
  }
  const rect = await locator.evaluate((el) => {
    const pick = () => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const hiddenInput =
        el.tagName === "INPUT" &&
        (r.width < 6 ||
          r.height < 6 ||
          cs.opacity === "0" ||
          cs.appearance === "none" && r.width < 12);
      if (hiddenInput) {
        const lbl = el.closest("label");
        if (lbl) {
          lbl.scrollIntoView({ block: "nearest" });
          const lr = lbl.getBoundingClientRect();
          if (lr.width > 0 && lr.height > 0) return lr;
        }
      }
      if (r.width === 0 || r.height === 0) {
        const lbl = el.closest("label, button, a, summary");
        if (lbl) {
          lbl.scrollIntoView({ block: "nearest" });
          const lr = lbl.getBoundingClientRect();
          if (lr.width > 0 && lr.height > 0) return lr;
        }
      }
      return r;
    };
    const r = pick();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    throw new Error("Target has zero bounding box");
  }
  return rect;
}

/** Execute declarative setup steps (before taking a still or starting motion capture). */
export async function runSetupSteps(page, steps = []) {
  for (const step of steps) {
    // For a control that only some versions of the app have.
    if (step.ifThere && !(await resolveLocator(page, step.tap ?? step.fill.target).count())) continue;
    if (step.tap) {
      const loc = resolveLocator(page, step.tap);
      await loc.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
      await uncovered(page);
      const box = await resolveHitBox(loc);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(step.afterMs ?? 120);
    } else if (step.fill) {
      const loc = resolveLocator(page, step.fill.target);
      await loc.waitFor({ state: "visible", timeout: 5000 });
      await loc.fill(step.fill.value);
      await page.waitForTimeout(step.afterMs ?? 80);
    } else if (step.scrollTo) {
      const loc = resolveLocator(page, step.scrollTo);
      await loc.waitFor({ state: "attached", timeout: 5000 });
      await loc.scrollIntoViewIfNeeded();
      await page.waitForTimeout(step.afterMs ?? 100);
    } else if (step.scrollContainer) {
      await page.evaluate(
        ({ css, y }) => {
          const el =
            document.querySelector(css) ||
            document.querySelector(".fl-scroll, .fs-scroll, .wk-top");
          if (el) el.scrollTop = y;
        },
        step.scrollContainer,
      );
      await page.waitForTimeout(step.afterMs ?? 100);
    } else if (step.waitVisible) {
      const loc = resolveLocator(page, step.waitVisible);
      await loc.waitFor({ state: "visible", timeout: 5000 });
    } else if (step.waitMs) {
      await page.waitForTimeout(step.waitMs);
    } else if (step.holdWorker) {
      // The planner's worker does its real work, only its question comes later.
      await page.evaluate((ms) => {
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (...message) {
          setTimeout(() => send.apply(this, message), ms);
        };
      }, step.holdWorker);
    } else if (step.press) {
      await page.keyboard.press(step.press);
      await page.waitForTimeout(step.afterMs ?? 100);
    }
  }
  await uncovered(page);
  await page.evaluate(
    () =>
      new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      ),
  );
}

/**
 * Audit layout issues and touch targets on the current screen, and save a PNG still.
 */
export async function captureStill(page, outPath) {
  mkdirSync(dirname(outPath), { recursive: true });
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  await page.evaluate(
    () =>
      new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      ),
  );

  const audit = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const doc = document.documentElement;
    const docScrollW = doc.scrollWidth;
    const docScrollH = doc.scrollHeight;

    const describeEl = (el) => {
      const tag = el.tagName.toLowerCase();
      const id = el.id ? `#${el.id}` : "";
      const cls =
        typeof el.className === "string" && el.className.trim()
          ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
          : "";
      const role = el.getAttribute("role");
      const name = (
        el.getAttribute("aria-label") ||
        el.innerText ||
        el.getAttribute("placeholder") ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 48);
      return {
        selector: `${tag}${id}${cls}`,
        role: role || tag,
        name,
      };
    };

    const isVisible = (el) => {
      const cs = getComputedStyle(el);
      if (
        cs.display === "none" ||
        cs.visibility === "hidden" ||
        Number(cs.opacity) === 0
      )
        return false;
      const r = el.getBoundingClientRect();
      return r.width > 0.5 && r.height > 0.5;
    };

    // 1. Horizontal overflow check
    const overflowCulprits = [];
    const activeRoot = document.querySelector("dialog[open]") || document.body;
    const rootRect =
      activeRoot === document.body
        ? { left: 0, right: vw }
        : activeRoot.getBoundingClientRect();

    let maxOverflowPx = Math.max(0, docScrollW - vw);
    for (const el of activeRoot.querySelectorAll("*")) {
      if (!isVisible(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.overflowX === "auto" || cs.overflowX === "scroll") continue;
      const r = el.getBoundingClientRect();
      const overRight = r.right - (rootRect.right + 1);
      const overLeft = rootRect.left - 1 - r.left;
      const over = Math.max(overRight, overLeft);
      if (over > 1.5 && r.width > 2) {
        // Skip descendants clipped by an overflow:hidden ancestor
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
        if (!clipped) {
          maxOverflowPx = Math.max(maxOverflowPx, over);
          if (overflowCulprits.length < 8) {
            overflowCulprits.push({
              ...describeEl(el),
              overflowPx: Math.round(over * 10) / 10,
            });
          }
        }
      }
    }

    // 2. Scroll without overflow check
    // Flags: (a) document scrolls even though an app shell manages scrolling or content fits,
    // (b) a scroll container has scrollHeight > clientHeight + 1 even though its visible
    // children's bounding boxes fit inside clientHeight (phantom/padding-only scroll).
    const scrollIssues = [];
    const hasShellScroller = Boolean(
      document.querySelector(".fl-scroll, .fs-scroll, .wk-top"),
    );
    if (docScrollH > vh + 1 && hasShellScroller) {
      scrollIssues.push({
        selector: "html",
        reason: "document scrolls despite internal app scroll shell",
        clientHeight: vh,
        scrollHeight: docScrollH,
        excessPx: Math.round(docScrollH - vh),
      });
    }

    for (const el of activeRoot.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      if (cs.overflowY !== "auto" && cs.overflowY !== "scroll") continue;
      if (el.clientHeight <= 0) continue;
      const excess = el.scrollHeight - el.clientHeight;
      if (excess <= 1) continue;
      // Compute actual lowest visible content bottom relative to container top
      const cr = el.getBoundingClientRect();
      let maxContentBottom = 0;
      const padBottom = parseFloat(cs.paddingBottom) || 0;
      for (const child of el.children) {
        if (!isVisible(child)) continue;
        const r = child.getBoundingClientRect();
        const relBottom = r.bottom - cr.top + el.scrollTop;
        if (relBottom > maxContentBottom) maxContentBottom = relBottom;
      }
      // If all visible content (without trailing empty space) fits cleanly inside
      // clientHeight, yet the container still scrolls -> phantom scroll!
      if (
        maxContentBottom > 0 &&
        maxContentBottom <= el.clientHeight - 0.5 &&
        excess <= Math.max(padBottom + 24, 48)
      ) {
        scrollIssues.push({
          ...describeEl(el),
          reason: "scrolls although visible content fits inside viewport",
          clientHeight: el.clientHeight,
          scrollHeight: el.scrollHeight,
          contentBottom: Math.round(maxContentBottom),
          excessPx: Math.round(excess),
        });
      }
    }

    // 3. Touch targets under 44 px
    const smallTargets = [];
    const seen = new Set();
    const candidates = activeRoot.querySelectorAll(
      "a, button, summary, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=switch], [role=checkbox], [role=radio], [role=slider], [role=tab]",
    );
    for (const el of candidates) {
      // If input is wrapped in a <label>, measure the <label> hit area instead
      let targetEl = el;
      if (el.tagName === "INPUT") {
        const lbl = el.closest("label");
        if (lbl) targetEl = lbl;
      }
      if (seen.has(targetEl)) continue;
      seen.add(targetEl);

      // Ignore elements inside closed <details> (except its direct <summary>)
      const closedDetails = targetEl.closest("details:not([open])");
      if (
        closedDetails &&
        !closedDetails.querySelector(":scope > summary")?.contains(targetEl)
      )
        continue;

      if (!isVisible(targetEl)) continue;
      const r = targetEl.getBoundingClientRect();
      // Ignore off-screen SR-only elements clipped to 1px
      if (r.width <= 2 && r.height <= 2) continue;
      if (r.width < 43.95 || r.height < 43.95) {
        const info = describeEl(targetEl);
        // If targetEl was a label, inherit accessible name from inner input if needed
        if (!info.name && el !== targetEl) {
          info.name = (
            el.getAttribute("aria-label") ||
            targetEl.innerText ||
            ""
          )
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 48);
        }
        smallTargets.push({
          ...info,
          width: Math.round(r.width * 10) / 10,
          height: Math.round(r.height * 10) / 10,
        });
      }
    }

    return {
      viewport: { width: vw, height: vh },
      document: { scrollWidth: docScrollW, scrollHeight: docScrollH },
      horizontalOverflow: {
        hasOverflow: docScrollW > vw + 1 || maxOverflowPx > 1.5,
        docScrollWidth: docScrollW,
        viewportWidth: vw,
        maxOverflowPx: Math.round(maxOverflowPx * 10) / 10,
        culprits: overflowCulprits,
      },
      scrollWithoutOverflow: {
        hasProblem: scrollIssues.length > 0,
        issues: scrollIssues,
      },
      smallTargets,
      smallTargetCount: smallTargets.length,
    };
  });

  await page.screenshot({ path: outPath, type: "png", animations: "disabled" });
  return audit;
}

/** Compute drag thumb position on screen for custom Slider, <input type="range">, or SVG chart slider. */
async function readSliderThumbX(locator, kind) {
  return await locator.evaluate((el, k) => {
    const r = el.getBoundingClientRect();
    if (k === "chart") {
      const cross = el.querySelector(".fl-cross");
      const svg = el.querySelector("svg");
      if (cross && svg) {
        const sr = svg.getBoundingClientRect();
        const x1 = parseFloat(cross.getAttribute("x1") || "0");
        return {
          thumbX: sr.left + x1,
          value: el.getAttribute("aria-valuenow"),
          text: el.getAttribute("aria-valuetext"),
          source: "svg-crosshair",
        };
      }
      return { thumbX: null, value: el.getAttribute("aria-valuenow"), source: "none" };
    }
    const min = parseFloat(el.min || "0");
    const max = parseFloat(el.max || "100");
    const val = parseFloat(el.value || "0");
    // Prefer the real painted thumb element when present (custom Slider component)
    const root = el.closest(".fl-slider") || el.parentElement;
    const visualThumb = root?.querySelector(".fl-slider-thumb");
    if (visualThumb) {
      const tr = visualThumb.getBoundingClientRect();
      if (tr.width > 0) {
        return {
          thumbX: tr.left + tr.width / 2,
          value: val,
          min,
          max,
          source: "visual-thumb-rect",
        };
      }
    }
    const frac = max > min ? (val - min) / (max - min) : 0;
    const inset = 14;
    const trackW = Math.max(1, r.width - inset * 2);
    return {
      thumbX: r.left + inset + frac * trackW,
      value: val,
      min,
      max,
      source: "native-range-value",
    };
  }, kind);
}

/**
 * Dispatch a motion action using low-level CDP touch events on Chrome (or
 * Playwright touch/mouse on WebKit) and return exact timing + drag-lag samples.
 */
async function dispatchAction(page, cdp, action, browserName) {
  const markInput = async () => {
    return await page.evaluate(() => {
      performance.mark("look-input");
      return { epochSec: Date.now() / 1000, perfNow: performance.now() };
    });
  };

  if (action.kind === "wait") {
    const t0 = await markInput();
    await page.waitForTimeout(action.waitMs ?? 700);
    return { tInput: t0, dragLag: null };
  }

  if (action.kind === "reload") {
    const t0 = await markInput();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.evaluate(() => {
      performance.mark("look-input");
      window.__lookStart?.();
    });
    return { tInput: { epochSec: t0.epochSec, perfNow: 0 }, dragLag: null };
  }

  const loc = resolveLocator(page, action.target);
  const box = await resolveHitBox(loc);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  if (action.kind === "tap" || action.kind === "press") {
    const holdMs = action.kind === "press" ? (action.holdMs ?? 120) : 12;
    let tInput;
    if (cdp) {
      tInput = await markInput();
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: cx, y: cy, id: 1 }],
      });
      await page.waitForTimeout(holdMs);
      if (action.kind === "tap") {
        // For tap activations (clicks fire on touchEnd), anchor t=0 at release
        // so hold duration isn't counted as app response latency.
        tInput = await markInput();
      }
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } else {
      tInput = await markInput();
      if (action.kind === "press") {
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.waitForTimeout(holdMs);
        await page.mouse.up();
      } else {
        await page.touchscreen.tap(cx, cy);
      }
    }
    return { tInput, dragLag: null };
  }

  if (action.kind === "focus") {
    const tInput = await markInput();
    if (cdp) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: cx, y: cy, id: 1 }],
      });
      await page.waitForTimeout(10);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } else {
      await page.touchscreen.tap(cx, cy);
    }
    // Ensure focus actually landed (e.g., if label wraps input)
    await loc.focus().catch(() => {});
    return { tInput, dragLag: null };
  }

  if (action.kind === "dragSlider" || action.kind === "dragChart") {
    const isChart = action.kind === "dragChart";
    const steps = action.steps ?? 16;
    const stepDelayMs = action.stepDelayMs ?? 24;
    const inset = isChart ? 28 : 12;
    const trackW = Math.max(10, box.width - inset * 2);

    const beforeInfo = await readSliderThumbX(loc, isChart ? "chart" : "range");
    const startX =
      action.fromPct !== undefined
        ? box.x + inset + trackW * action.fromPct
        : (beforeInfo.thumbX ?? box.x + inset + trackW * 0.4);
    const endX = box.x + inset + trackW * (action.toPct ?? 0.88);

    const samples = [];
    const tInput = await markInput();

    if (cdp) {
      // Install a lightweight in-page probe on touchmove/pointermove so we
      // measure real finger-to-thumb lag right after each frame without adding
      // Node<->Chrome round-trip pauses inside the drag loop.
      await loc.evaluate((el, k) => {
        window.__dragSamples = [];
        const readThumb = () => {
          const r = el.getBoundingClientRect();
          if (k === "chart") {
            const cross = el.querySelector(".fl-cross");
            const svg = el.querySelector("svg");
            if (cross && svg) {
              const sr = svg.getBoundingClientRect();
              return {
                thumbX: sr.left + parseFloat(cross.getAttribute("x1") || "0"),
                value: el.getAttribute("aria-valuenow"),
              };
            }
            return { thumbX: null, value: el.getAttribute("aria-valuenow") };
          }
          const min = parseFloat(el.min || "0");
          const max = parseFloat(el.max || "100");
          const val = parseFloat(el.value || "0");
          const root = el.closest(".fl-slider") || el.parentElement;
          const visualThumb = root?.querySelector(".fl-slider-thumb");
          if (visualThumb) {
            const tr = visualThumb.getBoundingClientRect();
            if (tr.width > 0) {
              return {
                thumbX: tr.left + tr.width / 2,
                value: val,
                source: "visual-thumb-rect",
              };
            }
          }
          const frac = max > min ? (val - min) / (max - min) : 0;
          const inset = 14;
          return {
            thumbX: r.left + inset + frac * Math.max(1, r.width - inset * 2),
            value: val,
            source: "native-range-value",
          };
        };
        window.__recordDragStep = (step, fingerX) => {
          const t0 = performance.now();
          requestAnimationFrame(() => {
            const info = readThumb();
            window.__dragSamples.push({
              step,
              fingerX: Math.round(fingerX * 10) / 10,
              thumbX:
                info.thumbX !== null ? Math.round(info.thumbX * 10) / 10 : null,
              value: info.value,
              lagPx:
                info.thumbX !== null
                  ? Math.round(Math.abs(fingerX - info.thumbX) * 10) / 10
                  : null,
              rafMs: Math.round((performance.now() - t0) * 10) / 10,
            });
          });
        };
      }, isChart ? "chart" : "range");

      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: startX, y: cy, id: 1 }],
      });
      await page.waitForTimeout(16);
      for (let i = 1; i <= steps; i++) {
        const fingerX = startX + ((endX - startX) * i) / steps;
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: fingerX, y: cy, id: 1 }],
        });
        await cdp
          .send("Runtime.evaluate", {
            expression: `window.__recordDragStep?.(${i}, ${fingerX})`,
          })
          .catch(() => {});
        await page.waitForTimeout(stepDelayMs);
      }
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await page.waitForTimeout(40);
      const collected = await page.evaluate(() => window.__dragSamples ?? []);
      samples.push(...collected);
    } else {
      // WebKit fallback: pointer/mouse drag (works for both <input type=range> and pointer-event charts)
      await page.mouse.move(startX, cy);
      await page.mouse.down();
      for (let i = 1; i <= steps; i++) {
        const fingerX = startX + ((endX - startX) * i) / steps;
        const tMove0 = performance.now();
        await page.mouse.move(fingerX, cy);
        await page.waitForTimeout(stepDelayMs);
        const nowInfo = await readSliderThumbX(loc, isChart ? "chart" : "range");
        const lagPx =
          nowInfo.thumbX !== null
            ? Math.abs(fingerX - nowInfo.thumbX)
            : null;
        samples.push({
          step: i,
          fingerX: round(fingerX, 1),
          thumbX: round(nowInfo.thumbX, 1),
          value: nowInfo.value,
          lagPx: round(lagPx, 1),
          stepMs: round(performance.now() - tMove0, 1),
        });
      }
      await page.mouse.up();
    }

    const validLags = samples
      .map((s) => s.lagPx)
      .filter((v) => typeof v === "number");
    const dragLag = {
      moves: samples.length,
      meanLagPx: validLags.length
        ? round(validLags.reduce((a, b) => a + b, 0) / validLags.length, 1)
        : null,
      maxLagPx: validLags.length ? round(Math.max(...validLags), 1) : null,
      startValue: beforeInfo.value,
      endValue: samples.at(-1)?.value ?? beforeInfo.value,
      samples,
    };
    return { tInput, dragLag };
  }

  if (action.kind === "fling") {
    const steps = action.steps ?? 6;
    const stepDelayMs = action.stepDelayMs ?? 10;
    const distanceY = action.distanceY ?? -500;
    const startY = Math.min(box.y + box.height * 0.78, 680);
    const tInput = await markInput();

    if (cdp) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: cx, y: startY, id: 1 }],
      });
      for (let i = 1; i <= steps; i++) {
        const y = startY + (distanceY * i) / steps;
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: cx, y, id: 1 }],
        });
        await page.waitForTimeout(stepDelayMs);
      }
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } else {
      // Mobile WebKit does not support mouse.wheel; drive an eased inertial
      // scroll on the scroll container so WebKit still captures scroll frames.
      const totalScroll = Math.abs(distanceY) * 1.4;
      await page.evaluate(
        ({ total }) =>
          new Promise((resolveScroll) => {
            const el =
              document.querySelector(".fl-scroll, .fs-scroll, .wk-top") ||
              document.scrollingElement;
            if (!el) return resolveScroll();
            const startTop = el.scrollTop;
            const t0 = performance.now();
            const dur = 420;
            const step = (now) => {
              const p = Math.min(1, (now - t0) / dur);
              const easeOut = 1 - (1 - p) ** 3;
              el.scrollTop = startTop + total * easeOut;
              if (p < 1) requestAnimationFrame(step);
              else resolveScroll();
            };
            requestAnimationFrame(step);
          }),
        { total: totalScroll },
      );
    }
    return { tInput, dragLag: null };
  }

  if (action.kind === "swipe") {
    // Shares of the screen's width, each with its moment in ms.
    const { width, height } = page.viewportSize();
    const stops = action.stops.map(([part, ms]) => [part * width, ms]);
    const tInput = await markInput();
    await finger(page, cdp, stops, height * (action.y ?? 0.55));
    return { tInput, dragLag: null };
  }

  throw new Error(`Unknown action kind: ${action.kind}`);
}

/** Select up to `maxFrames` frames for a contact sheet, preserving key moments. */
function selectContactSheetFrames(
  frames,
  { firstIdx, settledIdx, maxFrames = 18 },
) {
  if (!frames.length) return { selected: [], samplingNote: null };
  const lastMeaningful =
    settledIdx >= 0
      ? Math.min(frames.length - 1, settledIdx + 1)
      : frames.length - 1;
  const active = frames.slice(0, lastMeaningful + 1);

  if (active.length <= maxFrames) {
    return {
      selected: active.map((f, idx) => ({
        ...f,
        tag:
          idx === 0
            ? "BEFORE"
            : idx === firstIdx
              ? "FIRST"
              : idx === settledIdx
                ? "SETTLED"
                : "",
      })),
      samplingNote: null,
    };
  }

  // Sample evenly while locking frame 0, firstIdx, and settledIdx
  const indices = new Set([0]);
  if (firstIdx > 0) indices.add(firstIdx);
  if (settledIdx > 0) indices.add(settledIdx);

  const remaining = maxFrames - indices.size;
  for (let i = 0; i < remaining; i++) {
    const pos = Math.round(((i + 1) * (active.length - 1)) / (remaining + 1));
    indices.add(pos);
  }
  const sorted = [...indices].sort((a, b) => a - b);
  const spanMs = Math.round(
    (active[active.length - 1].relMs ?? 0) - (active[1]?.relMs ?? 0),
  );
  return {
    selected: sorted.map((idx) => ({
      ...active[idx],
      tag:
        idx === 0
          ? "BEFORE"
          : idx === firstIdx
            ? "FIRST"
            : idx === settledIdx
              ? "SETTLED"
              : "",
    })),
    samplingNote: `Sampled ${sorted.length} of ${active.length} captured frames evenly across ${Math.max(0, spanMs)} ms`,
  };
}

/** Compute frame-gap, timing, long-task, CLS, and trace metrics from captured data. */
function computeMetrics({
  frames,
  diffs,
  longTasks,
  layoutShifts,
  rafTimes,
  inputPerfNow,
  traceEvents,
  dragLag,
  captureMethod,
  cpuRate,
}) {
  // Identify first changed frame and last changed frame after t=0
  // Threshold: mean pixel diff > 0.35 or >= 0.08% pixels changed by > 6 levels
  const isChanged = (d) => d.madBefore > 0.35 || d.pctBefore >= 0.08;
  const isStepChanged = (d) => d.madPrev > 0.3 || d.pctPrev >= 0.06;

  let firstIdx = -1;
  let settledIdx = -1;
  let uniqueChangedFrames = 0;

  for (let i = 1; i < frames.length; i++) {
    if (frames[i].relMs < -5) continue;
    if (firstIdx === -1 && isChanged(diffs[i])) {
      firstIdx = i;
      settledIdx = i;
      uniqueChangedFrames = 1;
    } else if (firstIdx !== -1 && isStepChanged(diffs[i])) {
      settledIdx = i;
      uniqueChangedFrames++;
    }
  }

  const firstResponseMs =
    firstIdx >= 0 ? round(Math.max(0, frames[firstIdx].relMs), 1) : null;
  const settledMs =
    settledIdx >= 0 ? round(Math.max(0, frames[settledIdx].relMs), 1) : null;

  const motionKind =
    uniqueChangedFrames >= 2
      ? "animated"
      : uniqueChangedFrames === 1
        ? "instant"
        : "none";

  // Count painted frames and gaps strictly during the active motion [firstIdx..settledIdx]
  // plus the gap from input (t=0) to firstIdx if it's animated.
  const activeFrames =
    firstIdx >= 0 && settledIdx >= firstIdx
      ? frames.slice(firstIdx, settledIdx + 1)
      : [];
  const framesPainted = activeFrames.length;

  const gaps = [];
  for (let i = 1; i < activeFrames.length; i++) {
    const dt = activeFrames[i].relMs - activeFrames[i - 1].relMs;
    if (dt >= 0) gaps.push(dt);
  }
  const longestGapMs = gaps.length ? round(Math.max(...gaps), 1) : 0;
  const gapsOver20ms = gaps.filter((g) => g > 20).length;
  const gapsOver34ms = gaps.filter((g) => g > 34).length;

  // Supplementary rAF cadence (especially useful on WebKit where screenshots are slower than 60fps)
  const motionEndPerf =
    inputPerfNow + Math.max(settledMs ?? 300, 120) + 50;
  const motionRafs = (rafTimes || []).filter(
    (t) => t >= inputPerfNow && t <= motionEndPerf,
  );
  const rafGaps = [];
  for (let i = 1; i < motionRafs.length; i++) {
    rafGaps.push(motionRafs[i] - motionRafs[i - 1]);
  }
  const rafCadence = {
    count: motionRafs.length,
    longestGapMs: rafGaps.length ? round(Math.max(...rafGaps), 1) : null,
    gapsOver20ms: rafGaps.filter((g) => g > 20).length,
    gapsOver34ms: rafGaps.filter((g) => g > 34).length,
  };

  // Long tasks & TBT during [inputPerfNow, motionEndPerf + 100ms]
  const relevantTasks = (longTasks || []).filter(
    (t) => t.start + t.duration >= inputPerfNow && t.start <= motionEndPerf + 100,
  );
  const longTaskCount = relevantTasks.length;
  const maxLongTaskMs = relevantTasks.length
    ? round(Math.max(...relevantTasks.map((t) => t.duration)), 1)
    : 0;
  const tbtMs = round(
    relevantTasks.reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0),
    1,
  );

  // Layout shift during interaction
  const relevantShifts = (layoutShifts || []).filter(
    (s) => s.start >= inputPerfNow && s.start <= motionEndPerf + 100,
  );
  const clsUnexpected = round(
    relevantShifts
      .filter((s) => !s.hadRecentInput)
      .reduce((sum, s) => sum + s.value, 0),
    4,
  );
  const clsAll = round(
    relevantShifts.reduce((sum, s) => sum + s.value, 0),
    4,
  );

  // Trace analysis (Chrome only)
  let trace = null;
  if (traceEvents) {
    const inputMark = traceEvents.find((e) => e.name === "look-input");
    const endMark = traceEvents.find((e) => e.name === "look-end");
    const tStart = inputMark?.ts ?? 0;
    const tEnd =
      settledMs !== null
        ? tStart + Math.max(settledMs + 40, 120) * 1000
        : (endMark?.ts ?? Number.MAX_SAFE_INTEGER);
    const inWin = traceEvents.filter(
      (e) => e.ts >= tStart && e.ts <= tEnd && e.ph !== "M",
    );
    const layoutCount = inWin.filter((e) => e.name === "Layout").length;
    const paintCount = inWin.filter((e) => e.name === "Paint").length;
    const updateLayerTreeCount = inWin.filter(
      (e) => e.name === "UpdateLayerTree",
    ).length;
    const drawFrameCount = inWin.filter((e) => e.name === "DrawFrame").length;

    const effectiveFrames = Math.max(framesPainted, drawFrameCount);
    const compositorOnly =
      motionKind === "animated"
        ? layoutCount <= 1 && paintCount <= 2
        : null;
    const forcedLayoutPerFrame =
      motionKind === "animated" &&
      effectiveFrames >= 3 &&
      layoutCount >= Math.max(3, Math.floor(effectiveFrames * 0.5));

    trace = {
      layoutCount,
      paintCount,
      updateLayerTreeCount,
      drawFrameCount,
      compositorOnly,
      forcedLayoutPerFrame,
    };
  }

  return {
    captureMethod,
    cpuRate,
    motionKind,
    firstResponseMs,
    settledMs,
    framesPainted,
    uniqueChangedFrames,
    longestGapMs,
    gapsOver20ms,
    gapsOver34ms,
    rafCadence,
    longTaskCount,
    maxLongTaskMs,
    tbtMs,
    cls: clsUnexpected,
    clsAll,
    trace,
    dragLag,
    firstIdx,
    settledIdx,
  };
}

/**
 * Capture a motion interaction on Chrome (CDP screencast + Tracing) or WebKit
 * (rapid screenshots + rAF cadence), optionally writing individual frames and
 * composing a labelled filmstrip contact sheet.
 */
/** Films one interaction. A scene that breaks off must not leave Chrome tracing, else every later one fails too. */
export async function captureMotion(options) {
  try {
    return await filmMotion(options);
  } catch (error) {
    const { cdp } = options;
    if (cdp) {
      const ended = new Promise((resolve) => {
        cdp.once("Tracing.tracingComplete", resolve);
        setTimeout(resolve, 3000);
      });
      await cdp.send("Page.stopScreencast").catch(() => {});
      const running = await cdp.send("Tracing.end").then(() => true, () => false);
      if (running) await ended;
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }).catch(() => {});
    }
    throw error;
  }
}

async function filmMotion({
  page,
  cdp,
  composer,
  browserName,
  scene,
  cpuRate,
  saveVisuals,
  framesDir,
  filmstripPath,
  viewport,
}) {
  const settleWaitMs = scene.settleWaitMs ?? 480;

  if (browserName === "chrome" && cdp) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuRate });

    // Capture a crisp pre-input baseline frame BEFORE starting screencast
    const beforeShot = await cdp.send("Page.captureScreenshot", {
      format: "jpeg",
      quality: 82,
    });
    const beforeEpochSec = await page.evaluate(() => Date.now() / 1000);

    // Start tracing + screencast simultaneously
    const traceEvents = [];
    const traceDone = new Promise((resolve) =>
      cdp.once("Tracing.tracingComplete", resolve),
    );
    const onTraceData = (ev) => traceEvents.push(...ev.value);
    cdp.on("Tracing.dataCollected", onTraceData);

    const scFrames = [];
    const onScFrame = (ev) => {
      scFrames.push({
        base64: ev.data,
        format: "jpeg",
        epochSec: ev.metadata.timestamp,
      });
      cdp
        .send("Page.screencastFrameAck", { sessionId: ev.sessionId })
        .catch(() => {});
    };
    cdp.on("Page.screencastFrame", onScFrame);

    await cdp.send("Tracing.start", {
      categories:
        "devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing",
    });
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 82,
      maxWidth: viewport.width,
      maxHeight: viewport.height,
      everyNthFrame: 1,
    });

    const startState = await page.evaluate(() => window.__lookStart());
    await page.waitForTimeout(40);

    const { tInput, dragLag } = await dispatchAction(
      page,
      cdp,
      scene.action,
      browserName,
    );

    // Wait for animation/transition to settle
    await page.waitForTimeout(settleWaitMs);

    // Capture a final frame to guarantee the settled state is always present
    const endEpochSec = await page.evaluate(() => {
      performance.mark("look-end");
      return Date.now() / 1000;
    });
    const finalShot = await cdp.send("Page.captureScreenshot", {
      format: "jpeg",
      quality: 82,
    });

    await cdp.send("Page.stopScreencast").catch(() => {});
    await cdp.send("Tracing.end").catch(() => {});
    await traceDone;
    cdp.off("Tracing.dataCollected", onTraceData);
    cdp.off("Page.screencastFrame", onScFrame);

    const stopState = await page.evaluate(() => window.__lookStop());
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

    // Assemble ordered frame sequence: baseline BEFORE frame + post-input screencast frames + final frame
    const frames = [
      {
        base64: beforeShot.data,
        format: "jpeg",
        relMs: round((beforeEpochSec - tInput.epochSec) * 1000, 1),
      },
    ];
    for (const f of scFrames) {
      const rel = (f.epochSec - tInput.epochSec) * 1000;
      if (rel >= -5) {
        frames.push({
          base64: f.base64,
          format: "jpeg",
          relMs: round(Math.max(0, rel), 1),
        });
      }
    }
    frames.push({
      base64: finalShot.data,
      format: "jpeg",
      relMs: round(Math.max(0, (endEpochSec - tInput.epochSec) * 1000), 1),
    });

    const diffs = await composer.analyzeFrameDiffs(frames);
    const metrics = computeMetrics({
      frames,
      diffs,
      longTasks: stopState.longTasks,
      layoutShifts: stopState.layoutShifts,
      rafTimes: stopState.rafTimes,
      inputPerfNow: tInput.perfNow,
      traceEvents,
      dragLag,
      captureMethod: "chrome-cdp-screencast+trace",
      cpuRate,
    });

    let samplingNote = null;
    let savedFrames = 0;
    if (saveVisuals) {
      mkdirSync(framesDir, { recursive: true });
      const { selected, samplingNote: sn } = selectContactSheetFrames(frames, {
        firstIdx: metrics.firstIdx,
        settledIdx: metrics.settledIdx,
        maxFrames: 18,
      });
      samplingNote = sn;
      // Save individual frames
      for (let i = 0; i < selected.length; i++) {
        const fname = `frame-${String(i).padStart(3, "0")}_${Math.round(selected[i].relMs)}ms.jpg`;
        writeFileSync(
          join(framesDir, fname),
          Buffer.from(selected[i].base64, "base64"),
        );
      }
      savedFrames = selected.length;

      const tr = metrics.trace;
      const dragPart = metrics.dragLag
        ? ` · drag lag avg ${metrics.dragLag.meanLagPx}px (max ${metrics.dragLag.maxLagPx}px)`
        : "";
      const subtitle =
        `chrome ${viewport.width}x${viewport.height} @ ${cpuRate}x CPU · ${metrics.motionKind} · ` +
        `1st: ${metrics.firstResponseMs ?? "—"}ms · settled: ${metrics.settledMs ?? "—"}ms · ` +
        `frames: ${metrics.framesPainted} (unique ${metrics.uniqueChangedFrames}) · ` +
        `max gap: ${metrics.longestGapMs}ms (>20ms:${metrics.gapsOver20ms}, >34ms:${metrics.gapsOver34ms}) · ` +
        `TBT: ${metrics.tbtMs}ms · Layout: ${tr?.layoutCount ?? "—"} · Paint: ${tr?.paintCount ?? "—"}` +
        dragPart;

      await composer.composeFilmstrip({
        outPath: filmstripPath,
        title: `${scene.id} — ${scene.title}`,
        subtitle,
        samplingNote,
        frames: selected,
      });
    }

    const { firstIdx: _f, settledIdx: _s, ...publicMetrics } = metrics;
    return {
      ...publicMetrics,
      capturedFramesTotal: frames.length,
      savedFrames,
      samplingNote,
      filmstripPath: saveVisuals ? filmstripPath : null,
      framesDir: saveVisuals ? framesDir : null,
    };
  }

  // WebKit path (no CDP: rapid screenshots + in-page rAF cadence)
  const beforeBuf = await page.screenshot({ type: "jpeg", quality: 75 });
  await page.evaluate(() => window.__lookStart());

  const frames = [
    {
      base64: beforeBuf.toString("base64"),
      format: "jpeg",
      relMs: 0,
    },
  ];

  // Run action while rapidly grabbing screenshots in parallel (or immediately after for drags)
  let actionDone = false;
  let tInput = null;
  let dragLag = null;

  const isDrag =
    scene.action.kind === "dragSlider" || scene.action.kind === "dragChart";

  if (isDrag) {
    // Interleave screenshots cannot fight mouse moves on WebKit cleanly; capture right after drag start + during wait
    const t0 = performance.now();
    const res = await dispatchAction(page, null, scene.action, browserName);
    tInput = res.tInput;
    dragLag = res.dragLag;
    const deadline = performance.now() + Math.min(settleWaitMs, 420);
    while (performance.now() < deadline && frames.length < 18) {
      const b = await page.screenshot({ type: "jpeg", quality: 75 });
      frames.push({
        base64: b.toString("base64"),
        format: "jpeg",
        relMs: round(performance.now() - t0, 1),
      });
    }
  } else {
    const actionStart = performance.now();
    let actionError = null;
    const actionPromise = dispatchAction(page, null, scene.action, browserName)
      .then((res) => {
        tInput = res.tInput;
        dragLag = res.dragLag;
        actionDone = true;
      })
      .catch((err) => {
        actionError = err;
        actionDone = true;
      });
    const deadline = actionStart + settleWaitMs + 160;
    // Wait a tiny beat for tap to fire, then rapid-shoot
    await page.waitForTimeout(16);
    while ((!actionDone || performance.now() < deadline) && frames.length < 20) {
      const now = performance.now();
      const b = await page
        .screenshot({ type: "jpeg", quality: 75 })
        .catch(() => null);
      if (b) {
        frames.push({
          base64: b.toString("base64"),
          format: "jpeg",
          relMs: round(now - actionStart, 1),
        });
      } else {
        await page.waitForTimeout(20);
      }
    }
    await actionPromise;
    if (actionError) throw actionError;
  }

  const stopState = await page.evaluate(() => window.__lookStop());
  const diffs = await composer.analyzeFrameDiffs(frames);
  const metrics = computeMetrics({
    frames,
    diffs,
    longTasks: stopState.longTasks,
    layoutShifts: stopState.layoutShifts,
    rafTimes: stopState.rafTimes,
    inputPerfNow: tInput?.perfNow ?? 0,
    traceEvents: null,
    dragLag,
    captureMethod: "webkit-rapid-screenshot+raf",
    cpuRate: 1,
  });

  let samplingNote =
    "WebKit has no CDP screencast/throttling/trace; frames captured via rapid screenshots at 1x CPU";
  let savedFrames = 0;
  if (saveVisuals) {
    mkdirSync(framesDir, { recursive: true });
    const { selected, samplingNote: sn } = selectContactSheetFrames(frames, {
      firstIdx: metrics.firstIdx,
      settledIdx: metrics.settledIdx,
      maxFrames: 18,
    });
    if (sn) samplingNote = `${sn} (${samplingNote})`;
    for (let i = 0; i < selected.length; i++) {
      const fname = `frame-${String(i).padStart(3, "0")}_${Math.round(selected[i].relMs)}ms.jpg`;
      writeFileSync(
        join(framesDir, fname),
        Buffer.from(selected[i].base64, "base64"),
      );
    }
    savedFrames = selected.length;

    const subtitle =
      `webkit ${viewport.width}x${viewport.height} @ 1x CPU (no CDP) · ${metrics.motionKind} · ` +
      `1st: ${metrics.firstResponseMs ?? "—"}ms · settled: ${metrics.settledMs ?? "—"}ms · ` +
      `shots: ${metrics.framesPainted} · rAFs: ${metrics.rafCadence.count} (max rAF gap: ${metrics.rafCadence.longestGapMs ?? "—"}ms)`;

    await composer.composeFilmstrip({
      outPath: filmstripPath,
      title: `${scene.id} — ${scene.title}`,
      subtitle,
      samplingNote,
      frames: selected,
    });
  }

  const { firstIdx: _f, settledIdx: _s, ...publicMetrics } = metrics;
  return {
    ...publicMetrics,
    capturedFramesTotal: frames.length,
    savedFrames,
    samplingNote,
    filmstripPath: saveVisuals ? filmstripPath : null,
    framesDir: saveVisuals ? framesDir : null,
  };
}
