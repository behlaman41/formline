import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { type IncomingMessage, request } from "node:http";
import { connect } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clientAddress } from "./http.ts";
import { Gate } from "./limits.ts";
import { deviceLabel } from "./sessions.ts";
import { codeIn, type Device } from "./testing/device.ts";
import { Harness, HOUR, MINUTE, ORIGIN, TOKEN } from "./testing/harness.ts";

let h: Harness;
beforeEach(async () => {
  h = await new Harness().start();
});
afterEach(() => h.destroy());

describe("requests that change something", () => {
  it.each([
    null,
    "https://evil.example",
    "null",
    `${ORIGIN}/`,
    `${ORIGIN}:443`,
  ])("are refused from the origin %s", async (origin) => {
    const owner = await h.owner();
    for (const [method, path] of [
      ["POST", "/api/sign-in/options"],
      ["POST", "/api/join/options"],
      ["POST", "/api/join/invite"],
      ["PUT", "/api/sync"],
      ["DELETE", "/api/session"],
      ["PATCH", "/api/account"],
    ])
      expect(
        await owner.send(method, path, {}, { Origin: origin }),
      ).toMatchObject({ status: 403, body: { error: "origin_not_allowed" } });
    expect((await owner.get("/api/session")).status).toBe(200);
  });

  it.each([
    null,
    "text/plain",
    "application/x-www-form-urlencoded",
    "application/jsonp",
  ])("are refused with the content type %s", async (type) => {
    const owner = await h.owner();
    // A Buffer body, so fetch does not add a type of its own.
    const body = Buffer.from("{}");
    for (const [method, path] of [
      ["DELETE", "/api/sessions"],
      ["POST", "/api/join/invite"],
    ])
      expect(
        await owner.send(method, path, body, { "Content-Type": type }),
      ).toMatchObject({ status: 415, body: { error: "json_required" } });
    expect((await owner.get("/api/session")).status).toBe(200);
  });

  it("may name a charset", async () => {
    const reply = await h.device().send("POST", "/api/sign-in/options", "{}", {
      "Content-Type": "Application/JSON; charset=utf-8",
    });
    expect(reply.status).toBe(200);
  });

  it("have a small body unless they are a sync", async () => {
    expect(
      await h.device().send("POST", "/api/join/options", {
        code: "x".repeat(17_000),
      }),
    ).toMatchObject({ status: 413, body: { maxBytes: 16_384 } });
    expect(
      await h.device().send("POST", "/api/join/options", "nope"),
    ).toMatchObject({ status: 400, body: { error: "malformed_json" } });
  });
});

describe("every API answer", () => {
  it("is private, uncached, and never shared with other sites", async () => {
    const owner = await h.owner();
    await owner.put({ version: 1 }, null);
    const replies = [
      await owner.get("/api/session", { Origin: "https://evil.example" }),
      await owner.get("/api/sync"),
      await owner.get("/api/nothing"),
      await owner.send("DELETE", "/api/session"),
      await owner.get("/api/session"),
      await owner.send("OPTIONS", "/api/sync", undefined, {
        "Access-Control-Request-Method": "PUT",
      }),
    ];
    expect(replies.map(({ status }) => status)).toEqual([
      200, 200, 404, 204, 401, 405,
    ]);
    for (const { headers } of replies) {
      expect(headers.get("cache-control")).toBe("no-store");
      expect(headers.get("content-security-policy")).toContain("'self'");
      expect(headers.get("cross-origin-resource-policy")).toBe("same-origin");
      expect(
        [...headers.keys()].filter((name) => name.startsWith("access-control")),
      ).toEqual([]);
    }
    expect(replies[5].headers.get("allow")).toBe("GET, PUT");
  });
});

