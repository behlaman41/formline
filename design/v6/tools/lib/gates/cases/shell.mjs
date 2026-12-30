// What all screens share: tabs, sheets, focus, keys, reduced motion.
import { uncovered } from "../kit.mjs";
const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `shell-${id}`, owner: "shell", title, run, ...more });
const hash = (t) => t.page.evaluate(() => location.hash);
const nav = (t) => t.page.getByRole("navigation", { name: "Main" });
const link = (t, name) => nav(t).getByRole("link", { name });
const deload = (t) => t.page.locator("[data-deload]").or(t.page.getByRole("button", { name: /Deload/ })).first();
const centre = async (loc) => { const b = await loc.first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const pressed = (loc) => loc.first().evaluate((el) => Boolean((el.closest("[data-pressed]") ?? el.querySelector("[data-pressed]"))));

add("next-tap", "The first tap after a screen change", async (t) => {
  await t.seed("month", { route: "#/history" });
  const row = () => t.page.locator("[data-item] button, [data-item] a, .fl-list .fl-row").nth(2);
  const open = async () => {
    const at = await centre(row());
    await t.page.touchscreen.tap(at.x, at.y);
    await t.page.waitForFunction(() => location.hash.startsWith("#/session/"), undefined, { timeout: 3000 });
    return at;
  };
  // How long the spot of the last tap stays shut, from the finger going up.
  const shut = async (damage) => {
    await t.page.evaluate((damage) => {
      window.__shut = null;
      const up = (e) => {
        const [x, y, t0] = [e.clientX, e.clientY, performance.now()];
        if (damage) {
          const cover = document.createElement("div");
          cover.className = "ui-tapped";
          cover.style.cssText = `position:fixed;z-index:9999;left:${x}px;top:${y}px;width:48px;height:48px`;
          // After the click, which would else meet it.
          setTimeout(() => document.body.append(cover), 60);
          setTimeout(() => cover.remove(), 900);
        }
        let clear = 0;
        const look = () => {
          clear = document.elementFromPoint(x, y)?.matches(".ui-tapped") || document.querySelector(".ui-tapped") ? 0 : clear + 1;
          const ms = performance.now() - t0;
          // A new screen may come some frames later: only a lasting clear counts.
          if (clear === 1) window.__shutAt = ms;
          if (clear < 20) requestAnimationFrame(look);
          else window.__shut = Math.round(window.__shutAt);
        };
        requestAnimationFrame(look);
      };
      addEventListener("pointerup", up, { capture: true, once: true });
    }, damage);
    await open();
    await t.page.waitForFunction(() => window.__shut !== null, undefined, { timeout: 5000 });
    return t.page.evaluate(() => window.__shut);
  };
  let long = await shut(true);
  const free = t.probe("free-again", "I01.D I02.D I03.D", "The spot of the last tap answers again within 500 ms of a screen change", async () => long, (v) => v <= 500, { budget: "≤ 500 ms" });
  await free.wrong("a cover that stays 900 ms");
  free.record.witnesses.at(-1).kind = "sabotage";
  await t.back();
  long = await shut(false);
  await free.now();
  await t.settle(600);
  await t.back();
  const elsewhere = t.probe("elsewhere", "I01.D I03.D", "A tap in another place right after the change counts at once", () => hash(t), (v) => v === "#/history");
  await open();
  await elsewhere.wrong("before the second tap");
  await t.settle(800);
  await t.back();
  const at = await open();
  const back = t.page.locator(".fl-back");
  const b = await centre(back);
  if (Math.hypot(b.x - at.x, b.y - at.y) < 60) throw new Error("Back lies under the row that was pressed, this proves nothing");
  await t.page.touchscreen.tap(b.x, b.y);
  await elsewhere.now({ within: 1500 });
}, { envs: (e) => ["chrome-390", "webkit-390"].includes(e.key) });

add("tap-flash", "The browser’s own blue tap colour", async (t) => {
  const seen = {};
  const look = async (name) => {
    seen[name] = await t.page.evaluate(() => {
      const root = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
      const all = [...root.querySelectorAll("a[href], button, summary, label, input, select, textarea")].filter((el) => el.getClientRects().length);
      const flash = all.filter((el) => {
        const c = getComputedStyle(el).getPropertyValue("-webkit-tap-highlight-color");
        if (!c) throw new Error("This browser does not tell its tap colour");
        return !/, 0\)$|^transparent$|\/ 0\)$/.test(c);
      });
      return { controls: all.length, flash: flash.length, such: [...new Set(flash.map((el) => (el.getAttribute("aria-label") || el.innerText || el.tagName).replace(/\s+/g, " ").trim().slice(0, 24)))].slice(0, 5) };
    });
  };
  await t.seed(null);
  await look("how to start");
  await t.steps();
  await look("setup goal");
  await t.tap("Continue", { settle: 500 });
  await look("setup priorities");
  await t.tap("Continue", { settle: 500 });
  await look("setup time");
  for (const [name, route] of [["today", "#/today"], ["history", "#/history"], ["plan", "#/plan"], ["settings", "#/settings"]]) {
    await t.seed("month", { route });
    await look(name);
  }
  await t.seed("workoutLogging", { route: "#/workout" });
  await look("workout");
  await t.tap("Set options");
  await look("workout options");
  const none = t.probe("no-flash", "I01.D I02.D I11.D I12.D I13.D I14.D I15.D", "No control asks the browser for its blue tap flash", async () => Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.flash ? `${v.flash} of ${v.controls}: ${v.such.join(", ")}` : `0 of ${v.controls}`])), (v) => Object.values(v).length === 10 && Object.values(v).every((x) => /^0 of [1-9]/.test(x)), { proxy: "The tap colour each control asks for. A desktop browser does not draw it" });
  const kept = seen.workout;
  await none.sabotage("the browser’s own colour given back", async () => {
    await t.page.addStyleTag({ content: "*{-webkit-tap-highlight-color:rgba(51,181,229,.4)!important}" }).catch(() => t.page.evaluate(() => document.querySelectorAll("*").forEach((el) => el.style.setProperty("-webkit-tap-highlight-color", "rgba(51,181,229,.4)", "important"))));
    await look("workout");
  }, () => void (seen.workout = kept));
  await none.now();
}, { envs: (e) => ["chrome-390", "chrome-320"].includes(e.key) });

