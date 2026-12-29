// Typing numbers and names, and the keyboard that covers the screen (I16).
//
// No desktop browser shows a phone's keyboard. Two stand-ins, each labelled:
//   "over"    the iPhone's way: the window keeps its size, `visualViewport`
//             says that less of it is visible, and it grows back when the field
//             loses focus. The page is told so, no keyboard is really drawn.
//   "shrink"  the way of some Android browsers: the window itself gets shorter.
// Keys are real key presses of a desktop keyboard. Suggestions, dictation, the
// iPhone's own scrolling of the page and its Done bar are not covered.
import { account } from "./account-tools.mjs";
import { r1 } from "../kit.mjs";

const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `typing-${id}`, owner: "workout", title, run, ...more });
const large = (e) => e.kind === "plain" || e.kind === "text200";
const PROXY = {
  over: "The page is told that a keyboard covers it (visualViewport), as on an iPhone. No real keyboard, and the phone’s own scrolling is missing",
  shrink: "The window is made shorter, as some Android browsers do. No real keyboard",
};
/** Number pad with its bar, on an iPhone of that size. */
const height = (t) => (t.env.width < 360 ? 260 : 336);

export const keyboard = {
  async install(t) {
    await t.page.evaluate(() => {
      const view = window.visualViewport;
      let covered = 0;
      Object.defineProperty(view, "height", { configurable: true, get: () => innerHeight - covered });
      const drawn = document.createElement("div");
      drawn.popover = "manual";
      drawn.className = "gate-keyboard";
      drawn.textContent = "stand-in for the keyboard";
      window.__keyboard = (px) => {
        covered = px;
        drawn.style.cssText = `position:fixed;inset:auto 0 0 0;margin:0;border:0;padding:8px;width:100%;max-width:none;height:${px}px;background:#c9ccd3;color:#33363d;font:14px sans-serif;text-align:center;pointer-events:none;box-sizing:border-box`;
        if (!drawn.isConnected) document.documentElement.append(drawn);
        if (px) { drawn.hidePopover(); drawn.showPopover(); } else drawn.hidePopover();
        view.dispatchEvent(new Event("resize"));
      };
      // It goes when the field loses focus, as the real one does.
      document.addEventListener("focusout", () => setTimeout(() => covered && !document.activeElement?.matches("input, textarea") && window.__keyboard(0), 30));
    });
  },
  async open(t, way) {
    if (way === "over") await t.page.evaluate((px) => window.__keyboard(px), height(t));
    else await t.page.setViewportSize({ width: t.env.width, height: t.env.height - height(t) });
    await t.settle(350);
  },
  async close(t, way) {
    if (way === "over") await t.page.evaluate(() => window.__keyboard(0));
    else await t.page.setViewportSize({ width: t.env.width, height: t.env.height });
    await t.settle(350);
  },
};

/** Where a field stands in the part of the window that is left. */
const place = (field, also) =>
  field.evaluate((el, also) => {
    const whole = el.closest(".wk-step-value") ?? el;
    const box = whole.getBoundingClientRect();
    const left = Math.round(window.visualViewport.height);
    const seen = (node) => {
      const b = node?.getBoundingClientRect();
      return Boolean(b && b.top >= -0.5 && b.bottom <= left + 0.5 && node.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)));
    };
    const at = (y) => whole.contains(document.elementFromPoint(box.x + box.width / 2, y));
    return {
      top: Math.round(box.top), bottom: Math.round(box.bottom), left,
      uncovered: at(box.top + 3) && at(box.bottom - 3),
      ...(also && { [also.name]: seen(document.querySelector(also.css)) }),
    };
  }, also);
const inView = (v) => v.top >= 0 && v.bottom <= v.left && v.uncovered;

const well = (t, n) => t.page.locator(".wk-step-value input").nth(n);
const sets = async (t) => (await t.state()).active.entries.flatMap((e) => e.sets).filter((s) => s && s !== "skip");
const inField = (t) => t.page.evaluate(() => Boolean(document.activeElement?.matches("input, textarea")));

