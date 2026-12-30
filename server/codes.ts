import { randomUUID } from "node:crypto";
import {
  audit,
  type Db,
  markBootstrapped,
  readMeta,
  transaction,
} from "./db.ts";
import { ApiError } from "./http.ts";
import type { Reply, Services, SignedInContext } from "./router.ts";
import { randomToken, sameSecret, sha256 } from "./secrets.ts";
import { isoTime } from "./sessions.ts";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const INVITE_DAYS = 14;
const MAX_INVITE_DAYS = 30;
const RECOVERY_MS = 24 * HOUR;
/** 160 bits, which is 27 characters in a link. */
const CODE_BYTES = 20;

/** One answer for a wrong, used, revoked or expired code. */
function invalid(): ApiError {
  return new ApiError(404, "code_invalid");
}

/** Counts against whoever tried a bad code, and stops them after a few. */
export function guardCode<T>(
  { limits }: Services,
  address: string,
  code: unknown,
  find: (code: string) => T | undefined,
): T {
  limits.check("badCode", address);
  const found =
    typeof code === "string" && /^[\w-]{20,200}$/.test(code)
      ? find(code)
      : undefined;
  if (!found) {
    limits.count("badCode", address);
    throw invalid();
  }
  limits.use("code", sha256(code as string).toString("base64url"));
  return found;
}

// ---------------------------------------------------------------------------
// Invites and the first account
// ---------------------------------------------------------------------------

/**
 * Whether the bootstrap token still works. Once any account has existed it
 * never does again, not even after every account was deleted.
 */
export function canBootstrap({
  db,
  config,
}: Pick<Services, "db" | "config">): boolean {
  return !!config.bootstrapToken && !readMeta(db, "bootstrapped");
}

/** What a join code starts, or undefined if it is not valid now. */
export function findJoinCode(
  services: Services,
  code: string,
): { purpose: "join" | "bootstrap"; subjectId: string | null } | undefined {
  const { db, config, now } = services;
  if (canBootstrap(services) && sameSecret(code, config.bootstrapToken!))
    return { purpose: "bootstrap", subjectId: null };
  const invite = db
    .prepare(
      `SELECT id FROM invites WHERE code_hash = ? AND used_at IS NULL
         AND revoked_at IS NULL AND expires_at > ?`,
    )
    .get(sha256(code), now());
  return invite && { purpose: "join", subjectId: invite.id as string };
}

/**
 * Uses the code up for a new account, inside that account's transaction. Of
 * two people racing on one code, the second to get here is turned away.
 */
export function claimJoinCode<T extends { accountId: string }>(
  services: Services,
  purpose: "join" | "bootstrap",
  inviteId: string | null,
  createAccount: () => T,
): T {
  const { db, now } = services;
  if (purpose === "bootstrap") {
    if (!canBootstrap(services)) throw invalid();
    markBootstrapped(db);
    return createAccount();
  }
  const { changes } = db
    .prepare(
      `UPDATE invites SET used_at = ? WHERE id = ? AND used_at IS NULL
         AND revoked_at IS NULL AND expires_at > ?`,
    )
    .run(now(), inviteId, now());
  if (!changes) throw invalid();
  const created = createAccount();
  db.prepare("UPDATE invites SET used_by = ? WHERE id = ?").run(
    created.accountId,
    inviteId,
  );
  return created;
}

/** Whose invite it is, for whoever holds its code. */
export function inviterOf(db: Db, inviteId: string): string {
  return db
    .prepare(
      `SELECT a.display_name FROM invites i
       JOIN accounts a ON a.id = i.created_by WHERE i.id = ?`,
    )
    .get(inviteId)!.display_name as string;
}

