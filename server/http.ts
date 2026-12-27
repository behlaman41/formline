import type { IncomingMessage, ServerResponse } from "node:http";

export type Handler = (
  request: IncomingMessage,
  response: ServerResponse,
) => void | Promise<void>;

/**
 * The path exactly as sent, without the query string. It is deliberately not
 * normalized, so "/a/../b" stays that way and matches no route or file.
 */
export function pathOf(request: IncomingMessage): string {
  return (request.url ?? "").split("?", 1)[0];
}

/** Node leaves the body out of answers to HEAD. */
export function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
): void {
  send(response, status, "application/json", JSON.stringify(body));
}

export function sendText(
  response: ServerResponse,
  status: number,
  body: string,
): void {
  send(response, status, "text/plain; charset=utf-8", body + "\n");
}

function send(
  response: ServerResponse,
  status: number,
  type: string,
  body: string,
): void {
  response
    .writeHead(status, {
      "Content-Type": type,
      "Content-Length": Buffer.byteLength(body),
      "Cache-Control": "no-store",
    })
    .end(body);
}
