import { isDeepStrictEqual } from "node:util";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { audit } from "../../design/builder/capture/audit.mjs";

/* What a thumb and an eye need from the screen that is open now, a sheet or
   what is behind it. Contrast, names and sideways overflow are read by the
   audit that the captures use. It looks at controls where they rest and leaves
   out what is hidden from screen readers, so the rest is measured here. */

export const NOTHING = {
  /** Under 44 × 44 px, or something lies over the middle 44 × 44. */
  small: [],
  /** A corner that a tap would miss. */
  corners: [],
  /** Words cut by a box, or wider or taller than their control. */
  cut: [],
  /** Titles and labels that stay small when the text is enlarged. */
  fixed: [],
  /** Under 4.5:1. */
  faint: [],
  unnamed: [],
  outside: [],
  sideways: 0,
};

/** Runs in the page. Scrolls every control into view and puts all of it back. */
async function reach() {
  const CONTROLS =
    "a[href], button, summary, select, textarea, input:not([type=hidden], [type=file]), [role=button], [role=switch], [role=slider]";
  const root =
    [...document.querySelectorAll<HTMLElement>("dialog[open]")].at(-1) ??
    document.body;
  const frame = () => new Promise((done) => requestAnimationFrame(done));
  const label = (node: Element) =>
    (
      node.getAttribute("aria-label") ||
      (node as HTMLElement).innerText ||
      node.closest("label")?.innerText ||
      node.className.toString()
    )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 50);
  const shown = (node: Element) => {
    const { width, height } = node.getBoundingClientRect();
    return (
      width >= 3 &&
      height >= 3 &&
      node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  };
  const above = (node: Element) => {
    const all: Element[] = [];
    for (let at = node.parentElement; at; at = at.parentElement) all.push(at);
    return all;
  };
  /** Only what a person can scroll, from the inside out. */
  const panesOf = (node: Element) =>
    above(node).filter(
      (at) =>
        /auto|scroll/.test(getComputedStyle(at).overflowY) &&
        at.scrollHeight > at.clientHeight + 1,
    );

  /* A tap on a rounded corner is not on the control. As in the v6 gates, such a
     corner is tested 1 px inside its curve, on the line to the middle. */
  type Shape = { box: DOMRect; radii: number[] };
  const shapeOf = (node: Element, clips: boolean): Shape => {
    const style = getComputedStyle(node);
    const edge = clips ? node.clientTop : 0;
    const { x, y, width, height } = node.getBoundingClientRect();
    const most = Math.min(width, height) / 2;
    return {
      box: new DOMRect(x + edge, y + edge, width - 2 * edge, height - 2 * edge),
      radii: (["TopLeft", "TopRight", "BottomLeft", "BottomRight"] as const)
        .map((corner) => style[`border${corner}Radius`])
        .map((r) => (r.includes("%") ? most : parseFloat(r) || 0))
        .map((r) => Math.max(0, Math.min(r, most) - edge)),
    };
  };
  const cutOff = ({ box, radii }: Shape, x: number, y: number) =>
    // Past a straight edge it is not a curve that hides it. That is a miss.
    x > box.left &&
    x < box.right &&
    y > box.top &&
    y < box.bottom &&
    radii.some((r, i) => {
      const dx = i % 2 ? x - (box.right - r) : box.left + r - x;
      const dy = i > 1 ? y - (box.bottom - r) : box.top + r - y;
      return dx > 0 && dy > 0 && Math.hypot(dx, dy) > r - 1;
    });

  const small: string[] = [];
  const corners: string[] = [];
  let targets = 0;
  const places = new Map<Element, number>();
  const putBack = () => {
    for (const [node, top] of places) node.scrollTop = top;
  };

  const seen = new Set<Element>();
  for (const control of root.querySelectorAll<HTMLElement>(CONTROLS)) {
    // The label around a radio or a checkbox takes its taps.
    const zone = control.closest("label") ?? control;
    if (seen.has(zone) || !shown(zone) || zone.closest("[inert]")) continue;
    seen.add(zone);
    // It takes no tap. Its words are still read below.
    if (control.matches(":disabled")) continue;
    targets++;
    const size = zone.getBoundingClientRect();
    if (size.width < 43.5 || size.height < 43.5) {
      small.push(`${label(control)}: ${size.width} × ${size.height}`);
      continue;
    }

    const panes = panesOf(zone);
    for (const pane of panes)
      if (!places.has(pane)) places.set(pane, pane.scrollTop);
    /** What a tap there lands on, or nothing if it is this control. */
    const other = (x: number, y: number) => {
      const [top] = document.elementsFromPoint(x, y);
      if (!top) return "outside the screen";
      const owner = top.closest(CONTROLS);
      if (zone.contains(top) && (!owner || owner === control)) return "";
      // Clear stands inside its field on purpose.
      if (owner && control.matches("input")) {
        const [own, field] = [owner, zone].map((x) =>
          x.getBoundingClientRect(),
        );
        if (
          zone.parentElement!.contains(owner) &&
          own.left >= field.left &&
          own.right <= field.right &&
          own.top >= field.top &&
          own.bottom <= field.bottom
        )
          return "";
      }
      // Desktop WebKit lays a scrollbar over the side. A tap goes through it.
      if (
        !("chrome" in window) &&
        panes.includes(top) &&
        x > top.getBoundingClientRect().right - 18
      )
        return "";
      return `${top.tagName.toLowerCase()}.${top.getAttribute("class") ?? ""}`;
    };
    const probe = () => {
      const box = zone.getBoundingClientRect();
      const shapes = [
        shapeOf(zone, false),
        ...above(zone)
          .filter((at) => /hidden|clip/.test(getComputedStyle(at).overflowX))
          .map((at) => shapeOf(at, true)),
      ];
      const at = (x: number, y: number, right: number, down: number) => {
        let by = 0;
        const cut = () =>
          shapes.some((s) => cutOff(s, x - right * by, y - down * by));
        while (right && down && by < 20 && cut()) by += 0.5;
        return other(x - right * by, y - down * by);
      };
      const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
      const steps = [-1, 0, 1];
      return {
        // The 44 × 44 around the middle, also 1 px inside its edge.
        middle: steps
          .flatMap((h) => steps.map((v) => at(cx + h * 21, cy + v * 21, h, v)))
          .filter(Boolean),
        corners: [
          ["top left", at(box.left + 1, box.top + 1, -1, -1)],
          ["top right", at(box.right - 1, box.top + 1, 1, -1)],
          ["bottom left", at(box.left + 1, box.bottom - 1, -1, 1)],
          ["bottom right", at(box.right - 1, box.bottom - 1, 1, 1)],
        ].filter(([, hit]) => hit),
      };
    };

    // Where it is, then where a person would scroll it. With large text the
    // whole screen scrolls behind the days, so the outer pane goes first.
    let best = probe();
    const missed = new Map(best.corners.map(([name, hit]) => [name, hit]));
    const [inner, ...outer] = panes;
    const tries = !inner
      ? []
      : (outer.length ? ["stay", "end", "start"] : ["stay"]).flatMap((far) =>
          ["center", "start", "end", "below", "above"].map((near) => [
            far,
            near,
          ]),
        );
    for (const [far, near] of tries) {
      if (!best.middle.length && !missed.size) break;
      for (const pane of outer)
        if (far !== "stay")
          pane.scrollTop = far === "end" ? pane.scrollHeight : 0;
      const [box, edge] = [zone, inner].map((x) => x.getBoundingClientRect());
      inner.scrollTop +=
        near === "center"
          ? box.top + box.height / 2 - (edge.top + edge.height / 2)
          : near === "start"
            ? box.top - edge.top - 8
            : near === "end"
              ? box.bottom - edge.bottom + 8
              : // A tall row, clear of what sticks to one end of the pane.
                box[near === "below" ? "top" : "bottom"] -
                (edge.top + edge.height / 2);
      await frame();
      const now = probe();
      if (now.middle.length < best.middle.length) best = now;
      // A tall row can show its corners one after the other.
      for (const name of [...missed.keys()])
        if (!now.corners.some(([corner]) => corner === name))
          missed.delete(name);
    }
    if (best.middle.length)
      small.push(`${label(control)}: covered by ${best.middle[0]}`);
    for (const [name, hit] of missed)
      corners.push(`${label(control)}: ${name} is ${hit}`);
  }
  putBack();
  await frame();

  /* Words. Bold and wrapped text is several nodes, and each is looked at. */
  const cut: string[] = [];
  let texts = 0;
  const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const node = words.currentNode;
    const parent = node.parentElement!;
    const text = node.textContent!.trim();
    if (
      !text ||
      parent.closest('script, style, option, [class$="-sr"]') ||
      !shown(parent)
    )
      continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // The label of a chart is measured as it is drawn.
    const boxes = parent.closest("svg")
      ? [parent.getBoundingClientRect()]
      : [...range.getClientRects()].filter(({ width }) => width > 1);
    if (!boxes.length) continue;
    texts++;
    // A line of text has some air above and below the letters.
    const air = parseFloat(getComputedStyle(parent).fontSize) * 0.15;
    const past = (box: DOMRect) => ({
      x: boxes.some((b) => b.left < box.left - 1 || b.right > box.right + 1),
      y: boxes.some(
        (b) => b.top + air < box.top - 1 || b.bottom - air > box.bottom + 1,
      ),
    });
    const control = parent.closest("button, summary, a[href], label");
    let lost = false;
    if (control) {
      const { x, y } = past(control.getBoundingClientRect());
      lost = x || y;
    }
    // Up to the pane that brings the rest into view.
    let [x, y] = [true, true];
    for (const at of [parent, ...above(parent)]) {
      const style = getComputedStyle(at);
      if (!(at instanceof SVGElement) && style.display === "inline") continue;
      const over = past(at.getBoundingClientRect());
      if (x && /hidden|clip/.test(style.overflowX)) lost ||= over.x;
      if (y && /hidden|clip/.test(style.overflowY)) lost ||= over.y;
      if (/auto|scroll/.test(style.overflowX)) x = false;
      if (/auto|scroll/.test(style.overflowY)) y = false;
      if (at === root) break;
    }
    if (lost) cut.push(text.slice(0, 40));
  }
  // What a field says before anyone types, and the answer that a select shows.
  const pen = document.createElement("canvas").getContext("2d")!;
  for (const field of root.querySelectorAll<
    HTMLInputElement | HTMLSelectElement
  >("input, select")) {
    if (!shown(field)) continue;
    if (field instanceof HTMLInputElement) {
      const says = field.placeholder;
      if (field.value || !says) continue;
      // Typed for a moment, because only the browser knows what room its own
      // parts of a search field take. No event, so the app hears nothing.
      field.value = says;
      const [room, width] = [field.clientWidth, field.scrollWidth];
      field.value = "";
      if (width > room + 1) cut.push(`${says}: ${width - room} px too wide`);
      continue;
    }
    const says = field.selectedOptions[0]?.text;
    if (!says) continue;
    const style = getComputedStyle(field);
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const room =
      field.clientWidth -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight);
    const width = pen.measureText(says).width;
    if (width > room + 1)
      cut.push(`${says}: ${Math.round(width)} px in ${Math.round(room)}`);
  }

  /* The same titles and labels at both sizes. A sheet title and a rail share
     one line with something else, so they may stop early, but not at once. */
  const fixed: string[] = [];
  const { style } = document.documentElement;
  const large = style.fontSize;
  if (large === "200%") {
    const names = [
      ...root.querySelectorAll(
        "h1, h2, h3, [role=radiogroup] label, [role=group] button",
      ),
    ].filter(
      (node) =>
        shown(node) &&
        node.textContent!.trim() &&
        !node.closest('[class$="-sr"]'),
    );
    // A label can hold a name in a size of its own.
    const inks = names.map((node) => {
      const text = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (text.nextNode()) if (text.currentNode.textContent!.trim()) break;
      return text.currentNode.parentElement!;
    });
    const sizes = () =>
      inks.map((node) => parseFloat(getComputedStyle(node).fontSize));
    const after = sizes();
    style.fontSize = "100%";
    const before = sizes();
    style.fontSize = large;
    putBack();
    names.forEach((node, i) => {
      const capped = node.matches("dialog h2, .ui-cell");
      if (after[i] < before[i] * (capped ? 1.1 : 1.5))
        fixed.push(`${label(node)}: ${before[i]} → ${after[i]} px`);
    });
  }

  const some = (list: string[]) => [...new Set(list)].slice(0, 12);
  return {
    counts: { targets, texts },
    small: some(small),
    corners: some(corners),
    cut: some(cut),
    fixed: some(fixed),
  };
}

