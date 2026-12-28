import { randomBytes } from "node:crypto";
import {
  createAccount,
  readName,
  requireFreeName,
  SIGNED_UP,
} from "./accounts.ts";
import type { Config } from "./config.ts";
import { audit, type Db, readMeta, transaction } from "./db.ts";
import { ApiError } from "./http.ts";
import type { Context, Reply, Services, SignedInContext } from "./router.ts";
import { registrationOptions, verifyRegistration } from "./webauthn.ts";

const DAY = 24 * 60 * 60_000;
/** Accounts that strangers can make in any 24 hours, all together. */
export const SIGN_UPS_PER_DAY = 10;

type Refusal = "no_admin_yet" | "sign_up_closed" | "sign_up_full";

/**
 * The switch. A row is only written once somebody uses it, so it is on without
 * one. Read every time, because the operator can change it too.
 */
const isEnabled = (db: Db) => readMeta(db, "sign_ups") !== "off";

const countAccounts = (db: Db) =>
  db.prepare("SELECT count(*) AS count FROM accounts").get()!.count as number;

/** Why nobody can make an account without a code now, if that is so. */
function refusal(db: Db, { maxAccounts }: Config): Refusal | undefined {
  // The first account is the admin's, and only the bootstrap token makes it.
  if (!db.prepare("SELECT 1 FROM accounts WHERE is_admin = 1").get())
    return "no_admin_yet";
  if (!isEnabled(db)) return "sign_up_closed";
  if (countAccounts(db) >= maxAccounts) return "sign_up_full";
}

/** What /healthz tells everyone. */
export function signUpState(
  db: Db,
  config: Config,
): "open" | "closed" | "full" {
  const why = refusal(db, config);
  if (!why) return "open";
  return why === "sign_up_full" ? "full" : "closed";
}

/** Throws unless a stranger at this address can have an account now. */
function requireOpen({ db, config, limits, now, address }: Context): void {
  const why = refusal(db, config);
  if (why) throw new ApiError(403, why);
  limits.check("signedUp", address);
  // Counted from the log, so neither a restart, which happens whenever the
  // machine has slept, nor deleting accounts makes room for more.
  const row = db
    .prepare(
      `SELECT at FROM audit WHERE action = ? AND at > ?
       ORDER BY at DESC LIMIT 1 OFFSET ?`,
    )
    .get(SIGNED_UP, now() - DAY, SIGN_UPS_PER_DAY - 1);
  if (row)
    throw new ApiError(429, "sign_up_limit", {
      headers: {
        "Retry-After": String(
          Math.ceil(((row.at as number) + DAY - now()) / 1000),
        ),
      },
    });
}

export async function signUpOptions(context: Context): Promise<Reply> {
  const { limits, address } = context;
  const displayName = readName(context.json().displayName);
  requireOpen(context);
  limits.use("signUp", address);
  // Also bounds how many unfinished ones there can be.
  limits.use("signUpAll", "");
  // After those limits, as it tells whether someone has that name.
  requireFreeName(context.db, displayName);
  const options = await registrationOptions(context, {
    purpose: "sign_up",
    displayName,
    userHandle: randomBytes(32),
  });
  return { status: 200, body: { options } };
}

export async function signUp(context: Context): Promise<Reply> {
  const { db, limits, address } = context;
  const { ceremony, passkey } = await verifyRegistration(
    context,
    context.json().response,
    ["sign_up"],
  );
  return transaction(db, () => {
    // Again, as others may have been faster, or an admin closed it meanwhile.
    requireOpen(context);
    const reply = createAccount(context, ceremony, passkey, {
      action: SIGNED_UP,
    });
    limits.count("signedUp", address);
    return reply;
  });
}

// ---------------------------------------------------------------------------
// The switch, for admins and the operator
// ---------------------------------------------------------------------------

type Settings = Pick<Services, "db" | "config">;

export function readSignUps({ db, config }: Settings) {
  return {
    enabled: isEnabled(db),
    accounts: countAccounts(db),
    maxAccounts: config.maxAccounts,
  };
}

/** `actorId` is null for the operator's command line. */
export function switchSignUps(
  db: Db,
  now: number,
  actorId: string | null,
  enabled: boolean,
): void {
  transaction(db, () => {
    if (isEnabled(db) === enabled) return;
    const value = enabled ? "on" : "off";
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('sign_ups', ?)",
    ).run(value);
    audit(db, now, actorId, `sign_ups_${value}`, null);
  });
}

export function getSignUps(context: SignedInContext): Reply {
  return { status: 200, body: readSignUps(context) };
}

export function putSignUps(context: SignedInContext): Reply {
  const { db, now, session } = context;
  const { enabled } = context.json();
  if (typeof enabled !== "boolean") throw new ApiError(400, "invalid_setting");
  switchSignUps(db, now(), session.accountId, enabled);
  return { status: 200, body: readSignUps(context) };
}
