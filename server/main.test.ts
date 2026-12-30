import { randomBytes } from "node:crypto";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { readConfig } from "./config.ts";
import { openDatabase } from "./db.ts";
import { Device } from "./testing/device.ts";

describe("config", () => {
  const live = {
    NODE_ENV: "production",
    APP_ORIGIN: "https://formline.fly.dev",
  };

  it("has defaults for development", () => {
    expect(readConfig({})).toEqual({
      host: "0.0.0.0",
      port: 8080,
      commit: null,
      distDir: fileURLToPath(new URL("../dist", import.meta.url)),
      databasePath: fileURLToPath(
        new URL(".data/formline.sqlite", import.meta.url),
      ),
      createDatabaseDir: true,
      appOrigin: "http://localhost:8080",
      bootstrapToken: null,
      trustFlyProxy: false,
      insecureCookies: false,
      maxSyncBytes: 6 * 1024 * 1024,
      maxAccounts: 50,
      vapidPrivateKey: null,
      pushTickToken: null,
      pushProblems: [],
      sleepAfterTick: false,
    });
  });

  it("uses the volume in production, and does not create its folder", () => {
    expect(readConfig(live)).toMatchObject({
      databasePath: "/data/formline.sqlite",
      createDatabaseDir: false,
    });
  });

  it("reads the environment", () => {
    expect(
      readConfig({
        HOST: "127.0.0.1",
        PORT: "3000",
        COMMIT_SHA: "abc",
        DIST_DIR: "/srv",
        DATABASE_PATH: "/tmp/x.sqlite",
        APP_ORIGIN: "http://localhost:5173",
        BOOTSTRAP_TOKEN: "t".repeat(32),
        TRUST_FLY_PROXY: "1",
        DEV_INSECURE_COOKIES: "1",
        MAX_SYNC_BYTES: "4096",
        MAX_ACCOUNTS: "7",
        VAPID_PRIVATE_KEY: "k".repeat(43),
        PUSH_TICK_TOKEN: "p".repeat(32),
      }),
    ).toEqual({
      host: "127.0.0.1",
      port: 3000,
      commit: "abc",
      distDir: "/srv",
      databasePath: "/tmp/x.sqlite",
      createDatabaseDir: true,
      appOrigin: "http://localhost:5173",
      bootstrapToken: "t".repeat(32),
      trustFlyProxy: true,
      insecureCookies: true,
      maxSyncBytes: 4096,
      maxAccounts: 7,
      vapidPrivateKey: "k".repeat(43),
      pushTickToken: "p".repeat(32),
      pushProblems: [],
      sleepAfterTick: false,
    });
  });

  it("goes on without notifications if their secrets are malformed", () => {
    const config = readConfig({
      VAPID_PRIVATE_KEY: "not-a-key",
      PUSH_TICK_TOKEN: "hunter2",
    });
    expect(config).toMatchObject({
      vapidPrivateKey: null,
      pushTickToken: null,
      pushProblems: [/VAPID_PRIVATE_KEY/, /PUSH_TICK_TOKEN/].map((name) =>
        expect.stringMatching(name),
      ),
    });
    expect(config.pushProblems.join()).not.toMatch(/not-a-key|hunter2/);
  });

  it("only stops by itself on Fly, and only if it is told to", () => {
    const fly = { ...live, FLY_APP_NAME: "formline" };
    const sleeps = (env: NodeJS.ProcessEnv) => readConfig(env).sleepAfterTick;
    expect(sleeps({ ...fly, SLEEP_AFTER_TICK: "1" })).toBe(true);
    expect(sleeps({ ...fly, SLEEP_AFTER_TICK: "0" })).toBe(false);
    expect(sleeps(fly)).toBe(false);
    expect(sleeps({ ...live, SLEEP_AFTER_TICK: "1" })).toBe(false);
  });

  it.each(["http", "-1", "65536", "80.5"])("rejects PORT=%s", (PORT) => {
    expect(() => readConfig({ PORT })).toThrow(/PORT/);
  });

  it.each<[string, NodeJS.ProcessEnv, RegExp]>([
    ["no origin in production", { NODE_ENV: "production" }, /APP_ORIGIN/],
    ["no origin on Fly", { FLY_APP_NAME: "formline" }, /APP_ORIGIN/],
    ["a path in the origin", { APP_ORIGIN: "https://a.dev/" }, /APP_ORIGIN/],
    [
      "http in production",
      { ...live, APP_ORIGIN: "http://localhost:8080" },
      /https/,
    ],
    ["http elsewhere", { APP_ORIGIN: "http://a.dev" }, /https/],
    [
      "insecure cookies in production",
      { ...live, DEV_INSECURE_COOKIES: "1" },
      /DEV_INSECURE_COOKIES/,
    ],
    [
      "insecure cookies on Fly without NODE_ENV",
      {
        FLY_APP_NAME: "formline",
        APP_ORIGIN: live.APP_ORIGIN,
        DEV_INSECURE_COOKIES: "1",
      },
      /DEV_INSECURE_COOKIES/,
    ],
    ["an unclear flag", { TRUST_FLY_PROXY: "yes" }, /TRUST_FLY_PROXY/],
    ["a short bootstrap token", { BOOTSTRAP_TOKEN: "abc" }, /BOOTSTRAP_TOKEN/],
    ["a bad limit", { MAX_SYNC_BYTES: "2MB" }, /MAX_SYNC_BYTES/],
    ["a cap that is no number", { MAX_ACCOUNTS: "many" }, /MAX_ACCOUNTS/],
    ["a cap below one", { MAX_ACCOUNTS: "-1" }, /MAX_ACCOUNTS/],
  ])("rejects %s", (_name, env, message) => {
    expect(() => readConfig(env)).toThrow(message);
  });
});

