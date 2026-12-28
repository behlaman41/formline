// Generates metrics.json, index.md (sorted worst first), and problems.md
// from threshold rules for a captured label.

import { writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export const THRESHOLDS = {
  firstResponseMs: 100,
  gapMs: 34,
  cls: 0.01,
  minTouchTargetPx: 44,
};

export const METHODOLOGY_NOTES = [
  "Chrome motion frames: CDP `Page.startScreencast` (JPEG quality 82, viewport resolution, `everyNthFrame: 1`) paired simultaneously with CDP `Tracing.start` (`devtools.timeline`, `disabled-by-default-devtools.timeline.frame`, `blink.user_timing`).",
  "Chrome frame timings: anchored to the browser's `Date.now()/1000` right at raw CDP `Input.dispatchTouchEvent` (no Playwright actionability delay). First changed frame and settled frame are found by pixel-diffing every captured frame against the pre-input frame and previous frame.",
  "Chrome CPU throttling: `Emulation.setCPUThrottlingRate` at the configured rate (default 4x) plus an unthrottled 1x reference pass. Service workers are blocked during capture so background precache does not compete with interaction measurements.",
  "Compositor vs frequent-layout flag: counted from Trace `Layout` and `Paint` events strictly inside `[look-input, settled + 40ms]`. `compositorOnly` is true for animated scenes with <= 1 Layout and <= 2 Paints; `forcedLayoutPerFrame` is a heuristic flag (Layout >= 3 and >= 50% of painted frames) — it is a warning sign, NOT proof of synchronous forced reflow on every frame.",
  "Drag lag: during multi-step CDP touch drags on sliders/charts, measures the pixel distance between the dispatched finger X coordinate and the rendered `.fl-slider-thumb` center (or native range thumb on older builds without a custom thumb) on the next rAF. For one-frame-adjusted gate verification, use `gates.mjs`.",
  "WebKit limits: WebKit has no CDP (`Page.startScreencast`, `Tracing`, or CPU throttling). WebKit runs at 1x CPU and captures stills identically plus motion frame sequences via rapid Playwright `page.screenshot()` loops (~10-25 fps) paired with in-page `requestAnimationFrame` cadence.",
  "Headless limits (cannot be measured here): real phone touch digitizer latency, 120 Hz ProMotion displays, iOS Safari standalone-mode rubber-banding/safe-area/keyboard chrome physics, thermal throttling, and real mobile GPU tile upload costs.",
];

/** Score a motion result so worst interactions sort to the top. */
export function motionSeverityScore(m) {
  if (m.error) return 100_000;
  const primary = m.runs?.cpu4 ?? m.runs?.cpu1 ?? m.primary;
  if (!primary) return 0;
  let score = 0;
  if ((primary.firstResponseMs ?? 0) > THRESHOLDS.firstResponseMs) {
    score += 500 + (primary.firstResponseMs - THRESHOLDS.firstResponseMs) * 4;
  }
  score += (primary.gapsOver34ms ?? 0) * 350;
  score += (primary.gapsOver20ms ?? 0) * 40;
  if ((primary.longestGapMs ?? 0) > THRESHOLDS.gapMs) {
    score += (primary.longestGapMs - THRESHOLDS.gapMs) * 5;
  }
  if (primary.trace?.forcedLayoutPerFrame) score += 450;
  score += (primary.tbtMs ?? 0) * 3;
  if ((primary.cls ?? 0) > THRESHOLDS.cls) score += 300 + primary.cls * 1000;
  if (primary.dragLag?.maxLagPx) score += primary.dragLag.maxLagPx * 4;
  score += primary.firstResponseMs ?? 0;
  score += (primary.longestGapMs ?? 0) * 2;
  return Math.round(score * 10) / 10;
}

/** Score a still result so worst layout/target problems sort to the top. */
export function stillSeverityScore(s) {
  if (s.error) return 100_000;
  let score = 0;
  if (s.audit?.horizontalOverflow?.hasOverflow) {
    score += 1000 + (s.audit.horizontalOverflow.maxOverflowPx ?? 0) * 10;
  }
  if (s.audit?.scrollWithoutOverflow?.hasProblem) score += 600;
  score += (s.audit?.smallTargetCount ?? 0) * 20;
  return score;
}

const cleanCell = (s) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .replace(/\|/g, "/")
    .trim();

function fmtNum(v, unit = "") {
  if (v === null || v === undefined) return "—";
  return `${v}${unit}`;
}

function relLink(outDir, absPath) {
  if (!absPath) return "—";
  const rel = relative(outDir, absPath);
  return `[${rel}](${absPath})`;
}

/** Write metrics.json, index.md, and problems.md into outDir. */
export function writeReports(outDir, data) {
  const metricsPath = join(outDir, "metrics.json");
  writeFileSync(metricsPath, JSON.stringify(data, null, 2));

  const motionsSorted = [...data.motions].sort(
    (a, b) => motionSeverityScore(b) - motionSeverityScore(a),
  );
  const stillsSorted = [...data.stills].sort(
    (a, b) => stillSeverityScore(b) - stillSeverityScore(a),
  );

  // Build index.md
  const idx = [];
  idx.push(`# Formline UI Look — \`${data.meta.label}\``);
  idx.push("");
  idx.push(`- **App**: \`${data.meta.appDir}\``);
  idx.push(`- **Command**: \`${data.meta.command}\``);
  idx.push(`- **Captured**: ${data.meta.timestamp}`);
  idx.push(
    `- **Duration**: ${(data.meta.durationMs / 1000).toFixed(1)}s (build: ${(data.meta.buildMs / 1000).toFixed(1)}s)`,
  );
  idx.push(
    `- **Browsers**: ${data.meta.browsers.join(", ")} · **Sizes**: ${data.meta.sizes.join(", ")} · **Themes**: ${data.meta.themes.join(", ")} (dark CSS detected: ${data.meta.supportsDark ? "yes" : "no"})`,
  );
  idx.push(
    `- **Counts**: ${data.stills.length} stills (${data.stills.filter((s) => s.error).length} failed), ${data.motions.length} motion scenes (${data.motions.filter((m) => m.error).length} failed)`,
  );
  idx.push("");
  idx.push("## Measurement Method & Limits");
  for (const line of METHODOLOGY_NOTES) idx.push(`- ${line}`);
  idx.push("");

  idx.push("## Motion Interactions (Worst First)");
  idx.push("");
  idx.push(
    "| Scene | Browser | Kind | Filmstrip | Summary (4x CPU / 1x CPU) |",
  );
  idx.push("| --- | --- | --- | --- | --- |");

  for (const m of motionsSorted) {
    if (m.error) {
      idx.push(
        `| \`${m.id}\` | ${m.browser} | error | — | FAILED: ${cleanCell(m.error)} |`,
      );
      continue;
    }
    const p = m.primary;
    const r1 = m.unthrottled;
    const parts = [];
    parts.push(`1st ${fmtNum(p.firstResponseMs, "ms")}`);
    parts.push(`settled ${fmtNum(p.settledMs, "ms")}`);
    parts.push(`frames ${p.framesPainted}(u${p.uniqueChangedFrames})`);
    parts.push(
      `maxGap ${fmtNum(p.longestGapMs, "ms")} (>20:${p.gapsOver20ms}, >34:${p.gapsOver34ms})`,
    );
    parts.push(`TBT ${fmtNum(p.tbtMs, "ms")}`);
    if (p.trace) {
      const mode = p.trace.forcedLayoutPerFrame
        ? "FREQUENT-LAYOUT"
        : p.trace.compositorOnly === true
          ? "compositor"
          : p.trace.compositorOnly === false
            ? "layout/paint"
            : "n/a";
      parts.push(`L:${p.trace.layoutCount}/P:${p.trace.paintCount} (${mode})`);
    } else if (p.rafCadence) {
      parts.push(
        `rAF maxGap ${fmtNum(p.rafCadence.longestGapMs, "ms")} (>34:${p.rafCadence.gapsOver34ms})`,
      );
    }
    if (p.cls > 0) parts.push(`CLS ${p.cls}`);
    if (p.dragLag?.meanLagPx !== null && p.dragLag?.meanLagPx !== undefined) {
      parts.push(
        `dragLag avg ${p.dragLag.meanLagPx}px / max ${p.dragLag.maxLagPx}px`,
      );
    }
    if (r1) {
      parts.push(
        `[1x: 1st ${fmtNum(r1.firstResponseMs, "ms")}, maxGap ${fmtNum(r1.longestGapMs, "ms")}, TBT ${fmtNum(r1.tbtMs, "ms")}]`,
      );
    }
    idx.push(
      `| \`${m.id}\` | ${m.browser} | ${p.motionKind} | ${relLink(outDir, p.filmstripPath)} | ${parts.join(" · ")} |`,
    );
  }
  idx.push("");

  idx.push("## Stills (Worst First)");
  idx.push("");
  idx.push("| Scene | Browser | Size | Theme | Image | Summary |");
  idx.push("| --- | --- | --- | --- | --- | --- |");
  for (const s of stillsSorted) {
    if (s.error) {
      idx.push(
        `| \`${s.id}\` | ${s.browser} | ${s.size} | ${s.theme} | — | FAILED: ${cleanCell(s.error)} |`,
      );
      continue;
    }
    const a = s.audit;
    const flags = [];
    if (a.horizontalOverflow.hasOverflow) {
      flags.push(`H-OVERFLOW +${a.horizontalOverflow.maxOverflowPx}px`);
    }
    if (a.scrollWithoutOverflow.hasProblem) {
      flags.push(
        `PHANTOM-SCROLL (${a.scrollWithoutOverflow.issues.map((i) => `${i.selector}+${i.excessPx}px`).join(",")})`,
      );
    }
    if (a.smallTargetCount > 0) {
      flags.push(`${a.smallTargetCount} targets <44px`);
    }
    if (!flags.length) flags.push("clean");
    idx.push(
      `| \`${s.id}\` | ${s.browser} | ${s.size} | ${s.theme} | ${relLink(outDir, s.imagePath)} | ${flags.join(" · ")} |`,
    );
  }
  idx.push("");

  writeFileSync(join(outDir, "index.md"), idx.join("\n"));

  // Build problems.md strictly from thresholds
  const prob = [];
  prob.push(`# Problems Detected — \`${data.meta.label}\``);
  prob.push("");
  prob.push(
    `Thresholds: first response > ${THRESHOLDS.firstResponseMs} ms · frame gap > ${THRESHOLDS.gapMs} ms · CLS > ${THRESHOLDS.cls} · forced layout every frame · scroll without overflow · touch targets < ${THRESHOLDS.minTouchTargetPx} px · horizontal overflow.`,
  );
  prob.push("");

  const slowFirst = [];
  const jankyGaps = [];
  const layoutShifts = [];
  const forcedLayout = [];
  const instantJumps = [];
  const failedMotions = [];

  for (const m of motionsSorted) {
    if (m.error) {
      failedMotions.push(m);
      continue;
    }
    const p = m.primary;
    const tag = `\`${m.id}\` (${m.browser})`;
    if (
      p.firstResponseMs !== null &&
      p.firstResponseMs > THRESHOLDS.firstResponseMs
    ) {
      slowFirst.push(
        `- ${tag}: **${p.firstResponseMs} ms** (${p.cpuRate}x CPU${m.unthrottled ? `, 1x: ${m.unthrottled.firstResponseMs ?? "—"} ms` : ""}) — ${relLink(outDir, p.filmstripPath)}`,
      );
    }
    if (
      (p.gapsOver34ms ?? 0) > 0 ||
      (p.longestGapMs ?? 0) > THRESHOLDS.gapMs
    ) {
      jankyGaps.push(
        `- ${tag}: longest gap **${p.longestGapMs} ms**, ${p.gapsOver34ms} gaps >34 ms (${p.gapsOver20ms} >20 ms) at ${p.cpuRate}x CPU — ${relLink(outDir, p.filmstripPath)}`,
      );
    }
    if ((p.cls ?? 0) > THRESHOLDS.cls) {
      layoutShifts.push(
        `- ${tag}: CLS **${p.cls}** (all shifts: ${p.clsAll}) — ${relLink(outDir, p.filmstripPath)}`,
      );
    }
    if (p.trace?.forcedLayoutPerFrame) {
      forcedLayout.push(
        `- ${tag}: **${p.trace.layoutCount} Layout**, **${p.trace.paintCount} Paint** across ${p.framesPainted} frames — ${relLink(outDir, p.filmstripPath)}`,
      );
    }
    if (m.browser === "chrome" && p.motionKind === "instant") {
      instantJumps.push(
        `- \`${m.id}\` (${m.title}): instant jump (1 changed frame, no intermediate transition) — ${relLink(outDir, p.filmstripPath)}`,
      );
    }
  }

  const hOverflows = [];
  const phantomScrolls = [];
  const smallTargetStills = [];
  const failedStills = [];

  for (const s of stillsSorted) {
    if (s.error) {
      failedStills.push(s);
      continue;
    }
    const tag = `\`${s.id}\` (${s.browser} ${s.size} ${s.theme})`;
    if (s.audit.horizontalOverflow.hasOverflow) {
      const culprits = s.audit.horizontalOverflow.culprits
        .slice(0, 3)
        .map((c) => `\`${c.selector}\` (+${c.overflowPx}px)`)
        .join(", ");
      hOverflows.push(
        `- ${tag}: **+${s.audit.horizontalOverflow.maxOverflowPx} px** (${culprits || `doc ${s.audit.horizontalOverflow.docScrollWidth}px > ${s.audit.horizontalOverflow.viewportWidth}px`}) — ${relLink(outDir, s.imagePath)}`,
      );
    }
    if (s.audit.scrollWithoutOverflow.hasProblem) {
      const details = s.audit.scrollWithoutOverflow.issues
        .map((i) => `\`${i.selector}\` (${i.reason}, +${i.excessPx}px)`)
        .join("; ");
      phantomScrolls.push(
        `- ${tag}: ${details} — ${relLink(outDir, s.imagePath)}`,
      );
    }
    if (s.audit.smallTargetCount > 0) {
      const sample = s.audit.smallTargets
        .slice(0, 6)
        .map(
          (t) =>
            `\`${t.selector}\` "${t.name || t.role}" (${t.width}x${t.height}px)`,
        )
        .join(", ");
      const more =
        s.audit.smallTargetCount > 6
          ? ` (+${s.audit.smallTargetCount - 6} more)`
          : "";
      smallTargetStills.push(
        `- ${tag}: **${s.audit.smallTargetCount}** under 44 px: ${sample}${more}`,
      );
    }
  }

  const section = (title, items) => {
    prob.push(`## ${title} (${items.length})`);
    prob.push("");
    if (!items.length) prob.push("_None._");
    else for (const item of items) prob.push(item);
    prob.push("");
  };

  section(`First Response > ${THRESHOLDS.firstResponseMs} ms`, slowFirst);
  section(`Frame Gaps > ${THRESHOLDS.gapMs} ms During Motion`, jankyGaps);
  section(`Layout Shift > ${THRESHOLDS.cls}`, layoutShifts);
  section("Frequent Layout During Motion (Heuristic Flag)", forcedLayout);
  section("Horizontal Overflow", hOverflows);
  section("Scroll Without Overflow", phantomScrolls);
  section(`Touch Targets < ${THRESHOLDS.minTouchTargetPx} px`, smallTargetStills);
  section("Interactions With No Motion (Instant Jump on Chrome)", instantJumps);
  if (failedMotions.length || failedStills.length) {
    section("Failed Scenes", [
      ...failedMotions.map((m) => `- motion \`${m.id}\` (${m.browser}): ${m.error}`),
      ...failedStills.map(
        (s) => `- still \`${s.id}\` (${s.browser} ${s.size}): ${s.error}`,
      ),
    ]);
  }

  writeFileSync(join(outDir, "problems.md"), prob.join("\n"));
}
