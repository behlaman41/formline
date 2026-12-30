/** What a few accounts that stall, or ask without end, can do to the others. */
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  connect,
  createServer,
  type Server as SocketServer,
  type Socket,
} from "node:net";
import { join } from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type TestContext,
  vi,
} from "vitest";
import { type Place, Room, Turns } from "./limits.ts";
import type { Device } from "./testing/device.ts";
import { Harness, HOUR, MINUTE } from "./testing/harness.ts";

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
beforeEach(({ task }: TestContext) =>
  task.suite?.name === "room" ? undefined : open(new Harness()),
);
afterEach(async ({ task }: TestContext) => {
  if (task.suite?.name === "room") return;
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

describe("uploads that hardly move", () => {
  it("from two accounts hold up nobody else", async () => {
    for (const friend of await friends(2)) stall(friend);
    await soon();
    const [reply, ms] = await timed(owner.put(small, null));
    expect(reply.status).toBe(200);
    expect(ms).toBeLessThan(1_000);
  });

  it("from enough accounts to fill the room have to go, and not a slow phone", async () => {
    const crowd = await friends(5);
    const phone = await h.friend(owner);
    const uploads = crowd.map(stall);
    await soon();
    // 1.7 MB in about 5 seconds, while everyone else tries again and again.
    const text = JSON.stringify({ version: 1, notes: "x".repeat(1_700_000) });
    const slow = begin(
      phone,
      "PUT",
      `If-None-Match: *\r\nContent-Length: ${text.length}\r\n`,
    );
    const step = Math.ceil(text.length / 50);
    const sending = (async () => {
      for (let at = 0; at < text.length; at += step) {
        slow.socket.write(text.slice(at, at + step));
        await soon(100);
      }
    })();
    const again = setInterval(() => {
      for (const [i, { answer, closed }] of uploads.entries())
        if (answer || closed) uploads[i] = stall(crowd[i]);
    }, 100);
    try {
      const [reply, ms] = await timed(owner.put(small, null));
      expect(reply.status).toBe(200);
      expect(ms).toBeLessThan(4_000);
      await sending;
      await expect.poll(() => slow.answer).toContain("HTTP/1.1 200");
    } finally {
      clearInterval(again);
    }
  }, 20_000);

  it("are told to come back when they had to make room", async () => {
    // Two of 5 MB fit, and then there is no room for 4 MB more.
    const uploads = [];
    for (const friend of await friends(2)) {
      uploads.push(stall(friend));
      await soon(100);
    }
    expect((await owner.put({ n: "x".repeat(4 * MB) }, null)).status).toBe(200);
    // The one that had been there longest.
    expect(uploads[0].answer).toContain("HTTP/1.1 503");
    expect(uploads[0].answer).toMatch(/Retry-After: 60\r\n/i);
    expect(uploads[0].answer).toContain('{"error":"busy"}');
    expect(uploads[1].answer).toBe("");
  }, 15_000);
});

describe("downloads", () => {
  it("that hardly move, from three accounts, hold up nobody else", async () => {
    const large = {
      version: 1,
      noise: randomBytes(1_450_000).toString("base64"),
      rest: "x".repeat(4_000_000),
    };
    const crowd = await friends(3);
    for (const friend of crowd)
      expect((await friend.put(large, null)).status).toBe(200);
    await owner.put(small, null);
    const downloads = crowd.map((friend) => begin(friend, "GET"));
    const reading = setInterval(() => {
      for (const { socket } of downloads) {
        socket.resume();
        setTimeout(() => socket.pause(), 1);
      }
    }, 500);
    for (const { socket } of downloads) socket.pause();
    await soon();
    try {
      const [reply, ms] = await timed(owner.get("/api/sync"));
      expect(reply).toMatchObject({ status: 200, body: { data: small } });
      expect(ms).toBeLessThan(4_000);
    } finally {
      clearInterval(reading);
    }
    await expect
      .poll(() => h.lines.filter((line) => /GET .* aborted/.test(line)).length)
      .toBeGreaterThan(0);
  }, 20_000);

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
      await response.arrayBuffer();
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
  }, 30_000);

  it("of what a device already has hardly count", async () => {
    await owner.put(small, null);
    const { revision } = (await owner.get("/api/sync")).body;
    for (let i = 0; i < 500; i++)
      expect(
        (await owner.get("/api/sync", { "If-None-Match": `"${revision}"` }))
          .status,
      ).toBe(304);
  });
});

