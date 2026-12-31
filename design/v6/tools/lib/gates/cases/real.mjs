// Accounts with Formline's own server: joining, recovering, signing in, and the
// lists behind an account. See real-server.mjs for what stands in for passkeys.
import { readFile } from "node:fs/promises";
import { accepted, open, passkeyProxy, passkeys, realServer, signIn, visit } from "../real-server.mjs";

const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `real-${id}`, owner: "account", title, run, ...more });
const hash = (t) => t.page.evaluate(() => location.hash);
const heading = (t) => t.page.evaluate(() => document.querySelector("main h1")?.textContent.trim() ?? "");
const text = (t) => t.page.locator("main").innerText().then((x) => x.replace(/\s+/g, " "));
const names = (t, list) => t.page.getByRole("list", { name: list }).getByRole("listitem").evaluateAll((all) => all.map((el) => (el.querySelector("b, .ac-item-title")?.textContent ?? el.innerText).trim()));
const keysMade = (t) => t.keys.count();
/** Newer versions say that a link is dead as soon as it is opened. Older ones
 * once somebody has typed a name and tried it. */
const tryLink = async (t, name) => {
  const field = t.page.getByRole("textbox", { name: "Your name" });
  const dead = t.page.getByRole("heading", { name: /doesn’t work/ });
  await t.visible(field.or(dead));
  await t.settle(600);
  if (await dead.count()) return false;
  await field.fill(name);
  return true;
};
const start = async (t, env) => {
  const site = await realServer(t, env);
  const admin = await site.admin();
  const keys = (t.keys = await passkeys(t));
  t.fixture = "Formline’s own server on an empty database, people made through its API";
  return { site, admin, keys };
};
/** Lets the server do its work and holds its answer back. */
const slow = (t, path, ms) =>
  t.page.route(path, async (route) => {
    const wait = typeof ms === "function" ? ms(route.request()) : ms;
    if (!wait) return route.continue();
    const response = await route.fetch();
    await t.page.waitForTimeout(wait).catch(() => {});
    await route.fulfill({ response }).catch(() => {});
  });

