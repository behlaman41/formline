import { randomUUID } from "node:crypto";
import { open, unlink } from "node:fs/promises";
import type {
  IncomingMessage,
  OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";
import { isIP } from "node:net";
import { join } from "node:path";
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

const tooLarge = (maxBytes: number) =>
  new ApiError(413, "body_too_large", { details: { maxBytes } });

/** Refuses a body that says itself that it is too large. */
function checkLength(request: IncomingMessage, maxBytes: number): void {
  if (Number(request.headers["content-length"]) > maxBytes)
    throw tooLarge(maxBytes);
}

/**
 * The pieces of a body as they arrive. It gives up as soon as they pass
 * `maxBytes`, and after `maxMs` the connection is closed. The rest of a body
 * that is refused is thrown away: see `letGo`.
 */
async function* pieces(
  request: IncomingMessage,
  maxBytes: number,
  maxMs: number,
): AsyncGenerator<Buffer> {
  checkLength(request, maxBytes);
  let size = 0;
  const deadline = setTimeout(() => request.destroy(), maxMs);
  try {
    // Leaving the loop early must not close the socket before the answer.
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > maxBytes) throw tooLarge(maxBytes);
      yield chunk;
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // The client went away. Nobody will read this answer.
    throw new ApiError(400, "body_incomplete");
  } finally {
    clearTimeout(deadline);
  }
}

/** Reads a small body. See `pieces`. */
export async function readBody(
  request: IncomingMessage,
  maxBytes: number,
  maxMs: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of pieces(request, maxBytes, maxMs))
    chunks.push(chunk);
  return Buffer.concat(chunks);
}

/** A large body on disk, until it can be dealt with. */
export interface Spooled {
  size: number;
  read: () => Promise<Buffer>;
  /** Removes it. Never fails, as nothing in it is needed any more. */
  close: () => Promise<void>;
}

/**
 * Never in memory, as /tmp can be, and not on the volume. 200 connections can
 * have at most 1.2 GB here, of the 8 GB that a machine has besides its volume.
 */
const SPOOL_DIR = "/var/tmp";

/** What to answer when that disk fails. */
function spoolError(error: unknown): unknown {
  return (error as { code?: string }).code === "ENOSPC"
    ? new ApiError(507, "storage_full")
    : error;
}

/**
 * Reads a large body into a file. How long it takes to arrive is up to the
 * sender, and with this it takes no memory meanwhile. So any number of people
 * can be slow at once, and nobody ever has to make room for anyone else.
 */
export async function spool(
  request: IncomingMessage,
  maxBytes: number,
  maxMs: number,
): Promise<Spooled> {
  checkLength(request, maxBytes);
  const path = join(SPOOL_DIR, `formline-${randomUUID()}`);
  const file = await open(path, "wx+", 0o600).catch((error) => {
    throw spoolError(error);
  });
  const close = () => file.close().catch(() => {});
  try {
    // It has no name from here on, and is gone once it is closed, whatever
    // happens to this process.
    await unlink(path);
    let size = 0;
    for await (const chunk of pieces(request, maxBytes, maxMs)) {
      await file.writeFile(chunk);
      size += chunk.length;
      pieceRead(chunk.length);
    }
    return {
      size,
      read: async () => {
        const body = Buffer.allocUnsafeSlow(size);
        let at = 0;
        while (at < size) {
          const { bytesRead } = await file.read(body, at, size - at, at);
          if (!bytesRead) throw new Error("A spooled body became shorter.");
          at += bytesRead;
        }
        return body;
      },
      close,
    };
  } catch (error) {
    await close();
    throw spoolError(error);
  }
}

/** Long enough for a browser to read an answer it did not expect yet. */
export const LET_GO_MS = 5_000;
/** More than the whole of a document that is a little too large. */
const LET_GO_BYTES = 8 * 1024 * 1024;

/**
 * Closes the connection of someone who was answered before they had sent all
 * of their request, unless they finish soon. What they send meanwhile is thrown
 * away, and after LET_GO_BYTES it is not even read.
 *
 * Closing at once, which "Connection: close" makes Node do, would often reach a
 * browser that is still sending as a network error. The app would then never
 * learn that its document is too large.
 */
export function letGo(request: IncomingMessage): void {
  const { socket } = request;
  if (request.complete || !socket || socket.destroyed) return;
  // Node reads and drops the rest itself, without end, unless someone else has
  // begun to read by the time the answer is finished.
  request.read(0);
  let bytes = 0;
  request.on("data", (chunk: Buffer) => {
    pieceRead(chunk.length);
    bytes += chunk.length;
    if (bytes > LET_GO_BYTES) request.pause();
  });
  request.resume();
  // One connection can carry any number of requests, so nothing of this one may
  // stay on it.
  const done = () => {
    clearTimeout(timer);
    request.off("end", done);
    socket.off("close", done);
  };
  const timer = setTimeout(() => {
    done();
    if (!request.complete || request.isPaused()) socket.destroy();
  }, LET_GO_MS);
  request.once("end", done);
  socket.once("close", done);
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
