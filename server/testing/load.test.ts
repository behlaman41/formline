/**
 * Runs the real server with a small heap, as on the 256 MB machine, and does
 * what used to exhaust it. Prints the memory it measured.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { codeIn, Device } from "./device.ts";

const ORIGIN = "https://formline.test";
const TOKEN = "t".repeat(40);
/** Of 256 MB. The system and an operator's command need the rest. */
const MAX_MB = 190;

let dir: string;
let child: ChildProcess;
let port: number;
let owner: Device;
let peak = 0;
let sampling: NodeJS.Timeout;

const memory = () =>
  Number(execFileSync("ps", ["-o", "rss=", "-p", `${child.pid}`])) / 1024;

/** Runs `work` and returns the most memory the server used meanwhile, in MB. */
async function measure(name: string, work: () => Promise<unknown>) {
  peak = memory();
  await work();
  peak = Math.max(peak, memory());
  console.log(`${name}: ${Math.round(peak)} MB`);
  expect(child.exitCode).toBe(null);
  expect((await fetch(`${owner.url}/healthz`)).status).toBe(200);
  return peak;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "formline-load-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html>");
  mkdirSync(join(dir, "data"));
  child = spawn(
    process.execPath,
    [
      "--max-old-space-size=128",
      fileURLToPath(new URL("../main.ts", import.meta.url)),
    ],
    {
      env: {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: "0",
        APP_ORIGIN: ORIGIN,
        BOOTSTRAP_TOKEN: TOKEN,
        DIST_DIR: dir,
        DATABASE_PATH: join(dir, "data", "formline.sqlite"),
        TRUST_FLY_PROXY: "1",
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  port = await new Promise((resolve) => {
    let output = "";
    child.stdout!.on("data", (chunk) => {
      output += chunk;
      const [, found] = /listening on .*:(\d+)\n/.exec(output) ?? [];
      if (found) resolve(Number(found));
    });
  });
  owner = new Device(`http://127.0.0.1:${port}`, ORIGIN);
  expect((await owner.join(TOKEN, "Owner")).status).toBe(201);
  sampling = setInterval(() => (peak = Math.max(peak, memory())), 50);
});
afterAll(() => {
  clearInterval(sampling);
  child.kill("SIGKILL");
  rmSync(dir, { recursive: true });
});

it("holds large uploads and downloads, a few at a time", async () => {
  // The largest document there can be, before and after compression.
  const big = JSON.stringify({
    version: 1,
    noise: randomBytes(1_450_000).toString("base64"),
    rest: "x".repeat(4_350_000),
  });
  // Each account transfers one at a time, so it takes several to fill it up.
  const people = [owner];
  for (let i = 1; i < 12; i++) {
    const { body } = await owner.send("POST", "/api/invites", {});
    const friend = new Device(owner.url, ORIGIN);
    friend.headers = { "Fly-Client-IP": `198.51.100.${i}` };
    expect((await friend.join(codeIn(body.link), `No ${i}`)).status).toBe(201);
    people.push(friend);
  }
  await measure("idle", async () => {});
  await measure("one upload of 6 MB", async () => {
    expect((await owner.put(big, null)).status).toBe(200);
  });
  const uploads = await measure("12 uploads of 6 MB at once", async () => {
    const replies = await Promise.all(
      people.map((person) => person.put(big, null)),
    );
    const statuses = replies.map(({ status }) => status);
    expect(statuses.filter((status) => status === 200).length).toBeGreaterThan(
      1,
    );
    for (const status of statuses) expect([200, 412, 503]).toContain(status);
  });
  expect(uploads).toBeLessThan(MAX_MB);
  for (const person of people) await person.put(big, null);

  // JSON.parse would need far more than the heap for one of these.
  const tiny = `{"a":[${"[],".repeat(2_090_000)}0]}`;
  const parsed = await measure("12 uploads of tiny arrays", async () => {
    const replies = await Promise.all(
      people.map((person) => person.put(tiny, "none")),
    );
    for (const { status } of replies) expect([412, 503]).toContain(status);
  });
  expect(parsed).toBeLessThan(MAX_MB);

  const downloads = await measure("48 downloads at once", async () => {
    const replies = await Promise.all(
      Array.from({ length: 48 }, (_, i) =>
        fetch(`${owner.url}/api/sync`, {
          headers: {
            Cookie: people[i % 12].cookie,
            "Formline-Account": people[i % 12].account!,
          },
        }).then(async (response) => {
          for await (const _chunk of response.body!);
          return response.status;
        }),
      ),
    );
    expect(replies).toContain(200);
    for (const status of replies) expect([200, 503]).toContain(status);
  });
  expect(downloads).toBeLessThan(MAX_MB);

  // Nearly all of it, so that it is really held, and then nothing more.
  const stalling = await measure(
    "11 uploads that stop at the end",
    async () => {
      const sockets = people.slice(1).map((person) => {
        const socket = connect(port, "127.0.0.1");
        socket.on("error", () => {});
        socket.write(
          `PUT /api/sync HTTP/1.1\r\nHost: x\r\nFly-Client-IP: ${person.headers["Fly-Client-IP"]}\r\nCookie: ${person.cookie}\r\nFormline-Account: ${person.account}\r\nOrigin: ${ORIGIN}\r\nContent-Type: application/json\r\nIf-None-Match: *\r\nContent-Length: ${big.length}\r\n\r\n${big.slice(0, -100)}`,
        );
        return socket;
      });
      await new Promise((done) => setTimeout(done, 1_000));
      expect((await owner.put(big, "none")).status).toBe(412);
      for (const socket of sockets) socket.destroy();
    },
  );
  expect(stalling).toBeLessThan(MAX_MB);

  const reading = await measure("12 downloads that nobody reads", async () => {
    const sockets = people.map((person) => {
      const socket = connect(port, "127.0.0.1");
      socket.on("error", () => {});
      socket.pause();
      socket.write(
        `GET /api/sync HTTP/1.1\r\nHost: x\r\nCookie: ${person.cookie}\r\nFormline-Account: ${person.account}\r\n\r\n`,
      );
      return socket;
    });
    await new Promise((done) => setTimeout(done, 1_000));
    for (const socket of sockets) socket.destroy();
  });
  expect(reading).toBeLessThan(MAX_MB);
}, 90_000);

it("does not hold what is sent after a refusal", async () => {
  const pouring = await measure("20 strangers who go on for 6 s", async () => {
    let closed = 0;
    const piece = Buffer.alloc(64 * 1024, "x");
    for (let i = 0; i < 20; i++) {
      const socket = connect(port, "127.0.0.1");
      socket.on("error", () => {});
      socket.on("close", () => closed++);
      socket.write(
        `POST /api/sign-in HTTP/1.1\r\nHost: x\r\nFly-Client-IP: 10.9.0.${i}\r\nOrigin: ${ORIGIN}\r\nContent-Type: application/json\r\nContent-Length: 100000000000\r\n\r\n`,
      );
      const pour = () => {
        while (!socket.destroyed && socket.write(piece));
      };
      socket.on("drain", pour);
      pour();
    }
    await expect.poll(() => closed, { timeout: 10_000 }).toBe(20);
  });
  expect(pouring).toBeLessThan(MAX_MB);
}, 20_000);

it("does not hold what thousands of strangers send", async () => {
  const open: Socket[] = [];
  let closed = 0;
  const worst = await measure("3000 strangers, each with 60 KB", async () => {
    for (let i = 0; i < 3_000; i++) {
      const socket = connect(port, "127.0.0.1");
      socket.on("error", () => {});
      socket.on("close", () => closed++);
      socket.write(
        `POST /api/sign-in HTTP/1.1\r\nHost: x\r\nFly-Client-IP: 10.0.${i >> 8}.${i & 255}\r\nOrigin: ${ORIGIN}\r\nContent-Type: application/json\r\nContent-Length: 16000\r\n\r\n${"x".repeat(15_000)}`,
      );
      open.push(socket);
      if (i % 100 === 0) await new Promise((done) => setTimeout(done, 20));
    }
    await expect.poll(() => closed, { timeout: 10_000 }).toBeGreaterThan(2_700);
    for (const socket of open) socket.destroy();
    await new Promise((done) => setTimeout(done, 300));
  });
  expect(worst).toBeLessThan(MAX_MB);
}, 60_000);
