// The heart of the gate runner: probes that must prove they can fail.
//
// A probe is one reader plus one judge. Before its result counts, the same
// reader and judge must have said "wrong" about a state that is wrong:
//   wrong(label)          the app itself is in a contrasting state right now
//                         (for example: still swapped, before Undo)
//   sabotage(label, ...)  the page is damaged on purpose, read, and mended
// A probe without such a witness is reported "unproven" and never as a pass.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { seedPage } from "../fixtures.mjs";
import { sampleMachineLoad } from "./stats.mjs";

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const short = (value) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text === undefined ? "undefined" : text.length > 900 ? `${text.slice(0, 900)}…` : text;
};

/** "S12.E I22.E" → [{ row: "S12", dim: "E" }, …] */
export const parseRows = (rows) =>
  rows.split(/\s+/).flatMap((part) => {
    const [row, dims] = part.split(".");
    return [...dims].map((dim) => ({ row, dim }));
  });

export class Tester {
  constructor({ page, cdp, env, server, fx, caseId, owner, evidenceDir, results, addStyle }) {
    Object.assign(this, { page, cdp, env, server, fx, caseId, owner, evidenceDir, results, addStyle });
    this.engine = env.engine;
    this.small = env.width < 360;
    this.fixture = "";
    this.probes = [];
  }

