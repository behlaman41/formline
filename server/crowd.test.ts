/** What a few accounts that stall, or ask without end, can do to the others. */
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import {
  connect,
  createServer,
  type Server as SocketServer,
  type Socket,
} from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Turns } from "./limits.ts";
import type { Device } from "./testing/device.ts";
import { Harness, HOUR } from "./testing/harness.ts";

/** What a test does to the files that uploads wait in. */
const disk = vi.hoisted(() => ({
  opened: 0,
  opening: (): void => {},
  change: (_file: FileHandle): void => {},
}));
vi.mock(import("node:fs/promises"), async (original) => {
  const real = await original();
  const open: typeof real.open = async (...args) => {
    disk.opened++;
    disk.opening();
    const file = await real.open(...args);
    disk.change(file);
    return file;
  };
  return { ...real, open };
});
const failure = (code: string) => Object.assign(new Error(code), { code });

const MB = 1024 * 1024;
const busy = { status: 503, body: { error: "busy" } };
const limited = { status: 429, body: { error: "rate_limited" } };
const small = { version: 1, state: { n: 1 } };
const soon = (ms = 200) => new Promise((done) => setTimeout(done, ms));

let h: Harness;
let owner: Device;
/**
 * A second way into the same server. The buffers of a Unix socket stay small,
 * while those of TCP can take in all of a download that nobody reads.
 */
let door: SocketServer;
let doorPath: string;
const sockets: Socket[] = [];

async function open(harness: Harness) {
  h = harness;
  await h.start();
  owner = await h.owner();
  doorPath = join(h.dir, "door");
  door = createServer((socket) => h.server.emit("connection", socket));
  await new Promise<void>((done) => door.listen(doorPath, done));
}
beforeEach(() => open(new Harness()));
afterEach(async () => {
  Object.assign(disk, { opened: 0, opening: () => {}, change: () => {} });
  for (const socket of sockets.splice(0)) socket.destroy();
  door.close();
  await h.destroy();
});

/** Starts a request by hand, and collects the answer unless it is paused. */
function begin(device: Device, method: string, more = "") {
  const socket = connect(doorPath);
  const state = { socket, answer: "", closed: false };
  socket.on("error", () => {});
  socket.on("close", () => (state.closed = true));
  socket.on("data", (chunk) => (state.answer += chunk.toString("latin1")));
  socket.write(
    `${method} /api/sync HTTP/1.1\r\nHost: x\r\nFly-Client-IP: ${device.headers["Fly-Client-IP"]}\r\nCookie: ${device.cookie}\r\nFormline-Account: ${device.account}\r\nOrigin: ${device.origin}\r\nContent-Type: application/json\r\n${more}\r\n`,
  );
  sockets.push(socket);
  return state;
}
/** Sends a document in 50 parts over `ms`. Resolves with the whole answer. */
async function drip(device: Device, document: unknown, ms: number) {
  const text = JSON.stringify(document);
  const upload = begin(
    device,
    "PUT",
    `If-None-Match: *\r\nContent-Length: ${text.length}\r\n`,
  );
  const step = Math.ceil(text.length / 50);
  for (let at = 0; at < text.length; at += step) {
    upload.socket.write(text.slice(at, at + step));
    await soon(ms / 50);
  }
  await expect
    .poll(() => upload.answer || upload.closed, { timeout: 5_000 })
    .toBeTruthy();
  return upload.answer;
}
/** Downloads a document at about half a MB a second, and counts what came. */
async function sip(device: Device) {
  const { socket } = begin(device, "GET", "Connection: close\r\n");
  let bytes = 0;
  let resting = 0;
  socket.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes < resting + 60_000) return;
    resting = bytes;
    socket.pause();
    setTimeout(() => socket.resume(), 100);
  });
  await new Promise((done) => socket.on("close", done));
  return bytes;
}
/** 2.4 MB, and three quarters of the most there can be of it compressed. */
const large = () => ({
  version: 1,
  noise: randomBytes(1_450_000).toString("base64"),
  rest: "x".repeat(500_000),
});
const LARGE_BYTES = 2_433_000;

