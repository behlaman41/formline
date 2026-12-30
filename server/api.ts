import {
  deleteOwnAccount,
  deletePasskey,
  join,
  joinOptions,
  listAccounts,
  listPasskeys,
  newPasskey,
  newPasskeyOptions,
  openInvite,
  recover,
  recoverAccount,
  recoverOptions,
  renameAccount,
  renamePasskey,
  signIn,
  signInOptions,
  verify,
  verifyOptions,
  whoAmI,
} from "./accounts.ts";
import { createInvite, listInvites, revokeInvite } from "./codes.ts";
import type { Handler } from "./http.ts";
import {
  deleteDevice,
  getPush,
  putDevice,
  putItems,
  stayAwake,
  tick,
} from "./push.ts";
import { account, admin, anyone, serveApi, type Services } from "./router.ts";
import { getSignUps, putSignUps, signUp, signUpOptions } from "./sign-ups.ts";
import {
  listSessions,
  revokeSession,
  signOut,
  signOutEverywhere,
} from "./sessions.ts";
import { getRevision, getSync, listRevisions, putSync } from "./sync.ts";

/** Every request that starts or finishes a passkey ceremony. */
const ceremony = { limit: "ceremony" } as const;
/**
 * What a stolen cookie must not be enough for: anything that would keep, widen
 * or destroy access to an account.
 */
const fresh = { fresh: true } as const;

/** Every endpoint and who may use it. docs/ACCOUNTS.md is the contract. */
export function createApi(
  services: Services,
  log: (line: string) => void,
): Handler {
  const { maxSyncBytes } = services.config;
  return serveApi(
    [
      anyone("POST", "/api/sign-up/options", signUpOptions, ceremony),
      anyone("POST", "/api/sign-up", signUp, ceremony),
      anyone("POST", "/api/join/invite", openInvite, ceremony),
      anyone("POST", "/api/join/options", joinOptions, ceremony),
      anyone("POST", "/api/join", join, ceremony),
      anyone("POST", "/api/sign-in/options", signInOptions, ceremony),
      anyone("POST", "/api/sign-in", signIn, ceremony),
      anyone("POST", "/api/recover/options", recoverOptions, ceremony),
      anyone("POST", "/api/recover", recover, ceremony),

      account("GET", "/api/session", whoAmI),
      anyone("DELETE", "/api/session", signOut),
      account("POST", "/api/session/verify/options", verifyOptions, ceremony),
      account("POST", "/api/session/verify", verify, ceremony),
      account("GET", "/api/sessions", listSessions),
      account("DELETE", "/api/sessions", signOutEverywhere),
      account("DELETE", "/api/sessions/:id", revokeSession),

      account("PATCH", "/api/account", renameAccount),
      account("DELETE", "/api/account", deleteOwnAccount, fresh),
      account("GET", "/api/passkeys", listPasskeys),
      account("POST", "/api/passkeys/options", newPasskeyOptions, {
        ...ceremony,
        ...fresh,
      }),
      account("POST", "/api/passkeys", newPasskey, { ...ceremony, ...fresh }),
      account("PATCH", "/api/passkeys/:id", renamePasskey),
      account("DELETE", "/api/passkeys/:id", deletePasskey, fresh),

      account("GET", "/api/sync", getSync, { sync: "read" }),
      account("PUT", "/api/sync", putSync, {
        sync: "write",
        maxBytes: maxSyncBytes,
      }),
      account("GET", "/api/sync/revisions", listRevisions, { sync: "read" }),
      account("GET", "/api/sync/revisions/:revision", getRevision, {
        sync: "read",
      }),

      account("GET", "/api/push", getPush),
      account("PUT", "/api/push/device", putDevice),
      account("DELETE", "/api/push/device", deleteDevice),
      account("PUT", "/api/push/items/:kind", putItems),
      // Each of these two asks for a token of its own instead of a session.
      anyone("GET", "/api/push/tick", tick),
      anyone("GET", "/api/push/awake", stayAwake),

      admin("GET", "/api/invites", listInvites),
      admin("POST", "/api/invites", createInvite, fresh),
      admin("DELETE", "/api/invites/:id", revokeInvite),
      admin("GET", "/api/sign-up/settings", getSignUps),
      admin("PUT", "/api/sign-up/settings", putSignUps, fresh),
      admin("GET", "/api/accounts", listAccounts),
      admin("POST", "/api/accounts/:id/recovery", recoverAccount, fresh),
    ],
    services,
    log,
  );
}
