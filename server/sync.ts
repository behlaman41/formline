import { promisify } from "node:util";
import { gzip } from "node:zlib";
import {
  type Db,
  reusableBytes,
  snapshot,
  storeId,
  transaction,
} from "./db.ts";
import { ApiError } from "./http.ts";
import { checkDocument } from "./json.ts";
import type { Reply, SignedInContext } from "./router.ts";
import { randomToken } from "./secrets.ts";
import { isoTime } from "./sessions.ts";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const KEEP_LATEST = 20;
const KEEP_HOURS = 24;
const KEEP_DAYS = 30;
/**
 * Versions that someone replaced knowingly, and how long after that. With the
 * newest 5 they fit in MAX_ACCOUNT_BYTES at 450 kB each, which is more than
 * five years of the heaviest training take.
 */
const KEEP_REPLACED = 20;
const KEEP_REPLACED_DAYS = 30;
/** Kept whatever their size. */
const KEEP_ALWAYS = 5;
/** Names of uploads kept per account. At 60 bytes each, years of normal use. */
const KEEP_LINEAGE = 5_000;
/**
 * One document, compressed. Training logs shrink to about a fifteenth, so only
 * something else gets here before it reaches MAX_SYNC_BYTES.
 */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
/**
 * Compressed bytes of all kept revisions of one account. Nothing passes it,
 * because KEEP_ALWAYS documents of MAX_DOCUMENT_BYTES fit. With the lineage it
 * comes to 12 MB, so the 50 accounts of MAX_ACCOUNTS leave 40% of a 1 GB
 * volume free. docs/ACCOUNTS.md has the sizes that this is based on.
 */
export const MAX_ACCOUNT_BYTES = 11 * 1024 * 1024;
/**
 * Uploads stop while there is less room than this, on the volume and in the
 * pages that deleted data left in the database. That leaves some for signing
 * in, deleting and the write-ahead log.
 */
export const MIN_FREE_BYTES = 64 * 1024 * 1024;
/** What of that has to be on the volume: the log is written there first. */
export const MIN_DISK_BYTES = 16 * 1024 * 1024;

/** Of a compressed document, read at once. Real ones have 1 to 4 of these. */
const PIECE_BYTES = 128 * 1024;

/** Names the version that this upload replaces without carrying on from it. */
export const REPLACES_HEADER = "Formline-Replaces";

const deflate = promisify(gzip);

/** Off the main thread, so a large upload does not hold up other requests. */
async function compress(body: Buffer): Promise<Buffer> {
  try {
    return await deflate(body, { maxOutputLength: MAX_DOCUMENT_BYTES });
  } catch (error) {
    if ((error as { code?: string }).code !== "ERR_BUFFER_TOO_LARGE")
      throw error;
    // Devices try again once their document is no larger than this.
    throw new ApiError(413, "body_too_large", {
      details: { maxBytes: body.length - 1 },
    });
  }
}

/** What pruning needs to know of a revision. */
interface Stored {
  seq: number;
  at: number;
  bytes: number;
  replacedAt?: number | null;
}

/** What one device needs to know about another's upload. */
export interface RevisionInfo {
  revision: string;
  updatedAt: string;
  deviceLabel: string;
}

function info(row: Record<string, unknown>): RevisionInfo {
  return {
    revision: row.revision as string,
    updatedAt: isoTime(row.created_at as number),
    deviceLabel: row.device_label as string,
  };
}

export function currentRevision(
  db: Db,
  accountId: string,
): RevisionInfo | null {
  const row = db
    .prepare(
      `SELECT revision, created_at, device_label FROM sync_revisions
       WHERE account_id = ? ORDER BY seq DESC LIMIT 1`,
    )
    .get(accountId);
  return row ? info(row) : null;
}

/** Whose data an answer is about, and which copy of the server's data. */
function origin(db: Db, accountId: string) {
  return { accountId, storeId: storeId(db) };
}

/**
 * What is stored of one revision, piece by piece. Each is only read once the
 * one before is on its way, and nothing is kept open in the database meanwhile.
 * If the revision goes before the end, the download breaks off, and the device
 * asks again.
 */
function* stored(
  db: Db,
  accountId: string,
  revision: string,
  bytes: number,
): Generator<Uint8Array> {
  const read = db.prepare(
    `SELECT substr(data, ?, ?) AS piece FROM sync_revisions
     WHERE account_id = ? AND revision = ?`,
  );
  for (let at = 0; at < bytes; at += PIECE_BYTES) {
    // SQLite counts from 1.
    const row = read.get(at + 1, PIECE_BYTES, accountId, revision);
    if (!row) throw new Error("The revision went while it was being sent.");
    yield row.piece as Uint8Array;
  }
}

