import type {
  IncomingMessage,
  OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import type { Config } from "./config.ts";
import { type Db, storageProblem, storeId } from "./db.ts";
import {
  ApiError,
  clientAddress,
  type Handler,
  parseObject,
  pathOf,
  readBody,
  send,
} from "./http.ts";
import { type Limits, type Rule, Transfers } from "./limits.ts";
import { tidyUp } from "./memory.ts";
import type { Push } from "./push.ts";
import { authenticate, requireFresh, type Session } from "./sessions.ts";

/** What every API module needs. */
export interface Services {
  config: Config;
  db: Db;
  limits: Limits;
  now: () => number;
  /** Room left on the volume. */
  freeBytes: () => number;
  /** How long one upload or download of training data may take. */
  transferMs: number;
  /** Null if this site has no key for notifications. */
  push: Push | null;
}

export interface Reply {
  status: number;
  /** Sent as JSON. */
  body?: unknown;
  /**
   * Sent instead of `body`: JSON text with a large, compressed piece in the
   * middle. It is unpacked while it is sent, so it never fills the memory.
   */
  document?: { before: string; gzip: Uint8Array; size: number; after: string };
  headers?: OutgoingHttpHeaders;
}

export interface Context extends Services {
  request: IncomingMessage;
  params: Record<string, string>;
  /** Throws a 400 unless the body is a JSON object. */
  json: () => Record<string, unknown>;
  body: Buffer;
  /** For rate limits. */
  address: string;
}

export interface SignedInContext extends Context {
  session: Session;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Handle<C> = (context: C) => Reply | Promise<Reply>;

interface RouteOptions {
  /** Counted per address before the body is read. */
  limit?: Rule;
  /** Asks for a passkey used in this session within the last five minutes. */
  fresh?: boolean;
  /**
   * Reads or writes training data, so the request must say whose. Two people
   * can share a browser, and a tab left open by one of them would otherwise
   * use the cookie of the other.
   */
  sync?: "read" | "write";
  maxBytes?: number;
}

interface Route extends RouteOptions {
  method: Method;
  parts: string[];
  access: "anyone" | "account" | "admin";
  maxBytes: number;
  handle: Handle<SignedInContext>;
}

/** Several times what the largest passkey response needs. */
const SMALL_BODY = 16 * 1024;
/** Strangers who send slowly would otherwise use up the connections. */
const SMALL_BODY_MS = 15_000;
/** Large documents held in memory at once, in each direction. */
const MAX_UPLOADS = 2;
const MAX_DOWNLOADS = 3;
/** Names the account a request is meant for, and in answers the one it was. */
export const ACCOUNT_HEADER = "Formline-Account";
export const STORE_HEADER = "Formline-Store";

/**
 * Who may call a route is part of its declaration, so a route cannot be added
 * without deciding. `anyone` handlers do not get a session to rely on.
 */
export function anyone(
  method: Method,
  path: string,
  handle: Handle<Context>,
  options?: Pick<RouteOptions, "limit">,
): Route {
  return define("anyone", method, path, handle, options);
}
export function account(
  method: Method,
  path: string,
  handle: Handle<SignedInContext>,
  options?: RouteOptions,
): Route {
  return define("account", method, path, handle, options);
}
export function admin(
  method: Method,
  path: string,
  handle: Handle<SignedInContext>,
  options?: RouteOptions,
): Route {
  return define("admin", method, path, handle, options);
}

function define(
  access: Route["access"],
  method: Method,
  path: string,
  handle: Handle<SignedInContext>,
  options?: RouteOptions,
): Route {
  return {
    maxBytes: SMALL_BODY,
    ...options,
    access,
    method,
    parts: path.split("/"),
    handle,
  };
}

/** The values of the `:name` parts, or undefined if the path differs. */
function match(
  parts: string[],
  path: string[],
): Record<string, string> | undefined {
  if (parts.length !== path.length) return;
  const params: Record<string, string> = {};
  for (const [i, part] of parts.entries()) {
    if (part.startsWith(":") && path[i]) params[part.slice(1)] = path[i];
    else if (part !== path[i]) return;
  }
  return params;
}

/**
 * Other sites can make a browser send requests here with its cookie. They
 * cannot forge Origin, and cannot send this content type without a CORS
 * preflight, which is never answered. SameSite=Lax is a third barrier.
 */
function requireOwnOrigin(request: IncomingMessage, appOrigin: string): void {
  if (request.headers.origin !== appOrigin)
    throw new ApiError(403, "origin_not_allowed");
  const type = request.headers["content-type"]?.split(";")[0].trim();
  if (type?.toLowerCase() !== "application/json")
    throw new ApiError(415, "json_required");
}

/** A clear answer for a disk or lock problem, or undefined for a bug. */
function storageError(error: unknown): ApiError | undefined {
  const retry = (seconds: string) => ({ headers: { "Retry-After": seconds } });
  switch (storageProblem(error)) {
    case "busy":
      return new ApiError(503, "busy", retry("5"));
    case "full":
      return new ApiError(507, "storage_full");
    case "unavailable":
      return new ApiError(503, "storage_unavailable", retry("60"));
  }
}

async function sendDocument(
  response: ServerResponse,
  status: number,
  { before, gzip, size, after }: NonNullable<Reply["document"]>,
  maxMs: number,
): Promise<void> {
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(before) + size + after.length,
  });
  response.write(before);
  // Someone who reads a little at a time would otherwise keep their place.
  const deadline = setTimeout(() => response.destroy(), maxMs);
  try {
    await pipeline(Readable.from([gzip]), createGunzip(), response, {
      end: false,
    });
  } catch (error) {
    // The client left, which is not an error of the server.
    if ((error as { code?: string }).code === "ERR_STREAM_PREMATURE_CLOSE")
      return;
    throw error;
  } finally {
    clearTimeout(deadline);
  }
  response.end(after);
}

