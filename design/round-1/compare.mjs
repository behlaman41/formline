// Usage: node design/round-1/compare.mjs [--dir <folder with the design files>]
// Screenshots both section.screen elements (plan first, workout second) of each
// finished design and writes a self-contained comparison.html beside them.
import { chromium } from '@playwright/test';
import { access, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { dir: { type: 'string' } } });
const dir = values.dir ? resolve(values.dir) : dirname(fileURLToPath(import.meta.url));
const out = join(dir, 'comparison.html');
const DESIGNS = [
  { id: 'opus', label: 'A · Opus' },
  { id: 'fable', label: 'B · Fable' },
  { id: 'neon', label: 'C · Neon' },
];
const KINDS = [
  { id: 'plan', label: 'Plan', all: 'All plans' },
  { id: 'workout', label: 'Workout', all: 'All workouts' },
];
const W = 390;
const H = 812;
const SCALE = 2;
const MAX_HEIGHT = 1800;

let failed = false;
const fail = (name, message) => {
  failed = true;
  console.error(`FAIL ${name}: ${message}`);
};
const exists = (path) => access(path).then(() => true, () => false);

// Runs in the page: text, controls and images that spill outside the screen.
// Content inside an inner scroller/clip and aria-hidden decoration is ignored.
function findOverflow(section) {
  const bounds = section.getBoundingClientRect();
  const found = new Set();
  const check = (el, rect, name) => {
    if (rect.width <= 1 || rect.height <= 1 || el.closest('[aria-hidden="true"]')) return;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    const x = rect.left < bounds.left - 1 || rect.right > bounds.right + 1;
    const y = rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1;
    if (!x && !y) return;
    for (let p = el; p && p !== section; p = p.parentElement) {
      const style = getComputedStyle(p);
      if ((!x || style.overflowX !== 'visible') && (!y || style.overflowY !== 'visible')) return;
    }
    found.add(`${name} (${x ? 'horizontal' : ''}${x && y ? '+' : ''}${y ? 'vertical' : ''})`);
  };
  const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.data.trim();
    if (!text) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    check(node.parentElement, range.getBoundingClientRect(), JSON.stringify(text.slice(0, 40)));
  }
  for (const el of section.querySelectorAll('button, a, input, img, svg')) {
    check(el, el.getBoundingClientRect(), `<${el.tagName.toLowerCase()}>`);
  }
  return [...found];
}

// A centred layout can sit on a half pixel, which adds a pale edge to the PNG.
// Move the layout itself where possible; a translate alone leaves a faint edge.
async function alignToPixels(page, screen) {
  const offset = () => screen.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { x: (rect.left + scrollX) % 1, y: (rect.top + scrollY) % 1 };
  });
  const { x, y } = await offset();
  if (x) {
    const { width, height } = page.viewportSize();
    await page.setViewportSize({ width: width + 1, height });
  }
  if (y) await page.evaluate((pad) => { document.documentElement.style.paddingTop = `${pad}px`; }, 1 - y);
  const left = await offset();
  if (left.x || left.y) {
    await screen.evaluate((el, d) => { el.style.translate = `${-d.x}px ${-d.y}px`; }, left);
  }
}

async function capture(browser, design) {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 900 },
    deviceScaleFactor: SCALE,
    reducedMotion: 'reduce',
    offline: true,
  });
  const name = `${design.id}.html`;
  page.on('pageerror', (error) => fail(name, `script error: ${error.message}`));
  page.on('requestfailed', (request) => fail(name, `could not load ${request.url().slice(0, 160)}`));
  try {
    await page.goto(pathToFileURL(join(dir, name)).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const screens = page.locator('section.screen');
    const count = await screens.count();
    if (count !== KINDS.length) throw new Error(`expected 2 section.screen elements, found ${count}`);

    const images = {};
    for (const [index, kind] of KINDS.entries()) {
      const screen = screens.nth(index);
      await alignToPixels(page, screen);
      const size = await screen.evaluate((el) => {
        const { width, height } = el.getBoundingClientRect();
        return { width, height };
      });
      if (Math.abs(size.width - W) > 0.1 || Math.abs(size.height - H) > 0.1) {
        throw new Error(`${kind.id} is ${size.width}x${size.height}, expected ${W}x${H}`);
      }
      for (const item of await screen.evaluate(findOverflow)) fail(name, `${kind.id} overflow: ${item}`);

      const png = await screen.screenshot({ type: 'png', scale: 'device', animations: 'disabled' });
      const width = png.readUInt32BE(16);
      const height = png.readUInt32BE(20);
      if (width !== W * SCALE || height !== H * SCALE) {
        throw new Error(`${kind.id} PNG is ${width}x${height}, expected ${W * SCALE}x${H * SCALE}`);
      }
      images[kind.id] = `data:image/png;base64,${png.toString('base64')}`;
    }
    console.log(`OK   ${name}: 2 screens captured`);
    return { ...design, images };
  } catch (error) {
    fail(name, `left out, ${error.message}`);
    return null;
  } finally {
    await page.close();
  }
}

