// Browsers, one fresh phone per scene, and the hands that work it.

import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { importFromApp } from "../../v6/tools/lib/build.mjs";
import { audit } from "./audit.mjs";

/** Height of the phone's own keyboard, with its suggestion row. */
const KEYBOARD = { 844: 336, 568: 253 };

export async function launch(appDir, engine) {
  const pw = await importFromApp(appDir, "@playwright/test");
  if (engine === "chromium") {
    try {
      return await pw.chromium.launch({ channel: "chrome" });
    } catch {
      return await pw.chromium.launch();
    }
  }
  const executablePath =
    process.env.WEBKIT_EXECUTABLE ||
    join(homedir(), "Library/Caches/ms-playwright/webkit-2359/pw_run.sh");
  if (!existsSync(executablePath))
    throw new Error(`No WebKit at ${executablePath}. Set WEBKIT_EXECUTABLE.`);
  return pw.webkit.launch({ executablePath });
}

/** Runs before the app: failing storage, a pretend keyboard, a frame probe. */
function prepare({ scale }) {
  if (scale !== 1)
    addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    });

  // "draft" fails everything that is not the live plan, "plan" only the plan.
  // Tests that need a failure to outlive a reload set it before the app runs.
  window.__fail = null;
  window.__failed = 0;
  const refuse = (what) => {
    if (!window.__fail || window.__fail !== what) return;
    window.__failed++;
    throw new DOMException(
      "The quota has been exceeded.",
      "QuotaExceededError",
    );
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, key) {
    const live = this.name === "snapshots" && key === "current";
    refuse(live ? "plan" : "draft");
    return put.apply(this, arguments);
  };
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key) {
    if (/draft|split|builder/i.test(String(key))) refuse("draft");
    return setItem.apply(this, arguments);
  };

  // Phones lay the keyboard over the page and only shrink the visual viewport.
  let covered = 0;
  if (window.VisualViewport) {
    const real = Object.getOwnPropertyDescriptor(
      VisualViewport.prototype,
      "height",
    );
    if (real?.get)
      Object.defineProperty(VisualViewport.prototype, "height", {
        configurable: true,
        get() {
          return real.get.call(this) - covered;
        },
      });
  }
  window.__keyboard = (height) => {
    covered = height;
    document.getElementById("cap-keyboard")?.remove();
    if (height) {
      const keys = document.createElement("div");
      keys.id = "cap-keyboard";
      keys.setAttribute("aria-hidden", "true");
      keys.textContent = "simulated keyboard";
      keys.style.cssText = `position:fixed;inset:auto 0 0;height:${height}px;z-index:2147483647;background:#c9ccd3;color:#555;font:600 12px/1 system-ui;display:grid;place-items:center;pointer-events:none`;
      const top = [...document.querySelectorAll("dialog[open]")].at(-1);
      (top ?? document.body).append(keys);
    }
    window.visualViewport?.dispatchEvent(new Event("resize"));
  };

  // Where named things are, on every frame.
  const box = (el) => {
    if (!el.isConnected) return null;
    const r = el.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 100) / 100);
  };
  const watch = { on: false, things: {}, samples: [], touch: null };
  window.__watch = {
    add: (name, el) => (watch.things[name] = el),
    start() {
      watch.on = true;
      watch.samples = [];
      watch.touch = null;
      const frame = (at) => {
        if (!watch.on) return;
        const boxes = {};
        for (const name in watch.things) boxes[name] = box(watch.things[name]);
        // A sheet is not there yet when filming starts.
        const panel = document.querySelector("dialog[open] .ui-panel");
        const sheet = panel && Math.round(panel.getBoundingClientRect().top);
        watch.samples.push({ at, boxes, sheet });
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      return performance.timeOrigin + performance.now();
    },
    stop() {
      watch.on = false;
      const { samples, touch } = watch;
      watch.things = {};
      return { samples, touch };
    },
  };
  addEventListener("pointerdown", (e) => (watch.touch ??= e.timeStamp), {
    capture: true,
    passive: true,
  });
}