function readDocument(
  db: Db,
  accountId: string,
  revision: string,
  extra: Record<string, unknown> = {},
): Reply {
  const row = db
    .prepare(
      `SELECT revision, created_at, device_label, format_version, size,
         length(data) AS bytes
       FROM sync_revisions WHERE account_id = ? AND revision = ?`,
    )
    .get(accountId, revision);
  if (!row) throw new ApiError(404, "not_found");
  const head = JSON.stringify({
    ...origin(db, accountId),
    ...info(row),
    formatVersion: row.format_version,
    ...extra,
  });
  return {
    status: 200,
    headers: { ETag: `"${revision}"` },
    // Spliced in as text, so the server never rewrites what a device sent.
    document: {
      before: `${head.slice(0, -1)},"data":`,
      gzip: stored(db, accountId, revision, row.bytes as number),
      size: row.size as number,
      after: "}",
    },
  };
}

/**
 * Whether the current document descends from what the device holds.
 *
 * "ancestor" is the only answer that lets a device replace unchanged data
 * without asking. After the server went back in time, the device's revision is
 * not in the lineage, however the clocks compare.
 */
function baseStatus(db: Db, accountId: string, known: string[] | undefined) {
  if (!known) return "none";
  const find = db.prepare(
    "SELECT 1 FROM sync_lineage WHERE account_id = ? AND revision = ?",
  );
  return known.every((tag) => find.get(accountId, tag.slice(1, -1)))
    ? "ancestor"
    : "unknown";
}

/**
 * Whether someone, since the device's version, replaced one without carrying
 * on from it. Then what the device has may be missing from the current one.
 */
function baseReplaced(db: Db, accountId: string, known: string[] | undefined) {
  if (!known) return false;
  const find = db.prepare(
    `SELECT 1 FROM sync_lineage base JOIN sync_lineage later
       ON later.account_id = base.account_id AND later.seq >= base.seq
     WHERE base.account_id = ? AND base.revision = ?
       AND later.replaced_at IS NOT NULL LIMIT 1`,
  );
  return known.some((tag) => find.get(accountId, tag.slice(1, -1)));
}

export function getSync({ db, request, session }: SignedInContext): Reply {
  const { accountId } = session;
  const known = request.headers["if-none-match"]
    ?.split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""));
  return snapshot(db, () => {
    const current = currentRevision(db, accountId);
    if (!current) return { status: 204 };
    const tag = `"${current.revision}"`;
    if (known?.includes(tag)) return { status: 304, headers: { ETag: tag } };
    return readDocument(db, accountId, current.revision, {
      baseStatus: baseStatus(db, accountId, known),
      baseReplaced: baseReplaced(db, accountId, known),
    });
  });
}

/**
 * The revision the device last saw, or null if it believes nothing is stored.
 * "If-Match: *" would mean "overwrite whatever is there", so it is refused.
 */
function readPrecondition({ request }: SignedInContext): string | null {
  const ifMatch = request.headers["if-match"];
  const ifNoneMatch = request.headers["if-none-match"];
  if (ifMatch === undefined && ifNoneMatch === undefined)
    throw new ApiError(428, "precondition_required");
  if (ifMatch === undefined && ifNoneMatch === "*") return null;
  const revision = /^"([\w.-]+)"$/.exec(ifMatch ?? "")?.[1];
  if (!revision || ifNoneMatch !== undefined)
    throw new ApiError(400, "invalid_precondition");
  return revision;
}

/** Whether the person decided to replace the expected version as a whole. */
function readReplaces(
  { request }: SignedInContext,
  expected: string | null,
): boolean {
  const replaces = request.headers[REPLACES_HEADER.toLowerCase()];
  if (replaces === undefined) return false;
  if (expected === null || replaces !== `"${expected}"`)
    throw new ApiError(400, "invalid_precondition");
  return true;
}

