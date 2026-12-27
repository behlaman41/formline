import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type WebAuthnCredential,
} from "@simplewebauthn/server";
import { randomUUID } from "node:crypto";
import type { Db } from "./db.ts";
import { ApiError } from "./http.ts";
import type { Services } from "./router.ts";
import { sha256 } from "./secrets.ts";

const CEREMONY_MS = 5 * 60_000;
export const MAX_PASSKEYS = 20;

/** ES256, EdDSA and RS256, which between them cover every passkey provider. */
const ALGORITHMS = [-7, -8, -257];

/** What a challenge was issued for. It cannot be spent on anything else. */
export type Purpose =
  | "sign_in"
  | "verify"
  | "sign_up"
  | "join"
  | "bootstrap"
  | "recover"
  | "add_passkey";

export interface Ceremony {
  purpose: Purpose;
  /** The invite, recovery or session that started it. */
  subjectId?: string | null;
  /** The name a new account will get. */
  displayName?: string | null;
  /** The WebAuthn user.id a new passkey is made for. */
  userHandle?: Uint8Array | null;
}

export interface NewPasskey {
  credential: WebAuthnCredential;
  backupEligible: boolean;
  backedUp: boolean;
}

function rpId({ config }: Services): string {
  return new URL(config.appOrigin).hostname;
}

