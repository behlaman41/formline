// Whole-screen checks: targets, hits, names, contrast, travel. Every one is
// proven on the very screen it judges, by damaging that screen and reading it
// again with the same code.

import { uncovered } from "./kit.mjs";

export const TARGET_RULE =
  "A target is the area that really answers a touch, found by walking outward from the control’s centre with elementFromPoint, so padding and invisible hit areas count and anything lying on top does not. It must reach 44 × 44 CSS px (0.5 px allowed for rounding). Corners: a point is taken on each corner’s 45° line, 1 px inside the drawn curve, so a square corner is tested 1 px in and a pill where its curve really is. If a rounded card clips the control, the card’s curve counts too. Middle and four corners must all answer with the control itself or something inside it. An ancestor answering is a miss. A text field whose own element is too small is measured again with real touches: every point that opens the field counts, so a tappable box around it does too. In a pane that scrolls, a point counts as answering if it does so at one of six places a finger can scroll it to, so a bar that sticks to the top of the pane does not count against what can be scrolled clear of it.";

/** Runs in the page. `only` limits the walk to one marked control (for proofs). */
async function inPageAudit({ only }) {
  const drawn = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const root = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
  const parse = (text) => {
    const m = text?.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?/);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    const s = text?.match(/color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+))?/);
    if (s) return [s[1] * 255, s[2] * 255, s[3] * 255, s[4] === undefined ? 1 : +s[4]];
    return null;
  };
  const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = (c) => {
    const [r, g, b] = c.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
  };
  const background = (el) => {
    const layers = [];
    let image = false;
    for (let at = el; at; at = at.parentElement) {
      const cs = getComputedStyle(at);
      if (cs.backgroundImage !== "none") image = true;
      const c = parse(cs.backgroundColor);
      if (c && c[3] > 0.004) {
        layers.push(c);
        if (c[3] > 0.998) break;
      }
      if (at.tagName === "DIALOG") break;
    }
    return { colour: layers.reverse().reduce((b, f) => over(f, b), [255, 255, 255, 1]), image };
  };
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 3 || box.height < 3) return false;
    return el.checkVisibility
      ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })
      : getComputedStyle(el).visibility !== "hidden";
  };
  const hidden = (el) => el.closest('[aria-hidden="true"], [inert]');
  const label = (el) =>
    (el.getAttribute("aria-label") || el.innerText || el.closest("label")?.innerText || el.getAttribute("placeholder") || el.className?.toString() || el.tagName)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
  const scrollerOf = (el) => {
    // Never the page behind an open sheet.
    for (let at = el.parentElement; at && at.tagName !== "DIALOG"; at = at.parentElement)
      if (/auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight + 1) return at;
    return null;
  };

  /** All of them, from the nearest outwards. Large text can make a page scroll that has a list of its own. */
  const scrollersOf = (el) => {
    const all = [];
    for (let at = scrollerOf(el); at; at = scrollerOf(at)) all.push(at);
    return all;
  };

  const out = { fields: [], targets: 0, small: [], corners: [], limits: [], names: [], text: 0, faint: [], unsure: 0, bounds: 0, dim: [], inline: [], cut: [] };
  const controls = [
    ...root.querySelectorAll(
      "a[href], button, summary, input:not([type=hidden]):not([type=file]), select, textarea, [role=button], [role=link], [role=switch], [role=slider]",
    ),
  ];
  const seen = new Set();
  const places = new Map([...document.querySelectorAll("*")].filter((el) => el.scrollTop).map((el) => [el, el.scrollTop]));
  for (const el of controls) {
    if (only && !el.matches("[data-gate-only]") && !el.closest("[data-gate-only]")) continue;
    const zone = el.closest("label") ?? el;
    if (seen.has(zone)) continue;
    seen.add(zone);
    if (!shown(zone) || hidden(zone)) continue;
    out.targets++;
    const name =
      el.getAttribute("aria-label") ||
      (el.getAttribute("aria-labelledby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
        .trim() ||
      [...(el.labels ?? [])].map((l) => l.textContent).join(" ").trim() ||
      (el.matches("input, select, textarea") ? "" : el.textContent.trim()) ||
      el.title;
    if (!name) out.names.push(`${el.tagName.toLowerCase()}.${el.className}`);
    // Out of view: bring it to where a thumb would.
    const lies = zone.getBoundingClientRect();
    const pane = scrollerOf(zone);
    const edge = pane?.getBoundingClientRect();
    if (lies.top < Math.max(0, edge?.top ?? 0) || lies.bottom > Math.min(innerHeight, edge?.bottom ?? innerHeight))
      zone.scrollIntoView({ block: "center", inline: "nearest" });
    const slider = el.closest(".fl-slider");
    // The button that empties a field lies in it on purpose.
    const inField = (hit) => el.matches("input") && Boolean(hit.closest("button")?.parentElement.contains(el)) && hit.closest("button").getBoundingClientRect().width < el.getBoundingClientRect().width / 2;
    const mine = (x, y) => {
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (zone.contains(hit) || inField(hit) || (slider && slider.contains(hit) && !hit.contains(zone)) || hit.closest("label")?.contains(el) || [...(el.labels ?? [])].some((l) => l.contains(hit))));
    };
    const outer = scrollersOf(zone).slice(1);
    /** Brings one point of the control to where it answers, by scrolling the
     * page around its list as well. Leaves everything there if it does. */
    const expose = (dx, dy, room = 0) => {
      const tops = [pane, ...outer].map((p) => [p, p.scrollTop]);
      let bar = false;
      for (const page of outer)
        for (const share of [0, 0.5, 1]) {
          page.scrollTop = share * (page.scrollHeight - page.clientHeight);
          const view = pane.getBoundingClientRect();
          for (const part of [0.5, 0.3, 0.1, 0.02, 0.7, 0.9, 0.98]) {
            pane.scrollTop += zone.getBoundingClientRect().top + dy - (view.top + view.height * part);
            const now = zone.getBoundingClientRect();
            // With `room`, as much above and below it must answer as well.
            if ([0, -room, room].every((by) => mine(now.left + dx, now.top + dy + by))) return true;
            bar ||= underBar(now.left + dx, now.top + dy);
          }
        }
      tops.forEach(([p, top]) => (p.scrollTop = top));
      return bar ? "bar" : false;
    };
    // Desktop WebKit lays a scroll bar over the last pixels of a pane.
    const bars = scrollersOf(zone);
    const underBar = (x, y) => !window.chrome && bars.some((bar) => document.elementFromPoint(x, y) === bar && x > bar.getBoundingClientRect().right - 18 && x < zone.getBoundingClientRect().right);
    {
      const b = zone.getBoundingClientRect();
      const [x, y, room] = [b.x + b.width / 2, b.y + b.height / 2, Math.min(23.5, b.height / 2 - 1)];
      if (outer.length && ![0, -room, room].every((by) => mine(x, y + by)) && expose(b.width / 2, b.height / 2, room) !== true) expose(b.width / 2, b.height / 2);
    }
    const box = zone.getBoundingClientRect();
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    let hidden16 = false;
    const walk = (dx, dy) => {
      let n = 0;
      for (; n < 24; n += 0.5) {
        const [x, y] = [cx + dx * (n + 0.5), cy + dy * (n + 0.5)];
        if (mine(x, y)) continue;
        if (!underBar(x, y)) break;
        hidden16 = true;
      }
      return n;
    };
    // 24 px each way is enough to know that 44 is reached.
    const width = Math.min(48, walk(-1, 0) + walk(1, 0));
    const height = Math.min(48, walk(0, -1) + walk(0, 1));
    const flowing = el.tagName === "A" && getComputedStyle(el).display === "inline";
    if (width < 43.5 || height < 43.5) {
      const line = `${label(el)} (${width} × ${height})`;
      (flowing ? out.inline : out.small).push(line);
      if (!only && !el.disabled && el.matches("textarea, input:is([type=text], [type=search], [type=email], [type=tel], [type=number], :not([type]))")) {
        el.setAttribute("data-gate-field", line);
        out.fields.push(line);
      }
    }
    if (hidden16) out.limits.push(`${label(el)} · part of its width`);
    // What is really drawn: its own curves, and those of any box that clips it.
    const px = (v, whole) => (v.endsWith("%") ? (parseFloat(v) / 100) * whole : parseFloat(v)) || 0;
    const shapeOf = (node, clips) => {
      const cs = getComputedStyle(node);
      // A box clips at the inner edge of its border.
      const edge = clips ? node.clientTop : 0;
      const o = node.getBoundingClientRect();
      const b = new DOMRect(o.x + edge, o.y + edge, o.width - 2 * edge, o.height - 2 * edge);
      const r = ["TopLeft", "TopRight", "BottomLeft", "BottomRight"].map((k) => {
        const [v, w = v] = cs[`border${k}Radius`].split(" ");
        return Math.min(Math.max(px(v, b.width), px(w, b.height)), b.width / 2, b.height / 2) - edge;
      });
      return { b, r };
    };
    const shapes = [shapeOf(zone)];
    for (let at = zone.parentElement; at && at !== root; at = at.parentElement)
      if (/hidden|clip|auto|scroll/.test(getComputedStyle(at).overflowX)) shapes.push(shapeOf(at, true));
    const inside = ({ b, r }, x, y) => {
      if (x < b.left + 1 || x > b.right - 1 || y < b.top + 1 || y > b.bottom - 1) return false;
      const corner = (cx, cy, rad) => Math.hypot(x - cx, y - cy) <= rad - 1;
      if (x < b.left + r[0] && y < b.top + r[0]) return corner(b.left + r[0], b.top + r[0], r[0]);
      if (x > b.right - r[1] && y < b.top + r[1]) return corner(b.right - r[1], b.top + r[1], r[1]);
      if (x < b.left + r[2] && y > b.bottom - r[2]) return corner(b.left + r[2], b.bottom - r[2], r[2]);
      if (x > b.right - r[3] && y > b.bottom - r[3]) return corner(b.right - r[3], b.bottom - r[3], r[3]);
      return true;
    };
    const cornerAt = (sx, sy) => {
      const [x0, y0] = [sx < 0 ? box.left : box.right, sy < 0 ? box.top : box.bottom];
      let k = 1;
      while (k < 22 && !shapes.every((s) => inside(s, x0 - sx * k, y0 - sy * k))) k += 0.5;
      return [x0 - sx * k, y0 - sy * k];
    };
    const points = [
      ["middle", cx, cy],
      ["top left", ...cornerAt(-1, -1)],
      ["top right", ...cornerAt(1, -1)],
      ["bottom left", ...cornerAt(-1, 1)],
      ["bottom right", ...cornerAt(1, 1)],
    ];
    const clear = (x, y) => {
      if (!pane || !/auto|scroll/.test(getComputedStyle(pane).overflowY)) return false;
      const start = pane.scrollTop;
      const view = pane.getBoundingClientRect();
      let ok = false;
      for (const part of [0.5, 0.05, 0.25, 0.75, 0.95, 1]) {
        pane.scrollTop = start + y - (view.top + view.height * part - (part === 1 ? 2 : 0));
        if (mine(x, y + zone.getBoundingClientRect().top - box.top)) {
          ok = true;
          break;
        }
      }
      pane.scrollTop = start;
      if (ok || !outer.length) return ok;
      const tops = [pane, ...outer].map((p) => [p, p.scrollTop]);
      ok = expose(x - box.left, y - box.top);
      tops.forEach(([p, top]) => (p.scrollTop = top));
      return ok;
    };
    for (const [where, x, y] of points) {
      const reached = mine(x, y) || clear(x, y);
      if (reached === true) continue;
      const hit = document.elementFromPoint(x, y);
      const line = `${label(el)} · ${where} → ${hit ? `${hit.tagName.toLowerCase()}.${String(hit.className?.baseVal ?? hit.className).split(" ")[0]}` : "outside the window"}`;
      if (reached === "bar" || underBar(x, y)) out.limits.push(line);
      else out.corners.push(line);
    }
  }
  if (!only)
    for (const el of document.querySelectorAll("*")) if (el.scrollTop !== (places.get(el) ?? 0)) el.scrollTop = places.get(el) ?? 0;

  // Text, including placeholders. Composited colours, not pixels.
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const done = new Set();
  const weigh = (el, colour, words) => {
    const c = parse(colour);
    if (!c || !words) return;
    const { colour: bg, image } = background(el);
    let opacity = 1;
    for (let at = el; at && at !== root.parentElement; at = at.parentElement) opacity *= +getComputedStyle(at).opacity;
    if (opacity < 0.05) return;
    out.text++;
    const r = ratio(over([c[0], c[1], c[2], c[3] * opacity], bg), bg);
    if (r < 4.5) {
      if (image) out.unsure++;
      else out.faint.push(`“${words.slice(0, 32)}” ${r}:1`);
    }
  };
  while (texts.nextNode()) {
    const words = texts.currentNode.textContent.trim();
    const el = texts.currentNode.parentElement;
    if (!words || done.has(el) || !shown(el) || el.closest("script, style, [class$='-sr']")) continue;
    done.add(el);
    for (let at = el, i = 0; at && i < 3 && at !== root; at = at.parentElement, i++) {
      const cs = getComputedStyle(at);
      if (cs.display === "inline" || !/hidden|clip/.test(cs.overflowX + cs.overflowY)) continue;
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      const box = at.getBoundingClientRect();
      const long = [...range.getClientRects()].some(
        (r) => r.width > 1 && (r.right > box.right + 2 || r.left < box.left - 2 || (r.bottom > box.bottom + 5 && /hidden|clip/.test(cs.overflowY))),
      );
      if (long && box.width > 4 && box.height > 4) out.cut.push(`“${words.slice(0, 40)}”`);
      break;
    }
    weigh(el, getComputedStyle(el).color, words);
  }
  for (const el of root.querySelectorAll("input, textarea"))
    if (shown(el) && el.placeholder && !el.value) weigh(el, getComputedStyle(el, "::placeholder").color, el.placeholder);
    else if (shown(el) && el.value && /text|search|number|email|tel/.test(el.type) && +getComputedStyle(el).opacity > 0.1) weigh(el, getComputedStyle(el).color, el.value);

  // Fields need a boundary or a fill that can be told apart from what is behind.
  for (const el of root.querySelectorAll("input:is([type=text], [type=search], :not([type])), textarea, select")) {
    if (!shown(el) || hidden(el)) continue;
    let best = 0;
    for (let at = el, i = 0; at && i < 3; at = at.parentElement, i++) {
      if (!at.parentElement) break;
      const cs = getComputedStyle(at);
      const behind = background(at.parentElement).colour;
      best = Math.max(best, ratio(background(at).colour, behind));
      for (const side of ["Bottom", "Top"])
        if (parseFloat(cs[`border${side}Width`]) >= 0.5 && cs[`border${side}Style`] !== "none") {
          const c = parse(cs[`border${side}Color`]);
          if (c) best = Math.max(best, ratio(over(c, behind), behind));
        }
      const ring = cs.boxShadow !== "none" && parse(cs.boxShadow);
      if (ring) best = Math.max(best, ratio(over(ring, behind), behind));
    }
    out.bounds++;
    if (best < 3) out.dim.push(`${label(el)} ${best}:1`);
  }

  // Sideways overflow, and how far things really scroll.
  const wide = [];
  for (const el of root.querySelectorAll("*")) {
    const box = el.getBoundingClientRect();
    if (box.width < 3 || box.height < 3 || (box.right <= innerWidth + 1 && box.left >= -1) || !shown(el)) continue;
    // Hidden overflow is no excuse: words or controls out there are lost.
    // The words themselves count, not the room around them or a dot between two.
    const matters = el.matches("button, a, input, select, summary") || [...el.childNodes].some((n) => {
      if (n.nodeType !== 3 || !/[\p{L}\p{N}]/u.test(n.textContent)) return false;
      const range = document.createRange();
      range.selectNodeContents(n);
      return [...range.getClientRects()].some((r) => r.width > 1 && (r.right > innerWidth + 1 || r.left < -1));
    });
    let swipes = false;
    for (let at = el.parentElement; at && at !== document.documentElement; at = at.parentElement)
      if (/auto|scroll/.test(getComputedStyle(at).overflowX) && at.scrollWidth > at.clientWidth + 1 && /auto|scroll/.test(at.style.overflowX || "")) swipes = true;
    if (matters && !swipes && !el.closest("[class$='-sr']")) wide.push(`${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(" ")[0]}`);
  }
  const page = document.scrollingElement;
  const was = page.scrollTop;
  page.scrollTop = 400;
  const travel = page.scrollTop;
  page.scrollTop = was;
  const panes = [];
  for (const el of root.querySelectorAll("*")) {
    const open = /auto|scroll/.test(getComputedStyle(el).overflowY);
    if (!(open || el.matches(".fl-scroll, .fs-scroll, .wk-top")) || el.clientHeight < 40 || !shown(el)) continue;
    const before = el.scrollTop;
    // A pane that is locked while everything fits has no travel for a finger.
    if (open) el.scrollTop = 1e6;
    // Parts laid out late make the pane longer: go on until its end stays put.
    if (open && el.scrollTop)
      for (let i = 0, still = 0, end = ""; i < 60 && still < 4; i++) {
        await drawn();
        el.scrollTop = 1e6;
        const now = [el.scrollTop, el.scrollHeight].join();
        still = now === end ? still + 1 : 0;
        end = now;
      }
    const far = el.scrollTop;
    const frame = el.getBoundingClientRect();
    // The last thing a person can see or use inside it.
    let last = 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      let box;
      if (node.nodeType === 3) {
        if (!node.textContent.trim() || !shown(node.parentElement)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        box = range.getBoundingClientRect();
      } else if (node.matches("button, input, select, a, summary, svg, img") && shown(node)) box = node.getBoundingClientRect();
      else continue;
      if (box.height > 1 && box.width > 1) last = Math.max(last, box.bottom - frame.top);
    }
    el.scrollTop = before;
    const bottom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gate-inset")) || 0;
    panes.push({
      pane: String(el.className).split(" ")[0],
      height: el.clientHeight,
      travel: Math.round(far),
      // Scrolled to the end, how much emptiness is under the last thing.
      blank: Math.round(el.clientHeight - last - bottom),
      // Overflow that no finger can reach is judged by what lies in it ("wide", "cut").
      sideways: /hidden|clip/.test(getComputedStyle(el).overflowX) ? 0 : el.scrollWidth - el.clientWidth,
    });
  }
  return { ...out, wide: [...new Set(wide)].slice(0, 8), sideways: page.scrollWidth - innerWidth, travel, panes };
}

