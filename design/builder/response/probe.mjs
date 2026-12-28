// What runs inside the page. Each function is sent there whole, so none of
// them can use anything from outside itself.

/**
 * Installed before the app. Times come from the events' own timestamps. What
 * is on screen is only known as far as the next animation frame, so every
 * result is a proxy for a drawn frame, not a measurement of one.
 */
export function install() {
  const P = (window.__probe = { slow: 0 });
  const long = [];
  P.canLong = !!PerformanceObserver.supportedEntryTypes?.includes("longtask");
  if (P.canLong)
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) long.push([e.startTime, e.duration]);
    }).observe({ type: "longtask" });

  const text = (s) => document.querySelector(s)?.textContent ?? "";
  const states = {
    standing: (id) =>
      document.querySelector(`.sb-row[data-item="${id}"]`)?.dataset.standing,
    day: () =>
      [...document.querySelectorAll(".sb-days button")].findIndex((b) =>
        b.hasAttribute("data-chosen"),
      ) + 1,
    sheet: () => text("dialog[open] h2"),
    sets: () => text("dialog[open] .ui-stepper output"),
    order: () =>
      [...document.querySelectorAll(".bd-lift > b")]
        .map((b) => b.textContent)
        .join(" | "),
  };
  P.read = (state, arg) => states[state](arg);

  /** How much of a sheet is still below the edge, 0 at rest and 1 when gone. */
  P.away = () => {
    const panel = [
      ...document.querySelectorAll(
        "dialog[open] > .ui-panel, .is-leaving > .ui-panel",
      ),
    ].at(-1);
    if (!panel) return null;
    const y = new DOMMatrix(getComputedStyle(panel).transform).m42;
    return Math.round((y / panel.offsetHeight) * 100) / 100;
  };

  let run = null;
  const during = (type, act) =>
    addEventListener(type, (e) => run && act(e), {
      capture: true,
      passive: true,
    });
  during("pointerdown", (e) => {
    run.downs.push(e.timeStamp);
    if (run.track) run.away.push(P.away());
  });
  during("pointerup", (e) => run.ups.push(e.timeStamp));
  during("click", () => {
    run.clicks++;
    // Only for the control series, which has to come out slow.
    const until = performance.now() + P.slow;
    while (performance.now() < until);
  });

  /** Watches from now until the wanted state is there and nothing moves. */
  P.arm = ({ state, arg, want, taps, target, track }) => {
    const read = () => states[state](arg);
    const el = document.elementFromPoint(target.x, target.y).closest("button");
    const top = () => el.getBoundingClientRect().top;
    const from = top();
    const mine = (run = {
      ...{ downs: [], ups: [], clicks: 0, frames: [], away: [], tops: [] },
      ...{ tint: null, dom: null, done: null, seen: [], was: read(), track },
    });
    const accepted = () => mine.clicks >= taps && read() === want;
    let last = mine.was;
    const changes = new MutationObserver(() => {
      const now = read();
      if (now === last) return;
      mine.seen.push((last = now));
      if (accepted()) mine.dom ??= performance.now();
    });
    changes.observe(document.body, {
      ...{ subtree: true, childList: true },
      ...{ characterData: true, attributes: true },
    });
    P.finished = new Promise((resolve) => {
      const began = performance.now();
      let tinted = false;
      let done = false;
      let calm = 0;
      const tick = (at) => {
        mine.frames.push(at);
        // The frame after the one that found it is the first that can show it.
        if (tinted) mine.tint ??= at;
        if (done) mine.done ??= at;
        tinted ||= mine.downs.length > 0 && el.hasAttribute("data-pressed");
        done ||= accepted();
        if (track) {
          const panel = document.querySelector("dialog[open] > .ui-panel");
          if (panel) mine.tops.push(panel.getBoundingClientRect().top);
        }
        const moving = document.getAnimations().some((a) => {
          const end = a.effect?.getComputedTiming().endTime;
          return a.playState === "running" && end !== Infinity;
        });
        calm = mine.done !== null && !moving ? calm + 1 : 0;
        const late = performance.now() - began > 6000;
        if (calm < 3 && !late) return void requestAnimationFrame(tick);
        changes.disconnect();
        run = null;
        const start = mine.downs[0] ?? began;
        resolve({
          ...mine,
          final: read(),
          drift: el.isConnected ? Math.abs(top() - from) : null,
          long: long.filter(([s, d]) => s + d >= start).map(([, d]) => d),
          canLong: P.canLong,
        });
      };
      requestAnimationFrame(tick);
    });
    // Two frames are seen before the finger comes.
    return new Promise((ready) =>
      requestAnimationFrame(() => requestAnimationFrame(() => ready())),
    );
  };
}

/** The middle of a control, once it holds still and a finger would reach it. */
export async function reachable(el) {
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  let was = "";
  for (const began = performance.now(); performance.now() - began < 5000;) {
    const { x, y, width, height } = el.getBoundingClientRect();
    const at = { x: x + width / 2, y: y + height / 2 };
    const now = `${x},${y},${width},${height}`;
    if (now === was && el.contains(document.elementFromPoint(at.x, at.y)))
      return at;
    was = now;
    await frame();
  }
  throw new Error(`Out of reach: ${el.textContent || el.ariaLabel}`);
}

/** Resolves on the first frame on which a sheet is part of the way in. */
export async function partlyIn() {
  for (const began = performance.now(); performance.now() - began < 3000;) {
    const away = window.__probe.away();
    if (away !== null && away < 0.8) return;
    await new Promise((r) => requestAnimationFrame(r));
  }
  throw new Error("No sheet came in");
}

/** Resolves on the first frame on which this spot belongs to the control. */
export async function uncovered(el, { x, y }) {
  for (const began = performance.now(); performance.now() - began < 3000;) {
    if (el.contains(document.elementFromPoint(x, y))) return;
    await new Promise((r) => requestAnimationFrame(r));
  }
  throw new Error("It stayed covered");
}

/** Every control that can be touched now, and those outside the safe area. */
export function audit({ top, bottom }) {
  const sheet = [...document.querySelectorAll("dialog[open]")].at(-1);
  const found = [];
  for (const el of (sheet ?? document).querySelectorAll("button, input")) {
    const own = el.getBoundingClientRect();
    let [from, to] = [own.top, own.bottom];
    // A sheet lies above the pane it was written in, which cannot cut it.
    for (let up = el.parentElement; up && up !== sheet; up = up.parentElement) {
      if (getComputedStyle(up).overflowY === "visible") continue;
      const box = up.getBoundingClientRect();
      [from, to] = [Math.max(from, box.top), Math.min(to, box.bottom)];
    }
    if (to - from < 1 || !own.width) continue;
    const hit = document.elementFromPoint(
      own.left + own.width / 2,
      (from + to) / 2,
    );
    if (!hit || !el.contains(hit)) continue;
    const name = (el.ariaLabel || el.textContent || el.type).slice(0, 50);
    const [width, height] = [own.width, own.height];
    found.push({ name, top: from, bottom: to, width, height });
  }
  const end = innerHeight - bottom;
  const panel = sheet?.querySelector(".ui-panel").getBoundingClientRect();
  return {
    controls: found.length,
    highest: Math.min(...found.map((f) => f.top)),
    lowest: Math.max(...found.map((f) => f.bottom)),
    outside: found.filter((f) => f.top < top - 0.5 || f.bottom > end + 0.5),
    small: found.filter((f) => f.width < 43.95 || f.height < 43.95),
    sheet: panel && { top: panel.top, bottom: panel.bottom },
  };
}
