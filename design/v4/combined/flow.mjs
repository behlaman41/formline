// Exercises the combined prototype's main path from its file URL.
// node flow.mjs                      -> Chrome
// WEBKIT_EXECUTABLE=.../pw_run.sh node flow.mjs -> Chrome + WebKit
import assert from "node:assert/strict";
import { chromium, webkit } from "@playwright/test";
const engines = [["chrome", chromium, { channel: "chrome" }]];
if (process.env.WEBKIT_EXECUTABLE)
  engines.push(["webkit", webkit, { executablePath: process.env.WEBKIT_EXECUTABLE }]);
const file = new URL("index.html", import.meta.url).href;
for (const [name, engine, opts] of engines) {
  const browser = await engine.launch(opts);
  try {
    for (const [width, height] of [[390, 844], [320, 568]]) {
      const p = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: name === "chrome", reducedMotion: "reduce" });
      p.setDefaultTimeout(3000);
      const errors = [];
      await p.route(/^https?:/, (r) => r.abort());
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("request", (r) => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
      const txt = (s) => p.locator(s).innerText();
      const vis = (s) => p.locator(s).waitFor({ state: "visible" }).then(() => true);
      const tap = (s) => p.locator(s).tap();

      // default hash is workout, with the demo state
      await p.goto(file);
      await p.evaluate(() => document.fonts.ready);
      assert.ok(await vis("#s-workout"));
      assert.equal(await txt("#rest-time"), "1:42");
      assert.equal(await txt("#sheet-title"), "Set 2 of 3");
      assert.match((await txt("#log")).replace(/\s+/g, " "), /Log set 2 25 ?kg ?× ?8/);
      assert.match((await txt(".set.saved")).replace(/\s+/g, " "), /25 ?kg ?× ?8 Saved 2 in reserve/);

      // main path
      await p.goto(file + "#priorities");
      await p.reload();
      await tap('#muscles [data-m="Chest"]'); await tap('#muscles [data-m="Back"]');
      assert.equal(await txt("#pri-count"), "4 chosen"); // no cap
      await tap('#muscles [data-m="Chest"]'); await tap('#muscles [data-m="Back"]');
      await tap("#open-detail"); assert.ok(await vis("#detail")); await tap("#close-detail");
      await tap('#s-priorities .primary'); assert.ok(await vis("#s-plan"));
      await tap('#days [data-w="0"]'); assert.ok(await vis("#days .exs"));
      await tap("#reorder"); await tap('[data-mv="1"][data-i="0"]');
      assert.match(await txt("#days .day:first-child"), /Legs/);
      await tap('[data-mv="-1"][data-i="1"]'); await tap("#reorder");
      await tap('#s-plan .primary'); assert.ok(await vis("#s-today"));
      await tap('#wk [data-d="1"]'); assert.equal(await txt("#lineup-h"), "Legs lineup");
      await tap('#wk [data-d="0"]'); assert.equal(await txt("#lineup-h"), "Push lineup");
      await tap('#s-today .primary'); assert.ok(await vis("#s-workout"));

      // steppers, direct entry, effort: field, row and button agree
      await tap("#w-plus"); await tap("#r-minus");
      assert.equal(await p.locator("#w-in").inputValue(), "27.5");
      assert.match((await txt("#log")).replace(/\s+/g, " "), /27\.5 ?kg ?× ?7/);
      await p.locator("#w-in").fill("");
      assert.equal(await p.locator("#log").getAttribute("aria-disabled"), "true");
      await p.locator("#w-in").fill("26");
      await p.locator("#r-in").fill("9");
      await p.locator("#r-in").blur();
      await tap('#effort [data-e="1"]');
      assert.match((await txt("#draft-row")).replace(/\s+/g, " "), /Set 2, not logged yet 26 ?kg ?× ?9 Editing 1 in reserve/);
      assert.match((await txt("#log")).replace(/\s+/g, " "), width < 360 ? /Log set 2 26 ?kg ?× ?9/ : /Log set 2 26 ?kg ?× ?9 ?1 RIR/);
      assert.equal(await p.locator("#log").getAttribute("aria-label"), "Log set 2: 26 kg times 9, 1 in reserve");

      // log, then undo
      await tap("#log");
      assert.equal(await p.locator(".set.saved").count(), 2);
      assert.equal(await txt("#sheet-title"), "Set 3 of 3");
      assert.match(await txt("#rest-time"), /^(2:00|1:5\d)$/);
      await tap("#undo");
      assert.equal(await p.locator(".set.saved").count(), 1);
      assert.equal(await txt("#sheet-title"), "Set 2 of 3");
      assert.equal(await p.locator("#w-in").inputValue(), "26");
      assert.equal(await p.locator('#effort [data-e="1"]').getAttribute("aria-pressed"), "true");
      await tap("#rest-plus"); await tap("#rest-minus"); await tap("#rest-skip");
      assert.equal(await txt("#rest-time"), "Ready");

      // exercise sheet: swap is off after a logged set; jump; prev/next; swap for today
      await tap("#open-x"); assert.ok(await vis("#xsheet"));
      assert.match(await txt("#x-sub"), /1 of 20 sets logged/);
      assert.equal(await p.locator("#open-swap").count(), 0);
      await tap('#xbody [data-x="3"]');
      assert.equal(await txt("#ex-name"), "Triceps Pushdown");
      await tap("#lift-prev"); assert.equal(await txt("#ex-name"), "Pec Deck");
      await tap("#lift-prev"); assert.equal(await txt("#ex-name"), "Barbell Bench Press");
      assert.match(await txt("#open-x"), /Exercise 2 of 6/);
      await tap("#open-x"); await tap("#open-swap");
      await tap('[data-swap="Dumbbell Bench Press"]');
      assert.equal(await txt("#ex-name"), "Dumbbell Bench Press");
      assert.ok(await vis("#ex-swapped"));
      assert.equal(await p.locator("#log").getAttribute("aria-disabled"), "true"); // no invented load
      await tap("#open-x"); await tap("#open-swap");
      await tap('[data-swap="Barbell Bench Press"]');
      assert.equal(await p.locator("#w-in").inputValue(), "60");
      await tap("#lift-prev"); assert.equal(await txt("#ex-name"), "Incline Dumbbell Press");
      assert.ok(await p.locator("#lift-prev").isDisabled());

      // complete the exercise, move on, finish
      await tap("#log"); await tap("#log");
      assert.equal(await txt("#sheet-title"), "All 3 sets logged");
      assert.match(await txt("#log"), /Next: Barbell Bench Press/);
      await tap("#log"); assert.equal(await txt("#ex-name"), "Barbell Bench Press");
      await tap("#finish"); assert.ok(await vis("#s-summary"));
      assert.match((await txt("#s-summary")).replace(/\s+/g, " "), /20 of 20 sets logged/);
      await tap('#s-summary .primary'); assert.ok(await vis("#s-today"));

      // every hash opens its screen with no page-level overflow
      for (const h of ["priorities", "plan", "today", "workout", "summary"]) {
        await p.goto("about:blank"); await p.goto(file + "#" + h);
        assert.ok(await vis("#s-" + h), h);
        assert.ok((await p.evaluate(() => document.scrollingElement.scrollWidth)) <= width + 1, h + " overflow");
      }
      assert.deepEqual(errors, []);
      console.log("ok", name, width + "x" + height);
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
