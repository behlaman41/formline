// Reproducible phone performance benchmark for Formline.
// Run from project root:
//   node research/performance/measure.mjs [--runs 5] [--json research/performance/baseline.json]
//
// Builds production assets into a temporary directory (never touches dist/),
// serves them with the production static handler (brotli/gzip + security headers),
// and measures first visit, SW precache, repeat launch (1m/1y/5y logs),
// interactions on 4x CPU throttled Chrome, and pure JS micro-benchmarks.

import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, relative, sep } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { build as esbuild } from "esbuild";
import { SECURITY_HEADERS } from "../../server/security.ts";
import { serveStatic } from "../../server/static.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const argv = process.argv.slice(2);
const arg = (flag, fallback) => {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const RUNS = Number(arg("--runs", "5"));
const JSON_OUT = arg("--json", "");

const PHONE = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 3,
};

// Chrome DevTools "Slow 4G" network profile: 1.6 Mbps down, 750 Kbps up, 150ms RTT
const SLOW_4G = {
  offline: false,
  latency: 150,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
  connectionType: "cellular4g",
};

const CPU_THROTTLE = 4;

const median = (values) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

function classifyExt(file) {
  const ext = extname(file).toLowerCase();
  if (ext === ".js" || ext === ".mjs") return "js";
  if (ext === ".css") return "css";
  if (ext === ".woff2" || ext === ".woff" || ext === ".ttf") return "font";
  if (ext === ".html") return "html";
  if (ext === ".png" || ext === ".svg" || ext === ".ico") return "icon";
  return "other";
}

function buildApp() {
  const outDir = mkdtempSync(join(tmpdir(), "formline-perf-"));
  const t0 = performance.now();
  execFileSync(
    process.execPath,
    [
      join(root, "node_modules/vite/bin/vite.js"),
      "build",
      "--outDir",
      outDir,
      "--emptyOutDir",
      "--logLevel",
      "warn",
    ],
    {
      cwd: root,
      env: { ...process.env, NODE_ENV: "production" },
      stdio: "inherit",
    },
  );
  return { outDir, buildMs: round(performance.now() - t0) };
}

