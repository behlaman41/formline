// The build (plugin.ts) fills in two placeholders: [[url, sha256 integrity], ...]
// for every file it emits, and a hash that changes with that list.
//
// Which version a window gets does not depend on which worker is active. A
// browser can leave a new worker waiting for as long as a page stays open, even
// after skipWaiting(). So each version is one complete cache, and whichever
// worker is active serves the newest one at launch. Workers of different
// versions share these caches: keep the DONE and SERVING formats compatible.
const PRECACHE = __PRECACHE__;
const scope = self.registration.scope;
// Caches are shared by the whole origin, so names include this copy's folder.
const PREFIX = `formline ${scope} `;
const CACHE = PREFIX + "__REVISION__";
/** Holds the name of the version that open windows are using. */
const SERVING = PREFIX + "serving";
/** Stored last in each version's cache. Its number orders the versions. */
const DONE = scope + "?formline-complete";

async function completed(name) {
  if (!(await caches.has(name))) return 0;
  const mark = await (await caches.open(name)).match(DONE);
  return mark ? Number(await mark.text()) : 0;
}

/** Complete versions in this folder, newest first. */
async function versions() {
  const names = (await caches.keys()).filter(
    (name) => name.startsWith(PREFIX) && name !== SERVING,
  );
  const found = await Promise.all(
    names.map(async (name) => ({ name, order: await completed(name) })),
  );
  return found
    .filter(({ order }) => order > 0)
    .sort((a, b) => b.order - a.order)
    .map(({ name }) => name);
}

async function serving() {
  const saved = await (await caches.open(SERVING)).match(scope);
  const name = saved ? await saved.text() : CACHE;
  return (await completed(name)) ? name : undefined;
}

// All or nothing. Integrity makes a half-deployed mix of versions fail to
// install, leaving the working version in place.
async function install() {
  const [newest] = await versions();
  const order = (newest ? await completed(newest) : 0) + 1;
  const ready = await completed(CACHE);
  const cache = await caches.open(CACHE);
  try {
    // After a rollback this version may already be here, and in use.
    if (!ready)
      await Promise.all(
        PRECACHE.map(async ([url, integrity]) => {
          const href = new URL(url, scope).href;
          const response = await fetch(
            new Request(href, { cache: "reload", integrity }),
          );
          if (!response.ok) throw new Error(`${response.status} for ${href}`);
          // A redirected response cannot answer a navigation, so rebuild it.
          await cache.put(
            href,
            response.redirected
              ? new Response(await response.blob(), {
                  headers: response.headers,
                })
              : response,
          );
        }),
      );
    await cache.put(DONE, new Response(String(order)));
  } catch (error) {
    if (!ready) await caches.delete(CACHE);
    throw error;
  }
}

async function activate() {
  // Keep the version in use, and any newer one that is already downloaded or
  // still downloading.
  const record = await caches.open(SERVING);
  if (!(await record.match(scope)))
    await record.put(scope, new Response(CACHE));
  const inUse = await serving();
  const own = await completed(CACHE);
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX)) continue;
    if (name === CACHE || name === SERVING || name === inUse) continue;
    const order = await completed(name);
    if (order ? order < own : !self.registration.installing)
      await caches.delete(name);
  }
  await self.clients.claim();
}

/** Picks the version for a launch. It never changes under another window. */
async function launch(event) {
  const all = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  // A reload replaces the page that asked for it. Any other navigation may
  // come from a page that stays open. Unsure counts as open.
  const reloading = event.isReload || event.request.cache === "no-cache";
  const others = all.filter(
    ({ id, url }) =>
      url.startsWith(scope) && !(reloading && id === event.clientId),
  );
  const current = await serving();
  if (others.length && current) return current;
  const [newest] = await versions();
  if (newest && newest !== current)
    await (await caches.open(SERVING)).put(scope, new Response(newest));
  return newest;
}

/**
 * Puts the newest version in use for a window that is about to reload, unless
 * another window is open. Safari does not say which navigations are reloads or
 * where they come from, so launch() would take that window for a second one.
 */