add("tabs", "Rapid tabs", async (t) => {
  await t.seed("long", { route: "#/today" });
  const at = {};
  for (const n of ["Today", "History", "Plan", "Settings"]) at[n] = await centre(link(t, n));
  const go = async () => { for (const n of ["History", "Plan", "Today", "History", "Settings", "Plan"]) await t.page.touchscreen.tap(at[n].x, at[n].y); };
  await t.film("film", "I02.C I03.C", "The bar stands still through six quick tab changes", { bar: ".fl-tabs", first: ".fl-tabs a" }, go, { ms: 1100 });
  await t.settle(400);
  const lands = t.probe("lands", "I02.D I02.E I02.C", "Six quick taps end on the last tab: one mark, its screen, no sheet", async () => ({ hash: await hash(t), marks: await nav(t).locator("[aria-current]").allInnerTexts(), h1: await t.page.locator("main h1").count(), sheets: await t.sheet().count() }), (v) => v.hash === "#/plan" && v.marks.join().trim() === "Plan" && v.h1 === 1 && !v.sheets);
  await lands.now();
  await t.tab("Today");
  await lands.wrong("on another tab");
  // Every frame between a tap and the next screen has a heading.
  const blank = async (damage) => {
    await t.page.evaluate((damage) => {
      window.__blank = { frames: 0, empty: 0 };
      const end = performance.now() + 500;
      if (damage) setTimeout(() => (document.querySelector("main").style.display = "none"), 100);
      const look = () => {
        const h = document.querySelector("main h1");
        window.__blank.frames++;
        if (!h || !h.checkVisibility() || +getComputedStyle(document.querySelector("main")).opacity < 0.05) window.__blank.empty++;
        if (performance.now() < end) requestAnimationFrame(look);
        else window.__blank.done = true;
      };
      requestAnimationFrame(look);
    }, damage);
    if (!damage) await t.page.touchscreen.tap(at.History.x, at.History.y);
    await t.page.waitForFunction(() => window.__blank.done);
    if (damage) await t.page.evaluate(() => (document.querySelector("main").style.display = ""));
    return t.page.evaluate(() => window.__blank);
  };
  let value = await blank(true);
  const none = t.probe("no-blank", "I02.D I02.C", "No frame is blank on the way", async () => value, (v) => v.frames >= 5 && v.empty === 0, { budget: "0 blank frames" });
  await none.wrong("the screen hidden on purpose");
  value = await blank(false);
  await none.now();
  // A tab keeps its place.
  await t.page.locator(".fl-scroll").evaluate((el) => (el.scrollTop = 200));
  const place = t.probe("keeps-place", "I02.C I03.C", "Each tab keeps how far it was scrolled", () => t.page.locator(".fl-scroll").evaluate((el) => el.scrollTop), (v) => Math.abs(v - 200) <= 1, { budget: "≤ 1 px" });
  await t.tab("Plan");
  await place.wrong("on another tab");
  await t.tab("History");
  await place.now();
});

