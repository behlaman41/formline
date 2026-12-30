import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Config } from "./config.ts";
import { storageProblem, transaction } from "./db.ts";
import { ApiError } from "./http.ts";
import type { Context, Reply, Services, SignedInContext } from "./router.ts";
import { randomToken, sha256 } from "./secrets.ts";

const DAY = 24 * 60 * 60_000;
/** Rolling. Chrome caps cookies at 400 days. */
const SESSION_MS = 365 * DAY;
/** Writing on every request would wear on the disk for no gain. */
const REFRESH_MS = DAY;
/**
 * Per account. Every browser and installed app is one, and so is each time
 * that someone's cookies were cleared, which leaves the old one behind for a
 * year. Beyond this, the one that was used longest ago is signed out. Its log
 * stays on the device.
 */
export const MAX_SESSIONS = 50;
/** How long a proof of a passkey counts. */
const FRESH_MS = 5 * 60_000;

/** A signed-in device, with the account it belongs to. */
export interface Session {
  id: string;
  accountId: string;
  displayName: string;
  isAdmin: boolean;
  deviceLabel: string;
  createdAt: number;
  expiresAt: number;
  verifiedAt: number | null;
}

/**
 * Browsers only accept a __Host- cookie that is Secure, has Path=/ and names
 * no Domain, so nothing on another host or over plain HTTP can plant one.
 */
function cookieName(config: Config): string {
  return config.insecureCookies
    ? "formline_session"
    : "__Host-formline_session";
}

function cookie(config: Config, token: string, maxAgeMs: number): string {
  return [
    `${cookieName(config)}=${token}`,
    "Path=/",
    `Max-Age=${maxAgeMs / 1000}`,
    "HttpOnly",
    ...(config.insecureCookies ? [] : ["Secure"]),
    "SameSite=Lax",
  ].join("; ");
}

function readToken(
  config: Config,
  request: IncomingMessage,
): string | undefined {
  const prefix = `${cookieName(config)}=`;
  return request.headers.cookie
    ?.split(";")
    .map((pair) => pair.trim())
    .find((pair) => pair.startsWith(prefix))
    ?.slice(prefix.length);
}

/**
 * The caller's session, or a 401. `cookie` is set when the session was
 * extended and the browser should be told.
 */