export async function putSync(context: SignedInContext): Promise<Reply> {
  const { db, now, session, body } = context;
  const { accountId } = session;
  const expected = readPrecondition(context);
  const replaces = readReplaces(context, expected);
  const disk = context.freeBytes();
  if (disk < MIN_DISK_BYTES || disk + reusableBytes(db) < MIN_FREE_BYTES)
    throw new ApiError(507, "storage_full");
  const { version } = checkDocument(body);
  const data = await compress(body);

  return transaction(db, () => {
    // Compressing let other requests run, and one may have ended this session.
    if (!db.prepare("SELECT 1 FROM sessions WHERE id = ?").get(session.id))
      throw new ApiError(401, "signed_out");
    const current = currentRevision(db, accountId);
    if ((current?.revision ?? null) !== expected)
      throw new ApiError(412, "revision_mismatch", {
        details: {
          ...origin(db, accountId),
          revision: current?.revision ?? null,
          updatedAt: current?.updatedAt ?? null,
          deviceLabel: current?.deviceLabel ?? null,
        },
      });

    const { seq } = db
      .prepare(
        `SELECT coalesce(max(seq), 0) + 1 AS seq FROM sync_revisions
         WHERE account_id = ?`,
      )
      .get(accountId) as { seq: number };
    // The random part matters after the database is restored from a backup.
    // Numbers alone would come round again, and a device holding the old "57"
    // would then match, and overwrite, a different 57.
    const revision = `${seq}.${randomToken(9)}`;
    const at = now();
    db.prepare(
      `INSERT INTO sync_revisions (account_id, seq, revision, data, size,
         format_version, device_label, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      accountId,
      seq,
      revision,
      data,
      body.length,
      version,
      session.deviceLabel,
      at,
    );
    db.prepare(
      "INSERT INTO sync_lineage (account_id, revision, seq) VALUES (?, ?, ?)",
    ).run(accountId, revision, seq);
    if (replaces)
      db.prepare(
        `UPDATE sync_lineage SET replaced_at = ?
         WHERE account_id = ? AND revision = ?`,
      ).run(at, accountId, expected);
    db.prepare(
      "DELETE FROM sync_lineage WHERE account_id = ? AND seq <= ?",
    ).run(accountId, seq - KEEP_LINEAGE);
    prune(db, accountId, at);
    return {
      status: 200,
      headers: { ETag: `"${revision}"` },
      body: { ...origin(db, accountId), revision, updatedAt: isoTime(at) },
    };
  });
}

/**
 * Which revisions to keep, best first: the newest 5, up to 20 that someone
 * replaced knowingly in the last 30 days, the last of each UTC day for 30 days,
 * the first and last of each hour for 24 hours, then the rest of the newest 20.
 *
 * What was replaced knowingly is the losing side of a conflict, or the log
 * before a backup was restored. It can be the only copy of a workout, and the
 * person was told that it stays.
 *
 * The first of each hour is there for a device that starts uploading rubbish:
 * what was stored before then stays, at most an hour old. When an account
 * passes `maxBytes`, revisions go from the end of this order.
 */
export function revisionsToKeep(
  /** Newest first. */
  rows: Stored[],
  now: number,
  maxBytes = MAX_ACCOUNT_BYTES,
): Set<number> {
  const lastOf = (unit: number, count: number) => {
    const seen = new Set<number>();
    return rows.filter(({ at }) => {
      const period = Math.floor(at / unit);
      if (at <= now - count * unit || seen.has(period)) return false;
      return seen.add(period);
    });
  };
  const firstOfHour = new Map(
    rows
      .filter(({ at }) => at > now - KEEP_HOURS * HOUR)
      .map((row) => [Math.floor(row.at / HOUR), row]),
  );
  const keep = new Set<number>();
  let bytes = 0;
  for (const row of [
    ...rows.slice(0, KEEP_ALWAYS),
    ...rows
      .filter(
        ({ replacedAt }) =>
          replacedAt && replacedAt >= now - KEEP_REPLACED_DAYS * DAY,
      )
      .slice(0, KEEP_REPLACED),
    ...lastOf(DAY, KEEP_DAYS),
    ...lastOf(HOUR, KEEP_HOURS),
    ...firstOfHour.values(),
    ...rows.slice(0, KEEP_LATEST),
  ]) {
    if (keep.has(row.seq)) continue;
    if (keep.size >= KEEP_ALWAYS && bytes + row.bytes > maxBytes) break;
    keep.add(row.seq);
    bytes += row.bytes;
  }
  return keep;
}

function prune(db: Db, accountId: string, at: number): void {
  const rows = db
    .prepare(
      `SELECT r.seq, r.created_at AS at, length(r.data) AS bytes,
         l.replaced_at AS replacedAt
       FROM sync_revisions r LEFT JOIN sync_lineage l
         ON l.account_id = r.account_id AND l.revision = r.revision
       WHERE r.account_id = ? ORDER BY r.seq DESC`,
    )
    .all(accountId) as unknown as Stored[];
  const keep = revisionsToKeep(rows, at);
  const remove = db.prepare(
    "DELETE FROM sync_revisions WHERE account_id = ? AND seq = ?",
  );
  for (const { seq } of rows) if (!keep.has(seq)) remove.run(accountId, seq);
}

export function listRevisions({ db, session }: SignedInContext): Reply {
  const { accountId } = session;
  return snapshot(db, () => {
    const rows = db
      .prepare(
        `SELECT revision, created_at, device_label, format_version, size
         FROM sync_revisions WHERE account_id = ? ORDER BY seq DESC`,
      )
      .all(accountId);
    return {
      status: 200,
      body: {
        ...origin(db, accountId),
        revisions: rows.map((row, i) => ({
          ...info(row),
          formatVersion: row.format_version,
          bytes: row.size,
          current: i === 0,
        })),
      },
    };
  });
}

export function getRevision({ db, session, params }: SignedInContext): Reply {
  return snapshot(db, () =>
    readDocument(db, session.accountId, params.revision),
  );
}
