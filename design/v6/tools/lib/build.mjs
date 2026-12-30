// Builds a target Formline app folder into a temporary directory using Vite
// and loads its domain modules via esbuild for deterministic synthetic data.

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

export const REPO_ROOT = resolve(
  fileURLToPath(new URL("../../../..", import.meta.url)),
);

export const DEFAULT_UI_REVIEW_ROOT =
  "/Users/AB/.t3/scratch/2026-12-24-what-is-a-software-factory-2e8f905a/formline-work/ui-review";

export const DEFAULT_LOOK_ROOT = join(DEFAULT_UI_REVIEW_ROOT, "look");
export const DEFAULT_GATES_ROOT = join(DEFAULT_UI_REVIEW_ROOT, "gates");

/** Read-only git build identifier for the target app folder. */
export function getBuildInfo(appDir) {
  const absApp = resolve(appDir);
  let gitSha = "unknown";
  let gitDirty = null;
  try {
    gitSha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: absApp,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const porcelain = execFileSync("git", ["status", "--porcelain"], {
      cwd: absApp,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    gitDirty = porcelain.length > 0;
  } catch {
    // Frozen copy without .git directory: derive identifier from folder name if possible
    const m = absApp.match(/app-([0-9a-f]{7,})$/i);
    if (m) gitSha = m[1];
  }
  return { appDir: absApp, gitSha, gitDirty };
}

/** Resolve a package from the app folder first, falling back to the repo root. */
export async function importFromApp(appDir, specifier) {
  const candidates = [
    join(appDir, "package.json"),
    join(REPO_ROOT, "package.json"),
  ];
  for (const pkg of candidates) {
    if (!existsSync(pkg)) continue;
    try {
      const req = createRequire(pkg);
      return req(specifier);
    } catch {
      try {
        const req = createRequire(pkg);
        const resolved = req.resolve(specifier);
        const mod = await import(pathToFileURL(resolved).href);
        return mod.default ?? mod;
      } catch {
        // try next
      }
    }
  }
  return await import(specifier);
}

/** Build the target app once into a temporary directory (never touches dist/). */
export function buildApp(appDir) {
  const absApp = resolve(appDir);
  const viteBinCandidates = [
    join(absApp, "node_modules/vite/bin/vite.js"),
    join(REPO_ROOT, "node_modules/vite/bin/vite.js"),
  ];
  const viteBin = viteBinCandidates.find((p) => existsSync(p));
  if (!viteBin) {
    throw new Error(`Could not find vite binary in ${absApp} or ${REPO_ROOT}`);
  }
  const outDir = mkdtempSync(join(tmpdir(), "formline-look-build-"));
  const t0 = performance.now();
  try {
    execFileSync(
      process.execPath,
      [
        viteBin,
        "build",
        "--outDir",
        outDir,
        "--emptyOutDir",
        "--logLevel",
        "warn",
      ],
      {
        cwd: absApp,
        env: { ...process.env, NODE_ENV: "production" },
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
  } catch (err) {
    rmSync(outDir, { recursive: true, force: true });
    throw err;
  }
  const buildMs = Math.round((performance.now() - t0) * 10) / 10;
  const supportsDark = detectDarkMode(outDir);
  return {
    outDir,
    buildMs,
    supportsDark,
    cleanup() {
      rmSync(outDir, { recursive: true, force: true });
    },
  };
}

/** Detect whether the built CSS declares dark color scheme styles. */
export function detectDarkMode(buildDir) {
  try {
    const entries = readdirSync(buildDir, {
      recursive: true,
      withFileTypes: true,
    });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".css")) continue;
      const full = join(entry.parentPath, entry.name);
      const css = readFileSync(full, "utf8");
      if (/prefers-color-scheme\s*:\s*dark/i.test(css)) return true;
      if (/\[data-theme\s*=\s*["']?dark["']?\]/i.test(css)) return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/** Bundle the target app's pure TS domain modules with esbuild to generate realistic synthetic states. */
export async function loadAppModules(appDir) {
  const absApp = resolve(appDir);
  const { build: esbuild } = await importFromApp(absApp, "esbuild");
  // Frozen copies from before the split builder do not have these.
  const has = (file) => existsSync(join(absApp, "src", file));
  const builder = has("builder/days-done.ts") && has("builder/review.ts");
  const result = await esbuild({
    stdin: {
      contents: `
        ${builder ? ["model", "days-done", "review", "storage"].map((m) => `export * as builder_${m.replace("-", "_")} from "./src/builder/${m}";`).join("\n        ") : ""}
        ${has("planning/dose.ts") ? 'export * as dose from "./src/planning/dose";' : ""}
        ${has("setup/schedule.ts") ? 'export { weekdays as weekdayNames } from "./src/setup/schedule";' : ""}
        ${has("movements.ts") ? 'export * as movements from "./src/movements";' : ""}
        export * from "./src/model";
        export * from "./src/planner";
        export * from "./src/session";
        export * from "./src/progression";
        export * from "./src/storage";
        export * from "./src/app/data";
        export { applySetup } from "./src/setup/equipment";
        export { swapFromNowOn } from "./src/plan-swap";
        export * as syncDocument from "./src/sync/document";
      `,
      resolveDir: absApp,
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
  return await import(dataUrl);
}
