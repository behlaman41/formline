// In ../app run npm run build, then in separate terminals run both servers:
// npm run dev -- --port 4387 --strictPort
// npm run preview -- --port 4388 --strictPort
// Then node ../out/capture.cjs. Keep fixtures.json across rounds. REGENERATE=1 rebuilds it.
// Optional filters ONLY=chrome|webkit WIDTH=320|390 PART=setup|today|history|plan|workout|finish|edges|production
const { chromium, webkit } = require("../app/node_modules/playwright"),
  fs = require("node:fs"),
  path = require("node:path");
const root = __dirname,
  url = "http://localhost:4387/",
  env = process.env;
const file = (n) => path.join(root, n),
  write = (n, v) => fs.writeFileSync(file(n), JSON.stringify(v, null, 2));
const read = (n, fallback) =>
  fs.existsSync(file(n)) ? JSON.parse(fs.readFileSync(file(n))) : fallback;
fs.mkdirSync(file("screens"), { recursive: true });
const wanted = (n) => !env.PART || env.PART.split(",").includes(n);
async function run(browser, engine, width) {
  const height = width === 390 ? 844 : 568,
    wk = engine === "webkit",
    key = engine + "-" + width;
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "Asia/Kolkata",
    isMobile: true,
    hasTouch: true,
  });
  const p = await context.newPage(),
    c = wk ? null : await context.newCDPSession(p);
  // Vite dev rejects font URLs outside the copy via the linked dependencies.
  // Resolve only those exact font filenames from the copy's own production build.
  const dir = file("../app/dist/assets");
  await p.route(/localhost:4387\/.*\.woff2?$/, async (route) => {
    const base = path.basename(route.request().url()),
      ext = path.extname(base);
    const f = fs
      .readdirSync(dir)
      .find(
        (f) =>
          f.startsWith(base.slice(0, -ext.length) + "-") && f.endsWith(ext),
      );
    if (f)
      return route.fulfill({
        path: path.join(dir, f),
        contentType: "font/" + ext.slice(1),
      });
    await route.continue();
  });
  const db = read("metrics-" + key + ".json", {});
  p.setDefaultTimeout(4200);
  p.on("pageerror", (e) => console.error(key, e.message));
  if (c)
    await c.send("Emulation.setEmulatedMedia", {
      features: [{ name: "display-mode", value: "standalone" }],
    });
  await p.addInitScript(() => {
    if (!matchMedia("(display-mode: standalone)").matches)
      Object.defineProperty(navigator, "standalone", {
        value: true,
        configurable: true,
      });
  });
  await p.clock.setFixedTime(new Date("2026-12-27T09:30:00+05:30"));
  const l = (s) => p.locator(s).first(),
    click = async (s) => {
      await (typeof s === "string" ? l(s) : s).click();
      await p.waitForTimeout(85);
    },
    btn = (name) =>
      p.getByRole("button", { name, exact: typeof name === "string" }).first(),
    b = (n) => click(btn(n)),
    esc = async () => {
      await p.keyboard.press("Escape");
      await p.waitForTimeout(100);
    };
  const show = async (s, block = "start") => {
    await (typeof s === "string" ? l(s) : s).evaluate(
      (e, block) => e.scrollIntoView({ block }),
      block,
    );
    await p.waitForTimeout(90);
  };
  const scroll = async (s, y = 1e5) => {
    await l(s).evaluate((e, y) => (e.scrollTop = y), y);
    await p.waitForTimeout(80);
  };
  const tab = (n) => click('.fl-tabs a[href="#/' + n + '"]');
  async function snap(n) {
    await p.waitForTimeout(125);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(85);
    const name = n + (wk ? "-webkit" : "") + "-" + width;
    db[n] = await p.evaluate(() => {
      const rect = (e) => {
        const r = e.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height].map((x) => +x.toFixed(1));
      };
      const result = {
        engine: navigator.userAgent,
        fonts: Array.from(document.fonts)
          .filter((f) => f.status === "loaded" || f.status === "error")
          .map((f) => f.family + " " + f.status),
        mode: matchMedia("(display-mode: standalone)").matches,
        standalone: navigator.standalone,
        viewport: [innerWidth, innerHeight, visualViewport.height],
        document: [
          document.documentElement.scrollWidth,
          document.documentElement.scrollHeight,
          scrollY,
        ],
        boxes: {},
        small: [],
        copy: "",
      };
      for (const s of [
        ".fl-app",
        ".fl-scroll",
        ".fl-scroll>.fl-column",
        ".fl-eyebrow",
        ".fl-title",
        ".fl-facts-line",
        ".fl-block",
        ".fl-week",
        ".fl-lineup",
        ".fl-line-link",
        ".fl-footer",
        ".fl-footer button",
        ".fl-tabs",
        ".fs-scroll",
        ".fs-foot",
        ".wk-nav",
        ".wk-top",
        ".wk-editor",
        ".wk-primary",
        ".wk-rest",
        ".fl-sheet-scroll",
        ".wk-dialog-scroll",
        ".fs-sheet-scroll",
        "dialog",
        ".fl-toast",
      ]) {
        const e = document.querySelector(s);
        if (!e) continue;
        result.boxes[s] = {
          xywh: rect(e),
          client: e.clientHeight,
          content: e.scrollHeight,
          scroll: e.scrollTop,
          padding: getComputedStyle(e).padding,
        };
      }
      const area = document.querySelector("dialog[open]") || document.body;
      for (const el of area.querySelectorAll(
        "label,a,summary,button,input:not([type=hidden]),[role=slider]",
      )) {
        if (el.matches("input") && el.closest("label")) continue;
        const [x, y, w, h] = rect(el);
        if (w && h && (w < 43.95 || h < 43.95))
          result.small.push([
            el.className,
            el.getAttribute("aria-label") || el.innerText.slice(0, 45),
            w,
            h,
          ]);
      }
      const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
      let t;
      while ((t = walker.nextNode())) {
        const closed = t.parentElement.closest("details:not([open])");
        if (closed && !closed.querySelector("summary")?.contains(t)) continue;
        if (
          !t.textContent.trim() ||
          t.parentElement.closest('[class$="-sr"],script,style,svg')
        )
          continue;
        const r = document.createRange();
        r.selectNodeContents(t);
        if (r.getClientRects().length) result.copy += t.textContent + " ";
      }
      result.copy = result.copy.replace(/\s+/g, " ").trim();
      return result;
    });
    await p.screenshot({
      path: file("screens/" + name + ".png"),
      animations: "disabled",
    });
    write("metrics-" + key + ".json", {
      ...read("metrics-" + key + ".json", {}),
      [n]: db[n],
    });
    console.log(name);
  }
  async function seed(kind) {
    await p.clock.setFixedTime(
      new Date(
        Date.parse("2026-12-27T09:30:00+05:30") +
          (kind === "deload" ? 7 : kind === "complete" ? 12 : 0) * 86400000,
      ),
    );
    const data = read("fixtures.json", {})[kind];
    if (!data) throw Error("Run Chrome 390 setup first");
    await p.evaluate(async (data) => {
      const m = await import("/src/storage.ts");
      await m.replaceState(m.importData(data));
      history.replaceState(null, "", "#/today");
    }, data);
    await p.reload();
    await p.waitForSelector("h1");
    await p.waitForTimeout(150);
  }
  async function make() {
    write(
      "fixtures.json",
      await p.evaluate(async () => {
        const s = await import("/src/storage.ts"),
          d = await import("/src/simulation/driver.ts"),
          m = await import("/src/model.ts");
        let fresh = await s.loadState();
        const out = { fresh: s.exportData(fresh) };
        const end = Date.now(),
          day = d.DAY;
        let state = d.begin(fresh.plan, end - 21 * day);
        const log = (entry, session) => {
          const id = entry.slot.exerciseId,
            ex = m.exercise(id);
          const kg =
            ex.type === "bodyweight"
              ? 0
              : /squat|bench-press|barbell-row|pulldown/.test(id)
                ? 60
                : /lateral|curl|fly/.test(id)
                  ? 10
                  : 30;
          return d
            .compliant(kg)(entry, session)
            .map((v) =>
              ex.isUnilateral
                ? { ...v, sides: { left: v.reps, right: v.reps } }
                : v,
            );
        };
        for (let i = 0; i < 12; i++) {
          state = d.train(
            state,
            end - (21 - 7 * Math.floor(i / 4) - [0, 1, 3, 4][i % 4]) * day,
            { log, feedback: { workload: "right", discomfort: false } },
          );
          if (i === 0) out.single = s.exportData(state);
        }
        out.main = s.exportData(state);
        let full = d.perform(d.open(state, end - 52 * 60000), { log });
        out.full = s.exportData(full);
        state = d.close(full);
        out.long = s.exportData(state);
        for (let i = 1; i < 8; i++) {
          state = d.train(state, end + [0, 1, 3, 4, 7, 8, 10, 11][i] * day, {
            log,
          });
          if (i === 3) out.deload = s.exportData(state);
        }
        out.complete = s.exportData(state);
        for (const k in out) {
          try {
            s.importData(out[k]);
          } catch (e) {
            throw Error(k + " " + e);
          }
        }
        return out;
      }),
    );
  }
  try {
    await p.goto(url);
    await p.waitForSelector("h1");
    if (!wk && wanted("setup")) {
      await snap("setup-goal");
      await b("Continue");
      await snap("setup-priorities");
      await b(/^Adjust all muscles/);
      await snap("setup-all-muscles");
      await scroll(".fs-sheet-scroll");
      await snap("setup-all-muscles-end");
      await b(/^Recent weekly sets/);
      await scroll(".fs-sheet-scroll");
      await snap("setup-recent");
      await esc();
      await b("Continue");
      await snap("setup-time");
      await click("label.fs-switch-row");
      await scroll(".fs-scroll");
      await snap("setup-weekdays");
      await click("label.fs-switch-row");
      await b("Continue");
      await snap("setup-equipment");
      await show(p.getByRole("heading", { name: "Training volume" }));
      await snap("setup-volume-levels");
      await scroll(".fs-scroll", 0);
      for (const [i, n] of [
        [0, "stations"],
        [1, "avoid"],
      ]) {
        await click(p.locator(".fs-link-row").nth(i));
        await snap("setup-" + n);
        if (i) {
          await l("input[type=search]").fill("zzzz");
          await snap("setup-avoid-empty");
          await l("input[type=search]").fill("");
        }
        await esc();
      }
      await scroll(".fs-scroll");
      await snap("setup-volume");
      await b(/^Effort and block/);
      await scroll(".fs-scroll");
      await snap("setup-effort");
      await b("Build my plan");
      await snap("setup-review");
      await scroll(".fs-scroll");
      await snap("setup-review-end");
      await b("Accept plan");
      await p.waitForSelector(".fl-app");
      await p.waitForTimeout(300);
      if (
        width === 390 &&
        (!fs.existsSync(file("fixtures.json")) || env.REGENERATE)
      )
        await make();
      await tab("history");
      await snap("history-empty");
    }
    if (wanted("today")) {
      for (const seedName of ["fresh", "main", "long"]) {
        await seed(seedName);
        const n = seedName === "main" ? "today" : "today-" + seedName;
        await snap(n);
        if (width === 390) {
          if (c)
            await c
              .send("Emulation.setSafeAreaInsetsOverride", {
                insets: { top: 47, bottom: 34, left: 0, right: 0 },
              })
              .catch((e) => console.error(e.message));
          else
            await p
              .addStyleTag({
                content:
                  ".fl-scroll{padding-top:47px}.fl-tabs{padding-bottom:34px}",
              })
              .then((e) => e.evaluate((x) => (x.id = "inset-test")));
          await snap(n + "-insets");
          await scroll(".fl-scroll");
          await snap(n + "-insets-end");
          await scroll(".fl-scroll", 0);
          if (c)
            await c.send("Emulation.setSafeAreaInsetsOverride", {
              insets: { top: 0, bottom: 0, left: 0, right: 0 },
            });
          else
            await p.evaluate(() =>
              document.getElementById("inset-test").remove(),
            );
        }
        await scroll(".fl-scroll");
        await snap(n + "-end");
      }
      if (!wk) {
        await seed("main");
        await click(".fl-lineup summary");
        await snap("today-row");
        await show(".fl-lineup summary");
        await snap("today-row-detail");
        await scroll(".fl-scroll");
        await b(/^Deload /);
        await snap("today-deload-sheet");
        await esc();
        await scroll(".fl-scroll", 0);
        await click(p.locator(".fl-week button").nth(1));
        await snap("today-preview");
        await seed("fresh");
        await scroll(".fl-scroll");
        await b(/^Deload /);
        await snap("today-deload-options");
        await b(/^Go lighter next week/);
        await snap("today-deload-toast");
      }
    }
    if (wk) return;
    if (wanted("history")) {
      await seed("main");
      await tab("history");
      await snap("history");
      await scroll(".fl-scroll");
      await snap("history-end");
      await scroll(".fl-scroll", 0);
      await click(".fl-row");
      await snap("history-session");
      await scroll(".fl-scroll");
      await snap("history-session-end");
      await tab("history");
      await click('[href="#/exercises"]');
      await snap("history-exercises");
      await b(/^Barbell Bench Press/);
      await snap("history-trend");
      await b("Reps");
      await snap("history-trend-reps");
      await b("Total work");
      await snap("history-trend-work");
      await scroll(".fl-scroll");
      await snap("history-trend-end");
      await seed("single");
      await tab("history");
      await click('[href="#/exercises"]');
      await click(".fl-row");
      await snap("history-trend-single");
      await seed("main");
      await tab("settings");
      await snap("settings");
      await scroll(".fl-scroll");
      await snap("settings-data");
      const choose = async (content) => {
        const f = p.waitForEvent("filechooser");
        await b("Restore backup");
        await (
          await f
        ).setFiles({
          name: "formline.json",
          mimeType: "application/json",
          buffer: Buffer.from(content),
        });
        await p.waitForTimeout(140);
      };
      await choose(read("fixtures.json").single);
      await snap("settings-restore");
      await esc();
      await choose("bad file");
      await snap("settings-restore-error");
    }
    if (wanted("plan")) {
      await seed("main");
      await tab("plan");
      await snap("plan-workouts");
      await click(".fl-day-head");
      await snap("plan");
      for (const [i, n] of [
        [0, "notes"],
        [1, "why"],
      ]) {
        const head = p.locator(".fl-fold>summary").nth(i);
        await click(head);
        await show(head);
        await snap("plan-" + n);
        await click(head);
      }
      await show(p.getByRole("heading", { name: "Direct sets per week" }));
      await snap("plan-direct-sets");
      await show(p.getByRole("heading", { name: "Also trained" }));
      await snap("plan-also-trained");
      await click(".fl-section .fl-card details summary");
      await snap("plan-also-trained-open");
      await scroll(".fl-scroll", 0);
      await click(".fl-day-head");
      await click(".fl-day-body button");
      await snap("swap-plan");
      await scroll(".fl-sheet-scroll");
      await snap("swap-plan-end");
      await scroll(".fl-sheet-scroll", 0);
      await click("dialog label.fs-switch-row");
      await snap("swap-avoid-off");
      await click("dialog label.fs-switch-row");
      await snap("swap-avoid");
      await click(".swap-choices button");
      await snap("plan-swap-toast");
      await p.reload();
      await p.waitForSelector(".fl-avoided-fold");
      await click(".fl-avoided-fold summary");
      await show(".fl-avoided-fold", "center");
      await snap("plan-avoid");
      await b(/^Allow .* again/);
      await snap("plan-allow-toast");
      await seed("main");
      await tab("plan");
      await b("New plan");
      await snap("plan-new-sheet");
      await click("dialog .fl-primary");
      await snap("plan-new-goal");
      await seed("main");
      await tab("plan");
      await b("Edit plan and goals");
      await snap("plan-editor");
      await b("Rename plan");
      await snap("plan-editor-rename");
      await esc();
      await click(".fs-block");
      await snap("plan-editor-block");
      await esc();
      await b("Reorder");
      await snap("plan-editor-reorder");
      await click(".fs-schedule-head button");
      await click(".fs-session");
      await snap("plan-editor-day");
      await click(".fs-lift-name");
      await snap("plan-editor-exercise");
      await b("Swap");
      await snap("plan-editor-swap");
      await esc();
      await scroll(".fs-sheet-scroll");
      await snap("plan-editor-day-end");
      await b("Add exercise");
      await snap("plan-editor-add");
      await esc();
      await esc();
      await click(".fs-notes");
      await snap("plan-editor-notes");
      await scroll(".fs-sheet-scroll");
      await snap("plan-editor-notes-end");
      await esc();
      await scroll(".fs-scroll", 0);
      await b("Goals");
      await snap("plan-editor-goals");
    }
    if (wanted("workout")) {
      await seed("fresh");
      await b("Start Upper");
      await snap("workout-first");
      await click(".wk-log-btn");
      await snap("workout-validation");
      await seed("main");
      await b("Start Upper");
      await snap("workout-set-editor");
      await click(".wk-title");
      await snap("workout-list");
      await esc();
      await b(/^Target /);
      await snap("workout-target");
      await scroll(".wk-dialog-scroll");
      await snap("workout-target-end");
      await esc();
      await b("Set options");
      await snap("workout-set-options");
      await b(/^Swap exercise/);
      await snap("swap-today");
      await b("From now on");
      await snap("swap-permanent");
      await esc();
      await scroll(".wk-top");
      await snap("workout-sets");
      await scroll(".wk-top", 0);
      await p.getByRole("textbox", { name: "Reps", exact: true }).fill("7");
      await click(".wk-log-btn");
      await snap("workout-rest");
      await b("Extend rest by 15 seconds");
      await snap("workout-rest-extended");
      await b("Set options");
      await snap("workout-undo");
      await esc();
      await click(".wk-back");
      await snap("today-resume");
      await b("Discard workout");
      await snap("today-discard");
      await esc();
      await tab("plan");
      await snap("plan-active");
      await tab("today");
      await b("Resume workout");
      await b("Finish");
      await snap("workout-finish-early");
      await scroll(".wk-dialog-scroll");
      await snap("workout-finish-early-end");
      await b("Finish and skip the rest");
      await snap("summary-early");
    }
    if (wanted("finish")) {
      await seed("full");
      await snap("workout-complete");
      await scroll(".wk-top");
      await snap("workout-feedback");
      await b("Finish");
      await snap("workout-finish");
      await click("dialog summary");
      await snap("workout-finish-feedback");
      await click("dialog .wk-primary");
      await snap("summary");
      await scroll(".fl-scroll");
      await snap("summary-end");
      await seed("deload");
      await snap("today-deload");
      await scroll(".fl-scroll");
      await snap("today-deload-end");
      await seed("complete");
      await snap("block-complete");
      await b("Start next block");
      await snap("block-toast");
    }

    if (wanted("edges")) {
      await seed("main");
      await p.evaluate(async () => {
        const st = await import("/src/storage.ts"),
          d = await import("/src/simulation/driver.ts");
        let s = await st.loadState();
        for (const i of [2, 1, 0])
          s = d.train(s, Date.now() - (i + 0.2) * d.DAY);
        await st.replaceState(s);
      });
      await p.reload();
      await p.waitForSelector(".fl-today");
      await click(".fl-footer button");
      await click(".wk-title");
      await click("dialog .wk-exercises li:last-child button");
      await snap("workout-unilateral");
      await b("Unequal");
      await snap("workout-unequal");
      await seed("main");
      await p.clock.setFixedTime(new Date("2027-01-12T09:30:00+05:30"));
      await p.reload();
      await p.waitForSelector(".fl-today");
      await snap("today-return");
      await seed("fresh");
      await click(".fl-lineup summary");
      await show(".fl-lineup summary");
      await snap("today-first-row");
      await seed("main");
      await b("Start Upper");
      await b("Set options");
      await b(/^Swap exercise/);
      await b("From now on");
      await click(".swap-choices button");
      await snap("workout-swap-toast");
      await seed("main");
      await b("Start Upper");
      await p.getByRole("textbox", { name: "Reps", exact: true }).fill("4");
      await click(".wk-log-btn");
      await snap("workout-stop");
      await b("Discomfort");
      await snap("workout-discomfort");
      await b("Continue");
      await p.waitForTimeout(350);
      await click(".wk-log-list button");
      await snap("workout-edit-logged");
      await b("Set options");
      await snap("workout-edit-options");
      await seed("main");
      await b("Start Upper");
      await b("Set options");
      await b(/^Skip this set/);
      await snap("workout-skipped");
      await seed("main");
      await b("Start Upper");
      await l("input[name=kg]").focus();
      await snap("workout-focus");
      await p.setViewportSize({ width, height: height - 260 });
      await snap("workout-reduced-height");
      await p.setViewportSize({ width, height });
      await seed("main");
      await tab("plan");
      await b("Edit plan and goals");
      await b(/^Change training volume/);
      await snap("plan-editor-volume");
      await seed("main");
      await tab("plan");
      await b("Edit plan and goals");
      await click(".fs-session");
      await click(".fs-lift-name");
      await b("Remove");
      await snap("plan-editor-undo");
      await esc();
      await b("Cancel");
      await snap("plan-editor-discard");
      await seed("main");
      await tab("history");
      await click('[href="#/exercises"]');
      await b(/^Barbell Bench Press/);
      await l(".fl-plot").press("ArrowLeft");
      await snap("history-trend-selected");
      await seed("main");
      await b("Start Upper");
      await click(".wk-back");
      await b("Discard workout");
      await click("dialog .fl-primary");
      await snap("today-discard-toast");
      await seed("main");
      await tab("settings");
      await p.evaluate(() => {
        Object.defineProperty(navigator, "standalone", { value: false });
      });
      await tab("today");
      await tab("settings");
      await snap("settings-browser");
      await p.evaluate(() => {
        Object.defineProperty(navigator, "userAgent", {
          value: "iPhone",
          configurable: true,
        });
      });
      await tab("today");
      await tab("settings");
      await snap("settings-install-ios");
      await scroll(".fl-scroll");
      await snap("settings-install-ios-end");
    }
    if (wanted("production")) {
      await p.goto("http://localhost:4388/");
      await p.waitForSelector("h1");
      await p.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      await p.reload();
      await p.waitForSelector("h1");
      const f = p.waitForEvent("filechooser");
      await b("Restore a backup");
      await (
        await f
      ).setFiles({
        name: "formline.json",
        mimeType: "application/json",
        buffer: Buffer.from(read("fixtures.json").main),
      });
      await p.waitForSelector(".fl-today");
      await snap("today-restored");
      await p.reload();
      await p.waitForSelector(".fl-today");
      await snap("today-production");
      await tab("settings");
      await snap("settings-ready");
      await scroll(".fl-scroll");
      await snap("settings-ready-data");
    }
  } catch (e) {
    console.error(
      key,
      e,
      await p
        .locator("body")
        .innerText()
        .catch(() => ""),
    );
    throw e;
  } finally {
    await context.close();
  }
}
(async () => {
  for (const engine of ["chrome", "webkit"]) {
    if (env.ONLY && env.ONLY !== engine) continue;
    const b = await (engine === "chrome"
      ? chromium.launch({ channel: "chrome" })
      : webkit.launch({
          executablePath:
            env.WEBKIT_EXECUTABLE ||
            process.env.HOME +
              "/Library/Caches/ms-playwright/webkit-2359/pw_run.sh",
        }));
    try {
      for (const w of [390, 320])
        if (!env.WIDTH || env.WIDTH == w) await run(b, engine, w);
    } finally {
      await b.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