  // ---------------------------------------------------------------- driving
  /** Opens the app with a state the app's own modules made. */
  async seed(name, { draft, ...options } = {}) {
    const known = name === null ? null : this.fx.states[name];
    if (known === undefined) throw new Error(`No fixture "${name}"`);
    this.fixture = name === null ? "empty device" : `${name}: ${this.fx.how[name] ?? "see fixtures.mjs"}`;
    if (draft) this.fixture += `. In the builder, ${draft}: ${this.fx.draftHow[draft] ?? "see drafts.mjs"}`;
    await seedPage(this.page, this.server, {
      state: known,
      draft: draft ? this.fx.draftText(draft, known) : null,
      textScale: this.env.text ?? null,
      ...options,
    });
    await this.settle(120);
  }
  /** An empty device, past the question how to start and on the first of the
      four steps. Builds up to 0.9.0 begin there. */
  async steps(options) {
    await this.seed(null, options);
    const suggest = this.button(/^(Suggest a plan|Get a personalized split)$/);
    if (await suggest.count()) await this.tap(suggest, { settle: 500 });
  }
  /** Today with a workout still open. A fresh start leads into the workout. */
  async today(name) {
    await this.seed(name);
    const back = this.page.getByRole("button", { name: /^Today, workout/ });
    if (await back.count()) await this.tap(back, { settle: 700 });
  }
  button(name, root = this.page) {
    return root.getByRole("button", { name, exact: typeof name === "string" }).first();
  }
  sheet(name) {
    return name ? this.page.getByRole("dialog", { name }) : this.page.getByRole("dialog");
  }
  region(name) {
    return this.page.getByRole("region", { name });
  }
  /** Touches the middle of what is really on screen. Never a synthetic click. */
  async tap(target, { settle = 350, position } = {}) {
    const loc = typeof target === "string" || target instanceof RegExp ? this.button(target) : target.first();
    await loc.waitFor({ state: "attached", timeout: 5000 });
    await uncovered(this.page);
    const box = await hitBox(loc);
    if (box.scrolled) this.helped = (this.helped ?? 0) + 1;
    const x = box.x + box.width * (position?.[0] ?? 0.5);
    const y = box.y + box.height * (position?.[1] ?? 0.5);
    const covered = await loc.evaluate((el, [px, py]) => {
      const hit = document.elementFromPoint(px, py);
      const zone = el.closest("label") ?? el;
      return hit && (zone.contains(hit) || el.contains(hit)) ? null : (hit?.className || hit?.tagName || "nothing");
    }, [x, y]);
    if (covered) {
      await this.page.waitForTimeout(300); // a closing sheet still catches taps for 250 ms
    }
    await this.page.touchscreen.tap(x, y);
    if (settle) await this.settle(settle);
    return { x, y };
  }
  async tab(name) {
    await this.tap(this.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }));
  }
  async back() {
    await this.page.evaluate(() => history.back());
    await this.settle(450);
  }
  async settle(ms = 350) {
    await this.page.waitForTimeout(ms);
    await this.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  }
  async visible(loc, timeout = 5000) {
    await loc.first().waitFor({ state: "visible", timeout });
  }
  /** Waits until the app says that everything is stored. */
  async stored() {
    for (let i = 0; i < 60; i++) {
      if (await this.page.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true })))) return;
      await this.page.waitForTimeout(50);
    }
    throw new Error("The app never finished saving");
  }
  async reload() {
    await this.stored();
    await this.page.reload();
    await this.page.waitForFunction(() => document.querySelector("main"));
    await this.settle(500);
  }
  /** What is really in the database. */
  async db(key = "current") {
    return this.page.evaluate(
      (k) =>
        new Promise((done, fail) => {
          const open = indexedDB.open("formline");
          open.onerror = () => fail(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const get = db.transaction("snapshots").objectStore("snapshots").get(k);
            get.onsuccess = () => {
              db.close();
              done(get.result ?? null);
            };
          };
        }),
      key,
    );
  }
  async state() {
    await this.stored();
    return (await this.db())?.state ?? null;
  }
  async shot(name = "") {
    const file = `${this.owner}-${this.caseId}${name ? `-${name}` : ""}-${this.env.key}.png`.replace(/[^\w.-]+/g, "_");
    mkdirSync(this.evidenceDir, { recursive: true });
    await this.page.screenshot({ path: join(this.evidenceDir, file) }).catch(() => {});
    return `evidence/${file}`;
  }

  // ---------------------------------------------------------------- probing
  /**
   * rows   "S12.E I22.E"
   * judge  value → boolean, or { ok, note }, or { limit: "…" } for something
   *        this environment cannot settle
   */
  probe(id, rows, what, read, judge, options = {}) {
    const record = {
      id,
      case: this.caseId,
      owner: this.owner,
      env: this.env.key,
      rows: parseRows(rows),
      what,
      budget: options.budget ?? null,
      proxy: options.proxy ?? null,
      fixture: options.fixture ?? this.fixture,
      witnesses: [],
      status: "not-exercised",
      value: null,
      image: null,
    };
    this.results.push(record);
    const weigh = (value) => {
      const verdict = judge(value);
      return typeof verdict === "object" && verdict ? verdict : { ok: Boolean(verdict) };
    };
    // A witness may also come after the result, so this is asked every time.
    let passed = false;
    const finish = () => {
      if (!passed) return;
      record.status = record.witnesses.length && record.witnesses.every((w) => w.caught) ? "pass" : "unproven";
    };
    const probe = {
      record,
      wrong: async (label) => {
        const value = await read();
        const { ok, limit } = weigh(value);
        record.witnesses.push({ kind: "contrast", label, value: short(value), caught: !ok && !limit });
        finish();
        return probe;
      },
      sabotage: async (label, damage, mend) => {
        await damage();
        try {
          const value = await read();
          const { ok, limit } = weigh(value);
          record.witnesses.push({ kind: "sabotage", label, value: short(value), caught: !ok && !limit });
        } finally {
          await mend?.();
        }
        finish();
        return probe;
      },
      /** Feeds the judge a value that a wrong app would give. The weakest kind. */
      judgeOnly: (label, value) => {
        record.witnesses.push({ kind: "judge only", label, value: short(value), caught: !weigh(value).ok });
        finish();
        return probe;
      },
      now: async ({ within = 0, image = true } = {}) => {
        const until = Date.now() + within;
        let value;
        let verdict;
        for (;;) {
          value = await read();
          verdict = weigh(value);
          if (verdict.ok || Date.now() >= until) break;
          await this.page.waitForTimeout(60);
        }
        record.value = short(value);
        record.note = verdict.note ?? null;
        passed = verdict.ok && !verdict.limit;
        record.status = verdict.limit ? "environment-limit" : verdict.ok ? "pass" : "fail";
        if (verdict.limit) record.note = verdict.limit;
        record.load = sampleMachineLoad().load1m;
        finish();
        if (image) record.image = await this.shot(id);
        return verdict.ok;
      },
    };
    return probe;
  }

  /** Anchors: named things that may not move. Proven by moving one 3 px. */
  async anchors(id, rows, what, targets, { tolerance = 1, axis = "xy" } = {}) {
    const names = Object.keys(targets);
    const read = async () => {
      const out = {};
      for (const name of names) {
        const box = await targets[name].first().boundingBox().catch(() => null);
        out[name] = box && { x: r1(box.x), y: r1(box.y), h: r1(box.height) };
      }
      return out;
    };
    const pane = () => this.page.evaluate(() => (document.querySelector("dialog[open] .ui-panel-body") ?? document.querySelector(".fl-scroll, .fs-scroll, .wk-top"))?.scrollTop ?? 0);
    const from = await pane();
    const helped = this.helped;
    const before = await read();
    const missing = names.filter((n) => !before[n]);
    if (missing.length) throw new Error(`Anchor not on screen: ${missing.join(", ")}`);
    const compare = async () => {
      const after = await read();
      return Object.fromEntries(
        names.map((n) => [
          n,
          after[n]
            ? r1(Math.max(axis.includes("x") ? Math.abs(after[n].x - before[n].x) : 0, axis.includes("y") ? Math.abs(after[n].y - before[n].y) : 0))
            : "gone",
        ]),
      );
    };
    const probe = this.probe(id, rows, what, compare, (moved) => Object.values(moved).every((d) => typeof d === "number" && d <= tolerance), {
      budget: `≤ ${tolerance} px`,
    });
    const now = probe.now;
    probe.now = async (options) => {
      const ok = await now(options);
      const scrolled = r1((await pane()) - from);
      if (!ok && helped !== this.helped) probe.record.note = "The runner itself had to scroll to reach a control in between, so this says nothing about the app";
      else if (!ok && scrolled) probe.record.note = `The app itself had scrolled the pane by ${scrolled} px, which it does to bring a message into view`;
      return ok;
    };
    probe.prove = () =>
      probe.sabotage(
        `${names[0]} pushed 3 px down`,
        () => targets[names[0]].first().evaluate((el) => (el.style.translate = "0 3px")),
        () => targets[names[0]].first().evaluate((el) => (el.style.translate = "")),
      );
    return probe;
  }

  /**
   * The same, for every frame while something happens. `action` starts it.
   * Proven with a run in which the first target is pushed 3 px for 60 ms.
   */
  async film(id, rows, what, css, action, { ms = 700, tolerance = 1, optional = [] } = {}) {
    const run = async (act, shove) => {
      await this.page.evaluate(
        ({ css, ms, shove }) => {
          const frames = [];
          const found = Object.fromEntries(Object.entries(css).map(([k, s]) => [k, document.querySelector(s)]));
          const read = () =>
            Object.fromEntries(
              Object.entries(css).map(([k, s]) => {
                const el = found[k]?.isConnected ? found[k] : document.querySelector(s);
                const box = el?.getBoundingClientRect();
                return [k, box?.width ? [box.x, box.y] : null];
              }),
            );
          window.__film = { first: read(), frames, done: false };
          const start = performance.now();
          const first = Object.values(found)[0];
          if (shove) {
            setTimeout(() => (first.style.translate = "0 3px"), 60);
            setTimeout(() => (first.style.translate = ""), 160);
          }
          const look = () => {
            frames.push(read());
            if (performance.now() - start < ms) requestAnimationFrame(look);
            else window.__film.done = true;
          };
          requestAnimationFrame(look);
        },
        { css, ms: shove ? 300 : ms, shove },
      );
      await act?.();
      await this.page.waitForFunction(() => window.__film.done);
      return this.page.evaluate((optional) => {
        const { first, frames } = window.__film;
        const worst = {};
        for (const key of Object.keys(first)) {
          worst[key] = 0;
          for (const frame of frames) {
            if (!frame[key] || !first[key]) {
              if (!optional.includes(key)) worst[key] = "gone";
              if (worst[key] === "gone") break;
              continue;
            }
            worst[key] = Math.max(worst[key], Math.abs(frame[key][0] - first[key][0]), Math.abs(frame[key][1] - first[key][1]));
          }
          if (typeof worst[key] === "number") worst[key] = Math.round(worst[key] * 10) / 10;
        }
        return { frames: frames.length, worst };
      }, optional);
    };
    let value;
    const probe = this.probe(id, rows, what, async () => value, (v) => v.frames >= 5 && Object.values(v.worst).every((d) => typeof d === "number" && d <= tolerance), {
      budget: `≤ ${tolerance} px in every frame`,
    });
    value = await run(null, true);
    await probe.wrong("the first anchor pushed 3 px for 100 ms");
    value = await run(action, false);
    await probe.now();
    return probe;
  }

  /** Something worth knowing that no rule of §7 passes or fails. */
  async observe(id, rows, what, value, { proxy = null, image = true } = {}) {
    this.results.push({
      id, case: this.caseId, owner: this.owner, env: this.env.key, rows: parseRows(rows), what, budget: null, proxy,
      fixture: this.fixture, witnesses: [], status: "observed", value: short(value), load: sampleMachineLoad().load1m,
      image: image ? await this.shot(id) : null,
    });
  }

  /** What has focus, in words. */
  focus() {
    return this.page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return "nothing";
      return `${el.tagName.toLowerCase()} · ${(el.getAttribute("aria-label") || el.innerText || el.id || "").replace(/\s+/g, " ").trim().slice(0, 80)}`;
    });
  }
}

