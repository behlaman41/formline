import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { type IncomingHttpHeaders, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type AppOptions, createApp } from "./app.ts";
import { type Config, readConfig } from "./config.ts";
import { type Db, openDatabase } from "./db.ts";

const script = `console.log("${"formline ".repeat(200)}");\n`;
const font = Buffer.from([0x77, 0x4f, 0x46, 0x32, 0, 255, 254, 128]);
const FILES: Record<string, string | Buffer> = {
  "index.html": `<!doctype html><title>Formline</title>${" ".repeat(500)}`,
  "sw.js": `const PRECACHE = [];${" ".repeat(500)}`,
  "manifest.webmanifest": `{"name":"Formline"${" ".repeat(500)}}`,
  "third-party-notices.txt": "Licence é\n".repeat(100),
  "icons/icon.svg": `<svg xmlns="http://www.w3.org/2000/svg">${" ".repeat(500)}</svg>`,
  "icons/icon-192.png": Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  "assets/index-BM-WiQ7Y.css": "body{color:red}".repeat(50),
  "assets/index-CvnVhKrI.js": script,
  "assets/manrope-B6Sd7_ZV.woff2": font,
  "assets/barlow-HIEiP5Ov.woff": font,
  "assets/unhashed.js": "1",
  ".env": "SECRET=1",
  ".well-known/hidden.txt": "hidden",
  "assets/.DS_Store": "hidden",
};
const SCRIPT = "/assets/index-CvnVhKrI.js";

let temp: string;
let server: Server;
let db: Db;
let config: Config;
const lines: string[] = [];

beforeAll(async () => {
  temp = mkdtempSync(join(tmpdir(), "formline-server-"));
  const distDir = join(temp, "dist");
  for (const [name, content] of Object.entries(FILES)) {
    mkdirSync(join(distDir, name, ".."), { recursive: true });
    writeFileSync(join(distDir, name), content);
  }
  writeFileSync(join(temp, "secret.txt"), "outside dist");
  config = readConfig({ DIST_DIR: distDir, COMMIT_SHA: "abc123" });
  db = openDatabase(":memory:");
  server = createApp(config, db, (line) => lines.push(line));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});
afterAll(async () => {
  await new Promise((done) => server.close(done));
  db.close();
  rmSync(temp, { recursive: true });
});
beforeEach(() => {
  lines.length = 0;
});

interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/** Sends the path untouched. fetch would resolve "..", and add headers. */
function send(
  path: string,
  { method = "GET", headers = {} as Record<string, string> } = {},
): Promise<Reply> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    request(
      { host: "127.0.0.1", port, path, method, headers, agent: false },
      async (response) => {
        const chunks: Buffer[] = [];
        for await (const chunk of response) chunks.push(chunk);
        resolve({
          status: response.statusCode!,
          headers: response.headers,
          body: Buffer.concat(chunks),
        });
      },
    )
      .on("error", reject)
      .end();
  });
}

