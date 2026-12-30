import type { SyncApi } from "../sync/engine";
import {
  type Answer,
  readFetch,
  readSession,
  readUpload,
} from "../sync/answers";
import { uploadText } from "../sync/document";

const TIMEOUT = 30_000;
/** The server allows two minutes for a large upload on a poor connection. */
const LONG_TIMEOUT = 130_000;

interface Options {
  /** JSON text. */
  body?: string;
  /** Whose data or account this is about. */
  account?: string;
  headers?: Record<string, string>;
  timeout?: number;
  /** Carries on when the page is closed. For bodies below 64 kB. */
  keepalive?: boolean;
}

/** How long a page that says it is being left has to be gone. */
const LEAVING = 1_000;
let leaving = -Infinity;
if (typeof window !== "undefined")
  addEventListener("beforeunload", () => (leaving = performance.now()));
/**
 * Over at once, unless the page is on its way out. A question asked then gets
 * no answer, and WebKit reports it as an error. Someone may stay after all,
 * and then it is only asked a little later.
 */
const staying = async () => {
  const left = leaving + LEAVING - performance.now();
  if (left > 0) await new Promise((done) => setTimeout(done, left));
};

/** Never throws. No answer is status 0. */
export async function send(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  { body, account, headers, timeout = TIMEOUT, keepalive }: Options = {},
): Promise<Answer> {
  // A change is sent all the same: it may still arrive.
  if (method === "GET") await staying();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  try {
    const response = await fetch(path, {
      method,
      body,
      keepalive,
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal: abort.signal,
      headers: {
        ...(method !== "GET" && { "Content-Type": "application/json" }),
        ...(account && { "Formline-Account": account }),
        ...headers,
      },
    });
    const text = await response.text();
    const seconds = Number(response.headers.get("Retry-After") ?? NaN);
    return {
      status: response.status,
      body: parse(text),
      retryAfter: Number.isFinite(seconds) ? Math.max(0, seconds) : null,
      storeId: response.headers.get("Formline-Store"),
    };
  } catch {
    return { status: 0, body: null, retryAfter: null, storeId: null };
  } finally {
    clearTimeout(timer);
  }
}

function parse(text: string): Answer["body"] {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Answer["body"])
      : null;
  } catch {
    return null;
  }
}

const quoted = (revision: string) => `"${revision}"`;

export const syncApi: SyncApi = {
  session: async () => readSession(await send("GET", "/api/session")),

  fetch: async (account, base) =>
    readFetch(
      await send("GET", "/api/sync", {
        account,
        headers: base === null ? {} : { "If-None-Match": quoted(base) },
        timeout: LONG_TIMEOUT,
      }),
    ),

  upload: async (account, document, base, replaces) =>
    readUpload(
      await send("PUT", "/api/sync", {
        account,
        body: uploadText(document),
        headers:
          base === null
            ? { "If-None-Match": "*" }
            : {
                "If-Match": quoted(base),
                ...(replaces && { "Formline-Replaces": quoted(base) }),
              },
        timeout: LONG_TIMEOUT,
      }),
    ),
};

/** What someone without an account can do here. */
export type SignUps = "open" | "closed" | "full";

export interface Site {
  accounts: boolean;
  /** Null if the server cannot say, and then nobody can sign in either. */
  signUp: SignUps | null;
}

/**
 * Whether this site has accounts and takes new ones, or null if nobody
 * answered. It asks /healthz, because /api/session answers 401 to anyone who
 * is signed out, and browsers report that as an error on every launch.
 */
export async function askSite(): Promise<Site | null> {
  const { status, body } = await send("GET", "/healthz");
  if (status === 0 || status >= 500) return null;
  const accounts = body?.status === "ok" && Array.isArray(body.degraded);
  const signUp = (["open", "closed", "full"] as const).find(
    (state) => state === body?.signUp,
  );
  return { accounts, signUp: (accounts && signUp) || null };
}
