// Browsers, the environments of §7, and one fresh page per case.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { importFromApp } from "../build.mjs";

const SIZE = { 390: 844, 320: 568 };
const env = (engine, width, more = {}) => {
  const tag = Object.keys(more).filter((k) => k !== "text")[0] ?? (more.text ? "text200" : "");
  return { key: [engine, width, tag].filter(Boolean).join("-"), engine, width, height: SIZE[width], kind: tag || "plain", ...more };
};
export const ENVS = [
  env("chrome", 390),
  env("chrome", 320),
  env("webkit", 390),
  env("webkit", 320),
  env("chrome", 390, { insets: { top: 47, bottom: 34 } }),
  env("chrome", 320, { text: 2 }),
  env("webkit", 320, { text: 2 }),
  env("chrome", 390, { reduced: true }),
  env("webkit", 390, { reduced: true }),
];

export async function launch(appDir, engine) {
  const pw = await importFromApp(appDir, "@playwright/test");
  if (engine === "chrome") return pw.chromium.launch({ channel: "chrome" });
  const path = process.env.WEBKIT_EXECUTABLE || join(homedir(), "Library/Caches/ms-playwright/webkit-2359/pw_run.sh");
  if (!existsSync(path)) throw new Error(`No WebKit at ${path}. Set WEBKIT_EXECUTABLE or pass --browser chrome.`);
  return pw.webkit.launch({ executablePath: path });
}

export async function openPage(browser, env, { cpu = 1, context: { browserTab = false, ...more } = {} } = {}) {
  const context = await browser.newContext({
    viewport: { width: env.width, height: env.height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
    reducedMotion: env.reduced ? "reduce" : "no-preference",
    locale: "en-US",
    timezoneId: "Asia/Kolkata",
    serviceWorkers: "block",
    ...more,
  });
  // As installed on the home screen, which is how the app is meant to be used,
  // or as a tab of a browser. A headless browser is neither.
  await context.addInitScript((installed) => {
    const real = window.matchMedia;
    window.matchMedia = (query) =>
      /display-mode: standalone/.test(query)
        ? { matches: installed, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
        : real.call(window, query);
  }, !browserTab);
  if (env.text)
    await context.addInitScript(
      (scale) => addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = `${scale * 100}%`)),
      env.text,
    );
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  let cdp = null;
  if (env.engine === "chrome") {
    cdp = await context.newCDPSession(page);
    if (env.insets)
      await cdp.send("Emulation.setSafeAreaInsetsOverride", {
        insets: { top: env.insets.top, topMax: env.insets.top, bottom: env.insets.bottom, bottomMax: env.insets.bottom },
      });
    if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  }
  return { context, page, cdp };
}