describe("files", () => {
  /** What the build is made of, by size: 1.3 MB in all. */
  const SIZES = [877, 155, 80, 25, 24, 23, 22, 21, 15, 15, 15, 14, 9, 9, 8];
  const paths = SIZES.map((_, i) => `/assets/part${i}-abcdefgh.woff2`);
  const device = (address: string) => ({ "Fly-Client-IP": address });
  const get = async (path: string, headers: Record<string, string>) => {
    const response = await fetch(h.url + path, { headers });
    return { response, text: await response.text() };
  };

  it("reach everyone in an office, and stop for whoever asks without end", async () => {
    await h.destroy();
    door.close();
    const harness = new Harness();
    mkdirSync(join(harness.config.distDir, "assets"));
    for (const [i, size] of SIZES.entries())
      writeFileSync(
        join(harness.config.distDir, paths[i]),
        randomBytes(size * 1024),
      );
    await open(harness);

    // Each loads the page, and then all of it again for use without a network.
    const office = device("203.0.113.1");
    for (let person = 0; person < 50; person++)
      for (const path of ["/", ...paths, ...paths])
        expect((await get(path, office)).response.status).toBe(200);
    // Devices asking whether there is an update.
    const { response } = await get("/", office);
    const known = { ...office, "If-None-Match": response.headers.get("etag")! };
    for (let i = 0; i < 500; i++)
      expect((await get("/", known)).response.status).toBe(304);

    let refused;
    for (let i = 0; i < 200 && !refused; i++) {
      const answer = await get(paths[0], office);
      if (answer.response.status !== 200) refused = answer;
    }
    expect(refused!.response.status).toBe(429);
    expect(JSON.parse(refused!.text)).toEqual({ error: "rate_limited" });
    expect(refused!.response.headers.get("retry-after")).toBe("3600");
    expect(refused!.response.headers.get("cache-control")).toBe("no-store");
    expect((await get("/", office)).response.status).toBe(429);

    // Neither anyone else, nor what tells whether the server is well.
    const other = await get(paths[0], device("203.0.113.2"));
    expect(other.response.status).toBe(200);
    expect(other.response.headers.get("cache-control")).toContain("immutable");
    expect((await get("/healthz", office)).response.status).toBe(200);
    expect((await get("/api/session", office)).response.status).toBe(401);
    h.time += HOUR;
    expect((await get("/", office)).response.status).toBe(200);
  }, 30_000);
});

describe("room", () => {
  let time = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    time = 0;
  });
  afterEach(() => vi.useRealTimers());
  const pass = async (ms: number) => {
    // In steps, as timers and the clock go together.
    for (let left = ms; left > 0; left -= 100) {
      time += 100;
      await vi.advanceTimersByTimeAsync(100);
    }
  };
  const room = () => new Room(10, () => time);
  /** What became of a request that may have to wait. */
  const watch = (entering: Promise<Place>) => {
    const state: { place?: Place; error?: unknown } = {};
    entering.then(
      (place) => (state.place = place),
      (error: unknown) => (state.error = error),
    );
    return state;
  };

  it("never cuts off someone slow while there is some", async () => {
    const all = room();
    const slow = await all.enter("a", 6);
    await pass(2 * MINUTE);
    await all.enter("b", 4);
    expect(slow.signal.aborted).toBe(false);
  });

  it("lets others finish first, in the order they came if they fit", async () => {
    const all = room();
    const first = await all.enter("a", 6);
    await all.enter("b", 3);
    const large = watch(all.enter("c", 8));
    const little = watch(all.enter("d", 4));
    await pass(1_000);
    expect([large.place, little.place]).toEqual([undefined, undefined]);
    first.leave();
    // Leaving twice frees nothing twice.
    first.leave();
    await pass(100);
    expect(large.place).toBeUndefined();
    expect(little.place).toBeDefined();
  });

  it("is taken from whoever used most of it, also before", async () => {
    const all = room();
    const past = await all.enter("again", 10);
    await pass(MINUTE);
    past.leave();
    const honest = await all.enter("honest", 5);
    await pass(10_000);
    const back = await all.enter("again", 5);
    const next = watch(all.enter("new", 5));
    await pass(2_000);
    expect(next.place).toBeDefined();
    expect(back.signal.reason).toMatchObject({ status: 503, code: "busy" });
    expect(honest.signal.aborted).toBe(false);
    // And it cannot push out anyone who used less.
    const third = watch(all.enter("again", 5));
    await pass(5_000);
    expect(third.error).toMatchObject({ status: 503, code: "busy" });
    expect(honest.signal.aborted).toBe(false);
  });

  it("stays with what has arrived, and is given back in part", async () => {
    const all = room();
    const arrived = await all.enter("a", 10);
    arrived.keep();
    const waiting = watch(all.enter("b", 10));
    await pass(5_000);
    expect(waiting.error).toMatchObject({ status: 503 });
    expect(arrived.signal.aborted).toBe(false);
    arrived.shrink(3);
    await all.enter("c", 7);
  });

  it("is had one at a time by each account or address", async () => {
    const turns = new Turns();
    const leave = await turns.enter("a");
    (await turns.enter("b"))();
    let second = false;
    const waiting = turns.enter("a").then((done) => {
      second = true;
      return done;
    });
    await pass(1_000);
    expect(second).toBe(false);
    leave();
    (await waiting)();
  });
});
