import { createServer, type Server } from "node:http";
import { createApi } from "./api.ts";
import type { Config } from "./config.ts";
import { type Db, freeBytes } from "./db.ts";
import { type Handler, pathOf, sendJson, sendText } from "./http.ts";
import { Limits } from "./limits.ts";
import { SECURITY_HEADERS } from "./security.ts";
import { serveStatic } from "./static.ts";
import { MIN_FREE_BYTES } from "./sync.ts";

const isApi = (path: string) => path === "/api" || path.startsWith("/api/");

/** Told well before uploads stop at MIN_FREE_BYTES. */
const LOW_SPACE_BYTES = 3 * MIN_FREE_BYTES;

/**
 * Below what Fly's proxy lets in at once (hard_limit in fly.toml) there is
 * room left for its health checks.
 */
const MAX_CONNECTIONS = 200;

export interface AppOptions {
  now?: () => number;
  freeBytes?: () => number;
  /** Whether a check of the whole database file found damage. */
  isDamaged?: () => boolean;
}

/**
 * Always 200 while the process works. Fly sends no visitors to a machine whose
 * check fails, and there is no second machine, so failing it because of the
 * database would take down the app itself, which can do without. Problems are
 * listed in `degraded` instead. The deploy workflow and people read that.
 */
function health(
  commit: string | null,
  db: Db | null,
  { freeBytes, isDamaged }: Required<AppOptions>,
): Handler {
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
    if (freeBytes() < LOW_SPACE_BYTES) yield "low_space";
  };
  return (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("Allow", "GET, HEAD");
      return sendJson(response, 405, { error: "method_not_allowed" });
    }
    sendJson(response, 200, {
      status: "ok",
      commit,
      degraded: [...problems()],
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
    isDamaged: () => false,
    ...options,
  };
  const { now } = all;
  const healthz = health(config.commit, db, all);
  const api = db
    ? createApi(
        { config, db, now, limits: new Limits(now), freeBytes: all.freeBytes },
        log,
      )
    : withoutDatabase;
  const files = serveStatic(config.distDir);

  const route = (path: string): Handler => {
    if (path === "/healthz") return healthz;
    if (isApi(path)) return api;
    return files;
  };

  const timeouts = {
    headersTimeout: 10_000,
    // Enough for 2 MB over a poor mobile connection.
    requestTimeout: 60_000,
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
    response.setHeaders(SECURITY_HEADERS);
    // While shutting down, a connection kept alive would delay the exit.
    if (!server.listening) response.setHeader("Connection", "close");
    try {
      await route(path)(request, response);
    } catch (error) {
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