/** Serves the routes. Owns every path under /api. */
export function serveApi(
  routes: Route[],
  services: Services,
  log: (line: string) => void,
): Handler {
  const { config, db, limits, transferMs } = services;
  const gates = {
    read: new Transfers(MAX_DOWNLOADS),
    write: new Transfers(MAX_UPLOADS),
  };

  function find(request: IncomingMessage) {
    const path = pathOf(request).split("/");
    const found = routes.flatMap((route) => {
      const params = match(route.parts, path);
      return params ? [{ route, params }] : [];
    });
    if (!found.length) throw new ApiError(404, "not_found");
    const hit = found.find(({ route }) => route.method === request.method);
    if (!hit)
      throw new ApiError(405, "method_not_allowed", {
        headers: { Allow: found.map(({ route }) => route.method).join(", ") },
      });
    return hit;
  }

  function signIn(
    route: Route,
    request: IncomingMessage,
    response: ServerResponse,
  ): Session {
    const { session, cookie } = authenticate(services, request);
    if (cookie) response.setHeader("Set-Cookie", cookie);
    const { accountId } = session;
    // Any request may say whose it is. Those about training data must.
    const named = request.headers[ACCOUNT_HEADER.toLowerCase()];
    if (named === undefined ? route.sync : named !== accountId)
      throw new ApiError(409, "account_mismatch", { details: { accountId } });
    if (route.sync) {
      response.setHeader(ACCOUNT_HEADER, accountId);
      response.setHeader(STORE_HEADER, storeId(db));
    }
    if (route.access === "admin" && !session.isAdmin)
      throw new ApiError(403, "admin_only");
    if (route.fresh) requireFresh(services, session);
    return session;
  }

  async function reply(
    response: ServerResponse,
    { status, headers, body, document }: Reply,
  ): Promise<void> {
    for (const [name, value] of Object.entries(headers ?? {}))
      if (value !== undefined) response.setHeader(name, value);
    if (document) await sendDocument(response, status, document, transferMs);
    else if (body === undefined) response.writeHead(status).end();
    else send(response, status, "application/json", JSON.stringify(body));
  }

  async function serve(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const { route, params } = find(request);
    if (route.method !== "GET") requireOwnOrigin(request, config.appOrigin);
    const address = clientAddress(request, config.trustFlyProxy);
    // Everything that can be checked without the body is, so a stranger cannot
    // make the server hold one. The session is checked again after, because an
    // upload can take long enough for it to be revoked meanwhile.
    let session =
      route.access === "anyone" ? undefined : signIn(route, request, response);
    if (route.limit) limits.use(route.limit, address);
    const leave =
      route.sync && (await gates[route.sync].enter(session!.accountId));
    let moved = 0;
    try {
      if (route.sync === "write") limits.use("sync", session!.accountId);
      let body: Buffer = Buffer.alloc(0);
      if (route.method !== "GET")
        body = await readBody(
          request,
          route.maxBytes,
          route.sync ? transferMs : SMALL_BODY_MS,
        );
      moved = body.length;
      if (session && (leave || body.length))
        session = signIn(route, request, response);
      const answer = await route.handle({
        ...services,
        request,
        params,
        body,
        json: () => parseObject(body),
        address,
        // Only `anyone` leaves this out, and its handlers' type has no
        // session.
        session: session as Session,
      });
      moved += answer.document?.size ?? 0;
      await reply(response, answer);
    } finally {
      tidyUp(moved);
      leave?.();
    }
  }

  return async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    try {
      await serve(request, response);
    } catch (error) {
      const known = error instanceof ApiError ? error : storageError(error);
      if (!known || response.headersSent) throw error;
      if (known !== error)
        log(
          `Storage problem in ${request.method} ${pathOf(request)}: ${(error as Error).message}`,
        );
      const { status, code, details, headers } = known;
      await reply(response, {
        status,
        headers,
        body: { error: code, ...details },
      });
    }
  };
}
