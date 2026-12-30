import { randomBytes, randomUUID } from "node:crypto";
import {
  claimJoinCode,
  claimRecovery,
  createRecovery,
  findJoinCode,
  findRecovery,
  guardCode,
  inviterOf,
} from "./codes.ts";
import {
  audit,
  checkpoint,
  type Db,
  snapshot,
  storeId,
  transaction,
} from "./db.ts";
import { ApiError } from "./http.ts";
import type { Context, Reply, SignedInContext } from "./router.ts";
import {
  clearCookie,
  deviceLabel,
  isoTime,
  startSession,
  verifiedUntil,
} from "./sessions.ts";
import { currentRevision } from "./sync.ts";
import {
  addPasskey,
  assertionOptions,
  type Ceremony,
  type NewPasskey,
  registrationOptions,
  removePasskey,
  verifyAssertion,
  verifyRegistration,
} from "./webauthn.ts";

const MAX_NAME = 60;
/** Names sign-ups in the audit log, where their number per day is counted. */
export const SIGNED_UP = "account_signed_up";
/** How far back, and how many, of the events in `security`. */
const EVENT_DAYS = 90;
const MAX_EVENTS = 50;
const DAY = 24 * 60 * 60_000;
/** Added to one account in any 24 hours: as many as it can have. */
const PASSKEYS_PER_DAY = 20;

/** What shows nothing, breaks the line or turns the text around. */
const UNSEEN =
  /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u;