describe("process", () => {
  let distDir: string;
  let child: ChildProcess;
  let output = "";

  beforeAll(() => {
    distDir = mkdtempSync(join(tmpdir(), "formline-main-"));
    writeFileSync(join(distDir, "index.html"), "<!doctype html>");
  });
  afterEach(() => {
    child.kill("SIGKILL");
  });
  afterAll(() => rmSync(distDir, { recursive: true }));

  function run(env: NodeJS.ProcessEnv = {}): void {
    output = "";
    child = spawn(
      process.execPath,
      [fileURLToPath(new URL("main.ts", import.meta.url))],
      {
        env: {
          HOST: "127.0.0.1",
          PORT: "0",
          DIST_DIR: distDir,
          DATABASE_PATH: join(distDir, "data", "formline.sqlite"),
          ...env,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    child.stdout!.on("data", (chunk) => (output += chunk));
    child.stderr!.on("data", (chunk) => (output += chunk));
  }

  async function start(env?: NodeJS.ProcessEnv): Promise<number> {
    run(env);
    // A second is not always enough on a busy computer.
    await expect
      .poll(() => output, { timeout: 10_000 })
      .toMatch(/listening on .*:\d+\n/);
    return Number(/:(\d+)\n/.exec(output)![1]);
  }

  it.each(["SIGTERM", "SIGINT"] as const)(
    "finishes an open request, then exits cleanly on %s",
    async (signal) => {
      const port = await start();
      const exited = once(child, "exit");
      const socket = connect(port, "127.0.0.1");
      let reply = "";
      socket.on("data", (chunk) => (reply += chunk));
      socket.write("GET /healthz HTTP/1.1\r\nHost: localhost\r\n");
      // A full request on another connection shows the first has arrived.
      await fetch(`http://127.0.0.1:${port}/`);

      child.kill(signal);
      await expect.poll(() => output).toContain(signal);
      await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
      socket.write("\r\n");
      await expect.poll(() => reply).toContain('"status":"ok"');
      expect(await exited).toEqual([0, null]);
    },
    15_000,
  );

  it("clears away what has expired as soon as it starts", async () => {
    // The machine often stops again before the first ten minutes are over.
    const data = join(distDir, "expired");
    mkdirSync(data);
    const path = join(data, "formline.sqlite");
    const before = openDatabase(path);
    before.exec(
      `INSERT INTO accounts (id, user_handle, display_name, created_at,
         last_seen_at) VALUES ('a', x'01', 'Ann', 1, 1);
       INSERT INTO sessions (id, token_hash, account_id, device_label,
         created_at, last_used_at, expires_at)
       VALUES ('old', x'01', 'a', 'x', 1, 1, 2),
         ('new', x'02', 'a', 'x', 1, 1, ${Date.now() + 1e9});`,
    );
    before.close();
    await start({ DATABASE_PATH: path });
    const db = new DatabaseSync(path);
    await expect
      .poll(() => db.prepare("SELECT id FROM sessions").all())
      .toEqual([{ id: "new" }]);
    db.close();
  });

  it("keeps data across a restart, and leaves one closed file", async () => {
    const data = join(distDir, "restart");
    const token = "t".repeat(40);
    const env = {
      NODE_ENV: "production",
      APP_ORIGIN: "https://formline.test",
      BOOTSTRAP_TOKEN: token,
      DATABASE_PATH: join(data, "formline.sqlite"),
    };
    mkdirSync(data);
    let port = await start(env);
    const origin = env.APP_ORIGIN;
    const device = new Device(`http://127.0.0.1:${port}`, origin);
    expect((await device.join(token, "Owner")).status).toBe(201);
    const { revision } = (await device.put({ version: 1, a: "é" }, null)).body;
    let exited = once(child, "exit");
    child.kill("SIGTERM");
    expect(await exited).toEqual([0, null]);
    expect(output).toContain("CREATED A NEW, EMPTY DATABASE");
    expect(readdirSync(data).sort()).toEqual([
      "formline.sqlite",
      "formline.sqlite.created",
    ]);
    expect(statSync(env.DATABASE_PATH).mode & 0o077).toBe(0);

    port = await start(env);
    expect(output).not.toContain("CREATED A NEW");
    expect(output).toContain("fly secrets unset BOOTSTRAP_TOKEN");
    expect(output).not.toContain(token);
    device.url = `http://127.0.0.1:${port}`;
    expect((await device.get("/api/sync")).body).toMatchObject({
      revision,
      data: { version: 1, a: "é" },
    });
    expect((await device.signIn()).status).toBe(200);
    exited = once(child, "exit");
    child.kill("SIGTERM");
    await exited;
  }, 15_000);

  it("ends without an error after the hourly visit, and starts again", async () => {
    const data = join(distDir, "sleep");
    mkdirSync(data);
    const token = "p".repeat(40);
    const env = {
      NODE_ENV: "production",
      FLY_APP_NAME: "formline",
      APP_ORIGIN: "https://formline.test",
      DATABASE_PATH: join(data, "formline.sqlite"),
      VAPID_PRIVATE_KEY: randomBytes(32).toString("base64url"),
      PUSH_TICK_TOKEN: token,
    };
    const tick = (port: number) =>
      fetch(`http://127.0.0.1:${port}/api/push/tick`, {
        headers: { Authorization: `Bearer ${token}` },
      });
    for (let n = 0; n < 2; n++) {
      const port = await start({ ...env, SLEEP_AFTER_TICK: "1" });
      const exited = once(child, "exit");
      expect(await (await tick(port)).json()).toEqual({ due: 0 });
      // Fly would start it again after any other code.
      expect(await exited).toEqual([0, null]);
      expect(output).toContain("Nobody here after the hourly visit");
      // The database was closed properly.
      expect(readdirSync(data)).not.toContain("formline.sqlite-wal");
    }
    const port = await start({ ...env, SLEEP_AFTER_TICK: "0" });
    await tick(port);
    await new Promise((done) => setTimeout(done, 4_000));
    expect(child.exitCode).toBeNull();
  }, 30_000);

  it("does not stop itself while the database is being checked", async () => {
    const data = join(distDir, "checking");
    mkdirSync(data);
    const token = "p".repeat(40);
    // A check that takes 8 seconds, as it might with a large file on a volume.
    const slowCheck = `
      import { EventEmitter } from "node:events";
      import { syncBuiltinESMExports } from "node:module";
      import threads from "node:worker_threads";
      threads.Worker = class extends EventEmitter {
        constructor() {
          super();
          console.log("CHECK STARTED");
          setTimeout(() => {
            console.log("CHECK DONE");
            this.emit("message", "ok");
          }, 8000);
        }
        unref() {}
      };
      syncBuiltinESMExports();`;
    const port = await start({
      NODE_ENV: "production",
      FLY_APP_NAME: "formline",
      APP_ORIGIN: "https://formline.test",
      DATABASE_PATH: join(data, "formline.sqlite"),
      VAPID_PRIVATE_KEY: randomBytes(32).toString("base64url"),
      PUSH_TICK_TOKEN: token,
      SLEEP_AFTER_TICK: "1",
      NODE_OPTIONS: `--import "data:text/javascript,${encodeURIComponent(slowCheck)}"`,
    });
    const exited = once(child, "exit");
    const tick = () =>
      fetch(`http://127.0.0.1:${port}/api/push/tick`, {
        headers: { Authorization: `Bearer ${token}` },
      });
    await expect
      .poll(() => output, { timeout: 15_000 })
      .toContain("CHECK STARTED");
    expect((await tick()).status).toBe(200);
    await expect
      .poll(() => output, { timeout: 15_000 })
      .toContain("CHECK DONE");
    await expect.poll(() => output).toMatch(/Checked the database in \d+\.\ds/);
    expect(output).not.toContain("Nobody here");
    // The next visit finds nothing in the way.
    expect((await tick()).status).toBe(200);
    expect(await exited).toEqual([0, null]);
  }, 45_000);

  it("trains on when the secrets for notifications are malformed", async () => {
    const port = await start({
      VAPID_PRIVATE_KEY: "nonsense",
      PUSH_TICK_TOKEN: "short",
    });
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200);
    await expect.poll(() => output).toContain("*** NO NOTIFICATIONS");
    expect(output).toContain("*** NO WORKOUT REMINDERS");
    expect(output).not.toMatch(/nonsense|short/);
  }, 15_000);

  it("refuses to start in production when the volume is missing", async () => {
    run({
      NODE_ENV: "production",
      APP_ORIGIN: "https://formline.test",
      DATABASE_PATH: join(distDir, "missing", "formline.sqlite"),
    });
    expect(await once(child, "exit")).toEqual([1, null]);
    expect(output).toContain("volume is not mounted");
    expect(existsSync(join(distDir, "missing"))).toBe(false);
  });

  async function broken(name: string, prepare: (path: string) => void) {
    const data = join(distDir, name);
    mkdirSync(data);
    const path = join(data, "formline.sqlite");
    const env = {
      NODE_ENV: "production",
      APP_ORIGIN: "https://formline.test",
      BOOTSTRAP_TOKEN: "t".repeat(40),
      DATABASE_PATH: path,
    };
    await start(env);
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    await exited;
    prepare(path);
    const port = await start(env);
    return { path, url: `http://127.0.0.1:${port}` };
  }
  const degraded = async (url: string) =>
    JSON.parse(await (await fetch(`${url}/healthz`)).text()).degraded;

  it.each<[string, (path: string) => void]>([
    ["is gone", (path) => rmSync(path)],
    ["is empty", (path) => writeFileSync(path, "")],
    ["is not one", (path) => writeFileSync(path, "x".repeat(9_000))],
    ["is damaged where it is read first", (path) => damage(path, "meta")],
  ])(
    "serves the app but no accounts when the database %s",
    async (name, prepare) => {
      const { path, url } = await broken(name, prepare);
      expect(output).toContain("*** DATABASE UNAVAILABLE");
      expect(output).not.toContain("CREATED A NEW");
      expect((await fetch(url)).status).toBe(200);
      expect(await degraded(url)).toEqual(["database_unavailable"]);
      const stranger = new Device(url, "https://formline.test");
      expect(await stranger.join("t".repeat(40), "Stranger")).toMatchObject({
        status: 503,
        body: { error: "storage_unavailable" },
      });
      // Nothing was put in its place.
      if (name === "is gone") expect(existsSync(path)).toBe(false);
    },
    15_000,
  );

  /** Overwrites the page where a table begins. */
  function damage(path: string, table: string): void {
    const db = new DatabaseSync(path);
    const { rootpage } = db
      .prepare("SELECT rootpage FROM sqlite_schema WHERE name = ?")
      .get(table) as { rootpage: number };
    db.close();
    const file = openSync(path, "r+");
    writeSync(file, Buffer.alloc(4096, 0x5a), 0, 4096, (rootpage - 1) * 4096);
    closeSync(file);
  }

  it("notices damage inside the file soon after it starts", async () => {
    const { url } = await broken("damaged", (path) => damage(path, "audit"));
    await expect
      .poll(() => degraded(url), { timeout: 12_000 })
      .toEqual(["database_damaged"]);
    expect(output).toContain("*** THE DATABASE IS DAMAGED");
  }, 20_000);
});
