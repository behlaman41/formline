// Accounts: links that no longer work, sign-ups that go wrong, sync questions.
import { account, answerOptions, OTHER, passkey, refuse } from "./account-tools.mjs";

const cases = [];
const add = (id, title, run, more = {}) => cases.push({ id: `account-${id}`, owner: "account", title, run, ...more });
const nameField = (t) => t.page.getByRole("textbox", { name: "Your name" });
const alert_ = (t) => t.page.getByRole("alert").first();
const said = async (t) => (await alert_(t).innerText({ timeout: 800 }).catch(() => "")).replace(/\s+/g, " ");
const primary = (t) => t.page.locator(".ui-primary").first();
const main = async (t) => (await t.page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 260);
const fresh = (t, mode, route) => account(t, { state: null, mode, route });
const big = (e) => e.kind === "plain" || e.kind === "text200";
/** Whether a control can be brought fully into the window. */
const inView = (loc) => loc.first().evaluate((el) => { el.scrollIntoView({ block: "nearest" }); const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; });

for (const mode of ["open", "closed"])
  add(`dead-invite-${mode}`, `A dead invite while sign-ups are ${mode}`, async (t) => {
    await passkey(t, "refuse");
    await refuse(t, "code_invalid", 404);
    await fresh(t, mode, "#/join/dead-code");
    const next = t.probe("dead", "S22.E I25.E", `It says that the invite does not work and offers ${mode === "open" ? "an account of one’s own or signing in" : "signing in, not an account that nobody can make"}`, async () => ({ text: await main(t), buttons: await t.page.locator("main button").allInnerTexts() }), (v) => /doesn’t work|no longer works|expired/i.test(v.text) && v.buttons.some((b) => /Sign in/.test(b)) && v.buttons.some((b) => /Create (an )?account/i.test(b)) === (mode === "open") && !v.buttons.some((b) => /Create passkey and join|Try again/.test(b)));
    await next.wrong("before the invite was tried");
    await nameField(t).fill("Alex");
    await t.tap("Create passkey and join", { settle: 900 });
    await next.now();
    const clean = t.probe("no-code", "S22.C S22.E", "Leaving takes the code out of the address and out of what is kept", () => t.page.evaluate(() => /dead-code/.test(location.href + JSON.stringify(history.state) + JSON.stringify(localStorage))), (v) => v === false);
    await clean.wrong("on the invite");
    await t.tap(t.page.locator("main button").filter({ hasText: "Sign in" }), { settle: 700 });
    await clean.now();
  }, { envs: big });

add("dead-recovery", "A dead recovery link", async (t) => {
  await passkey(t, "refuse");
  await refuse(t, "code_invalid", 404);
  await fresh(t, "open", "#/recover/dead-code");
  const dead = t.probe("dead", "S23.E I25.E", "It says so in the heading, moves focus there, and offers only signing in", async () => ({ heading: (await t.page.locator("main h1").innerText()).trim(), focus: await t.focus(), buttons: await t.page.locator("main button").allInnerTexts() }), (v) => /recovery link doesn’t work/.test(v.heading) && v.focus.startsWith("h1") && v.buttons.join() === "Sign in");
  await dead.wrong("before the link was tried");
  await t.tap("Create new passkey", { settle: 900 });
  await dead.now();
  const clean = t.probe("no-code", "S23.C S23.E", "Leaving takes the code out of the address and out of what is kept", () => t.page.evaluate(() => /dead-code/.test(location.href + JSON.stringify(history.state) + JSON.stringify(localStorage))), (v) => v === false);
  await clean.wrong("on the link");
  await t.tap("Sign in", { settle: 700 });
  await clean.now();
}, { envs: big });

