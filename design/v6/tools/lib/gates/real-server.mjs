// Formline's own server from the app folder that is judged, on an empty
// database of its own. Nothing in it is replaced: codes, sessions, passkey
// signatures and limits are the real ones.
//
// Passkeys: Chrome gets its own virtual authenticator, so the browser's part is
// real as well, only the face or finger is simulated. WebKit has no such thing.
// There `navigator.credentials` is answered by the software authenticator of
// the server's tests, whose signatures the server really checks. What WebKit's
// own passkey code does is therefore never exercised here.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const TOKEN = "bootstrap-token-for-the-evidence-runner-0123456789";
export const CHROME_PASSKEY = "Chrome’s virtual authenticator stands for the phone’s passkey sheet. No face, finger or system sheet";
export const WEBKIT_PASSKEY = "WebKit has no virtual authenticator. navigator.credentials is answered in software, only the server’s check is real";
export const passkeyProxy = (t) => (t.engine === "chrome" ? CHROME_PASSKEY : WEBKIT_PASSKEY);

const freePort = () =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

const imported = new Map();
const load = (file) => {
  if (!imported.has(file)) imported.set(file, import(pathToFileURL(file).href));
  return imported.get(file);
};

/** Starts the server for one case. It ends with the case. */
export async function realServer(t, env = {}) {
  const main = join(t.appDir, "server/main.ts");
  if (!existsSync(join(t.appDir, "server/node_modules"))) throw new Error(`Link server/node_modules into ${t.appDir} first`);
  const port = await freePort();
  const origin = `http://localhost:${port}`;
  const dir = mkdtempSync(join(tmpdir(), "formline-gates-server-"));
  const child = spawn(process.execPath, [main], {
    env: {
      PATH: process.env.PATH, HOME: dir, HOST: "127.0.0.1", PORT: String(port), APP_ORIGIN: origin, DEV_INSECURE_COOKIES: "1",
      BOOTSTRAP_TOKEN: TOKEN, DIST_DIR: t.dist, DATABASE_PATH: join(dir, "formline.sqlite"), ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  t.cleanups.push(async () => {
    if (child.exitCode === null) {
      const gone = new Promise((done) => child.once("exit", done));
      child.kill("SIGTERM");
      await Promise.race([gone, new Promise((done) => setTimeout(done, 3000))]);
      if (child.exitCode === null) child.kill("SIGKILL");
    }
    rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`The server did not start: ${output.slice(-300)}`)), 15_000);
    child.stdout.on("data", (part) => {
      output += part;
      if (/listening on .*:\d+/.test(output)) {
        clearTimeout(timer);
        done();
      }
    });
    child.stderr.on("data", (part) => (output += part));
    child.once("exit", () => fail(new Error(`The server stopped: ${output.slice(-300)}`)));
  });

  const { Device, codeIn } = await load(join(t.appDir, "server/testing/device.ts"));
  const site = {
    origin,
    url: `${origin}/`,
    codeIn,
    /** Somebody else's phone, spoken to without a browser. */
    device: () => new Device(origin, origin),
    /** The first person, who is the admin. */
    async admin(name = "Alex Rivera") {
      const device = site.device();
      ok(await device.join(TOKEN, name));
      return device;
    },
    async friend(admin, name) {
      const device = site.device();
      ok(await device.join(codeIn(await site.invite(admin)), name));
      return device;
    },
    invite: async (admin) => ok(await admin.send("POST", "/api/invites", {})).link,
    people: async (admin) => ok(await admin.get("/api/accounts")).accounts,
    recovery: async (admin, id) => ok(await admin.send("POST", `/api/accounts/${id}/recovery`, {})).link,
    passkeys: async (device) => ok(await device.get("/api/passkeys")).passkeys,
    session: async (device) => ok(await device.get("/api/session")),
    /** Moves the end of every open invite into the past. The server itself makes none that is shorter than a day. */
    async expireInvites() {
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(join(dir, "formline.sqlite"));
      try {
        return db.prepare("UPDATE invites SET expires_at = ? WHERE used_at IS NULL").run(Date.now() - 60_000).changes;
      } finally {
        db.close();
      }
    },
    /** Puts a training log into an account, as an upload from that phone. */
    async train(device, state) {
      ok(await device.put(t.fx.mod.syncDocument.documentOf(state), null));
    },
  };
  t.site = site;
  return site;
}

function ok(answer) {
  if (answer.status >= 300) throw new Error(`The server said ${answer.status} ${answer.text.slice(0, 200)}`);
  return answer.body;
}
export { ok as accepted };

