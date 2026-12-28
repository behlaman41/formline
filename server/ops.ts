/**
 * The operator's command line, for what the app cannot do: backups, restores
 * and requests about one person's data. It works while the server is running.
 *
 *   node server/ops.ts <command>
 *
 *   accounts               Lists accounts
 *   export <account id>    Prints everything stored about one account as JSON
 *   delete <account id>    Deletes an account and all its data
 *   recovery <account id>  Prints a single-use link that adds a passkey
 *   remove-passkey <id>    Removes a passkey from the account that has it
 *   make-admin <account id>
 *   sign-ups [on|off]      Shows or changes whether anyone can make an account
 *   audit                  Prints the audit log
 *   check                  Looks for damage and prints the free space
 *   backup <new file>      Writes a consistent copy of the database
 *   restore <file>         Replaces the database with a copy, after saving the
 *                          current one next to it
 *   compare <file>         Lists what was done in the database that a restore
 *                          saved, and has to be done again
 *   after-snapshot         Makes a database that came back with a volume
 *                          snapshot safe to serve
 *   start-empty            Makes a new database after the old one was lost
 *   allow-bootstrap        Lets BOOTSTRAP_TOKEN work again once, when there are
 *                          no accounts left
 */
import { existsSync, renameSync, rmSync } from "node:fs";
import { backup, DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { deleteAccount } from "./accounts.ts";
import { createRecovery } from "./codes.ts";
import { type Config, readConfig } from "./config.ts";
import {
  audit,
  checkpoint,
  type Db,
  freeBytes,
  isMissing,
  openDatabase,
  quickCheck,
  reusableBytes,
  readMeta,
  SCHEMA_VERSION,
  sealRestored,
  storageProblem,
  transaction,
} from "./db.ts";
import { ApiError } from "./http.ts";
import { readSignUps, switchSignUps } from "./sign-ups.ts";
import { removePasskey } from "./webauthn.ts";

/** Longer than the server's, because nobody waits for a command. */
const BUSY_MS = 15_000;
const COMPANIONS = ["", "-wal", "-shm"];

const iso = (ms: unknown) =>
  ms === null ? null : new Date(ms as number).toISOString();

function requireAccount(db: Db, id: string | undefined): string {
  if (!id || !db.prepare("SELECT 1 FROM accounts WHERE id = ?").get(id))
    throw new Error(`There is no account with the ID "${id ?? ""}".`);
  return id;
}

/**
 * Prints one JSON document, a revision at a time. All of them together, once
 * unpacked, can be larger than the memory of the machine.
 */
function exportAccount(
  db: Db,
  id: string,
  print: (text: string) => void,
): void {
  const account = db.prepare("SELECT * FROM accounts WHERE id = ?").get(id)!;
  const passkeys = db
    .prepare("SELECT * FROM passkeys WHERE account_id = ? ORDER BY created_at")
    .all(id);
  const sessions = db
    .prepare("SELECT * FROM sessions WHERE account_id = ? ORDER BY created_at")
    .all(id);
  const about = {
    account: {
      id,
      displayName: account.display_name,
      email: account.email,
      isAdmin: account.is_admin === 1,
      createdAt: iso(account.created_at),
      lastSeenAt: iso(account.last_seen_at),
    },
    passkeys: passkeys.map((row) => ({
      name: row.name,
      createdAt: iso(row.created_at),
      lastUsedAt: iso(row.last_used_at),
    })),
    sessions: sessions.map((row) => ({
      deviceLabel: row.device_label,
      createdAt: iso(row.created_at),
      lastUsedAt: iso(row.last_used_at),
    })),
    notifications: {
      reminderMinute:
        db
          .prepare(
            "SELECT reminder_minute FROM push_settings WHERE account_id = ?",
          )
          .get(id)?.reminder_minute ?? null,
      devices: db
        .prepare(
          "SELECT endpoint, rest, reminder FROM push_devices WHERE account_id = ?",
        )
        .all(id)
        .map((row) => ({
          // The whole address would let its holder reach the device.
          service: new URL(row.endpoint as string).hostname,
          restTimer: row.rest === 1,
          reminder: row.reminder === 1,
        })),
      waiting: db
        .prepare(
          "SELECT due_at, title, body FROM push_items WHERE account_id = ? ORDER BY due_at",
        )
        .all(id)
        .map((row) => ({
          at: iso(row.due_at),
          title: row.title,
          body: row.body,
        })),
    },
  };
  print(`${JSON.stringify(about, null, 2).slice(0, -2)},\n  "revisions": [`);
  let first = true;
  for (const row of db
    .prepare("SELECT * FROM sync_revisions WHERE account_id = ? ORDER BY seq")
    .iterate(id)) {
    const head = JSON.stringify({
      revision: row.revision,
      updatedAt: iso(row.created_at),
      deviceLabel: row.device_label,
    });
    const data = gunzipSync(row.data as Uint8Array).toString();
    print(`${first ? "" : ","}${head.slice(0, -1)},"data":${data}}`);
    first = false;
  }
  print("  ]\n}");
}

/** Throws unless the file is an intact Formline database this build can use. */
function checkBackup(path: string): void {
  if (!existsSync(path)) throw new Error(`${path} does not exist.`);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const { integrity_check } = db.prepare("PRAGMA integrity_check").get()!;
    if (integrity_check !== "ok") throw new Error("it is damaged");
    const version = db.prepare("PRAGMA user_version").get()!
      .user_version as number;
    if (version < 1) throw new Error("it is not a Formline database");
    if (version > SCHEMA_VERSION)
      throw new Error("it was written by a newer version of the server");
    db.prepare("SELECT 1 FROM accounts LIMIT 1").get();
  } catch (error) {
    throw new Error(`${path} cannot be used: ${(error as Error).message}.`);
  } finally {
    db.close();
  }
}