for (const [id, route, action, row] of [["sign-up", "#/create", "Create account", "S20"], ["join", "#/join/abc", "Create passkey and join", "S22"], ["recover", "#/recover/abc", "Create new passkey", "S23"], ["sign-in", "#/signin", "Sign in with a passkey", "S21"]])
  add(`cancelled-${id}`, `The passkey prompt closed: ${id}`, async (t) => {
    await passkey(t, "wait");
    await answerOptions(t);
    await fresh(t, "open", route);
    const hasName = (await nameField(t).count()) > 0;
    if (hasName) await nameField(t).fill("Zoë");
    const button = t.page.locator("main .ui-primary, form .ui-primary").first();
    // At large text the message may push the button down, so this is for normal text.
    const still = t.env.text ? null : await t.anchors("still", `${row}.C I25.C`, "The heading and the button stay where they were", { button, heading: t.page.locator("main h1") });
    const retry = t.probe("retry", `${row}.E I25.E`, "Nothing happened, it says so, the name is kept, and the same button tries again", async () => ({ button: (await button.innerText()).trim(), alert: await said(t), name: hasName ? await nameField(t).inputValue() : null }), (v) => /Try again/.test(v.button) && v.alert !== "" && (!hasName || v.name === "Zoë"));
    await retry.wrong("before the prompt");
    const once = t.probe("once", `${row}.D I25.D I01.D`, "Three quick presses ask once, and the button says that it is working", async () => ({ asked: t.asked, busy: (await button.innerText()).trim() }), (v) => v.asked === 1 && /…$/.test(v.busy));
    await once.wrong("before a press");
    const at = await t.tap(button, { settle: 0 });
    for (let i = 0; i < 2; i++) await t.page.touchscreen.tap(at.x, at.y);
    await t.page.waitForFunction(() => window.__refuse, null, { timeout: 5000 });
    await t.settle(150);
    await once.now();
    await t.page.evaluate(() => window.__refuse());
    await t.settle(500);
    await retry.now();
    if (still) {
      await still.now();
      await still.prove();
    }
    const reach = t.probe("reach", `${row}.E`, "Try again can be brought fully into view", () => inView(button), (v) => v);
    reach.judgeOnly("outside the window", false);
    await reach.now();
  }, { envs: big });

add("sign-up-lost", "The answer to a sign-up was lost", async (t) => {
  await passkey(t, "refuse");
  await answerOptions(t, () => "drop");
  await fresh(t, "open", "#/create");
  await nameField(t).fill("Zoë");
  const lost = t.probe("lost", "S20.E I25.E", "It says that the server did not answer, does not claim an account, and keeps the name", async () => ({ alert: await said(t), name: await nameField(t).inputValue(), hash: await t.page.evaluate(() => location.hash) }), (v) => /didn’t answer|connection/i.test(v.alert) && v.name === "Zoë" && v.hash === "#/create");
  await lost.wrong("before trying");
  await t.tap("Create account", { settle: 900 });
  await lost.now();
}, { envs: big });

add("sign-up-unsure", "The account may have been made, but the last answer was lost", async (t) => {
  await t.page.addInitScript(() => {
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    const bytes = () => new Uint8Array([1, 2, 3, 4]).buffer;
    CredentialsContainer.prototype.create = async () => {
      const made = { id: "AQIDBA", rawId: bytes(), type: "public-key", authenticatorAttachment: "platform", getClientExtensionResults: () => ({}), response: { clientDataJSON: bytes(), attestationObject: bytes(), getTransports: () => ["internal"], getPublicKeyAlgorithm: () => -7, getPublicKey: () => bytes(), getAuthenticatorData: () => bytes() } };
      made.toJSON = () => ({ id: made.id, rawId: made.id, type: made.type, clientExtensionResults: {}, response: { clientDataJSON: "AQIDBA", attestationObject: "AQIDBA", transports: ["internal"] } });
      return made;
    };
  });
  await answerOptions(t);
  await t.page.route(/\/api\/sign-up(\/verify|\/finish)?$/, (route) => route.abort());
  await fresh(t, "open", "#/create");
  await nameField(t).fill("Zoë");
  const unsure = t.probe("unsure", "S20.E I25.E", "It says that the account may exist, and offers signing in with it before making another", async () => ({ alert: await said(t), first: (await primary(t).innerText()).trim() }), (v) => /may|might|sign(ing)? in/i.test(v.alert) && /Sign in/.test(v.first));
  await unsure.wrong("before trying");
  await t.tap("Create account", { settle: 1200 });
  await unsure.now({ within: 4000 });
}, { envs: big });

add("sign-up-limit", "Too many sign-ups today", async (t) => {
  await passkey(t, "refuse");
  await refuse(t, "sign_up_limit", 429);
  await fresh(t, "open", "#/create");
  await nameField(t).fill("Zoë");
  const limit = t.probe("limit", "S20.E I25.E", "It says to try tomorrow, and does not offer the same again first", async () => ({ alert: await said(t), first: (await primary(t).innerText()).trim(), again: await t.button("Try again").count() }), (v) => /tomorrow/.test(v.alert) && /Sign in/.test(v.first) && !v.again);
  await limit.wrong("before trying");
  await t.tap("Create account", { settle: 900 });
  await limit.now();
}, { envs: big });