describe("files", () => {
  it.each([
    ["/", "text/html; charset=utf-8", "no-cache"],
    ["/index.html", "text/html; charset=utf-8", "no-cache"],
    ["/sw.js", "text/javascript; charset=utf-8", "no-cache"],
    ["/manifest.webmanifest", "application/manifest+json", "no-cache"],
    [
      "/third-party-notices.txt",
      "text/plain; charset=utf-8",
      "public, max-age=3600",
    ],
    ["/icons/icon.svg", "image/svg+xml", "public, max-age=3600"],
    ["/icons/icon-192.png", "image/png", "public, max-age=3600"],
    [
      "/assets/index-BM-WiQ7Y.css",
      "text/css; charset=utf-8",
      "public, max-age=31536000, immutable",
    ],
    [
      SCRIPT,
      "text/javascript; charset=utf-8",
      "public, max-age=31536000, immutable",
    ],
    [
      "/assets/manrope-B6Sd7_ZV.woff2",
      "font/woff2",
      "public, max-age=31536000, immutable",
    ],
    [
      "/assets/barlow-HIEiP5Ov.woff",
      "font/woff",
      "public, max-age=31536000, immutable",
    ],
    [
      "/assets/unhashed.js",
      "text/javascript; charset=utf-8",
      "public, max-age=3600",
    ],
  ])("serves %s unchanged", async (path, type, cache) => {
    const { status, headers, body } = await send(path);
    const source = FILES[path === "/" ? "index.html" : path.slice(1)];
    expect(status).toBe(200);
    expect(body.equals(Buffer.from(source))).toBe(true);
    expect(headers["content-type"]).toBe(type);
    expect(headers["cache-control"]).toBe(cache);
    expect(headers["content-length"]).toBe(String(body.length));
    expect(headers["content-encoding"]).toBeUndefined();
  });

  it("ignores the query string and decodes plain characters", async () => {
    expect((await send("/?source=pwa")).status).toBe(200);
    expect((await send("/%69ndex.html")).status).toBe(200);
  });

  it("answers HEAD with the same headers and no body", async () => {
    const headers = { "accept-encoding": "br" };
    const get = await send(SCRIPT, { headers });
    const head = await send(SCRIPT, { method: "HEAD", headers });
    expect(head.status).toBe(200);
    expect(head.body).toHaveLength(0);
    delete get.headers.date;
    delete head.headers.date;
    expect(head.headers).toEqual(get.headers);
  });

  it.each(["POST", "PUT", "DELETE", "OPTIONS"])(
    "rejects %s",
    async (method) => {
      const { status, headers } = await send("/", { method });
      expect(status).toBe(405);
      expect(headers.allow).toBe("GET, HEAD");
    },
  );

  it.each([
    "/today",
    "/index",
    "/assets",
    "/assets/",
    "/icons/",
    "/assets/index-00000000.js",
    "/constructor",
  ])("answers 404 for %s, never index.html", async (path) => {
    const { status, headers, body } = await send(path);
    expect(status).toBe(404);
    expect(headers["cache-control"]).toBe("no-store");
    expect(body.toString()).toBe("Not found\n");
  });

  it.each([
    "/../secret.txt",
    "/assets/../../secret.txt",
    "/assets/../index.html",
    "/%2e%2e/secret.txt",
    "/assets/%2E%2E/%2e%2e/secret.txt",
    "//secret.txt",
    "/.env",
    "/%2eenv",
    "/.well-known/hidden.txt",
    "/assets/.DS_Store",
  ])("does not find %s", async (path) => {
    expect((await send(path)).status).toBe(404);
  });

  it.each([
    "/..%2fsecret.txt",
    "/..%2Fsecret.txt",
    "/assets%2Findex-CvnVhKrI.js",
    "/..%5csecret.txt",
    "/index.html%00.png",
    "/%",
    "/%c0%ae%c0%ae/secret.txt",
    "http://example.com/index.html",
  ])("rejects the malformed path %s", async (path) => {
    expect((await send(path)).status).toBe(400);
  });
});

describe("compression", () => {
  it.each([
    ["gzip, deflate, br, zstd", "br"],
    ["gzip", "gzip"],
    ["GZIP;Q=0.5", "gzip"],
    ["br;q=0.5, gzip;q=0.8", "gzip"],
    ["br;q=0, gzip", "gzip"],
    ["br;q=0, *", "gzip"],
    ["*", "br"],
    ["br;q=0", undefined],
    ["identity, br;q=0.5", undefined],
    ["deflate", undefined],
    ["", undefined],
  ])("answers Accept-Encoding %j with %s", async (accept, expected) => {
    const { headers, body } = await send(SCRIPT, {
      headers: { "accept-encoding": accept },
    });
    expect(headers["content-encoding"]).toBe(expected);
    expect(headers.vary).toBe("Accept-Encoding");
    expect(headers["content-length"]).toBe(String(body.length));
    const decoded =
      expected === "br"
        ? brotliDecompressSync(body)
        : expected === "gzip"
          ? gunzipSync(body)
          : body;
    expect(decoded.toString()).toBe(script);
    if (expected) expect(body.length).toBeLessThan(script.length);
  });

  it.each(["/icons/icon-192.png", "/assets/manrope-B6Sd7_ZV.woff2"])(
    "leaves %s alone, since it is already compressed",
    async (path) => {
      const { headers } = await send(path, {
        headers: { "accept-encoding": "br, gzip" },
      });
      expect(headers["content-encoding"]).toBeUndefined();
      expect(headers.vary).toBeUndefined();
    },
  );
});

