#!/usr/bin/env node
// Visual and motion measurement harness for Formline UI rounds.
//
// Usage:
//   node design/v6/tools/look.mjs --app <folder> --label <name>
//     [--only <pattern>] [--browser chrome|webkit|both]
//     [--sizes 390x844,320x568] [--cpu 4] [--theme auto|light|dark|both]
//     [--out <dir>] [--no-1x] [--skip-stills] [--skip-motion] [--resume]

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import {
  buildApp,
  DEFAULT_LOOK_ROOT,
  importFromApp,
  loadAppModules,
  REPO_ROOT,
} from "./lib/build.mjs";
import {
  captureMotion,
  captureStill,
  LOOK_INIT_SCRIPT,
  runSetupSteps,
} from "./lib/capture.mjs";
import { ImageComposer } from "./lib/compose.mjs";
import { buildFixtures, seedPage } from "./lib/fixtures.mjs";
import { writeReports } from "./lib/report.mjs";
import { startServer } from "./lib/server.mjs";
import { buildMotionScenes, buildStillScenes } from "./scenes.mjs";

function parseArgs(argv) {
  const args = {
    app: REPO_ROOT,
    label: "",
    out: "",
    only: "",
    browser: "both",
    sizes: "390x844,320x568",
    cpu: 4,
    theme: "auto",
    include1x: true,
    skipStills: false,
    skipMotion: false,
    resume: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => argv[++i];
    if (k === "--app") args.app = resolve(next());
    else if (k === "--label") args.label = next();
    else if (k === "--out") args.out = resolve(next());
    else if (k === "--only") args.only = next();
    else if (k === "--browser") args.browser = next();
    else if (k === "--sizes") args.sizes = next();
    else if (k === "--cpu") args.cpu = Number(next());
    else if (k === "--theme") args.theme = next();
    else if (k === "--no-1x") args.include1x = false;
    else if (k === "--skip-stills") args.skipStills = true;
    else if (k === "--skip-motion") args.skipMotion = true;
    else if (k === "--resume") args.resume = true;
    else if (k === "--help" || k === "-h") {
      console.log(
        `Usage: node design/v6/tools/look.mjs [options]
  --app <folder>            App folder to build & test (default: repo root)
  --label <name>            Run label (default: run-<timestamp>)
  --out <dir>               Output directory (default: ${DEFAULT_LOOK_ROOT}/<label>)
  --only <pattern>          Comma-separated substring or /regex/ filter on scene id/title
  --browser chrome|webkit|both   Browsers to run (default: both)
  --sizes 390x844,320x568   Viewport sizes for stills; first size used for motion (default: 390x844,320x568)
  --cpu <rate>              Primary Chrome CPU throttle rate (default: 4; also measures 1x unless --no-1x)
  --theme auto|light|dark|both   Color schemes (default: auto)
  --skip-stills             Skip still captures
  --skip-motion             Skip motion captures
  --resume                  Keep scenes of this label that are done, take the rest`,
      );
      process.exit(0);
    }
  }
  if (!args.label) {
    args.label = `run-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
  }
  if (!args.out) {
    args.out = join(DEFAULT_LOOK_ROOT, args.label);
  }
  return args;
}

function parseSizes(raw) {
  return raw.split(",").map((part) => {
    const [w, h] = part.trim().split("x").map(Number);
    if (!w || !h) throw new Error(`Invalid size "${part}", expected WxH`);
    return { key: `${w}x${h}`, width: w, height: h };
  });
}

function makeFilter(onlyRaw) {
  if (!onlyRaw) return () => true;
  const parts = onlyRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const matchers = parts.map((p) => {
    if (p.startsWith("/") && p.endsWith("/") && p.length > 2) {
      return new RegExp(p.slice(1, -1), "i");
    }
    const lower = p.toLowerCase();
    return (text) => text.toLowerCase().includes(lower);
  });
  return (scene) =>
    matchers.some((m) =>
      m instanceof RegExp
        ? m.test(scene.id) || m.test(scene.title)
        : m(scene.id) || m(scene.title),
    );
}

async function launchBrowser(pw, name) {
  if (name === "chrome") {
    return await pw.chromium.launch({ channel: "chrome" });
  }
  if (name === "webkit") {
    const wkPath =
      process.env.WEBKIT_EXECUTABLE ||
      join(homedir(), "Library/Caches/ms-playwright/webkit-2359/pw_run.sh");
    if (!existsSync(wkPath)) {
      throw new Error(
        `WebKit executable not found at ${wkPath}. Set WEBKIT_EXECUTABLE or pass --browser chrome.`,
      );
    }
    return await pw.webkit.launch({ executablePath: wkPath });
  }
  throw new Error(`Unknown browser: ${name}`);
}

async function createMobilePage(browser, browserName, size, theme) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    colorScheme: theme,
    locale: "en-US",
    timezoneId: "Asia/Kolkata",
    serviceWorkers: "block",
  });
  await context.addInitScript(LOOK_INIT_SCRIPT);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  let cdp = null;
  if (browserName === "chrome") {
    cdp = await context.newCDPSession(page);
    await cdp
      .send("Emulation.setEmulatedMedia", {
        features: [
          { name: "display-mode", value: "standalone" },
          { name: "prefers-color-scheme", value: theme },
        ],
      })
      .catch(() => {});
  }
  return { context, page, cdp };
}

async function main() {
  const tRunStart = performance.now();
  const args = parseArgs(process.argv.slice(2));
  const sizes = parseSizes(args.sizes);
  const filter = makeFilter(args.only);
  const requestedBrowsers =
    args.browser === "both" ? ["chrome", "webkit"] : [args.browser];

  mkdirSync(args.out, { recursive: true });

  console.log(`[look] Building ${args.app} ...`);
  const build = buildApp(args.app);
  console.log(
    `[look] Built in ${(build.buildMs / 1000).toFixed(1)}s (dark CSS: ${build.supportsDark ? "yes" : "no"})`,
  );

  const themes =
    args.theme === "both"
      ? ["light", "dark"]
      : args.theme === "dark"
        ? ["dark"]
        : args.theme === "light"
          ? ["light"]
          : build.supportsDark
            ? ["light", "dark"]
            : ["light"];

  let server = null;
  let chromeBrowser = null;
  let webkitBrowser = null;
  let composer = null;

  try {
    const pw = await importFromApp(args.app, "@playwright/test");
    const appMod = await loadAppModules(args.app);
    const fixtures = buildFixtures(appMod);
    console.log(
      `[look] Fixtures ready (month=${fixtures.meta.monthWorkouts}w, long=${fixtures.meta.longWorkouts}w, offers=${fixtures.meta.offerCount})`,
    );

    server = await startServer(args.app, build.outDir);
    console.log(`[look] Serving production build at ${server.url}`);

    const stillScenes = args.skipStills
      ? []
      : buildStillScenes(fixtures.meta).filter(filter);
    const motionScenes = args.skipMotion
      ? []
      : buildMotionScenes(fixtures.meta).filter(filter);

    console.log(
      `[look] Running ${stillScenes.length} still scenes x ${sizes.length} sizes x ${themes.length} theme(s) and ${motionScenes.length} motion scenes on [${requestedBrowsers.join(", ")}]`,
    );

    // Chrome is always launched for the ImageComposer (zero image libraries).
    chromeBrowser = await launchBrowser(pw, "chrome");
    composer = new ImageComposer(chromeBrowser);
    await composer.init();

    const activeBrowsers = [];
    for (const bName of requestedBrowsers) {
      if (bName === "chrome") {
        activeBrowsers.push({ name: "chrome", browser: chromeBrowser });
      } else if (bName === "webkit") {
        webkitBrowser = await launchBrowser(pw, "webkit");
        activeBrowsers.push({ name: "webkit", browser: webkitBrowser });
      }
    }

    const stillsResults = [];
    const motionsResults = [];
    // Each scene is written down when it is done, for --resume.
    const doneDir = join(args.out, "done");
    mkdirSync(doneDir, { recursive: true });
    const saved = (...key) => {
      const file = join(doneDir, `${key.join("--")}.json`);
      if (!args.resume || !existsSync(file)) return null;
      const result = JSON.parse(readFileSync(file, "utf8"));
      return result.error ? null : result;
    };
    const save = (result, ...key) => writeFileSync(join(doneDir, `${key.join("--")}.json`), JSON.stringify(result));

    // -------------------- STILLS --------------------
    for (const { name: browserName, browser } of activeBrowsers) {
      if (!stillScenes.length) continue;
      for (const size of sizes) {
        for (const theme of themes) {
          console.log(
            `[look] Stills: ${browserName} ${size.key} (${theme}) — ${stillScenes.length} scenes`,
          );
          const { context, page } = await createMobilePage(
            browser,
            browserName,
            size,
            theme,
          );
          try {
            for (const scene of stillScenes) {
              const key = ["still", browserName, size.key, theme, scene.id];
              const before = saved(...key);
              if (before) {
                stillsResults.push(before);
                continue;
              }
              const imgPath = join(
                args.out,
                "stills",
                browserName,
                size.key,
                theme,
                `${scene.id}.png`,
              );
              try {
                await seedPage(page, server, {
                  state: fixtures.states[scene.fixture],
                  accountMode: scene.accountMode ?? "off",
                  route: scene.route ?? "#/today",
                  restRemainingMs: scene.restRemainingMs ?? null,
                  draft: scene.draft ? fixtures.draftText(scene.draft, fixtures.states[scene.fixture]) : null,
                  insets: scene.insets ?? null,
                  reducedMotion: scene.reducedMotion ?? null,
                  textScale: scene.textScale ?? null,
                  dirtySync: scene.dirtySync ?? false,
                });
                await runSetupSteps(page, scene.setup);
                const audit = await captureStill(page, imgPath);
                stillsResults.push({
                  id: scene.id,
                  title: scene.title,
                  browser: browserName,
                  size: size.key,
                  theme,
                  imagePath: imgPath,
                  audit,
                  error: null,
                });
              } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                console.error(
                  `  [FAIL still] ${scene.id} (${browserName} ${size.key}): ${msg}`,
                );
                stillsResults.push({
                  id: scene.id,
                  title: scene.title,
                  browser: browserName,
                  size: size.key,
                  theme,
                  imagePath: null,
                  audit: null,
                  error: msg,
                });
              }
              save(stillsResults.at(-1), ...key);
            }
          } finally {
            await context.close();
          }
        }
      }
    }

    // -------------------- MOTIONS --------------------
    const motionSize = sizes[0];
    const motionTheme = themes[0];

    for (const { name: browserName, browser } of activeBrowsers) {
      if (!motionScenes.length) continue;
      console.log(
        `[look] Motions: ${browserName} ${motionSize.key} (${motionTheme}) — ${motionScenes.length} scenes`,
      );
      const { context, page, cdp } = await createMobilePage(
        browser,
        browserName,
        motionSize,
        motionTheme,
      );
      try {
        for (const scene of motionScenes) {
          const before = saved("motion", browserName, scene.id);
          if (before) {
            motionsResults.push(before);
            continue;
          }
          const filmstripPath = join(
            args.out,
            "filmstrips",
            browserName,
            `${scene.id}.png`,
          );
          const framesDir = join(args.out, "frames", browserName, scene.id);

          try {
            // Primary capture (Chrome: args.cpu x CPU with filmstrip; WebKit: 1x rapid screenshots with filmstrip)
            await seedPage(page, server, {
              state: fixtures.states[scene.fixture],
              accountMode: scene.accountMode ?? "off",
              route: scene.route ?? "#/today",
              restRemainingMs: scene.restRemainingMs ?? null,
              draft: scene.draft ? fixtures.draftText(scene.draft, fixtures.states[scene.fixture]) : null,
            });
            await runSetupSteps(page, scene.setup);

            const primaryCpu = browserName === "chrome" ? args.cpu : 1;
            const primary = await captureMotion({
              page,
              cdp,
              composer,
              browserName,
              scene,
              cpuRate: primaryCpu,
              saveVisuals: true,
              framesDir,
              filmstripPath,
              viewport: motionSize,
            });

            // Unthrottled 1x reference metrics pass on Chrome when primary CPU > 1
            let unthrottled = null;
            if (
              browserName === "chrome" &&
              primaryCpu > 1 &&
              args.include1x
            ) {
              await seedPage(page, server, {
                state: fixtures.states[scene.fixture],
                accountMode: scene.accountMode ?? "off",
                route: scene.route ?? "#/today",
                restRemainingMs: scene.restRemainingMs ?? null,
                draft: scene.draft ? fixtures.draftText(scene.draft, fixtures.states[scene.fixture]) : null,
              });
              await runSetupSteps(page, scene.setup);
              unthrottled = await captureMotion({
                page,
                cdp,
                composer,
                browserName,
                scene,
                cpuRate: 1,
                saveVisuals: false,
                framesDir,
                filmstripPath,
                viewport: motionSize,
              });
            }

            motionsResults.push({
              id: scene.id,
              title: scene.title,
              browser: browserName,
              size: motionSize.key,
              theme: motionTheme,
              primary,
              unthrottled,
              runs: {
                ...(primaryCpu === 4 ? { cpu4: primary } : {}),
                ...(primaryCpu === 1 ? { cpu1: primary } : {}),
                ...(unthrottled ? { cpu1: unthrottled } : {}),
              },
              error: null,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(
              `  [FAIL motion] ${scene.id} (${browserName}): ${msg}`,
            );
            motionsResults.push({
              id: scene.id,
              title: scene.title,
              browser: browserName,
              size: motionSize.key,
              theme: motionTheme,
              primary: null,
              unthrottled: null,
              runs: {},
              error: msg,
            });
          }
          save(motionsResults.at(-1), "motion", browserName, scene.id);
        }
      } finally {
        await context.close();
      }
    }

    const durationMs = Math.round(performance.now() - tRunStart);
    const data = {
      meta: {
        label: args.label,
        appDir: args.app,
        outDir: args.out,
        command: `node design/v6/tools/look.mjs ${process.argv.slice(2).join(" ")}`.trim(),
        timestamp: new Date().toISOString(),
        buildMs: build.buildMs,
        durationMs,
        browsers: requestedBrowsers,
        sizes: sizes.map((s) => s.key),
        themes,
        supportsDark: build.supportsDark,
        cpuRate: args.cpu,
        include1x: args.include1x,
        fixtures: fixtures.meta,
      },
      stills: stillsResults,
      motions: motionsResults,
    };

    writeReports(args.out, data);

    // Two scenes with the same picture: one of them does not show its state.
    const pictures = new Map();
    for (const { imagePath, id, browser, size, theme } of stillsResults) {
      if (!imagePath || !existsSync(imagePath)) continue;
      const key = `${browser} ${size} ${theme} ${createHash("sha1").update(readFileSync(imagePath)).digest("hex")}`;
      pictures.set(key, [...(pictures.get(key) ?? []), id]);
    }
    const twins = [...pictures].filter(([, ids]) => ids.length > 1);
    for (const [key, ids] of twins) console.log(`[look] SAME PICTURE (${key.split(" ").slice(0, 3).join(" ")}): ${ids.join(", ")}`);
    writeFileSync(join(args.out, "same-picture.json"), JSON.stringify(twins.map(([key, ids]) => ({ where: key.split(" ").slice(0, 3).join(" "), ids })), null, 1));

    const stillOk = stillsResults.filter((s) => !s.error).length;
    const stillFail = stillsResults.filter((s) => s.error).length;
    const motOk = motionsResults.filter((m) => !m.error).length;
    const motFail = motionsResults.filter((m) => m.error).length;
    console.log(
      `\n[look] Done in ${(durationMs / 1000).toFixed(1)}s -> ${args.out}`,
    );
    console.log(
      `[look] Stills: ${stillOk} ok, ${stillFail} failed · Motions: ${motOk} ok, ${motFail} failed`,
    );
    console.log(`[look] Reports: index.md, problems.md, metrics.json`);
  } finally {
    if (composer) await composer.close().catch(() => {});
    if (webkitBrowser) await webkitBrowser.close().catch(() => {});
    if (chromeBrowser) await chromeBrowser.close().catch(() => {});
    if (server) await server.close().catch(() => {});
    build.cleanup();
  }
}

main().catch((err) => {
  console.error("[look] Fatal error:", err);
  process.exitCode = 1;
});