export function authenticate(
  { db, config, now }: Services,
  request: IncomingMessage,
): { session: Session; cookie?: string } {
  const token = readToken(config, request);
  const row =
    token &&
    db
      .prepare(
        `SELECT s.id, s.account_id, s.device_label, s.created_at,
           s.last_used_at, s.expires_at, s.verified_at,
           a.display_name, a.is_admin
         FROM sessions s JOIN accounts a ON a.id = s.account_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .get(sha256(token), now());
  if (!row) throw new ApiError(401, "signed_out");
  const session: Session = {
    id: row.id as string,
    accountId: row.account_id as string,
    displayName: row.display_name as string,
    isAdmin: row.is_admin === 1,
    deviceLabel: row.device_label as string,
    createdAt: row.created_at as number,
    expiresAt: row.expires_at as number,
    verifiedAt: row.verified_at as number | null,
  };
  if (now() - (row.last_used_at as number) < REFRESH_MS) return { session };

  const expiresAt = now() + SESSION_MS;
  try {
    transaction(db, () => {
      db.prepare(
        "UPDATE sessions SET last_used_at = ?, expires_at = ? WHERE id = ?",
      ).run(now(), expiresAt, session.id);
      db.prepare("UPDATE accounts SET last_seen_at = ? WHERE id = ?").run(
        now(),
        session.accountId,
      );
    });
  } catch (error) {
    // On a full disk people can still read their data. A later request will
    // extend the session.
    if (!storageProblem(error)) throw error;
    return { session };
  }
  session.expiresAt = expiresAt;
  return { session, cookie: cookie(config, token, SESSION_MS) };
}

/** When the last proof of a passkey in this session stops counting. */
export const verifiedUntil = ({ verifiedAt }: Session) =>
  verifiedAt === null ? null : isoTime(verifiedAt + FRESH_MS);

/**
 * Throws a 403 unless this session proved a passkey just now. A cookie alone
 * can be stolen, and must not be enough to take an account over for good.
 */
export function requireFresh({ now }: Services, { verifiedAt }: Session): void {
  if (verifiedAt === null || now() - verifiedAt > FRESH_MS)
    throw new ApiError(403, "verification_required");
}

/**
 * Signs this device in and returns the headers that say so. Call it inside
 * the transaction that earned the session, by using or making a passkey. That
 * counts as a fresh proof, so nobody is asked twice in a row.
 */
export function startSession(
  { db, config, now, request }: Context,
  accountId: string,
): { "Set-Cookie": string } {
  // Signing in again replaces this device's session instead of adding one.
  const previous = readToken(config, request);
  if (previous)
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(
      sha256(previous),
    );
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now());
  // By use and not by age, or the phone that is used every day would go first.
  db.prepare(
    `DELETE FROM sessions WHERE account_id = ? AND id NOT IN (
       SELECT id FROM sessions WHERE account_id = ?
       ORDER BY last_used_at DESC, created_at DESC, rowid DESC LIMIT ?)`,
  ).run(accountId, accountId, MAX_SESSIONS - 1);

  const token = randomToken(32);
  db.prepare(
    `INSERT INTO sessions (id, token_hash, account_id, device_label,
       created_at, last_used_at, expires_at, verified_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    sha256(token),
    accountId,
    deviceLabel(request.headers["user-agent"]),
    now(),
    now(),
    now() + SESSION_MS,
    now(),
  );
  db.prepare("UPDATE accounts SET last_seen_at = ? WHERE id = ?").run(
    now(),
    accountId,
  );
  return { "Set-Cookie": cookie(config, token, SESSION_MS) };
}

export function clearCookie(config: Config): { "Set-Cookie": string } {
  return { "Set-Cookie": cookie(config, "", 0) };
}

/** Works without a session too, so signing out twice is not an error. */
export function signOut({ db, config, request }: Context): Reply {
  const token = readToken(config, request);
  if (token)
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
  return { status: 204, headers: clearCookie(config) };
}

export function signOutEverywhere({
  db,
  config,
  session,
}: SignedInContext): Reply {
  db.prepare("DELETE FROM sessions WHERE account_id = ?").run(
    session.accountId,
  );
  return { status: 204, headers: clearCookie(config) };
}

export function listSessions({ db, now, session }: SignedInContext): Reply {
  const rows = db
    .prepare(
      `SELECT id, device_label, created_at, last_used_at FROM sessions
       WHERE account_id = ? AND expires_at > ?
       ORDER BY last_used_at DESC, created_at DESC LIMIT ?`,
    )
    .all(session.accountId, now(), MAX_SESSIONS);
  return {
    status: 200,
    body: {
      sessions: rows.map((row) => ({
        id: row.id,
        deviceLabel: row.device_label,
        createdAt: isoTime(row.created_at as number),
        lastUsedAt: isoTime(row.last_used_at as number),
        current: row.id === session.id,
      })),
    },
  };
}

export function revokeSession({
  db,
  config,
  session,
  params,
}: SignedInContext): Reply {
  const { changes } = db
    .prepare("DELETE FROM sessions WHERE id = ? AND account_id = ?")
    .run(params.id, session.accountId);
  if (!changes) throw new ApiError(404, "not_found");
  return {
    status: 204,
    headers: params.id === session.id ? clearCookie(config) : {},
  };
}

export function isoTime(ms: number): string {
  return new Date(ms).toISOString();
}

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(e|A|iOS)?\//, "Edge"],
  [/\bOPR\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\b(Firefox|FxiOS)\//, "Firefox"],
  [/\b(Chrome|CriOS)\//, "Chrome"],
  [/\bAppleWebKit\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bAndroid\b/, "Android"],
  [/\bCrOS\b/, "ChromeOS"],
  // An iPad asks for desktop pages by default and then looks like this too.
  [/\bMacintosh\b/, "Mac"],
  [/\bWindows\b/, "Windows"],
  [/\bLinux\b/, "Linux"],
];

/**
 * A name such as "Safari on iPhone". Only words from the lists above are ever
 * stored, not the header itself.
 */
export function deviceLabel(userAgent = ""): string {
  const find = (names: [RegExp, string][]) =>
    names.find(([pattern]) => pattern.test(userAgent))?.[1];
  const browser = find(BROWSERS);
  const system = find(SYSTEMS);
  return browser && system
    ? `${browser} on ${system}`
    : (browser ?? system ?? "Unknown device");
}
