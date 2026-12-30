import { createServer, type Server } from "node:http";
import { createApi } from "./api.ts";
import type { Config } from "./config.ts";
import { type Db, freeBytes, reusableBytes } from "./db.ts";
import {
  ApiError,
  type Handler,
  letGo,
  pathOf,
  sendJson,
  sendText,
} from "./http.ts";
import { Limits } from "./limits.ts";
import { SECURITY_HEADERS } from "./security.ts";
import { signUpState } from "./sign-ups.ts";
import { serveStatic } from "./static.ts";
import type { Push } from "./push.ts";
import { MIN_FREE_BYTES } from "./sync.ts";

const isApi = (path: string) => path === "/api" || path.startsWith("/api/");

/** Told well before uploads stop at MIN_FREE_BYTES. */
const LOW_SPACE_BYTES = 3 * MIN_FREE_BYTES;

/** Enough for a document of 6 MB at half a megabit per second. */
const TRANSFER_MS = 2 * 60_000;

/**
 * Below what Fly's proxy lets in at once (hard_limit in fly.toml) there is
 * room left for its health checks.
 */
const MAX_CONNECTIONS = 200;

export interface AppOptions {
  now?: () => number;
  freeBytes?: () => number;
  transferMs?: number;
  /** Whether a check of the whole database file found damage. */
  isDamaged?: () => boolean;
  /** The caller starts and stops it. */
  push?: Push | null;
}

/**
 * Always 200 while the process works. Fly sends no visitors to a machine whose
 * check fails, and there is no second machine, so failing it because of the
 * database would take down the app itself, which can do without. Problems are
 * listed in `degraded` instead. The deploy workflow and people read that.
 *
 * It also tells signed-out devices whether they can sign up, as they ask here
 * anyway, and /api/session would answer them with a 401.
 */
function health(
  config: Config,
  db: Db | null,
  { freeBytes, isDamaged }: Required<AppOptions>,
): Handler {
  const room = () => {
    try {
      return freeBytes() + (db ? reusableBytes(db) : 0);
    } catch {
      return freeBytes();
    }
  };
  const problems = function* () {
    if (!db) yield "database_unavailable";
    else
      try {
        // Reads a page of the file, which "SELECT 1" would not.
        db.prepare("SELECT 1 FROM accounts LIMIT 1").get();
      } catch {
        yield "database_unreadable";
      }
    if (isDamaged()) yield "database_damaged";
    if (room() < LOW_SPACE_BYTES) yield "low_space";
  };
  const signUp = () => {
    try {
      return db && signUpState(db, config);
    } catch {
      return null;
    }
  };
  return (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("Allow", "GET, HEAD");
      return sendJson(response, 405, { error: "method_not_allowed" });
    }
    sendJson(response, 200, {
      status: "ok",
      commit: config.commit,
      degraded: [...problems()],
      signUp: signUp(),
    });
  };
}

const withoutDatabase: Handler = (_request, response) => {
  response.setHeader("Retry-After", "60");
  sendJson(response, 503, { error: "storage_unavailable" });
};

/**
 * Builds the server without listening. The caller owns and closes `db`. If it
 * is null, the app is served and every API request gets a 503.
 */
export function createApp(
  config: Config,
  db: Db | null,
  log: (line: string) => void,
  options: AppOptions = {},
): Server {
  const all: Required<AppOptions> = {
    now: Date.now,
    freeBytes: () => freeBytes(config.databasePath),
    transferMs: TRANSFER_MS,
    isDamaged: () => false,
    push: null,
    ...options,
  };
  const { now, transferMs } = all;
  const healthz = health(config, db, all);
  const api = db
    ? createApi(
        {
          config,
          db,
          now,
          limits: new Limits(now),
          freeBytes: all.freeBytes,
          transferMs,
          push: all.push,
        },
        log,
      )
    : withoutDatabase;
  // Counted apart, so that visitors from very many addresses cannot push out
  // the limits that guard accounts.
  const files = serveStatic(
    config.distDir,
    new Limits(now),
    config.trustFlyProxy,
  );

  const route = (path: string): Handler => {
    if (path === "/healthz") return healthz;
    if (isApi(path)) return api;
    return files;
  };

  const timeouts = {
    headersTimeout: 10_000,
    // The router stops slow bodies itself, and small ones much sooner.
    requestTimeout: transferMs + 30_000,
    connectionsCheckingInterval: 5_000,
    // Longer than Fly's proxy keeps an idle connection, so the proxy never
    // sends a request into one that is just being closed.
    keepAliveTimeout: 75_000,
  };
  const server = createServer(timeouts, async (request, response) => {
    const started = performance.now();
    const path = pathOf(request);
    response.on("close", () => {
      const ms = Math.round(performance.now() - started);
      // A client that left early did not get the whole answer.
      const status = response.writableFinished
        ? response.statusCode
        : "aborted";
      log(`${request.method} ${path} ${status} ${ms}ms`);
    });
    // Before Node's own listener, which would take over the request.
    response.prependListener("finish", () => letGo(request));
    response.setHeaders(SECURITY_HEADERS);
    // While shutting down, a connection kept alive would delay the exit.
    if (!server.listening) response.setHeader("Connection", "close");
    try {
      await route(path)(request, response);
    } catch (error) {
      // The API answers its own. This is the limit on files.
      if (error instanceof ApiError && !response.headersSent) {
        for (const [name, value] of Object.entries(error.headers))
          response.setHeader(name, value!);
        return sendJson(response, error.status, { error: error.code });
      }
      log(`Error in ${request.method} ${path}: ${(error as Error)?.stack}`);
      if (response.headersSent) response.destroy();
      else if (isApi(path))
        sendJson(response, 500, { error: "internal_error" });
      else sendText(response, 500, "Internal server error");
    }
  });
  server.maxConnections = MAX_CONNECTIONS;
  // Someone who stops reading their answer does not hold on to it for ever.
  server.timeout = 60_000;
  return server;
}
