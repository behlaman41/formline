import { CHECK_EVERY, CHECK_GAP, due } from "./app/update";

/** How long to wait for a worker that may not know the question. */
const PATIENCE = 3_000;

let ready: string | null = null;
let registered: ServiceWorkerRegistration | undefined;

/** Names a complete version newer than this page, or null. */
export const readyVersion = () => ready;

/**
 * Compares the versions on this device, in the formats sw.js documents: each
 * is a cache that is complete once it holds a numbered mark, and one record
 * names the version that open windows use. Reading them needs no answer from
 * the worker, which can be an older one, and works however long ago the
 * download ended.
 */
async function newer(scope: string): Promise<string | null> {
  const prefix = `formline ${scope} `;
  const read = async (cacheName: string, url: string) =>
    (await caches.match(url, { cacheName }))?.text();
  const current = await read(`${prefix}serving`, scope);
  // The first install is this page's own version, not an update.
  if (!current) return null;
  let newest = "";
  let order = 0;
  for (const name of await caches.keys()) {
    if (!name.startsWith(prefix) || name === `${prefix}serving`) continue;
    const mark = Number((await read(name, `${scope}?formline-complete`)) ?? 0);
    if (mark > order) [newest, order] = [name, mark];
  }
  if (!newest) return null;
  // A page the browser kept in memory can be older than the version in use.
  const own =
    newest === current &&
    (!navigator.serviceWorker.controller ||
      (await caches.match(import.meta.url, {
        cacheName: newest,
        ignoreVary: true,
      })));
  // A version that is installed again after a rollback gets a new number.
  return own ? null : `${newest} ${order}`;
}

/**
 * Asks for the next reload of this window to open the newest version. That
 * version's own worker answers, even while an older one is still in charge.
 * - `ready`: reload now.
 * - `busy`: another window is open, and a version never changes under it.
 * - `unknown`: no answer, as after a rollback to a worker from before this
 *   question. A reload then opens it in Chrome, but not in Safari.
 */
export const openNewest = () =>
  new Promise<"ready" | "busy" | "unknown">((resolve) => {
    const worker = registered?.waiting ?? registered?.active;
    const { port1, port2 } = new MessageChannel();
    const done = (answer: "ready" | "busy" | "unknown") => {
      clearTimeout(timer);
      port1.close();
      resolve(answer);
    };
    const timer = setTimeout(done, PATIENCE, "unknown");
    port1.onmessage = ({ data }) => done(data);
    worker?.postMessage("open-newest", [port2]);
  });

/**
 * Registers the offline worker in production builds.
 *
 * A new version downloads in full before it is used. The worker serves it at
 * the next launch or reload, once no other Formline window is open, and never
 * changes a page in use. This asks for one on load, whenever the app comes
 * back into view or online, and every 15 minutes while it stays in view.
 * `formline:update-ready` fires on window when `readyVersion()` changes. What
 * happens then is up to app/UpdateNotice.tsx.
 */
export function register(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

  const connect = async () => {
    const { serviceWorker } = navigator;
    const base = import.meta.env.BASE_URL;
    const registration = await serviceWorker.register(`${base}sw.js`, {
      scope: base,
      updateViaCache: "none",
    });

    registered = registration;

    const look = async () => {
      const found = await newer(registration.scope).catch(() => ready);
      if (found === ready) return;
      ready = found;
      dispatchEvent(new Event("formline:update-ready"));
    };
    const watch = () => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed") void look();
      });
    };
    registration.addEventListener("updatefound", watch);
    watch();
    void look();

    let checked = Date.now();
    const check = () => {
      if (document.visibilityState !== "visible") return;
      // Another window may have downloaded it, or this page missed the event.
      void look();
      if (!navigator.onLine || !due(Date.now(), checked, CHECK_GAP)) return;
      checked = Date.now();
      registration.update().catch(() => {});
    };
    document.addEventListener("visibilitychange", check);
    addEventListener("pageshow", check);
    addEventListener("online", check);
    setInterval(check, CHECK_EVERY);
  };
  connect().catch((error) =>
    console.warn("Formline could not enable offline use.", error),
  );
}