/** An upload of 5 MB that goes on at one byte a second. */
function stall(device: Device) {
  const upload = begin(
    device,
    "PUT",
    `If-None-Match: *\r\nContent-Length: ${5 * MB}\r\n`,
  );
  upload.socket.write("{");
  const trickle = setInterval(() => upload.socket.write(" "), 1_000);
  upload.socket.on("close", () => clearInterval(trickle));
  return upload;
}
async function timed<T>(work: Promise<T>): Promise<[T, number]> {
  const started = performance.now();
  return [await work, performance.now() - started];
}
const friends = (count: number) =>
  Promise.all(Array.from({ length: count }, () => h.friend(owner)));

describe("uploads", () => {
  it("that hardly move, from two accounts, hold up nobody else", async () => {
    for (const friend of await friends(2)) stall(friend);
    await soon();
    const [reply, ms] = await timed(owner.put(small, null));
    expect(reply.status).toBe(200);
    expect(ms).toBeLessThan(1_000);
  });

  it("that hardly move, from many, cost neither a slow phone nor each other anything", async () => {
    const [phone, ...crowd] = await friends(12);
    const uploads = crowd.map(stall);
    await soon();
    const slow = drip(phone, { version: 1, notes: "x".repeat(4e6) }, 4_000);
    // Neither does reading.
    expect((await owner.get("/api/sync")).status).toBe(204);
    const [reply, ms] = await timed(owner.put(large(), null));
    expect(reply.status).toBe(200);
    expect(ms).toBeLessThan(2_000);
    expect(await slow).toContain("HTTP/1.1 200");
    for (const { answer, closed } of uploads)
      expect([answer, closed]).toEqual(["", false]);
  }, 20_000);

  it("are not ended by someone who asks for room and hangs up", async () => {
    const [ann, ben, ghost] = await friends(3);
    const honest = [ann, ben].map((friend) =>
      drip(friend, { version: 1, notes: "x".repeat(5e6) }, 4_000),
    );
    await soon();
    for (let i = 0; i < 5; i++) {
      const { socket } = stall(ghost);
      await soon();
      socket.destroy();
    }
    for (const answer of await Promise.all(honest))
      expect(answer).toContain("HTTP/1.1 200");
  }, 15_000);

  it("get through while others come and go in waves", async () => {
    const crowd = await friends(6);
    const wave = (n: number) => crowd.slice(2 * n, 2 * n + 2).map(stall);
    const first = wave(0);
    await soon();
    const waves = [first, wave(1), wave(2)];
    await soon();
    const honest = timed(owner.put({ notes: "x".repeat(4e6) }, null));
    for (const each of waves) {
      await soon(1_400);
      for (const { socket } of each) socket.destroy();
    }
    const [reply, ms] = await honest;
    expect(reply.status).toBe(200);
    expect(ms).toBeLessThan(1_000);
  }, 15_000);

  it("wait for another of their own account, and are told when to come back", async () => {
    const [friend] = await friends(1);
    const stalled = stall(friend);
    await soon();
    const [refused, ms] = await timed(friend.put(small, null));
    expect(refused).toMatchObject(busy);
    expect(refused.headers.get("retry-after")).toBe("5");
    expect(ms).toBeGreaterThan(4_500);
    // One that waits goes on as soon as the other has left.
    const waiting = friend.put(small, null);
    await soon();
    stalled.socket.destroy();
    expect((await waiting).status).toBe(200);
  }, 15_000);

  it("may come in pieces, without saying how large they are", async () => {
    const text = JSON.stringify(small);
    const put = async (more: string) => {
      const upload = begin(
        owner,
        "PUT",
        `If-None-Match: *\r\nTransfer-Encoding: chunked\r\n`,
      );
      for (const part of [text.slice(0, 9), text.slice(9) + more])
        upload.socket.write(`${part.length.toString(16)}\r\n${part}\r\n`);
      upload.socket.write("0\r\n\r\n");
      await expect.poll(() => upload.answer, { timeout: 8_000 }).toContain("}");
      return upload.answer;
    };
    expect(await put(" ".repeat(6 * MB))).toContain("body_too_large");
    expect(await put("")).toContain("HTTP/1.1 200");
    expect((await owner.get("/api/sync")).body.data).toEqual(small);
  }, 20_000);

  it("leave no file behind, however they end", async () => {
    const left = () =>
      readdirSync("/var/tmp").filter((name) => name.startsWith("formline-"));
    const before = left();
    const { socket } = stall(owner);
    await soon();
    expect(left()).toEqual(before);
    socket.destroy();
    expect((await owner.put(small, null)).status).toBe(200);
    expect((await owner.put("{", null)).status).toBe(400);
    expect(left()).toEqual(before);
  });

  it("go on when a file cannot be closed properly", async () => {
    disk.change = (file) => {
      const close = file.close.bind(file);
      file.close = async () => {
        await close();
        throw failure("EIO");
      };
    };
    const { revision } = (await owner.put(small, null)).body;
    const [reply, ms] = await timed(owner.put(small, revision));
    expect(reply.status).toBe(200);
    expect(ms).toBeLessThan(1_000);
  }, 10_000);

  it("give their space back before they are stored", async () => {
    let open = 0;
    disk.change = (file) => {
      open++;
      const close = file.close.bind(file);
      file.close = () => {
        open--;
        return close();
      };
    };
    const whileStoring: number[] = [];
    // The first thing that storing asks for.
    Object.defineProperty(h, "free", {
      get: () => {
        whileStoring.push(open);
        return Infinity;
      },
    });
    expect((await owner.put(small, null)).status).toBe(200);
    expect(whileStoring).toEqual([0]);
  });

  it("are told when that disk is full", async () => {
    const full = { status: 507, body: { error: "storage_full" } };
    disk.opening = () => {
      throw failure("ENOSPC");
    };
    expect(await owner.put(small, null)).toMatchObject(full);
    disk.opening = () => {};
    disk.change = (file) => {
      file.writeFile = () => Promise.reject(failure("ENOSPC"));
    };
    expect(await owner.put(small, null)).toMatchObject(full);
    disk.change = () => {};
    expect((await owner.put(small, null)).status).toBe(200);
  });

  it("take no file when they say that they are too large", async () => {
    const upload = begin(
      owner,
      "PUT",
      `If-None-Match: *\r\nContent-Length: ${7 * MB}\r\n`,
    );
    await expect.poll(() => upload.answer).toContain("body_too_large");
    expect(upload.answer).toContain("HTTP/1.1 413 ");
    expect(disk.opened).toBe(0);
  });
});

