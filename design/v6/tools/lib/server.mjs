// Serves the temporary production build through Formline's production static
// handler (server/static.ts + server/security.ts) plus a lightweight mock
// account API so all account screens work identically in Chrome and WebKit.

import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
};

function fallbackStatic(outDir) {
  return (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const target = join(outDir, rel);
    if (!target.startsWith(outDir) || !existsSync(target)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[extname(target)] ?? "application/octet-stream",
    });
    res.end(readFileSync(target));
  };
}

function json(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(payload);
}

/**
 * Start a loopback HTTP server serving `outDir` and a controllable mock account API.
 * Account modes:
 *   - "off": no accounts (/healthz returns 404, /api/* returns 404)
 *   - "open": accounts available, sign-ups open, signed out
 *   - "closed": accounts available, sign-ups closed, signed out
 *   - "full": accounts available, sign-ups full, signed out
 *   - "signed-in": accounts available, signed in as admin with realistic devices/passkeys/copies/people
 */
export async function startServer(appDir, outDir) {
  const absApp = resolve(appDir);
  let staticHandler = fallbackStatic(outDir);
  let securityHeaders = [];

  try {
    const staticMod = await import(
      pathToFileURL(join(absApp, "server/static.ts")).href
    );
    const secMod = await import(
      pathToFileURL(join(absApp, "server/security.ts")).href
    );
    // It counts what each address asks for. Filming and the gates load the app
    // far more often than a person does, so nothing is counted here. Older
    // copies of the app take only the folder.
    const unlimited = { use() {}, count() {} };
    staticHandler = staticMod.serveStatic(outDir, unlimited, false);
    securityHeaders = secMod.SECURITY_HEADERS ?? [];
  } catch {
    // Fallback if server/static.ts cannot be loaded
  }

  let accountMode = "off";
  let signUpsEnabled = true;
  let remoteSyncData = null;
  let apiOverrides = new Map(); // pathPrefix -> { delayMs, status, body }

  const DEMO_STORE_ID = "store-demo-01";
  const DEMO_ACCOUNT = {
    id: "acc-demo-admin",
    displayName: "Alex Rivera",
    isAdmin: true,
    createdAt: "2026-09-12T08:15:00.000Z",
  };
  const DEMO_REVISION = "rev-00014";
  const DEMO_UPDATED_AT = "2026-12-27T08:45:00.000Z";

  let invites = [
    {
      id: "inv-open-1",
      status: "open",
      createdAt: "2026-12-26T14:20:00.000Z",
      expiresAt: "2027-01-02T14:20:00.000Z",
      usedBy: null,
    },
    {
      id: "inv-used-1",
      status: "used",
      createdAt: "2026-10-04T11:00:00.000Z",
      expiresAt: "2026-10-11T11:00:00.000Z",
      usedBy: { id: "acc-demo-2", displayName: "Maya Lin" },
    },
  ];

  const people = [
    {
      id: DEMO_ACCOUNT.id,
      displayName: DEMO_ACCOUNT.displayName,
      isAdmin: true,
      joinedBy: null,
      createdAt: DEMO_ACCOUNT.createdAt,
      lastSeenAt: DEMO_UPDATED_AT,
    },
    {
      id: "acc-demo-2",
      displayName: "Maya Lin",
      isAdmin: false,
      joinedBy: "invite",
      createdAt: "2026-10-05T16:10:00.000Z",
      lastSeenAt: "2026-12-26T18:30:00.000Z",
    },
    {
      id: "acc-demo-3",
      displayName: "Sam Patel",
      isAdmin: false,
      joinedBy: "sign_up",
      createdAt: "2026-11-18T09:05:00.000Z",
      lastSeenAt: "2026-12-24T07:50:00.000Z",
    },
  ];

  const passkeys = [
    {
      id: "pk-1",
      name: "iPhone 16 Pro",
      createdAt: "2026-09-12T08:15:00.000Z",
      lastUsedAt: "2026-12-27T08:45:00.000Z",
      backedUp: true,
    },
    {
      id: "pk-2",
      name: "MacBook Pro",
      createdAt: "2026-10-20T19:00:00.000Z",
      lastUsedAt: "2026-12-20T12:10:00.000Z",
      backedUp: true,
    },
  ];

  const sessions = [
    {
      id: "sess-1",
      deviceLabel: "iPhone · Safari",
      createdAt: "2026-09-12T08:15:00.000Z",
      lastUsedAt: "2026-12-27T08:45:00.000Z",
      current: true,
    },
    {
      id: "sess-2",
      deviceLabel: "MacBook · Chrome",
      createdAt: "2026-11-02T14:30:00.000Z",
      lastUsedAt: "2026-12-22T20:15:00.000Z",
      current: false,
    },
  ];

  const revisions = [
    {
      revision: DEMO_REVISION,
      updatedAt: DEMO_UPDATED_AT,
      deviceLabel: "iPhone · Safari",
      current: true,
    },
    {
      revision: "rev-00013",
      updatedAt: "2026-12-25T10:12:00.000Z",
      deviceLabel: "iPhone · Safari",
      current: false,
    },
    {
      revision: "rev-00012",
      updatedAt: "2026-12-22T20:14:00.000Z",
      deviceLabel: "MacBook · Chrome",
      current: false,
    },
  ];

  const readBody = (req) =>
    new Promise((resolveBody) => {
      let buf = "";
      req.on("data", (c) => (buf += c));
      req.on("end", () => {
        try {
          resolveBody(buf ? JSON.parse(buf) : {});
        } catch {
          resolveBody({});
        }
      });
    });

  const server = createServer(async (req, res) => {
    for (const [k, v] of securityHeaders) res.setHeader(k, v);
    const parsed = new URL(req.url, "http://127.0.0.1");
    const pathname = parsed.pathname;

    if (pathname === "/healthz") {
      if (accountMode === "off") {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const signUp =
        accountMode === "closed"
          ? "closed"
          : accountMode === "full"
            ? "full"
            : "open";
      return json(res, 200, { status: "ok", degraded: [], signUp });
    }

    if (pathname.startsWith("/api/")) {
      if (accountMode === "off") {
        return json(res, 404, { error: "not_found" });
      }
      for (const [prefix, ov] of apiOverrides.entries()) {
        if (pathname.startsWith(prefix) && (!ov.method || ov.method === req.method)) {
          if (ov.delayMs) await new Promise((r) => setTimeout(r, ov.delayMs));
          if (ov.status) {
            return json(res, ov.status, ov.body ?? { error: "mock_error" });
          }
        }
      }
      if (pathname === "/api/session" && req.method === "GET") {
        if (accountMode !== "signed-in" && accountMode !== "conflict") {
          return json(res, 401, { error: "signed_out" });
        }
        return json(res, 200, {
          storeId: DEMO_STORE_ID,
          account: DEMO_ACCOUNT,
          session: {
            id: "sess-1",
            deviceLabel: "iPhone · Safari",
            createdAt: DEMO_ACCOUNT.createdAt,
            expiresAt: "2027-06-27T00:00:00.000Z",
            verifiedUntil: "2027-01-01T00:00:00.000Z",
          },
          passkeyCount: passkeys.length,
          lastSync: {
            revision: DEMO_REVISION,
            updatedAt: DEMO_UPDATED_AT,
            deviceLabel: "iPhone · Safari",
          },
          security: [
            {
              type: "passkey_added",
              at: "2026-10-20T19:00:00.000Z",
              by: "Alex Rivera",
              passkeyName: "MacBook Pro",
            },
          ],
        });
      }

      if (
        (pathname.startsWith("/api/sign-up") ||
          pathname.startsWith("/api/join") ||
          pathname.startsWith("/api/recover") ||
          pathname.startsWith("/api/sign-in")) &&
        accountMode === "invalid-code"
      ) {
        return json(res, 400, { error: "code_invalid" });
      }

      // Who sent an invite, asked when its link is opened. A code that does not
      // work was refused above.
      if (pathname === "/api/join/invite" && req.method === "POST") {
        await readBody(req);
        return json(res, 200, { invitedBy: "Alex Rivera" });
      }

      if (
        (pathname === "/api/sign-in/start" ||
          pathname === "/api/sign-up/start" ||
          pathname === "/api/join/start" ||
          pathname === "/api/recover/start") &&
        req.method === "POST"
      ) {
        await readBody(req);
        return json(res, 200, {
          challengeId: "ch-mock-1",
          options: {
            challenge: "bW9jay1jaGFsbGVuZ2U",
            rp: { name: "Formline", id: "127.0.0.1" },
            rpId: "127.0.0.1",
            user: {
              id: "dXNlci0x",
              name: "Alex Rivera",
              displayName: "Alex Rivera",
            },
            pubKeyCredParams: [{ alg: -7, type: "public-key" }],
            timeout: 60000,
          },
        });
      }

      if (accountMode !== "signed-in" && accountMode !== "conflict") {
        return json(res, 401, { error: "signed_out" });
      }

      if (pathname === "/api/sync" && req.method === "GET") {
        if (accountMode === "conflict" && remoteSyncData) {
          return json(
            res,
            200,
            {
              accountId: DEMO_ACCOUNT.id,
              storeId: DEMO_STORE_ID,
              revision: "rev-remote-conflict",
              updatedAt: new Date(Date.now() - 60_000).toISOString(),
              deviceLabel: "MacBook · Chrome",
              baseStatus: "behind",
              baseReplaced: false,
              data: remoteSyncData,
            },
            { "Formline-Store": DEMO_STORE_ID },
          );
        }
        res.writeHead(304, { "Formline-Store": DEMO_STORE_ID });
        res.end();
        return;
      }
      if (pathname === "/api/sync" && req.method === "PUT") {
        await readBody(req);
        return json(res, 200, {
          accountId: DEMO_ACCOUNT.id,
          storeId: DEMO_STORE_ID,
          revision: DEMO_REVISION,
          updatedAt: DEMO_UPDATED_AT,
        });
      }
      if (pathname === "/api/passkeys" && req.method === "GET") {
        return json(res, 200, { passkeys });
      }
      if (pathname === "/api/sessions" && req.method === "GET") {
        return json(res, 200, { sessions });
      }
      if (pathname === "/api/sync/revisions" && req.method === "GET") {
        return json(res, 200, { revisions });
      }
      if (pathname === "/api/invites" && req.method === "GET") {
        return json(res, 200, { invites });
      }
      if (pathname === "/api/invites" && req.method === "POST") {
        await readBody(req);
        return json(res, 200, {
          id: "inv-demo-new",
          link: `${url}#/join/demo-invite-token`,
          expiresAt: "2027-01-03T12:00:00.000Z",
        });
      }
      if (pathname.startsWith("/api/invites/") && req.method === "DELETE") {
        return json(res, 200, { ok: true });
      }
      if (pathname === "/api/sign-up/settings" && req.method === "GET") {
        return json(res, 200, {
          enabled: signUpsEnabled,
          accounts: people.length,
          maxAccounts: 10,
        });
      }
      if (pathname === "/api/sign-up/settings" && req.method === "PUT") {
        const body = await readBody(req);
        signUpsEnabled = Boolean(body.enabled);
        return json(res, 200, {
          enabled: signUpsEnabled,
          accounts: people.length,
          maxAccounts: 10,
        });
      }
      if (pathname === "/api/accounts" && req.method === "GET") {
        return json(res, 200, { accounts: people });
      }
      if (pathname === "/api/account" && req.method === "PATCH") {
        await readBody(req);
        return json(res, 200, { ok: true });
      }
      return json(res, 200, { ok: true });
    }

    staticHandler(req, res);
  });

  await new Promise((resolveListen) =>
    server.listen(0, "127.0.0.1", resolveListen),
  );
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/`;

  return {
    url,
    demoAccount: DEMO_ACCOUNT,
    demoStoreId: DEMO_STORE_ID,
    demoRevision: DEMO_REVISION,
    demoUpdatedAt: DEMO_UPDATED_AT,
    setAccountMode(mode) {
      accountMode = mode;
      if (mode === "signed-in" || mode === "conflict") signUpsEnabled = true;
    },
    setRemoteSyncData(data) {
      remoteSyncData = data;
    },
    setApiOverride(prefix, override) {
      if (!override) apiOverrides.delete(prefix);
      else apiOverrides.set(prefix, override);
    },
    clearApiOverrides() {
      apiOverrides.clear();
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolveClose) => server.close(resolveClose));
    },
  };
}