describe("limits", () => {
  const badCode = (device: Device, path = "/api/join/options") =>
    device.send("POST", path, {
      code: "A".repeat(27),
      displayName: "Me",
    });

  it("lock an address out after ten bad codes, even with a good one", async () => {
    const code = await h.invite(await h.owner());
    const guesser = h.device();
    for (let i = 0; i < 10; i++) {
      const path = i % 2 ? "/api/join/options" : "/api/recover/options";
      expect((await badCode(guesser, path)).status).toBe(404);
    }
    const locked = await guesser.join(code, "Me");
    expect(locked).toMatchObject({
      status: 429,
      body: { error: "rate_limited" },
    });
    expect(locked.headers.get("retry-after")).toBe("900");
    h.time += 10 * MINUTE;
    expect((await guesser.join(code, "Me")).headers.get("retry-after")).toBe(
      "300",
    );
    // Someone else is not affected, and the lock ends by itself.
    expect((await badCode(h.device())).status).toBe(404);
    h.time += 5 * MINUTE;
    expect((await guesser.join(code, "Me")).status).toBe(201);
  });

  it("count attempts on one code from many addresses", async () => {
    const code = await h.invite(await h.owner());
    const start = () =>
      h.device().send("POST", "/api/join/options", { code, displayName: "Me" });
    for (let i = 0; i < 20; i++) expect((await start()).status).toBe(200);
    expect((await start()).status).toBe(429);
    h.time += 15 * MINUTE;
    expect((await start()).status).toBe(200);
  });

  it("slow down one address", async () => {
    const device = h.device();
    const start = () => device.send("POST", "/api/sign-in/options", {});
    for (let i = 0; i < 120; i++) expect((await start()).status).toBe(200);
    expect(await start()).toMatchObject({ status: 429 });
    h.time += 10 * MINUTE;
    expect((await start()).status).toBe(200);
  });

  it("stop forged sign-ins to one account from many addresses", async () => {
    const owner = await h.owner();
    const attempt = (forged: boolean) =>
      h
        .device(owner.authenticator)
        .signIn(forged ? { rpId: "evil.example" } : {});
    for (let i = 0; i < 10; i++) expect((await attempt(true)).status).toBe(401);
    expect((await attempt(false)).status).toBe(429);
    // The devices already signed in carry on.
    expect((await owner.get("/api/session")).status).toBe(200);
    h.time += 15 * MINUTE;
    expect((await attempt(false)).status).toBe(200);
  });

  it("stop forged sign-ins from one address", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const third = await h.friend(owner);
    const device = h.device();
    const attempt = (as: Device, forged: boolean) => {
      device.authenticator = as.authenticator;
      return device.signIn(forged ? { rpId: "evil.example" } : {});
    };
    for (let i = 0; i < 20; i++)
      expect((await attempt(i % 2 ? owner : friend, true)).status).toBe(401);
    expect((await attempt(third, false)).status).toBe(429);
  });

  it("bound how many recovery links an account can get", async () => {
    const owner = await h.owner();
    const { id } = (await owner.get("/api/session")).body.account;
    const make = () => owner.send("POST", `/api/accounts/${id}/recovery`, {});
    for (let i = 0; i < 10; i++) expect((await make()).status).toBe(201);
    expect((await make()).status).toBe(429);
    h.time += HOUR;
    await owner.verify();
    expect((await make()).status).toBe(201);
  });

  it("bound uploads per account, before reading them", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    let known: string | null = null;
    for (let i = 0; i < 60; i++) {
      const { status, body } = await owner.put({ i }, known);
      expect(status).toBe(200);
      known = body.revision;
    }
    const phone = await h.another(owner);
    const refused = await phone.put({ i: 60 }, known);
    expect(refused).toMatchObject({
      status: 429,
      body: { error: "rate_limited" },
    });
    expect(refused.headers.get("retry-after")).toBe("3600");
    expect((await friend.put({ i: 0 }, null)).status).toBe(200);
    expect((await phone.get("/api/sync")).body.data).toEqual({ i: 59 });
    h.time += HOUR;
    expect((await phone.put({ i: 60 }, known)).status).toBe(200);
  });

  it("answer a stranger before the body has arrived", async () => {
    const { port } = new URL(h.url);
    const head = (address: string) =>
      new Promise<number>((resolve, reject) => {
        const upload = request({
          port,
          method: "POST",
          path: "/api/sign-in",
          headers: {
            "Fly-Client-IP": address,
            Origin: ORIGIN,
            "Content-Type": "application/json",
            "Content-Length": 16_000,
          },
        });
        upload.on("response", (response) => {
          resolve(response.statusCode!);
          upload.destroy();
        });
        upload.on("error", reject);
        upload.flushHeaders();
        setTimeout(() => resolve(0), 300);
      });
    expect(await head("203.0.113.1")).toBe(0);
    const device = h.device();
    device.headers["Fly-Client-IP"] = "203.0.113.1";
    for (let i = 0; i < 119; i++)
      await device.send("POST", "/api/sign-in/options", {});
    expect(await head("203.0.113.1")).toBe(429);
  });

  it("close the connection of someone who sends too slowly", async () => {
    const { port } = new URL(h.url);
    const socket = connect(Number(port), "127.0.0.1");
    const started = performance.now();
    socket.on("error", () => {});
    socket.write(
      `POST /api/sign-in HTTP/1.1\r\nHost: x\r\nOrigin: ${ORIGIN}\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{`,
    );
    await once(socket, "close");
    expect(performance.now() - started).toBeGreaterThan(14_000);
  }, 20_000);

  it("ignore Fly-Client-IP unless told to trust it", async () => {
    const direct = await new Harness({ TRUST_FLY_PROXY: "0" }).start();
    for (let i = 0; i < 10; i++) await badCode(direct.device());
    expect((await badCode(direct.device())).status).toBe(429);
    await direct.destroy();
  });

  it("let only so many tasks run at once", async () => {
    const gate = new Gate(2, { maxWaiting: 1, waitMs: 40 });
    const leave = await gate.enter();
    const leaveToo = await gate.enter();
    const third = gate.enter();
    const busy = { status: 503, code: "busy" };
    await expect(gate.enter()).rejects.toMatchObject(busy);
    leave();
    const leaveThird = await third;
    await expect(gate.enter()).rejects.toMatchObject(busy);
    leaveToo();
    leaveThird();
    (await gate.enter())();
  });

  it.each([
    [true, "203.0.113.9", "203.0.113.9"],
    [true, "2001:db8:1:2:3:4:5:6", "2001:db8:1:2"],
    [true, "2001:db8::1", "2001:db8:0:0"],
    [true, "::1", "0:0:0:0"],
    [true, "garbage", "10.0.0.1"],
    [true, undefined, "10.0.0.1"],
    [false, "203.0.113.9", "10.0.0.1"],
  ])("trust=%s, header %s counts as %s", (trust, header, expected) => {
    const request = {
      headers: { "fly-client-ip": header },
      socket: { remoteAddress: "::ffff:10.0.0.1" },
    } as unknown as IncomingMessage;
    expect(clientAddress(request, trust)).toBe(expected);
  });
});