describe("downloads", () => {
  it("that hardly move, from many accounts, hold up nobody else", async () => {
    const crowd = await friends(5);
    for (const friend of crowd)
      expect((await friend.put(large(), null)).status).toBe(200);
    await owner.put(small, null);
    for (const friend of crowd) begin(friend, "GET").socket.pause();
    await soon();
    const [reply, ms] = await timed(owner.get("/api/sync"));
    expect(reply).toMatchObject({ status: 200, body: { data: small } });
    expect(ms).toBeLessThan(1_000);
  }, 20_000);

  it("are not ended by others who only ask whether there is anything new", async () => {
    const [ann, ben, cem, empty] = await friends(4);
    for (const friend of [ann, ben, cem])
      expect((await friend.put(large(), null)).status).toBe(200);
    const { revision } = (await owner.put(small, null)).body;
    const slow = [ann, ben, cem].map(sip);
    await soon();
    const asking = await timed(
      Promise.all([
        owner.get("/api/sync", { "If-None-Match": `"${revision}"` }),
        owner.get("/api/sync/revisions"),
        empty.get("/api/sync"),
      ]),
    );
    expect(asking[0].map(({ status }) => status)).toEqual([304, 200, 204]);
    expect(asking[1]).toBeLessThan(1_000);
    for (const bytes of await Promise.all(slow))
      expect(bytes).toBeGreaterThan(LARGE_BYTES);
  }, 20_000);

  it("break off when what they send is deleted, and are never cut short unnoticed", async () => {
    const [friend] = await friends(1);
    expect((await friend.put(large(), null)).status).toBe(200);
    const download = begin(friend, "GET");
    download.socket.pause();
    await soon();
    expect((await friend.send("DELETE", "/api/account")).status).toBe(204);
    download.socket.resume();
    await expect.poll(() => download.closed, { timeout: 8_000 }).toBe(true);
    const [, length] = /Content-Length: (\d+)/.exec(download.answer)!;
    expect(download.answer.length).toBeLessThan(Number(length));
    expect((await owner.get("/api/sync")).status).toBe(204);
  });

  it("are limited per account and per address, by how much is sent", async () => {
    const [friend, third] = await friends(2);
    const home = owner.headers;
    friend.headers = third.headers = home;
    const text = JSON.stringify({ version: 1, notes: "x".repeat(6_000_000) });
    for (const device of [owner, friend, third])
      expect((await device.put(text, null)).status).toBe(200);
    const get = async (device: Device) => {
      const response = await fetch(`${h.url}/api/sync`, {
        headers: {
          ...device.headers,
          Cookie: device.cookie,
          "Formline-Account": device.account!,
        },
      });
      // What was begun counts, so there is no need to wait for all of it.
      await response.body!.cancel();
      return response.status;
    };
    /** Until it is refused. */
    const drain = async (device: Device) => {
      let count = 0;
      while ((await get(device)) === 200) count++;
      return count;
    };
    // 300 MB each, in a log larger than any after five years.
    expect(await drain(owner)).toBe(53);
    const refused = await owner.get("/api/sync");
    expect(refused).toMatchObject(limited);
    expect(refused.headers.get("retry-after")).toBe("3600");
    // The address has had 600 MB before the friend had 300, so nobody there
    // gets more.
    expect(await drain(friend)).toBe(52);
    expect(await get(third)).toBe(429);
    third.headers = { "Fly-Client-IP": "203.0.113.50" };
    expect(await get(third)).toBe(200);
    // Uploading goes on, and an hour later so does the rest.
    expect((await friend.get("/api/session")).status).toBe(200);
    h.time += HOUR;
    expect(await get(owner)).toBe(200);
  }, 60_000);

  it("of what a device already has hardly count", async () => {
    await owner.put(small, null);
    const { revision } = (await owner.get("/api/sync")).body;
    for (let i = 0; i < 200; i++)
      expect(
        (await owner.get("/api/sync", { "If-None-Match": `"${revision}"` }))
          .status,
      ).toBe(304);
  });
});