/** Resolves once nothing moves and every font is there. */
async function settled(page: Page) {
  // For 250 ms a clear spot takes the second half of a double tap.
  await expect(page.locator(".ui-tapped")).toHaveCount(0);
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (one) =>
          one.playState !== "running" ||
          one.effect?.getComputedTiming().endTime === Infinity,
      ),
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });
}

/**
 * The dot before a fact that wrapped is there, but wholly behind a clip-path, so
 * nobody sees it. One that shows by more than a pixel is still looked at.
 */
const hideUndrawnDots = (page: Page) =>
  page.evaluateHandle(() => {
    const dots = [...document.querySelectorAll<HTMLElement>("i")].filter(
      (dot) => {
        const parts = dot.parentElement?.parentElement;
        if (dot.textContent!.trim() !== "·" || !parts) return false;
        const inset = getComputedStyle(parts).clipPath.match(
          /^inset\(0(?:px)? 0(?:px)? 0(?:px)? ([\d.]+)px\)$/,
        );
        const edge = parts.getBoundingClientRect().left + Number(inset?.[1]);
        return dot.getBoundingClientRect().right <= edge + 1;
      },
    );
    for (const dot of dots) dot.style.visibility = "hidden";
    return dots;
  });

/** Everything that is wrong with the screen that is open now. */
export async function troubles(page: Page) {
  await settled(page);
  const dots = await hideUndrawnDots(page);
  const { counts, ...found } = await page.evaluate(reach);
  // The figures, with their ×, are drawn for the eye and spoken in words. The
  // audit passes over what is hidden that way, so for a moment nothing is.
  const quiet = await page.evaluateHandle(() => {
    const nodes = [
      ...document.querySelectorAll('[aria-hidden="true"]:not(svg)'),
    ];
    for (const node of nodes) node.removeAttribute("aria-hidden");
    return nodes;
  });
  const { faint, unnamed, outside, sideways } = await page.evaluate(audit);
  await quiet.evaluate((nodes) => {
    for (const node of nodes) node.setAttribute("aria-hidden", "true");
  });
  await dots.evaluate((nodes) => {
    for (const node of nodes) node.style.visibility = "";
  });
  return {
    counts,
    found: {
      ...found,
      faint,
      unnamed,
      outside,
      sideways: sideways > 1 ? sideways : 0,
    },
  };
}

