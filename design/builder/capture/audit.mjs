// Runs in the page, so it can use nothing from outside itself.

/** What a person could trip over on the screen as it is now. */
export function audit() {
  const root =
    [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
  const label = (el) =>
    (
      el.getAttribute("aria-label") ||
      el.innerText ||
      el.closest("label")?.innerText ||
      el.getAttribute("placeholder") ||
      `${el.tagName.toLowerCase()}.${el.className}`
    )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
  const shown = (el) =>
    el.checkVisibility
      ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      : el.getClientRects().length > 0;
  const quiet = (el) =>
    el.closest('[aria-hidden="true"], [inert], #cap-keyboard, [class$="-sr"]');
  const numbers = (text) => {
    const m = text?.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const [r, g, b, a = 1] = m[1]
        .split(/[\s,/]+/)
        .filter(Boolean)
        .map(Number);
      return [r, g, b, a];
    }
    const s = text?.match(/color\(srgb ([^)]+)\)/);
    if (!s) return null;
    const [r, g, b, a = 1] = s[1]
      .split(/[\s/]+/)
      .filter(Boolean)
      .map(Number);
    return [r * 255, g * 255, b * 255, a];
  };
  const over = (f, b) => [
    ...[0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])),
    1,
  ];
  const light = (c) => {
    const [r, g, b] = c.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
    return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
  };
  const behind = (el) => {
    const layers = [];
    for (let at = el; at; at = at.parentElement) {
      const cs = getComputedStyle(at);
      if (cs.backgroundImage !== "none") return null;
      const c = numbers(cs.backgroundColor);
      if (c && c[3] > 0.004) layers.push(c);
      if (c && c[3] > 0.998) break;
    }
    return layers.reverse().reduce((b, f) => over(f, b), [255, 255, 255, 1]);
  };

  const small = [];
  const blocked = [];
  const unnamed = [];
  let targets = 0;
  const seen = new Set();
  for (const el of root.querySelectorAll(
    "a[href], button, summary, select, textarea, input:not([type=hidden]):not([type=file]), [role=button], [role=switch], [role=slider]",
  )) {
    const zone = el.closest("label") ?? el;
    if (seen.has(zone) || !shown(zone) || quiet(zone)) continue;
    seen.add(zone);
    const r = zone.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) continue;
    const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2];
    const pane = (() => {
      for (let at = zone.parentElement; at; at = at.parentElement)
        if (/auto|scroll/.test(getComputedStyle(at).overflowY))
          return at.getBoundingClientRect();
      return { top: 0, bottom: innerHeight };
    })();
    // A row half under the edge of its list is reached by scrolling.
    if (r.top < pane.top - 1 || r.bottom > pane.bottom + 1) continue;
    if (cy < 0 || cy > innerHeight) continue;
    targets++;
    const words =
      el.getAttribute("aria-label") ||
      el.getAttribute("aria-labelledby") ||
      [...(el.labels ?? [])].map((l) => l.textContent).join("") ||
      (el.matches("input, select, textarea") ? "" : el.textContent) ||
      el.title;
    if (!words?.trim()) unnamed.push(label(el));
    const mine = (x, y) => {
      const hit = document.elementFromPoint(x, y);
      return hit && (zone.contains(hit) || hit.closest("label")?.contains(el));
    };
    if (!mine(cx, cy)) {
      if (!el.disabled) blocked.push(label(el));
      continue;
    }
    const reach = (dx, dy) => {
      let n = 0;
      while (n < 24 && mine(cx + dx * (n + 0.5), cy + dy * (n + 0.5))) n += 0.5;
      return n;
    };
    const w = reach(-1, 0) + reach(1, 0);
    const h = reach(0, -1) + reach(0, 1);
    const inText =
      el.tagName === "A" && getComputedStyle(el).display === "inline";
    if (!inText && (w < 43.5 || h < 43.5))
      small.push(`${label(el)} (${w} × ${h})`);
  }

  const faint = [];
  const cut = [];
  const outside = [];
  const done = new Set();
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode;
    const el = node.parentElement;
    const words = node.textContent.trim();
    if (!words || done.has(el) || !shown(el) || quiet(el)) continue;
    if (el.closest("script, style")) continue;
    done.add(el);
    const range = document.createRange();
    range.selectNodeContents(node);
    const boxes = [...range.getClientRects()].filter((r) => r.width > 1);
    if (!boxes.length || el.getBoundingClientRect().width < 3) continue;
    const quote = `“${words.slice(0, 40)}”`;
    if (boxes.some((r) => r.right > innerWidth + 1 || r.left < -1))
      outside.push(quote);
    for (let at = el, i = 0; at && i < 4; at = at.parentElement, i++) {
      const cs = getComputedStyle(at);
      if (cs.display === "inline" || !/hidden|clip/.test(cs.overflowX))
        continue;
      const box = at.getBoundingClientRect();
      if (
        box.width > 4 &&
        boxes.some((r) => r.right > box.right + 2 || r.bottom > box.bottom + 5)
      )
        cut.push(quote);
      break;
    }
    const colour = numbers(getComputedStyle(el).color);
    const ground = behind(el);
    if (!colour || !ground) continue;
    let opacity = 1;
    for (let at = el; at; at = at.parentElement)
      opacity *= Number(getComputedStyle(at).opacity);
    const seenAs = over(
      [colour[0], colour[1], colour[2], colour[3] * opacity],
      ground,
    );
    const contrast = ratio(seenAs, ground);
    if (contrast < 4.5) faint.push(`${quote} ${contrast}:1`);
  }

  const page = document.scrollingElement;
  const panes = [...root.querySelectorAll("*")]
    .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY))
    .filter((el) => el.clientHeight > 40 && shown(el))
    .map((el) => ({
      pane: String(el.className).split(" ")[0] || el.tagName.toLowerCase(),
      height: el.clientHeight,
      overflow: el.scrollHeight - el.clientHeight,
      sideways: el.scrollWidth - el.clientWidth,
      top: Math.round(el.scrollTop),
    }));
  return {
    targets,
    small,
    blocked,
    unnamed,
    faint,
    cut,
    outside,
    sideways: Math.max(
      page.scrollWidth - innerWidth,
      ...panes.map((p) => p.sideways),
      0,
    ),
    pageScrolls: Math.max(0, page.scrollHeight - innerHeight),
    panes,
  };
}

/** One line per kind of trouble, empty when there is none. */
export const troubles = (a) =>
  !a
    ? []
    : [
        ["under 44 px", a.small],
        ["covered control", a.blocked],
        ["no name", a.unnamed],
        ["contrast under 4.5", a.faint],
        ["cut-off words", a.cut],
        ["words off screen", a.outside],
        ["sideways overflow", a.sideways > 1 ? [`${a.sideways} px`] : []],
        ["page scrolls", a.pageScrolls > 1 ? [`${a.pageScrolls} px`] : []],
      ]
        .filter(([, list]) => list.length)
        .map(([kind, list]) => ({ kind, list: [...new Set(list)] }));