it("keeps every secret out of the log", async () => {
  const secrets: string[] = [TOKEN];
  // Not words, which could also be in the path of this checkout. A stack in the
  // log names that.
  const [name, noted] = [1, 2].map(() => randomBytes(4).toString("hex"));
  const note = (device: Device) => secrets.push(device.cookie.split("=")[1]);
  const owner = await h.owner();
  note(owner);
  const code = await h.invite(owner);
  const friend = h.device();
  await friend.send("POST", "/api/join/invite", { code });
  await friend.join(code, `${name} Name`);
  note(friend);
  const { id } = (await friend.get("/api/session")).body.account;
  const { link } = (
    await owner.send("POST", `/api/accounts/${id}/recovery`, {})
  ).body;
  await friend.recover(codeIn(link));
  note(friend);
  const begun = await friend.send("POST", "/api/sign-in/options", {});
  const response = friend.authenticator.get(begun.body.options, {
    origin: "https://evil.example",
  });
  await friend.send("POST", "/api/sign-in", { response });
  await friend.put({ version: 1, note: `${noted} training note` }, null);
  h.db.exec("PRAGMA query_only = ON");
  expect(
    await friend.put({ note: `${noted} training note` }, "1.x"),
  ).toMatchObject({ status: 503, body: { error: "storage_unavailable" } });
  h.db.exec("PRAGMA query_only = OFF");
  await friend.put(`{"note":"${noted} broken note`, null);
  await friend.get(`/api/session?token=${friend.cookie}`);
  // An unexpected failure logs its stack, which must not quote data either.
  h.db.exec("ALTER TABLE sync_revisions RENAME TO gone");
  expect(
    await friend.put({ version: 1, note: `${noted} training note` }, "1.x"),
  ).toMatchObject({ status: 500, body: { error: "internal_error" } });
  h.db.exec("ALTER TABLE gone RENAME TO sync_revisions");

  secrets.push(
    code,
    codeIn(link),
    begun.body.options.challenge,
    response.id,
    response.response.signature,
    response.response.clientDataJSON,
    name,
    noted,
    "evil.example",
    "198.51.100",
    "token=",
  );
  await expect.poll(() => h.lines.length).toBeGreaterThan(15);
  const log = h.lines.join("\n");
  expect(log).toContain("Error in PUT /api/sync");
  for (const secret of secrets) {
    expect(secret.length).toBeGreaterThan(5);
    expect(log).not.toContain(secret);
  }
});

it.each([
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15",
    "Safari on Mac",
  ],
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
    "Edge on Windows",
  ],
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1",
    "Chrome on iPhone",
  ],
  [
    "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
    "Firefox on Linux",
  ],
  ["<script>alert(1)</script>", "Unknown device"],
  [undefined, "Unknown device"],
])("names the device %s", (userAgent, label) => {
  expect(deviceLabel(userAgent)).toBe(label);
});
