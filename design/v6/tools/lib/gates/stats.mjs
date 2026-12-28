// Pure statistics, machine load sampling, budget constants, and state
// normalization helpers for the Formline design gate runner.

import os from "node:os";

export const BUDGETS = {
  contactP95Ms: 50,
  releaseP95Ms: 80,
  localSilenceMaxMs: 100,
  zeroMissShareMin: 0.95,
  maxMissesPerRun: 1,
  maxGapRatioT: 2.1,
  longTaskMs: 50,
  sliderTolerancePx: 2,
  sliderSettleMs: 100,
  anchorDeltaPx: 1.0,
  scrollRestoreDeltaPx: 1.0,
  minTargetPx: 43.95,
  contrastTextMin: 4.5,
  contrastLargeTextMin: 3.0,
  contrastUiMin: 3.0,
};

export function round(n, digits = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return null;
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

/** Nearest-rank percentile (p in (0, 1]). */
export function nearestRank(values, p) {
  const valid = values
    .filter((v) => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!valid.length) return null;
  const idx = Math.min(
    valid.length - 1,
    Math.max(0, Math.ceil(p * valid.length) - 1),
  );
  return round(valid[idx], 1);
}

export function median(values) {
  const valid = values
    .filter((v) => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!valid.length) return null;
  const mid = Math.floor(valid.length / 2);
  const val =
    valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
  return round(val, 1);
}

export function summarizeTimings(values) {
  const valid = values
    .filter((v) => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!valid.length) {
    return { count: 0, median: null, p95: null, worst: null, min: null };
  }
  return {
    count: valid.length,
    min: round(valid[0], 1),
    median: median(valid),
    p95: nearestRank(valid, 0.95),
    worst: round(valid[valid.length - 1], 1),
  };
}

/**
 * Compute missed frame intervals per §7 step 4:
 *   sum of max(0, round(gap / T) - 1)
 */
export function analyzeRafIntervals(rafTimes, periodT, startMs = -Infinity, endMs = Infinity) {
  const T = periodT && periodT > 2 ? periodT : 16.67;
  const filtered = (rafTimes || []).filter(
    (t) => t >= startMs && t <= endMs,
  );
  const gaps = [];
  let missedIntervals = 0;
  let maxGapMs = 0;
  for (let i = 1; i < filtered.length; i++) {
    const gap = filtered[i] - filtered[i - 1];
    if (gap < 0) continue;
    gaps.push(round(gap, 2));
    if (gap > maxGapMs) maxGapMs = gap;
    missedIntervals += Math.max(0, Math.round(gap / T) - 1);
  }
  const maxGapRatioT = T > 0 ? round(maxGapMs / T, 2) : null;
  return {
    callbacks: filtered.length,
    intervalCount: gaps.length,
    missedIntervals,
    maxGapMs: round(maxGapMs, 1),
    maxGapRatioT,
    exceeded2_1T: maxGapMs > BUDGETS.maxGapRatioT * T,
  };
}

/** Measure idle refresh period T over 60 requestAnimationFrame callbacks. */
export async function measureIdlePeriod(page) {
  const res = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const times = [];
        const step = (t) => {
          times.push(t);
          if (times.length < 61) requestAnimationFrame(step);
          else resolve(times);
        };
        requestAnimationFrame(step);
      }),
  );
  const gaps = [];
  for (let i = 1; i < res.length; i++) {
    const dt = res[i] - res[i - 1];
    if (dt > 0) gaps.push(dt);
  }
  const T = median(gaps) ?? 16.67;
  return {
    callbacks: gaps.length,
    periodT: T,
    hz: T > 0 ? round(1000 / T, 1) : 60,
    minGapMs: gaps.length ? round(Math.min(...gaps), 2) : null,
    p95GapMs: nearestRank(gaps, 0.95),
    maxGapMs: gaps.length ? round(Math.max(...gaps), 2) : null,
  };
}

/** Sample host OS load so timing validity under contention is explicit. */
export function sampleMachineLoad() {
  const [load1m, load5m, load15m] = os.loadavg();
  const cpus = os.cpus();
  const cpuCount = cpus.length || 1;
  // Over 0.65 per core a timing means nothing. Timing starts below 0.36 per
  // core (4 of 11), because the measuring itself adds two or three.
  const quietThreshold = round(cpuCount * 0.65, 2);
  const startThreshold = round(cpuCount * 0.364, 1);
  return {
    timestamp: new Date().toISOString(),
    platform: `${os.platform()} ${os.release()} (${os.arch()})`,
    cpuModel: cpus[0]?.model ?? "unknown",
    cpuCount,
    totalMemGB: round(os.totalmem() / 1024 ** 3, 1),
    freeMemGB: round(os.freemem() / 1024 ** 3, 1),
    load1m: round(load1m, 2),
    load5m: round(load5m, 2),
    load15m: round(load15m, 2),
    quietThreshold,
    startThreshold,
    isQuiet: load1m <= startThreshold,
  };
}

/**
 * Makes exported logs of two builds comparable (§7 step 2). Every random id
 * becomes the order in which it first appears, every time becomes "time".
 * Nothing else is dropped, so a field that one build does not know shows up.
 */
export function normalizeExportedState(raw) {
  const ids = new Map();
  const id = (v) => {
    if (!ids.has(v)) ids.set(v, `#${ids.size + 1}`);
    return ids.get(v);
  };
  const walk = (value, key = "") => {
    if (Array.isArray(value)) return value.map((v) => walk(v, key));
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((k) => [k, walk(value[k], k)]));
    if (typeof value === "number" && value > 1e12) return "time";
    if (typeof value === "string" && key !== "exerciseId" && (key === "id" || /Ids?$/.test(key))) return id(value);
    return value;
  };
  return walk(raw?.state ?? raw);
}

/** Paths at which two normalized logs differ. */
export function differences(a, b, path = "", out = []) {
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[k], b[k], path ? `${path}.${k}` : k, out);
  } else if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 60)} → ${JSON.stringify(b)?.slice(0, 60)}`);
  return out;
}