describe("conditional requests", () => {
  const etag = async (path: string, encoding = "identity") =>
    (await send(path, { headers: { "accept-encoding": encoding } })).headers
      .etag!;

  it("gives each encoding its own strong ETag", async () => {
    const tags = await Promise.all(
      ["identity", "gzip", "br"].map((encoding) => etag(SCRIPT, encoding)),
    );
    expect(new Set(tags).size).toBe(3);
    for (const tag of tags) expect(tag).toMatch(/^"[\w-]+"$/);
  });

  it.each(["GET", "HEAD"])("answers a matching %s with 304", async (method) => {
    const tag = await etag("/", "br");
    for (const value of [tag, `W/${tag}`, `"other", ${tag}`, "*"]) {
      const { status, headers, body } = await send("/", {
        method,
        headers: { "accept-encoding": "br", "if-none-match": value },
      });
      expect(status).toBe(304);
      expect(body).toHaveLength(0);
      expect(headers.etag).toBe(tag);
      expect(headers["cache-control"]).toBe("no-cache");
      expect(headers.vary).toBe("Accept-Encoding");
      expect(headers["content-length"]).toBeUndefined();
    }
  });

  it("sends the file when the ETag is for other content", async () => {
    const other = await etag("/sw.js");
    const { status } = await send("/", { headers: { "if-none-match": other } });
    expect(status).toBe(200);
  });
});

describe("routes", () => {
  it("reports health and the commit", async () => {
    const { status, headers, body } = await send("/healthz");
    expect(status).toBe(200);
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(body.toString())).toEqual({
      status: "ok",
      commit: "abc123",
      degraded: [],
      // There is no admin yet.
      signUp: "closed",
    });
    expect((await send("/healthz", { method: "HEAD" })).status).toBe(200);
    expect((await send("/healthz", { method: "POST" })).status).toBe(405);
  });

  it("reports problems without failing, so the app stays reachable", async () => {
    const broken = openDatabase(":memory:");
    broken.close();
    const get = async (
      database: Db | null,
      path: string,
      options?: AppOptions,
    ) => {
      const other = createApp(config, database, () => {}, options);
      await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
      const { port } = other.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      const text = await response.text();
      other.closeAllConnections();
      await new Promise((done) => other.close(done));
      return { status: response.status, headers: response.headers, text };
    };
    const degraded = async (database: Db | null, options?: AppOptions) => {
      const { status, text } = await get(database, "/healthz", options);
      expect(status).toBe(200);
      const answer = JSON.parse(text);
      // Without a database nobody can sign in either, which is not "closed".
      expect(answer.signUp).toBe(database === db ? "closed" : null);
      return answer.degraded;
    };
    expect(await degraded(broken)).toEqual(["database_unreadable"]);
    expect(
      await degraded(db, { freeBytes: () => 1e8, isDamaged: () => true }),
    ).toEqual(["database_damaged", "low_space"]);

    expect(await degraded(null)).toEqual(["database_unavailable"]);
    expect((await get(null, "/")).status).toBe(200);
    const api = await get(null, "/api/session");
    expect(api.status).toBe(503);
    expect(JSON.parse(api.text)).toEqual({ error: "storage_unavailable" });
    expect(api.headers.get("retry-after")).toBe("60");
  });

  it.each([
    ["GET", "/api"],
    ["GET", "/api/unknown?token=1"],
    ["POST", "/api/sync/revisions/1/more"],
    ["GET", "/api/session/"],
  ])("answers %s %s with a JSON 404", async (method, path) => {
    const { status, headers, body } = await send(path, { method });
    expect(status).toBe(404);
    expect(headers["content-type"]).toBe("application/json");
    expect(JSON.parse(body.toString())).toEqual({ error: "not_found" });
  });

  it("leaves paths that only start like /api to the files", async () => {
    const { headers } = await send("/apis");
    expect(headers["content-type"]).toBe("text/plain; charset=utf-8");
  });
});

describe("every response", () => {
  it.each([
    ["200", "/", {}],
    ["304", "/", { headers: { "if-none-match": "*" } }],
    ["400", "/%", {}],
    ["404", "/missing", {}],
    ["405", "/", { method: "POST" }],
    ["200", "/healthz", {}],
    ["404", "/api/x", {}],
  ])("has security headers: %s %s", async (status, path, options) => {
    const reply = await send(path, options);
    expect(String(reply.status)).toBe(status);
    expect(reply.headers).toMatchObject({
      "content-security-policy":
        "default-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      "strict-transport-security": "max-age=31536000",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "cross-origin-opener-policy": "same-origin",
      "permissions-policy": expect.stringContaining("camera=()"),
    });
  });

  it("is logged once, without the query string", async () => {
    await send("/missing?email=someone@example.com");
    await expect.poll(() => lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^GET \/missing 404 \d+ms$/);
  });
});

it("refuses to start without a build", () => {
  expect(() =>
    createApp({ ...config, distDir: join(temp, "dist/icons") }, db, () => {}),
  ).toThrow(/npm run build/);
});
