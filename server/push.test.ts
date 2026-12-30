import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from "node:crypto";
import { once } from "node:events";
import { createServer, request, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  encrypt,
  MAX_TOKENS,
  type Subscription,
  Vapid,
  validKeys,
} from "./push-crypto.ts";
import {
  allowedEndpoint,
  type Message,
  type Outcome,
  sender,
} from "./push-send.ts";
import { HOLD_A_DAY, MAX_DEVICES, Push } from "./push.ts";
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

  it("keeps a limited number of signatures, whatever names are made up", () => {
    const vapid = new Vapid(newKey(), "https://formline.test");
    const at = Date.parse("2027-01-10T12:00:00Z");
    const sign = (name: string) =>
      vapid.authorization(`https://${name}.push.apple.com/x`, at);
    for (let i = 0; i < 3 * MAX_TOKENS; i++) sign(`made-up-${i}`);
    expect(vapid.tokens).toBe(50);
    // One in use is still kept for hours.
    const real = sign("web");
    for (let i = 1; i < MAX_TOKENS; i++) sign(`more-${i}`);
    expect(sign("web")).toBe(real);
    expect(vapid.tokens).toBe(50);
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
  const tick = (Authorization = `Bearer ${TICK}`) =>
    h.device().get("/api/push/tick", { Authorization });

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
    const on = await turnOn(owner, "a", { rest: false, reminderAt: 1080 });
    expect(on.body).toMatchObject({
      device: { rest: false, reminder: true },
      reminders: true,
      reminderAt: 1080,
    });
    // Renewing it leaves the time as it was.
    expect((await turnOn(owner, "a")).body.reminderAt).toBe(1080);
    const second = await h.another(owner);
    expect((await second.get("/api/push")).body).toMatchObject({
      device: null,
      reminders: true,
      reminderAt: 1080,
    });
    const gone = await owner.send("DELETE", "/api/push/device");
    expect(gone.body).toMatchObject({
      device: null,
      reminders: false,
      reminderAt: 1080,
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
    ["no whole hour", { reminderAt: 1050 }, "invalid_subscription"],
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
    h.time += HOUR;
    await tick();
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
    await put(owner, "reminder", [item(HOUR, "Upper")]);
    // The machine was off meanwhile, and GitHub left out a tick.
    h.time += HOUR + 52 * MINUTE;
    await tick();
    expect(sent.map(({ data }) => data.title)).toEqual(["Upper"]);
    expect(sent[0].ttlSeconds).toBe(38 * 60);
    await put(owner, "reminder", [item(HOUR, "Upper")]);
    h.time += HOUR + 90 * MINUTE + 1;
    await tick();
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
    await put(owner, "reminder", [item(HOUR, "Upper")]);
    outcome = ({ endpoint }) => (endpoint.endsWith("phone") ? "later" : "sent");
    h.time += HOUR;
    await tick();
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
    await put(friend, "reminder", [item(HOUR, "Theirs")]);
    await put(owner, "reminder", []);
    h.time += HOUR;
    await tick();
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
      "a rest of more than 15 minutes",
      "rest",
      (one: object) => [{ ...one, when: iso(15 * MINUTE + 1) }],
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
    await put(owner, "reminder", [item(HOUR, "Upper"), item(HOUR + DAY)]);
    const outside = h.device();
    expect((await outside.get("/api/push/tick")).status).toBe(401);
    expect((await tick(`Bearer ${TICK}x`)).status).toBe(401);
    expect((await tick(TICK)).status).toBe(401);
    h.time += 50 * MINUTE - 1;
    expect((await tick()).body).toEqual({ due: 0 });
    // Ten minutes early at the most, and never by itself.
    await pass(1);
    expect(sent).toEqual([]);
    expect((await tick()).body).toEqual({ due: 1 });
    expect(sent.map(({ data }) => data.title)).toEqual(["Upper"]);
    // The app is opened right after, and brings the same list again.
    await put(owner, "reminder", [item(10 * MINUTE), item(10 * MINUTE + DAY)]);
    expect(h.count("push_items")).toBe(1);
    h.time += HOUR;
    expect((await tick()).body).toEqual({ due: 0 });
    expect(sent).toHaveLength(1);
    expect((await outside.get("/api/push/awake")).status).toBe(404);
    expect(
      (await outside.get("/api/push/awake", { "Formline-Awake": "x" })).status,
    ).toBe(404);
    // None of this shows in the log.
    expect(h.lines.join("\n")).not.toContain(TICK);
    expect(h.lines.join("\n")).not.toContain("/fcm/send/");
  });

  it("are all sent by one tick, however many there are", async () => {
    const add = h.db.prepare(
      `INSERT INTO push_items (id, account_id, kind, due_at, title, body, open)
       SELECT ?, account_id, 'reminder', ?, 'Upper', 'b', '#/today' FROM push_devices`,
    );
    await turnOn(owner, "phone");
    for (let n = 0; n < 20; n++) add.run(`item-${n}`, h.time);
    outcome = () => (sent.length % 2 ? "later" : "sent");
    expect((await tick()).body).toEqual({ due: 20 });
    expect(sent).toHaveLength(20);
  });

  it("are not sent twice when the server stops between two tries", async () => {
    const laptop = await h.another(owner);
    await turnOn(owner, "phone");
    await turnOn(laptop, "laptop");
    await put(owner, "reminder", [item(HOUR, "Upper")]);
    outcome = ({ endpoint }) => (endpoint.endsWith("phone") ? "later" : "sent");
    h.time += HOUR;
    await tick();
    h.push!.stop();
    expect(h.count("push_items")).toBe(0);
  });

  /** Push services that answer only when told to. */
  async function slow() {
    await h.stop();
    let open = 0;
    const state = { peak: 0, total: 0, answers: [] as (() => void)[] };
    h.timers = true;
    h.send = async () => {
      state.total++;
      state.peak = Math.max(state.peak, ++open);
      await new Promise<void>((resolve) => state.answers.push(resolve));
      open--;
      return { outcome: "sent", detail: "" };
    };
    await h.start();
    owner.url = h.url;
    return state;
  }
  const soon = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));

  it("are sent to a phone one at a time, however often a rest is replaced", async () => {
    const service = await slow();
    await turnOn(owner, "phone");
    for (let n = 0; n < 40; n++) await put(owner, "rest", [item(0, `${n}`)]);
    await expect.poll(() => service.total).toBe(1);
    await soon();
    expect(service.total).toBe(1);
    // The one that is wanted now follows as soon as the first is out.
    service.answers.shift()!();
    await expect.poll(() => service.total).toBe(2);
    service.answers.shift()!();
    await expect.poll(() => h.count("push_items")).toBe(0);
    await soon();
    expect([service.total, service.peak]).toEqual([2, 1]);
  });

  it("are never more than eight at once, for everyone together", async () => {
    const service = await slow();
    const devices = [owner];
    for (let n = 1; n < MAX_DEVICES; n++) devices.push(await h.another(owner));
    for (const [n, device] of devices.entries())
      await turnOn(device, `phone-${n}`);
    // One reminder for ten devices, and a rest for each of them.
    await put(owner, "reminder", [item(11 * MINUTE)]);
    for (const device of devices) await put(device, "rest", [item(MINUTE)]);
    h.time += MINUTE;
    const ticked = tick();
    await expect.poll(() => service.total).toBe(8);
    void h.push!.deliver();
    await soon();
    expect(service.peak).toBe(8);
    expect(service.total).toBe(8);
    const answering = setInterval(() => service.answers.shift()?.(), 2);
    try {
      expect((await ticked).status).toBe(200);
      await expect.poll(() => service.total).toBe(20);
      await expect.poll(() => h.count("push_items")).toBe(0);
    } finally {
      clearInterval(answering);
    }
    expect(service.peak).toBe(8);
  });

  it("wait for room when a tick comes at a busy moment", async () => {
    const service = await slow();
    for (let n = 0; n < 8; n++) {
      const device = n ? await h.another(owner) : owner;
      await turnOn(device, `phone-${n}`, { reminder: n === 0 });
      await put(device, "rest", [item(MINUTE)]);
    }
    await put(owner, "reminder", [item(11 * MINUTE)]);
    h.time += MINUTE;
    void h.push!.deliver();
    await expect.poll(() => service.total).toBe(8);
    const ticked = tick();
    await soon();
    expect(service.total).toBe(8);
    const answering = setInterval(() => service.answers.shift()?.(), 2);
    try {
      expect((await ticked).body).toEqual({ due: 1 });
    } finally {
      clearInterval(answering);
    }
    expect([service.total, service.peak]).toEqual([9, 8]);
  });

  it("start with the rests, which are over sooner", async () => {
    const order: string[] = [];
    await h.stop();
    h.send = async (_, { topic }) => {
      order.push(topic);
      return { outcome: "sent", detail: "" };
    };
    await h.start();
    owner.url = h.url;
    await turnOn(owner, "phone");
    const { account_id } = h.db
      .prepare("SELECT account_id FROM push_devices")
      .get()!;
    const add = h.db.prepare(
      `INSERT INTO push_items (id, account_id, kind, due_at, title, body, open)
       VALUES (?, ?, 'reminder', ?, 'Upper', 'b', '#/today')`,
    );
    for (let n = 0; n < 20; n++) add.run(`old-${n}`, account_id, h.time);
    await put(owner, "rest", [item(MINUTE)]);
    h.time += MINUTE;
    await tick();
    expect(order).toHaveLength(21);
    expect(order[0]).toBe("rest");
  });

  it("do not go out twice when the database refuses to delete", async () => {
    const laptop = await h.another(owner);
    await turnOn(owner, "phone");
    await turnOn(laptop, "laptop");
    await put(owner, "reminder", [item(HOUR, "Upper")]);
    outcome = ({ endpoint }) => (endpoint.endsWith("phone") ? "gone" : "sent");
    h.time += HOUR;
    h.db.exec(
      `CREATE TRIGGER keep_devices BEFORE DELETE ON push_devices
         BEGIN SELECT RAISE(ABORT, 'refused'); END;
       CREATE TRIGGER keep_items BEFORE DELETE ON push_items
         BEGIN SELECT RAISE(ABORT, 'refused'); END;`,
    );
    for (let n = 0; n < 3; n++) {
      await tick();
      h.time += 10 * SECOND;
    }
    expect(sent.map(({ to }) => to).sort()).toEqual(["laptop", "phone"]);
    // Nor does it hold up anything else.
    await put(laptop, "rest", [item(MINUTE)]);
    await pass(MINUTE);
    expect(sent.splice(2).map(({ to }) => to)).toEqual(["laptop"]);
    // Once it can, it forgets, and a restart has nothing to send again.
    h.db.exec("DROP TRIGGER keep_devices; DROP TRIGGER keep_items");
    await pass(0);
    expect(h.count("push_items")).toBe(0);
    expect(sent).toHaveLength(2);
  });

  it("let go of the machine when the database cannot forget a rest", async () => {
    await turnOn(owner, "phone");
    await put(owner, "rest", [item(MINUTE)]);
    let visits = 0;
    const site = createServer((_, response) => {
      visits++;
      response.writeHead(204).end();
    }).listen(0, "127.0.0.1");
    await once(site, "listening");
    const { port } = site.address() as AddressInfo;
    const push = new Push(
      {
        ...h.config,
        trustFlyProxy: true,
        appOrigin: `http://127.0.0.1:${port}`,
      },
      h.db,
      () => {},
      { now: () => h.time, send: h.send },
    );
    h.db.exec("PRAGMA query_only = ON");
    try {
      h.time += 2 * MINUTE + 1;
      expect(push.busy).toBe(false);
      push.arm();
      await push.deliver();
      await soon();
      expect(visits).toBe(0);
      expect(sent).toEqual([]);
    } finally {
      push.stop();
      site.close();
      h.db.exec("PRAGMA query_only = OFF");
    }
  });

  it("do not keep the server from stopping when the database fails", async () => {
    const laptop = await h.another(owner);
    await turnOn(owner, "phone");
    await turnOn(laptop, "laptop");
    await put(owner, "reminder", [item(HOUR, "Upper")]);
    outcome = ({ endpoint }) => (endpoint.endsWith("phone") ? "later" : "sent");
    h.time += HOUR;
    await tick();
    h.db.exec("PRAGMA query_only = ON");
    expect(() => h.push!.stop()).not.toThrow();
    h.db.exec("PRAGMA query_only = OFF");
    expect(h.lines.join("\n")).toMatch(/Notifications failed: .*readonly/);
  });

  it("make room by who opened the app last, not by who signed up last", async () => {
    await turnOn(owner, "daily");
    for (let n = 1; n < MAX_DEVICES; n++) {
      h.time += MINUTE;
      await turnOn(await h.another(owner), `other-${n}`);
    }
    h.time += 2 * HOUR;
    await owner.get("/api/push");
    await turnOn(await h.another(owner), "new");
    expect((await owner.get("/api/push")).body.device).not.toBeNull();
    expect(h.count("push_devices")).toBe(MAX_DEVICES);
  });

  it("know one browser by one address, however it is spelled", async () => {
    const { endpoint } = browser("phone").subscription;
    await turnOn(owner, "phone");
    for (const spelling of [
      `${endpoint}#1`,
      `${endpoint}#`,
      endpoint.replace("fcm.", "FCM."),
      endpoint.replace(".com/", ".com:443/"),
    ]) {
      const device = await h.another(owner);
      await turnOn(device, "phone", { endpoint: spelling });
      expect(h.db.prepare("SELECT endpoint FROM push_devices").all()).toEqual([
        { endpoint },
      ]);
    }
  });

  it("reach whole-hour time zones on the second of two ticks", async () => {
    await turnOn(owner, "phone");
    // Ticks are at minute 22, and the first after 18:00 did not come.
    await put(owner, "reminder", [item(HOUR, "Upper")]);
    h.time += HOUR + 82 * MINUTE;
    expect((await tick()).body).toEqual({ due: 1 });
  });

  it("keep the machine up through long workouts, but not for ever", async () => {
    await turnOn(owner, "phone");
    const friend = await h.friend(owner);
    await turnOn(friend, "other");
    let visits = 0;
    const site = createServer((_, response) => {
      visits++;
      response.writeHead(204).end();
    }).listen(0, "127.0.0.1");
    await once(site, "listening");
    const { port } = site.address() as AddressInfo;
    const push = new Push(
      {
        ...h.config,
        trustFlyProxy: true,
        appOrigin: `http://127.0.0.1:${port}`,
      },
      h.db,
      () => {},
      { now: () => h.time, send: h.send },
    );
    const rest = async (device: Device, ms: number) => {
      expect((await put(device, "rest", [item(ms)])).status).toBe(204);
      push.arm();
    };
    /** Two hours: 40 sets of a minute, each with two minutes of rest. */
    const workout = async (device: Device) => {
      for (let set = 0; set < 40; set++) {
        await rest(device, 2 * MINUTE);
        expect(push.busy).toBe(true);
        h.time += 2 * MINUTE;
        await put(device, "rest", []);
        push.arm();
        expect(push.busy).toBe(false);
        h.time += MINUTE;
      }
    };
    try {
      await workout(owner);
      await workout(owner);
      h.time += DAY;

      // A script that starts a new rest before the last one is over.
      const started = h.time;
      while (h.time - started < DAY) {
        await rest(owner, 14 * MINUTE);
        if (!push.busy) break;
        h.time += 5 * MINUTE;
        push.arm();
      }
      expect(h.time - started).toBe(HOLD_A_DAY);
      await soon();
      const before = visits;
      push.arm();
      await soon();
      expect(visits).toBe(before);

      // Someone else is not affected, and it still goes out if the machine is
      // up.
      await rest(friend, 2 * MINUTE);
      expect(push.busy).toBe(true);
      await expect.poll(() => visits).toBe(before + 1);
      await put(friend, "rest", []);
      sent.length = 0;
      await rest(owner, MINUTE);
      h.time += MINUTE;
      await push.deliver();
      expect(sent.map(({ to }) => to)).toEqual(["phone"]);

      h.time = started + DAY;
      await rest(owner, 2 * MINUTE);
      expect(push.busy).toBe(true);
    } finally {
      push.stop();
      site.close();
    }
  });

  it("only keep the machine up for a rest, and let go when it is over", async () => {
    await turnOn(owner, "phone");
    let visits = 0;
    const site = createServer((_, response) => {
      visits++;
      response.writeHead(204).end();
    }).listen(0, "127.0.0.1");
    await once(site, "listening");
    const { port } = site.address() as AddressInfo;
    const push = new Push(
      {
        ...h.config,
        trustFlyProxy: true,
        appOrigin: `http://127.0.0.1:${port}`,
      },
      h.db,
      () => {},
      { now: () => h.time, send: h.send },
    );
    try {
      await put(owner, "reminder", [item(11 * MINUTE)]);
      push.arm();
      await soon();
      expect(visits).toBe(0);
      await put(owner, "rest", [item(MINUTE)]);
      push.arm();
      await expect.poll(() => visits).toBe(1);
      await put(owner, "rest", []);
      push.arm();
      await put(owner, "rest", [item(MINUTE)]);
      push.arm();
      // A new hold, so the one before had ended.
      await expect.poll(() => visits).toBe(2);
    } finally {
      push.stop();
      site.close();
    }
  });
});
