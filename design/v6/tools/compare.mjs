#!/usr/bin/env node
// Compares two captured Formline UI look labels side-by-side and generates
// visual comparison sheets + metric delta tables flagging regressions.
//
// Usage:
//   node design/v6/tools/compare.mjs <labelA> <labelB> [--base <dir>] [--out <dir>] [--only <pattern>]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import {
  DEFAULT_LOOK_ROOT,
  importFromApp,
  REPO_ROOT,
} from "./lib/build.mjs";
import { ImageComposer } from "./lib/compose.mjs";

function parseArgs(argv) {
  const pos = [];
  let base = DEFAULT_LOOK_ROOT;
  let out = "";
  let only = "";
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--base") base = resolve(argv[++i]);
    else if (k === "--out") out = resolve(argv[++i]);
    else if (k === "--only") only = argv[++i];
    else if (k === "--help" || k === "-h") {
      console.log(
        `Usage: node design/v6/tools/compare.mjs <labelA> <labelB> [--base <dir>] [--out <dir>] [--only <pattern>]`,
      );
      process.exit(0);
    } else {
      pos.push(k);
    }
  }
  if (pos.length < 2) {
    console.error("Usage: node design/v6/tools/compare.mjs <labelA> <labelB>");
    process.exit(1);
  }
  const resolveDir = (arg) => {
    const direct = resolve(arg);
    if (existsSync(join(direct, "metrics.json"))) return direct;
    const underBase = join(base, arg);
    if (existsSync(join(underBase, "metrics.json"))) return underBase;
    throw new Error(
      `Could not find metrics.json for "${arg}" (checked ${direct} and ${underBase})`,
    );
  };
  const dirA = resolveDir(pos[0]);
  const dirB = resolveDir(pos[1]);
  const labelA = basename(dirA);
  const labelB = basename(dirB);
  if (!out) out = join(base, `compare-${labelA}-vs-${labelB}`);
  return { dirA, dirB, labelA, labelB, out, only };
}

function fmtDelta(a, b, unit = "", higherIsWorse = true) {
  if (a === null || a === undefined || b === null || b === undefined) {
    return `${a ?? "—"} -> ${b ?? "—"}`;
  }
  const d = Math.round((b - a) * 100) / 100;
  if (d === 0) return `${b}${unit} (0)`;
  const sign = d > 0 ? "+" : "";
  const bad = higherIsWorse ? d > 0 : d < 0;
  return `${a}${unit} -> ${b}${unit} (${sign}${d}${unit}${bad ? " !" : ""})`;
}

function isMotionRegression(a, b) {
  if (!a || !b) return false;
  const pa = a.primary;
  const pb = b.primary;
  if (!pa || !pb) return !pb && !!pa;
  const reasons = [];
  if (
    pa.firstResponseMs !== null &&
    pb.firstResponseMs !== null &&
    pb.firstResponseMs - pa.firstResponseMs > 15 &&
    pb.firstResponseMs > 60
  ) {
    reasons.push(`firstResponse +${Math.round(pb.firstResponseMs - pa.firstResponseMs)}ms`);
  }
  if ((pb.gapsOver34ms ?? 0) > (pa.gapsOver34ms ?? 0)) {
    reasons.push(`gaps>34ms ${pa.gapsOver34ms}->${pb.gapsOver34ms}`);
  }
  if (
    (pb.longestGapMs ?? 0) - (pa.longestGapMs ?? 0) > 10 &&
    (pb.longestGapMs ?? 0) > 34
  ) {
    reasons.push(`maxGap ${pa.longestGapMs}->${pb.longestGapMs}ms`);
  }
  if ((pb.tbtMs ?? 0) - (pa.tbtMs ?? 0) > 25) {
    reasons.push(`TBT +${Math.round(pb.tbtMs - pa.tbtMs)}ms`);
  }
  if (!pa.trace?.forcedLayoutPerFrame && pb.trace?.forcedLayoutPerFrame) {
    reasons.push("forced layout per frame");
  }
  if ((pb.cls ?? 0) - (pa.cls ?? 0) > 0.01) {
    reasons.push(`CLS ${pa.cls}->${pb.cls}`);
  }
  if (
    pa.dragLag?.meanLagPx != null &&
    pb.dragLag?.meanLagPx != null &&
    pb.dragLag.meanLagPx - pa.dragLag.meanLagPx > 4
  ) {
    reasons.push(`dragLag +${(pb.dragLag.meanLagPx - pa.dragLag.meanLagPx).toFixed(1)}px`);
  }
  return reasons;
}

