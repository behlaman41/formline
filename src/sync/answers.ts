import type { Account, Base, Remote } from "./link";

/** An HTTP answer, before anyone decided what it means. */
export interface Answer {
  /** 0 if none came: no connection, a timeout, or a redirect. */
  status: number;
  /** The parsed JSON object, or null if the body was not one. */
  body: Record<string, unknown> | null;
  retryAfter: number | null;
  storeId: string | null;
}

/** Why a request did not do what it was for. */
export type Failure =
  /** Whether it arrived is unknown. The server may be asleep. */
  | { kind: "unreachable" }
  /** The server answered that it cannot at the moment. */
  | { kind: "failing" }
  | { kind: "wait"; seconds: number }
  | { kind: "signedOut" }
  /** Someone else is signed in than the one the request named. */
  | { kind: "mismatch" }
  /** A server without accounts. */
  | { kind: "absent" }
  /** A mistake in this app. Trying again would not help. */
  | { kind: "broken" };

const DEFAULT_WAIT = 60;

export interface SecurityEvent {
  type: string;
  at: string;
  by: string;
  passkeyName: string | null;
}

export interface SessionInfo {
  storeId: string;
  account: Account;
  session: {
    id: string;
    deviceLabel: string;
    createdAt: string;
    expiresAt: string;
    verifiedUntil: string | null;
  };
  passkeyCount: number;
  lastSync: { revision: string; updatedAt: string; deviceLabel: string } | null;
  security: SecurityEvent[];
}

export type SessionAnswer = { kind: "session"; info: SessionInfo } | Failure;

export type FetchAnswer =
  | { kind: "same"; storeId: string }
  | { kind: "nothing"; storeId: string }
  | {
      kind: "document";
      accountId: string;
      remote: Remote;
      baseStatus: string;
      /** Since the base, someone replaced a version without combining it. */
      baseReplaced: boolean;
    }
  | Failure;

export type UploadAnswer =
  | { kind: "stored"; accountId: string; base: Base }
  | { kind: "conflict" }
  | { kind: "too_large"; maxBytes: number }
  | Failure;

export function readFailure({ status, body, retryAfter }: Answer): Failure {
  const error = body?.error;
  // A proxy, a login page of a hotel or a server that is waking up. Whatever
  // it says, it is not this server saying it.
  if (typeof error !== "string") return { kind: "unreachable" };
  if (status === 401 && error === "signed_out") return { kind: "signedOut" };
  if (status === 409 && error === "account_mismatch")
    return { kind: "mismatch" };
  if (status === 429 || status === 503)
    return { kind: "wait", seconds: retryAfter ?? DEFAULT_WAIT };
  if (status >= 500) return { kind: "failing" };
  return { kind: "broken" };
}

const text = (value: unknown): value is string => typeof value === "string";

export function readSession(answer: Answer): SessionAnswer {
  const { status, body } = answer;
  if (status === 200 && body?.account)
    return { kind: "session", info: body as unknown as SessionInfo };
  if (status === 404 || (status > 0 && status < 500 && !body))
    return { kind: "absent" };
  return readFailure(answer);
}

export function readFetch(answer: Answer): FetchAnswer {
  const { status, body, storeId } = answer;
  // Without this header it is not an answer of this endpoint.
  if (status === 304 && storeId) return { kind: "same", storeId };
  if (status === 204 && storeId) return { kind: "nothing", storeId };
  if (
    status === 200 &&
    text(body?.accountId) &&
    text(body.storeId) &&
    text(body.revision) &&
    text(body.updatedAt)
  )
    return {
      kind: "document",
      accountId: body.accountId,
      baseStatus: String(body.baseStatus),
      baseReplaced: body.baseReplaced === true,
      remote: {
        storeId: body.storeId,
        revision: body.revision,
        updatedAt: body.updatedAt,
        deviceLabel: String(body.deviceLabel),
        data: body.data,
      },
    };
  return readFailure(answer);
}

export function readUpload(answer: Answer): UploadAnswer {
  const { status, body } = answer;
  if (
    status === 200 &&
    text(body?.accountId) &&
    text(body.storeId) &&
    text(body.revision) &&
    text(body.updatedAt)
  )
    return {
      kind: "stored",
      accountId: body.accountId,
      base: {
        storeId: body.storeId,
        revision: body.revision,
        updatedAt: body.updatedAt,
      },
    };
  if (status === 412 && body?.error === "revision_mismatch")
    return { kind: "conflict" };
  if (status === 413 && body?.error === "body_too_large")
    return { kind: "too_large", maxBytes: Number(body.maxBytes) || 0 };
  return readFailure(answer);
}