function remember(
  { db, now }: Services,
  challenge: string,
  ceremony: Ceremony,
): void {
  db.prepare("DELETE FROM challenges WHERE expires_at <= ?").run(now());
  db.prepare(
    `INSERT INTO challenges (challenge_hash, purpose, subject_id,
       display_name, user_handle, expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    sha256(challenge),
    ceremony.purpose,
    ceremony.subjectId ?? null,
    ceremony.displayName ?? null,
    ceremony.userHandle ?? null,
    now() + CEREMONY_MS,
  );
}

/**
 * Finds the ceremony a browser's answer belongs to and spends its challenge,
 * whatever happens next. That makes a replay, a second try and a race all fail
 * here. Whether the authenticator really signed this challenge is checked
 * afterwards by the library.
 */
function spend(
  { db, now }: Services,
  response: unknown,
  purposes: Purpose[],
): { challenge: string; ceremony: Ceremony } {
  let challenge: unknown;
  try {
    const { clientDataJSON } = (
      response as { response: { clientDataJSON: string } }
    ).response;
    ({ challenge } = JSON.parse(
      Buffer.from(clientDataJSON, "base64url").toString(),
    ));
  } catch {
    // Handled below, like any other answer that makes no sense.
  }
  if (typeof challenge !== "string")
    throw new ApiError(400, "passkey_response_required");
  const row = db
    .prepare("DELETE FROM challenges WHERE challenge_hash = ? RETURNING *")
    .get(sha256(challenge));
  if (
    !row ||
    (row.expires_at as number) <= now() ||
    !purposes.includes(row.purpose as Purpose)
  )
    throw new ApiError(400, "challenge_expired");
  return {
    challenge,
    ceremony: {
      purpose: row.purpose as Purpose,
      subjectId: row.subject_id as string | null,
      displayName: row.display_name as string | null,
      userHandle: row.user_handle as Uint8Array | null,
    },
  };
}

function credentialsOf(db: Db, accountId: string) {
  return db
    .prepare(
      "SELECT credential_id, transports FROM passkeys WHERE account_id = ?",
    )
    .all(accountId)
    .map((row) => ({
      id: row.credential_id as string,
      transports: JSON.parse(row.transports as string) as string[],
    }));
}

/** The options for making a passkey. `accountId` is absent for a new account. */
export async function registrationOptions(
  services: Services,
  ceremony: Ceremony & { displayName: string; userHandle: Uint8Array },
  accountId?: string,
) {
  const options = await generateRegistrationOptions({
    rpName: "Formline",
    rpID: rpId(services),
    userID: new Uint8Array(ceremony.userHandle),
    // Password managers show one or the other, so both are the same.
    userName: ceremony.displayName,
    userDisplayName: ceremony.displayName,
    timeout: CEREMONY_MS,
    attestationType: "none",
    // Stops a device from adding a second passkey for the same account.
    excludeCredentials: accountId ? credentialsOf(services.db, accountId) : [],
    authenticatorSelection: {
      // Sign-in never asks for a name, so the passkey has to carry it.
      residentKey: "required",
      userVerification: "required",
    },
    supportedAlgorithmIDs: ALGORITHMS,
  });
  remember(services, options.challenge, ceremony);
  return options;
}

/** Checks a new passkey. It still has to be saved with `addPasskey`. */
export async function verifyRegistration(
  services: Services,
  response: unknown,
  purposes: Purpose[],
  subjectId?: string,
): Promise<{ ceremony: Ceremony; passkey: NewPasskey }> {
  const { challenge, ceremony } = spend(services, response, purposes);
  if (subjectId !== undefined && ceremony.subjectId !== subjectId)
    throw new ApiError(400, "challenge_expired");
  const result = await verifyRegistrationResponse({
    response: response as RegistrationResponseJSON,
    expectedChallenge: challenge,
    expectedOrigin: services.config.appOrigin,
    expectedRPID: rpId(services),
    requireUserVerification: true,
    supportedAlgorithmIDs: ALGORITHMS,
    // The library reports every rejection by throwing. Its messages quote the
    // challenge, so they are neither logged nor passed on.
  }).catch(() => null);
  if (!result?.verified) throw new ApiError(400, "passkey_rejected");
  const info = result.registrationInfo;
  return {
    ceremony,
    passkey: {
      credential: info.credential,
      backupEligible: info.credentialDeviceType === "multiDevice",
      backedUp: info.credentialBackedUp,
    },
  };
}

/** Saves a verified passkey. Call it inside a transaction. */
export function addPasskey(
  { db, now }: Services,
  accountId: string,
  { credential, backupEligible, backedUp }: NewPasskey,
  name: string,
): string {
  const { count } = db
    .prepare("SELECT count(*) AS count FROM passkeys WHERE account_id = ?")
    .get(accountId)!;
  if ((count as number) >= MAX_PASSKEYS)
    throw new ApiError(409, "too_many_passkeys");
  if (
    db
      .prepare("SELECT 1 FROM passkeys WHERE credential_id = ?")
      .get(credential.id)
  )
    throw new ApiError(409, "passkey_exists");
  const transports = Array.isArray(credential.transports)
    ? credential.transports
        .filter((item) => typeof item === "string" && item.length <= 32)
        .slice(0, 10)
    : [];
  const id = randomUUID();
  db.prepare(
    `INSERT INTO passkeys (id, account_id, credential_id, public_key, counter,
       transports, backup_eligible, backed_up, name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    accountId,
    credential.id,
    credential.publicKey,
    credential.counter,
    JSON.stringify(transports),
    Number(backupEligible),
    Number(backedUp),
    name,
    now(),
  );
  return id;
}

/**
 * The options for proving a passkey. Without an account, the browser offers
 * whichever passkeys it holds for this site.
 */
export async function assertionOptions(
  services: Services,
  ceremony: Ceremony,
  accountId?: string,
) {
  const options = await generateAuthenticationOptions({
    rpID: rpId(services),
    timeout: CEREMONY_MS,
    userVerification: "required",
    allowCredentials: accountId ? credentialsOf(services.db, accountId) : [],
  });
  remember(services, options.challenge, ceremony);
  return options;
}

/**
 * Checks an assertion and returns whose it is. With `expected`, it must come
 * from that session and account. Every way to fail looks the same outside.
 */
export async function verifyAssertion(
  services: Services,
  response: unknown,
  purpose: "sign_in" | "verify",
  address: string,
  expected?: { sessionId: string; accountId: string },
): Promise<string> {
  const { db, limits, now, config } = services;
  limits.check("badPasskeyByAddress", address);
  const reject = (accountId?: string) => {
    limits.count("badPasskeyByAddress", address);
    if (accountId) limits.count("badPasskeyByAccount", accountId);
    return new ApiError(401, "passkey_rejected");
  };

  const { challenge, ceremony } = spend(services, response, [purpose]);
  if (expected && ceremony.subjectId !== expected.sessionId)
    throw new ApiError(400, "challenge_expired");

  const answer = response as AuthenticationResponseJSON;
  const row =
    typeof answer.id === "string"
      ? db
          .prepare(
            `SELECT p.*, a.user_handle FROM passkeys p
             JOIN accounts a ON a.id = p.account_id WHERE p.credential_id = ?`,
          )
          .get(answer.id)
      : undefined;
  if (!row) throw reject();
  const accountId = row.account_id as string;
  limits.check("badPasskeyByAccount", accountId);
  if (expected && expected.accountId !== accountId) throw reject();
  // The user handle is what names the account when nobody typed one, so the
  // specification requires it to agree with the credential.
  const handle = answer.response.userHandle;
  if (
    handle
      ? handle !==
        Buffer.from(row.user_handle as Uint8Array).toString("base64url")
      : !expected
  )
    throw reject(accountId);

  const result = await verifyAuthenticationResponse({
    response: answer,
    expectedChallenge: challenge,
    expectedOrigin: config.appOrigin,
    expectedRPID: rpId(services),
    requireUserVerification: true,
    credential: {
      id: row.credential_id as string,
      publicKey: new Uint8Array(row.public_key as Uint8Array),
      // A counter that does not go up suggests a cloned security key. Synced
      // passkeys are copies by design: most always report 0, and the rest
      // cannot count reliably across devices. Only a key that cannot be copied
      // is held to its counter.
      counter: row.backup_eligible ? 0 : (row.counter as number),
    },
  }).catch(() => null);
  if (!result?.verified) throw reject(accountId);

  const { newCounter, credentialBackedUp } = result.authenticationInfo;
  const { changes } = db
    .prepare(
      `UPDATE passkeys SET counter = ?, backed_up = ?, last_used_at = ?
       WHERE id = ?`,
    )
    .run(newCounter, Number(credentialBackedUp), now(), row.id);
  // Removed while its signature was being checked.
  if (!changes) throw reject();
  return accountId;
}

/**
 * Removes a passkey, but never the only way into an account. Call it inside a
 * transaction.
 */
export function removePasskey(db: Db, accountId: string, id: string): void {
  const ids = db
    .prepare("SELECT id FROM passkeys WHERE account_id = ?")
    .all(accountId)
    .map((row) => row.id);
  if (!ids.includes(id)) throw new ApiError(404, "not_found");
  if (ids.length === 1) throw new ApiError(409, "last_passkey");
  db.prepare("DELETE FROM passkeys WHERE id = ?").run(id);
}