export class Phone {
  constructor({ browser, engine, size, server, out, film }) {
    Object.assign(this, { browser, engine, size, server, out, film });
    this.combo = `${engine}-${size.width}x${size.height}`;
    this.stills = [];
    this.films = [];
    this.checks = [];
    this.trail = [];
    this.spent = { settle: 0, still: 0, record: 0 };
  }

  async open({ storage, scale = 1, reduced = false } = {}) {
    this.context = await this.browser.newContext({
      viewport: { width: this.size.width, height: this.size.height },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: "light",
      reducedMotion: reduced ? "reduce" : "no-preference",
      locale: "en-US",
      timezoneId: "Asia/Kolkata",
      serviceWorkers: "block",
      ...(storage ? { storageState: storage } : {}),
    });
    await this.context.addInitScript(prepare, { scale });
    this.page = await this.context.newPage();
    this.page.setDefaultTimeout(6000);
    this.errors = [];
    this.page.on("pageerror", (e) => this.errors.push(e.message));
    if (storage)
      await this.page.goto(`${this.server.url}#/today`, {
        waitUntil: "domcontentloaded",
      });
  }

  close = () => this.context?.close().catch(() => {});
  storage = () => this.context.storageState({ indexedDB: true });

  /** The first of several ways to name one thing that is on screen now. */
  async find(ways, { timeout = 6000 } = {}) {
    const list = [ways]
      .flat()
      .map((w) => (typeof w === "function" ? w(this.page) : w));
    const any = list.slice(1).reduce((all, l) => all.or(l), list[0]);
    await any.filter({ visible: true }).first().waitFor({ timeout });
    for (const way of list) {
      const here = way.filter({ visible: true }).first();
      if (await here.count()) return here;
    }
    throw new Error("It went away while being looked for");
  }
  has = async (ways, timeout = 700) => {
    try {
      return await this.find(ways, { timeout });
    } catch {
      return null;
    }
  };

  /** Waits for this or for one of `others`, and says whether it is this. */
  async shows(ways, others) {
    await this.find([ways, others].flat());
    for (const way of [ways].flat())
      if (await way(this.page).filter({ visible: true }).count()) return true;
    return false;
  }

  /** One real touch in the middle of what answers it. */
  async tap(ways, name = "") {
    const loc = await this.find(ways);
    this.trail.push(name || String(loc));
    await loc.scrollIntoViewIfNeeded();
    // Nobody aims at a thing that is still on its way.
    await loc.evaluate(async (el) => {
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const where = () => JSON.stringify(el.getBoundingClientRect());
      for (let was = "", i = 0; was !== where() && i < 60; i++) {
        was = where();
        await frame();
        await frame();
      }
    });
    const at = await loc.boundingBox();
    if (!at) throw new Error(`Nothing to touch: ${name || loc}`);
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    const covered = await loc.evaluate(
      (el, [x, y]) => {
        const hit = document.elementFromPoint(x, y);
        if (!hit || el.contains(hit) || hit.closest("label")?.contains(el))
          return "";
        return `${hit.tagName.toLowerCase()}.${hit.className}`;
      },
      [x, y],
    );
    if (covered) throw new Error(`${name || loc} is under ${covered}`);
    await this.page.touchscreen.tap(x, y);
    return { x, y, loc };
  }

  /** Ends when nothing moves: no running animation, two equal frames. */
  async settle() {
    const since = performance.now();
    await this.page.waitForFunction(
      () =>
        document.getAnimations().every((a) => {
          const end = a.effect?.getComputedTiming().endTime;
          return a.playState !== "running" || end === Infinity;
        }),
      null,
      { timeout: 5000 },
    );
    await this.page.evaluate(async () => {
      await document.fonts?.ready;
      const look = () =>
        [...document.querySelectorAll("button, h1, h2, input, main")]
          .map((el) => {
            const r = el.getBoundingClientRect();
            return `${r.x},${r.y},${r.width},${r.height}`;
          })
          .join("|");
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      let before = look();
      for (let same = 0, i = 0; same < 3 && i < 120; i++) {
        await frame();
        const now = look();
        same = now === before ? same + 1 : 0;
        before = now;
      }
    });
    this.spent.settle += performance.now() - since;
  }

