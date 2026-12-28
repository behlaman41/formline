// Signed-in states, sync questions and a pretend passkey prompt.
import { seedPage } from "../../fixtures.mjs";

const reply = (status, body) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const OPTIONS = {
  options: {
    challenge: "AAAA",
    rp: { id: "127.0.0.1", name: "Formline" },
    rpId: "127.0.0.1",
    user: { id: "AAAA", name: "x", displayName: "x" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    allowCredentials: [],
  },
};
export const OTHER = { id: "acc-demo-2", displayName: "Maya Lin", isAdmin: false, createdAt: "2026-10-05T16:10:00.000Z" };

/** What the device does when asked for a passkey: "refuse", "hang", "nolock" or "wait". */
export const passkey = (t, how) =>
  t.page.addInitScript((how) => {
    window.__asked = 0;
    if (how === "nolock") {
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => false;
      return;
    }
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    const ask = () => {
      window.__asked++;
      return new Promise((_, no) => {
        window.__refuse = () => no(new DOMException("closed", "NotAllowedError"));
        if (how === "refuse") window.__refuse();
      });
    };
    // On the prototype: WebKit forgets what is set on navigator.credentials.
    CredentialsContainer.prototype.create = ask;
    CredentialsContainer.prototype.get = ask;
  }, how);

/** Counts and answers the requests that come before a passkey prompt. */
export const answerOptions = async (t, answer = () => reply(200, OPTIONS)) => {
  t.asked = 0;
  await t.page.route(/\/api\/.*options/, (route) => {
    t.asked++;
    const what = answer(t.asked);
    return what === "drop" ? route.abort() : route.fulfill(what);
  });
};
export const refuse = (t, error, status = 400) => answerOptions(t, () => reply(status, { error }));

/**
 * Seeds the training, the account and, if asked, a paused sync, exactly as the
 * app itself stores them, then opens the route from scratch.
 */
export async function account(t, { state = "month", mode = "signed-in", route, paused, link = {}, dirty, remote = "long", kept } = {}) {
  const known = state === null ? null : t.fx.states[state];
  t.fixture = `${state ?? "no training"} · accounts ${mode}${paused ? ` · sync paused (${paused.kind}${paused.reason ? `, ${paused.reason}` : ""}), written in the form the app stores` : ""}. ${state ? (t.fx.how[state] ?? "") : ""} The account server is a stand-in.`;
  await seedPage(t.page, t.server, { state: known, accountMode: mode, route: state === null ? route : "#/history", dirtySync: dirty });
  if (paused || Object.keys(link).length || kept) {
    const full = paused && { ...paused };
    if (paused?.kind === "ask")
      full.remote = {
        storeId: t.server.demoStoreId,
        revision: "rev-00015",
        updatedAt: "2026-12-27T08:45:00.000Z",
        deviceLabel: "MacBook · Chrome",
        data: t.fx.mod.syncDocument.documentOf(t.fx.states[remote]),
      };
    await t.page.evaluate(
      async ({ full, link, kept }) => {
        const db = await new Promise((ok) => {
          const open = indexedDB.open("formline");
          open.onsuccess = () => ok(open.result);
        });
        const tx = db.transaction("snapshots", "readwrite");
        const store = tx.objectStore("snapshots");
        const get = store.get("sync");
        get.onsuccess = () => {
          if (get.result) store.put({ ...get.result, ...(full && { paused: full }), ...link }, "sync");
          if (kept) store.put([{ keptAt: Date.now() - 864e5 * 2, from: "device", state: kept }], "kept");
        };
        await new Promise((ok) => (tx.oncomplete = ok));
        db.close();
      },
      { full, link, kept: kept ? t.fx.states[kept] : null },
    );
  }
  await t.page.goto("about:blank");
  await t.page.goto(`${t.server.url}${route}`);
  await t.page.waitForFunction(() => document.querySelector("main") && !document.querySelector(".ui-opening"));
  await t.settle(600);
}
