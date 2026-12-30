import type {
  IncomingMessage,
  OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";
import { isIP } from "node:net";
import { pieceRead } from "./memory.ts";

export type Handler = (
  request: IncomingMessage,
  response: ServerResponse,
) => void | Promise<void>;

/** An expected failure. The client sees `{ "error": code, ...details }`. */
export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;
  headers: OutgoingHttpHeaders;

  constructor(
    status: number,
    code: string,
    {
      details = {},
      headers = {},
    }: {
      details?: Record<string, unknown>;
      headers?: OutgoingHttpHeaders;
    } = {},
  ) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

/**
 * The path exactly as sent, without the query string. It is deliberately not
 * normalized, so "/a/../b" stays that way and matches no route or file.
 */
export function pathOf(request: IncomingMessage): string {
  return (request.url ?? "").split("?", 1)[0];
}

/**
 * The address to count requests against. An IPv6 network of 64 bits counts as
 * one, because a single customer usually gets at least that many addresses.
 */
export function clientAddress(
  request: IncomingMessage,
  trustFlyProxy: boolean,
): string {
  const forwarded = trustFlyProxy && request.headers["fly-client-ip"];
  const address = (
    typeof forwarded === "string" && isIP(forwarded)
      ? forwarded
      : (request.socket.remoteAddress ?? "")
  ).replace(/^::ffff:(?=\d+\.)/, "");
  if (isIP(address) !== 6) return address;
  const [head, tail] = address.split("%")[0].split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const last = tail ? tail.split(":") : [];
    while (groups.length + last.length < 8) groups.push("0");
    groups.push(...last);
  }
  return groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":");
}

/** How large the body says it is. One sent in pieces may be up to `max`. */
export function bodySize({ headers }: IncomingMessage, max: number): number {
  if (headers["transfer-encoding"]) return max;
  return Number(headers["content-length"] ?? 0);
}

/**
 * Closing the connection instead would often reach a browser that is still
 * sending as a network error, and the app would never learn that its document
 * is too large. Not part of `readBody`, as what is made in there keeps what
 * has been read of the body in memory.
 */
function throwAway(rest: IncomingMessage): void {
  rest.on("data", (chunk: Buffer) => pieceRead(chunk.length)).resume();
}

/**
 * Reads a body, giving up as soon as it passes `maxBytes`. After `maxMs` the
 * connection is closed. When `stop` is aborted, its reason is thrown.
 */
export function readBody(
  request: IncomingMessage,
  maxBytes: number,
  maxMs: number,
  stop?: AbortSignal,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const declared = bodySize(request, maxBytes);
    const tooLarge = () =>
      new ApiError(413, "body_too_large", { details: { maxBytes } });
    // The client went away. Nobody will read this answer.
    const incomplete = () => new ApiError(400, "body_incomplete");

    const finish = () => {
      clearTimeout(deadline);
      stop?.removeEventListener("abort", onStop);
      request
        .off("data", onData)
        .off("end", onEnd)
        .off("error", onGone)
        .off("close", onGone);
    };
    const refuse = (error: unknown) => {
      finish();
      throwAway(request);
      reject(error);
    };
    const onData = (chunk: Buffer) => {
      if (size + chunk.length > maxBytes) return refuse(tooLarge());
      chunk.copy(whole, size);
      size += chunk.length;
      pieceRead(chunk.length);
    };
    const onEnd = () => {
      finish();
      resolve(whole.subarray(0, size));
    };
    const onGone = () => {
      finish();
      reject(incomplete());
    };
    const onStop = () => refuse(stop!.reason);
    const deadline = setTimeout(() => request.destroy(), maxMs);

    if (request.destroyed) return onGone();
    if (stop?.aborted) return onStop();
    if (declared > maxBytes) return refuse(tooLarge());
    // The bytes go straight to their place, so a body is never held twice.
    const whole = Buffer.allocUnsafeSlow(declared);
    let size = 0;
    stop?.addEventListener("abort", onStop);
    request
      .on("data", onData)
      .on("end", onEnd)
      .on("error", onGone)
      .on("close", onGone);
  });
}

/** The value of a small JSON body, which must be an object. */
export function parseObject(body: Buffer): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    // The parser's message quotes its input, so it is not passed on.
    throw new ApiError(400, "malformed_json");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new ApiError(400, "json_object_required");
  return value as Record<string, unknown>;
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

export function send(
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