const list = (items) => (items.length ? items.slice(0, 12) : "none");

/**
 * All whole-screen probes for the screen that is open now.
 * `row` is its scorecard row, `also` further rows for the targets ("I12").
 */
export async function auditScreen(t, name, row, { also = [], scrolls = false } = {}) {
  const read = async (only = false) => {
    // Parts that the browser lays out only when near need one visit first,
    // else their estimated height is taken for emptiness.
    if (!only)
      await t.page.evaluate(async () => {
        const root = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
        const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        for (const el of root.querySelectorAll("*")) {
          if (!/auto|scroll/.test(getComputedStyle(el).overflowY) || el.clientHeight < 40 || el.scrollHeight <= el.clientHeight + 1) continue;
          const was = el.scrollTop;
          for (let y = 0; y < el.scrollHeight; y += el.clientHeight) {
            el.scrollTop = y;
            await frame();
          }
          el.scrollTop = 1e6;
          await frame();
          el.scrollTop = was;
          await frame();
        }
      });
    return t.page.evaluate(inPageAudit, { only });
  };
  const id = (what) => `${name}/${what}`;
  const e = [row, ...also].map((r) => `${r}.E`).join(" ");
  const c = `${row}.C`;
  // Marks one ordinary button, for the damage.
  const pick = () =>
    t.page.evaluate(() => {
      document.querySelector("[data-gate-only]")?.removeAttribute("data-gate-only");
      const root = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
      const all = [...root.querySelectorAll("button, a[href], summary")];
      const good = (el) => {
        const box = el.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return box.width >= 44 && box.height >= 44 && box.top >= 0 && box.bottom <= innerHeight && el.contains(hit) && el.textContent.trim();
      };
      let fine = all.find(good);
      // With large text the first button may lie further down.
      if (!fine)
        fine = all.find((el) => {
          if (!el.checkVisibility?.() || el.closest("[inert]")) return false;
          el.scrollIntoView({ block: "center" });
          return good(el);
        });
      fine?.setAttribute("data-gate-only", "");
      return Boolean(fine);
    });
  /** Text fields that seem small: how far from the middle does a touch open them? */
  const byTouch = async (dead) => {
    const boxes = t.page.locator("[data-gate-field]");
    const found = [];
    for (let i = 0; i < (await boxes.count()); i++) {
      const field = boxes.nth(i);
      const opens = async (dx, dy) => {
        const at = await field.evaluate((el, [dx, dy]) => {
          el.blur();
          const b = el.getBoundingClientRect();
          const [x, y] = [b.x + b.width / 2 + dx, b.y + b.height / 2 + dy];
          const hit = document.elementFromPoint(x, y);
          // Never press another control to find out.
          const other = hit?.closest("button, a, summary, select, input, textarea");
          return hit && (!other || other === el) ? [x, y] : null;
        }, [dx, dy]);
        if (!at) return false;
        await t.page.touchscreen.tap(...at);
        await t.page.waitForTimeout(30);
        return field.evaluate((el) => {
          const yes = document.activeElement === el;
          el.blur();
          return yes;
        });
      };
      if (dead) await field.evaluate((el) => (el.parentElement.style.pointerEvents = "none"));
      const reach = async (x, y) => {
        let [lo, hi] = [0, 24];
        if (!(await opens(0, 0))) return 0;
        if (await opens(x * 23.5, y * 23.5)) return 23.5;
        while (hi - lo > 0.5) {
          const mid = (lo + hi) / 2;
          if (await opens(x * mid, y * mid)) lo = mid;
          else hi = mid;
        }
        return lo;
      };
      const width = (await reach(-1, 0)) + (await reach(1, 0));
      const height = (await reach(0, -1)) + (await reach(0, 1));
      if (dead) await field.evaluate((el) => (el.parentElement.style.pointerEvents = ""));
      found.push({ line: await field.getAttribute("data-gate-field"), width: Math.round(width * 2) / 2, height: Math.round(height * 2) / 2 });
    }
    return found;
  };
  const unpick = () => t.page.evaluate(() => document.querySelector("[data-gate-only]")?.removeAttribute("data-gate-only"));
  const style = (css) => () =>
    t.page.evaluate((css) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      window.__gateSheets = [...document.adoptedStyleSheets];
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }, css);
  const unstyle = () => t.page.evaluate(() => (document.adoptedStyleSheets = window.__gateSheets ?? []));

  await uncovered(t.page);
  const clean = await t.page.evaluate(() => [document.adoptedStyleSheets.length, 0].join());
  const image = await t.shot(name);
  const start = await t.page.evaluate(() => (window.__gatePlaces = [...document.querySelectorAll("*")].filter((el) => el.scrollHeight > el.clientHeight + 1).map((el) => [el, el.scrollTop])).length);
  const marked = await pick();
  const whole = await read();
  if (whole.fields.length) {
    if ((await byTouch(true)).some((f) => f.width || f.height)) throw new Error("A field that cannot be touched was measured as if it could");
    for (const { line, width, height } of await byTouch(false)) {
      if (width >= 43.5 && height >= 43.5) whole.small.splice(whole.small.indexOf(line), 1);
      else whole.small[whole.small.indexOf(line)] = `${line}, by touch ${width} × ${height}`;
    }
    await t.page.evaluate(() => document.querySelectorAll("[data-gate-field]").forEach((el) => el.removeAttribute("data-gate-field")));
  }

  const targets = t.probe(id("targets"), e, "Every control answers over at least 44 × 44", async () => (targets.only ? await read(true) : whole), (v) => v.targets > 0 && !v.small.length, { budget: "≥ 44 × 44 px" });
  const corners = t.probe(id("corners"), e, "Middle and all four corners of every control answer", async () => (corners.only ? await read(true) : whole), (v) => {
    if (v.corners.length) return { ok: false };
    if (v.limits.length) return { ok: true, note: `Not settled here: ${v.limits.length} point(s) lie under desktop WebKit’s own scroll bar (${v.limits.slice(0, 3).join("; ")})` };
    return { ok: v.targets > 0 };
  });
  if (marked) {
    targets.only = true;
    await targets.sabotage("one button cut down to 30 px high", style("[data-gate-only]{clip-path:inset(calc(50% - 15px) 0)!important}"), unstyle);
    targets.only = false;
    corners.only = true;
    await corners.sabotage(
      "a 14 px patch laid over one corner of one button",
      () =>
        t.page.evaluate(() => {
          const el = document.querySelector("[data-gate-only]");
          // Tied to the button, so that scrolling cannot get it out of the way.
          // A closed <details> shows nothing but its summary.
          const home = el.parentElement.tagName === "DETAILS" ? el.parentElement.parentElement : el.parentElement;
          window.__gateHome = [home, home.style.position];
          if (getComputedStyle(home).position === "static") home.style.position = "relative";
          const [box, base] = [el.getBoundingClientRect(), home.getBoundingClientRect()];
          const patch = document.createElement("div");
          patch.id = "gate-patch";
          patch.style.cssText = `position:absolute;z-index:9999;width:14px;height:14px;margin:0;padding:0;left:${box.left - base.left - home.clientLeft + home.scrollLeft}px;top:${box.top - base.top - home.clientTop + home.scrollTop}px`;
          home.append(patch);
        }),
      () =>
        t.page.evaluate(() => {
          document.getElementById("gate-patch")?.remove();
          window.__gateHome[0].style.position = window.__gateHome[1];
        }),
    );
    corners.only = false;
  }
  const put = async (probe, view) => {
    await probe.now({ image: false });
    probe.record.value = JSON.stringify(view(whole)).slice(0, 1500);
    probe.record.image = image;
  };
  await put(targets, (v) => ({ controls: v.targets, tooSmall: list(v.small), linksInText: v.inline.length ? v.inline : undefined }));
  await put(corners, (v) => ({ controls: v.targets, missed: list(v.corners), scrollBar: v.limits.length || undefined }));

  // The rest share one damaged reading each.
  let current = whole;
  const reading = async () => current;
  const damaged = async (probe, words, css) => {
    await style(css)();
    current = await read();
    await probe.wrong(words);
    probe.record.witnesses.at(-1).kind = "sabotage";
    await unstyle();
    current = whole;
  };
  const names = t.probe(id("names"), e, "Every control has a name for screen readers", reading, (v) => v.targets > 0 && !v.names.length);
  if (marked) {
    const old = await t.page.evaluate(() => {
      const el = document.querySelector("[data-gate-only]");
      const kept = [el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("style")];
      // Without words some buttons have no size, and what has none is not read.
      Object.assign(el.style, { display: "inline-block", minWidth: "44px", minHeight: "44px" });
      window.__gateKids = [...el.childNodes];
      el.replaceChildren();
      el.removeAttribute("aria-label");
      el.removeAttribute("aria-labelledby");
      return kept;
    });
    current = await read();
    await names.wrong("one button emptied of its words");
    names.record.witnesses.at(-1).kind = "sabotage";
    current = whole;
    await t.page.evaluate((old) => {
      const el = document.querySelector("[data-gate-only]");
      el.replaceChildren(...window.__gateKids);
      if (old[0] !== null) el.setAttribute("aria-label", old[0]);
      if (old[2] === null) el.removeAttribute("style");
      else el.setAttribute("style", old[2]);
    }, old);
  }
  await put(names, (v) => ({ controls: v.targets, unnamed: list(v.names) }));

  const text = t.probe(id("contrast"), e, "All text, placeholders and disabled copy reach 4.5:1", reading, (v) => v.text > 0 && !v.faint.length, { budget: "≥ 4.5:1", proxy: "Computed colours laid over each other, not measured pixels" });
  await damaged(text, "all text at 45 % opacity", "body :is(h1,h2,h3,p,span,b,strong,small,button,label){color:rgb(150 150 150)!important}");
  await put(text, (v) => ({ texts: v.text, tooFaint: list(v.faint), overPictures: v.unsure || undefined }));
  const cut = t.probe(id("cut-text"), e, "No words are cut off", reading, (v) => v.text > 0 && !v.cut.length);
  await damaged(cut, "headings and buttons squeezed to 24 px", ":is(h1,h2,h3,button,summary,a,p,b,strong){max-width:24px!important;max-height:12px!important;overflow:hidden!important;white-space:nowrap!important;display:block!important}");
  await put(cut, (v) => ({ texts: v.text, cut: list(v.cut) }));
  if (whole.bounds) {
    const bounds = t.probe(id("field-edges"), e, "Fields can be told apart from what is behind them", reading, (v) => !v.dim.length, { budget: "≥ 3:1", proxy: "Computed colours, not measured pixels" });
    await damaged(bounds, "field borders and fills removed", ":is(input,select,textarea),:is(*):has(>:is(input,select,textarea)),:is(*):has(>*>:is(input,select,textarea)){border-color:transparent!important;background:transparent!important;box-shadow:none!important}");
    await put(bounds, (v) => ({ fields: v.bounds, tooFaint: list(v.dim) }));
  }
  const sideways = t.probe(id("sideways"), c, "Nothing sticks out sideways", reading, (v) => v.sideways <= 0 && !v.wide.length && v.panes.every((p) => p.sideways <= 1), { budget: "0 px" });
  await damaged(sideways, "headings made 60 px wider than the window", ":is(h1,h2,p,button,summary){width:calc(100vw + 60px)!important;min-width:calc(100vw + 60px)!important;max-width:none!important}");
  await put(sideways, (v) => ({ page: v.sideways, out: list(v.wide), panes: v.panes.filter((p) => p.sideways > 1).map((p) => p.pane) }));
  const document_ = t.probe(id("page-travel"), c, "The page itself cannot be scrolled, only its pane", reading, (v) => v.travel === 0, { budget: "0 px" });
  await damaged(document_, "the page made 300 px taller", "html,body,#root{overflow:visible!important;height:auto!important;position:static!important;overscroll-behavior:auto!important}body::after{content:'';display:block;height:calc(100vh + 300px)}");
  await put(document_, (v) => ({ travel: v.travel }));
  if (whole.panes.length) {
    const most = 72;
    const blank = t.probe(id("empty-travel"), c, "A pane never scrolls into emptiness", reading, (v) => v.panes.every((p) => p.travel <= 1 || p.blank <= Math.min(most, p.height * 0.6)), { budget: `≤ ${most} px of space under the last thing, and no travel when all of it fits` });
    await t.page.evaluate(() => {
      const root = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
      for (const el of root.querySelectorAll("*"))
        if ((/auto|scroll/.test(getComputedStyle(el).overflowY) || el.matches(".fl-scroll, .fs-scroll, .wk-top")) && el.clientHeight >= 40) {
          const block = document.createElement("div");
          block.className = "gate-block";
          block.style.cssText = "height:900px;min-height:900px;flex:none;grid-column:1/-1";
          el.style.overflowY = "auto";
          el.style.maxHeight = `${el.offsetHeight}px`;
          el.append(block);
        }
    });
    current = await read();
    await blank.wrong("900 px of nothing at the end of each pane");
    blank.record.witnesses.at(-1).kind = "sabotage";
    current = whole;
    await t.page.evaluate(() => {
      for (const el of document.querySelectorAll(".gate-block")) {
        el.parentElement.style.overflowY = "";
        el.parentElement.style.maxHeight = "";
        el.remove();
      }
    });
    await put(blank, (v) => v.panes);
  }
  await unpick();
  if (start) await t.page.evaluate(() => window.__gatePlaces.forEach(([el, top]) => (el.scrollTop = top)));
  // The damage must be gone, else a later proof would lean on an earlier one.
  const left = await t.page.evaluate(() => [document.adoptedStyleSheets.length, document.querySelectorAll(".gate-block, #gate-patch, [data-gate-only]").length].join());
  if (left !== clean) throw new Error(`The damage was not undone: ${clean} → ${left}`);
  return whole;
}
