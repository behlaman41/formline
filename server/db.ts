import {
  existsSync,
  mkdirSync,
  statfsSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Db = DatabaseSync;

/**
 * Forward-only. Each entry takes the schema from its index to the next number,
 * which SQLite keeps in user_version. Never edit an entry that has been
 * deployed: add another one.
 *
 * Times are milliseconds since 1970. Tokens and codes are only ever stored as
 * SHA-256 hashes.
 */
const MIGRATIONS = [
  `
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    -- The WebAuthn user.id. Random, so an authenticator learns nothing.
    user_handle BLOB NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
    -- Unused until there is a mail provider for sign-in codes.
    email TEXT UNIQUE COLLATE NOCASE,
    email_verified_at INTEGER,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE passkeys (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL UNIQUE,
    public_key BLOB NOT NULL,
    counter INTEGER NOT NULL,
    transports TEXT NOT NULL,
    backup_eligible INTEGER NOT NULL CHECK (backup_eligible IN (0, 1)),
    backed_up INTEGER NOT NULL CHECK (backed_up IN (0, 1)),
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  ) STRICT;
  CREATE INDEX passkeys_by_account ON passkeys (account_id);

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    token_hash BLOB NOT NULL UNIQUE,
    account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    device_label TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    -- When this session last used or made a passkey.
    verified_at INTEGER
  ) STRICT;
  CREATE INDEX sessions_by_account ON sessions (account_id);

  CREATE TABLE invites (
    id TEXT PRIMARY KEY,
    code_hash BLOB NOT NULL UNIQUE,
    created_by TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    used_by TEXT REFERENCES accounts (id) ON DELETE SET NULL,
    revoked_at INTEGER
  ) STRICT;
  CREATE INDEX invites_by_creator ON invites (created_by);
  CREATE INDEX invites_by_user ON invites (used_by);

  CREATE TABLE recoveries (
    id TEXT PRIMARY KEY,
    code_hash BLOB NOT NULL UNIQUE,
    account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
  ) STRICT;
  CREATE INDEX recoveries_by_account ON recoveries (account_id);

  -- Kept in the database, not in memory, because the machine may stop or be
  -- replaced while someone is looking at a passkey prompt.
  CREATE TABLE challenges (
    challenge_hash BLOB PRIMARY KEY,
    purpose TEXT NOT NULL,
    -- The invite, recovery or session that started the ceremony.
    subject_id TEXT,
    display_name TEXT,
    user_handle BLOB,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX challenges_by_expiry ON challenges (expires_at);

  CREATE TABLE sync_revisions (
    account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    revision TEXT NOT NULL,
    -- The document exactly as it was sent, compressed with gzip.
    data BLOB NOT NULL,
    size INTEGER NOT NULL,
    format_version INTEGER,
    device_label TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, seq),
    UNIQUE (account_id, revision)
  ) STRICT;

  -- No foreign keys: entries outlive the accounts they mention.
  CREATE TABLE audit (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    -- Null when the operator acted from the command line.
    actor_id TEXT,
    action TEXT NOT NULL,
    subject_id TEXT
  ) STRICT;
  `,
  `
  -- store_id: names this copy of the data. A restore changes it, which tells
  -- devices that the server may have gone back in time.
  -- bootstrapped: present once an account has ever existed.
  CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  INSERT INTO meta VALUES ('store_id', lower(hex(randomblob(16))));
  INSERT INTO meta SELECT 'bootstrapped', '1'
    WHERE EXISTS (SELECT 1 FROM accounts)
      OR EXISTS (SELECT 1 FROM audit WHERE action = 'account_created');

  -- The name of every upload, kept long after its document is pruned. Uploads
  -- of one account form a single line, because each names the one before it.
  -- So a revision that is in here is an ancestor of the current one, and any
  -- other is something this database has never seen.
  CREATE TABLE sync_lineage (
    account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    revision TEXT NOT NULL,
    seq INTEGER NOT NULL,
    PRIMARY KEY (account_id, revision)
  ) STRICT, WITHOUT ROWID;
  INSERT INTO sync_lineage SELECT account_id, revision, seq FROM sync_revisions;

  CREATE INDEX audit_by_subject ON audit (subject_id);
  CREATE INDEX audit_by_actor ON audit (actor_id);
  `,
  `
  -- When someone decided to replace this version by one that was not made from
  -- it. Null for ordinary uploads, which carry on from the one before.
  ALTER TABLE sync_lineage ADD COLUMN replaced_at INTEGER;
  `,
  `
  -- A browser that gets notifications. It goes with its session, so signing
  -- out, here or from another device, also ends them.
  CREATE TABLE push_devices (
    session_id TEXT PRIMARY KEY REFERENCES sessions (id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    rest INTEGER NOT NULL CHECK (rest IN (0, 1)),
    reminder INTEGER NOT NULL CHECK (reminder IN (0, 1)),
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX push_devices_by_account ON push_devices (account_id);

  -- What to send and when, as the app worked it out.
  CREATE TABLE push_items (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    -- Null for what goes to every device that wants reminders.
    session_id TEXT REFERENCES push_devices (session_id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    due_at INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    -- The screen that a tap leads to, such as #/workout.
    open TEXT NOT NULL
  ) STRICT;
  CREATE INDEX push_items_by_account ON push_items (account_id);
  CREATE INDEX push_items_by_session ON push_items (session_id);

  -- Minutes after midnight, wherever the person is. The same on all devices.
  CREATE TABLE push_settings (
    account_id TEXT PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
    reminder_minute INTEGER NOT NULL
  ) STRICT;
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Runs `work` in one write transaction. `work` must not be async. */
export function transaction<T>(db: Db, work: () => T): T {
  // IMMEDIATE takes the write lock first, so what is read cannot go stale
  // before it is written.
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    // A few errors, such as a full disk, have already rolled back.
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

/** Runs several reads against one state of the database. */
export function snapshot<T>(db: Db, work: () => T): T {
  db.exec("BEGIN");
  try {
    return work();
  } finally {
    if (db.isTransaction) db.exec("COMMIT");
  }
}

function schemaVersion(db: Db): number {
  return db.prepare("PRAGMA user_version").get()!.user_version as number;
}

function migrate(db: Db): void {
  // Writes nothing when there is nothing to do. That does not mean a server
  // with a full disk can serve accounts: the write-ahead log needs room before
  // the first read. Then opening fails, and main.ts serves the app without a
  // database, with 503 for everything under /api.
  if (schemaVersion(db) === SCHEMA_VERSION) return;
  transaction(db, () => {
    const from = schemaVersion(db);
    if (from > SCHEMA_VERSION)
      throw new Error(
        `The database has schema version ${from}, but this build only knows ${SCHEMA_VERSION}. Deploy a newer build.`,
      );
    for (const sql of MIGRATIONS.slice(from)) db.exec(sql);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

/** The database existed before, and is gone. */
export class LostDatabaseError extends Error {}

/** Says on the volume that a database was made there once. */
export const markerPath = (path: string) => `${path}.created`;

export const isMissing = (path: string) =>
  !statSync(path, { throwIfNoEntry: false })?.size;

export interface OpenOptions {
  /** Creates the folder. Never in production. */
  createDir?: boolean;
  /** Refuses to replace a lost database with an empty one. */
  guard?: boolean;
  /** How long to wait for another process's lock. It blocks every request. */
  busyMs?: number;
  log?: (line: string) => void;
}

/** Opens the database and brings its schema up to date. */
export function openDatabase(
  path: string,
  {
    createDir = false,
    guard = false,
    busyMs = 1_000,
    log = () => {},
  }: OpenOptions = {},
): Db {
  const inMemory = path === ":memory:";
  if (!inMemory) {
    const dir = dirname(path);
    if (createDir) mkdirSync(dir, { recursive: true });
    // Creating it would put everyone's data on a disk that is thrown away
    // with the machine, and look fine until the next deploy.
    if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory())
      throw new Error(
        `The database folder ${dir} does not exist. In production this means the volume is not mounted. See docs/DEPLOY.md.`,
      );
  }
  const missing = !inMemory && isMissing(path);
  if (guard && missing && existsSync(markerPath(path)))
    throw new LostDatabaseError(
      `There was a database at ${path}, and it is gone or empty. Nothing was created in its place. Restore a backup, or run "ops.ts start-empty". See docs/DEPLOY.md.`,
    );
  // Nobody is served yet, so opening may wait longer than a request may.
  const db = new DatabaseSync(path, {
    enableForeignKeyConstraints: true,
    timeout: 5_000,
  });
  try {
    db.exec("PRAGMA journal_mode = WAL");
    // NORMAL could lose a write that a device was already told is safe.
    db.exec("PRAGMA synchronous = FULL");
    // Deleted data is overwritten rather than left in free pages.
    db.exec("PRAGMA secure_delete = ON");
    migrate(db);
    db.exec(`PRAGMA busy_timeout = ${busyMs}`);
  } catch (error) {
    db.close();
    throw error;
  }
  if (missing)
    log(
      `*** CREATED A NEW, EMPTY DATABASE at ${path}. Expected only on the very first start. ***`,
    );
  if (guard && !existsSync(markerPath(path)))
    try {
      writeFileSync(
        markerPath(path),
        "Formline made its database here. While this file exists, the server will not replace a lost database with an empty one.\n",
      );
    } catch (error) {
      log(`Could not write ${markerPath(path)}: ${(error as Error).message}`);
    }
  return db;
}

/** What went wrong with the disk or the file, if that is what `error` is. */
export function storageProblem(
  error: unknown,
): "busy" | "full" | "unavailable" | undefined {
  const { code, errcode } = (error ?? {}) as {
    code?: string;
    errcode?: number;
  };
  if (code !== "ERR_SQLITE_ERROR" || errcode === undefined) return;
  switch (errcode & 0xff) {
    case 5: // BUSY
    case 6: // LOCKED
      return "busy";
    case 13: // FULL
      return "full";
    case 8: // READONLY
    case 10: // IOERR
    case 11: // CORRUPT
    case 14: // CANTOPEN
    case 26: // NOTADB
      return "unavailable";
  }
}

/** Bytes this process may still write next to the database. */
export function freeBytes(path: string): number {
  if (path === ":memory:") return Infinity;
  try {
    const { bavail, bsize } = statfsSync(dirname(path));
    return bavail * bsize;
  } catch {
    // Not knowing is no reason to refuse. A full disk still fails the write.
    return Infinity;
  }
}

/**
 * Bytes inside the file that deleted rows have left. SQLite fills them before
 * the file grows, and never gives them back to the disk.
 */
export function reusableBytes(db: Db): number {
  const read = (name: string) =>
    Number(db.prepare(`PRAGMA ${name}`).get()![name]);
  return read("freelist_count") * read("page_size");
}

/** "ok", or the first thing wrong with the file. Reads all of it. */
export function quickCheck(db: Db): string {
  return Object.values(db.prepare("PRAGMA quick_check(1)").get()!)[0] as string;
}

/**
 * Empties the write-ahead log, where earlier versions of deleted rows stay
 * readable. While someone is reading it does nothing; housekeeping tries again.
 */
export function checkpoint(db: Db): void {
  try {
    db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
  } catch (error) {
    if (!storageProblem(error)) throw error;
  }
}

/** Removes what has expired. Run it every few minutes. */
export function housekeep(db: Db, now: number): void {
  db.prepare("DELETE FROM challenges WHERE expires_at <= ?").run(now);
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  // Also those of accounts that are gone, which nothing else would remove.
  db.prepare(`DELETE FROM audit WHERE ${PASSKEY_EVENTS} AND at < ?`).run(
    now - KEEP_PASSKEY_EVENTS_MS,
  );
  checkpoint(db);
}

export function readMeta(db: Db, key: string): string | undefined {
  return db.prepare("SELECT value FROM meta WHERE key = ?").get(key)?.value as
    string | undefined;
}

/** Read every time, because a restore changes it under a running server. */
export const storeId = (db: Db) => readMeta(db, "store_id")!;

/** Remembers for good that the first account has been made. */
export function markBootstrapped(db: Db): void {
  db.exec("INSERT OR IGNORE INTO meta VALUES ('bootstrapped', '1')");
}

/**
 * Makes an older copy of the data safe to serve. It would otherwise bring back
 * devices that were signed out and codes that were used or withdrawn, and
 * devices could not tell that the server went back in time.
 */
export function sealRestored(db: Db, now: number): void {
  transaction(db, () => {
    db.exec("DELETE FROM sessions");
    db.exec("DELETE FROM recoveries");
    db.exec("DELETE FROM challenges");
    db.prepare(
      "UPDATE invites SET revoked_at = ? WHERE used_at IS NULL AND revoked_at IS NULL",
    ).run(now);
    db.exec(
      "UPDATE meta SET value = lower(hex(randomblob(16))) WHERE key = 'store_id'",
    );
    markBootstrapped(db);
    audit(db, now, null, "database_restored", null);
  });
}

/**
 * What anyone can do again and again, so only these have to be bounded. All
 * the rest is kept for good: signing up is limited to a few a day, and the
 * other entries take an admin, the operator or a link from one of them.
 */
const PASSKEY_EVENTS = "action IN ('passkey_added', 'passkey_removed')";
/**
 * Per account. With at most 20 passkeys added a day, pushing out the trace of
 * something takes more than 12 days, while the owner sees the newest 50.
 */
export const MAX_PASSKEY_EVENTS = 500;
const KEEP_PASSKEY_EVENTS_MS = 365 * 24 * 60 * 60_000;

export function audit(
  db: Db,
  at: number,
  actorId: string | null,
  action: string,
  subjectId: string | null,
): void {
  db.prepare(
    "INSERT INTO audit (at, actor_id, action, subject_id) VALUES (?, ?, ?, ?)",
  ).run(at, actorId, action, subjectId);
  if (actorId && action.startsWith("passkey_"))
    db.prepare(
      `DELETE FROM audit WHERE actor_id = ? AND ${PASSKEY_EVENTS} AND id <= (
         SELECT id FROM audit WHERE actor_id = ? AND ${PASSKEY_EVENTS}
         ORDER BY id DESC LIMIT 1 OFFSET ?)`,
    ).run(actorId, actorId, MAX_PASSKEY_EVENTS);
}
