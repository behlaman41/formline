// Captures the combined prototype from its file URL. Local only, no network.
// node capture.mjs            -> five 390x844 screens + compact workout (Chrome)
// EXTRA=1 node capture.mjs    -> also review-only states into /tmp
import { chromium } from "@playwright/test";
const here = new URL("./", import.meta.url);
const url = (h) => new URL("index.html#" + h, here).href;
const out = (n) => new URL(n, here).pathname;
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
async function open(width, height, hash) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  await page.route(/^https?:/, (r) => r.abort());
  page.on("pageerror", (e) => errors.push([hash, e.message]));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push([hash, r.url()]);
  });
  await page.goto(url(hash));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  const m = await page.evaluate(() => ({
    w: document.scrollingElement.scrollWidth,
    scrolls: [...document.querySelectorAll(".screen:not([hidden]) .scroll")].map(
      (s) => s.scrollHeight - s.clientHeight,
    ),
  }));
  if (m.w > width + 1) errors.push([hash, "horizontal overflow", m.w]);
  console.log(width + "x" + height, hash, "overflowY", m.scrolls.join(","));
  return page;
}
try {
  for (const s of ["priorities", "plan", "today", "workout", "summary"]) {
    const p = await open(390, 844, s);
    await p.screenshot({ path: out(s + ".png"), animations: "disabled" });
    await p.close();
  }
  const c = await open(320, 568, "workout");
  await c.screenshot({ path: out("workout-compact.png"), animations: "disabled" });
  await c.close();

  if (process.env.EXTRA) {
    const shot = (p, n) =>
      p.screenshot({ path: "/tmp/formline-combined-" + n + ".png", animations: "disabled" });
    let p = await open(390, 844, "workout");
    await p.locator("#open-x").tap();
    await shot(p, "sheet");
    await p.locator('[data-x="1"]').tap();
    await shot(p, "ex2");
    await p.locator("#open-x").tap();
    await p.locator("#open-swap").tap();
    await shot(p, "swap");
    await p.locator('[data-swap="Dumbbell Bench Press"]').tap();
    await p.waitForTimeout(2000);
    await shot(p, "swapped");
    await p.close();
    p = await open(390, 844, "workout");
    await p.locator("#w-in").fill("27.5");
    await p.locator('[data-e="1"]').tap();
    await shot(p, "edited");
    await p.locator("#log").tap();
    await p.locator("#log").tap();
    await p.waitForTimeout(2000);
    await shot(p, "done");
    await p.close();
    p = await open(390, 844, "today");
    await p.locator('[data-d="3"]').tap();
    await shot(p, "today-fri");
    await p.close();
    p = await open(390, 844, "plan");
    await p.locator('[data-w="0"]').tap();
    await shot(p, "plan-open");
    await p.close();
    for (const s of ["priorities", "plan", "today", "summary"]) {
      p = await open(320, 568, s);
      await shot(p, s + "-small");
      await p.close();
    }
    p = await open(1280, 800, "workout");
    await shot(p, "desktop");
    await p.close();
  }
} finally {
  await browser.close();
}
if (errors.length) {
  console.error(errors);
  process.exitCode = 1;
}