function isStillRegression(a, b) {
  if (!a?.audit || !b?.audit) return !b?.audit && !!a?.audit ? ["failed"] : [];
  const reasons = [];
  if (!a.audit.horizontalOverflow.hasOverflow && b.audit.horizontalOverflow.hasOverflow) {
    reasons.push(`new horizontal overflow +${b.audit.horizontalOverflow.maxOverflowPx}px`);
  } else if (
    b.audit.horizontalOverflow.maxOverflowPx >
    a.audit.horizontalOverflow.maxOverflowPx + 1
  ) {
    reasons.push(
      `horizontal overflow grew ${a.audit.horizontalOverflow.maxOverflowPx}->${b.audit.horizontalOverflow.maxOverflowPx}px`,
    );
  }
  if (
    !a.audit.scrollWithoutOverflow.hasProblem &&
    b.audit.scrollWithoutOverflow.hasProblem
  ) {
    reasons.push("new scroll-without-overflow");
  }
  if (b.audit.smallTargetCount > a.audit.smallTargetCount) {
    reasons.push(
      `small targets ${a.audit.smallTargetCount}->${b.audit.smallTargetCount}`,
    );
  }
  return reasons;
}

async function main() {
  const t0 = performance.now();
  const { dirA, dirB, labelA, labelB, out, only } = parseArgs(
    process.argv.slice(2),
  );
  mkdirSync(out, { recursive: true });

  const dataA = JSON.parse(readFileSync(join(dirA, "metrics.json"), "utf8"));
  const dataB = JSON.parse(readFileSync(join(dirB, "metrics.json"), "utf8"));

  const filter = only
    ? (id) => id.toLowerCase().includes(only.toLowerCase())
    : () => true;

  const appDir = existsSync(dataB.meta?.appDir ?? "")
    ? dataB.meta.appDir
    : REPO_ROOT;
  const pw = await importFromApp(appDir, "@playwright/test");
  const browser = await pw.chromium.launch({ channel: "chrome" });
  const composer = new ImageComposer(browser);
  await composer.init();

  const motionDiffs = [];
  const stillDiffs = [];

  try {
    // Compare motions
    const mapMA = new Map(
      dataA.motions.map((m) => [`${m.browser}::${m.id}`, m]),
    );
    const mapMB = new Map(
      dataB.motions.map((m) => [`${m.browser}::${m.id}`, m]),
    );
    const allMKeys = [...new Set([...mapMA.keys(), ...mapMB.keys()])].sort();

    for (const key of allMKeys) {
      const mA = mapMA.get(key) ?? null;
      const mB = mapMB.get(key) ?? null;
      const id = (mB ?? mA).id;
      const br = (mB ?? mA).browser;
      if (!filter(id)) continue;

      const regressions = isMotionRegression(mA, mB) || [];
      let sheetPath = null;
      const pA = mA?.primary?.filmstripPath;
      const pB = mB?.primary?.filmstripPath;

      if (pA && pB && existsSync(pA) && existsSync(pB)) {
        sheetPath = join(out, "filmstrips", br, `${id}.png`);
        const a = mA.primary;
        const b = mB.primary;
        const deltaLine = [
          `1st: ${fmtDelta(a.firstResponseMs, b.firstResponseMs, "ms")}`,
          `settled: ${fmtDelta(a.settledMs, b.settledMs, "ms")}`,
          `maxGap: ${fmtDelta(a.longestGapMs, b.longestGapMs, "ms")}`,
          `>34ms: ${fmtDelta(a.gapsOver34ms, b.gapsOver34ms)}`,
          `TBT: ${fmtDelta(a.tbtMs, b.tbtMs, "ms")}`,
          a.trace && b.trace
            ? `Layout: ${fmtDelta(a.trace.layoutCount, b.trace.layoutCount)} · Paint: ${fmtDelta(a.trace.paintCount, b.trace.paintCount)}`
            : null,
          regressions.length ? `REGRESSION: ${regressions.join("; ")}` : "No regression",
        ]
          .filter(Boolean)
          .join(" · ");

        await composer.composeCompareFilmstrip({
          pathA: pA,
          pathB: pB,
          outPath: sheetPath,
          title: `${id} (${br})`,
          labelA,
          labelB,
          deltaLine,
          regressed: regressions.length > 0,
        });
      }

      motionDiffs.push({
        id,
        browser: br,
        title: (mB ?? mA).title,
        status: !mA ? "added" : !mB ? "removed" : regressions.length ? "regressed" : "ok",
        regressions,
        before: mA?.primary ?? null,
        after: mB?.primary ?? null,
        sheetPath,
      });
    }

    // Compare stills
    const mapSA = new Map(
      dataA.stills.map((s) => [`${s.browser}::${s.size}::${s.theme}::${s.id}`, s]),
    );
    const mapSB = new Map(
      dataB.stills.map((s) => [`${s.browser}::${s.size}::${s.theme}::${s.id}`, s]),
    );
    const allSKeys = [...new Set([...mapSA.keys(), ...mapSB.keys()])].sort();

    for (const key of allSKeys) {
      const sA = mapSA.get(key) ?? null;
      const sB = mapSB.get(key) ?? null;
      const sample = sB ?? sA;
      if (!filter(sample.id)) continue;

      const regressions = isStillRegression(sA, sB);
      let sheetPath = null;
      let pixelDiffPct = null;

      if (
        sA?.imagePath &&
        sB?.imagePath &&
        existsSync(sA.imagePath) &&
        existsSync(sB.imagePath)
      ) {
        sheetPath = join(
          out,
          "stills",
          sample.browser,
          sample.size,
          sample.theme,
          `${sample.id}.png`,
        );
        const fmtStillSummary = (s) =>
          `targets<44: ${s.audit.smallTargetCount} · hOverflow: ${s.audit.horizontalOverflow.hasOverflow ? `+${s.audit.horizontalOverflow.maxOverflowPx}px` : "0"} · phantomScroll: ${s.audit.scrollWithoutOverflow.hasProblem ? "YES" : "no"}`;
        const deltaSummary = regressions.length
          ? `REGRESSION: ${regressions.join("; ")}`
          : `targets<44: ${fmtDelta(sA.audit.smallTargetCount, sB.audit.smallTargetCount)}`;

        pixelDiffPct = await composer.composeCompareStill({
          pathA: sA.imagePath,
          pathB: sB.imagePath,
          outPath: sheetPath,
          title: `${sample.id} (${sample.browser} ${sample.size} ${sample.theme})`,
          labelA,
          labelB,
          summaryA: fmtStillSummary(sA),
          summaryB: fmtStillSummary(sB),
          deltaSummary,
        });
      }

      stillDiffs.push({
        id: sample.id,
        browser: sample.browser,
        size: sample.size,
        theme: sample.theme,
        status: !sA ? "added" : !sB ? "removed" : regressions.length ? "regressed" : "ok",
        regressions,
        pixelDiffPct,
        beforeTargets: sA?.audit?.smallTargetCount ?? null,
        afterTargets: sB?.audit?.smallTargetCount ?? null,
        beforeOverflowPx: sA?.audit?.horizontalOverflow?.maxOverflowPx ?? null,
        afterOverflowPx: sB?.audit?.horizontalOverflow?.maxOverflowPx ?? null,
        sheetPath,
      });
    }
  } finally {
    await composer.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  const regressedMotions = motionDiffs.filter((m) => m.regressions.length > 0);
  const regressedStills = stillDiffs.filter((s) => s.regressions.length > 0);
  const changedStills = stillDiffs.filter((s) => (s.pixelDiffPct ?? 0) > 0.05);

  const md = [];
  md.push(`# UI Comparison: \`${labelA}\` -> \`${labelB}\``);
  md.push("");
  md.push(`- **Before**: \`${dirA}\``);
  md.push(`- **After**: \`${dirB}\``);
  md.push(
    `- **Motions compared**: ${motionDiffs.length} (${regressedMotions.length} regressions)`,
  );
  md.push(
    `- **Stills compared**: ${stillDiffs.length} (${regressedStills.length} regressions, ${changedStills.length} visually changed >0.05%)`,
  );
  md.push(`- **Generated in**: ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  md.push("");

  if (regressedMotions.length || regressedStills.length) {
    md.push("## Regressions Flagged");
    md.push("");
    for (const m of regressedMotions) {
      md.push(
        `- **Motion** \`${m.id}\` (${m.browser}): ${m.regressions.join("; ")} — ${m.sheetPath ? `[sheet](${m.sheetPath})` : "—"}`,
      );
    }
    for (const s of regressedStills) {
      md.push(
        `- **Still** \`${s.id}\` (${s.browser} ${s.size}): ${s.regressions.join("; ")} — ${s.sheetPath ? `[sheet](${s.sheetPath})` : "—"}`,
      );
    }
    md.push("");
  }

  md.push("## Motion Metric Changes");
  md.push("");
  md.push(
    "| Scene | Browser | Status | 1st Response | Settled | Max Gap | Gaps >34ms | TBT | Layout/Paint | Sheet |",
  );
  md.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const m of motionDiffs) {
    const a = m.before;
    const b = m.after;
    const lp =
      a?.trace && b?.trace
        ? `L ${a.trace.layoutCount}->${b.trace.layoutCount}, P ${a.trace.paintCount}->${b.trace.paintCount}`
        : "—";
    const link = m.sheetPath
      ? `[${relative(out, m.sheetPath)}](${m.sheetPath})`
      : "—";
    md.push(
      `| \`${m.id}\` | ${m.browser} | ${m.status === "regressed" ? "**REGRESSED**" : m.status} | ${fmtDelta(a?.firstResponseMs, b?.firstResponseMs, "ms")} | ${fmtDelta(a?.settledMs, b?.settledMs, "ms")} | ${fmtDelta(a?.longestGapMs, b?.longestGapMs, "ms")} | ${fmtDelta(a?.gapsOver34ms, b?.gapsOver34ms)} | ${fmtDelta(a?.tbtMs, b?.tbtMs, "ms")} | ${lp} | ${link} |`,
    );
  }
  md.push("");

  md.push("## Still Visual & Audit Changes");
  md.push("");
  md.push(
    "| Scene | Browser | Size | Theme | Status | Pixel Diff | Targets <44px | H-Overflow | Sheet |",
  );
  md.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const s of stillDiffs) {
    const link = s.sheetPath
      ? `[${relative(out, s.sheetPath)}](${s.sheetPath})`
      : "—";
    md.push(
      `| \`${s.id}\` | ${s.browser} | ${s.size} | ${s.theme} | ${s.status === "regressed" ? "**REGRESSED**" : s.status} | ${s.pixelDiffPct ?? "—"}% | ${fmtDelta(s.beforeTargets, s.afterTargets)} | ${fmtDelta(s.beforeOverflowPx, s.afterOverflowPx, "px")} | ${link} |`,
    );
  }
  md.push("");

  writeFileSync(join(out, "compare.md"), md.join("\n"));
  writeFileSync(
    join(out, "compare.json"),
    JSON.stringify(
      {
        labelA,
        labelB,
        dirA,
        dirB,
        summary: {
          motionsCompared: motionDiffs.length,
          motionRegressions: regressedMotions.length,
          stillsCompared: stillDiffs.length,
          stillRegressions: regressedStills.length,
          stillsVisuallyChanged: changedStills.length,
        },
        motions: motionDiffs,
        stills: stillDiffs,
      },
      null,
      2,
    ),
  );

  console.log(
    `[compare] Wrote ${join(out, "compare.md")} (${motionDiffs.length} motions, ${stillDiffs.length} stills, ${regressedMotions.length + regressedStills.length} regressions) in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
  );
}

main().catch((err) => {
  console.error("[compare] Fatal error:", err);
  process.exitCode = 1;
});