for (const way of ["over", "shrink"])
  add(`numbers-${way}`, `Weight and reps with a keyboard (${way === "over" ? "it covers the page" : "it makes the window shorter"})`, async (t) => {
    const proxy = PROXY[way];
    await t.seed("workoutFresh", { route: "#/workout" });
    if (way === "over") await keyboard.install(t);
    // At 200 % the fields are below the fold and the steps have to scroll to them.
    const still = t.env.text ? null : await t.anchors("after", "I16.C S08.C", "After Done the name, both fields and Log are where they were before", { name: t.page.locator(".wk-name"), weight: well(t, 0), reps: well(t, 1), log: t.page.locator(".wk-log-btn") });
    const values = ["82.5", "8"];
    for (const [n, name] of ["weight", "reps"].entries()) {
      const field = well(t, n);
      const visible = t.probe(`${name}-visible`, "I16.C I16.E S08.C", `The ${name} field stays whole and uncovered while the keyboard is there`, () => place(field, { name: "lift name", css: ".wk-name" }), inView, { proxy, budget: "inside what the keyboard leaves" });
      const typed = t.probe(`${name}-replaces`, "I16.E S08.E", `Tapping the ${name} and typing ${values[n]} replaces the number that was there`, () => field.inputValue(), (v) => v === values[n], { proxy: "Desktop key presses after a simulated touch. Whether a phone keeps the number selected after a tap has to be seen on a phone" });
      await typed.wrong("before typing");
      await t.tap(field);
      await keyboard.open(t, way);
      await visible.now();
      await visible.sabotage("the field pushed under the keyboard", () => field.evaluate((el, px) => (el.closest(".wk-step-value").style.translate = `0 ${px}px`), height(t)), () => field.evaluate((el) => (el.closest(".wk-step-value").style.translate = "")));
      const before = await field.boundingBox();
      let after = { ...before, y: before.y + 3 };
      const steady = t.probe(`${name}-steady`, "I16.C S08.C", `Nothing moves under the ${name} while digits are typed`, async () => ({ moved: r1(Math.max(Math.abs(after.x - before.x), Math.abs(after.y - before.y), Math.abs(after.width - before.width))) }), (v) => v.moved <= 1, { budget: "≤ 1 px", proxy });
      await steady.wrong("3 px away");
      let worst = before;
      for (const key of values[n]) {
        await t.page.keyboard.press(key);
        await t.settle(40);
        const now = await field.boundingBox();
        if (Math.abs(now.y - before.y) >= Math.abs(worst.y - before.y)) worst = now;
      }
      after = worst;
      await typed.now();
      await steady.now({ image: false });
      if ((await field.inputValue()) !== values[n]) {
        await field.evaluate((el) => el.select()); // so that what follows is judged on its own
        await t.page.keyboard.type(values[n]);
      }
      const done = t.probe(`${name}-done`, "I16.E S08.E", `Done closes the keyboard, keeps ${values[n]} and logs nothing`, async () => ({ typing: await inField(t), value: await field.inputValue(), logged: (await sets(t)).length }), (v) => !v.typing && v.value === values[n] && v.logged === 0, { proxy: "Enter on a desktop keyboard. An iPhone’s number pad has a Done bar instead, which only takes the focus away" });
      await done.wrong("before Done");
      await t.page.keyboard.press("Enter");
      await keyboard.close(t, way);
      await done.now();
    }
    await still?.now();
    await still?.prove();
    // From one field to the next without Done, which is what people do.
    const [first, second] = [well(t, 0), well(t, 1)];
    await t.tap(first);
    await keyboard.open(t, way);
    const next = t.probe("next-field", "I16.C I16.E S08.C", "With the keyboard open, a tap on the reps goes there: the field has focus, its number is selected, and all of it is in view", async () => ({ ...(await place(second)), focus: await second.evaluate((el) => el === document.activeElement), selected: await second.evaluate((el) => el.selectionEnd - el.selectionStart === el.value.length && el.value !== "") }), (v) => inView(v) && v.focus && v.selected, { proxy });
    await next.wrong("in the weight");
    // Scrolled to by hand if it is behind the keyboard.
    await second.evaluate((el) => el.closest(".wk-step-value").scrollIntoView({ block: "nearest" }));
    await t.settle(200);
    await t.tap(second, { settle: 600 });
    await next.now();
  }, { envs: large });

add("no-accident", "Nothing is logged by accident", async (t) => {
  await t.seed("workoutFresh", { route: "#/workout" });
  await keyboard.install(t);
  const none = t.probe("none", "I16.E S08.E", "Typing, Enter twice, the Done bar, moving to the next field and tapping beside it log nothing", async () => (await sets(t)).length, (n) => n === 0);
  for (const n of [0, 1]) {
    await t.tap(well(t, n));
    await keyboard.open(t, "over");
    await t.page.keyboard.type("7");
    await t.page.keyboard.press("Enter");
    await t.page.keyboard.press("Enter");
    await t.tap(well(t, n));
    await t.page.keyboard.press("Tab");
    await t.page.evaluate(() => document.activeElement?.blur()); // the Done bar
    await t.tap(well(t, n));
    await t.page.touchscreen.tap(t.env.width / 2, 90); // the lift's name
    await t.settle(300);
  }
  await none.now();
  const odd = t.probe("odd-keys", "I16.E", "Letters, a minus and a second point do not get in, and a comma counts as a point", async () => {
    await well(t, 0).evaluate((el) => { el.focus(); el.select(); });
    await t.page.keyboard.type("8a2,5-.e");
    await t.page.keyboard.press("Enter");
    return well(t, 0).inputValue();
  }, (v) => /^82[.,]5$/.test(v));
  odd.judgeOnly("letters let in", "8a2,5-.e");
  await odd.now();
  // The keyboard goes away between touching and letting go, as on a phone.
  await well(t, 0).evaluate((el) => { el.focus(); el.select(); });
  await t.page.keyboard.type("82.5");
  await well(t, 1).evaluate((el) => { el.focus(); el.select(); });
  await t.page.keyboard.type("8");
  await keyboard.open(t, "over");
  const once = t.probe("log-once", "I16.E I17.E S08.E", "Log pressed while the keyboard is open stores exactly what was typed, once", () => sets(t), (v) => v.length === 1 && v[0].kg === 82.5 && v[0].reps === 8, { proxy: PROXY.over });
  await once.wrong("before Log");
  const log = t.page.locator(".wk-log-btn");
  const box = await log.boundingBox();
  const left = t.env.height - height(t);
  await t.observe("log-in-reach", "I16.C S08.C", "Whether Log can be reached without closing the keyboard first", { bottom: Math.round(box.y + box.height), visibleHeight: left, reachable: box.y + box.height <= left }, { proxy: PROXY.over });
  if (box.y + box.height > left) await t.page.keyboard.press("Enter");
  await t.settle(300);
  await t.tap(log, { settle: 500 });
  await once.now({ within: 800 });
  await none.wrong("after a real Log");
});