async function writeBackup(db: Db, path: string | undefined): Promise<void> {
  if (!path) throw new Error("Name the file to write.");
  if (existsSync(path)) throw new Error(`${path} already exists.`);
  await backup(db, path);
  // Leaves one file that is complete on its own, with no -wal beside it.
  const copy = new DatabaseSync(path);
  copy.exec("PRAGMA journal_mode = DELETE");
  copy.close();
  checkBackup(path);
}

function removeFiles(path: string): void {
  for (const suffix of COMPANIONS) rmSync(path + suffix, { force: true });
}

/** The live database if it can be read from beginning to end. */
function openIntact(path: string): Db | undefined {
  if (isMissing(path)) return;
  let db: Db | undefined;
  try {
    db = openDatabase(path, { busyMs: BUSY_MS });
    if (quickCheck(db) === "ok") return db;
  } catch (error) {
    // Only damage counts as such. A lock or a full disk ends the command.
    if (storageProblem(error) !== "unavailable") {
      db?.close();
      throw error;
    }
  }
  db?.close();
}

/**
 * Replaces the live database in one transaction. Everyone else is kept from
 * writing from before the old one is saved until the new one is in place, so
 * no upload that was answered with a 200 is missing from both.
 */
async function swapContents(
  live: Db,
  replacement: string,
  saved: string,
): Promise<void> {
  // Neither can be done inside a transaction.
  live.exec("PRAGMA foreign_keys = OFF");
  live.prepare("ATTACH ? AS replacement").run(replacement);
  live.exec("BEGIN IMMEDIATE");
  try {
    // From a connection of its own, since this one has a transaction open.
    const reader = new DatabaseSync(live.location()!, { readOnly: true });
    try {
      await writeBackup(reader, saved);
    } finally {
      reader.close();
    }
    const tables = live
      .prepare(
        "SELECT name FROM main.sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()
      .map(({ name }) => `"${name}"`);
    for (const table of tables) {
      live.exec(`DELETE FROM main.${table}`);
      live.exec(`INSERT INTO main.${table} SELECT * FROM replacement.${table}`);
    }
    if (live.prepare("PRAGMA main.foreign_key_check").get())
      throw new Error("The copy is inconsistent. Nothing was replaced.");
  } catch (error) {
    if (live.isTransaction) live.exec("ROLLBACK");
    // Nothing was replaced, and a full disk needs the room.
    removeFiles(saved);
    throw error;
  }
  live.exec("COMMIT");
  live.exec("DETACH replacement");
  checkpoint(live);
}

async function restore(
  config: Config,
  path: string | undefined,
  now: number,
  print: (text: string) => void,
): Promise<void> {
  if (!path) throw new Error("Name the file to restore.");
  checkBackup(path);
  const target = config.databasePath;
  const saved = `${target}.before-restore-${now}`;
  const replacement = `${target}.restoring-${now}`;
  if (existsSync(saved)) throw new Error(`${saved} already exists.`);
  let live: Db | undefined;
  try {
    // The copy is brought up to this build's schema and made safe before
    // anyone is served from it.
    const source = new DatabaseSync(path, { readOnly: true });
    try {
      await backup(source, replacement);
    } finally {
      source.close();
    }
    const prepared = openDatabase(replacement);
    try {
      sealRestored(prepared, now);
    } finally {
      prepared.close();
    }

    live = openIntact(target);
    if (live) {
      await swapContents(live, replacement, saved);
      print(`Restored. The previous database is in ${saved}.`);
      printLost(live, saved, print);
    } else {
      const lost = isMissing(target);
      for (const suffix of COMPANIONS)
        if (existsSync(target + suffix))
          renameSync(target + suffix, saved + suffix);
      renameSync(replacement, target);
      openDatabase(target, { guard: true }).close();
      print(
        lost
          ? "Restored. There was no previous database."
          : `Restored. The previous database was damaged, and is in ${saved} as it was.`,
      );
      if (!lost)
        print(
          "What was deleted after the backup has to be deleted again. If the damaged file can still be read, compare lists it.",
        );
      print(
        "RESTART THE MACHINE NOW. The running server does not use the restored database yet.",
      );
    }
  } finally {
    live?.close();
    removeFiles(replacement);
  }
  print("Everyone has to sign in again. Open invites were revoked.");
}

/** Prints what the log in `path` has and the live one does not. */
function printLost(live: Db, path: string, print: (text: string) => void) {
  const before = new DatabaseSync(path, { readOnly: true });
  try {
    const read = (db: Db) =>
      db
        .prepare(
          "SELECT at, actor_id, action, subject_id FROM audit ORDER BY id",
        )
        .all() as {
        at: number;
        actor_id: string | null;
        action: string;
        subject_id: string;
      }[];
    const known = new Set(read(live).map((row) => JSON.stringify(row)));
    const has = (table: string, id: string) =>
      live.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id);
    const lines = read(before)
      .filter((row) => !known.has(JSON.stringify(row)))
      .flatMap(({ at, action, actor_id, subject_id: id }) => {
        const when = [iso(at), action, id].filter(Boolean).join("  ");
        switch (action) {
          case "account_deleted":
            return has("accounts", id)
              ? [`${when}\n  REPEAT: delete ${id}`]
              : [];
          case "passkey_removed":
            return has("passkeys", id)
              ? [`${when}\n  REPEAT: remove-passkey ${id}`]
              : [];
          case "passkey_removed_by_operator":
            return has("accounts", id)
              ? [`${when}\n  REPEAT: remove-passkey, for this account`]
              : [];
          case "admin_granted":
            return has("accounts", id)
              ? [`${when}\n  REPEAT if still wanted: make-admin ${id}`]
              : [];
          case "sign_ups_off":
            return readMeta(live, "sign_ups") === "off"
              ? []
              : [`${when}\n  REPEAT if still wanted: sign-ups off`];
          case "account_signed_up":
          case "account_created":
            return has("accounts", id)
              ? []
              : [`${when}\n  This account is gone. Invite the person again.`];
          case "passkey_added":
            return has("passkeys", id) || !has("accounts", actor_id ?? "")
              ? []
              : [
                  `${when}\n  This passkey of ${actor_id} is gone. If they have no other: recovery ${actor_id}`,
                ];
          default:
            return [];
        }
      });
    print(
      lines.length
        ? `Done after the backup, and undone by restoring it:\n${lines.join("\n")}`
        : "Nothing that has to be repeated was done after the backup.",
    );
  } finally {
    before.close();
  }
}