add("sign-up-no-lock", "A device without a screen lock", async (t) => {
  let how = "refuse";
  const read = async () => ({ text: (await main(t)).match(/[^.]*Turn on a (screen lock|passcode)[^.]*\./i)?.[0]?.trim() ?? "", inView: await t.page.getByText(/Turn on a (screen lock|passcode)/i).first().evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight, null, { timeout: 500 }).catch(() => false) });
  const lock = t.probe("no-lock", "S20.E", "It says before anything is typed that a screen lock is needed", read, (v) => v.text !== "" && (v.inView || Boolean(t.env.text)));
  await passkey(t, how);
  await fresh(t, "open", "#/create");
  await lock.wrong("on a device that has one");
  await passkey(t, "nolock");
  await fresh(t, "open", "#/create");
  await lock.now({ within: 1000 });
}, { envs: big });

add("welcome-ways", "Who may come in", async (t) => {
  const buttons = async () => (await t.page.locator("main button").allInnerTexts()).map((x) => x.trim()).join(" | ");
  const only = t.probe("closed", "S19.E", "With closed sign-ups there is no “Create account”, and it says how to get in", async () => ({ buttons: await buttons(), text: await main(t) }), (v) => !/Create account/.test(v.buttons) && /Sign in/.test(v.buttons) && /invite/i.test(v.text));
  await fresh(t, "open", "#/today");
  await only.wrong("with open sign-ups");
  await fresh(t, "closed", "#/today");
  await only.now();
  await fresh(t, "full", "#/today");
  const full = t.probe("full", "S19.E", "A full site does not offer an account either", async () => ({ buttons: await buttons(), text: await main(t) }), (v) => !/Create account/.test(v.buttons) && /full/i.test(v.text));
  await full.now();
  await fresh(t, "open", "#/today");
  await full.wrong("a site with room");
  await t.film("film", "S19.C I24.C", "The screen does not re-centre after it has opened", { title: "main h1", action: "main button" }, null, { ms: 900 });
});

add("switch-failed", "The sign-up switch cannot be changed", async (t) => {
  let broken = true;
  await t.page.route("**/api/sign-up/settings", (route) => (route.request().method() === "PUT" && broken ? route.abort() : route.continue()));
  await account(t, { route: "#/people" });
  await t.visible(t.page.getByText("Maya Lin"));
  const region = t.region("New accounts");
  const toggle = region.getByRole("switch");
  const was = await toggle.isChecked();
  const still = await t.anchors("still", "S25.C I15.C", "The switch stays in its place when the change fails", { toggle });
  const back = t.probe("stays", "S25.E I15.E I25.E", "The switch shows what is true, and says that the change did not go through", async () => ({ on: await toggle.isChecked(), alert: (await region.getByRole("alert").innerText({ timeout: 300 }).catch(() => "")).replace(/\s+/g, " ") }), (v) => v.on === was && /didn’t answer/.test(v.alert));
  await back.wrong("before trying");
  await t.tap(toggle, { settle: 900 });
  await back.now({ within: 3000 });
  await still.now();
  await still.prove();
  broken = false;
  const works = t.probe("works", "S25.E I15.E", "The next try works and the message goes", async () => ({ on: await toggle.isChecked(), alerts: await region.getByRole("alert").count() }), (v) => v.on !== was && v.alerts === 0);
  await works.wrong("while it failed");
  await t.tap(toggle, { settle: 900 });
  await works.now({ within: 3000 });
}, { envs: big });

add("copy-failed", "A link that cannot be copied", async (t) => {
  await t.page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("not allowed"));
  });
  await account(t, { route: "#/people" });
  await t.visible(t.page.getByText("Maya Lin"));
  await t.tap("Create invite", { settle: 900 });
  const link = t.page.getByTestId("secret-link");
  await t.visible(link);
  const text = await link.innerText();
  const chosen = t.probe("selected", "S25.E I25.E", "It says so and selects the whole link", async () => ({ alert: (await t.sheet().getByRole("alert").innerText({ timeout: 300 }).catch(() => "")).replace(/\s+/g, " "), selected: await t.page.evaluate(() => getSelection().toString()) }), (v) => /copy it from there/.test(v.alert) && v.selected === text);
  await chosen.wrong("before trying");
  await t.tap("Copy link", { settle: 500 });
  await chosen.now({ within: 1500 });
}, { envs: big });