/** Every frame from now on: is there a sign that something is going on? */
const watchBusy = (t) =>
  t.page.evaluate(() => {
    let began = performance.now();
    window.__signs = [];
    addEventListener("click", (event) => (began = event.timeStamp), { capture: true, once: true });
    const look = () => {
      const button = document.querySelector(".ac-enter .ui-primary");
      const sign = !document.querySelector(".ac-enter") ? "left" : button?.getAttribute("aria-busy") === "true" ? button.innerText.trim() : document.querySelector("[role=alert]") ? "error" : "idle";
      const last = window.__signs.at(-1);
      if (last?.[0] !== sign) window.__signs.push([sign, Math.round(performance.now() - began)]);
      if (sign !== "left") requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });

/** What joining and recovering have in common, from the press to the new screen. */
async function wayIn(t, { row, action, api, button }) {
  const proxy = passkeyProxy(t);
  await slow(t, `**${api}`, 900);
  const film = async () => {
    await watchBusy(t);
    await t.film("still", `${row}.C I25.C`, "While the passkey is made and the server answers, the heading and the button stay where they are", { heading: ".ac-enter h1", button: ".ac-enter .ui-primary" }, () => t.tap(action, { settle: 0 }), { ms: 600 });
  };
  await film();
  await t.page.waitForFunction(() => window.__signs.at(-1)[0] === "left", undefined, { timeout: 15_000 });
  let signs = [["idle", 0], ["idle again", 20], ["left", 900]];
  const said = t.probe("never-idle", `${row}.D I25.D`, "From the press until the next screen, the button says all the time that work goes on", async () => signs, (v) => {
    const from = v.findIndex(([s]) => s !== "idle");
    return from >= 0 && v[from][1] <= 100 && v.at(-1)[0] === "left" && v.slice(from, -1).length > 0 && v.slice(from).every(([s]) => !/^idle|error/.test(s));
  }, { proxy: `${proxy}. The server’s answer is held back for 0.9 s`, budget: "busy within 100 ms of the click, then in every frame" });
  await said.judgeOnly("idle in the middle", [["idle", 0], ["Joining…", 30], ["idle", 300], ["left", 900]]);
  signs = await t.page.evaluate(() => window.__signs);
  await said.now({ image: false });
  await t.observe("time-to-screen", `${row}.D`, "Milliseconds from the click to each message and to the next screen, 0.9 s of it held back on purpose", signs, { proxy, image: false });
  await t.page.unroute(`**${api}`);
  await t.settle(500);
  return button;
}

add("join", "Joining with an invite, all the way", async (t) => {
  const { site, admin } = await start(t);
  const link = await site.invite(admin);
  await visit(t, link);
  const people = async () => (await site.people(admin)).map((p) => `${p.displayName}, ${p.joinedBy ?? "first"}`);
  const joined = t.probe("joined", "S22.E I25.E", "The invite makes one account with the typed name, and leads into the app", async () => ({ people: await people(), hash: (await hash(t)).slice(0, 7), heading: await heading(t) }), (v) => v.people.length === 2 && v.people[1] === "Noor, invite" && !/join/.test(v.hash) && !/Join/.test(v.heading), { proxy: passkeyProxy(t) });
  await joined.wrong("before the press");
  await t.page.getByRole("textbox", { name: "Your name" }).fill("Noor");
  const inside = t.probe("signed-in", "S22.E", "The phone is signed in as the new account, and a reload does not ask again", async () => ({ who: await t.page.evaluate(() => fetch("/api/session").then((r) => (r.ok ? r.json() : null)).then((x) => x?.account.displayName ?? "nobody")), asks: await t.page.locator(".ac-enter").count() }), (v) => v.who === "Noor" && v.asks === 0);
  await inside.wrong("before the press");
  await wayIn(t, { row: "S22", action: "Create passkey and join", api: "/api/join" });
  await joined.now({ within: 2000 });
  await t.reload();
  await inside.now({ within: 3000 });
  const back = t.probe("back", "S22.C S22.E", "The phone’s Back does not bring back the form with the used code", async () => ({ hash: (await hash(t)).slice(0, 7), form: await t.page.getByRole("button", { name: "Create passkey and join" }).count() }), (v) => v.form === 0 && !/join/.test(v.hash));
  await t.back();
  await back.now();
  const dead = t.probe("used-up", "S22.E", "The same link says on another phone that it does not work any more, at the latest once somebody tries", async () => ({ heading: await heading(t), people: (await people()).length }), (v) => /doesn’t work/.test(v.heading) && v.people === 2);
  await t.page.context().clearCookies();
  await visit(t, link);
  if (await tryLink(t, "Somebody else")) {
    await back.wrong("the form, opened by its link");
    await dead.wrong("before trying");
    await t.tap("Create passkey and join", { settle: 500 });
    await dead.now({ within: 3000 });
  } else {
    await dead.now();
    // A link that nobody used yet, to see that the readers can say otherwise.
    await visit(t, await site.invite(admin));
    await t.visible(t.page.getByRole("textbox", { name: "Your name" }));
    await back.wrong("the form, opened by a link that works");
    await dead.wrong("a link that works");
  }
});

add("join-expired", "An invite whose time is over", async (t) => {
  const { site, admin } = await start(t);
  const link = await site.invite(admin);
  const dead = t.probe("says-so", "S22.E I25.E", "It says that the link does not work any more and what to do. Nobody was added and nobody is signed in", async () => ({ heading: await heading(t), text: (await text(t)).slice(0, 220), people: (await site.people(admin)).length, who: await t.page.evaluate(() => fetch("/api/session").then((r) => r.status)) }), (v) => /doesn’t work/.test(v.heading) && /new (one|link|invite)|ask/i.test(v.text) && v.people === 1 && v.who === 401, { proxy: passkeyProxy(t) });
  await visit(t, link);
  await t.visible(t.page.getByRole("textbox", { name: "Your name" }));
  await dead.wrong("the same link before its time is over");
  if (Number(await site.expireInvites()) !== 1) throw new Error("No invite was expired");
  t.fixture += ". The invite’s end is moved into the past in its database";
  await t.page.goto("about:blank");
  await visit(t, link);
  if (await tryLink(t, "Noor")) await t.tap("Create passkey and join", { settle: 600 });
  await dead.now({ within: 4000 });
  const none = t.probe("no-passkey", "S22.E I25.E", "The phone was not asked for a passkey that would lead nowhere", () => keysMade(t), (n) => n === 0, { proxy: passkeyProxy(t) });
  none.judgeOnly("one made for nothing", 1);
  await none.now({ image: false });
});

add("recover", "Recovering an account, all the way", async (t) => {
  const { site, admin } = await start(t);
  const friend = await site.friend(admin, "Maya Lin");
  await site.train(friend, t.fx.states.month);
  const link = await site.recovery(admin, friend.account);
  await visit(t, link);
  const want = t.fx.states.month.history.length;
  const got = t.probe("recovered", "S23.E I25.E", "The link leads to Account, with a second passkey, the note about the link, and the training on this phone", async () => ({ heading: await heading(t), passkeys: (await site.passkeys(friend)).length, note: /recovery link was used/i.test(await text(t)), workouts: (await t.db())?.state?.history.length ?? 0 }), (v) => v.heading === "Account" && v.passkeys === 2 && v.note && v.workouts === want, { proxy: passkeyProxy(t), budget: `${want} workouts` });
  await got.wrong("before the press");
  await wayIn(t, { row: "S23", action: "Create new passkey", api: "/api/recover" });
  await got.now({ within: 5000 });
  const who = t.probe("right-person", "S23.E", "It is the account the link was made for", async () => (await t.page.locator(".ac-who-name").innerText({ timeout: 800 }).catch(() => "")), (v) => v === "Maya Lin");
  await who.now();
  const back = t.probe("back", "S23.C S23.E", "The phone’s Back does not lead to the used code", async () => ({ hash: (await hash(t)).slice(0, 10), form: await t.page.getByRole("button", { name: "Create new passkey" }).count() }), (v) => v.form === 0 && !/recover/.test(v.hash));
  await t.back();
  await back.now();
  await who.wrong("on another screen");
  await t.page.context().clearCookies();
  await visit(t, link);
  await back.wrong("the form, opened by its link");
  const dead = t.probe("used-up", "S23.E", "The link works once", async () => ({ heading: await heading(t), passkeys: (await site.passkeys(friend)).length }), (v) => /doesn’t work/.test(v.heading) && v.passkeys === 2);
  dead.judgeOnly("still working", { heading: "Recover account", passkeys: 2 });
  if (await t.button("Create new passkey").count()) await t.tap("Create new passkey", { settle: 500 });
  await dead.now({ within: 3000 });
});

add("sign-in", "Signing up and signing in, all the way", async (t) => {
  const { site, admin, keys } = await start(t);
  await site.train(admin, t.fx.states.month);
  const made = t.probe("signed-up", "S19.E S20.E", "“Create account” makes one account with the typed name", async () => (await site.people(admin)).map((p) => `${p.displayName}, ${p.joinedBy}`), (v) => v.length === 2 && v[1] === "Noor, sign_up", { proxy: passkeyProxy(t) });
  await made.wrong("before the press");
  await visit(t, "#/create");
  await t.page.getByRole("textbox", { name: "Your name" }).fill("Noor");
  await t.tap("Create account", { settle: 600 });
  await made.now({ within: 4000 });
  await keys.forget();
  await t.page.context().clearCookies();
  const want = t.fx.states.month.history.length;
  const inside = t.probe("signed-in", "S21.E I25.E", "Signing in on a new phone brings the training", async () => (await t.db())?.state?.history.length ?? 0, (v) => v === want, { proxy: passkeyProxy(t), budget: `${want} workouts` });
  await visit(t, "#/signin");
  await inside.wrong("before the press");
  await signIn(t, keys, admin);
  await inside.now({ within: 4000 });
});

/** Follows the top of everything that is shown, frame by frame, until all is there. */
async function watchArrival(t, route, last) {
  await t.stored();
  await t.page.goto("about:blank");
  await t.page.addInitScript((shove) => {
    if (window.top !== window) return;
    const seen = new Map();
    const moved = {};
    const log = [];
    window.__arrival = { moved, log };
    const look = () => {
      const main = document.querySelector("main");
      const pane = main?.querySelector(".fl-scroll") ?? main;
      const top = pane?.scrollTop ?? 0;
      for (const el of main?.querySelectorAll("h1, h2, .fl-list li, button.ac-row, .ac-who") ?? []) {
        const name = `${el.tagName} ${el.innerText.replace(/\s+/g, " ").slice(0, 32)}`;
        const y = el.getBoundingClientRect().top + top;
        if (!el.offsetHeight) continue;
        const was = seen.get(el);
        if (was === undefined) log.push([name, Math.round(performance.now())]);
        else if (Math.abs(was - y) > 1) moved[name] = Math.round((moved[name] ?? 0) + Math.abs(was - y));
        seen.set(el, y);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, null);
  await t.page.goto(t.site.url + route);
  await t.visible(last, 12_000);
  await t.settle(500);
}
const arrival = (t) => t.page.evaluate(() => window.__arrival);

async function outOfOrder(t, { id, rows, route, last, waits, what }) {
  for (const [path, ms] of Object.entries(waits)) await slow(t, path, ms);
  await watchArrival(t, route, last);
  const proxy = "The server’s real answers, held back so that they come in another order";
  const part = (want) => async () => Object.fromEntries(Object.entries((await arrival(t)).moved).filter(([name]) => /^H/.test(name) === want));
  const calm = (v) => Object.keys(v).length === 0;
  const still = t.probe(id, rows, `${what}: no row or button that is already shown moves`, part(false), calm, { budget: "≤ 1 px, else a tap can hit something else", proxy });
  const heads = t.probe(`${id}-headings`, rows, `${what}: no heading that is already shown moves`, part(true), calm, { budget: "≤ 1 px", proxy });
  await still.now();
  await heads.now({ image: false });
  await t.observe(`${id}-order`, rows, "When each part appeared, in ms after opening", (await arrival(t)).log.filter(([n]) => !/^H/.test(n)).slice(0, 12), { image: false });
  for (const probe of [still, heads]) await probe.sabotage("a line pushed in at the top", () => t.page.evaluate(async () => {
    const line = Object.assign(document.createElement("p"), { className: "gate-line", textContent: "late" });
    line.style.cssText = "height:30px;margin:0;flex:none";
    for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r)); // the last line is gone again
    for (const key in window.__arrival.moved) delete window.__arrival.moved[key];
    document.querySelector("main .ac-who, main section").before(line);
    for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
  }), () => t.page.evaluate(() => document.querySelector(".gate-line").remove()));
  for (const path of Object.keys(waits)) await t.page.unroute(path);
}

add("lists-order", "Account and People: answers that come in the wrong order", async (t) => {
  const { site, admin, keys } = await start(t);
  accepted(await admin.addPasskey("Laptop"));
  accepted(await admin.addPasskey("Blue security key"));
  await site.friend(admin, "Maya Lin");
  await site.friend(admin, "Sam Okoro");
  await site.train(admin, t.fx.states.month);
  await signIn(t, keys, admin);
  const passkeysFrom = t.page.getByRole("list", { name: "Passkeys" });
  await outOfOrder(t, { id: "account", rows: "S24.C I24.C", route: "#/account", last: t.button("Delete account"), waits: { "**/api/passkeys": 1500, "**/api/sessions": 900, "**/api/sync/revisions": 400 }, what: "Passkeys come last, devices and copies first" });
  const order = t.probe("passkey-order", "S24.E", "Passkeys are listed as the server has them, oldest first", () => names(t, "Passkeys"), (v) => v.length === 3 && v[1] === "Laptop" && v[2] === "Blue security key");
  order.judgeOnly("turned round", ["Blue security key", "Laptop", "Unknown device"]);
  await order.now();
  await outOfOrder(t, { id: "people", rows: "S25.C I24.C", route: "#/people", last: t.page.getByText("Sam Okoro"), waits: { "**/api/sign-up/settings": 1500, "**/api/invites": 900 }, what: "The switch comes last, people first" });
  await outOfOrder(t, { id: "account-late", rows: "S24.C I24.C", route: "#/account", last: passkeysFrom.getByText("Laptop"), waits: { "**/api/passkeys": 4500 }, what: "The passkeys take 4.5 s" });
});

add("lists-changed", "Lists that change while they are loading", async (t) => {
  const { site, admin, keys } = await start(t);
  await site.train(admin, t.fx.states.month);
  await signIn(t, keys, admin);
  let held = 0;
  // The first answer was made before the invite, and comes after it.
  await slow(t, "**/api/invites", (request) => (request.method() === "GET" && !held++ ? 2500 : 0));
  await open(t, "#/people");
  const listed = t.probe("new-invite", "S25.E I24.E", "An invite made while the list was still loading is in the list", async () => ({ server: accepted(await admin.get("/api/invites")).invites.filter((i) => i.status === "open").length, shown: await t.page.getByRole("button", { name: /^Withdraw the invite/ }).count() }), (v) => v.server === 1 && v.shown === 1, { proxy: "The server’s own answer, held back for 2.5 s" });
  await listed.wrong("before making it");
  await t.tap("Create invite", { settle: 400 });
  if (await t.button("Create link").count()) await t.tap("Create link", { settle: 0 });
  await t.visible(t.sheet(/^(Invite link|Send invite)$/));
  await t.tap(t.button("Close", t.sheet()), { settle: 500 });
  // Nobody has the link, so newer versions ask. Here Close means it.
  if (await t.sheet("Close without sending?").count()) await t.tap(t.button("Close", t.sheet()), { settle: 500 });
  await t.page.waitForTimeout(2600);
  await listed.now({ within: 1500 });
});

add("passkeys", "Passkeys: rename, remove, and the last one", async (t) => {
  const { site, admin, keys } = await start(t);
  accepted(await admin.addPasskey("Laptop"));
  await site.train(admin, t.fx.states.month);
  await signIn(t, keys, admin, "#/account");
  const list = t.region("Passkeys");
  const row = (name) => list.getByRole("listitem").filter({ hasText: name }).getByRole("button");
  await t.visible(row("Laptop"));
  const server = async () => (await site.passkeys(admin)).map((k) => k.name);
  const field = t.page.getByRole("textbox", { name: "Passkey name" });

  const renamed = t.probe("renamed", "S24.E I16.E", "A new name is stored on the server and shown, and focus returns to its row", async () => ({ server: await server(), shown: await names(t, "Passkeys"), focus: await t.focus() }), (v) => v.server[1] === "Work laptop" && v.shown[1] === "Work laptop" && /Work laptop/.test(v.focus));
  await renamed.wrong("before renaming");
  await t.tap(row("Laptop"), { settle: 600 });
  await field.fill("Work laptop");
  await t.tap(t.button("Save", t.sheet()), { settle: 800 });
  await renamed.now({ within: 2500 });
  const empty = t.probe("empty-name", "S24.E I16.E", "A name of spaces cannot be saved", async () => ({ off: await t.button("Save", t.sheet()).isDisabled(), server: (await server())[1] }), (v) => v.off && v.server === "Work laptop");
  await t.tap(row("Work laptop"), { settle: 600 });
  await empty.wrong("with a name");
  await field.fill("   ");
  await empty.now();
  await field.fill("Work laptop");

  const removed = t.probe("removed", "S24.E I06.E", "Removing asks first, then the passkey is gone here and on the server", async () => ({ server: (await server()).length, shown: (await names(t, "Passkeys")).length, ask: await t.sheet().count() }), (v) => v.server === 1 && v.shown === 1 && v.ask === 0);
  await t.tap(t.button("Remove passkey", t.sheet()), { settle: 600 });
  await removed.wrong("while it asks");
  await t.tap(t.sheet().getByRole("button", { name: "Remove passkey" }), { settle: 800 });
  await removed.now({ within: 3000 });

  const guard = t.probe("last-kept", "S24.E", "The last passkey says why it cannot be removed, and offers no way to", async () => ({ why: /only passkey/.test(await t.sheet().innerText()), remove: await t.sheet().getByRole("button", { name: /^Remove/ }).count() }), (v) => v.why && v.remove === 0);
  await t.tap(list.getByRole("listitem").first().getByRole("button"), { settle: 600 });
  await guard.now();
  await t.tap(t.button("Close", t.sheet()), { settle: 500 });

  // Two rows on the screen, one passkey left on the server.
  accepted(await admin.addPasskey("Tablet"));
  await open(t, "#/account");
  await t.visible(row("Tablet"));
  await t.tap(row("Tablet"), { settle: 600 });
  await guard.wrong("with two passkeys");
  const other = (await site.passkeys(admin)).find((k) => k.name !== "Tablet");
  accepted(await admin.send("DELETE", `/api/passkeys/${other.id}`));
  const refused = t.probe("last-refused", "S24.E", "If another device removed the other one meanwhile, the server refuses the last one, the app says why and shows the true list", async () => ({ server: await server(), shown: await names(t, "Passkeys"), said: await list.getByRole("alert").innerText({ timeout: 500 }).catch(() => "") }), (v) => v.server.length === 1 && v.shown.length === 1 && v.shown[0] === "Tablet" && /only passkey/.test(v.said));
  await refused.wrong("before trying");
  await t.tap(t.button("Remove passkey", t.sheet()), { settle: 600 });
  await t.tap(t.sheet().getByRole("button", { name: "Remove passkey" }), { settle: 800 });
  await refused.now({ within: 3000 });

});

add("rename", "Changing one’s own name", async (t) => {
  const { site, admin, keys } = await start(t);
  await site.train(admin, t.fx.states.month);
  await signIn(t, keys, admin, "#/account");
  await t.visible(t.button("Change name"));
  const named = t.probe("renamed", "S24.E I16.E", "The new name is on the server, on the page and in Settings after a reload, and focus returns", async () => ({ server: (await site.people(admin))[0].displayName, shown: await text(t).then((x) => /Alexandra R\./.test(x)), }), (v) => v.server === "Alexandra R." && v.shown);
  await named.wrong("before renaming");
  await t.tap("Change name", { settle: 600 });
  await t.page.getByRole("textbox", { name: "Your name" }).fill("Alexandra R.");
  await t.page.keyboard.press("Enter");
  await t.settle(900);
  const focus = t.probe("focus", "S24.E I05.E", "Focus returns to “Change name”", () => t.focus(), (v) => /Change name/.test(v));
  focus.judgeOnly("lost", "nothing");
  await focus.now({ within: 1000 });
  await open(t, "#/settings");
  await t.reload();
  await named.now({ within: 3000 });
});

add("people", "One name twice, a link for one of several people, and a full site", async (t) => {
  const { site, admin, keys } = await start(t, { MAX_ACCOUNTS: "3" });
  await site.train(admin, t.fx.states.month);
  const first = await site.friend(admin, "Maya Lin");
  const list = t.page.getByRole("list", { name: "People" });
  // The same name again, only written differently.
  await visit(t, await site.invite(admin));
  const field = t.page.getByRole("textbox", { name: "Your name" });
  const refused = t.probe("name-taken", "S25.E S22.E I16.E", "A name that somebody has is refused beside the field, what was typed stays, and no account is made", async () => ({ people: (await site.people(admin)).length, says: await t.page.getByRole("alert").allInnerTexts().then((x) => x.join(" ")), value: await field.inputValue({ timeout: 500 }).catch(() => "") }), (v) => v.people === 2 && /already has that name/i.test(v.says) && v.value === "maya  lin");
  await refused.wrong("before trying");
  await field.fill("maya  lin");
  await t.tap("Create passkey and join", { settle: 700 });
  await refused.now({ within: 3000 });
  await field.fill("Maya L.");
  const other = t.probe("other-name", "S25.E S22.E", "With another name the same invite works", async () => (await site.people(admin)).map((p) => p.displayName), (v) => v.length === 3 && v[2] === "Maya L.", { proxy: passkeyProxy(t) });
  await other.wrong("before trying again");
  await t.tap(t.page.locator(".ac-form .ui-primary"), { settle: 700 });
  await other.now({ within: 4000 });

  await keys.forget();
  await t.page.context().clearCookies();
  await signIn(t, keys, admin, "#/people");
  await t.visible(list.getByText("Maya L."));
  const second = (await site.people(admin))[2];
  const asks = t.probe("asks", "S25.E I06.E", "The question before a recovery link names the person it is for", async () => (await t.sheet().innerText({ timeout: 500 }).catch(() => "")).replace(/\s+/g, " ").slice(0, 160), (v) => v.includes("Maya L.") && !v.includes("Maya Lin"));
  await t.tap(list.getByRole("button", { name: "Recovery link for Maya Lin", exact: true }), { settle: 600 });
  await asks.wrong("for the other one");
  await t.tap(t.sheet().getByRole("button", { name: "Cancel" }), { settle: 500 });
  await t.tap(list.getByRole("button", { name: "Recovery link for Maya L.", exact: true }), { settle: 600 });
  await asks.now();
  await t.tap(t.sheet().getByRole("button", { name: "Create recovery link" }), { settle: 600 });
  const link = await t.page.getByTestId("secret-link").innerText({ timeout: 4000 });
  let account = "not used yet";
  const right = t.probe("right-account", "S25.E S23.E", "The link opens the account of that person, not a similar one", async () => account, (v) => v === second.id);
  await right.wrong("before it is used");
  right.judgeOnly("the other person’s", first.account);
  const phone = site.device();
  accepted(await phone.recover(site.codeIn(link)));
  account = phone.account;
  await right.now();
  await t.tap(t.button("Close", t.sheet()), { settle: 500 });
  if (await t.button("Close without sending").count()) await t.tap("Close without sending", { settle: 500 });
  const full = t.probe("full", "S25.E", "At the limit, People says how many there are and that only invites work", async () => (await t.region("New accounts").innerText()).replace(/\s+/g, " "), (v) => /3 of 3 (accounts|places used)/.test(v) && /full/i.test(v), { budget: "limit set to 3 accounts" });
  full.judgeOnly("below the limit", "Anyone can create an account 2 of 3 accounts. No invite needed.");
  await full.now();
  const shut = t.probe("shut", "S19.E S20.E S25.E", "Somebody new is told that it is full, and is not offered an account", async () => ({ says: /full/i.test(await text(t)), create: await t.page.getByRole("button", { name: "Create account" }).count() }), (v) => v.says && v.create === 0);
  shut.judgeOnly("offers an account", { says: false, create: 1 });
  await t.page.context().clearCookies();
  await visit(t, "#/create");
  await shut.now({ within: 2000 });
});

/** Nothing of a log may be seen or reached: no tabs, no download, no list. */
const closed = async (t) => ({ heading: await heading(t), tabs: await t.page.getByRole("navigation", { name: "Main" }).count(), download: await t.page.getByRole("button", { name: /download/i }).count(), rows: await t.page.locator("[data-item]").count() });
const isClosed = (v) => /Plan and log your workouts|^Sign in|account is deleted/.test(v.heading) && !v.tabs && !v.download && !v.rows;

add("sign-out", "Signing out closes the log, signing in opens it again", async (t) => {
  const { site, admin, keys } = await start(t);
  await site.train(admin, t.fx.states.month);
  await signIn(t, keys, admin, "#/account");
  await t.visible(t.button("Delete account"));
  const shut = t.probe("welcome", "S24.E S19.E I25.E", "Signing out ends at Welcome, without tabs, without a list and without a way to download the log", () => closed(t), isClosed);
  await shut.wrong("signed in");
  await t.tap(t.button("Sign out", t.page.getByRole("region", { name: "Sign out" })), { settle: 600 });
  await t.tap(t.sheet().getByRole("button", { name: "Sign out" }), { settle: 900 });
  await shut.now({ within: 3000 });
  const address = t.probe("address", "S19.E I25.E I04.E", "Neither an address, a reload nor the phone’s Back opens the log", async () => tries, (v) => v.length === 4 && v.every(isClosed));
  let tries = [];
  for (const route of ["#/history", "#/settings", "#/exercises"]) {
    await t.page.goto("about:blank");
    await t.page.goto(t.site.url + route);
    await t.settle(1200);
    tries.push(await closed(t));
  }
  await t.page.evaluate(() => (location.hash = "#/today"));
  await t.settle(500);
  await t.back();
  tries.push(await closed(t));
  address.judgeOnly("History open", tries.map((x) => ({ ...x, tabs: 1, rows: 12, heading: "History" })));
  await address.now();
  const want = t.fx.states.month.history.length;
  const back = t.probe("back-in", "S21.E I25.E", "The passkey opens the same log again", async () => ({ workouts: (await t.db())?.state?.history.length ?? 0, tabs: await t.page.getByRole("navigation", { name: "Main" }).count() }), (v) => v.workouts === want && v.tabs === 1, { proxy: passkeyProxy(t) });
  await back.wrong("signed out");
  if (await t.page.getByRole("button", { name: "Sign in", exact: true }).count()) await t.tap("Sign in", { settle: 600 });
  await t.tap("Sign in with a passkey", { settle: 900 });
  await back.now({ within: 5000 });
});

add("other-person", "Somebody else on a phone with a log", async (t) => {
  const { site, admin, keys } = await start(t);
  await site.train(admin, t.fx.states.month);
  const link = await site.invite(admin);
  await signIn(t, keys, admin, "#/history");
  const want = t.fx.states.month.history.length;
  const own = t.probe("nothing-shown", "S26.E I24.E S22.E", "Whoever joins on this phone starts from the beginning, sees nothing of the other log and is not asked about it", async () => ({ who: await t.page.evaluate(() => fetch("/api/session").then((r) => (r.ok ? r.json() : null)).then((x) => x?.account.displayName ?? "nobody")), workouts: (await t.db())?.state?.history?.length ?? 0, rows: await t.page.locator("[data-item]").count(), sheets: await t.sheet().count(), heading: await heading(t) }), (v) => v.who === "Noor" && !v.workouts && !v.rows && !v.sheets && /goal|want to start/i.test(v.heading), { proxy: passkeyProxy(t) });
  await own.wrong("with the first person’s log open");
  await t.page.evaluate((hash) => (location.hash = hash), new URL(link).hash);
  await t.page.getByRole("textbox", { name: "Your name" }).fill("Noor");
  await t.tap("Create passkey and join", { settle: 900 });
  await own.now({ within: 5000 });
  const server = t.probe("not-uploaded", "S26.E I24.E", "The first log is not put into the new account, and stays in its own", async () => ({ first: accepted(await admin.get("/api/sync/revisions")).revisions.length, second: (await t.page.evaluate(() => fetch("/api/sync/revisions").then((r) => r.json()))).revisions?.length ?? 0 }), (v) => v.first === 1 && v.second === 0);
  server.judgeOnly("uploaded there", { first: 1, second: 1 });
  await t.page.waitForTimeout(1500);
  await server.now({ image: false });
  await keys.forget();
  await t.page.context().clearCookies();
  await t.page.goto("about:blank");
  await t.page.goto(`${t.site.url}#/signin`);
  await t.visible(t.button("Sign in with a passkey"));
  const back = t.probe("comes-back", "S26.E S21.E", "When the first person signs in again, the log is there as it was", async () => ({ workouts: (await t.db())?.state?.history?.length ?? 0, sheets: await t.sheet().count() }), (v) => v.workouts === want && !v.sheets);
  await back.wrong("before that");
  await keys.adopt(admin);
  await t.tap("Sign in with a passkey", { settle: 900 });
  await back.now({ within: 5000 });
});

add("delete", "Deleting the account", async (t) => {
  const { site, admin, keys } = await start(t);
  await site.train(admin, t.fx.states.month);
  const friend = await site.friend(admin, "Maya Lin");
  await site.train(friend, t.fx.states.month);
  await signIn(t, keys, friend, "#/account");
  await t.visible(t.button("Delete account"));
  const want = t.fx.states.month.history.length;
  let saved = null;
  t.page.on("download", async (file) => { try { saved = JSON.parse(await readFile(await file.path(), "utf8")).state.history.length; } catch { saved = "unreadable"; } });
  const says = t.probe("says", "S24.E I06.E", "The question says that it cannot be undone and that a backup is downloaded first", async () => (await t.sheet().innerText({ timeout: 500 }).catch(() => "")).replace(/\s+/g, " "), (v) => /can’t be undone/.test(v) && /download a backup/i.test(v));
  await says.wrong("before the tap");
  await t.tap(t.button("Delete account"), { settle: 600 });
  await says.now();
  const gone = t.probe("gone", "S24.E I06.E I25.E S19.E", "Then a file with the whole log is saved, the account is gone from the server, and the phone is at Welcome", async () => ({ file: saved, people: (await site.people(admin)).length, ...(await closed(t)) }), (v) => v.file === want && v.people === 1 && isClosed(v), { proxy: passkeyProxy(t), budget: `${want} workouts in the file` });
  await gone.wrong("while it asks");
  await t.tap(t.sheet().getByRole("button", { name: "Delete account" }), { settle: 900 });
  await gone.now({ within: 6000 });
});

export default cases;
