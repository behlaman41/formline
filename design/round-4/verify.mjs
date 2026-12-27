// Run from the project root with node design/round-4/verify.mjs [webkit].
// This exercises only the standalone mockup, including its fictional training data.
import { chromium, webkit } from "@playwright/test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const html = await readFile(new URL("./neon.html", import.meta.url), "utf8");
const engine = process.argv[2] ?? "chrome";
const browser =
  engine === "webkit"
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXECUTABLE })
    : await chromium.launch({ channel: "chrome" });

async function check(width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    offline: true,
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (req) => {
    if (req.url().startsWith("http")) errors.push(req.url());
  });
  page.setDefaultTimeout(3500);
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const tap = (selector) => page.locator(selector).first().tap();
  const text = (selector) => page.locator(selector).first().innerText();
  const rows = page.locator(".set-row");
  const bounds = async (selector) => {
    for (const el of await page.locator(selector).all()) {
      const r = await el.boundingBox();
      assert.ok(
        r &&
          r.x >= 0 &&
          r.x + r.width <= width + 0.1 &&
          r.y >= 0 &&
          r.y + r.height <= height + 0.1 &&
          r.width >= 43.9 &&
          r.height >= 43.9,
        selector + " at " + width + "px: " + JSON.stringify(r),
      );
    }
  };
  await bounds(".day-cell");
  await tap("#btn-block");
  for (const n of [4, 6, 5]) {
    await tap('[data-weeks="' + n + '"]');
    assert.match(
      await text("#plan-modal-content"),
      new RegExp("Weeks 1–" + (n - 1) + " · " + (n - 2) + " → 0 RIR"),
    );
    assert.match(await text("#plan-modal-content"), /4–5 RIR/);
  }
  await page.keyboard.press("Escape");
  await tap(".session-row");
  await bounds(".day-pick-btn");
  await tap('.lift-move[data-dir="1"]');
  await tap("#plan-modal-footer button");
  assert.match(await text(".session-row"), /Chest-supported row/);
  await tap("#btn-accept-plan");
  assert.match(await text("#exercise-meta"), /Exercise 2 of 6/);
  await tap('[data-step=weight][data-delta="2.5"]');
  await tap('[data-step=reps][data-delta="-1"]');
  await tap('[data-rir="3"]');
  await rows.nth(1).tap();
  await tap("#btn-log-set");
  assert.match(await rows.nth(1).innerText(), /82.5 kg × 7\s+3/);
  assert.ok(await page.locator("#sample-banner").isHidden());
  await bounds(
    "#btn-log-set, .set-row.is-selected, #btn-add-set, #btn-skip-rest",
  );
  await page.waitForFunction(() =>
    document.querySelector("#rest-time").textContent.startsWith("1:"),
  );
  await tap("#btn-skip-rest");
  await rows.first().tap();
  await tap('[data-step=weight][data-delta="-2.5"]');
  await rows.nth(2).tap();
  assert.match(await rows.first().innerText(), /80 kg/);
  await tap("#btn-log-set");
  assert.match(await text("#complete-panel"), /3 of 3/);
  assert.match(await text("#complete-panel"), /Incline dumbbell press/);
  await tap("#btn-finish-workout");
  await tap('[data-step=weight][data-delta="2.5"]');
  await tap("#btn-log-set");
  assert.ok(await page.locator("#complete-panel").isVisible());
  await tap("#btn-replay-demo");
  await tap("#btn-add-set");
  await rows.last().tap();
  await tap('[data-step=weight][data-delta="2.5"]');
  await tap("#btn-log-set");
  assert.match(await rows.nth(1).innerText(), /80 kg/);
  await tap("#btn-finish-workout");
  assert.match(
    await text("#complete-panel"),
    /ended early[\s\S]*2 of 4[\s\S]*\+5 kg/,
  );
  await tap("#btn-complete-to-plan");
  assert.ok(await page.locator("#screen-plan").isVisible());
  assert.deepEqual(errors, []);
  await page.close();
  console.log(engine, width, height, "passed");
}
try {
  for (const [w, h] of [
    [320, 568],
    [360, 740],
    [390, 844],
    [430, 932],
  ])
    await check(w, h);
} finally {
  await browser.close();
}