add("restore", "Restore an earlier copy: the question", async (t) => {
  await t.page.route("**/api/sync/revisions/*", (route) => route.fulfill({ status: 200, headers: { "content-type": "application/json", etag: '"rev-00013"' }, body: JSON.stringify({ accountId: "acc-demo-01", baseStatus: "same", baseReplaced: false, storeId: t.server.demoStoreId, revision: "rev-00013", updatedAt: "2026-12-25T10:12:00.000Z", deviceLabel: "iPhone · Safari", data: t.fx.mod.syncDocument.documentOf(t.fx.states.fresh) }) }));
  await account(t, { route: "#/account" });
  const opener = t.page.getByRole("button", { name: /^Restore this copy/ }).first();
  await t.visible(opener);
  const count = async () => (await t.db()).state.history.length;
  const was = await count();
  await t.tap(opener, { settle: 900 });
  const asks = t.probe("asks", "S24.E I06.E I25.E", "It asks first, names what is lost and what comes, and starts with nothing chosen", async () => ({ text: (await t.sheet().innerText({ timeout: 300 }).catch(() => "")).replace(/\s+/g, " ").slice(0, 300), focus: await t.focus() }), (v) => /Restore this copy\?/.test(v.text) && /\d+ workouts?/.test(v.text) && !/^button · (Restore|Replace)/.test(v.focus));
  await asks.now();
  const kept = t.probe("cancel", "S24.E I06.E I25.E", "Cancel, Escape and Back restore nothing and give focus back", async () => ({ workouts: await count(), sheet: await t.sheet().count(), focus: await t.focus() }), (v) => v.workouts === was && !v.sheet && /Restore this copy/.test(v.focus));
  await kept.wrong("while it asks");
  await t.tap(t.sheet().getByRole("button", { name: "Cancel" }), { settle: 500 });
  await asks.wrong("after Cancel");
  for (const way of ["Escape", "Back"]) {
    await t.tap(opener, { settle: 800 });
    if (way === "Escape") await t.page.keyboard.press("Escape");
    else await t.page.goBack();
    await t.settle(500);
  }
  await kept.now();
  await t.tap(opener, { settle: 800 });
  await t.tap(t.sheet().getByRole("button", { name: /^(Restore|Replace)/ }), { settle: 1500 });
  const done = t.probe("restored", "S24.E", "Agreeing really restores it", count, (n) => n === t.fx.states.fresh.history.length);
  done.judgeOnly("unchanged", was);
  await done.now({ within: 3000 });
  await kept.wrong("after agreeing");
}, { envs: big });

add("sign-out-cancel", "Sign out and delete: changing one’s mind", async (t) => {
  await account(t, { route: "#/account" });
  await t.visible(t.button("Delete account"));
  const sent = [];
  t.page.on("request", (r) => r.method() !== "GET" && sent.push(`${r.method()} ${new URL(r.url()).pathname}`));
  const quiet = t.probe("nothing-sent", "S24.E I06.E", "Cancelling “Sign out”, “Sign out everywhere” and “Delete account” sends nothing, and focus returns each time", async () => ({ sent: [...sent], focus: await t.focus() }), (v) => !v.sent.length && /Delete account/.test(v.focus));
  for (const name of ["Sign out", "Sign out everywhere", "Delete account"]) {
    const opener = t.page.getByRole("button", { name, exact: true }).last();
    if (!(await opener.count())) continue;
    await t.tap(opener, { settle: 500 });
    if (name === "Delete account") await quiet.wrong("while it asks");
    await t.tap(t.sheet().getByRole("button", { name: "Cancel" }), { settle: 500 });
  }
  await quiet.now();
}, { envs: big });

