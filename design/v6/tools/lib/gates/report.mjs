// Turns the saved cases into gates.md and gates.json.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "../build.mjs";
import { TARGET_RULE } from "./audit.mjs";
import { GAPS } from "./gaps.mjs";
import { GLOBAL_HARDWARE_ONLY_ITEMS, SCORECARD_ROWS } from "./scorecard.mjs";
import { differences } from "./stats.mjs";

const OWNER = {
  S01: "setup", S02: "setup", S03: "setup", S04: "setup", S05: "setup", S06: "today", S07: "today", S08: "workout", S09: "workout", S10: "workout", S11: "history", S12: "plan", S13: "history", S14: "history", S15: "history", S16: "plan", S17: "plan", S18: "account", S19: "account", S20: "account", S21: "account", S22: "account", S23: "account", S24: "account", S25: "account", S26: "account",
  S27: "builder", I26: "builder",
};
const DIMS = { C: "stays in place", D: "response", E: "access and recovery" };
const WORD = { pass: "pass", fail: "**FAIL**", unproven: "unproven", "invalid-load": "load too high", "environment-limit": "not settled here", observed: "noted", "not-exercised": "not exercised", differs: "**FAIL**" };
/** Worst first. What decides a row, and what is shown for a group. */
const RANK = ["fail", "invalid-load", "unproven", "not-exercised", "pass", "environment-limit", "observed"];
const worst = (list) => RANK.find((s) => list.includes(s)) ?? "not-exercised";
const cell = (text) => String(text ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ");
const cut = (text, n) => (text.length > n ? `${text.slice(0, n)}…` : text);

/** A stored value in words short enough for a table. */
function says(p) {
  let v = p.value;
  try {
    v = JSON.parse(v);
  } catch {
    return cut(String(v), 260);
  }
  if (v && typeof v === "object" && "p95" in v) return `p95 ${v.p95} ms, median ${v.median}, worst ${v.worst}, n = ${v.count}${v.untinted ? `, ${v.untinted} without tint` : ""}${v.lost ? `, ${v.lost} never answered` : ""}`;
  if (v && typeof v === "object" && "clean" in v) return `${Math.round(v.clean * 100)} % of ${v.runs} runs without a miss, most missed ${v.mostMissed}, widest gap ${v.widest} T, longest task ${v.longTasks === "measured" ? `${v.longest} ms` : "unknown"}`;
  if (Array.isArray(v)) return v.length ? cut(v.map((x) => (typeof x === "object" ? JSON.stringify(x) : x)).join(", "), 420) : "none";
  if (v && typeof v === "object") return cut(Object.entries(v).filter(([, x]) => x !== undefined && x !== null).map(([k, x]) => `${k} ${Array.isArray(x) ? (x.length ? x.map((y) => (typeof y === "object" ? JSON.stringify(y) : y)).join(", ") : "none") : typeof x === "object" ? JSON.stringify(x) : x}`).join(" · "), 420);
  return String(v);
}

export function writeReport(out, { meta, results, reference }) {
  const probes = results.flatMap((r) => r.probes.map((p) => ({ ...p, title: r.title, timed: r.timed, attempts: r.attempts?.length ?? 0 })));
  const exists = (image) => image && existsSync(join(out, image));

  // The same question asked in several environments is one line.
  const groups = new Map();
  for (const p of probes) {
    const key = `${p.case} · ${p.id}`;
    if (!groups.has(key)) groups.set(key, { key, case: p.case, id: p.id, owner: p.owner, what: p.what, title: p.title, rows: p.rows, probes: [] });
    groups.get(key).probes.push(p);
  }
  // A log exported after the same journey on the build of reference.
  if (reference) {
    for (const g of groups.values()) {
      if (g.case !== "journey-export" || !g.id.startsWith("export")) continue;
      const old = reference.exports?.[g.id];
      for (const p of g.probes) {
        const [file, was] = [join(out, "evidence", `${g.id}-${p.env}.json`), old?.[p.env]];
        if (!existsSync(file) || !was) continue;
        p.differences = differences(was, JSON.parse(readFileSync(file, "utf8")));
        p.compared = p.differences.length ? `${p.differences.length} differences from ${reference.label} at ${p.env}: ${p.differences.slice(0, 6).join("; ")}` : `the same log as ${reference.label} at ${p.env}`;
        // Being the same cannot turn a failure into a pass.
        if (p.differences.length) p.status = "fail";
      }
    }
  }
  const all = [...groups.values()];
  for (const g of all) {
    g.status = worst(g.probes.map((p) => p.status));
    g.shown = g.probes.find((p) => p.status === g.status && p.differences?.length) ?? g.probes.find((p) => p.status === g.status);
    const compared = g.probes.map((p) => p.compared).filter(Boolean);
    if (compared.length) g.shown.note = [g.shown.note, `Compared entry by entry: ${compared.join("; ")}`].filter(Boolean).join(". ");
    g.refFails = reference?.failed?.[g.key] ?? null;
  }

  // Cases that stopped: what they would have answered is known from the
  // environments where they went through.
  const stopped = results.filter((r) => r.error);
  const holes = new Map();
  for (const r of stopped) {
    const have = new Set(r.probes.filter((p) => p.status !== "not-exercised").map((p) => p.id));
    for (const g of all.filter((g) => g.case === r.case && !have.has(g.id)))
      for (const { row, dim } of g.rows) holes.set(`${row}.${dim}`, [...(holes.get(`${row}.${dim}`) ?? []), `${r.case} at ${r.env}`]);
  }

  const table = SCORECARD_ROWS.map((row) => {
    const dims = Object.fromEntries(
      Object.keys(DIMS).map((dim) => {
        const mine = all.filter((g) => g.rows.some((r) => r.row === row.id && r.dim === dim));
        const decisive = mine.filter((g) => !["observed", "environment-limit"].includes(g.status));
        const status = decisive.length ? worst(decisive.map((g) => g.status)) : "not-exercised";
        const missing = [...new Set(holes.get(`${row.id}.${dim}`) ?? [])];
        return [dim, { status: status === "pass" && missing.length ? "unproven" : status, groups: mine, missing }];
      }),
    );
    return { ...row, dims };
  });

  const counts = {};
  for (const g of all) counts[g.status] = (counts[g.status] ?? 0) + 1;
  const loads = results.filter((r) => !r.timed).flatMap((r) => r.load);
  const timedRuns = results.filter((r) => r.timed);
  const timedLoads = timedRuns.flatMap((r) => r.load);
  const md = [];
  const say = (...lines) => md.push(...lines);
  const link = (p) => (exists(p.image) ? `[image](${p.image})` : "");
  const envs = (list) => [...new Set(list.map((p) => p.env))].join(", ");

  say(
    `# Gates: ${meta.label}`,
    "",
    `Build \`${meta.sha}\`${meta.dirty ? " with uncommitted changes" : ""} of \`${meta.app}\`, built fresh. ${results.length} runs of ${new Set(results.map((r) => r.case)).size} cases. The last command for this label started ${meta.startedAt.slice(0, 16).replace("T", " ")} UTC and may have taken only some of them; each run is dated by its file in \`cases/\`.`,
    `${Object.entries(meta.browsers).map(([k, v]) => `${k} ${v}`).join(", ")}. ${meta.machine.cpuModel}, ${meta.machine.cpuCount} cores.`,
    "",
    `**${counts.fail ?? 0} gates fail, ${counts.pass ?? 0} pass, ${counts.unproven ?? 0} are unproven, ${counts["invalid-load"] ?? 0} were timed under too much load, ${counts["environment-limit"] ?? 0} cannot be settled on a desktop, ${counts.observed ?? 0} are only noted.** ${stopped.length} runs stopped before their end.`,
    "",
    "A gate is one question with one judge. It counts as a pass only if the same judge, in the same run, also said “wrong” about a state that was wrong. That proof is listed with every gate in `gates.json` under `witnesses`, and summed up below. A gate without it is “unproven” and never a pass.",
    "",
    "## Load",
    "",
    timedLoads.length
      ? `Timed runs: one-minute load ${Math.min(...timedLoads)} to ${Math.max(...timedLoads)} (each run’s first and last value is in the table “Timings”). They start below ${meta.machine.startThreshold} and are thrown out above ${meta.machine.quietThreshold}. A timing that failed or passed narrowly above ${meta.machine.startThreshold} was taken again when it was quieter; the number of tries is in the table.`
      : "Nothing was timed in this run.",
    loads.length ? `The other cases ran next to each other, at a load of up to ${Math.max(...loads)}. Nothing in them depends on speed, except where a value says so.` : "",
    "",
    "## Scorecard",
    "",
    "C = stays in place, D = response, E = access and recovery. A dimension shows its worst gate. A and B are for the eye and are not judged here. S27 and I26 are the extension of §7: they stand beside the 51 frozen rows and belong to none of their totals.",
    "",
    "| Row | | C | D | E |",
    "|---|---|---|---|---|",
    ...table.map((r) => `| [${r.id}](#${r.id.toLowerCase()})${r.p0 ? " P0" : ""} | ${cell(r.name)} | ${Object.keys(DIMS).map((d) => `${WORD[r.dims[d].status]}${r.dims[d].groups.length ? ` (${r.dims[d].groups.length})` : ""}`).join(" | ")} |`),
    "",
  );

  // ---------------------------------------------------------------- failures
  say("## What fails, by screen", "");
  const failing = all.filter((g) => g.status === "fail");
  if (!failing.length) say("Nothing.", "");
  const owners = [...new Set(failing.map((g) => (g.owner === "timing" ? "timing" : g.owner)))].sort();
  for (const owner of owners) {
    say(`### ${owner}`, "");
    for (const g of failing.filter((x) => x.owner === owner)) {
      const bad = g.probes.filter((p) => p.status === "fail");
      say(`- **${g.rows.map((r) => `${r.row}.${r.dim}`).join(" ")}** ${g.what}. \`${g.case} · ${g.id}\``);
      const byValue = new Map();
      for (const p of bad) byValue.set(says(p), [...(byValue.get(says(p)) ?? []), p]);
      for (const [value, list] of [...byValue].slice(0, 4)) say(`  - ${envs(list)}: ${value} ${link(list[0])}`);
      if (byValue.size > 4) say(`  - and ${byValue.size - 4} more, in gates.json`);
      const notes = [...new Set(bad.map((p) => p.note).filter(Boolean))];
      if (notes.length) say(`  - ${notes.join(". ")}`);
      const good = g.probes.filter((p) => p.status === "pass");
      if (good.length) say(`  - passes at ${envs(good)}`);
    }
    say("");
  }
  if (stopped.length) {
    say("## Runs that stopped", "", "What they had not reached counts as not exercised.", "");
    for (const r of stopped) say(`- \`${r.case}\` at ${r.env}: ${cut(cell(r.error), 260)}${existsSync(join(out, "evidence", `stopped-${r.case}-${r.env}.png`)) ? ` [image](evidence/stopped-${r.case}-${r.env}.png)` : ""}`);
    say("");
  }
  const weak = all.filter((g) => ["unproven", "invalid-load", "not-exercised"].includes(g.status));
  if (weak.length) {
    say("## Neither pass nor fail", "");
    for (const g of weak) say(`- ${WORD[g.status]}: \`${g.case} · ${g.id}\` (${g.rows.map((r) => `${r.row}.${r.dim}`).join(" ")}) at ${envs(g.probes.filter((p) => p.status === g.status))}. ${says(g.shown)}`);
    say("");
  }

  // ----------------------------------------------------------------- timings
  const timing = probes.filter((p) => p.timing || /^(slider|chart|cold)\//.test(p.id));
  if (timing.length) {
    say("## Timings", "", "| Gate | Where | Result | Load at start and end | Tries | |", "|---|---|---|---|---|---|");
    for (const p of timing) {
      const run = results.find((r) => r.case === p.case && r.env === p.env);
      say(`| ${cell(p.id)} | ${p.env} | ${cell(says(p))} | ${run.load.join(" → ")} | ${p.attempts + 1} | ${WORD[p.status]} |`);
    }
    say("");
  }

  // -------------------------------------------------------------------- rows
  say("## Row by row", "");
  for (const r of table) {
    say(`### ${r.id}`, "", `**${r.name}**${r.p0 ? " · P0" : ""}. Asked for: ${r.probe}`, "");
    if (GAPS[r.id]) say(`Not exercised: ${GAPS[r.id]}`, "");
    say(`Only on a phone: ${r.hardwareOnly.join("; ")}.`, "");
    for (const [dim, name] of Object.entries(DIMS)) {
      const d = r.dims[dim];
      say(`**${dim}, ${name}: ${WORD[d.status]}**${d.missing.length ? ` (stopped before the end: ${d.missing.join(", ")})` : ""}`, "");
      if (!d.groups.length) {
        say("- Not exercised. No gate speaks for it.", "");
        continue;
      }
      // Whole-screen checks that pass in one line, everything else on its own.
      const audits = d.groups.filter((g) => g.case.startsWith("screen-") && g.status === "pass");
      for (const g of d.groups.filter((x) => !audits.includes(x)))
        say(`- ${WORD[g.status]} · ${g.what}${g.shown.budget ? ` (${g.shown.budget})` : ""}: ${says(g.shown)}${g.shown.note ? `. ${g.shown.note}` : ""} · ${envs(g.probes)} ${link(g.shown)}${g.shown.proxy ? " · proxy" : ""} · \`${g.case}\``);
      if (audits.length) {
        const screens = new Map();
        for (const g of audits) {
          const [screen, kind] = g.id.split("/");
          screens.set(screen, [...(screens.get(screen) ?? []), kind]);
        }
        for (const [screen, kinds] of screens) {
          const g = audits.find((x) => x.id.startsWith(`${screen}/`));
          say(`- pass · whole screen “${screen}”: ${kinds.join(", ")} · ${envs(g.probes)} ${link(g.shown)}`);
        }
      }
      const fixtures = [...new Set(d.groups.flatMap((g) => g.probes.map((p) => p.fixture)).filter(Boolean))];
      if (fixtures.length) say(`- Made from: ${cut(fixtures.join("; "), 700)}`);
      say("");
    }
  }

  // ------------------------------------------------------------------ proofs
  const decided = all.filter((g) => ["pass", "fail"].includes(g.status));
  const kinds = (g) => new Set(g.probes.flatMap((p) => p.witnesses.filter((w) => w.caught).map((w) => w.kind)));
  const strong = decided.filter((g) => kinds(g).has("sabotage") || kinds(g).has("contrast"));
  const only = decided.filter((g) => !strong.includes(g) && kinds(g).has("judge only"));
  const byReference = all.filter((g) => g.refFails);
  say(
    "## How the gates were proven able to fail",
    "",
    `- ${strong.length} of ${decided.length} said “wrong” on this very build, about a page that was damaged on purpose or a moment in which the app was in the opposite state (before the tap, before Undo, the answer for another choice).`,
    `- ${only.length} were only given a made-up wrong value. That shows that the judge works, not that the reading does: ${only.map((g) => `\`${g.case} · ${g.id}\``).join(", ") || "none"}.`,
    reference ? `- ${byReference.length} also fail on the older build “${reference.label}” (\`${reference.sha}\`): ${cut(byReference.map((g) => `\`${g.id}\``).join(", "), 1800)}.` : "- No older build was compared.",
    "",
    "Damages used for the whole-screen checks: one button cut to 30 px; a 14 px patch over one corner; a button emptied of its words; text greyed; headings and buttons squeezed; field edges removed; headings wider than the window; a page 300 px too tall; 900 px of nothing at the end of a pane. Timings: the page blocked for 130 ms on every press. Slider: the thumb drawn 9 px late.",
    "",
    "## Rules and proxies",
    "",
    `- **Targets.** ${TARGET_RULE}`,
    "- **Scroll bar.** Desktop WebKit draws its own scroll bar over the last 15 px of a pane. Points under it are reported as “not settled here”, neither pass nor fail. A phone has no such bar.",
    "- **Slider.** The lag is measured from the finger to the middle of the drawn thumb, not to the value of the field, and one frame of travel is taken off, as §7 allows.",
    ...[...new Set(probes.map((p) => p.proxy).filter(Boolean).map((p) => p.replace(/^Proxy: /, "").replace(/T = [\d.]+ ms/, "").replace(/\(\d+ of \d+ readings[^)]*\)/, "").trim()))].map((p) => `- Proxy: ${p}`),
    "- Chrome’s “layout” flags in look.mjs show that a layout happened, not that it was forced by a script.",
    "- WebKit’s films in look.mjs have 10 to 25 frames a second and miss short movements. Movement is judged here by reading positions in every animation frame.",
    "",
    "## Only a phone in a hand can settle",
    "",
    ...GLOBAL_HARDWARE_ONLY_ITEMS.map((x) => `- ${x}`),
    "",
    "## Run it again",
    "",
    "```",
    `node design/v6/tools/gates.mjs --label ${meta.label}${meta.app === REPO_ROOT ? "" : ` --app ${meta.app}`}${reference ? ` --reference ${reference.label}` : ""}`,
    "```",
    "",
    "Add `--resume` to go on where a run stopped. `--only <case>` runs one case alone.",
    "",
  );
  writeFileSync(join(out, "gates.md"), md.join("\n"));

  const exports_ = {};
  for (const g of all.filter((g) => g.case === "journey-export" && g.id.startsWith("export")))
    exports_[g.id] = Object.fromEntries(g.probes.map((p) => [p.env, join(out, "evidence", `${g.id}-${p.env}.json`)]).filter(([, f]) => existsSync(f)).map(([e, f]) => [e, JSON.parse(readFileSync(f, "utf8"))]));
  writeFileSync(
    join(out, "gates.json"),
    JSON.stringify(
      {
        label: meta.label,
        sha: meta.sha,
        meta,
        counts,
        rows: Object.fromEntries(table.map((r) => [r.id, { name: r.name, owner: OWNER[r.id] ?? "shell", C: r.dims.C.status, D: r.dims.D.status, E: r.dims.E.status, gap: GAPS[r.id] ?? null }])),
        failed: Object.fromEntries(failing.map((g) => [g.key, g.probes.filter((p) => p.status === "fail").map((p) => ({ env: p.env, value: p.value }))])),
        stopped: stopped.map(({ case: c, env, error }) => ({ case: c, env, error })),
        exports: exports_,
        probes,
      },
      null,
      1,
    ),
  );
  return { line: `${counts.pass ?? 0} gates pass, ${counts.fail ?? 0} fail, ${counts.unproven ?? 0} unproven, ${counts["invalid-load"] ?? 0} under load, ${stopped.length} runs stopped → ${join(out, "gates.md")}` };
}
