import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  housekeep,
  markerPath,
  openDatabase,
  SCHEMA_VERSION,
  transaction,
} from "./db.ts";
import { run } from "./ops.ts";
import { SoftwareAuthenticator } from "./testing/authenticator.ts";
import { codeIn } from "./testing/device.ts";
import { Harness, MINUTE, TOKEN } from "./testing/harness.ts";

const schema = (db: DatabaseSync) =>
  db.prepare("SELECT type, name, sql FROM sqlite_schema ORDER BY name").all();
const pragma = (db: DatabaseSync, name: string) =>
  Object.values(db.prepare(`PRAGMA ${name}`).get()!)[0];

describe("opening the database", () => {
  let dir: string;
  let path: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "formline-db-"));
    path = join(dir, "formline.sqlite");
  });
  afterEach(() => rmSync(dir, { recursive: true }));

  it("creates the schema from nothing, or from an empty file", () => {
    writeFileSync(path, "");
    const db = openDatabase(path);
    expect(pragma(db, "user_version")).toBe(SCHEMA_VERSION);
    expect(pragma(db, "integrity_check")).toBe("ok");
    db.close();
  });

  it("changes nothing the second time", () => {
    let db = openDatabase(path);
    const before = schema(db);
    db.exec("INSERT INTO audit (at, action) VALUES (1, 'account_created')");
    db.close();
    db = openDatabase(path);
    expect(schema(db)).toEqual(before);
    expect(db.prepare("SELECT count(*) AS n FROM audit").get()!.n).toBe(1);
    db.close();
  });

  it("sets what keeps the data safe", () => {
    const db = openDatabase(path);
    expect(pragma(db, "journal_mode")).toBe("wal");
    expect(pragma(db, "foreign_keys")).toBe(1);
    expect(pragma(db, "synchronous")).toBe(2);
    expect(pragma(db, "busy_timeout")).toBe(1000);
    expect(pragma(db, "secure_delete")).toBe(1);
    expect(() =>
      db.exec(
        `INSERT INTO sync_revisions VALUES ('nobody', 1, 'r', x'00', 1, 1, 'd', 1)`,
      ),
    ).toThrow(/FOREIGN KEY/);
    db.close();
  });

  it("refuses a database from a newer build, and leaves it alone", () => {
    const newer = new DatabaseSync(path);
    newer.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    newer.close();
    expect(() => openDatabase(path)).toThrow(/newer build/);
    const db = new DatabaseSync(path);
    expect(pragma(db, "user_version")).toBe(SCHEMA_VERSION + 1);
    expect(schema(db)).toEqual([]);
    db.close();
  });

  it("undoes a migration that fails", () => {
    const other = new DatabaseSync(path);
    // The migration creates several tables before it reaches this name.
    other.exec("CREATE TABLE challenges (x)");
    other.close();
    expect(() => openDatabase(path)).toThrow(/already exists/);
    const db = new DatabaseSync(path);
    expect(schema(db)).toHaveLength(1);
    expect(pragma(db, "user_version")).toBe(0);
    db.close();
  });

  it("writes nothing when the schema is up to date", () => {
    openDatabase(path).close();
    // Whoever holds the write lock would stop any write.
    const other = new DatabaseSync(path);
    other.exec("BEGIN IMMEDIATE");
    const started = performance.now();
    openDatabase(path).close();
    expect(performance.now() - started).toBeLessThan(1_000);
    other.close();
  });

  it("brings the first schema up to date", () => {
    let db = openDatabase(path);
    const latest = schema(db);
    for (const table of [
      "meta",
      "sync_lineage",
      "push_items",
      "push_devices",
      "push_settings",
    ])
      db.exec(`DROP TABLE ${table}`);
    db.exec("DROP INDEX audit_by_subject; DROP INDEX audit_by_actor");
    db.exec(`
      INSERT INTO accounts VALUES ('a', x'00', 'A', 1, NULL, NULL, 1, 1);
      INSERT INTO sync_revisions VALUES ('a', 1, '1.x', x'00', 1, 1, 'd', 1);
      PRAGMA user_version = 1`);
    db.close();
    db = openDatabase(path);
    expect(schema(db)).toEqual(latest);
    expect(
      db
        .prepare("SELECT key FROM meta ORDER BY key")
        .all()
        .map(({ key }) => key),
    ).toEqual(["bootstrapped", "store_id"]);
    expect({ ...db.prepare("SELECT * FROM sync_lineage").get() }).toEqual({
      account_id: "a",
      revision: "1.x",
      seq: 1,
      replaced_at: null,
    });
    db.close();
  });

  it("upgrades schema 3 in place, and keeps everything", async () => {
    const h = await new Harness().start();
    const live = h.config.databasePath;
    const latest = schema(h.db);
    let owner;
    try {
      owner = await h.owner();
      await owner.put({ version: 1, kept: true }, null);
      // As the build before notifications left it.
      h.db.exec(`
        DROP TABLE push_items; DROP TABLE push_devices; DROP TABLE push_settings;
        PRAGMA user_version = 3`);
      const tables = ["accounts", "passkeys", "sessions", "sync_revisions"];
      const rows = () =>
        tables.map((table) =>
          h.db
            .prepare(`SELECT * FROM ${table}`)
            .all()
            .map((row) => ({ ...row })),
        );
      const before = rows();
      const old = new DatabaseSync(live, { readOnly: true });
      expect(pragma(old, "user_version")).toBe(3);
      old.close();
      await h.stop();

      await h.start();
      expect(pragma(h.db, "user_version")).toBe(SCHEMA_VERSION);
      expect(schema(h.db)).toEqual(latest);
      expect(rows()).toEqual(before);
      expect(pragma(h.db, "integrity_check")).toBe("ok");
      // The device is still signed in, and finds its document.
      owner.url = h.url;
      expect((await owner.get("/api/sync")).body.data).toEqual({
        version: 1,
        kept: true,
      });
    } finally {
      await h.destroy();
    }
  });

  it("is at schema 4, which older builds refuse", async () => {
    const h = await new Harness().start();
    try {
      const owner = await h.owner();
      expect((await h.device().signUp("Me")).status).toBe(201);
      expect(
        (await owner.send("PUT", "/api/sign-up/settings", { enabled: false }))
          .status,
      ).toBe(200);
      await owner.put({ version: 1 }, null);
      // Raising it again rules out going back to the build before. When that is
      // worth it, say so in docs/DEPLOY.md, as it does for 4.
      expect(SCHEMA_VERSION).toBe(4);
      expect(pragma(h.db, "user_version")).toBe(4);
    } finally {
      await h.destroy();
    }
  });

  it("does not replace a lost database, and says when it makes one", () => {
    const lines: string[] = [];
    const open = () =>
      openDatabase(path, { guard: true, log: (line) => lines.push(line) });
    open().close();
    open().close();
    expect(lines).toEqual([expect.stringContaining("CREATED A NEW, EMPTY")]);
    for (const lose of [() => rmSync(path), () => writeFileSync(path, "")]) {
      lose();
      expect(open).toThrow(/gone or empty/);
    }
    rmSync(path);
    expect(existsSync(path)).toBe(false);
    // A database from before there was a marker gets one.
    openDatabase(path).close();
    rmSync(markerPath(path));
    open().close();
    expect(existsSync(markerPath(path))).toBe(true);
  });

  it("does not create a missing folder unless asked to", () => {
    const nested = join(dir, "a", "b.sqlite");
    expect(() => openDatabase(nested)).toThrow(/volume is not mounted/);
    expect(readdirSync(dir)).toEqual([]);
    openDatabase(nested, { createDir: true }).close();
  });

  it("rolls a transaction back when it throws", () => {
    const db = openDatabase(path);
    expect(() =>
      transaction(db, () => {
        db.exec("INSERT INTO audit (at, action) VALUES (1, 'x')");
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(db.prepare("SELECT count(*) AS n FROM audit").get()!.n).toBe(0);
    expect(transaction(db, () => 5)).toBe(5);
    db.close();
  });
});

describe("the operator's commands, next to a running server", () => {
  let h: Harness;
  beforeEach(async () => {
    h = await new Harness().start();
  });
  afterEach(() => h.destroy());

  async function ops(...args: string[]): Promise<string> {
    const lines: string[] = [];
    await run(
      args,
      h.config,
      (line) => lines.push(line),
      () => h.time,
    );
    return lines.join("\n");
  }

  const savedIn = (answer: string) =>
    /previous database is in (\S+)\./.exec(answer)![1];

  it("list, export and delete one person's data", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const { id } = (await friend.get("/api/session")).body.account;
    const { revision } = (await friend.put({ version: 1, a: 1 }, null)).body;
    expect(await ops("accounts")).toMatch(
      new RegExp(`admin .* Owner\\n${id}  member .* Friend$`),
    );
    const exported = await ops("export", id);
    expect(JSON.parse(exported)).toMatchObject({
      account: { id, displayName: "Friend" },
      passkeys: [{ name: "Unknown device" }],
      sessions: [{ deviceLabel: "Unknown device" }],
      revisions: [{ revision, data: { version: 1, a: 1 } }],
    });
    expect(exported).not.toMatch(/hash|public_key/);
    await ops("delete", id);
    expect((await friend.get("/api/session")).status).toBe(401);
    expect(h.count("sync_revisions")).toBe(0);
    expect(await ops("audit")).toContain(`account_deleted  by operator  ${id}`);
  });

  it("let the only admin back in", async () => {
    const owner = await h.owner();
    const { id } = (await owner.get("/api/session")).body.account;
    const link = (await ops("recovery", id)).split("\n")[0];
    const phone = h.device();
    expect((await phone.recover(codeIn(link))).body.account.isAdmin).toBe(true);
  });

  it("make someone an admin", async () => {
    const friend = await h.friend(await h.owner());
    const { id } = (await friend.get("/api/session")).body.account;
    await ops("make-admin", id);
    expect((await friend.get("/api/accounts")).status).toBe(200);
  });

  it("show and change whether anyone can sign up", async () => {
    const owner = await h.owner();
    expect(await ops("sign-ups")).toBe("Sign-ups are on. 1 of 50 accounts.");
    const file = join(h.dir, "copy.sqlite");
    await ops("backup", file);
    expect(await ops("sign-ups", "off")).toBe(
      "Sign-ups are off. 1 of 50 accounts.",
    );
    expect((await h.device().signUp("Me")).body.error).toBe("sign_up_closed");
    expect(await ops("audit")).toContain("sign_ups_off  by operator");
    await expect(ops("sign-ups", "of")).rejects.toThrow(/sign-ups off/);

    // The backup has it on, which must not go unnoticed.
    const answer = await ops("restore", file);
    expect(answer).toContain("REPEAT if still wanted: sign-ups off");
    expect((await owner.get("/healthz")).body.signUp).toBe("open");
    await ops("sign-ups", "off");
    expect(await ops("compare", savedIn(answer))).not.toContain("REPEAT");
    await ops("sign-ups", "on");
    expect((await h.device().signUp("Me")).status).toBe(201);
  });

  it("back up and restore while the server keeps running", async () => {
    const owner = await h.owner();
    const first = (await owner.put({ version: 1, n: 1 }, null)).body.revision;
    const file = join(h.dir, "copy.sqlite");
    await ops("backup", file);
    expect(readdirSync(h.dir)).not.toContain("copy.sqlite-wal");
    const second = (await owner.put({ version: 1, n: 2 }, first)).body.revision;

    const answer = await ops("restore", file);
    expect((await owner.get("/api/sync")).status).toBe(401);
    await owner.signIn();
    expect((await owner.get("/api/sync")).body).toMatchObject({
      revision: first,
      data: { n: 1 },
    });
    expect(pragma(h.db, "journal_mode")).toBe("wal");
    expect(pragma(h.db, "integrity_check")).toBe("ok");
    expect((await owner.put({ version: 1, n: 3 }, second)).status).toBe(412);
    expect((await owner.put({ version: 1, n: 3 }, first)).status).toBe(200);
    expect(readdirSync(h.dir).join()).not.toContain("restoring");

    h.time += 1;
    // What the restore replaced was saved first, so it can be undone.
    await ops("restore", savedIn(answer));
    await owner.signIn();
    expect((await owner.get("/api/sync")).body.revision).toBe(second);
    await h.stop();
    await h.start();
    owner.url = h.url;
    expect((await owner.get("/api/sync")).body.revision).toBe(second);
  });

  it("tell a device with newer data that the server went back", async () => {
    const owner = await h.owner();
    const r1 = (await owner.put({ workouts: [1] }, null)).body.revision;
    const before = (await owner.get("/api/session")).body.storeId;
    const file = join(h.dir, "copy.sqlite");
    await ops("backup", file);
    const { revision: r2, updatedAt } = (
      await owner.put({ workouts: [1, 2, 3] }, r1)
    ).body;
    await ops("restore", file);
    // The device has nothing unsaved, so only these fields can stop it.
    await owner.signIn();
    const reply = await owner.get("/api/sync", { "If-None-Match": `"${r2}"` });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      baseStatus: "unknown",
      revision: r1,
      data: { workouts: [1] },
    });
    expect(reply.body.storeId).not.toBe(before);
    expect(reply.body.updatedAt <= updatedAt).toBe(true);
    expect((await owner.get("/api/session")).body.storeId).toBe(
      reply.body.storeId,
    );
    // Following the contract: the person keeps this device's data.
    expect((await owner.put({ workouts: [1, 2, 3] }, r1)).status).toBe(200);
  });

  it("leave a device able to refill a server restored from before its first upload", async () => {
    const owner = await h.owner();
    const file = join(h.dir, "copy.sqlite");
    await ops("backup", file);
    await owner.put({ workouts: [1] }, null);
    await ops("restore", file);
    await owner.signIn();
    const empty = await owner.get("/api/sync", { "If-None-Match": '"1.x"' });
    expect(empty.status).toBe(204);
    expect(empty.headers.get("formline-store")).toMatch(/^[\da-f]{32}$/);
    expect((await owner.put({ workouts: [1] }, null)).status).toBe(200);
  });

  it("do not bring back access that was taken away", async () => {
    const owner = await h.owner();
    const invite = await h.invite(owner);
    const open = await h.invite(owner);
    const friend = await h.friend(owner, "Leaver");
    const lostPhone = new SoftwareAuthenticator(owner.origin);
    const { id: passkey } = (await owner.addPasskey("Lost", lostPhone)).body
      .passkey;
    const link = (await ops("recovery", owner.account!)).split("\n")[0];
    const started = await h
      .device()
      .send("POST", "/api/join/options", { code: open, displayName: "Me" });
    const file = join(h.dir, "copy.sqlite");
    await ops("backup", file);

    const stolen = h.device();
    stolen.cookie = owner.cookie;
    await owner.signIn();
    expect((await stolen.get("/api/session")).status).toBe(401);
    const joined = h.device();
    expect((await joined.join(invite, "Newcomer")).status).toBe(201);
    await owner.send("DELETE", `/api/passkeys/${passkey}`);
    await friend.send("DELETE", "/api/account");

    h.time += MINUTE;
    const answer = await ops("restore", file);
    expect((await stolen.get("/api/session")).status).toBe(401);
    for (const code of [invite, open])
      expect((await h.device().join(code, "Again")).status).toBe(404);
    expect((await h.device().recover(codeIn(link))).status).toBe(404);
    for (const table of ["sessions", "recoveries", "challenges"])
      expect(h.count(table)).toBe(0);
    expect(started.status).toBe(200);

    // These did come back, and the operator is told how to repeat them.
    expect(answer).toContain(`REPEAT: delete ${friend.account}`);
    expect(answer).toContain(`REPEAT: remove-passkey ${passkey}`);
    expect(answer).toContain(joined.account);
    const compared = await ops("compare", savedIn(answer));
    expect(compared).toContain(`REPEAT: delete ${friend.account}`);
    await ops("delete", friend.account!);
    await ops("remove-passkey", passkey);
    expect((await h.device(lostPhone).signIn()).status).toBe(401);
    expect(await ops("compare", savedIn(answer))).not.toContain("REPEAT");
    expect((await owner.signIn()).status).toBe(200);
    expect((await owner.get("/api/session")).body.security[0]).toMatchObject({
      type: "passkey_removed",
      by: "operator",
    });
  });

  it("lose no upload that was answered while restoring", async () => {
    const owner = await h.owner();
    let known = (await owner.put({ n: 0 }, null)).body.revision as string;
    const file = join(h.dir, "copy.sqlite");
    await ops("backup", file);
    // Enough data for the restore to take a while.
    h.db.exec(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60000)
       INSERT INTO audit (at, action) SELECT i, hex(randomblob(40)) FROM n`,
    );
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL("ops.ts", import.meta.url)), "restore", file],
      {
        env: {
          NODE_ENV: "production",
          APP_ORIGIN: h.config.appOrigin,
          DATABASE_PATH: h.config.databasePath,
        },
      },
    );
    let answer = "";
    child.stdout.on("data", (chunk) => (answer += chunk));
    child.stderr.on("data", (chunk) => (answer += chunk));
    let running = true;
    child.once("exit", () => (running = false));
    const accepted: string[] = [];
    while (running) {
      h.time += MINUTE * 2;
      const { status, body } = await owner.put({ n: accepted.length }, known);
      if (status === 401) break;
      if (status === 200) accepted.push((known = body.revision));
      else expect([429, 503]).toContain(status);
    }
    await expect.poll(() => running, { timeout: 10_000 }).toBe(false);
    expect(answer).toContain("Restored.");
    expect(accepted.length).toBeGreaterThan(0);
    const saved = new DatabaseSync(savedIn(answer), { readOnly: true });
    const has = saved.prepare("SELECT 1 FROM sync_lineage WHERE revision = ?");
    expect(accepted.filter((revision) => !has.get(revision))).toEqual([]);
    saved.close();
  }, 20_000);

  it("replace nothing when the old database cannot be saved", async () => {
    const owner = await h.owner();
    await owner.put({ n: 1 }, null);
    const file = join(h.dir, "copy.sqlite");
    await ops("backup", file);
    mkdirSync(`${h.config.databasePath}.before-restore-${h.time}`);
    await expect(ops("restore", file)).rejects.toThrow(/already exists/);
    expect((await owner.get("/api/sync")).status).toBe(200);
  });

  it("restore over a damaged or lost database, for the next start", async () => {
    const owner = await h.owner();
    const { revision } = (await owner.put({ n: 1 }, null)).body;
    const file = join(h.dir, "copy.sqlite");
    await ops("backup", file);
    const path = h.config.databasePath;
    for (const prepare of [
      () => writeFileSync(path, "x".repeat(9_000)),
      () => rmSync(path),
    ]) {
      await h.stop();
      prepare();
      h.time += 1;
      expect(await ops("restore", file)).toContain("RESTART THE MACHINE NOW");
      await h.start();
      owner.url = h.url;
      await owner.signIn();
      expect((await owner.get("/api/sync")).body.revision).toBe(revision);
    }
    expect(
      readdirSync(h.dir).filter((name) => /before/.test(name)),
    ).toHaveLength(1);
  });

  it("seal a volume that came back from a snapshot", async () => {
    const owner = await h.owner();
    const { storeId } = (await owner.get("/api/session")).body;
    const code = await h.invite(owner);
    await ops("after-snapshot");
    expect((await owner.get("/api/session")).status).toBe(401);
    expect((await h.device().join(code, "Me")).status).toBe(404);
    await owner.signIn();
    expect((await owner.get("/api/session")).body.storeId).not.toBe(storeId);
  });

  it("start over after a loss or when everyone has left, but only on request", async () => {
    const owner = await h.owner();
    await expect(ops("allow-bootstrap")).rejects.toThrow(/There are accounts/);
    await expect(ops("start-empty")).rejects.toThrow(/There is a database/);
    await owner.send("DELETE", "/api/account");
    expect((await h.device().join(TOKEN, "Me")).status).toBe(404);
    await ops("allow-bootstrap");
    expect((await h.device().join(TOKEN, "Me")).status).toBe(201);
    expect((await h.device().join(TOKEN, "Me")).status).toBe(404);

    await h.stop();
    rmSync(h.config.databasePath);
    await expect(ops("accounts")).rejects.toThrow(/no database/);
    expect(await ops("start-empty")).toContain("CREATED A NEW, EMPTY DATABASE");
    await h.start();
    expect((await h.device().join(TOKEN, "Me")).status).toBe(201);
  });

  it("check the file and refuse to delete the last admin", async () => {
    const owner = await h.owner();
    await h.friend(owner);
    expect(await ops("check")).toMatch(
      /^\d+ MB free, and 0 MB inside .+\nNo damage found\.$/,
    );
    await expect(ops("delete", owner.account!)).rejects.toThrow("last_admin");
  });

  it("leave no trace of a deleted account in any file", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner, "ResidueZebra");
    await friend.signIn();
    const files = () =>
      readdirSync(h.dir)
        .filter((name) => name.includes("sqlite"))
        .filter((name) =>
          // In another process, or the locks of this one would be dropped.
          execFileSync("cat", [join(h.dir, name)]).includes("ResidueZebra"),
        );
    expect(files()).not.toEqual([]);
    await friend.send("DELETE", "/api/account");
    expect(files()).toEqual([]);

    // A name typed while joining goes once the attempt has expired.
    await h.device().send("POST", "/api/join/options", {
      code: await h.invite(owner),
      displayName: "ResidueZebra",
    });
    h.time += 5 * MINUTE;
    housekeep(h.db, h.time);
    expect(files()).toEqual([]);
  });

  it("clears away what has expired, and old swaps of passkeys", async () => {
    const owner = await h.owner();
    await h.another(owner);
    const add = h.db.prepare("INSERT INTO audit (at, action) VALUES (?, ?)");
    const long = h.time - 366 * 24 * 60 * MINUTE;
    for (const action of ["passkey_added", "passkey_removed", "recovery_used"])
      for (const at of [long, h.time]) add.run(at, action);
    const left = () =>
      h.db
        .prepare("SELECT action FROM audit WHERE at = ?")
        .all(long)
        .map(({ action }) => action);
    const events = h.count("audit");
    housekeep(h.db, h.time);
    expect(left()).toEqual(["recovery_used"]);
    expect(h.count("audit")).toBe(events - 2);
    expect(h.count("sessions")).toBe(2);
    housekeep(h.db, h.time + 365 * 24 * 60 * MINUTE);
    expect(h.count("sessions")).toBe(0);
  });

  it("refuse mistakes", async () => {
    const owner = await h.owner();
    await owner.put({ version: 1 }, null);
    const text = join(h.dir, "text.sqlite");
    writeFileSync(text, "not a database ".repeat(100));
    const empty = join(h.dir, "empty.sqlite");
    new DatabaseSync(empty).exec("CREATE TABLE t (x)");
    await expect(ops("restore", text)).rejects.toThrow(/cannot be used/);
    await expect(ops("restore", empty)).rejects.toThrow(/not a Formline/);
    await expect(ops("restore", "/none")).rejects.toThrow(/does not exist/);
    await expect(ops("backup", text)).rejects.toThrow(/already exists/);
    for (const command of ["export", "delete", "recovery", "make-admin"])
      await expect(ops(command, "nobody")).rejects.toThrow(/no account/);
    await expect(ops("drop")).rejects.toThrow(/Use one of/);
    expect((await owner.get("/api/sync")).status).toBe(200);
  });
});
