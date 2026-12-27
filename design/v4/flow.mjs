// Check the primary mobile interactions inside the actual local comparison.
import assert from "node:assert/strict";
import { chromium, webkit } from "@playwright/test";
const engines = [chromium, ...(process.env.WEBKIT_EXECUTABLE ? [webkit] : [])];
const todo = process.argv.slice(2);
for (const engine of engines) {
  const browser = await engine.launch(
    engine === chromium
      ? { channel: "chrome" }
      : { executablePath: process.env.WEBKIT_EXECUTABLE },
  );
  try {
    for (const name of todo.length ? todo : ["Neon", "Fable", "Opus"]) {
      const p = await browser.newPage({
        viewport: { width: 1360, height: 1110 },
        hasTouch: true,
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(2400);
      const errors = [];
      await p.route(/^https?:/, (route) => route.abort());
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("request", (r) => {
        if (/^https?:/.test(r.url())) errors.push(r.url());
      });
      await p.goto(new URL("compare.html", import.meta.url).href);
      const frame = p.frameLocator(
        'iframe[title="' + name + ' mobile design"]',
      );
      const content = () => frame.locator("body").innerText();
      const expectPage = (pattern) =>
        frame.getByText(pattern).filter({ visible: true }).first().waitFor();
      async function tap(re) {
        const control = frame.getByRole("button", { name: re }).first();
        if (await control.count()) {
          await control.waitFor();
          await control.tap();
        } else await frame.getByText(re).first().tap();
      }
      try {
        await p
          .locator(".switch")
          .getByText("Priorities", { exact: true })
          .click();
        await expectPage(/continue/i);
        await frame.locator("body").evaluate(async () => {
          await document.fonts.ready;
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          );
        });
        await tap(/continue|review plan|build.*plan|next.*plan|see.*plan/i);
        await expectPage(/accept.*plan/i);
        await tap(/accept.*plan|use.*plan|save.*plan|start.*plan/i);
        await expectPage(/start push/i);
        await tap(/^start (push|workout|training|session)/i);
        await expectPage(/log set 2/i);
        {
          await tap(/more weight|2.5 kg more|increase weight/i);
          await tap(/less reps|1 rep less|decrease reps/i);
          assert.match(await content(), /27\.5\s*kg\s*×\s*7/i);
        }
        await tap(/^(3|3 RIR|3 reps in reserve)$/i);
        await tap(/log set 2/i);
        await expectPage(/log set 3|set 3 of 3/i);
        await tap(/^undo/i);
        await expectPage(/log set 2/i);
        await tap(/^finish/i);
        await expectPage(/legs/i);
        assert.deepEqual(errors, []);
        console.log(engine.name(), name, "pass");
      } catch (e) {
        console.log(
          engine.name(),
          name,
          e.message.slice(0, 150),
          (await content()).replace(/\s+/g, " ").slice(0, 360),
          errors,
        );
        process.exitCode = 1;
      } finally {
        await p.close();
      }
    }
  } finally {
    await browser.close();
  }
}