export const r1 = (n) => Math.round(n * 10) / 10;

/**
 * After a screen change the app lays a clear element over the last tap for up
 * to 300 ms, against double taps. Measured through it, a control seems dead.
 * Waits at most 1.5 s, so a cover that stays is still found.
 * `shell-next-tap` checks how long it lasts.
 */
export const uncovered = (page) => page.waitForFunction(() => !document.querySelector(".ui-tapped"), undefined, { timeout: 1500 }).catch(() => {});

/** The box a finger can use: a label for hidden inputs, else the control. */
export async function hitBox(loc) {
  const scrolled = await loc.evaluate((el) => {
    const zone = el.matches("input[type=radio], input[type=checkbox]") ? (el.closest("label") ?? el) : el;
    const box = zone.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    if (box.top < 0 || box.bottom > innerHeight || !hit || !(zone.contains(hit) || hit.contains(zone)))
      zone.scrollIntoView({ block: "center", inline: "nearest" });
    return Math.abs(zone.getBoundingClientRect().top - box.top) > 0.5;
  });
  const box = await loc.evaluate((el) => {
    const zone = el.matches("input[type=radio], input[type=checkbox]") ? (el.closest("label") ?? el) : el;
    const { x, y, width, height } = zone.getBoundingClientRect();
    return { x, y, width, height };
  });
  if (!(box.width > 0 && box.height > 0)) throw new Error("The control has no size");
  return { ...box, scrolled };
}