/** Commands for when there may be no database to open. */
async function repair(
  command: string,
  argument: string | undefined,
  config: Config,
  print: (text: string) => void,
  now: number,
): Promise<boolean> {
  if (command === "restore") {
    await restore(config, argument, now, print);
    return true;
  }
  if (command === "start-empty") {
    if (!isMissing(config.databasePath))
      throw new Error(`There is a database at ${config.databasePath}.`);
    removeFiles(config.databasePath);
    openDatabase(config.databasePath, { log: print }).close();
    print("RESTART THE MACHINE NOW, so that the server uses it.");
    return true;
  }
  return false;
}

export async function run(
  [command, argument]: string[],
  config: Config,
  print: (text: string) => void,
  now: () => number = Date.now,
): Promise<void> {
  if (await repair(command, argument, config, print, now())) return;
  if (isMissing(config.databasePath))
    throw new Error(`There is no database at ${config.databasePath}.`);
  const db = openDatabase(config.databasePath, { busyMs: BUSY_MS });
  try {
    switch (command) {
      case "accounts":
        for (const row of db
          .prepare("SELECT * FROM accounts ORDER BY created_at")
          .all())
          print(
            [
              row.id,
              row.is_admin ? "admin" : "member",
              `last seen ${iso(row.last_seen_at)}`,
              row.display_name,
            ].join("  "),
          );
        return;
      case "export":
        return exportAccount(db, requireAccount(db, argument), print);
      case "delete":
        deleteAccount(db, now(), null, requireAccount(db, argument));
        return print("Deleted.");
      case "recovery": {
        const id = requireAccount(db, argument);
        const { link, expiresAt } = createRecovery(
          { db, now, config },
          id,
          null,
        );
        return print(`${link}\nWorks once, until ${expiresAt}.`);
      }
      case "remove-passkey": {
        const row = db
          .prepare("SELECT account_id FROM passkeys WHERE id = ?")
          .get(argument ?? "");
        if (!row)
          throw new Error(
            `There is no passkey with the ID "${argument ?? ""}".`,
          );
        transaction(db, () => {
          removePasskey(db, row.account_id as string, argument!);
          const action = "passkey_removed_by_operator";
          audit(db, now(), null, action, row.account_id as string);
        });
        return print("Removed.");
      }
      case "make-admin": {
        const id = requireAccount(db, argument);
        transaction(db, () => {
          db.prepare("UPDATE accounts SET is_admin = 1 WHERE id = ?").run(id);
          audit(db, now(), null, "admin_granted", id);
        });
        return print("Done.");
      }
      case "sign-ups": {
        if (argument !== undefined) {
          if (argument !== "on" && argument !== "off")
            throw new Error('Use "sign-ups on" or "sign-ups off".');
          switchSignUps(db, now(), null, argument === "on");
        }
        const { enabled, accounts, maxAccounts } = readSignUps({ db, config });
        return print(
          `Sign-ups are ${enabled ? "on" : "off"}. ${accounts} of ${maxAccounts} accounts.`,
        );
      }
      case "audit":
        for (const row of db.prepare("SELECT * FROM audit ORDER BY id").all())
          print(
            [
              iso(row.at),
              row.action,
              `by ${row.actor_id ?? "operator"}`,
              row.subject_id,
            ].join("  "),
          );
        return;
      case "backup":
        await writeBackup(db, argument);
        return print(`Saved ${argument}.`);
      case "compare":
        if (!argument) throw new Error("Name the file that restore saved.");
        checkBackup(argument);
        return printLost(db, argument, print);
      case "check": {
        const result = quickCheck(db);
        const megabytes = (bytes: number) => Math.floor(bytes / 2 ** 20);
        print(
          `${megabytes(freeBytes(config.databasePath))} MB free, and ${megabytes(reusableBytes(db))} MB inside the database, left by what was deleted.`,
        );
        if (result !== "ok") throw new Error(`DAMAGED: ${result}`);
        return print("No damage found.");
      }
      case "after-snapshot":
        sealRestored(db, now());
        return print(
          "Done. Everyone has to sign in again. Open invites were revoked.",
        );
      case "allow-bootstrap":
        transaction(db, () => {
          if (db.prepare("SELECT 1 FROM accounts LIMIT 1").get())
            throw new Error("There are accounts. Use an invite or recovery.");
          db.exec("DELETE FROM meta WHERE key = 'bootstrapped'");
          audit(db, now(), null, "bootstrap_allowed", null);
        });
        return print("BOOTSTRAP_TOKEN works once more.");
      default:
        throw new Error(
          "Use one of: accounts, export, delete, recovery, remove-passkey, make-admin, sign-ups, audit, check, backup, restore, compare, after-snapshot, start-empty, allow-bootstrap.",
        );
    }
  } finally {
    db.close();
  }
}

const EXPLAIN: Record<string, string> = {
  last_admin:
    "This is the only admin. Make someone else one first, with make-admin.",
  last_passkey:
    "This is the account's only passkey. Make a recovery link first.",
};

if (import.meta.main) {
  process.umask(0o077);
  try {
    await run(process.argv.slice(2), readConfig(process.env), console.log);
  } catch (error) {
    console.error(
      error instanceof ApiError
        ? (EXPLAIN[error.code] ?? error.code)
        : (error as Error).message,
    );
    process.exitCode = 1;
  }
}