/** Gives the page a way to make and prove passkeys. */
export async function passkeys(t) {
  if (t.engine === "chrome") {
    await t.cdp.send("WebAuthn.enable");
    const { authenticatorId } = await t.cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    return {
      count: async () => (await t.cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials.length,
      forget: () => t.cdp.send("WebAuthn.clearCredentials", { authenticatorId }),
      /** This phone gets the passkeys of another one, as a provider syncs them. */
      async adopt(other) {
        // One is enough, and Chrome takes only one for the same person.
        for (const { id, rpId, userHandle, privateKey } of other.authenticator.credentials.slice(0, 1)) {
          const plain = (value) => Buffer.from(value, "base64url").toString("base64");
          await t.cdp.send("WebAuthn.addCredential", { authenticatorId, credential: { credentialId: plain(id), isResidentCredential: true, rpId, privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"), userHandle: plain(userHandle), signCount: 0 } });
        }
      },
    };
  }
  const { SoftwareAuthenticator } = await load(join(t.appDir, "server/testing/authenticator.ts"));
  const device = new SoftwareAuthenticator(t.site.origin);
  await t.page.exposeFunction("__passkey", (kind, options) => {
    if (kind === "create" && options.excludeCredentials?.some(({ id }) => device.credentials.some((c) => c.id === id))) return { refused: "InvalidStateError" };
    return device[kind](options);
  });
  await t.page.addInitScript(() => {
    const text = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer.buffer ?? buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const bytes = (value) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)).buffer;
    const ids = (list) => list?.map(({ id, type }) => ({ id: text(id), type }));
    const ask = async (kind, publicKey) => {
      const options = {
        ...publicKey,
        challenge: text(publicKey.challenge),
        ...(publicKey.user && { user: { ...publicKey.user, id: text(publicKey.user.id) } }),
        allowCredentials: ids(publicKey.allowCredentials),
        excludeCredentials: ids(publicKey.excludeCredentials),
        extensions: undefined,
      };
      const made = await window.__passkey(kind, JSON.parse(JSON.stringify(options)));
      if (made.refused) throw new DOMException("refused", made.refused);
      const response = Object.fromEntries(Object.entries(made.response).map(([key, value]) => [key, typeof value === "string" ? bytes(value) : value]));
      return {
        id: made.id, rawId: bytes(made.rawId), type: made.type, authenticatorAttachment: "platform",
        getClientExtensionResults: () => ({}),
        response: { ...response, getTransports: () => ["internal"], getPublicKeyAlgorithm: () => -7, getPublicKey: () => null, getAuthenticatorData: () => response.authenticatorData },
      };
    };
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    CredentialsContainer.prototype.create = ({ publicKey }) => ask("create", publicKey);
    CredentialsContainer.prototype.get = ({ publicKey }) => ask("get", publicKey);
  });
  return {
    count: async () => device.credentials.length,
    forget: async () => void (device.credentials = []),
    adopt: async (other) => void device.credentials.push(...other.authenticator.credentials),
  };
}

/** A phone that never saw Formline, or one with a log on it, opens an address. */
export async function visit(t, address, { state = null } = {}) {
  await t.page.goto("about:blank");
  await t.page.goto(`${t.site.origin}/healthz`);
  await t.page.evaluate(async (state) => {
    localStorage.clear();
    sessionStorage.clear();
    await new Promise((done, fail) => {
      const open = indexedDB.open("formline", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("snapshots");
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("snapshots", "readwrite");
        tx.objectStore("snapshots").clear();
        if (state) tx.objectStore("snapshots").put({ version: 1, revision: 1, savedAt: Date.now(), saveId: `gate-${Date.now()}`, state }, "current");
        tx.oncomplete = () => {
          open.result.close();
          done();
        };
      };
    });
  }, state);
  await t.page.goto("about:blank");
  // The site first, then the link, so that Back has a screen of the app to go to.
  await t.page.goto(t.site.url);
  await t.page.waitForFunction(() => document.querySelector("main") && !document.querySelector(".ui-opening"), undefined, { timeout: 15_000 });
  const target = address.startsWith("http") ? new URL(address).hash : address;
  await t.page.evaluate((hash) => (location.hash = hash), target);
  await t.page.waitForFunction(() => document.querySelector("main") && !document.querySelector(".ui-opening"), undefined, { timeout: 15_000 });
  await t.settle(300);
}

/** Signs in on the page as that person, through the real screen. */
export async function signIn(t, keys, person, route) {
  await keys.adopt(person);
  await visit(t, "#/signin");
  await t.tap("Sign in with a passkey", { settle: 0 });
  await t.page.waitForFunction(() => !document.querySelector(".ac-enter"), undefined, { timeout: 15_000 });
  await t.settle(500);
  if (route) await open(t, route);
}
/** Goes to a screen of the app from scratch, still signed in. */
export async function open(t, route) {
  await t.stored();
  await t.page.goto("about:blank");
  await t.page.goto(t.site.url + route);
  await t.page.waitForFunction(() => document.querySelector("main") && !document.querySelector(".ui-opening"));
  await t.settle(200);
}