async function openNewest(source) {
  const all = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  if (all.some(({ id, url }) => url.startsWith(scope) && id !== source.id))
    return "busy";
  const [newest] = await versions();
  if (newest)
    await (await caches.open(SERVING)).put(scope, new Response(newest));
  return "ready";
}

/** Vary is ignored because each version stores one response per URL. */
async function find(name, href) {
  if (name) return (await caches.open(name)).match(href, { ignoreVary: true });
}

async function respondToLaunch(event) {
  return (await find(await launch(event), scope)) ?? fetch(event.request);
}

async function respondToFile(request, href) {
  const current = await serving();
  const found = await find(current, href);
  if (found) return found;
  for (const name of await versions()) {
    const other = name !== current && (await find(name, href));
    if (other) return other;
  }
  return fetch(request);
}

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));

// Also arrives while this worker waits. Pages cope with no answer.
self.addEventListener("message", (event) => {
  // Asked before a page signs up for them. A worker from before there were any
  // gives no answer, and would let every message pass without showing it.
  if (event.data === "shows-notifications")
    return event.ports[0].postMessage("yes");
  if (event.data !== "open-newest") return;
  event.waitUntil(
    openNewest(event.source).then((answer) =>
      event.ports[0].postMessage(answer),
    ),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Accounts and sync, and the question whether the server is there. Not even
  // passed through: an answer about someone's data must never meet a cache.
  const { origin, pathname } = new URL(request.url);
  if (
    origin === new URL(scope).origin &&
    /^\/(api(\/|$)|healthz$)/.test(pathname)
  )
    return;
  if (request.method !== "GET" || !request.url.startsWith(scope)) return;
  const url = new URL(request.url);
  url.search = "";
  url.hash = "";
  const home = url.href === scope || url.href === scope + "index.html";
  if (request.mode === "navigate")
    event.respondWith(
      home
        ? respondToLaunch(event)
        : respondToFile(request, url.href).catch(() =>
            Response.redirect(scope),
          ),
    );
  else event.respondWith(respondToFile(request, home ? scope : url.href));
});

// Notifications. server/push.ts sends them, and src/push listens for the tap.

/** Apple may withdraw the permission after a push that shows nothing. */
const mustShow = async () => {
  const subscription = await self.registration.pushManager.getSubscription();
  return /\.push\.apple\.com\//.test(subscription?.endpoint ?? "");
};

async function windows() {
  const all = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  return all.filter(({ url }) => url.startsWith(scope));
}

async function notify(data) {
  const {
    kind = "other",
    title = "Formline",
    body = "Open the app to see what’s next.",
    open = "#/today",
  } = data;
  // The app tells the server when it is on screen as a rest ends. That can come
  // too late, and then they have just seen it end.
  const seen =
    kind === "rest" &&
    (await windows()).some((client) => client.visibilityState === "visible");
  if (seen && !(await mustShow())) return;
  await self.registration.showNotification(title, {
    body,
    // The next one of its kind takes its place, and is heard all the same.
    tag: kind,
    renotify: !seen,
    silent: seen,
    icon: new URL("icons/icon-192.png", scope).href,
    badge: new URL("icons/badge-96.png", scope).href,
    data: { open },
  });
  if (!seen) return;
  for (const shown of await self.registration.getNotifications({ tag: kind }))
    shown.close();
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    // Something has to be shown even so.
  }
  event.waitUntil(notify(data));
});

async function follow(open) {
  // Only ever a screen of this app.
  const hash = /^#\/[a-z]+$/.test(open) ? open : "#/today";
  const all = await windows();
  const client =
    all.find(({ visibilityState }) => visibilityState === "visible") ?? all[0];
  if (!client) return self.clients.openWindow(scope + hash);
  // The page goes there itself, so nothing reloads and nothing typed is lost.
  client.postMessage({ formlineOpen: hash });
  await client.focus();
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(follow(event.notification.data?.open));
});
