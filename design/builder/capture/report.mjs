// Contact sheets, index.md and metrics.json of one round, from everything that
// is known about it, including scenes that an earlier run played.

import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { troubles } from "./audit.mjs";
import { sheet } from "./sheets.mjs";

const PER_SHEET = 7;
const distinct = (list, key) => [...new Set(list.map(key))];
const paths = (results, change) =>
  results.map((r) => ({
    ...r,
    stills: r.stills.map((s) => ({ ...s, path: change(s.path) })),
    films: r.films.map((f) => ({
      ...f,
      shown: f.shown.map((s) => ({ ...s, path: change(s.path) })),
    })),
  }));

/** What earlier runs of this round found. */
export function readRound(out) {
  const file = join(out, "metrics.json");
  if (!existsSync(file)) return [];
  const { results } = JSON.parse(readFileSync(file, "utf8"));
  return paths(results, (path) => join(out, path));
}

/** `played` is what this run did, so untouched sheets can stay. */
export async function writeRound({
  out,
  results,
  played,
  meta,
  browser,
  scenes,
}) {
  const place = new Map(scenes.map((s, i) => [s.id, i]));
  const all = results
    .filter((r) => place.has(r.scene))
    .sort(
      (a, b) =>
        place.get(a.scene) - place.get(b.scene) ||
        a.combo.localeCompare(b.combo),
    );
  const stills = all.flatMap((r) =>
    r.stills.map((s) => ({ ...s, group: r.group, scene: r.scene })),
  );
  const films = all.flatMap((r) =>
    r.films.map((f) => ({ ...f, scene: r.scene })),
  );
  const at = (path) => relative(out, path);
  const builds = distinct(all, (r) => r.build);

  const jobs = [];
  // Both engines above each other, so a difference is seen at a glance.
  for (const size of distinct(stills, (s) => s.combo.split("-")[1]))
    for (const group of distinct(stills, (s) => s.group)) {
      const mine = stills.filter(
        (s) => s.group === group && s.combo.endsWith(size),
      );
      const ids = distinct(mine, (s) => s.id);
      const engines = distinct(mine, (s) => s.combo.split("-")[0]).sort();
      for (let from = 0; from < ids.length; from += PER_SHEET) {
        const part = ids.slice(from, from + PER_SHEET);
        const number = ids.length > PER_SHEET ? `-${from / PER_SHEET + 1}` : "";
        const name = `${size.split("x")[0]}-${group.toLowerCase().replace(/\W+/g, "-")}${number}`;
        jobs.push({
          out: join(out, "sheets", `${name}.png`),
          shows: mine.filter((s) => part.includes(s.id)).map((s) => s.scene),
          width: 236,
          title: `${group} · ${size}`,
          note: "Red: the audit has something to say about it, see index.md",
          rows: engines.map((engine) => ({
            label: engine,
            cells: part.map((id) => {
              const shot = mine.find(
                (s) => s.id === id && s.combo.startsWith(engine),
              );
              return {
                path: shot?.path,
                label: `${id} · ${mine.find((s) => s.id === id).title}`,
                bad: shot && troubles(shot.audit).length > 0,
              };
            }),
          })),
        });
      }
    }
  const stillSheets = jobs.map((job) => job.out);
  for (const id of distinct(films, (f) => f.id)) {
    const mine = films.filter((f) => f.id === id);
    jobs.push({
      out: join(out, "films", `${id}.png`),
      shows: mine.map((f) => f.scene),
      width: 172,
      title: `${id} · ${mine[0].title}`,
      note: "Time since the first touch. Frames between are picked evenly from the ones that differ.",
      rows: mine.map((f) => ({
        label: [
          f.combo,
          `${f.distinctFrames} different frames`,
          `changes from ${f.firstChangeMs ?? "–"} to ${f.lastChangeMs ?? "–"} ms`,
          `longest frame gap ${f.longestGapMs} ms`,
          ...Object.entries(f.drift).map(([n, d]) => `${n} ${d.most} px`),
        ].join(" · "),
        cells: f.shown,
      })),
    });
  }
  const filmSheets = jobs.slice(stillSheets.length).map((job) => job.out);
  for (const [folder, list] of [
    ["sheets", stillSheets],
    ["films", filmSheets],
  ])
    if (existsSync(join(out, folder)))
      for (const file of readdirSync(join(out, folder)))
        if (!list.includes(join(out, folder, file)))
          rmSync(join(out, folder, file));
  const waiting = jobs.filter(
    (job) => !existsSync(job.out) || job.shows.some((id) => played.has(id)),
  );
  await Promise.all(
    [1, 2, 3].map(async () => {
      for (let job; (job = waiting.shift());) await sheet(browser, job);
    }),
  );

  const failed = all.filter((r) => r.error);
  const checks = all.flatMap((r) =>
    r.checks.map((c) => ({ ...c, combo: r.combo })),
  );
  const wrong = new Map();
  for (const c of checks.filter((c) => !c.ok)) {
    const key = `${c.scene}: ${c.name}`;
    wrong.set(key, [
      ...(wrong.get(key) ?? []),
      `${c.combo}${c.detail ? ` (${c.detail})` : ""}`,
    ]);
  }
  const found = new Map();
  for (const s of stills)
    for (const { kind, list } of troubles(s.audit))
      for (const item of list) {
        const key = `${kind}: ${item}`;
        found.set(key, [...(found.get(key) ?? []), `${s.combo} ${s.id}`]);
      }
  const some = (where) =>
    where.length > 6
      ? `${where.slice(0, 5).join(", ")} and ${where.length - 5} more`
      : where.join(", ");
  const summary = `${all.length - failed.length} of ${all.length} scenes played · ${stills.length} stills · ${films.length} films · ${checks.filter((c) => c.ok).length} of ${checks.length} checks passed`;

  writeFileSync(
    join(out, "metrics.json"),
    `${JSON.stringify({ meta, results: paths(all, at) }, null, 1)}\n`,
  );
  const links = (list) => list.map((p) => `- [${at(p)}](${at(p)})`);
  writeFileSync(
    join(out, "index.md"),
    [
      "# Split builder captures",
      "",
      `**${summary}**`,
      "",
      `Build ${builds.join(", ")} · last run ${meta.at}, ${meta.seconds} s, load ${meta.load.join(" / ")} · ${Object.entries(
        meta.browsers,
      )
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")}`,
      ...(builds.length > 1
        ? ["", "**These pictures come from more than one build.**"]
        : []),
      "",
      "The keyboard is simulated by shrinking the visual viewport. 200 % is the root font size. Frame timings come from a shared machine and are only a hint.",
      "",
      "## Look at these",
      "",
      ...links(stillSheets),
      ...links(filmSheets),
      "",
      "Full-size originals are in `stills/<engine>-<size>/`, single frames in `frames/`, all numbers in `metrics.json`.",
      "",
      "## Not captured",
      "",
      ...(failed.length
        ? failed.map((r) => `- **${r.combo} ${r.scene}**: ${r.error}`)
        : ["Nothing is missing."]),
      "",
      "## Failed checks",
      "",
      ...(wrong.size
        ? [...wrong].map(([what, where]) => `- ${what} — ${where.join(", ")}`)
        : ["None."]),
      "",
      "## What the audit found",
      "",
      ...(found.size
        ? [...found].map(([what, where]) => `- ${what} — ${some(where)}`)
        : ["Nothing."]),
      "",
      "## Scenes",
      "",
      "| Scene | What it shows | Stills | Films |",
      "|---|---|---|---|",
      ...distinct(all, (r) => r.scene).map((id) => {
        const mine = all.filter((r) => r.scene === id);
        const ids = (key) =>
          distinct(
            mine.flatMap((r) => r[key]),
            (x) => x.id,
          ).join(", ");
        return `| ${id} | ${mine[0].title} | ${ids("stills")} | ${ids("films")} |`;
      }),
      "",
    ].join("\n"),
  );
  return { summary, failed: failed.length };
}