describe("requests that are refused", () => {
  it("are answered, and their connection is closed unless the rest comes soon", async () => {
    const send = (method: string, path: string, size: number) => {
      const socket = connect(doorPath);
      sockets.push(socket);
      const state = { socket, answer: "", closedAfter: 0 };
      const started = performance.now();
      socket.on("error", () => {});
      socket.on("data", (chunk) => (state.answer += chunk.toString()));
      socket.on(
        "close",
        () => (state.closedAfter = performance.now() - started),
      );
      socket.write(
        `${method} ${path} HTTP/1.1\r\nHost: x\r\nOrigin: ${owner.origin}\r\nContent-Type: application/json\r\nContent-Length: ${size}\r\n\r\n{`,
      );
      return state;
    };
    const refused = [
      { status: 413, state: send("POST", "/api/sign-in", 1e9) },
      { status: 401, state: send("PUT", "/api/sync", 1e9) },
      { status: 405, state: send("POST", "/", 1e9) },
    ];
    const finishing = send("POST", "/api/sign-in", 20_000);
    // Still sending when the answer comes, as a browser would be.
    const sending = setInterval(() => {
      for (const { state } of refused) state.socket.write("x".repeat(1_000));
    }, 50);
    try {
      for (const { status, state } of refused)
        await expect
          .poll(() => state.answer, { timeout: 4_000 })
          .toContain(`HTTP/1.1 ${status} `);
      expect(refused[0].state.answer).toContain("body_too_large");
      finishing.socket.write("x".repeat(19_999));
      for (const { state } of refused) {
        await expect
          .poll(() => state.closedAfter, { timeout: 9_000 })
          .toBeGreaterThan(4_000);
        expect(state.closedAfter).toBeLessThan(10_000);
      }
    } finally {
      clearInterval(sending);
    }
    expect(finishing.answer).toContain("HTTP/1.1 413 ");
    expect(finishing.closedAfter).toBe(0);
    finishing.socket.write("GET /healthz HTTP/1.1\r\nHost: x\r\n\r\n");
    await expect.poll(() => finishing.answer).toContain('"status":"ok"');
  }, 25_000);

  it("are not read for ever, however fast the rest comes", async () => {
    const socket = connect(doorPath);
    sockets.push(socket);
    let answer = "";
    let closed = false;
    socket.on("error", () => {});
    socket.on("close", () => (closed = true));
    socket.on("data", (chunk) => (answer += chunk.toString()));
    socket.write(
      `POST /api/sign-in HTTP/1.1\r\nHost: x\r\nOrigin: ${owner.origin}\r\nContent-Type: application/json\r\nContent-Length: 100000000000\r\n\r\n`,
    );
    const piece = Buffer.alloc(64 * 1024, "x");
    const pour = () => {
      while (!closed && socket.write(piece));
    };
    socket.on("drain", pour);
    pour();
    await expect.poll(() => closed, { timeout: 9_000 }).toBe(true);
    expect(answer).toContain("body_too_large");
    // The rest is what the buffers on the way can take in.
    expect(socket.bytesWritten - socket.writableLength).toBeLessThan(12 * MB);
  }, 15_000);

  it("leave nothing behind on a connection that goes on", async () => {
    let served: Socket | undefined;
    h.server.once("connection", (socket: Socket) => (served = socket));
    const socket = connect(doorPath);
    sockets.push(socket);
    let answers = "";
    socket.on("data", (chunk) => (answers += chunk.toString()));
    const listening: number[] = [];
    for (let i = 1; i <= 20; i++) {
      // No Origin. The body only comes after the answer.
      socket.write(
        "POST /api/sign-in HTTP/1.1\r\nHost: x\r\nContent-Length: 2\r\n\r\n",
      );
      await expect
        .poll(() => answers.split("origin_not_allowed").length, { interval: 5 })
        .toBe(i + 1);
      socket.write("{}");
      await soon(10);
      listening.push(served!.listenerCount("close"));
    }
    expect(listening).toEqual(listening.map(() => listening[0]));
  });
});