/** The unseen characters that hold an emoji together, where they do that. */
const IN_EMOJI =
  /(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}]\uFE0F?)\u200D(?=\p{Extended_Pictographic})|(?<=\p{Extended_Pictographic})\uFE0F|(?<=[\d#*])\uFE0F(?=\u20E3)/gu;

/**
 * A name a person typed. An admin tells people apart by it before making a
 * recovery link, so two that look the same must not differ in something that
 * nobody can see.
 */
export function readName(value: unknown): string {
  const name =
    typeof value === "string"
      ? value
          .trim()
          .replace(/\p{Zs}+/gu, " ")
          .normalize("NFC")
      : "";
  if (
    !/[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ||
    [...name].length > MAX_NAME ||
    UNSEEN.test(name.replace(IN_EMOJI, ""))
  )
    throw new ApiError(400, "invalid_name");
  return name;
}

/**
 * The same for names that only differ in spaces, capitals, Unicode form or how
 * an emoji is drawn.
 */
const sameName = (name: string) =>
  name
    .replace(/[\uFE00-\uFE0F]/g, "")
    .normalize("NFKC")
    .toUpperCase()
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\p{Zs}+/gu, " ")
    .trim();

/**
 * Throws if someone else has this name, because an admin would then have to
 * guess whom a recovery link is for. Accounts that shared a name before this
 * rule keep it, and `accountId` can respell its own.
 */
export function requireFreeName(db: Db, name: string, accountId = ""): void {
  const key = sameName(name);
  const names = db.prepare("SELECT id, display_name FROM accounts").all();
  const own = names.find(({ id }) => id === accountId);
  if (own && sameName(own.display_name as string) === key) return;
  if (names.some((row) => sameName(row.display_name as string) === key))
    throw new ApiError(409, "name_taken");
}

function readAccount(db: Db, id: string) {
  const row = db
    .prepare(
      "SELECT id, display_name, is_admin, created_at FROM accounts WHERE id = ?",
    )
    .get(id)!;
  return {
    id: row.id,
    displayName: row.display_name,
    isAdmin: row.is_admin === 1,
    createdAt: isoTime(row.created_at as number),
  };
}

function ownDevice({ request }: Context): string {
  return deviceLabel(request.headers["user-agent"]);
}

// ---------------------------------------------------------------------------
// Joining, signing in and recovering
// ---------------------------------------------------------------------------

/**
 * Saves a new account with its first passkey and signs this device in. Call it
 * inside a transaction that has checked that it may exist. The name is checked
 * here, as someone may have been faster since the options were made.
 */
export function createAccount(
  context: Context,
  { userHandle, displayName }: Ceremony,
  passkey: NewPasskey,
  { isAdmin = false, action = "account_created" } = {},
): Reply & { accountId: string } {
  const { db, now } = context;
  requireFreeName(db, displayName!);
  const id = randomUUID();
  db.prepare(
    `INSERT INTO accounts (id, user_handle, display_name, is_admin,
       created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, userHandle!, displayName!, Number(isAdmin), now(), now());
  addPasskey(context, id, passkey, ownDevice(context));
  audit(db, now(), id, action, id);
  const headers = startSession(context, id);
  return {
    accountId: id,
    status: 201,
    headers,
    body: { account: readAccount(db, id) },
  };
}

/**
 * What an opened link says before anyone types a name: who sent it, or that it
 * does not work. A wrong code counts like one that is tried.
 */
export function openInvite(context: Context): Reply {
  const { db, address } = context;
  const { subjectId } = guardCode(
    context,
    address,
    context.json().code,
    (valid) => findJoinCode(context, valid),
  );
  return {
    status: 200,
    // The first account is nobody's guest.
    body: { invitedBy: subjectId && inviterOf(db, subjectId) },
  };
}

export async function joinOptions(context: Context): Promise<Reply> {
  const { code, displayName } = context.json();
  const name = readName(displayName);
  const found = guardCode(context, context.address, code, (valid) =>
    findJoinCode(context, valid),
  );
  // Only now, so that names cannot be guessed at without a code.
  requireFreeName(context.db, name);
  const options = await registrationOptions(context, {
    ...found,
    displayName: name,
    userHandle: randomBytes(32),
  });
  return { status: 200, body: { options } };
}

export async function join(context: Context): Promise<Reply> {
  const { ceremony, passkey } = await verifyRegistration(
    context,
    context.json().response,
    ["join", "bootstrap"],
  );
  const purpose = ceremony.purpose as "join" | "bootstrap";
  return transaction(context.db, () =>
    claimJoinCode(context, purpose, ceremony.subjectId!, () =>
      createAccount(context, ceremony, passkey, {
        isAdmin: purpose === "bootstrap",
      }),
    ),
  );
}

export async function signInOptions(context: Context): Promise<Reply> {
  const options = await assertionOptions(context, { purpose: "sign_in" });
  return { status: 200, body: { options } };
}

export async function signIn(context: Context): Promise<Reply> {
  const { db, address } = context;
  const id = await verifyAssertion(
    context,
    context.json().response,
    "sign_in",
    address,
  );
  return transaction(db, () => {
    const headers = startSession(context, id);
    return { status: 200, headers, body: { account: readAccount(db, id) } };
  });
}

export async function recoverOptions(context: Context): Promise<Reply> {
  const { code } = context.json();
  const recovery = guardCode(context, context.address, code, (valid) =>
    findRecovery(context, valid),
  );
  const options = await registrationOptions(
    context,
    { purpose: "recover", subjectId: recovery.id, ...recovery },
    recovery.accountId,
  );
  return { status: 200, body: { options } };
}

export async function recover(context: Context): Promise<Reply> {
  const { db, now } = context;
  const { ceremony, passkey } = await verifyRegistration(
    context,
    context.json().response,
    ["recover"],
  );
  return transaction(db, () => {
    const id = claimRecovery(context, ceremony.subjectId!);
    const added = addPasskey(context, id, passkey, ownDevice(context));
    audit(db, now(), id, "passkey_added", added);
    const headers = startSession(context, id);
    return { status: 200, headers, body: { account: readAccount(db, id) } };
  });
}

// ---------------------------------------------------------------------------
// The signed-in account
// ---------------------------------------------------------------------------

const EVENTS: Record<string, string> = {
  recovery_created: "recovery_link_created",
  recovery_used: "recovery_link_used",
  passkey_added: "passkey_added",
  passkey_removed: "passkey_removed",
  // The operator's command names the account, as there is no actor to.
  passkey_removed_by_operator: "passkey_removed",
  admin_granted: "admin_granted",
};

/** What happened to the ways into an account, newest first, for its owner. */
function securityEvents(db: Db, accountId: string, now: number) {
  return db
    .prepare(
      `SELECT a.at, a.action, a.actor_id, p.name FROM audit a
       LEFT JOIN passkeys p ON p.id = a.subject_id
       WHERE a.at > :since AND (
         (a.subject_id = :id AND a.action IN ('recovery_created',
           'recovery_used', 'passkey_removed_by_operator', 'admin_granted'))
         OR (a.actor_id = :id AND a.action IN ('passkey_added',
           'passkey_removed')))
       ORDER BY a.id DESC LIMIT ${MAX_EVENTS}`,
    )
    .all({ id: accountId, since: now - EVENT_DAYS * DAY })
    .map((row) => ({
      type: EVENTS[row.action as string],
      at: isoTime(row.at as number),
      by:
        row.actor_id === null
          ? "operator"
          : row.actor_id === accountId
            ? "account"
            : "admin",
      passkeyName: row.name,
    }));
}

export function whoAmI({ db, now, session }: SignedInContext): Reply {
  const { count } = db
    .prepare("SELECT count(*) AS count FROM passkeys WHERE account_id = ?")
    .get(session.accountId)!;
  const { storeId: store, lastSync } = snapshot(db, () => ({
    storeId: storeId(db),
    lastSync: currentRevision(db, session.accountId),
  }));
  return {
    status: 200,
    body: {
      storeId: store,
      account: readAccount(db, session.accountId),
      session: {
        id: session.id,
        deviceLabel: session.deviceLabel,
        createdAt: isoTime(session.createdAt),
        expiresAt: isoTime(session.expiresAt),
        verifiedUntil: verifiedUntil(session),
      },
      passkeyCount: count,
      lastSync,
      security: securityEvents(db, session.accountId, now()),
    },
  };
}

/** Starts the passkey check that sensitive requests ask for. */
export async function verifyOptions(context: SignedInContext): Promise<Reply> {
  const { session } = context;
  const options = await assertionOptions(
    context,
    { purpose: "verify", subjectId: session.id },
    session.accountId,
  );
  return { status: 200, body: { options } };
}

export async function verify(context: SignedInContext): Promise<Reply> {
  const { db, now, address, session } = context;
  await verifyAssertion(context, context.json().response, "verify", address, {
    sessionId: session.id,
    accountId: session.accountId,
  });
  const verifiedAt = now();
  db.prepare("UPDATE sessions SET verified_at = ? WHERE id = ?").run(
    verifiedAt,
    session.id,
  );
  return {
    status: 200,
    body: { verifiedUntil: verifiedUntil({ ...session, verifiedAt }) },
  };
}

export function renameAccount(context: SignedInContext): Reply {
  const { db, limits, session } = context;
  const name = readName(context.json().displayName);
  // It tells whether someone has that name.
  limits.use("rename", session.accountId);
  transaction(db, () => {
    requireFreeName(db, name, session.accountId);
    db.prepare("UPDATE accounts SET display_name = ? WHERE id = ?").run(
      name,
      session.accountId,
    );
  });
  return {
    status: 200,
    body: { account: readAccount(db, session.accountId) },
  };
}

/**
 * Passkeys, sessions, recoveries and synced data all go with the account. The
 * last admin has to stay while there is anyone else, because nobody could then
 * invite people or make recovery links.
 */
export function deleteAccount(
  db: Db,
  now: number,
  actorId: string | null,
  accountId: string,
): boolean {
  const deleted = transaction(db, () => {
    const removed = db
      .prepare("DELETE FROM accounts WHERE id = ? RETURNING is_admin")
      .get(accountId);
    if (!removed) return false;
    const left = db
      .prepare(
        "SELECT count(*) AS people, sum(is_admin) AS admins FROM accounts",
      )
      .get()!;
    if (removed.is_admin && left.people && !left.admins)
      throw new ApiError(409, "last_admin");
    audit(db, now, actorId, "account_deleted", accountId);
    return true;
  });
  // Names and data would otherwise stay readable in the write-ahead log.
  if (deleted) checkpoint(db);
  return deleted;
}

export function deleteOwnAccount(context: SignedInContext): Reply {
  const { db, now, config, session } = context;
  deleteAccount(db, now(), session.accountId, session.accountId);
  return { status: 204, headers: clearCookie(config) };
}

// ---------------------------------------------------------------------------
// Passkeys
// ---------------------------------------------------------------------------

function readPasskeys(db: Db, accountId: string) {
  return db
    .prepare(
      `SELECT id, name, created_at, last_used_at, backed_up FROM passkeys
       WHERE account_id = ? ORDER BY created_at, id`,
    )
    .all(accountId)
    .map((row) => ({
      id: row.id,
      name: row.name,
      createdAt: isoTime(row.created_at as number),
      lastUsedAt:
        row.last_used_at === null ? null : isoTime(row.last_used_at as number),
      backedUp: row.backed_up === 1,
    }));
}

function readPasskey(db: Db, accountId: string, id: string) {
  return readPasskeys(db, accountId).find((passkey) => passkey.id === id);
}

export function listPasskeys({ db, session }: SignedInContext): Reply {
  return {
    status: 200,
    body: { passkeys: readPasskeys(db, session.accountId) },
  };
}

export async function newPasskeyOptions(
  context: SignedInContext,
): Promise<Reply> {
  const { db, session } = context;
  requirePasskeysLeft(context);
  const { user_handle } = db
    .prepare("SELECT user_handle FROM accounts WHERE id = ?")
    .get(session.accountId)!;
  const options = await registrationOptions(
    context,
    {
      purpose: "add_passkey",
      subjectId: session.id,
      displayName: session.displayName,
      userHandle: user_handle as Uint8Array,
    },
    session.accountId,
  );
  return { status: 200, body: { options } };
}

export async function newPasskey(context: SignedInContext): Promise<Reply> {
  const { db, now, session } = context;
  const { response, name } = context.json();
  const label = name === undefined ? ownDevice(context) : readName(name);
  const { passkey } = await verifyRegistration(
    context,
    response,
    ["add_passkey"],
    session.id,
  );
  return transaction(db, () => {
    // Signing out everywhere must also stop a passkey that is being added.
    if (!db.prepare("SELECT 1 FROM sessions WHERE id = ?").get(session.id))
      throw new ApiError(401, "signed_out");
    requirePasskeysLeft(context);
    const id = addPasskey(context, session.accountId, passkey, label);
    audit(db, now(), session.accountId, "passkey_added", id);
    return {
      status: 201,
      body: { passkey: readPasskey(db, session.accountId, id) },
    };
  });
}

/**
 * Counted in the audit log, so that a restart does not reset it. Without this,
 * adding and removing one over and over could soon push everything else out of
 * what the log keeps.
 */
function requirePasskeysLeft({ db, now, session }: SignedInContext): void {
  const row = db
    .prepare(
      `SELECT at FROM audit
       WHERE actor_id = ? AND action = 'passkey_added' AND at > ?
       ORDER BY at DESC LIMIT 1 OFFSET ?`,
    )
    .get(session.accountId, now() - DAY, PASSKEYS_PER_DAY - 1);
  if (row)
    throw new ApiError(429, "rate_limited", {
      headers: {
        "Retry-After": String(
          Math.ceil(((row.at as number) + DAY - now()) / 1000),
        ),
      },
    });
}

export function renamePasskey(context: SignedInContext): Reply {
  const { db, session, params } = context;
  const name = readName(context.json().name);
  const { changes } = db
    .prepare("UPDATE passkeys SET name = ? WHERE id = ? AND account_id = ?")
    .run(name, params.id, session.accountId);
  if (!changes) throw new ApiError(404, "not_found");
  return {
    status: 200,
    body: { passkey: readPasskey(db, session.accountId, params.id) },
  };
}

export function deletePasskey(context: SignedInContext): Reply {
  const { db, now, session, params } = context;
  transaction(db, () => {
    removePasskey(db, session.accountId, params.id);
    audit(db, now(), session.accountId, "passkey_removed", params.id);
  });
  return { status: 204 };
}

// ---------------------------------------------------------------------------
// For admins. Nothing here reads anyone's training data.
// ---------------------------------------------------------------------------

export function listAccounts({ db }: SignedInContext): Reply {
  const rows = db
    .prepare(
      `SELECT id, display_name, is_admin, created_at, last_seen_at,
         CASE
           WHEN EXISTS (SELECT 1 FROM audit
             WHERE subject_id = accounts.id AND action = '${SIGNED_UP}')
             THEN 'sign_up'
           WHEN EXISTS (SELECT 1 FROM invites WHERE used_by = accounts.id)
             THEN 'invite'
         END AS joined_by
       FROM accounts ORDER BY created_at, id`,
    )
    .all();
  return {
    status: 200,
    body: {
      accounts: rows.map((row) => ({
        id: row.id,
        displayName: row.display_name,
        isAdmin: row.is_admin === 1,
        // Null for the first account, and if the invite went with its maker.
        joinedBy: row.joined_by,
        createdAt: isoTime(row.created_at as number),
        lastSeenAt: isoTime(row.last_seen_at as number),
      })),
    },
  };
}

export function recoverAccount(context: SignedInContext): Reply {
  const { limits, params, session } = context;
  limits.use("recovery", params.id);
  return {
    status: 201,
    body: createRecovery(context, params.id, session.accountId),
  };
}
