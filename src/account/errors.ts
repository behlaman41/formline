import type { Answer } from "../sync/answers";

/** `message` is written to be shown. `code` is the server's, or our own. */
export class AccountError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AccountError";
  }
}

const MESSAGES: Record<string, string> = {
  signed_out: "You’ve been signed out. Sign in again to carry on.",
  account_mismatch:
    "Someone else signed in in this browser, so nothing was changed.",
  admin_only: "Only the person who runs this Formline can do that.",
  code_invalid:
    "This link doesn’t work. It may have expired, been used or been replaced. Ask for a new one.",
  invalid_name: "Use a name of 1 to 60 characters, on one line.",
  challenge_expired: "That took too long. Try again.",
  passkey_rejected: "That passkey wasn’t accepted. Try again, or use another.",
  passkey_exists: "This device already has a passkey for your account.",
  too_many_passkeys: "An account can have 20 passkeys. Remove one first.",
  last_passkey: "This is your only passkey. Add another before you remove it.",
  last_admin:
    "You’re the only admin, and other people have accounts. Someone else has to be made an admin first.",
  invite_used: "Someone has already used this invite.",
  not_found: "That isn’t there any more.",
  storage_full: "The server is out of space. Nothing was changed.",
  storage_unavailable:
    "Accounts aren’t available at the moment. Your training on this device is fine.",
};

/** Says what a refusal means, or that nobody answered. */
export function errorFrom({ status, body, retryAfter }: Answer): AccountError {
  const code = typeof body?.error === "string" ? body.error : "unreachable";
  if (code === "unreachable")
    return new AccountError(
      code,
      "The server didn’t answer. Check your connection and try again.",
    );
  if (status === 429) {
    const minutes = Math.ceil((retryAfter ?? 60) / 60);
    return new AccountError(
      code,
      `Too many tries. Wait ${minutes === 1 ? "a minute" : `${minutes} minutes`} and try again.`,
    );
  }
  return new AccountError(
    code,
    MESSAGES[code] ?? "That didn’t work, and nothing was changed. Try again.",
  );
}