  async keyboard(up) {
    await this.page.evaluate(
      (h) => window.__keyboard(h),
      up
        ? (KEYBOARD[this.size.height] ?? Math.round(this.size.height * 0.42))
        : 0,
    );
    await this.settle();
  }
  keyboardTop = () =>
    this.size.height -
    (KEYBOARD[this.size.height] ?? Math.round(this.size.height * 0.42));

  fail = (what) => this.page.evaluate((w) => (window.__fail = w), what);

  check(name, ok, detail = "") {
    this.checks.push({ scene: this.scene, name, ok: Boolean(ok), detail });
  }
  focused = () =>
    this.page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return "body";
      const name =
        el.getAttribute("aria-label") || el.innerText || el.value || "";
      return `${el.tagName.toLowerCase()} “${name.replace(/\s+/g, " ").trim().slice(0, 60)}”`;
    });

  async still(id, title, { group = "", measure = true } = {}) {
    await this.settle();
    const path = join(this.out, "stills", this.combo, `${id}.png`);
    mkdirSync(dirname(path), { recursive: true });
    const since = performance.now();
    await this.page.screenshot({ path });
    this.stills.push({
      id,
      title,
      group,
      combo: this.combo,
      path,
      focus: await this.focused(),
      audit: measure ? await this.page.evaluate(audit) : null,
    });
    this.spent.still += performance.now() - since;
  }

  /**
   * Films `act`. `still` names what may not move by more than 1 px, and
   * `follow` what is only reported.
   */
  async record(id, title, act, { still = {}, follow = {}, done } = {}) {
    await this.settle();
    const names = { ...follow, ...still };
    for (const [name, ways] of Object.entries(names)) {
      const loc = await this.has(ways, 1500);
      if (!loc) {
        if (name in still)
          this.check(`${id}: ${name} found`, false, "not on screen");
        continue;
      }
      await loc.evaluate((el, name) => window.__watch.add(name, el), name);
    }
    const taken = await this.film.record(this, async () => {
      await act();
      if (done) await this.find(done);
      await this.settle();
    });
    const drift = {};
    const first = taken.samples[0]?.boxes ?? {};
    for (const name of Object.keys(first)) {
      const from = first[name];
      if (!from) continue;
      const rows = taken.samples.map((s) => s.boxes[name]);
      const moved = (row, axes) =>
        row ? Math.max(...axes.map((i) => Math.abs(row[i] - from[i]))) : 0;
      drift[name] = {
        most: Math.max(...rows.map((r) => moved(r, [0, 1]))),
        end: moved(rows.at(-1), [0, 1]),
        size: Math.max(...rows.map((r) => moved(r, [2, 3]))),
        gone: rows.some((r) => !r),
      };
      if (name in still)
        this.check(
          `${id}: ${name} stays put`,
          drift[name].most <= 1 && !drift[name].gone,
          `${drift[name].most} px${drift[name].gone ? ", replaced" : ""}`,
        );
    }
    // It may slide in and out, but never past the place where it rests. One that
    // changes its height stays between where it was and where it rests.
    const tops = taken.samples.map((s) => s.sheet);
    const there = (top) => top !== null && top !== undefined;
    const ends = [tops[0], tops.at(-1)].filter(there);
    if (ends.length) {
      const high = Math.min(...ends);
      const low = ends.length === 2 ? Math.max(...ends) : Infinity;
      const seen = tops.filter(there);
      this.check(
        `${id}: the sheet does not overshoot`,
        seen.every((top) => top >= high - 1 && top <= low + 1),
        `rests at ${ends.at(-1)}, highest ${Math.min(...seen)}, lowest ${Math.max(...seen)}`,
      );
    }
    const gaps = taken.samples
      .slice(1)
      .map((s, i) => s.at - taken.samples[i].at);
    this.films.push({
      id,
      title,
      combo: this.combo,
      frames: taken.frames,
      drift,
      longestGapMs: Math.round(Math.max(0, ...gaps)),
      gapsOver34ms: gaps.filter((g) => g > 34).length,
      frameCount: taken.samples.length,
    });
  }
}