const leave = {
  "phone-back": ["the phone’s Back", "#/history", (t) => t.page.evaluate(() => history.back())],
  "app-back": ["the app’s Back", "#/history", (t, at) => t.page.touchscreen.tap(at.back.x, at.back.y)],
  tab: ["the Plan tab", "#/plan", (t, at) => t.page.touchscreen.tap(at.plan.x, at.plan.y)],
};
for (const [id, [how, want, act]] of Object.entries(leave))
  add(`mid-push-${id}`, `Leaving in the middle of a push with ${how}`, async (t) => {
    await t.seed("long", { route: "#/history" });
    const row = t.page.locator("[data-item]").nth(3).getByRole("button");
    await t.page.locator(".fl-scroll").evaluate((el) => (el.scrollTop = 170));
    await t.settle(250);
    const was = { y: (await row.boundingBox()).y, top: await t.page.locator(".fl-scroll").evaluate((el) => el.scrollTop) };
    const middle = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const at = { plan: middle(await t.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Plan" }).boundingBox()) };
    // Once in peace, to know where Back will be.
    await t.tap(row, { settle: 600 });
    at.back = middle(await t.page.locator(".fl-back").boundingBox());
    const read = async () => ({
      hash: await t.page.evaluate(() => location.hash.replace(/(session)\/.*/, "$1")), heading: await t.page.locator("main h1").first().innerText(), mains: await t.page.locator("main").count(),
      moving: await t.page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getTiming().iterations === 1).length),
      askew: await t.page.locator("main").first().evaluate((el) => [el, ...el.querySelectorAll("[data-pane], .fl-scroll")].some((n) => { const x = getComputedStyle(n); return x.transform !== "none" || x.opacity !== "1"; })),
      ...(want === "#/history" && { off: await row.boundingBox({ timeout: 500 }).then((b) => Math.round(Math.abs(b.y - was.y) * 10) / 10).catch(() => null) }),
    });
    const lands = t.probe("lands", "I03.E I03.C S13.C", `${how[0].toUpperCase()}${how.slice(1)} during the push leads to the right screen at rest${want === "#/history" ? ", with the row where it was" : ""}, and address and heading agree`, read, (v) => v.hash === want && (want === "#/history" ? v.heading === "History" && v.off !== null && v.off <= 1 : /plan/i.test(v.heading) || v.heading !== "History") && v.mains === 1 && !v.moving && !v.askew, { budget: "≤ 1 px, nothing left moving" });
    await lands.wrong("in the workout that was opened");
    await t.back();
    await t.settle(500);
    const tries = [];
    for (const pause of [20, 70, 130]) {
      await uncovered(t.page);
      const p = middle(await row.boundingBox());
      // The push is known to be under way when its animation runs.
      const running = t.page.evaluate(() => new Promise((done) => { const until = performance.now() + 1500; const look = () => { const a = document.querySelector("main")?.getAnimations({ subtree: true }).find((x) => x.playState === "running"); if (document.querySelector(".fl-back") && a) done(true); else if (performance.now() > until) done(false); else requestAnimationFrame(look); }; look(); }));
      await t.page.touchscreen.tap(p.x, p.y);
      const under = await running;
      await t.page.waitForTimeout(pause);
      const mid = await t.page.evaluate(() => { const a = document.querySelector("main")?.getAnimations({ subtree: true }).find((x) => x.playState === "running"); return a ? Math.round(a.currentTime) : null; });
      await act(t, at);
      await t.settle(900);
      const end = await read();
      tries.push({ pause, under, mid, hash: end.hash, off: end.off });
      if (pause !== 130) {
        if (end.hash !== "#/history") {
          await t.tab("History");
          await t.settle(500);
          await t.page.locator(".fl-scroll").evaluate((el, y) => (el.scrollTop = y), was.top);
          await t.settle(200);
        }
      }
    }
    await lands.now();
    const every = t.probe("every-moment", "I03.E I03.C", "The same at three moments of the push, at least one of them while the screen was still moving", async () => tries, (v) => v.some((x) => x.mid !== null) && v.every((x) => x.hash === want && (x.off === undefined || (x.off !== null && x.off <= 1))));
    every.judgeOnly("stuck in the workout", [{ pause: 20, under: true, mid: 40, hash: "#/session", off: null }]);
    await every.now({ image: false });
    await t.reload();
    const after = t.probe("reload", "I03.E", "A reload stays there, so the browser’s history agrees with the screen", async () => t.page.evaluate(() => location.hash), (v) => v === want);
    after.judgeOnly("somewhere else", "#/session/x");
    await after.now({ image: false });
  });

