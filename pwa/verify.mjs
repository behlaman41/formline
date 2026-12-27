// Checks the production build in Chrome: install, offline use, updates and
// storage. Run: npm run test:pwa
//
// A small stand-in replaces src/main.tsx, so this covers index.html, public,
// the build config, the worker, register.ts and storage.ts independently of
// the interface.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "formline-pwa-"));
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

const standIn = (version) => `
  import "@fontsource-variable/manrope";
  import { register } from "/src/register.ts";
  import { muscles, equipment } from "/src/model.ts";
  import { defaultProfile, generatePlan } from "/src/planner.ts";
  import * as storage from "/src/storage.ts";
  const profile = { ...defaultProfile(), equipment, days: 3, minutes: 60,
    priorities: Object.fromEntries(muscles.map((m) => [m, "grow"])) };
  const plan = generatePlan(profile);
  Object.assign(window, { storage, version: ${version}, updateReady: false,
    lazy: () => import("virtual:lazy"),
    sample: { version: 1, plan, baseline: plan, blockId: "one", pass: 1,
      buildingPasses: 4, skipDeload: false, blockComplete: false,
      nextDayId: plan.days[0].id, doneDayIds: [], active: null, history: [],
      resolved: [] } });
  addEventListener("formline:update-ready", () => (window.updateReady = true));
  document.getElementById("root").innerHTML =
    '<p style="font-family: Manrope Variable">Version ${version}</p>';
  register();
`;

async function buildVersion(version) {
  const outDir = join(temp, String(version));
  const modules = {
    "virtual:main": standIn(version),
    "virtual:lazy": `export const lazy = "lazy ${version}"`,
  };
  await build({
    root,
    logLevel: "warn",
    build: { outDir, emptyOutDir: true },
    plugins: [
      {
        name: "stand-in",
        enforce: "pre",
        resolveId: (id) =>
          id === "/src/main.tsx"
            ? "virtual:main"
            : id in modules
              ? id
              : undefined,
        load: (id) => modules[id],
      },
    ],
  });
  return outDir;
}