describe("files", () => {
  /** As large as all of the build together. */
  const path = "/assets/all-abcdefgh.woff2";
  const device = (address: string) => ({ "Fly-Client-IP": address });
  const get = async (url: string, headers: Record<string, string>) => {
    const response = await fetch(h.url + url, { headers });
    // What was begun counts, so there is no need to wait for all of it.
    if (response.ok) await response.body!.cancel();
    return { response, text: response.ok ? "" : await response.text() };
  };

  it("reach everyone in an office, and stop for whoever asks without end", async () => {
    await h.destroy();
    door.close();
    const harness = new Harness();
    mkdirSync(join(harness.config.distDir, "assets"));
    writeFileSync(join(harness.config.distDir, path), randomBytes(1.3 * MB));
    await open(harness);

    // Each loads the page, and then all of it again for use without a network.
    const office = device("203.0.113.1");
    for (let person = 0; person < 50; person++)
      for (const each of ["/", path, path])
        expect((await get(each, office)).response.status).toBe(200);
    // Devices asking whether there is an update.
    const { response } = await get("/", office);
    const known = { ...office, "If-None-Match": response.headers.get("etag")! };
    for (let i = 0; i < 200; i++)
      expect((await get("/", known)).response.status).toBe(304);

    let refused;
    for (let i = 0; i < 200 && !refused; i++) {
      const answer = await get(path, office);
      if (answer.response.status !== 200) refused = answer;
    }
    expect(refused!.response.status).toBe(429);
    expect(JSON.parse(refused!.text)).toEqual({ error: "rate_limited" });
    expect(refused!.response.headers.get("retry-after")).toBe("3600");
    expect(refused!.response.headers.get("cache-control")).toBe("no-store");
    expect((await get("/", office)).response.status).toBe(429);

    // Neither anyone else, nor what tells whether the server is well.
    const other = await get(path, device("203.0.113.2"));
    expect(other.response.status).toBe(200);
    expect(other.response.headers.get("cache-control")).toContain("immutable");
    expect((await get("/healthz", office)).response.status).toBe(200);
    expect((await get("/api/session", office)).response.status).toBe(401);
    h.time += HOUR;
    expect((await get("/", office)).response.status).toBe(200);
  }, 30_000);
});

it("lets each account or address have one turn at a time", async () => {
  const turns = new Turns({ maxWaiting: 1 });
  const leave = await turns.enter("a");
  (await turns.enter("b"))();
  let second = false;
  const waiting = turns.enter("a").then((done) => {
    second = true;
    return done;
  });
  await soon(50);
  expect(second).toBe(false);
  await expect(turns.enter("a")).rejects.toMatchObject({ status: 503 });
  leave();
  (await waiting)();
});