// -------------------------------------------------------------------- pixels
/** Decodes the 8-bit PNGs that browsers make. No packages needed. */
export function decodePng(buffer) {
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 4;
  const data = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString("latin1", at + 4, at + 8);
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[12]) throw new Error("Unexpected PNG");
      channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[body[9]];
    } else if (type === "IDAT") data.push(body);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y ? pixels[(y - 1) * stride + x] : 0;
      const c = y && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      pixels[y * stride + x] = (value + add) & 255;
    }
  }
  return { width, height, channels, pixels };
}

/** Share of pixels that changed by more than 2 of 255, and the mean new colour. */
export function comparePngs(a, b) {
  const [one, two] = [decodePng(a), decodePng(b)];
  if (one.width !== two.width || one.height !== two.height) return { changed: 1, blue: 0 };
  let changed = 0;
  let blue = 0;
  const n = one.width * one.height;
  for (let i = 0; i < n; i++) {
    const [p, q] = [i * one.channels, i * two.channels];
    const d = [0, 1, 2].map((c) => two.pixels[q + c] - one.pixels[p + c]);
    if (Math.max(...d.map(Math.abs)) > 2) {
      changed++;
      // Red falls much more than blue: the browser's own tap colour.
      if (d[2] - d[0] > 18) blue++;
    }
  }
  return { changed: Math.round((changed / n) * 1000) / 1000, blue: Math.round((blue / n) * 1000) / 1000 };
}
