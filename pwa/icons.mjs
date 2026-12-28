// Redraws the PNG icons from public/icons/icon.svg. Run: node pwa/icons.mjs
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const icons = new URL("../public/icons/", import.meta.url);
const rounded = readFileSync(new URL("icon.svg", icons), "utf8");
// The system applies its own mask, so these fill the square.
const square = rounded.replace(' rx="116"', "");
// Android draws this one in a single colour, from its transparency alone.
const outline = rounded
  .replace(/<rect .*\/>/, "")
  .replace('viewBox="0 0 512 512"', 'viewBox="96 85 342 342"');

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
for (const [name, size, svg] of [
  ["icon-192.png", 192, rounded],
  ["icon-512.png", 512, rounded],
  ["icon-maskable-512.png", 512, square],
  ["apple-touch-icon.png", 180, square],
  ["badge-96.png", 96, outline],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`,
  );
  await page.screenshot({
    path: new URL(name, icons).pathname,
    omitBackground: true,
  });
}
await browser.close();