/**
 * A field in a sheet or on a page of its own, with the button that uses it.
 * A phone scrolls to such a field by itself, which no desktop browser does. So
 * a field that is only covered is no fault here, one that cannot be reached is.
 */
async function named(t, { id, rows, field, button, text }) {
  await t.tap(field);
  await keyboard.open(t, "shrink");
  const reach = t.probe(`${id}-short`, rows, "In a window as short as a keyboard leaves it, the field can be brought into view whole", async () => {
    await field.evaluate((el) => el.scrollIntoView({ block: "nearest" }));
    return place(field);
  }, inView, { proxy: `${PROXY.shrink}. The browser’s scrolling to the field is done by the test`, budget: "inside what the keyboard leaves" });
  await reach.sabotage("the field pushed out of the window", () => field.evaluate((el) => (el.style.cssText = "position:fixed;top:200vh")), () => field.evaluate((el) => (el.style.cssText = "")));
  await reach.now();
  await keyboard.close(t, "shrink");
  await keyboard.install(t);
  await field.focus();
  await keyboard.open(t, "over");
  const seen = t.probe(`${id}-visible`, rows, "The field stays whole and uncovered over the keyboard", () => place(field), (v) => (inView(v) ? true : v.top >= 0 && v.top < t.env.height ? { limit: `Covered (its lower edge is at ${v.bottom} of ${v.left}). An iPhone moves the page up for a field with focus. Look at it on a phone` } : false), { proxy: PROXY.over, budget: "inside what the keyboard leaves" });
  await seen.sabotage("the field pushed out of the window", () => field.evaluate((el, px) => (el.style.translate = `0 ${px}px`), 3 * t.env.height), () => field.evaluate((el) => (el.style.translate = "")));
  await seen.now();
  if (button) {
    const box = await button.boundingBox();
    const left = t.env.height - height(t);
    await t.observe(`${id}-button`, rows, "Whether the button can be reached without closing the keyboard", { bottom: Math.round(box.y + box.height), visibleHeight: left, reachable: box.y + box.height <= left }, { proxy: PROXY.over, image: false });
  }
  await field.evaluate((el) => el.select());
  const typed = t.probe(`${id}-typed`, rows, "What is typed stands in the field", () => field.inputValue(), (v) => v === text);
  await typed.wrong("before typing");
  await t.page.keyboard.type(text);
  await typed.now({ image: false });
}
add("name-sheet", "A name in a sheet, with a keyboard", async (t) => {
  await account(t, { route: "#/account" });
  await t.tap("Change name", { settle: 600 });
  await named(t, { id: "sheet", rows: "I16.C I16.E S24.C", field: t.page.getByRole("textbox", { name: "Your name" }), button: t.button("Save", t.sheet()), text: "Noor" });
}, { envs: large });
add("name-join", "A name on the way in, with a keyboard", async (t) => {
  await account(t, { state: null, mode: "open", route: "#/join/an-invite-code" });
  await named(t, { id: "join", rows: "I16.C I16.E S22.C", field: t.page.getByRole("textbox", { name: "Your name" }), button: t.button("Create passkey and join"), text: "Noor" });
}, { envs: large });
add("search", "Searching exercises, with a keyboard", async (t) => {
  await t.seed(null);
  for (let i = 0; i < 3; i++) await t.tap("Continue", { settle: 450 });
  await t.tap(/avoid/i, { settle: 600 });
  const field = t.page.getByRole("searchbox", { name: "Search exercises" });
  await t.visible(field);
  await named(t, { id: "search", rows: "I16.C I16.E S04.C", field, text: "curl" });
  const shown = () => t.sheet().getByRole("checkbox").evaluateAll((all) => all.map((el) => (el.getAttribute("aria-label") || el.closest("label")?.innerText || "").split("\n")[0]));
  const found = t.probe("results", "I16.E S04.E", "The list holds only what was searched for", shown, (v) => v.length > 0 && v.every((x) => /curl/i.test(x)));
  await found.now({ within: 800 });
  await field.fill("");
  await t.settle(200);
  await found.wrong("without a search");
}, { envs: large });

export default cases;