function gallery(designs) {
  const tabs = designs.map(({ id, label }) => ({ id, label }));
  if (designs.length > 1) tabs.push(...KINDS.map((kind) => ({ id: kind.id, label: kind.all })));
  const first = tabs[0].id;
  const tabHtml = tabs.map(({ id, label }, i) =>
    `<button type="button" role="tab" id="flc-tab-${id}" data-view="${id}" aria-controls="flc-panel" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${label}</button>`).join('\n');
  const figures = designs.flatMap((design) => KINDS.map((kind) =>
    `<figure data-design="${design.id}" data-kind="${kind.id}"${design.id === first ? '' : ' hidden'}><img src="${design.images[kind.id]}" width="${W}" height="${H}" alt="${design.label}, ${kind.label.toLowerCase()} screen"><figcaption><span class="flc-kind">${kind.label}</span><span class="flc-name">${design.label}</span></figcaption></figure>`)).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Formline design comparison</title>
<style>
:root { color-scheme: light dark; }
html, body { margin: 0; padding: 0; background: transparent; }
.flc, .flc * { box-sizing: border-box; }
.flc {
  --fg: var(--foreground, light-dark(#1c1c1f, #f2f2f4));
  --dim: var(--muted-foreground, light-dark(#62626a, #a5a5ae));
  --line: var(--border, light-dark(#d9d9de, #3b3b42));
  color: var(--fg);
  font: 14px/1.4 var(--font-sans, system-ui, sans-serif);
}
.flc [hidden] { display: none; }
.flc-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 16px; }
.flc-tabs button {
  appearance: none; margin: 0; min-height: 40px; padding: 0 12px;
  border: 1px solid var(--line); border-radius: var(--radius, 8px);
  background: transparent; color: var(--fg); font: inherit; white-space: nowrap; cursor: pointer;
}
.flc-tabs button[aria-selected="true"] {
  border-color: var(--fg); background: var(--fg);
  color: var(--background, light-dark(#fff, #18181b));
}
.flc-tabs button:focus-visible { outline: 2px solid var(--ring, #4c8dff); outline-offset: -4px; }
.flc-panel { display: grid; grid-template-columns: repeat(2, minmax(0, 390px)); justify-content: center; gap: 16px; }
.flc-panel:focus-visible { outline: 2px solid var(--ring, #4c8dff); outline-offset: -2px; }
.flc-panel[data-mode="all"] { grid-template-columns: repeat(${designs.length}, minmax(0, 390px)); }
.flc figure { min-width: 0; margin: 0; }
.flc img { display: block; width: 100%; height: auto; border-radius: 5% / 2.4%; }
.flc figcaption { margin-top: 8px; text-align: center; color: var(--dim); font-size: 13px; }
.flc-panel[data-mode="all"] .flc-kind, .flc-panel[data-mode="one"] .flc-name { display: none; }
@media (max-width: 480px) {
  .flc-panel[data-mode="one"] { grid-template-columns: minmax(0, 340px); }
  .flc-panel[data-mode="all"] { gap: 8px; }
}
</style>
</head>
<body>
<div class="flc">
<div class="flc-tabs" role="tablist" aria-label="Design view">
${tabHtml}
</div>
<div class="flc-panel" id="flc-panel" role="tabpanel" aria-labelledby="flc-tab-${first}" tabindex="0" data-mode="one">
${figures}
</div>
</div>
<script>
(() => {
  const root = document.querySelector('.flc');
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panel = root.querySelector('.flc-panel');
  const figures = [...panel.querySelectorAll('figure')];
  const select = (tab) => {
    const view = tab.dataset.view;
    for (const t of tabs) {
      t.setAttribute('aria-selected', String(t === tab));
      t.tabIndex = t === tab ? 0 : -1;
    }
    for (const f of figures) f.hidden = f.dataset.design !== view && f.dataset.kind !== view;
    panel.dataset.mode = figures.some((f) => f.dataset.design === view) ? 'one' : 'all';
    panel.setAttribute('aria-labelledby', tab.id);
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (event) => {
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const target = tabs[(next + tabs.length) % tabs.length];
      select(target);
      target.focus();
    });
  });
})();
</script>
</body>
</html>
`;
}

async function checkGallery(browser, path) {
  const page = await browser.newPage({ offline: true });
  page.on('pageerror', (error) => fail('comparison.html', error.message));
  await page.goto(pathToFileURL(path).href);
  for (const width of [360, 728]) {
    await page.setViewportSize({ width, height: 800 });
    let tallest = 0;
    for (const tab of await page.getByRole('tab').all()) {
      await tab.click();
      const size = await page.evaluate(() => ({
        height: Math.ceil(document.querySelector('.flc').getBoundingClientRect().height),
        wide: document.documentElement.scrollWidth > innerWidth,
      }));
      tallest = Math.max(tallest, size.height);
      const label = `comparison.html at ${width}px, ${await tab.innerText()}`;
      if (size.wide) fail(label, 'horizontal overflow');
      if (size.height >= MAX_HEIGHT) fail(label, `${size.height}px tall, limit is ${MAX_HEIGHT}px`);
    }
    console.log(`OK   gallery at ${width}px: tallest view ${tallest}px`);
  }
  await page.close();
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const designs = [];
  for (const design of DESIGNS) {
    if (!(await exists(join(dir, `${design.id}.html`)))) {
      console.log(`SKIP ${design.id}.html: not found`);
      continue;
    }
    const result = await capture(browser, design);
    if (result) designs.push(result);
  }
  if (designs.length) {
    const temp = `${out}.tmp`;
    await writeFile(temp, gallery(designs));
    await rename(temp, out);
    await checkGallery(browser, out);
    const mb = (await readFile(out)).length / 1e6;
    console.log(`Wrote ${out} (${designs.length} of ${DESIGNS.length} designs, ${mb.toFixed(1)} MB)`);
  } else {
    fail('comparison.html', 'not written, no usable designs');
  }
} finally {
  await browser.close();
}
process.exitCode = failed ? 1 : 0;