add("sheet", "Sheets: focus, closing, opening again at once", async (t) => {
  await t.seed("month");
  const opener = deload(t);
  const inside = t.probe("focus-in", "I05.E", "An open sheet has the focus, and Tab never leaves it", async () => {
    const out = [];
    for (let i = 0; i < 12; i++) {
      await t.page.keyboard.press("Tab");
      out.push(await t.page.evaluate(() => { const el = document.activeElement; return !el || el === document.body ? "window" : el.closest("dialog[open]") ? "sheet" : "page"; }));
    }
    return { page: out.filter((x) => x === "page").length, sheet: out.filter((x) => x === "sheet").length };
  }, (v) => v.page === 0 && v.sheet > 0);
  await inside.wrong("without a sheet");
  const still = await t.anchors("behind", "I05.C I06.C", "What lies behind does not move when a sheet opens and closes", { title: t.page.locator("main h1"), tabs: nav(t) });
  await t.tap(opener);
  await inside.now();
  const closed = t.probe("closes", "I05.E I05.C I06.E", "Close, Escape, the backdrop and the phone’s Back each close only the sheet, and focus goes back to what opened it", async () => ({ sheets: await t.sheet().count(), hash: await hash(t), focus: /Deload/.test(await t.focus()), leaving: await t.page.locator(".is-leaving").count() }), (v) => !v.sheets && v.hash === "#/today" && v.focus && !v.leaving);
  await closed.wrong("while it is open");
  const seen = [];
  for (const way of ["Close", "Escape", "backdrop", "Back"]) {
    if (!(await t.sheet().count())) await t.tap(opener, { settle: 500 });
    if (way === "Close") await t.tap(t.sheet().getByRole("button", { name: "Close" }));
    else if (way === "Escape") await t.page.keyboard.press("Escape");
    else if (way === "backdrop") await t.page.touchscreen.tap(t.env.width / 2, 30);
    else await t.page.goBack();
    await t.settle(500);
    const ok = await closed.now({ image: false });
    seen.push(`${way}: ${ok ? "yes" : "NO"}`);
    if (!ok) break;
  }
  closed.record.note = seen.join(", ");
  await still.now();
  await still.prove();
  // Closed and opened again before it has left.
  const at = await centre(opener);
  await t.tap(opener, { settle: 450 });
  const x = await centre(t.sheet().getByRole("button", { name: "Close" }));
  await t.page.touchscreen.tap(x.x, x.y);
  await t.page.waitForTimeout(300);
  await t.page.touchscreen.tap(at.x, at.y);
  await t.settle(700);
  const again = t.probe("again", "I05.D", "Opened again at once, it opens, once and in full", async () => ({ sheets: await t.page.locator("dialog[open]").count(), opacity: await t.page.locator("dialog[open] .ui-panel").evaluate((el) => +getComputedStyle(el).opacity, null, { timeout: 500 }).catch(() => 0) }), (v) => v.sheets === 1 && v.opacity === 1);
  await again.now();
  await t.page.keyboard.press("Escape");
  await t.settle(500);
  await again.wrong("closed");
  // Double tap on the backdrop.
  await t.tap(opener, { settle: 500 });
  const under = t.probe("double-tap", "I05.D I06.D", "A double tap on the backdrop closes the sheet and presses nothing behind it", async () => ({ hash: await hash(t), sheets: await t.sheet().count(), workout: await t.page.locator(".wk-top").count() }), (v) => v.hash === "#/today" && !v.sheets && !v.workout);
  await under.wrong("while it is open");
  for (let i = 0; i < 2; i++) await t.page.touchscreen.tap(t.env.width / 2, 30);
  await t.settle(600);
  await under.now();
});