/** The build served from each folder. Every folder is a separate copy. */
const folders = {};
let server;
let port = 0;
async function online() {
  server = createServer((request, response) => {
    let path = decodeURIComponent(new URL(request.url, "http://x").pathname);
    const [, folder] = path.split("/");
    if (path.endsWith("/")) path += "index.html";
    try {
      const body = readFileSync(
        join(folders[folder], path.slice(folder.length + 1)),
      );
      response.setHeader("content-type", types[extname(path)] ?? "text/plain");
      response.setHeader("vary", "Origin");
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  port = server.address().port;
}
/** Stops the server, so nothing can be reached by any route. */
async function offline() {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

/** Downloads the version now served and waits for the app to be told. */
async function update(page) {
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration()).update();
  });
  await page.waitForFunction(() => window.updateReady, null, {
    timeout: 10_000,
  });
}

/** One update in a new profile, reloading `delay` ms after it is ready. */
async function handOff(origin, folder, builds, delay) {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  folders[folder] = builds[0];
  const page = await context.newPage();
  await page.goto(`${origin}${folder}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  folders[folder] = builds[1];
  await update(page);
  await page.waitForTimeout(delay);
  await page.reload();
  assert.equal(await page.evaluate(() => window.version), 2);
  await context.close();
}

const pass = (message) => console.log("  ✓ " + message);
let browser;
try {
  const [one, two, broken] = await Promise.all([1, 2, 3].map(buildVersion));
  folders.app = folders.app2 = one;
  await online();
  const origin = `http://127.0.0.1:${port}/`;
  const url = origin + "app/";
  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const errors = [];
  const outside = [];
  context.on("weberror", (error) => errors.push(error.error().message));
  context.on("request", (request) => {
    if (
      !/^(data|blob):/.test(request.url()) &&
      !request.url().startsWith(origin)
    )
      outside.push(request.url());
  });
  const version = (page) => page.evaluate(() => window.version);

  let page = await context.newPage();
  await page.goto(url);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send(
    "Page.getInstallabilityErrors",
  );
  assert.deepEqual(
    installabilityErrors
      .map((error) => error.errorId)
      .filter((id) => id !== "in-incognito"),
    [],
  );
  const manifest = await cdp.send("Page.getAppManifest");
  assert.deepEqual(manifest.errors, []);
  pass("meets Chrome's install requirements from a subfolder");

  await page.evaluate(() => window.storage.saveState(window.sample));
  await page.close();
  await offline();
  page = await context.newPage();
  await page.goto(url);
  assert.equal(await version(page), 1);
  assert.equal(
    (await page.evaluate(async () => (await window.lazy()).lazy)).toString(),
    "lazy 1",
  );
  const font = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some((face) => face.status === "loaded");
  });
  assert.ok(font, "font should load offline");
  for (const asset of [
    "manifest.webmanifest",
    "icons/icon.svg",
    "icons/icon-192.png",
    "icons/icon-512.png",
    "icons/icon-maskable-512.png",
    "icons/apple-touch-icon.png",
  ])
    assert.ok(
      await page.evaluate(async (path) => (await fetch(path)).ok, asset),
      asset,
    );
  assert.ok(
    await page.evaluate(async () => {
      const { storage, sample } = window;
      const saved = await storage.loadState();
      const same = JSON.stringify(saved) === JSON.stringify(sample);
      const restored = storage.importData(storage.exportData(saved));
      return same && JSON.stringify(restored) === JSON.stringify(sample);
    }),
  );
  pass("after one load, opens with the server off: code, fonts, icons, data");

  await online();
  const neighbour = await context.newPage();
  await neighbour.goto(origin + "app2/");
  await neighbour.evaluate(() => navigator.serviceWorker.ready);
  const cacheNames = (folder) =>
    page.evaluate(
      async (scope) =>
        (await caches.keys()).filter((name) => name.includes(` ${scope} `)),
      origin + folder,
    );
  const theirs = await cacheNames("app2/");
  assert.ok(theirs.length);

  folders.app = two;
  await update(page);
  // Nothing here waits: the reload itself must bring the new version, whether
  // or not the browser has activated the new worker.
  const other = await context.newPage();
  await other.goto(url);
  assert.equal(await version(other), 1);
  await page.reload();
  assert.equal(await version(page), 1);
  await other.close();
  pass("an update waits while a second window is open");

  await offline();
  await page.reload();
  assert.equal(await version(page), 2);
  assert.equal(
    await page.evaluate(async () => (await window.lazy()).lazy),
    "lazy 2",
  );
  assert.ok(await page.evaluate(() => window.storage.loadState()));
  assert.equal(await version(neighbour), 1);
  pass("the next reload opens it, offline and with data intact");

  await page.close();
  page = await context.newPage();
  await page.goto(url);
  assert.equal(await version(page), 2);
  // With no windows left, the browser activates the new worker, which cleans up.
  await page.waitForFunction(
    async (scope) =>
      (await caches.keys()).filter((name) => name.includes(` ${scope} `))
        .length === 2,
    url,
    { timeout: 10_000 },
  );
  assert.deepEqual(await cacheNames("app2/"), theirs);
  await neighbour.reload();
  assert.equal(await version(neighbour), 1);
  await neighbour.close();
  pass("old files are removed without touching a copy in another folder");

  // The stall this guards against was intermittent, so repeat the handoff.
  await online();
  const handoffs = 24;
  let started = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (started < handoffs) {
        const n = started++;
        const delay = [0, 50, 150, 400][n % 4];
        await handOff(origin, `handoff${n}`, [one, two], delay);
      }
    }),
  );
  pass(`${handoffs} further updates each opened on the first reload`);

  // A deployment where one file does not match the rest.
  await page.evaluate(() => (window.updateReady = false));
  const sw = readFileSync(join(broken, "sw.js"), "utf8");
  const asset = sw.match(/\.\/(assets\/[^"]+\.js)/)[1];
  appendFileSync(join(broken, asset), "\n// changed");
  folders.app = broken;
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration.update().catch(() => {});
    const worker = registration.installing;
    if (worker)
      await new Promise((resolve) => {
        const check = () => worker.state === "redundant" && resolve();
        worker.addEventListener("statechange", check);
        check();
      });
  });
  // Coming back into view compares what is stored, and finds nothing either.
  await page.evaluate(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 500));
  });
  assert.equal(await page.evaluate(() => window.updateReady), false);
  await offline();
  await page.reload();
  assert.equal(await version(page), 2);
  assert.equal((await cacheNames("app/")).length, 2);
  pass(
    "a half-deployed update is rejected, is not offered, and the working version stays",
  );

  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  pass("no page errors and no requests outside the app");
} finally {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  rmSync(temp, { recursive: true, force: true });
}
