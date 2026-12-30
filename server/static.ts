import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { OutgoingHttpHeaders } from "node:http";
import { extname, join, relative, sep } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { clientAddress, type Handler, pathOf, sendText } from "./http.ts";
import { ANSWER_BYTES, type Limits } from "./limits.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
  ".png": "image/png",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const COMPRESSIBLE = /^(text\/|image\/svg|application\/(manifest\+)?json)/;

type Encoding = "br" | "gzip" | "identity";
interface Variant {
  body: Buffer;
  headers: OutgoingHttpHeaders;
  etag: string;
}
type File = Partial<Record<Encoding, Variant>> & { identity: Variant };

function cacheControl(path: string): string {
  // Vite puts a hash of the content in these names, so they can never change.
  if (/^\/assets\/.+-[\w-]{8}\.\w+$/.test(path))
    return "public, max-age=31536000, immutable";
  // These decide which version of the app a browser gets.
  if (["/index.html", "/sw.js", "/manifest.webmanifest"].includes(path))
    return "no-cache";
  return "public, max-age=3600";
}

function load(file: string, path: string): File {
  const body = readFileSync(file);
  const type = TYPES[extname(path)] ?? "application/octet-stream";
  const compressible = COMPRESSIBLE.test(type);
  const hash = createHash("sha256").update(body).digest("base64url");

  const variant = (encoding: Encoding, bytes: Buffer): Variant => {
    // A strong ETag names exact bytes, so each encoding needs its own.
    const etag = `"${hash}${encoding === "identity" ? "" : `-${encoding}`}"`;
    const headers: OutgoingHttpHeaders = {
      "Content-Type": type,
      "Content-Length": bytes.length,
      "Cache-Control": cacheControl(path),
      ETag: etag,
    };
    if (compressible) headers.Vary = "Accept-Encoding";
    if (encoding !== "identity") headers["Content-Encoding"] = encoding;
    return { body: bytes, headers, etag };
  };

  const loaded: File = { identity: variant("identity", body) };
  if (!compressible) return loaded;
  // Quality 11 saves a further 8% but takes about 30 times as long, and the
  // machine starts on demand while someone waits.
  const br = brotliCompressSync(body, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 9,
      [constants.BROTLI_PARAM_SIZE_HINT]: body.length,
    },
  });
  const gzip = gzipSync(body, { level: 9 });
  if (br.length < body.length) loaded.br = variant("br", br);
  if (gzip.length < body.length) loaded.gzip = variant("gzip", gzip);
  return loaded;
}

/** The best encoding the client accepts. Equal preferences favour brotli. */
function negotiate(file: File, accept: string | undefined): Variant {
  const weights = new Map<string, number>();
  for (const item of (accept ?? "").toLowerCase().split(",")) {
    const [name, ...params] = item.split(";").map((part) => part.trim());
    const q = params.find((param) => param.startsWith("q="));
    weights.set(name, q ? Number(q.slice(2)) || 0 : 1);
  }
  const weigh = (name: string) => weights.get(name) ?? weights.get("*") ?? 0;
  const br = file.br ? weigh("br") : 0;
  const gzip = file.gzip ? weigh("gzip") : 0;
  // Uncompressed always stays acceptable, so it only wins when asked for.
  const identity = weights.get("identity") ?? 0;
  if (file.br && br > 0 && br >= gzip && br >= identity) return file.br;
  if (file.gzip && gzip > 0 && gzip >= identity) return file.gzip;
  return file.identity;
}

function matches(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === "*" || tag === etag);
}

/** The name a request path asks for, or undefined if it is not a valid one. */
function decode(path: string): string | undefined {
  // An encoded separator or null byte is never part of a real link.
  if (!path.startsWith("/") || /%(2f|5c|00)/i.test(path)) return;
  try {
    return decodeURIComponent(path);
  } catch {
    return;
  }
}

/**
 * Serves the built app from memory. It is under 1 MB, and requests can only
 * name files that were found at startup, so no path can reach the disk.
 *
 * The folder must not contain the database. Reading SQLite's files here would
 * drop the locks this process has on them.
 *
 * Unknown paths get a 404, not index.html. The app keeps its routes in the URL
 * hash, so "/" is its only page, and a fallback would answer a missing asset
 * with HTML.
 *
 * Throws a 429 for an address that has had far more than the app can need.
 * That is counted in memory, so a file costs no more than before.
 */
export function serveStatic(
  distDir: string,
  limits: Limits,
  trustFlyProxy: boolean,
): Handler {
  const files = new Map<string, File>();
  for (const entry of readdirSync(distDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const path = "/" + relative(distDir, file).split(sep).join("/");
    if (path.includes("/.")) continue;
    files.set(path, load(file, path));
  }
  const index = files.get("/index.html");
  if (!index)
    throw new Error(`No index.html in ${distDir}. Run "npm run build" first.`);
  files.set("/", index);

  return (request, response) => {
    const address = clientAddress(request, trustFlyProxy);
    limits.use("files", address, ANSWER_BYTES);
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("Allow", "GET, HEAD");
      return sendText(response, 405, "Method not allowed");
    }
    const path = decode(pathOf(request));
    if (path === undefined) return sendText(response, 400, "Bad request");
    const file = files.get(path);
    if (!file) return sendText(response, 404, "Not found");

    const { body, headers, etag } = negotiate(
      file,
      request.headers["accept-encoding"]?.toString(),
    );
    if (matches(request.headers["if-none-match"], etag)) {
      const {
        "Content-Length": _length,
        "Content-Type": _type,
        "Content-Encoding": _encoding,
        ...validators
      } = headers;
      response.writeHead(304, validators).end();
      return;
    }
    if (request.method === "GET") limits.count("files", address, body.length);
    response.writeHead(200, headers).end(body);
  };
}