add("nested", "A view inside a sheet: Back goes one step", async (t) => {
  await t.seed("workoutFresh", { route: "#/workout" });
  await t.tap("Set options");
  const edge = t.page.locator("dialog[open] .ui-panel");
  await t.settle(300);
  const depth = async () => ({ view: await t.sheet().getAttribute("aria-label", { timeout: 300 }).catch(() => null) ?? ((await t.sheet().count()) ? (await t.sheet().innerText()).split("\n")[0] : "none"), sheets: await t.sheet().count(), hash: await hash(t) });
  const first = await depth();
  const one = t.probe("one-step", "I05.C I04.C S12.C", "The phone’s Back leads from the swap to the options, then to the workout", depth, (v) => v.sheets === 1 && v.view === first.view);
  await t.tap(/^Swap exercise/, { settle: 700 });
  await one.wrong("in the swap");
  await t.back();
  await one.now();
  const two = t.probe("two-steps", "I05.C I04.C", "… and the second Back closes the sheet over the same workout", depth, (v) => v.sheets === 0 && v.hash === "#/workout");
  await two.wrong("after the first Back");
  await t.back();
  await two.now();
  await t.observe("edge", "I05.C", "Height of the sheet", (await edge.count()) ? "still open" : "closed", { image: false });
});

add("press", "Press: tint, pan away, held key, focus ring", async (t) => {
  await t.seed("month", { route: "#/plan" });
  const button = t.button("New plan");
  const { x, y } = await centre(button);
  const box = JSON.stringify(await button.boundingBox());
  const tint = t.probe("tint", "I01.C I01.D I01.E", "A held press tints the button and moves nothing", async () => ({ pressed: await pressed(button), same: JSON.stringify(await button.boundingBox()) === box }), (v) => v.pressed && v.same);
  await tint.wrong("before the press");
  const hold = async (type, dy) => {
    if (t.cdp) return t.cdp.send("Input.dispatchTouchEvent", { type: { down: "touchStart", move: "touchMove", up: "touchEnd" }[type], touchPoints: type === "up" ? [] : [{ x, y: y + (dy ?? 0) }] });
    if (type === "down") return t.page.mouse.move(x, y).then(() => t.page.mouse.down());
    if (type === "move") return t.page.mouse.move(x, y + dy);
    return t.page.mouse.up();
  };
  const how = t.cdp ? null : "WebKit cannot hold a finger from outside, so this is the mouse";
  tint.record.proxy = how;
  await hold("down");
  await t.page.waitForTimeout(80);
  await tint.now();
  await hold("move", 14);
  await hold("move", 60);
  await t.page.waitForTimeout(80);
  const away = t.probe("pan-away", "I01.D I01.E", "Moving away takes the tint back, and letting go there does nothing", async () => ({ pressed: (await button.count()) > 0 && (await pressed(button)), hash: await t.page.evaluate(() => location.hash) }), (v) => !v.pressed && v.hash === "#/plan", { proxy: how });
  await hold("up");
  await t.settle(300);
  await away.now();
  await t.tap(button);
  await away.wrong("after a real tap");
  await t.tap("Cancel");
  await t.settle(500);
  // A held key.
  await t.page.evaluate(() => {
    window.__clicks = 0;
    document.addEventListener("click", (e) => /Swap/.test(e.target.closest("button")?.ariaLabel ?? "") && (window.__clicks++, e.stopPropagation(), e.preventDefault()), true);
  });
  const held = t.probe("held-key", "I01.D I01.E", "A key that is held down presses once", () => t.page.evaluate(() => window.__clicks), (n) => n === 1);
  await held.wrong("before the key");
  await t.page.getByRole("button", { name: /^Swap / }).first().focus();
  for (let i = 0; i < 5; i++) await t.page.keyboard.down("Enter");
  await t.page.keyboard.up("Enter");
  await t.settle(150);
  await held.now();
  // The ring: only for keys, 2 px, and told apart from what is behind it.
  const ring = t.probe("focus-ring", "I01.E", "Keys show a focus ring of 2 px that stands out, a touch shows none", () => t.page.evaluate(() => {
    const el = document.activeElement;
    const cs = getComputedStyle(el);
    const rgb = (c) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    let behind = [255, 255, 255];
    for (let at = el.parentElement; at; at = at.parentElement) { const c = rgb(getComputedStyle(at).backgroundColor); if (c.length === 3 || c[3] === 1) { behind = c; break; } }
    const [a, b] = [lum(rgb(cs.outlineColor)), lum(behind)].sort((p, q) => q - p);
    return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), ratio: Math.round(((a + 0.05) / (b + 0.05)) * 10) / 10 };
  }), (v) => v.style === "solid" && v.width >= 2 && v.ratio >= 3, { budget: "≥ 2 px, ≥ 3:1", proxy: "Computed colours" });
  await t.tap(link(t, "Plan"));
  await ring.wrong("after a touch");
  // Desktop WebKit skips links and buttons with Tab, unless Option is held.
  await t.page.keyboard.press(t.engine === "webkit" ? "Alt+Tab" : "Tab");
  await ring.now();
});

