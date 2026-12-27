// Local-only study verification and stills, independent of the production app.
import { chromium, webkit } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("./", import.meta.url));
const studies = process.argv.slice(2);
const isWebkit = process.env.ENGINE === "webkit";
const browser = isWebkit
  ? await webkit.launch({ executablePath: process.env.WEBKIT_EXECUTABLE })
  : await chromium.launch({ channel: "chrome" });
const screens = ["priorities", "plan", "today", "workout", "summary"];
const errors = [];
const results = [];
try {
  for (const name of studies.length ? studies : ["neon", "fable", "opus"]) {
    for (const [width, height] of [
      [390, 844],
      [320, 568],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: width === 390 ? 2 : 1,
        isMobile: true,
        hasTouch: true,
        reducedMotion: "reduce",
      });
      await page.route(/^https?:/, (route) => route.abort());
      page.on("pageerror", (e) => errors.push([name, e.message]));
      page.on("request", (r) => {
        if (/^https?:/.test(r.url())) errors.push([name, r.url()]);
      });
      const dir = root + "screens/" + name;
      if (!isWebkit) await mkdir(dir, { recursive: true });
      for (const screen of screens) {
        await page.goto("about:blank");
        await page.goto(
          new URL(name + "/index.html#" + screen, import.meta.url).href,
        );
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(160);
        const out = await page.evaluate(() => {
          const box = document.scrollingElement;
          const fields = [
            ...document.querySelectorAll("button, input, [role=button],a"),
          ].filter(
            (b) =>
              b.getBoundingClientRect().width &&
              getComputedStyle(b).visibility !== "hidden",
          );
          return {
            w: box.scrollWidth,
            h: box.scrollHeight,
            viewport: innerWidth,
            copy: document.body.innerText.replace(/\s+/g, " ").slice(0, 460),
            actions: fields.map((b) => [
              b.getAttribute("aria-label") || b.textContent.trim().slice(0, 45),
              ...["x", "y", "width", "height"].map((k) =>
                Math.round(b.getBoundingClientRect()[k]),
              ),
            ]),
          };
        });
        if (out.w > width + 1 || out.viewport > width + 1 || !out.copy)
          errors.push([
            name,
            width,
            screen,
            out.w,
            out.viewport,
            out.copy.slice(0, 40),
          ]);
        console.log(
          name,
          width,
          screen,
          out.w + "×" + out.h,
          out.copy.slice(0, 68),
        );
        results.push({ name, width, screen, ...out });
        if (!isWebkit)
          await page.screenshot({
            path: dir + "/" + screen + (width === 320 ? "-small" : "") + ".png",
            animations: "disabled",
          });
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
}
await writeFile(
  "/tmp/formline-v4-" +
    (isWebkit ? "wk" : "ch") +
    "-" +
    (studies.join("-") || "all") +
    ".json",
  JSON.stringify(results, null, 2),
);
if (errors.length) {
  console.error(errors);
  process.exitCode = 1;
}
