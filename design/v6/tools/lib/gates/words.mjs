// Words that lie on top of each other, are broken in the middle or are cut off.
// Read from the lines of text as the browser laid them out, not from boxes.

/** In the topmost sheet if there is one, else on the screen. */
export const readWords = (page) =>
  page.evaluate(async () => {
    const drawn = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await drawn();
    const root = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.querySelector("#root");
    const panes = [...root.querySelectorAll("*")].filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1);
    const seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
    const out = { texts: 0, over: new Set(), broken: new Set(), cut: new Set() };
    const words = (node) => node.textContent.replace(/\s+/g, " ").trim();
    const look = () => {
      const lines = [];
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node; (node = walk.nextNode()); ) {
        const el = node.parentElement;
        if (!/[\p{L}\p{N}]/u.test(node.textContent) || !seen(el) || el.closest("script, style, option, [aria-hidden=true] svg")) continue;
        const style = getComputedStyle(el);
        // Text for a screen reader alone is one pixel big or clipped away.
        let clip = { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
        let hidden = false;
        let holder = null;
        let moves = false;
        for (let at = el; at && at !== root.parentElement; at = at.parentElement) {
          const c = getComputedStyle(at);
          const b = at.getBoundingClientRect();
          if ((c.overflowX !== "visible" || c.clipPath !== "none" || c.position === "absolute") && b.width <= 2 && b.height <= 2) hidden = true;
          if (/inset\(50%/.test(c.clipPath) || (c.clip !== "auto" && c.clip !== "" && b.width <= 2)) hidden = true;
          if (c.overflowX !== "visible" || c.overflowY !== "visible") {
            // What scrolls out of a pane is not cut off, whatever is around it.
            if (/auto|scroll/.test(c.overflowY) || /auto|scroll/.test(c.overflowX)) moves = true;
            if (!moves && !holder && c.display !== "inline") holder = b;
            clip = { left: Math.max(clip.left, b.left), right: Math.min(clip.right, b.right), top: Math.max(clip.top, b.top), bottom: Math.min(clip.bottom, b.bottom) };
          }
          if (at.tagName === "DIALOG") break;
        }
        if (hidden) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const size = parseFloat(style.fontSize);
        let any = false;
        for (const b of range.getClientRects()) {
          if (b.width < 2 || b.height < 2) continue;
          // The letters themselves, without the room above and below them.
          const mid = (b.top + b.bottom) / 2;
          const line = { el, text: words(node).slice(0, 40), left: b.left, right: b.right, top: mid - size * 0.34, bottom: mid + size * 0.34 };
          const inView = line.top >= clip.top - 1 && line.bottom <= clip.bottom + 1 && line.right > clip.left && line.left < clip.right;
          if (inView) { lines.push(line); any = true; }
          if (holder && b.bottom > 0 && b.top < innerHeight && (line.left < holder.left - 1.5 || line.right > holder.right + 1.5 || line.top < holder.top - 1.5 || line.bottom > holder.bottom + 1.5) && holder.height > 2)
            out.cut.add(line.text);
        }
        if (!any) continue;
        out.texts++;
        // One word on two lines, unless it has a hyphen or a slash to break at.
        const text = node.textContent;
        for (const m of text.matchAll(/[\p{L}\p{N}’']{2,}/gu)) {
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const tops = [...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => r.top);
          if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > size * 0.5) out.broken.add(m[0]);
        }
      }
      for (let i = 0; i < lines.length; i++)
        for (let j = i + 1; j < lines.length; j++) {
          const [a, b] = [lines[i], lines[j]];
          const [w, h] = [Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)];
          if (w <= 1 || h <= 1) continue;
          // What stands over a list on purpose hides it. Then only one is seen.
          const [x, y] = [Math.max(a.left, b.left) + w / 2, Math.max(a.top, b.top) + h / 2];
          const top = document.elementsFromPoint(x, y);
          const at = (el) => top.findIndex((t) => t === el);
          const [p, q] = [at(a.el), at(b.el)];
          const between = p >= 0 && q >= 0 && top.slice(Math.min(p, q), Math.max(p, q)).some((el) => { const c = getComputedStyle(el).backgroundColor; return !/^rgba\(.*, 0\)$|transparent/.test(c); });
          if (!between) out.over.add(`“${a.text}” on “${b.text}”`);
        }
    };
    const start = panes.map((el) => el.scrollTop);
    look();
    // The rest of a long pane, one screen at a time.
    for (const el of panes)
      for (let at = el.clientHeight * 0.7, n = 0; n < 8 && at < el.scrollHeight - el.clientHeight + el.clientHeight * 0.7; at += el.clientHeight * 0.7, n++) {
        el.scrollTop = at;
        await drawn();
        look();
      }
    panes.forEach((el, i) => (el.scrollTop = start[i]));
    await drawn();
    return { texts: out.texts, over: [...out.over].slice(0, 12), broken: [...out.broken].slice(0, 12), cut: [...out.cut].slice(0, 12) };
  });