add("undo", "Undo: where it stands, and where focus goes", async (t) => {
  await t.seed("month");
  await t.tap(deload(t));
  await t.tap(t.sheet().getByRole("button", { name: /^Skip the deload/ }), { settle: 700 });
  const undo = t.button("Undo");
  await t.visible(undo);
  const free = t.probe("covers-nothing", "I19.E I19.C", "The message covers no other control", () => t.page.evaluate(() => {
    const pane = document.querySelector(".fl-scroll");
    const edge = pane.getBoundingClientRect();
    return [...document.querySelectorAll("button, a[href], summary")].filter((el) => {
      // What a closed row holds has a size, but cannot be seen.
      if (!el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true })) return false;
      const b = el.getBoundingClientRect();
      const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
      if (!b.height || (pane.contains(el) && (y < edge.top + 4 || y > edge.bottom - 4))) return false;
      const hit = document.elementFromPoint(x, y);
      return !el.contains(hit) && !hit?.contains(el);
    }).map((el) => el.textContent.slice(0, 30));
  }), (v) => v.length === 0);
  await free.sabotage("a bar fixed over the tabs", () => t.page.evaluate(() => { const el = document.createElement("div"); el.id = "gate-bar"; el.style.cssText = "position:fixed;left:0;right:0;bottom:0;height:80px;z-index:9999"; document.body.append(el); }), () => t.page.evaluate(() => document.getElementById("gate-bar").remove()));
  await free.now();
  const spoken = t.probe("spoken", "I19.E", "It is announced politely", () => t.page.locator("[role=status], [aria-live]").evaluateAll((all) => all.map((el) => el.textContent.trim()).filter(Boolean).join(" ")), (v) => v !== "");
  await spoken.now();
  await undo.focus();
  await t.page.keyboard.press("Enter");
  await t.settle(700);
  const focus = t.probe("focus", "I19.E", "Focus is not lost when the message goes", async () => ({ focus: await t.focus(), undo: await undo.count() }), (v) => v.focus !== "nothing" && !v.undo);
  await focus.now();
  await t.page.evaluate(() => document.activeElement.blur());
  await focus.wrong("focus taken away on purpose");
  await t.page.reload();
  await t.settle(700);
  await spoken.wrong("a screen without a message");
});

