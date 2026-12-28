import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from "node:crypto";
import { createServer, request, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encrypt, type Subscription, Vapid, validKeys } from "./push-crypto.ts";
import {
  allowedEndpoint,
  type Message,
  type Outcome,
  sender,
} from "./push-send.ts";
import { LOOK_AHEAD, MAX_DEVICES } from "./push.ts";
import type { Device } from "./testing/device.ts";
import { DAY, Harness, HOUR, MINUTE } from "./testing/harness.ts";

const SECOND = 1_000;
const TICK = "tick-token-for-tests-0123456789-0123";
const newKey = () => randomBytes(32).toString("base64url");
const from = (text: string) => Buffer.from(text, "base64url");

/** What a browser hands over when it subscribes. */
function browser(name: string, host = "fcm.googleapis.com") {
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  const auth = randomBytes(16);
  return {
    keys,
    auth,
    subscription: {
      endpoint: `https://${host}/fcm/send/${name}`,
      p256dh: keys.getPublicKey("base64url"),
      auth: auth.toString("base64url"),
    },
  };
}

describe("the encryption", () => {
  it("gives the bytes of the example in RFC 8291", () => {
    const body = encrypt(
      "When I grow up, I want to be a watermelon",
      {
        p256dh:
          "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        auth: "BTBZMqHH6r4Tts7J_aSIgg",
      },
      {
        salt: from("DGv6ra1nlYgDCS1FRnbzlw"),
        privateKey: from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
      },
    );
    expect(body.toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("can only be opened by the browser it is for", () => {
    const { keys, auth, subscription } = browser("a");
    const body = encrypt("Rest over · 60 kg", subscription);
    const [salt, ours, sealed] = [
      body.subarray(0, 16),
      body.subarray(21, 86),
      body.subarray(86),
    ];
    const derive = (key: Buffer, by: Buffer, info: Buffer, length: number) =>
      Buffer.from(hkdfSync("sha256", key, by, info, length));
    const material = derive(
      keys.computeSecret(ours),
      auth,
      Buffer.concat([
        Buffer.from("WebPush: info\0"),
        keys.getPublicKey(),
        ours,
      ]),
      32,
    );
    const open = createDecipheriv(
      "aes-128-gcm",
      derive(material, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
      derive(material, salt, Buffer.from("Content-Encoding: nonce\0"), 12),
    );
    open.setAuthTag(sealed.subarray(-16));
    const plain = Buffer.concat([
      open.update(sealed.subarray(0, -16)),
      open.final(),
    ]);
    expect(plain.toString()).toBe("Rest over · 60 kg\x02");
    // Never the same bytes twice, even for the same words.
    expect(encrypt("Rest over · 60 kg", subscription)).not.toEqual(body);
  });

  it("refuses keys that are no keys", () => {
    const { subscription: good } = browser("a");
    expect(validKeys(good.p256dh, good.auth)).toBe(true);
    // The right length, but not on the curve.
    const off = Buffer.alloc(65, 1);
    off[0] = 4;
    expect(validKeys(off.toString("base64url"), good.auth)).toBe(false);
    expect(validKeys(good.p256dh.slice(1), good.auth)).toBe(false);
    expect(validKeys(good.p256dh, "short")).toBe(false);
  });

  it("signs for one push service, with a key made from the private one", () => {
    const vapid = new Vapid(newKey(), "https://formline.test");
    const at = Date.parse("2027-01-10T12:00:00Z");
    const header = vapid.authorization("https://web.push.apple.com/x", at);
    const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
    expect(key).toBe(vapid.publicKey);
    const [head, claims, signature] = token.split(".");
    expect(JSON.parse(from(claims).toString())).toEqual({
      aud: "https://web.push.apple.com",
      exp: at / 1000 + 12 * 3600,
      sub: "https://formline.test",
    });
    const point = from(key);
    const publicKey = createPublicKey({
      format: "jwk",
      key: {
        kty: "EC",
        crv: "P-256",
        x: point.subarray(1, 33).toString("base64url"),
        y: point.subarray(33).toString("base64url"),
      },
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${head}.${claims}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        from(signature),
      ),
    ).toBe(true);
    // Reused for hours, as Apple asks.
    expect(vapid.authorization("https://web.push.apple.com/y", at + HOUR)).toBe(
      header,
    );
    expect(
      vapid.authorization("https://web.push.apple.com/y", at + 7 * HOUR),
    ).not.toBe(header);
    expect(() => new Vapid("A".repeat(43), "x")).toThrow("not a key for P-256");
  });
});

describe("the push services", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://web.push.apple.com/QOTx",
    "https://updates.push.services.mozilla.com/wpush/v2/x",
    "https://wns2-by3p.notify.windows.com/w/?token=x",
  ])("accept %s", (url) => expect(allowedEndpoint(url)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://user@fcm.googleapis.com/x",
    "https://fcm.googleapis.com@127.0.0.1/x",
    "https://fcm.googleapis.com.evil.test/x",
    "https://evilpush.apple.com/x",
    "https://push.apple.com.evil.test/x",
    "https://storage.googleapis.com/x",
    "https://127.0.0.1/x",
    "https://[fdaa::3]/x",
    "https://formline.internal/x",
    "file:///etc/passwd",
    "//fcm.googleapis.com/x",
    `https://fcm.googleapis.com/${"x".repeat(1024)}`,
    "",
    null,
    { toString: () => "https://fcm.googleapis.com/x" },
  ])("are not %s", (url) => expect(allowedEndpoint(url)).toBe(false));

  /** One answer from a server that listens here, over plain HTTP. */
  async function answer(listener: RequestListener, timeoutMs = 5_000) {
    const server = createServer(listener);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    const send = sender(
      new Vapid(newKey(), "https://formline.test"),
      Date.now,
      {
        request: request as never,
        timeoutMs,
      },
    );
    const to = {
      ...browser("a").subscription,
      endpoint: `http://127.0.0.1:${port}/x`,
    };
    try {
      return await send(
        to,
        { topic: "rest", text: "hello", ttlSeconds: 59.6 },
        new AbortController().signal,
      );
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }

  it("get the headers they need", async () => {
    let seen: Record<string, unknown> = {};
    const { outcome } = await answer((request, response) => {
      seen = { method: request.method, ...request.headers };
      request.resume().on("end", () => response.writeHead(201).end());
    });
    expect(outcome).toBe("sent");
    expect(seen).toMatchObject({
      method: "POST",
      "content-encoding": "aes128gcm",
      ttl: "60",
      topic: "rest",
      urgency: "high",
      authorization: expect.stringMatching(/^vapid t=.+, k=.+$/),
    });
  });

  it.each<[number, Outcome]>([
    [201, "sent"],
    [404, "gone"],
    [410, "gone"],
    [429, "later"],
    [503, "later"],
    [400, "refused"],
    [403, "refused"],
  ])("answer %s, which means %s", async (status, outcome) => {
    const result = await answer((_, response) =>
      response.writeHead(status).end(),
    );
    expect(result).toEqual({ outcome, detail: String(status) });
  });

  it("cannot send the server elsewhere, keep it waiting or fill its memory", async () => {
    let followed = false;
    const moved = await answer((request, response) => {
      if (request.url !== "/x") followed = true;
      response.writeHead(307, { Location: "/elsewhere" }).end();
    });
    expect(moved.outcome).toBe("refused");
    expect(followed).toBe(false);

    const started = performance.now();
    expect((await answer(() => {}, 200)).outcome).toBe("later");
    expect(performance.now() - started).toBeLessThan(3_000);

    let written = 0;
    const endless = await answer((_, response) => {
      response.writeHead(201);
      const more = () => {
        while (!response.destroyed && written < 1e9) {
          written += 65_536;
          if (!response.write(Buffer.alloc(65_536))) break;
        }
      };
      response.on("drain", more);
      more();
    });
    expect(endless.outcome).toBe("sent");
    // No more than the system's own buffers took.
    expect(written).toBeLessThan(20e6);
  });
});

describe("notifications", () => {
  let h: Harness;
  let owner: Device;
  let sent: (Message & { to: string; data: Record<string, string> })[];
  let outcome: (to: Subscription) => Outcome;

  beforeEach(async () => {
    sent = [];
    outcome = () => "sent";
    h = new Harness({ VAPID_PRIVATE_KEY: newKey(), PUSH_TICK_TOKEN: TICK });
    h.send = async (to, message) => {
      sent.push({
        ...message,
        to: to.endpoint.split("/").at(-1)!,
        data: JSON.parse(message.text),
      });
      return { outcome: outcome(to), detail: "" };
    };
    await h.start();
    owner = await h.owner();
  });
  afterEach(() => h.destroy());

  const iso = (after: number) => new Date(h.time + after).toISOString();
  const turnOn = (device: Device, name: string, more: object = {}) =>
    device.send("PUT", "/api/push/device", {
      ...browser(name).subscription,
      rest: true,
      reminder: true,
      ...more,
    });
  const item = (after: number, title = "Rest over") => ({
    when: iso(after),
    title,
    body: "Bench press · 60 kg × 8",
    open: "#/workout",
  });
  const put = (device: Device, kind: string, items: unknown, now = iso(0)) =>
    device.send("PUT", `/api/push/items/${kind}`, { now, items });
  /** Lets time pass and sends what is due then. */
  const pass = async (ms: number) => {
    h.time += ms;
    await h.push!.deliver();
  };

  it("are not there without a key", async () => {
    const bare = await new Harness().start();
    try {
      const device = await bare.owner();
      expect((await device.get("/api/push")).body).toEqual({ key: null });
      expect((await turnOn(device, "a")).status).toBe(404);
      expect((await device.get("/api/push/tick")).status).toBe(404);
      expect((await device.get("/api/push/awake")).status).toBe(404);
    } finally {
      await bare.destroy();
    }
  });

  it("need a session, and the site's own origin", async () => {
    const stranger = h.device();
    expect((await stranger.get("/api/push")).status).toBe(401);
    expect((await turnOn(stranger, "a")).status).toBe(401);
    expect((await put(stranger, "rest", [])).status).toBe(401);
    const elsewhere = await owner.send(
      "PUT",
      "/api/push/device",
      {},
      { Origin: "https://evil.test" },
    );
    expect(elsewhere.status).toBe(403);
  });

  it("are off until turned on, for each device", async () => {
    const off = (await owner.get("/api/push")).body;
    expect(off).toEqual({
      key: h.push!.publicKey,
      device: null,
      reminders: false,
      reminderAt: null,
    });
    const on = await turnOn(owner, "a", { rest: false, reminderAt: 1050 });
    expect(on.body).toMatchObject({
      device: { rest: false, reminder: true },
      reminders: true,
      reminderAt: 1050,
    });
    // Renewing it leaves the time as it was.
    expect((await turnOn(owner, "a")).body.reminderAt).toBe(1050);
    const second = await h.another(owner);
    expect((await second.get("/api/push")).body).toMatchObject({
      device: null,
      reminders: true,
      reminderAt: 1050,
    });
    const gone = await owner.send("DELETE", "/api/push/device");
    expect(gone.body).toMatchObject({
      device: null,
      reminders: false,
      reminderAt: 1050,
    });
  });

  it.each([
    [
      "an unknown push service",
      { endpoint: "https://evil.test/x" },
      "push_service_unknown",
    ],
    [
      "our own machine",
      { endpoint: "http://127.0.0.1:8080/" },
      "push_service_unknown",
    ],
    ["a broken key", { p256dh: "x" }, "invalid_subscription"],
    [
      "neither switch",
      { rest: false, reminder: false },
      "invalid_subscription",
    ],
    ["no real time", { reminderAt: 1440 }, "invalid_subscription"],
  ])("cannot be sent to %s", async (_, change, error) => {
    const answer = await turnOn(owner, "a", change);
    expect([answer.status, answer.body.error]).toEqual([400, error]);
    expect(h.count("push_devices")).toBe(0);
  });

  it("arrive when they are due, once, on the phone that rests", async () => {
    const laptop = await h.another(owner);
    await turnOn(owner, "phone");
    await turnOn(laptop, "laptop");
    expect((await put(owner, "rest", [item(2 * MINUTE)])).status).toBe(204);
    await pass(2 * MINUTE - 1);
    expect(sent).toEqual([]);
    await pass(1);
    await pass(1);
    expect(sent).toMatchObject([
      {
        to: "phone",
        topic: "rest",
        ttlSeconds: 60,
        data: {
          kind: "rest",
          title: "Rest over",
          body: "Bench press · 60 kg × 8",
          open: "#/workout",
        },
      },
    ]);
    expect(h.count("push_items")).toBe(0);
  });

  it("are replaced by the next rest, and cancelled by an empty list", async () => {
    await turnOn(owner, "phone");
    await put(owner, "rest", [item(MINUTE)]);
    await put(owner, "rest", [item(2 * MINUTE, "Later")]);
    await pass(MINUTE);
    expect(sent).toEqual([]);
    await put(owner, "rest", []);
    await pass(MINUTE);
    expect(sent).toEqual([]);
  });

  it("remind every device that wants it", async () => {
    const laptop = await h.another(owner);
    await turnOn(owner, "phone");
    await turnOn(laptop, "laptop", { rest: false });
    const tablet = await h.another(owner);
    await turnOn(tablet, "tablet", { reminder: false });
    // Any device can bring the list up to date, also one without notifications.
    const desk = await h.another(owner);
    expect(
      (await put(desk, "reminder", [item(HOUR, "Upper · 59 min")])).status,
    ).toBe(204);
    await pass(HOUR);
    expect(sent.map(({ to }) => to).sort()).toEqual(["laptop", "phone"]);
    // The last one that turns them off takes the list along.
    await put(owner, "reminder", [item(HOUR), item(DAY)]);
    await turnOn(owner, "phone", { reminder: false });
    expect(h.count("push_items")).toBe(2);
    await laptop.send("DELETE", "/api/push/device");
    expect(h.count("push_items")).toBe(0);
    expect((await put(desk, "reminder", [item(HOUR)])).body.error).toBe(
      "not_subscribed",
    );
  });

  it("are dropped when they are too late to help", async () => {
    await turnOn(owner, "phone");
    await put(owner, "rest", [item(MINUTE)]);
    await put(owner, "reminder", [item(MINUTE, "Upper")]);
    // The machine was off meanwhile.
    await pass(MINUTE + 61 * SECOND);
    expect(sent.map(({ data }) => data.title)).toEqual(["Upper"]);
    expect(sent[0].ttlSeconds).toBe(3600 - 61);
    await put(owner, "reminder", [item(MINUTE, "Upper")]);
    await pass(MINUTE + HOUR + 1);
    expect(sent).toHaveLength(1);
    expect(h.count("push_items")).toBe(0);
  });

  it("survive a restart", async () => {
    await turnOn(owner, "phone");
    await put(owner, "rest", [item(MINUTE)]);
    await h.stop();
    await h.start();
    await pass(MINUTE + 5 * SECOND);
    expect(sent).toHaveLength(1);
  });

  it("are tried again while the push service is away, only where it failed", async () => {
    const laptop = await h.another(owner);
    await turnOn(owner, "phone");
    await turnOn(laptop, "laptop");
    await put(owner, "reminder", [item(0, "Upper")]);
    outcome = ({ endpoint }) => (endpoint.endsWith("phone") ? "later" : "sent");
    await pass(0);
    expect(sent.map(({ to }) => to).sort()).toEqual(["laptop", "phone"]);
    await pass(4 * SECOND);
    expect(sent).toHaveLength(2);
    outcome = () => "sent";
    await pass(SECOND);
    expect(sent.slice(2).map(({ to }) => to)).toEqual(["phone"]);
    await pass(HOUR);
    expect(sent).toHaveLength(3);
  });

  it("forget a browser that is not subscribed any more", async () => {
    await turnOn(owner, "phone");
    await put(owner, "rest", [item(0)]);
    outcome = () => "gone";
    await pass(0);
    expect((await owner.get("/api/push")).body.device).toBeNull();
    expect(h.count("push_items")).toBe(0);
    expect((await put(owner, "rest", [item(MINUTE)])).body.error).toBe(
      "not_subscribed",
    );
  });

  it("end with the session, wherever it was ended", async () => {
    const laptop = await h.another(owner);
    await turnOn(laptop, "laptop");
    await put(laptop, "rest", [item(MINUTE)]);
    const { sessions } = (await owner.get("/api/sessions")).body;
    const other = sessions.find(
      ({ current }: { current: boolean }) => !current,
    );
    await owner.send("DELETE", `/api/sessions/${other.id}`);
    expect(h.count("push_devices") + h.count("push_items")).toBe(0);
    await turnOn(owner, "phone");
    await owner.send("DELETE", "/api/session");
    expect(h.count("push_devices")).toBe(0);
  });

  it("follow the browser to whoever signs in there next", async () => {
    const friend = await h.friend(owner);
    const { subscription } = browser("shared");
    const on = { ...subscription, rest: true, reminder: true };
    await owner.send("PUT", "/api/push/device", on);
    await put(owner, "rest", [item(MINUTE)]);
    await friend.send("PUT", "/api/push/device", on);
    await pass(MINUTE);
    expect(sent).toEqual([]);
    expect((await owner.get("/api/push")).body.device).toBeNull();
    expect((await friend.get("/api/push")).body.device).not.toBeNull();
  });

  it("stay between a person and their own devices", async () => {
    const friend = await h.friend(owner);
    await turnOn(owner, "mine");
    await turnOn(friend, "theirs");
    await put(friend, "reminder", [item(0, "Theirs")]);
    await put(owner, "reminder", []);
    await pass(0);
    expect(sent.map(({ to }) => to)).toEqual(["theirs"]);
  });

  it("keep a limited number of devices, and the one in hand", async () => {
    await turnOn(owner, "first");
    for (let i = 0; i < MAX_DEVICES; i++) {
      h.time += SECOND;
      await turnOn(await h.another(owner), `more${i}`);
    }
    expect(h.count("push_devices")).toBe(MAX_DEVICES);
    expect((await owner.get("/api/push")).body.device).toBeNull();
    expect((await turnOn(owner, "first")).body.device).not.toBeNull();
    expect(h.count("push_devices")).toBe(MAX_DEVICES);
  });

  it.each([
    ["more than one rest", "rest", (one: object) => [one, one]],
    ["too many reminders", "reminder", (one: object) => Array(11).fill(one)],
    [
      "a rest tomorrow",
      "rest",
      (one: object) => [{ ...one, when: "2027-01-11T12:00:00Z" }],
    ],
    ["no time", "rest", (one: object) => [{ ...one, when: "soon" }]],
    [
      "a long title",
      "rest",
      (one: object) => [{ ...one, title: "x".repeat(81) }],
    ],
    [
      "a long body",
      "rest",
      (one: object) => [{ ...one, body: "x".repeat(161) }],
    ],
    ["several lines", "rest", (one: object) => [{ ...one, body: "a\nb" }]],
    [
      "another site",
      "rest",
      (one: object) => [{ ...one, open: "https://evil.test" }],
    ],
    ["nothing", "rest", () => [null]],
    ["no list", "rest", () => "x"],
  ])("refuse %s", async (_, kind, change) => {
    await turnOn(owner, "phone");
    const answer = await put(owner, kind, change(item(MINUTE)));
    expect([answer.status, answer.body.error]).toEqual([400, "invalid_items"]);
    expect(h.count("push_items")).toBe(0);
  });

  it("are for known kinds only", async () => {
    await turnOn(owner, "phone");
    for (const kind of ["other", "constructor", "__proto__"])
      expect((await put(owner, kind, [])).status).toBe(404);
  });

  it("allow for a phone whose clock is wrong, and not for a slow request", async () => {
    await turnOn(owner, "phone");
    const due = () =>
      h.db.prepare("SELECT due_at FROM push_items").get()!.due_at;
    // Ten minutes behind: two minutes from now, as the phone sees it.
    await put(owner, "rest", [item(-8 * MINUTE)], iso(-10 * MINUTE));
    expect(due()).toBe(h.time + 2 * MINUTE);
    // Sent five seconds ago to a machine that had to start first.
    await put(owner, "rest", [item(MINUTE)], iso(-5 * SECOND));
    expect(due()).toBe(h.time + MINUTE);
  });

  it("wait for a tick, which needs its token", async () => {
    await turnOn(owner, "phone");
    await put(owner, "reminder", [item(LOOK_AHEAD), item(LOOK_AHEAD + DAY)]);
    const outside = h.device();
    const tick = (Authorization?: string) =>
      outside.get("/api/push/tick", Authorization ? { Authorization } : {});
    expect((await tick()).status).toBe(401);
    expect((await tick(`Bearer ${TICK}x`)).status).toBe(401);
    expect((await tick(TICK)).status).toBe(401);
    expect((await tick(`Bearer ${TICK}`)).body).toEqual({ waiting: 1 });
    expect((await outside.get("/api/push/awake")).status).toBe(404);
    expect(
      (await outside.get("/api/push/awake", { "Formline-Awake": "x" })).status,
    ).toBe(404);
    // None of this shows in the log.
    expect(h.lines.join("\n")).not.toContain(TICK);
    expect(h.lines.join("\n")).not.toContain("/fcm/send/");
  });
});