function analyzeBuild(outDir) {
  const files = [];
  for (const entry of readdirSync(outDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const full = join(entry.parentPath, entry.name);
    const rel = relative(outDir, full).split(sep).join("/");
    if (rel.startsWith(".")) continue;
    const buf = readFileSync(full);
    const type = classifyExt(rel);
    const compressible = /\.(html|js|css|svg|webmanifest|txt|json)$/.test(rel);
    const gzip = compressible ? gzipSync(buf, { level: 9 }).length : buf.length;
    const br = compressible
      ? brotliCompressSync(buf, {
          params: {
            [constants.BROTLI_PARAM_QUALITY]: 9,
            [constants.BROTLI_PARAM_SIZE_HINT]: buf.length,
          },
        }).length
      : buf.length;
    files.push({ path: rel, type, raw: buf.length, gzip, br });
  }
  files.sort((a, b) => b.raw - a.raw);

  // Parse sw.js PRECACHE list
  const swText = readFileSync(join(outDir, "sw.js"), "utf8");
  const match = swText.match(/const PRECACHE = (\[[\s\S]*?\]);/);
  const precacheList = match ? JSON.parse(match[1]) : [];
  const fileMap = new Map(files.map((f) => [f.path, f]));
  const precacheFiles = precacheList.map(([url]) => {
    const rel =
      url === "./"
        ? "index.html"
        : decodeURIComponent(url.replace(/^\.\//, ""));
    return (
      fileMap.get(rel) ?? {
        path: rel,
        type: classifyExt(rel),
        raw: 0,
        gzip: 0,
        br: 0,
      }
    );
  });

  const sumByType = (list) => {
    const out = {};
    for (const f of list) {
      out[f.type] ??= { count: 0, raw: 0, gzip: 0, br: 0 };
      out[f.type].count += 1;
      out[f.type].raw += f.raw;
      out[f.type].gzip += f.gzip;
      out[f.type].br += f.br;
    }
    return out;
  };

  return {
    totalFiles: files.length,
    files,
    byType: sumByType(files),
    precache: {
      count: precacheFiles.length,
      raw: precacheFiles.reduce((s, f) => s + f.raw, 0),
      gzip: precacheFiles.reduce((s, f) => s + f.gzip, 0),
      br: precacheFiles.reduce((s, f) => s + f.br, 0),
      byType: sumByType(precacheFiles),
      files: precacheFiles.map((f) => ({
        path: f.path,
        type: f.type,
        raw: f.raw,
        br: f.br,
      })),
    },
  };
}

async function startStaticServer(outDir) {
  const handler = serveStatic(outDir);
  const requests = [];
  const server = createServer((req, res) => {
    for (const [k, v] of SECURITY_HEADERS) res.setHeader(k, v);
    const origEnd = res.end.bind(res);
    const url = req.url;
    res.end = (chunk, ...rest) => {
      requests.push({
        url,
        status: res.statusCode,
        encoding: res.getHeader("Content-Encoding") ?? "identity",
        contentLength: Number(
          res.getHeader("Content-Length") ??
            (chunk ? Buffer.byteLength(chunk) : 0),
        ),
        ua: req.headers["user-agent"] ?? "",
        secFetchDest: req.headers["sec-fetch-dest"] ?? "",
      });
      return origEnd(chunk, ...rest);
    };
    handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/`,
    requests,
    clearRequests: () => {
      requests.length = 0;
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function loadAppModules() {
  const result = await esbuild({
    stdin: {
      contents: `
        export * from "./src/model";
        export * from "./src/planner";
        export * from "./src/session";
        export * from "./src/progression";
        export * from "./src/storage";
        export * from "./src/app/data";
        export { applySetup } from "./src/setup/equipment";
        export { volumeOptions, volumeOption } from "./src/planning/volume";
        export { documentOf, sameJson, uploadBytes } from "./src/sync/document";
      `,
      resolveDir: root,
      loader: "ts",
    },
    platform: "node",
    bundle: true,
    write: false,
    format: "esm",
  });
  const dataUrl =
    "data:text/javascript;base64," +
    Buffer.from(result.outputFiles[0].contents).toString("base64");
  const mod = await import(dataUrl);
  return { mod, loadFresh: () => import(dataUrl + "#" + Math.random()) };
}

/** Generate realistic saved states (1 month, 1 year, 5 years) via app's own planner & session code. */
function generateStates(app) {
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
  const DAY = 24 * 3_600_000;
  const HOUR = 3_600_000;
  const T0 = Date.UTC(2021, 0, 4, 9);

  // Start a state and advance workouts deterministically.
  let state = app.fresh(plan, T0);
  let now = T0;
  const snapshots = {};
  // Mid-block, mid-week states (pass >= 2, !blockComplete) so Today renders
  // Cadence, Week, Offers, Targets (prescribe + last trend), and Start <day>.
  const targets = new Map([
    [14, "1m"],
    [206, "1y"],
    [1006, "5y"],
  ]);

  for (let w = 1; w <= 1006; w++) {
    if (state.blockComplete) {
      state = app.nextBlock(state, now);
    }
    // Accept occasional volume offers realistically
    if (w % 12 === 0) {
      for (const offer of app.volumeOffers(state)) {
        if (app.canApply(state, offer)) {
          state = app.decide(state, offer, w % 24 === 0);
        }
      }
    }
    now += (w % 4 === 0 ? 3 : 1.5) * DAY;
    state = app.start(state, now);
    const session = structuredClone(state.active);
    for (const entry of session.entries) {
      const baseKg =
        entry.target.kg ??
        (app.exercise(entry.slot.exerciseId).type === "bodyweight" ? 0 : 40);
      entry.sets = Array.from({ length: entry.target.sets }, () => ({
        kg: baseKg,
        reps: entry.target.reps,
        rir: entry.target.rir,
      }));
      const m = app.exercise(entry.slot.exerciseId).muscleGroup;
      session.feedback[m] = {
        workload: w % 5 === 0 ? "easy" : "right",
        discomfort: false,
      };
      if (w > 4) session.recovery[m] = "ready";
    }
    state = app.finish({ ...state, active: session }, now + HOUR);

    const label = targets.get(w);
    if (label) {
      if (state.blockComplete) {
        throw new Error(`Expected mid-block state for ${label} at w=${w}`);
      }
      snapshots[label] = structuredClone(state);
    }
  }
  return snapshots;
}

const OBSERVER_INIT_SCRIPT = () => {
  window.__perf = {
    fcp: null,
    lcp: null,
    longTasks: [],
  };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "first-contentful-paint")
          window.__perf.fcp = entry.startTime;
      }
    }).observe({ type: "paint", buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      if (entries.length) window.__perf.lcp = entries.at(-1).startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__perf.longTasks.push({
          start: entry.startTime,
          duration: entry.duration,
        });
      }
    }).observe({ type: "longtask", buffered: true });
  } catch {}
};

function summarizeLongTasks(tasks, since = 0) {
  const filtered = tasks.filter((t) => t.start + t.duration >= since);
  const durations = filtered.map((t) => t.duration);
  return {
    count: filtered.length,
    maxMs: durations.length ? round(Math.max(...durations)) : 0,
    tbtMs: round(durations.reduce((s, d) => s + Math.max(0, d - 50), 0)),
    totalMs: round(durations.reduce((s, d) => s + d, 0)),
  };
}

async function waitPaint(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

async function seedIndexedDB(page, state) {
  await page.evaluate(async (st) => {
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
      tx.objectStore("snapshots").put(
        {
          version: 1,
          revision: 1,
          savedAt: Date.now(),
          saveId: "perf-seed-1",
          state: st,
        },
        "current",
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, state);
}

/** Measure first visit on throttled phone profile (4x CPU + Slow 4G). */
async function measureFirstVisit(browser, server, buildInfo) {
  const runs = [];
  const rawByPath = new Map(buildInfo.files.map((f) => ["/" + f.path, f]));
  rawByPath.set("/", rawByPath.get("/index.html"));

  for (let i = 0; i < RUNS; i++) {
    server.clearRequests();
    const context = await browser.newContext({
      ...PHONE,
      serviceWorkers: "allow",
    });
    await context.addInitScript(OBSERVER_INIT_SCRIPT);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Network.emulateNetworkConditions", SLOW_4G);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_THROTTLE });

    const cdpReqs = new Map();
    cdp.on("Network.requestWillBeSent", (e) => {
      cdpReqs.set(e.requestId, {
        url: e.request.url,
        type: e.type ?? "Other",
        encoded: 0,
      });
    });
    cdp.on("Network.responseReceived", (e) => {
      const r = cdpReqs.get(e.requestId);
      if (r) {
        r.type = e.type ?? r.type;
        r.fromServiceWorker = e.response.fromServiceWorker;
        r.mimeType = e.response.mimeType;
        r.encoding =
          e.response.headers["content-encoding"] ??
          e.response.headers["Content-Encoding"] ??
          "identity";
      }
    });
    cdp.on("Network.loadingFinished", (e) => {
      const r = cdpReqs.get(e.requestId);
      if (r) r.encoded = e.encodedDataLength;
    });

    const t0 = performance.now();
    await page.goto(server.url, { waitUntil: "domcontentloaded" });
    // Setup welcome screen usable: level 1 heading + Continue button visible
    await page
      .getByRole("button", { name: "Continue" })
      .waitFor({ state: "visible" });
    await waitPaint(page);
    const usableMs = performance.now() - t0;

    // Snapshot page-level network transfers before waiting for SW precache
    const pageNetByType = {};
    let pageReqCount = 0;
    let pageCompressed = 0;
    let pageRaw = 0;
    for (const r of cdpReqs.values()) {
      if (!r.url.startsWith(server.url)) continue;
      const pathname = new URL(r.url).pathname;
      if (pathname === "/sw.js") continue;
      const meta = rawByPath.get(pathname);
      const t = meta ? meta.type : classifyExt(pathname);
      const raw = meta ? meta.raw : 0;
      pageNetByType[t] ??= { count: 0, compressed: 0, raw: 0 };
      pageNetByType[t].count += 1;
      pageNetByType[t].compressed += r.encoded;
      pageNetByType[t].raw += raw;
      pageReqCount += 1;
      pageCompressed += r.encoded;
      pageRaw += raw;
    }

    const perf = await page.evaluate(() => window.__perf);
    const lt = summarizeLongTasks(perf.longTasks);

    // Wait for SW precache to finish (at full network? No, under Slow 4G so we see real phone SW install time)
    const swStart = performance.now();
    await page.evaluate(() => navigator.serviceWorker.ready);
    const swReadyMs = performance.now() - t0;
    const swAfterUsableMs = performance.now() - swStart;

    const serverReqs = [...server.requests];
    const swReqs = serverReqs.filter((r) => r.url !== "/sw.js");

    runs.push({
      fcpMs: round(perf.fcp ?? 0),
      usableMs: round(usableMs),
      swReadyMs: round(swReadyMs),
      swAfterUsableMs: round(swAfterUsableMs),
      longTasks: lt,
      pageRequests: pageReqCount,
      pageCompressedBytes: pageCompressed,
      pageRawBytes: pageRaw,
      pageByType: pageNetByType,
      totalServerRequests: serverReqs.length,
      totalServerBytes: serverReqs.reduce((s, r) => s + r.contentLength, 0),
    });

    await context.close();
  }

  // Median summary
  const sample = runs[Math.floor(runs.length / 2)];
  return {
    runs: RUNS,
    fcpMs: round(median(runs.map((r) => r.fcpMs))),
    usableMs: round(median(runs.map((r) => r.usableMs))),
    swReadyMs: round(median(runs.map((r) => r.swReadyMs))),
    longTaskCount: round(median(runs.map((r) => r.longTasks.count))),
    maxLongTaskMs: round(median(runs.map((r) => r.longTasks.maxMs))),
    tbtMs: round(median(runs.map((r) => r.longTasks.tbtMs))),
    pageRequests: round(median(runs.map((r) => r.pageRequests))),
    pageCompressedBytes: Math.round(
      median(runs.map((r) => r.pageCompressedBytes)),
    ),
    pageRawBytes: Math.round(median(runs.map((r) => r.pageRawBytes))),
    pageByType: sample.pageByType,
    totalServerRequests: round(median(runs.map((r) => r.totalServerRequests))),
    totalServerBytes: Math.round(median(runs.map((r) => r.totalServerBytes))),
    allRuns: runs.map((r) => ({
      fcpMs: r.fcpMs,
      usableMs: r.usableMs,
      tbtMs: r.longTasks.tbtMs,
    })),
  };
}

/** Measure repeat launch from SW cache for a given seeded state. */
async function measureRepeatLaunch(browser, server, state, label) {
  // Warm up one context with SW active + IDB seeded, then reload RUNS times with offline SW cache
  const context = await browser.newContext({
    ...PHONE,
    serviceWorkers: "allow",
  });
  await context.addInitScript(OBSERVER_INIT_SCRIPT);
  const setupPage = await context.newPage();
  await setupPage.goto(server.url);
  await setupPage.evaluate(() => navigator.serviceWorker.ready);
  await seedIndexedDB(setupPage, state);
  // Ensure SW controls the page
  await setupPage.reload();
  await setupPage
    .getByRole("button", { name: /^Start / })
    .waitFor({ state: "visible" });
  await setupPage.close();

  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    server.clearRequests();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_THROTTLE });
    // Offline mode forces 100% service worker cache serving, zero network latency
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    const t0 = performance.now();
    await page.goto(server.url, { waitUntil: "domcontentloaded" });
    await page
      .getByRole("button", { name: /^Start / })
      .waitFor({ state: "visible" });
    await waitPaint(page);
    const usableMs = performance.now() - t0;

    const perf = await page.evaluate(() => window.__perf);
    const lt = summarizeLongTasks(perf.longTasks);
    // Measure raw IDB read time on 4x CPU
    const idbReadMs = await page.evaluate(async () => {
      const t = performance.now();
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("formline", 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("snapshots", "readonly");
        const r = tx.objectStore("snapshots").get("current");
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      db.close();
      return performance.now() - t;
    });

    runs.push({
      fcpMs: round(perf.fcp ?? 0),
      usableMs: round(usableMs),
      idbReadMs: round(idbReadMs),
      longTasks: lt,
      serverHits: server.requests.length,
    });
    await page.close();
  }

  await context.close();
  return {
    label,
    workouts: state.history.length,
    stateJsonBytes: Buffer.byteLength(JSON.stringify(state)),
    usableMs: round(median(runs.map((r) => r.usableMs))),
    fcpMs: round(median(runs.map((r) => r.fcpMs))),
    idbReadMs: round(median(runs.map((r) => r.idbReadMs))),
    longTaskCount: round(median(runs.map((r) => r.longTasks.count))),
    maxLongTaskMs: round(median(runs.map((r) => r.longTasks.maxMs))),
    tbtMs: round(median(runs.map((r) => r.longTasks.tbtMs))),
    serverHits: Math.max(...runs.map((r) => r.serverHits)),
    allRuns: runs.map((r) => ({
      usableMs: r.usableMs,
      idbReadMs: r.idbReadMs,
      tbtMs: r.longTasks.tbtMs,
    })),
  };
}

/** Measure user interactions on 4x CPU throttled phone for a given state (1y or 5y). */
async function measureInteractions(browser, server, state, label) {
  const results = {
    tabTodayToHistory: [],
    historyToExercises: [],
    exercisesToTrend: [],
    tabToPlan: [],
    openPlanEditor: [],
    tabToSettings: [],
    tabToToday: [],
    openSwapSheet: [],
    startWorkout: [],
    logSetPaint: [],
    logSetSaved: [],
  };

  for (let i = 0; i < RUNS; i++) {
    const context = await browser.newContext({
      ...PHONE,
      serviceWorkers: "allow",
    });
    await context.addInitScript(OBSERVER_INIT_SCRIPT);
    const page = await context.newPage();
    await page.goto(server.url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await seedIndexedDB(page, state);
    await page.reload();
    await page
      .getByRole("button", { name: /^Start / })
      .waitFor({ state: "visible" });

    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_THROTTLE });

    const measureStep = async (fn) => {
      const startPerf = await page.evaluate(() => {
        window.__perf.longTasks.length = 0;
        return performance.now();
      });
      const t0 = performance.now();
      await fn();
      await waitPaint(page);
      const ms = performance.now() - t0;
      const tasks = await page.evaluate(() => window.__perf.longTasks);
      const lt = summarizeLongTasks(tasks, startPerf);
      return { ms: round(ms), ...lt };
    };

    const nav = page.getByRole("navigation", { name: "Main" });

    // 1. Today -> History (Workouts)
    results.tabTodayToHistory.push(
      await measureStep(async () => {
        await nav.getByRole("link", { name: "History" }).click();
        await page
          .getByRole("heading", { level: 1, name: "History" })
          .waitFor({ state: "visible" });
      }),
    );

    // 2. History -> Exercises tab
    results.historyToExercises.push(
      await measureStep(async () => {
        await page
          .getByRole("navigation", { name: "History view" })
          .getByRole("link", { name: "Exercises" })
          .click();
        await page
          .getByRole("heading", { level: 2, name: "Most recent first" })
          .waitFor({ state: "visible" });
      }),
    );

    // 3. Exercises -> Open first Exercise Trend
    results.exercisesToTrend.push(
      await measureStep(async () => {
        await page.locator(".fl-list .fl-row").first().click();
        await page.locator(".fl-chart").waitFor({ state: "visible" });
      }),
    );

    // 4. -> Plan tab
    results.tabToPlan.push(
      await measureStep(async () => {
        await nav.getByRole("link", { name: "Plan" }).click();
        await page
          .getByRole("button", { name: "Edit plan and goals" })
          .waitFor({ state: "visible" });
      }),
    );

    // 5. Open Plan Editor
    results.openPlanEditor.push(
      await measureStep(async () => {
        await page.getByRole("button", { name: "Edit plan and goals" }).click();
        await page
          .getByRole("button", { name: "Save changes" })
          .waitFor({ state: "visible" });
      }),
    );
    await page.getByRole("button", { name: "Cancel" }).click();
    await page
      .getByRole("button", { name: "Edit plan and goals" })
      .waitFor({ state: "visible" });

    // 6. -> Settings tab
    results.tabToSettings.push(
      await measureStep(async () => {
        await nav.getByRole("link", { name: "Settings" }).click();
        await page
          .getByRole("heading", { level: 1, name: "Settings" })
          .waitFor({ state: "visible" });
      }),
    );

    // 7. -> Today tab
    results.tabToToday.push(
      await measureStep(async () => {
        await nav.getByRole("link", { name: "Today" }).click();
        await page
          .getByRole("button", { name: /^Start / })
          .waitFor({ state: "visible" });
      }),
    );

    // 8. Open Swap sheet (expand first exercise on Today -> click Swap exercise)
    await page.locator("details.fl-target > summary").first().click();
    await page
      .locator("details.fl-target .fl-swap")
      .first()
      .waitFor({ state: "visible" });
    results.openSwapSheet.push(
      await measureStep(async () => {
        await page.locator("details.fl-target .fl-swap").first().click();
        await page.getByRole("dialog").waitFor({ state: "visible" });
      }),
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close" })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });

    // 9. Start workout
    results.startWorkout.push(
      await measureStep(async () => {
        await page.getByRole("button", { name: /^Start / }).click();
        await page
          .getByRole("button", { name: "Log set 1" })
          .waitFor({ state: "visible" });
      }),
    );
    // Wait for start-workout save to finish before measuring set log!
    await page.waitForFunction(() =>
      dispatchEvent(new Event("beforeunload", { cancelable: true })),
    );

    // 10. Log a set: measure BOTH tap -> UI painted AND tap -> saved in IndexedDB
    const startPerf = await page.evaluate(() => {
      window.__perf.longTasks.length = 0;
      return performance.now();
    });
    const tLog = performance.now();
    await page.getByRole("button", { name: "Log set 1" }).click();
    await page
      .getByRole("list", { name: "Working sets" })
      .getByRole("button", { name: /^Set 1, logged/ })
      .waitFor({ state: "visible" });
    await waitPaint(page);
    const paintMs = performance.now() - tLog;
    const paintTasks = await page.evaluate(() => [...window.__perf.longTasks]);
    await page.waitForFunction(() =>
      dispatchEvent(new Event("beforeunload", { cancelable: true })),
    );
    const savedMs = performance.now() - tLog;
    const savedTasks = await page.evaluate(() => [...window.__perf.longTasks]);

    results.logSetPaint.push({
      ms: round(paintMs),
      ...summarizeLongTasks(paintTasks, startPerf),
    });
    results.logSetSaved.push({
      ms: round(savedMs),
      ...summarizeLongTasks(savedTasks, startPerf),
    });

    await context.close();
  }

  const summary = {};
  for (const [k, list] of Object.entries(results)) {
    summary[k] = {
      ms: round(median(list.map((x) => x.ms))),
      longTaskCount: round(median(list.map((x) => x.count))),
      maxLongTaskMs: round(median(list.map((x) => x.maxMs))),
      tbtMs: round(median(list.map((x) => x.tbtMs))),
    };
  }
  return { label, workouts: state.history.length, metrics: summary };
}

/** Measure Setup plan generation flow in UI on 4x CPU throttled phone. */
async function measureSetupUI(browser, server) {
  const step3Runs = [];
  const buildPlanRuns = [];

  for (let i = 0; i < RUNS; i++) {
    const context = await browser.newContext({
      ...PHONE,
      serviceWorkers: "allow",
    });
    await context.addInitScript(OBSERVER_INIT_SCRIPT);
    const page = await context.newPage();
    await page.goto(server.url);
    await page
      .getByRole("button", { name: "Continue" })
      .waitFor({ state: "visible" });

    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_THROTTLE });

    // Step 0 (Goal) -> Step 1 (Priorities)
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("heading", { level: 1 }).waitFor({ state: "visible" });
    // Step 1 -> Step 2 (Plan your time)
    await page.getByRole("button", { name: "Continue" }).click();
    await page
      .getByRole("heading", { level: 1, name: "Plan your time" })
      .waitFor({ state: "visible" });

    // Step 2 -> Step 3 (Equipment and effort — triggers VolumePicker -> volumeOptions!)
    // Actually let's check which step renders VolumePicker (step 2 or 3)
    const start1 = await page.evaluate(() => {
      window.__perf.longTasks.length = 0;
      return performance.now();
    });
    const t1 = performance.now();
    await page.getByRole("button", { name: "Continue" }).click();
    await page
      .getByRole("button", { name: "Build my plan" })
      .waitFor({ state: "visible" });
    await waitPaint(page);
    const ms1 = performance.now() - t1;
    const tasks1 = await page.evaluate(() => [...window.__perf.longTasks]);
    step3Runs.push({ ms: round(ms1), ...summarizeLongTasks(tasks1, start1) });

    // Build my plan -> PlanEditor
    const start2 = await page.evaluate(() => {
      window.__perf.longTasks.length = 0;
      return performance.now();
    });
    const t2 = performance.now();
    await page.getByRole("button", { name: "Build my plan" }).click();
    await page
      .getByRole("button", { name: "Accept plan" })
      .waitFor({ state: "visible" });
    await waitPaint(page);
    const ms2 = performance.now() - t2;
    const tasks2 = await page.evaluate(() => [...window.__perf.longTasks]);
    buildPlanRuns.push({
      ms: round(ms2),
      ...summarizeLongTasks(tasks2, start2),
    });

    await context.close();
  }

  return {
    openFinalStep: {
      ms: round(median(step3Runs.map((x) => x.ms))),
      maxLongTaskMs: round(median(step3Runs.map((x) => x.maxMs))),
      tbtMs: round(median(step3Runs.map((x) => x.tbtMs))),
    },
    buildPlan: {
      ms: round(median(buildPlanRuns.map((x) => x.ms))),
      maxLongTaskMs: round(median(buildPlanRuns.map((x) => x.maxMs))),
      tbtMs: round(median(buildPlanRuns.map((x) => x.tbtMs))),
    },
  };
}

/** Pure JS & storage micro-benchmarks (Node, unthrottled). */
async function measureMicroBenchmarks(app, loadFresh, states) {
  const bench = (fn, iters = 7) => {
    fn(); // warmup
    const times = [];
    for (let i = 0; i < iters; i++) {
      const t0 = performance.now();
      fn();
      times.push(performance.now() - t0);
    }
    return round(median(times), 2);
  };

  // Cold (uncached) planner benchmarks — fresh module instance each run so
  // module-level LRU caches do not hide cold cost.
  const benchCold = async (makeProfile, runFn, iters = 5) => {
    const times = [];
    for (let i = 0; i < iters; i++) {
      const fresh = await loadFresh();
      const p = makeProfile(fresh);
      const t0 = performance.now();
      runFn(fresh, p);
      times.push(performance.now() - t0);
    }
    return round(median(times), 2);
  };

  const makeBalanced4 = (m) =>
    m.applySetup(
      {
        ...m.defaultProfile(),
        goal: "balanced",
        days: 4,
        minutes: 60,
        experience: "intermediate",
        volume: "standard",
      },
      {},
    );
  const makeSpec6SchedFlex = (m) => {
    const p = m.applySetup(
      {
        ...m.defaultProfile(),
        goal: "specialize",
        splitStyle: "flexible",
        days: 6,
        minutes: 45,
        experience: "advanced",
        schedule: [
          { weekday: 0, minutes: 45 },
          { weekday: 1, minutes: 60 },
          { weekday: 2, minutes: 45 },
          { weekday: 3, minutes: 60 },
          { weekday: 4, minutes: 45 },
          { weekday: 5, minutes: 75 },
        ],
      },
      {},
    );
    p.priorities.chest = "emphasize";
    p.priorities.side_delts = "emphasize";
    p.priorities.biceps = "emphasize";
    return p;
  };
  const makeSpec6SchedFocused = (m) => {
    const p = m.applySetup(
      {
        ...m.defaultProfile(),
        goal: "specialize",
        splitStyle: "focused",
        days: 6,
        minutes: 45,
        experience: "advanced",
        schedule: [
          { weekday: 0, minutes: 45 },
          { weekday: 1, minutes: 60 },
          { weekday: 2, minutes: 45 },
          { weekday: 3, minutes: 60 },
          { weekday: 4, minutes: 45 },
          { weekday: 5, minutes: 75 },
        ],
      },
      {},
    );
    p.priorities.chest = "emphasize";
    p.priorities.side_delts = "emphasize";
    p.priorities.biceps = "emphasize";
    return p;
  };
  const makeBalanced4Sched = (m) =>
    m.applySetup(
      {
        ...m.defaultProfile(),
        goal: "balanced",
        days: 4,
        minutes: 60,
        experience: "intermediate",
        schedule: [
          { weekday: 0, minutes: 45 },
          { weekday: 2, minutes: 60 },
          { weekday: 4, minutes: 45 },
          { weekday: 5, minutes: 75 },
        ],
      },
      {},
    );

  const planner = {
    generatePlan_balanced4_cold: await benchCold(makeBalanced4, (m, p) =>
      m.generatePlan(p),
    ),
    generatePlan_spec6SchedFlex_cold: await benchCold(
      makeSpec6SchedFlex,
      (m, p) => m.generatePlan(p),
    ),
    volumeOptions_balanced4_cold: await benchCold(makeBalanced4, (m, p) =>
      m.volumeOptions(p),
    ),
    volumeOptions_balanced4Sched_cold: await benchCold(
      makeBalanced4Sched,
      (m, p) => m.volumeOptions(p),
    ),
    volumeOptions_spec6SchedFocused_cold: await benchCold(
      makeSpec6SchedFocused,
      (m, p) => m.volumeOptions(p),
    ),
    volumeOptions_spec6SchedFlex_cold: await benchCold(
      makeSpec6SchedFlex,
      (m, p) => m.volumeOptions(p),
    ),
  };

  // Storage loadState / saveState via fake-indexeddb
  await import("fake-indexeddb/auto");
  const deleteDb = () =>
    new Promise((resolve) => {
      const req = indexedDB.deleteDatabase("formline");
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });

  const derived = {};
  for (const [label, st] of Object.entries(states)) {
    const day = st.plan.days[0];
    const exIds = [
      ...new Set(
        st.history.flatMap((s) => s.entries.map((e) => e.slot.exerciseId)),
      ),
    ];
    const firstId = exIds[0];
    const pts = app.trend(st.history, firstId);
    const doc = app.documentOf(st);
    const docCopy = structuredClone(doc);

    // Fresh storage module instance per state size
    await deleteDb();
    const storeMod = await loadFresh();
    await storeMod.loadState();
    await storeMod.saveState(st);
    const loadTimes = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      await storeMod.loadState();
      loadTimes.push(performance.now() - t0);
    }
    const saveTimes = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      await storeMod.saveState(st);
      saveTimes.push(performance.now() - t0);
    }

    // Also benchmark reviewVolume when muscles actually qualify for offers
    // (answers "early" / "easy" in the current block, including the stored
    // feedback[m].recovery that finish() copies onto earlier sessions), alongside
    // the early-exit "ready" state above.
    const qualifying = structuredClone(st);
    for (const s of qualifying.history) {
      if (s.blockId !== qualifying.blockId) continue;
      for (const [m, fb] of Object.entries(s.feedback)) {
        if (!fb) continue;
        s.feedback[m] = {
          ...fb,
          workload: "easy",
          discomfort: false,
          ...(fb.recovery !== undefined ? { recovery: "early" } : {}),
        };
      }
      for (const m of Object.keys(s.recovery)) {
        s.recovery[m] = "early";
      }
    }
    const qualifyingOffers = app.reviewVolume(qualifying).offers.length;

    derived[label] = {
      workouts: st.history.length,
      jsonBytes: Buffer.byteLength(JSON.stringify(st)),
      loadStateMs: round(median(loadTimes), 2),
      saveStateMs: round(median(saveTimes), 2),
      structuredCloneMs: bench(() => structuredClone(st)),
      exportDataMs: bench(() => app.exportData(st)),
      importDataMs: bench(() => app.importData(app.exportData(st)), 5),
      syncDocumentOfMs: bench(() => app.documentOf(st)),
      syncSameJsonMs: bench(() => app.sameJson(doc, docCopy)),
      syncUploadBytesMs: bench(() => app.uploadBytes(doc)),
      prescribeDayMs: bench(() => {
        for (const slot of day.slots) app.prescribe(slot, st);
      }),
      reviewVolumeMs: bench(() => app.reviewVolume(st)),
      reviewVolumeQualifyingMs: bench(() => app.reviewVolume(qualifying)),
      reviewVolumeQualifyingOffers: qualifyingOffers,
      allExercisesTrendMs: bench(() => {
        for (const id of exIds) {
          const p = app.trend(st.history, id);
          app.comparisonRuns(p, id);
        }
      }),
      singleTrendMs: bench(() => app.trend(st.history, firstId)),
      singleComparisonRunsMs: bench(() => app.comparisonRuns(pts, firstId)),
      usualMinutesAllDaysMs: bench(() => {
        for (const d of st.plan.days) app.usualMinutes(d, st.history);
      }),
    };
  }

  return { planner, derived };
}

async function main() {
  console.log(`Building production app (runs=${RUNS})...`);
  const { outDir, buildMs } = buildApp();
  let server;
  let browser;
  try {
    const buildInfo = analyzeBuild(outDir);
    console.log(
      `Build done in ${buildMs}ms: ${buildInfo.totalFiles} files, precache ${buildInfo.precache.count} files (${round(buildInfo.precache.raw / 1024)} KB raw, ${round(buildInfo.precache.br / 1024)} KB br)`,
    );

    console.log(
      "Loading app modules & generating synthetic 1m/1y/5y states...",
    );
    const { mod: app, loadFresh } = await loadAppModules();
    const states = generateStates(app);
    console.log(
      "States:",
      Object.entries(states)
        .map(
          ([k, s]) =>
            `${k}=${s.history.length} workouts (${round(Buffer.byteLength(JSON.stringify(s)) / 1024)} KB)`,
        )
        .join(", "),
    );

    console.log("Running pure JS micro-benchmarks...");
    const micro = await measureMicroBenchmarks(app, loadFresh, states);

    server = await startStaticServer(outDir);
    browser = await chromium.launch({ channel: "chrome" });

    console.log("Measuring First Visit (4x CPU, Slow 4G)...");
    const firstVisit = await measureFirstVisit(browser, server, buildInfo);

    console.log(
      "Measuring Repeat Launch from SW cache (1m, 1y, 5y, 4x CPU)...",
    );
    const repeatLaunch = {
      "1m": await measureRepeatLaunch(browser, server, states["1m"], "1m"),
      "1y": await measureRepeatLaunch(browser, server, states["1y"], "1y"),
      "5y": await measureRepeatLaunch(browser, server, states["5y"], "5y"),
    };

    console.log("Measuring Interactions (1y, 5y, 4x CPU)...");
    const interactions = {
      "1y": await measureInteractions(browser, server, states["1y"], "1y"),
      "5y": await measureInteractions(browser, server, states["5y"], "5y"),
    };

    console.log("Measuring Setup UI flow (4x CPU)...");
    const setupUI = await measureSetupUI(browser, server);

    const report = {
      timestamp: new Date().toISOString(),
      config: {
        runs: RUNS,
        cpuThrottle: CPU_THROTTLE,
        network: "Slow 4G (1.6Mbps/750Kbps/150ms)",
      },
      build: buildInfo,
      firstVisit,
      repeatLaunch,
      interactions,
      setupUI,
      micro,
    };

    if (JSON_OUT) {
      writeFileSync(join(root, JSON_OUT), JSON.stringify(report, null, 2));
      console.log(`Saved JSON to ${JSON_OUT}`);
    }

    // Print concise human-readable summary
    console.log("\n=== BUILD & PRECACHE ===");
    console.table(
      Object.entries(buildInfo.precache.byType).map(([type, v]) => ({
        type,
        count: v.count,
        rawKB: round(v.raw / 1024),
        brKB: round(v.br / 1024),
        gzipKB: round(v.gzip / 1024),
      })),
    );
    console.log("\n=== FIRST VISIT (4x CPU, Slow 4G) ===");
    console.log({
      fcpMs: firstVisit.fcpMs,
      usableMs: firstVisit.usableMs,
      swReadyMs: firstVisit.swReadyMs,
      pageRequests: firstVisit.pageRequests,
      pageCompressedKB: round(firstVisit.pageCompressedBytes / 1024),
      pageRawKB: round(firstVisit.pageRawBytes / 1024),
      totalServerRequests: firstVisit.totalServerRequests,
      totalServerKB: round(firstVisit.totalServerBytes / 1024),
      longTaskCount: firstVisit.longTaskCount,
      maxLongTaskMs: firstVisit.maxLongTaskMs,
      tbtMs: firstVisit.tbtMs,
    });
    console.log("\n=== REPEAT LAUNCH FROM SW CACHE (4x CPU) ===");
    console.table(
      Object.values(repeatLaunch).map((r) => ({
        label: r.label,
        workouts: r.workouts,
        stateKB: round(r.stateJsonBytes / 1024),
        fcpMs: r.fcpMs,
        usableMs: r.usableMs,
        idbReadMs: r.idbReadMs,
        longTasks: r.longTaskCount,
        maxLTMs: r.maxLongTaskMs,
        tbtMs: r.tbtMs,
      })),
    );
    console.log("\n=== INTERACTIONS (4x CPU) ===");
    for (const [k, v] of Object.entries(interactions)) {
      console.log(`-- ${k} (${v.workouts} workouts) --`);
      console.table(v.metrics);
    }
    console.log("\n=== SETUP UI (4x CPU) ===");
    console.table(setupUI);
    console.log("\n=== MICRO-BENCHMARKS (Node, unthrottled) ===");
    console.log("Planner:", micro.planner);
    console.table(micro.derived);
  } finally {
    await browser?.close();
    await server?.close();
    rmSync(outDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