/** Goes on after a failure, so that one run names every screen in trouble. */
export async function expectAccess(page: Page, where: string) {
  const { counts, found } = await troubles(page);
  // Nothing wrong on an empty screen would mean nothing.
  expect(counts.targets, `controls in ${where}`).toBeGreaterThan(0);
  expect(counts.texts, `words in ${where}`).toBeGreaterThan(0);
  expect.soft(found, where).toEqual(NOTHING);
  if (!isDeepStrictEqual(found, NOTHING))
    await page.screenshot({
      path: test.info().outputPath(`${where.replace(/\W+/g, "-")}.png`),
    });
}

/**
 * A sheet that is named after a day, a lift or a whole change, at 200% text on
 * the smallest phone: every line of that name can be read at full size, the rest
 * has room to scroll to its end, and no answer is ever out of reach.
 */
export async function expectReadable(
  dialog: Locator,
  title: string,
  room = 200,
) {
  await expect(dialog).toHaveAccessibleName(title);
  await settled(dialog.page());
  const found = await dialog.evaluate((dialog, title) => {
    const panel = dialog.querySelector(".ui-panel")!;
    const pane = panel.querySelector(".ui-panel-body")!;
    const was = pane.scrollTop;
    const buttons = [
      ...panel.querySelectorAll(".ui-panel-head button, .ui-panel-foot button"),
    ];
    const places = () =>
      buttons.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return [x, y, width, height].map(Math.round).join();
      });
    /** Outside the screen, or below something else. */
    const missed = () =>
      buttons
        .filter((button) => {
          const box = button.getBoundingClientRect();
          return (
            box.top < 0 ||
            box.bottom > innerHeight ||
            ![box.top + 3, box.top + box.height / 2, box.bottom - 3].every(
              (y) =>
                button.contains(
                  document.elementFromPoint(box.x + box.width / 2, y),
                ),
            )
          );
        })
        .map(
          (button) => button.getAttribute("aria-label") ?? button.textContent,
        );

    pane.scrollTop = 0;
    const before = places();
    const out = missed();
    const names = [...panel.querySelectorAll("h2, p")].filter(
      (node) =>
        node.textContent === title && node.getBoundingClientRect().height > 9,
    );
    const words = document.createRange();
    if (names[0]) words.selectNodeContents(names[0]);
    const scrolls = pane.contains(names[0] ?? null);
    const lines = names[0] ? words.getClientRects().length : 0;
    let cut = 0;
    for (let i = 0; i < lines; i++) {
      const box = (scrolls ? pane : panel).getBoundingClientRect();
      if (scrolls)
        pane.scrollTop += words.getClientRects()[i].top - box.top - 4;
      const line = words.getClientRects()[i];
      if (
        line.top < box.top - 1 ||
        line.bottom > Math.min(box.bottom, innerHeight) + 1 ||
        line.left < box.left - 1 ||
        line.right > box.right + 1
      )
        cut++;
    }
    pane.scrollTop = pane.scrollHeight;
    const past =
      pane.firstElementChild!.getBoundingClientRect().bottom -
      pane.getBoundingClientRect().bottom;
    const result = {
      names: names.length,
      size: names[0] && getComputedStyle(names[0]).fontSize,
      cut,
      past: Math.max(0, Math.round(past)),
      out: [...new Set([...out, ...missed()])],
      // Only the words move. The answers stay where they are.
      still: buttons.length > 0 && places().join(" ") === before.join(" "),
      room: pane.clientHeight,
    };
    pane.scrollTop = was;
    return result;
  }, title);
  expect.soft(found, title).toEqual({
    names: 1,
    size: "42px",
    cut: 0,
    past: 0,
    out: [],
    still: true,
    room: expect.any(Number),
  });
  expect.soft(found.room, `room for ${title}`).toBeGreaterThanOrEqual(room);
  await expectAccess(dialog.page(), title);
}