add("reduced", "Reduced motion, also when it is switched on in the middle", async (t) => {
  await t.seed("month");
  const watch = (what) => t.page.evaluate((what) => {
    window.__moves = [];
    const end = performance.now() + 700;
    const look = () => {
      for (const a of document.getAnimations()) {
        const frames = a.effect?.getKeyframes?.() ?? [];
        const el = a.effect?.target;
        const cs = el && getComputedStyle(el);
        const spatial = frames.some((f) => ["transform", "translate", "scale", "rotate", "height", "top", "left", "width", "gridTemplateRows"].some((p) => f[p] && !/^(none|0px|matrix\(1, 0, 0, 1, 0, 0\)|1)$/.test(f[p])));
        const ms = a.effect.getComputedTiming().duration;
        if (spatial && ms > 1 && a.playState === "running" && cs) window.__moves.push(`${el.className || el.tagName} ${a.animationName || a.transitionProperty} ${ms} ms`);
      }
      if (performance.now() < end) requestAnimationFrame(look);
      else window.__moves.done = true;
    };
    look();
    return what;
  }, what);
  const journey = async () => {
    const moves = new Set();
    const step = async (act) => {
      await watch("");
      await act();
      await t.page.waitForFunction(() => window.__moves.done);
      for (const m of await t.page.evaluate(() => [...window.__moves])) moves.add(m);
    };
    await step(() => t.tap(deload(t), { settle: 0 }));
    await step(() => t.page.keyboard.press("Escape"));
    await step(() => t.tap(t.page.locator("main .td-lineup summary").first(), { settle: 0 }));
    await step(() => t.tab("History"));
    await step(() => t.tap(t.page.locator("[data-item]").first().getByRole("button"), { settle: 0 }));
    await step(() => t.tap(t.page.locator(".fl-back"), { settle: 0 }));
    await step(() => t.tab("Today"));
    return [...moves];
  };
  let value = null;
  const calm = t.probe("nothing-moves", "I01.E I02.E I04.E I05.E I06.E I21.E", "With reduced motion nothing travels, grows or slides: sheets, tabs, pushes, disclosures", async () => value, (v) => v.length === 0, { budget: "0 spatial animations", proxy: "Read from the running animations of every frame" });
  await t.page.emulateMedia({ reducedMotion: "no-preference" });
  value = await journey();
  await calm.wrong("the same way with motion allowed");
  await t.page.emulateMedia({ reducedMotion: "reduce" });
  await t.settle(200);
  value = await journey();
  await calm.now();
  // Switched on while a sheet is on its way.
  await t.page.emulateMedia({ reducedMotion: "no-preference" });
  await t.tap(deload(t), { settle: 0 });
  await t.page.waitForTimeout(90);
  await t.page.emulateMedia({ reducedMotion: "reduce" });
  await t.page.waitForTimeout(80);
  const rest = () => t.page.evaluate(() => { const p = document.querySelector("dialog[open] .ui-panel"); if (!p) return null; const b = p.getBoundingClientRect(); return { below: Math.round(b.bottom - innerHeight), opacity: +getComputedStyle(p).opacity }; });
  const mid = t.probe("mid-flight", "I05.E I05.D", "A sheet on its way arrives at once when reduced motion is switched on", rest, (v) => v && Math.abs(v.below) <= 1 && v.opacity === 1, { budget: "at rest within 100 ms" });
  await mid.now();
  await mid.sabotage("the sheet held 40 px low", () => t.page.evaluate(() => (document.querySelector("dialog[open] .ui-panel").style.translate = "0 40px")), () => t.page.evaluate(() => (document.querySelector("dialog[open] .ui-panel").style.translate = "")));
}, { envs: (e) => e.kind === "reduced" });

add("large-text", "Text at 200 %: what grows", async (t) => {
  const sizes = () => t.page.evaluate(() => {
    const of = (s) => { const el = document.querySelector(s); return el ? Math.round(parseFloat(getComputedStyle(el).fontSize) * 10) / 10 : null; };
    return { pageTitle: of("main h1"), section: of("main h2"), sheetTitle: of("dialog[open] h2, dialog[open] h1"), body: of("main p"), button: of("main button"), tab: of(".fl-tabs a") };
  });
  const grown = {};
  const fixed = [];
  for (const [place, route] of [["Today", "#/today"], ["Plan", "#/plan"], ["History", "#/history"], ["Settings", "#/settings"]]) {
    await t.seed("month", { route });
    if (place === "Today") await t.tap(deload(t));
    const large = await sizes();
    await t.page.evaluate(() => (document.documentElement.style.fontSize = ""));
    await t.settle(200);
    const normal = await sizes();
    grown[place] = Object.fromEntries(Object.keys(large).filter((k) => large[k] && normal[k]).map((k) => [k, `${normal[k]} → ${large[k]}`]));
    for (const k of Object.keys(large)) if (large[k] && normal[k] && large[k] < normal[k] * 1.95) fixed.push(`${place} ${k} ${normal[k]} → ${large[k]}`);
  }
  await t.observe("sizes", "S06.E S13.E S16.E S18.E I05.E", "Type sizes in px at 100 % → 200 % text", grown);
  const all = t.probe("grows", "S06.E S13.E S16.E S18.E I05.E I02.E", "Every kind of text doubles at 200 %", async () => fixed, (v) => v.length === 0, { budget: "× 2 (1.95 allowed)", proxy: "The root font size is doubled, as Safari’s text zoom and Chrome’s font setting do" });
  all.judgeOnly("a title that stays", ["Today pageTitle 34 → 34"]);
  await all.now();
}, { envs: (e) => e.kind === "text200" });
export default cases;