export function createInvite(context: SignedInContext): Reply {
  const { db, now, session, config } = context;
  const { expiresInDays = INVITE_DAYS } = context.json();
  if (
    !Number.isInteger(expiresInDays) ||
    (expiresInDays as number) < 1 ||
    (expiresInDays as number) > MAX_INVITE_DAYS
  )
    throw new ApiError(400, "invalid_expiry");
  const id = randomUUID();
  const code = randomToken(CODE_BYTES);
  const expiresAt = now() + (expiresInDays as number) * DAY;
  transaction(db, () => {
    db.prepare(
      `INSERT INTO invites (id, code_hash, created_by, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, sha256(code), session.accountId, now(), expiresAt);
    audit(db, now(), session.accountId, "invite_created", id);
  });
  return {
    status: 201,
    body: {
      id,
      expiresAt: isoTime(expiresAt),
      link: `${config.appOrigin}/#/join/${code}`,
    },
  };
}

export function listInvites({ db, now }: SignedInContext): Reply {
  const rows = db
    .prepare(
      `SELECT i.*, a.display_name AS used_by_name
       FROM invites i LEFT JOIN accounts a ON a.id = i.used_by
       ORDER BY i.created_at DESC, i.id`,
    )
    .all();
  return {
    status: 200,
    body: {
      invites: rows.map((row) => ({
        id: row.id,
        status: row.used_at
          ? "used"
          : row.revoked_at
            ? "revoked"
            : (row.expires_at as number) <= now()
              ? "expired"
              : "open",
        createdAt: isoTime(row.created_at as number),
        expiresAt: isoTime(row.expires_at as number),
        // Null as well once that account has been deleted.
        usedBy: row.used_by
          ? { id: row.used_by, displayName: row.used_by_name }
          : null,
      })),
    },
  };
}

export function revokeInvite({
  db,
  now,
  session,
  params,
}: SignedInContext): Reply {
  transaction(db, () => {
    const invite = db
      .prepare("SELECT used_at, revoked_at FROM invites WHERE id = ?")
      .get(params.id);
    if (!invite) throw new ApiError(404, "not_found");
    if (invite.used_at) throw new ApiError(409, "invite_used");
    if (invite.revoked_at) return;
    db.prepare("UPDATE invites SET revoked_at = ? WHERE id = ?").run(
      now(),
      params.id,
    );
    audit(db, now(), session.accountId, "invite_revoked", params.id);
  });
  return { status: 204 };
}

// ---------------------------------------------------------------------------
// Recovery
// ---------------------------------------------------------------------------

/**
 * Makes a link that lets an account's owner add a passkey. A new link replaces
 * any earlier one. `actorId` is null for the operator's command line.
 */
export function createRecovery(
  { db, now, config }: Pick<Services, "db" | "now" | "config">,
  accountId: string,
  actorId: string | null,
): { link: string; expiresAt: string } {
  const code = randomToken(CODE_BYTES);
  const expiresAt = now() + RECOVERY_MS;
  transaction(db, () => {
    if (!db.prepare("SELECT 1 FROM accounts WHERE id = ?").get(accountId))
      throw new ApiError(404, "not_found");
    db.prepare(
      "DELETE FROM recoveries WHERE account_id = ? AND used_at IS NULL",
    ).run(accountId);
    db.prepare(
      `INSERT INTO recoveries (id, code_hash, account_id, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(randomUUID(), sha256(code), accountId, now(), expiresAt);
    audit(db, now(), actorId, "recovery_created", accountId);
  });
  return {
    link: `${config.appOrigin}/#/recover/${code}`,
    expiresAt: isoTime(expiresAt),
  };
}

export interface Recovery {
  id: string;
  accountId: string;
  displayName: string;
  userHandle: Uint8Array;
}

export function findRecovery(
  { db, now }: Services,
  code: string,
): Recovery | undefined {
  const row = db
    .prepare(
      `SELECT r.id, r.account_id, a.display_name, a.user_handle
       FROM recoveries r JOIN accounts a ON a.id = r.account_id
       WHERE r.code_hash = ? AND r.used_at IS NULL AND r.expires_at > ?`,
    )
    .get(sha256(code), now());
  return (
    row && {
      id: row.id as string,
      accountId: row.account_id as string,
      displayName: row.display_name as string,
      userHandle: row.user_handle as Uint8Array,
    }
  );
}

/** Uses a recovery up and returns its account. Call it in a transaction. */
export function claimRecovery({ db, now }: Services, id: string): string {
  const row = db
    .prepare(
      `UPDATE recoveries SET used_at = ?
       WHERE id = ? AND used_at IS NULL AND expires_at > ?
       RETURNING account_id`,
    )
    .get(now(), id, now());
  if (!row) throw invalid();
  const accountId = row.account_id as string;
  audit(db, now(), accountId, "recovery_used", accountId);
  return accountId;
}
