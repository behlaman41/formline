// Smoke-test the standalone comparison rather than Formline's production bundle.
import assert from "node:assert/strict";
import { chromium, webkit } from "@playwright/test";
const browser =
  process.env.ENGINE === "webkit"
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXECUTABLE })
    : await chromium.launch({ channel: "chrome" });
const studies = ["Neon", "Fable", "Opus"];
const screens = [
  ["Priorities", /calves/i],
  ["Plan", /57/],
  ["Today", /pec deck/i],
  ["Workout", /incline dumbbell press/i],
  ["Summary", /legs/i],
];
const errors = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1350, height: 1080 },
    reducedMotion: "reduce",
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(4000);
  await page.goto(new URL("compare.html", import.meta.url).href);
  const checkWidth = async (w) =>
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      w,
    );
  const ready = async (n, re, w, h) => {
    const f = page.frameLocator('iframe[title="' + n + ' mobile design"]');
    await f.locator("body").filter({ hasText: re }).waitFor();
    const actual = await f
      .locator("body")
      .evaluate(() => [
        innerWidth,
        innerHeight,
        document.scrollingElement.scrollWidth,
      ]);
    assert.deepEqual(
      actual,
      [w, h, w],
      n + ": frame size, scroll width " + actual.join(", "),
    );
    return f;
  };
  for (const [step, re] of screens) {
    await page
      .locator(".switch")
      .getByRole("button", { name: step, exact: true })
      .click();
    await checkWidth(1350);
    await Promise.all(studies.map((n) => ready(n, re, 390, 844)));
    console.log(step, "verified");
  }
  await page.locator(".switch").getByText("Workout", { exact: true }).click();
  await Promise.all(
    studies.map((n) => ready(n, /incline dumbbell press/i, 390, 844)),
  );
  await page.screenshot({ path: "/tmp/formline-comparison.png" });
  await page.locator("#size").selectOption("320");
  await Promise.all(
    studies.map((n) => ready(n, /incline dumbbell press/i, 320, 568)),
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForFunction(
    () => document.querySelectorAll(".study[hidden]").length === 2,
  );
  await checkWidth(375);
  for (const n of studies) {
    await page.locator("#people").getByText(n, { exact: true }).click();
    await ready(n, /incline dumbbell press/i, 320, 568);
  }
  await page.locator("#mobileStep").selectOption("1");
  await ready("Opus", /57/, 320, 568);
  await page.locator("#reset").click();
  await ready("Opus", /57/, 320, 568);
  assert.deepEqual(errors, []);
  console.log(
    "Screen selection, size change, mobile switching and reset passed",
  );
} finally {
  await browser.close();
}