for (const [id, paused, title, link] of [
  ["both", { kind: "ask", reason: "both" }, "Choose what to keep"],
  ["restored", { kind: "ask", reason: "restored" }, "Choose what to keep", { baseUpdatedAt: "2026-12-27T20:45:00.000Z" }],
  ["whose", { kind: "account", account: OTHER }, "Whose log is this?"],
  ["claim", { kind: "claim", account: OTHER }, "Is this training yours?"],
])
  add(`question-${id}`, `Sync question: ${title} (${id})`, async (t) => {
    await account(t, { route: "#/today", paused, link });
    const sheet = t.sheet(title);
    await t.visible(sheet);
    await t.settle(400);
    const before = JSON.stringify((await t.db()).state);
    // An answer may be longer than a small window at large text. Then its
    // beginning and its end must each be reachable.
    const reach = t.probe("fits", "S26.E I24.E", "Every answer can be scrolled to, from its first line to its last, and answers a finger there", () => sheet.getByRole("button").evaluateAll((all) => all.map((el) => {
      const end = (block) => {
        el.scrollIntoView({ block });
        const b = el.getBoundingClientRect();
        const y = block === "start" ? b.top + 4 : b.bottom - 4;
        const hit = document.elementFromPoint(b.x + b.width / 2, y);
        return y > 0 && y < innerHeight && el.contains(hit);
      };
      return { name: (el.getAttribute("aria-label") || el.innerText).split("\n")[0].slice(0, 40), high: Math.round(el.getBoundingClientRect().height), begin: end("start"), end: end("end"), cut: el.scrollWidth > el.clientWidth + 1 };
    })), (v) => v.length >= 3 && v.every((b) => b.begin && b.end && !b.cut && b.high >= 43.5));
    await reach.sabotage("the lower half of the window covered", () => t.page.evaluate(() => { const el = document.createElement("div"); el.id = "gate-cover"; el.style.cssText = "position:fixed;inset:50% 0 0;z-index:9999"; document.querySelector("dialog[open]").append(el); }), () => t.page.evaluate(() => document.getElementById("gate-cover").remove()));
    await reach.now();
    const calm = t.probe("no-default", "S26.E I24.E I06.E", "No answer is chosen in advance", () => t.focus(), (v) => !v.startsWith("button"));
    calm.judgeOnly("focus on an answer", "button · Use the account’s log");
    await calm.now();
    const later = t.probe("later", "S26.E S26.C I24.E", "Putting it off changes no log and leaves a way back to the question", async () => ({ same: JSON.stringify((await t.db()).state) === before, sheets: await t.sheet().count(), way: await t.button("Choose").count() }), (v) => v.same && !v.sheets && v.way === 1);
    await later.wrong("while it asks");
    await t.tap(sheet.getByRole("button", { name: /^(Decide later|Not now)$/ }), { settle: 600 });
    await later.now();
    await t.tap("Choose", { settle: 600 });
    const again = t.probe("again", "S26.E", "“Choose” asks the same question again", () => t.sheet(title).count(), (n) => n === 1);
    again.judgeOnly("nothing", 0);
    await again.now();
    if (paused.kind === "claim") return;
    if (paused.kind === "account") {
      await t.tap(t.sheet().getByRole("button", { name: /log instead/ }), { settle: 1200 });
      const replace = t.probe("replace", "S26.E I06.E", "Using the other log asks once more, and Cancel changes nothing", async () => ({ dialog: await t.sheet("Replace this device’s log?").count(), alert: await said(t), same: JSON.stringify((await t.db()).state) === before }), (v) => (v.dialog === 1 || v.alert !== "") && v.same);
      replace.judgeOnly("replaced at once", { dialog: 0, alert: "", same: false });
      return void (await replace.now({ within: 3000 }));
    }
    await t.tap(t.sheet().getByRole("button", { name: /^Use the account’s log/ }), { settle: 1500 });
    const used = t.probe("used", "S26.E", "“Use the account’s log” brings that log and keeps this device’s in Settings", async () => {
      const kept = await t.db("kept");
      return { workouts: (await t.db()).state.history.length, kept: kept?.length ?? 0, sheets: await t.sheet().count() };
    }, (v) => v.workouts === t.fx.states.long.history.length && v.kept >= 1 && !v.sheets);
    used.judgeOnly("still the old log", { workouts: JSON.parse(before).history.length, kept: 0, sheets: 0 });
    await used.now({ within: 5000 });
  }, { envs: big });

