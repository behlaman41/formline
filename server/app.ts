import { createServer, type Server } from "node:http";
import type { Config } from "./config.ts";
import { type Handler, pathOf, sendJson, sendText } from "./http.ts";
import { SECURITY_HEADERS } from "./security.ts";
import { serveStatic } from "./static.ts";

/** Later API routes go here. It owns every path under /api. */
const api: Handler = (_request, response) =>
  sendJson(response, 404, { error: "not_found" });

function health(commit: string | null): Handler {
  return (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("Allow", "GET, HEAD");
      return sendJson(response, 405, { error: "method_not_allowed" });
    }
    sendJson(response, 200, { status: "ok", commit });
  };
}

/**
 * Builds the server without listening.
 *
 * Fly's proxy headers (Fly-Client-IP, X-Forwarded-*) are not read, because
 * nothing here depends on the client's address or scheme.
 */
export function createApp(
  config: Pick<Config, "commit" | "distDir">,
  log: (line: string) => void,
): Server {
  const healthz = health(config.commit);
  const files = serveStatic(config.distDir);

  const route = (path: string): Handler => {
    if (path === "/healthz") return healthz;
    if (path === "/api" || path.startsWith("/api/")) return api;
    return files;
  };

  const server = createServer(async (request, response) => {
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
      else sendText(response, 500, "Internal server error");
    }
  });
  return server;
}