add("workout-held", "A workout while two logs wait for an answer", async (t) => {
  await account(t, { state: "workoutComplete", route: "#/workout", paused: { kind: "ask", reason: "both" } });
  await t.visible(t.page.locator(".wk-finish").or(t.button(/^Finish/)));
  const quiet = t.probe("no-question", "S26.E I24.E S10.E", "The question does not come over a workout", async () => ({ sheets: await t.sheet().count(), workout: await t.page.locator(".wk-top").count() }), (v) => !v.sheets && v.workout === 1);
  await t.settle(1200);
  await quiet.now();
  const history = (await t.db()).state.history.length;
  await t.tap(/^Finish/, { settle: 600 });
  if (await t.sheet().count()) await t.tap(t.sheet().getByRole("button", { name: /^Finish/ }), { settle: 1200 });
  const summary = t.probe("summary", "S11.E S26.E I23.E I24.E", "The summary of this workout comes first, whole and without a question over it", async () => ({ hash: await t.page.evaluate(() => location.hash), sheets: await t.sheet().count(), done: await t.button("Done").count(), saved: (await t.db()).state.history.length - history }), (v) => v.hash.startsWith("#/summary/") && !v.sheets && v.done === 1 && v.saved === 1);
  await summary.now({ within: 3000 });
  await t.tap("Done", { settle: 900 });
  await summary.wrong("after Done");
  await quiet.wrong("after Done, where it asks");
  const asks = t.probe("then-asks", "S26.E I24.E", "After Done the question comes, and counts the new workout", async () => ({ sheets: await t.sheet("Choose what to keep").count(), text: (await t.sheet().innerText({ timeout: 300 }).catch(() => "")).match(/\d+ workouts/)?.[0] ?? "" }), (v) => v.sheets === 1 && v.text === `${history + 1} workouts`);
  asks.judgeOnly("without the new one", { sheets: 1, text: `${history} workouts` });
  await asks.now({ within: 3000 });
}, { envs: big });

add("session-ended", "The server ended the session", async (t) => {
  // Signed in here, but the server no longer knows the session: it answers 401.
  await account(t, { route: "#/history" });
  t.server.setAccountMode("open");
  await t.page.reload();
  await t.settle(1500);
  const notice = t.probe("notice", "S26.E I24.E", "The training stays open, with one line that says it is no longer backed up and a way to sign in", async () => ({ text: (await t.page.locator(".ac-notice").innerText({ timeout: 500 }).catch(() => "")).replace(/\s+/g, " "), rows: await t.page.locator("[data-item]").count() }), (v) => /signed out/i.test(v.text) && /Sign in/.test(v.text) && v.rows > 0);
  await notice.now({ within: 2000 });
  await account(t, { route: "#/history" });
  await notice.wrong("while signed in");
}, { envs: big });

const choose = async (t, content) => {
  const input = t.page.locator("input[type=file]").first();
  await input.setInputFiles({ name: "log.json", mimeType: "application/json", buffer: Buffer.from(content) });
  await t.settle(700);
};
add("backup-file", "Settings: a wrong file, a cancelled and a real replacement", async (t) => {
  await t.seed("month", { route: "#/settings" });
  const state = async () => JSON.stringify((await t.db()).state.history.map((s) => s.id));
  const was = await state();
  const words = async () => (await t.page.locator(".ui-status, [role=status], [role=alert]").allInnerTexts()).join(" ").replace(/\s+/g, " ").trim();
  const refused = t.probe("refused", "S18.E I25.E", "A wrong file is named as such where one looks, and nothing is changed", async () => ({ words: await words(), same: (await state()) === was, sheets: await t.sheet().count() }), (v) => /not a|damaged|different version/i.test(v.words) && v.same && !v.sheets);
  await refused.wrong("before choosing a file");
  await choose(t, "{nope");
  await refused.now({ within: 1500 });
  const file = t.fx.mod.exportData(t.fx.states.long);
  await choose(t, file);
  const asks = t.probe("asks", "S18.E I06.E I25.E", "A good file asks first, with what is here and what would come", async () => (await t.sheet().innerText({ timeout: 300 }).catch(() => "")).replace(/\s+/g, " ").slice(0, 240), (v) => new RegExp(`${t.fx.states.month.history.length} workouts`).test(v) && new RegExp(`${t.fx.states.long.history.length} workouts`).test(v));
  await asks.now();
  await t.tap(t.sheet().getByRole("button", { name: "Cancel" }), { settle: 600 });
  await asks.wrong("after Cancel");
  const kept = t.probe("cancelled", "S18.E I25.E", "Cancel keeps the log", state, (v) => v === was);
  await kept.now();
  await choose(t, file);
  await t.tap(t.sheet().getByRole("button", { name: /^Replace/ }), { settle: 1200 });
  await kept.wrong("after agreeing");
}, { envs: big });
export default cases;
