import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  SoftwareAuthenticator,
  type Tampering,
} from "./testing/authenticator.ts";
import { MAX_PASSKEY_EVENTS } from "./db.ts";
import { MAX_SESSIONS } from "./sessions.ts";
import { codeIn, Device } from "./testing/device.ts";
import {
  DAY,
  Harness,
  HOUR,
  MINUTE,
  ORIGIN,
  TOKEN,
} from "./testing/harness.ts";

let h: Harness;
beforeEach(async () => {
  h = await new Harness().start();
});
afterEach(() => h.destroy());

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;
const refused = (status: number, error: string) => ({
  status,
  body: { error },
});

describe("the first account", () => {
  it("is an admin, signed in, and closes the bootstrap", async () => {
    const owner = h.device();
    const joined = await owner.join(TOKEN, "  Åsa 🏋️‍♀️ ");
    expect(joined.status).toBe(201);
    expect(joined.body).toEqual({
      account: {
        id: expect.stringMatching(UUID),
        displayName: "Åsa 🏋️‍♀️",
        isAdmin: true,
        createdAt: "2027-01-10T12:00:00.000Z",
      },
    });
    expect(joined.headers.get("set-cookie")).toMatch(
      /^__Host-formline_session=[\w-]{43}; Path=\/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax$/,
    );
    expect(await h.device().join(TOKEN, "Second")).toMatchObject(
      refused(404, "code_invalid"),
    );
  });

  it("can only be won once by two people holding the token", async () => {
    const devices = [h.device(), h.device()];
    const options = await Promise.all(
      devices.map((device) =>
        device.send("POST", "/api/join/options", {
          code: TOKEN,
          displayName: "Me",
        }),
      ),
    );
    const results = await Promise.all(
      devices.map((device, i) =>
        device.send("POST", "/api/join", {
          response: device.authenticator.create(options[i].body.options),
        }),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([201, 404]);
    expect(h.count("accounts")).toBe(1);
  });

  it("needs the exact token", async () => {
    for (const code of [TOKEN.slice(0, -1), `${TOKEN}x`, "", null, 5])
      expect(
        await h.device().send("POST", "/api/join/options", {
          code,
          displayName: "Me",
        }),
      ).toMatchObject(refused(404, "code_invalid"));
  });

  it("is not possible without a token in the environment", async () => {
    const closed = await new Harness({ BOOTSTRAP_TOKEN: "" }).start();
    expect(await closed.device().join(TOKEN, "Me")).toMatchObject(
      refused(404, "code_invalid"),
    );
    await closed.destroy();
  });
});

describe("joining with an invite", () => {
  it("creates an ordinary account and uses the invite up", async () => {
    const owner = await h.owner();
    const code = await h.invite(owner);
    const friend = h.device();
    const joined = await friend.join(code, "Friend");
    expect(joined.body.account).toMatchObject({
      displayName: "Friend",
      isAdmin: false,
    });
    expect(await h.device().join(code, "Again")).toMatchObject(
      refused(404, "code_invalid"),
    );
    expect((await owner.get("/api/invites")).body.invites).toEqual([
      {
        id: expect.stringMatching(UUID),
        status: "used",
        createdAt: expect.any(String),
        expiresAt: "2027-01-24T12:00:00.000Z",
        usedBy: { id: joined.body.account.id, displayName: "Friend" },
      },
    ]);
  });

  it("lets exactly one of two racing people in", async () => {
    const code = await h.invite(await h.owner());
    const devices = [h.device(), h.device(), h.device()];
    const options = await Promise.all(
      devices.map((device) =>
        device.send("POST", "/api/join/options", { code, displayName: "Me" }),
      ),
    );
    expect(options.map(({ status }) => status)).toEqual([200, 200, 200]);
    const results = await Promise.all(
      devices.map((device, i) =>
        device.send("POST", "/api/join", {
          response: device.authenticator.create(options[i].body.options),
        }),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([201, 404, 404]);
    expect(h.count("accounts")).toBe(2);
    expect(h.count("passkeys")).toBe(2);
    expect(devices.filter(({ cookie }) => cookie)).toHaveLength(1);
  });

  it("stops at the expiry, also halfway through", async () => {
    const owner = await h.owner();
    const code = await h.invite(owner);
    h.time += 14 * DAY - MINUTE;
    const late = h.device();
    const { body } = await late.send("POST", "/api/join/options", {
      code,
      displayName: "Late",
    });
    h.time += 2 * MINUTE;
    const response = late.authenticator.create(body.options);
    expect(await late.send("POST", "/api/join", { response })).toMatchObject(
      refused(404, "code_invalid"),
    );
    expect(await h.device().join(code, "Later")).toMatchObject(
      refused(404, "code_invalid"),
    );
    expect((await owner.get("/api/invites")).body.invites[0].status).toBe(
      "expired",
    );
  });

  it("stops when the invite is revoked, also halfway through", async () => {
    const owner = await h.owner();
    const code = await h.invite(owner);
    const friend = h.device();
    const { body } = await friend.send("POST", "/api/join/options", {
      code,
      displayName: "Friend",
    });
    const [{ id }] = (await owner.get("/api/invites")).body.invites;
    for (let i = 0; i < 2; i++)
      expect((await owner.send("DELETE", `/api/invites/${id}`)).status).toBe(
        204,
      );
    const response = friend.authenticator.create(body.options);
    expect(await friend.send("POST", "/api/join", { response })).toMatchObject(
      refused(404, "code_invalid"),
    );
    expect((await owner.get("/api/invites")).body.invites[0].status).toBe(
      "revoked",
    );
    expect(h.count("accounts")).toBe(1);
  });

  it.each([
    "",
    "   ",
    "x".repeat(61),
    "a\nb",
    "a\u202eb",
    "\ud800",
    // Nothing to see, or something beside a name that nobody can see.
    "\u200b",
    " \u3164 ",
    "\u2800",
    "\u0301",
    "\u200d",
    "Owner\u200b",
    "Owner\u200d",
    "Own\u200der",
    "Own\u00ader",
    "Owner\ufe0f",
    "Owner\u3164",
    "Ow\ufeffner",
    undefined,
    7,
  ])("rejects the name %j", async (displayName) => {
    const code = await h.invite(await h.owner());
    expect(
      await h.device().send("POST", "/api/join/options", { code, displayName }),
    ).toMatchObject(refused(400, "invalid_name"));
  });

  it("keeps emoji and other scripts, and makes every space the same", async () => {
    const owner = await h.owner();
    const rename = async (displayName: string) =>
      (await owner.send("PATCH", "/api/account", { displayName })).body.account
        ?.displayName;
    for (const name of [
      "Zoë",
      "李小龙",
      "أحمد",
      "Ana \u{1f469}\u{1f3fd}\u200d\u{1f4bb}",
      "\u2764\ufe0f\u200d\u{1f525}",
      "\u{1f3f3}\ufe0f\u200d\u{1f308} 1\ufe0f\u20e3",
    ])
      expect(await rename(name)).toBe(name);
    expect(await rename("Ana\u00a0\u200a\u3000B")).toBe("Ana B");
    expect(await rename("Zoe\u0308")).toBe("Zoë");
    // As long as allowed only once it is put together.
    expect(await rename("e\u0301".repeat(60))).toBe("é".repeat(60));
  });
});

describe("a passkey registration", () => {
  it("asks for what sign-in without a name needs", async () => {
    const { body } = await h.device().send("POST", "/api/join/options", {
      code: TOKEN,
      displayName: "Me",
    });
    expect(body.options).toMatchObject({
      rp: { id: "formline.test", name: "Formline" },
      user: { name: "Me", displayName: "Me" },
      attestation: "none",
      timeout: 300_000,
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
    });
    expect(Buffer.from(body.options.user.id, "base64url")).toHaveLength(32);
  });

  it.each<[string, Tampering]>([
    ["another origin", { origin: "https://formline.test.evil.example" }],
    ["http", { origin: "http://formline.test" }],
    ["another RP ID", { rpId: "evil.example" }],
    ["the wrong ceremony", { type: "webauthn.get" }],
    ["no user verification", { userVerified: false }],
  ])("is rejected with %s", async (_name, tampering) => {
    expect(await h.device().join(TOKEN, "Me", tampering)).toMatchObject(
      refused(400, "passkey_rejected"),
    );
    expect(h.count("accounts")).toBe(0);
  });

  it("is rejected with a challenge the server never made", async () => {
    expect(
      await h.device().join(TOKEN, "Me", { challenge: "bWFkZSB1cA" }),
    ).toMatchObject(refused(400, "challenge_expired"));
  });

  it("must be finished within five minutes", async () => {
    const device = h.device();
    const { body } = await device.send("POST", "/api/join/options", {
      code: TOKEN,
      displayName: "Me",
    });
    h.time += 5 * MINUTE;
    const response = device.authenticator.create(body.options);
    expect(await device.send("POST", "/api/join", { response })).toMatchObject(
      refused(400, "challenge_expired"),
    );
  });

  it("cannot be replayed", async () => {
    const device = h.device();
    const { body } = await device.send("POST", "/api/join/options", {
      code: TOKEN,
      displayName: "Me",
    });
    const response = device.authenticator.create(body.options);
    const send = () => device.send("POST", "/api/join", { response });
    expect((await send()).status).toBe(201);
    expect(await send()).toMatchObject(refused(400, "challenge_expired"));
  });

  it.each([
    undefined,
    null,
    "x",
    {},
    { response: {} },
    { response: { clientDataJSON: "e30" } },
    { response: { clientDataJSON: 5 } },
  ])("must be a passkey response, not %j", async (response) => {
    expect(
      await h.device().send("POST", "/api/join", { response }),
    ).toMatchObject(refused(400, "passkey_response_required"));
  });

  it("does not crash on a response that is mostly missing", async () => {
    const device = h.device();
    const { body } = await device.send("POST", "/api/join/options", {
      code: TOKEN,
      displayName: "Me",
    });
    const { clientDataJSON } = device.authenticator.create(
      body.options,
    ).response;
    expect(
      await device.send("POST", "/api/join", {
        response: { response: { clientDataJSON } },
      }),
    ).toMatchObject(refused(400, "passkey_rejected"));
  });
});

describe("signing in", () => {
  it("needs no name and opens the right account", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const phone = h.device(friend.authenticator);
    const { body } = await phone.send("POST", "/api/sign-in/options", {});
    expect(body.options).toMatchObject({
      rpId: "formline.test",
      allowCredentials: [],
      userVerification: "required",
    });
    const signedIn = await phone.signIn();
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.account.displayName).toBe("Friend");
    expect((await phone.get("/api/session")).body).toEqual({
      storeId: expect.stringMatching(/^[\da-f]{32}$/),
      account: signedIn.body.account,
      session: {
        id: expect.stringMatching(UUID),
        deviceLabel: "Unknown device",
        createdAt: "2027-01-10T12:00:00.000Z",
        expiresAt: "2028-01-10T12:00:00.000Z",
        verifiedUntil: "2027-01-10T12:05:00.000Z",
      },
      passkeyCount: 1,
      lastSync: null,
      security: [],
    });
  });

  it.each<[string, Tampering]>([
    ["another origin", { origin: "https://evil.example" }],
    ["another RP ID", { rpId: "evil.example" }],
    ["the wrong ceremony", { type: "webauthn.create" }],
    ["no user verification", { userVerified: false }],
    ["no user handle", { userHandle: null }],
    ["someone else's user handle", { userHandle: "AAAA" }],
    [
      "a tampered signature",
      {
        signature: (signature) => {
          signature[signature.length - 1] ^= 1;
          return signature;
        },
      },
    ],
    ["an empty signature", { signature: () => Buffer.alloc(0) }],
  ])("is rejected with %s", async (_name, tampering) => {
    const owner = await h.owner();
    const device = h.device(owner.authenticator);
    expect(await device.signIn(tampering)).toMatchObject(
      refused(401, "passkey_rejected"),
    );
    expect(device.cookie).toBe("");
    expect(h.count("sessions")).toBe(1);
  });

  it("answers the same for a passkey it does not know", async () => {
    await h.owner();
    const stranger = h.device();
    stranger.authenticator.create({
      rp: { id: "formline.test", name: "" },
      user: { id: "AAAA", name: "", displayName: "" },
      challenge: "AAAA",
      pubKeyCredParams: [],
    });
    expect(await stranger.signIn()).toMatchObject(
      refused(401, "passkey_rejected"),
    );
  });

  it("cannot be replayed, and a failure spends the challenge", async () => {
    const owner = await h.owner();
    const device = h.device(owner.authenticator);
    const begin = async () =>
      (await device.send("POST", "/api/sign-in/options", {})).body.options;
    const finish = (response: unknown) =>
      device.send("POST", "/api/sign-in", { response });

    const response = device.authenticator.get(await begin());
    expect((await finish(response)).status).toBe(200);
    expect(await finish(response)).toMatchObject(
      refused(400, "challenge_expired"),
    );

    const options = await begin();
    const forged = device.authenticator.get(options, { rpId: "evil.example" });
    expect((await finish(forged)).status).toBe(401);
    expect(await finish(device.authenticator.get(options))).toMatchObject(
      refused(400, "challenge_expired"),
    );
  });

  it("does not accept a challenge made for something else", async () => {
    const owner = await h.owner();
    const { body } = await owner.send(
      "POST",
      "/api/session/verify/options",
      {},
    );
    const response = owner.authenticator.get(body.options);
    expect(
      await h.device().send("POST", "/api/sign-in", { response }),
    ).toMatchObject(refused(400, "challenge_expired"));
  });

  it("accepts synced passkeys that never count, or count backwards", async () => {
    const owner = await h.owner();
    for (const counter of [0, 0, 9, 3]) {
      owner.authenticator.counter = counter;
      expect((await owner.signIn()).status).toBe(200);
    }
  });

  it("holds a key that cannot be copied to its counter", async () => {
    const key = new SoftwareAuthenticator(ORIGIN, { synced: false });
    const device = h.device(key);
    expect((await device.join(TOKEN, "Me")).status).toBe(201);
    expect((await device.signIn()).status).toBe(200);
    key.counter = 0;
    expect(await device.signIn()).toMatchObject(
      refused(401, "passkey_rejected"),
    );
    key.counter = 5;
    expect((await device.signIn()).status).toBe(200);
  });

  it("replaces this device's session rather than adding one", async () => {
    const owner = await h.owner();
    await owner.signIn();
    await owner.signIn();
    expect(h.count("sessions")).toBe(1);
  });
});

describe("sessions", () => {
  it("answer 401 without a valid cookie", async () => {
    const owner = await h.owner();
    const { cookie } = owner;
    for (const value of [
      "",
      "__Host-formline_session=",
      "__Host-formline_session=wrong",
      cookie.slice(0, -1),
      cookie.replace("__Host-", ""),
    ]) {
      owner.cookie = value;
      expect(await owner.get("/api/session")).toMatchObject(
        refused(401, "signed_out"),
      );
    }
    owner.cookie = `other=1; ${cookie}; more=2`;
    expect((await owner.get("/api/session")).status).toBe(200);
  });

  it("store only a hash of the token", async () => {
    const owner = await h.owner();
    const token = owner.cookie.split("=")[1];
    const row = h.db.prepare("SELECT * FROM sessions").get()!;
    expect(row.token_hash).toHaveLength(32);
    const text = Object.values(row)
      .map((value) =>
        value instanceof Uint8Array
          ? Buffer.from(value).toString("latin1")
          : String(value),
      )
      .join();
    expect(text).not.toContain(token);
  });

  it("are extended by use, but written at most once a day", async () => {
    const owner = await h.owner();
    h.time += DAY - 1;
    let reply = await owner.get("/api/session");
    expect(reply.headers.has("set-cookie")).toBe(false);
    h.time += 1;
    reply = await owner.get("/api/session");
    expect(reply.headers.get("set-cookie")).toContain("Max-Age=31536000");
    expect(reply.body.session.expiresAt).toBe("2028-01-11T12:00:00.000Z");
    reply = await owner.get("/api/session");
    expect(reply.headers.has("set-cookie")).toBe(false);

    h.time += 364 * DAY;
    expect((await owner.get("/api/session")).status).toBe(200);
    h.time += 364 * DAY;
    expect((await owner.get("/api/session")).status).toBe(200);
  });

  it("end after a year without use", async () => {
    const owner = await h.owner();
    h.time += 365 * DAY;
    expect(await owner.get("/api/session")).toMatchObject(
      refused(401, "signed_out"),
    );
    // The next sign-in clears it away.
    await h.another(owner);
    expect(h.count("sessions")).toBe(1);
  });

  it("sign out on this device only, and twice without an error", async () => {
    const owner = await h.owner();
    const phone = await h.another(owner);
    const { cookie } = phone;
    const reply = await phone.send("DELETE", "/api/session");
    expect(reply.status).toBe(204);
    expect(reply.headers.get("set-cookie")).toMatch(
      /^__Host-formline_session=; .*Max-Age=0;.*Secure/,
    );
    expect((await phone.send("DELETE", "/api/session")).status).toBe(204);
    phone.cookie = cookie;
    expect((await phone.get("/api/session")).status).toBe(401);
    expect((await owner.get("/api/session")).status).toBe(200);
  });

  it("sign out everywhere, without touching other accounts", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const phone = await h.another(owner);
    expect((await owner.send("DELETE", "/api/sessions")).status).toBe(204);
    expect((await owner.get("/api/session")).status).toBe(401);
    expect((await phone.get("/api/session")).status).toBe(401);
    expect((await friend.get("/api/session")).status).toBe(200);
  });

  it("are listed with their devices and can be ended one by one", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const phone = h.device(owner.authenticator);
    phone.headers["User-Agent"] =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
    h.time += HOUR;
    await phone.signIn();
    const { sessions } = (await owner.get("/api/sessions")).body;
    expect(sessions).toMatchObject([
      { deviceLabel: "Safari on iPhone", current: false },
      { deviceLabel: "Unknown device", current: true },
    ]);
    const path = `/api/sessions/${sessions[0].id}`;
    expect(await friend.send("DELETE", path)).toMatchObject(
      refused(404, "not_found"),
    );
    expect((await phone.get("/api/session")).status).toBe(200);
    expect((await owner.send("DELETE", path)).status).toBe(204);
    expect((await phone.get("/api/session")).status).toBe(401);
  });

  it("are at most 50 per account, and the one used longest ago ends", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const idle = await h.another(owner);
    // The first one is the oldest, but it is in use.
    h.time += 2 * DAY;
    await owner.get("/api/session");
    for (let i = 0; i < 48; i++) await h.another(owner);
    expect((await idle.get("/api/session")).status).toBe(200);
    // Which was a use, so it takes another day to be the oldest again.
    h.time += 2 * DAY;
    await owner.get("/api/session");
    const phone = await h.another(owner);
    const list = async () =>
      (await owner.get("/api/sessions")).body.sessions as unknown[];
    expect(await list()).toHaveLength(50);
    expect((await phone.get("/api/session")).status).toBe(200);
    expect((await owner.get("/api/session")).status).toBe(200);
    expect((await friend.get("/api/session")).status).toBe(200);

    // Far more, as there may be from before there was a limit.
    const { account_id } = h.db
      .prepare("SELECT account_id FROM sessions WHERE id = ?")
      .get((await owner.get("/api/session")).body.session.id)!;
    const add = h.db.prepare(
      `INSERT INTO sessions (id, token_hash, account_id, device_label,
         created_at, last_used_at, expires_at) VALUES (?, ?, ?, 'x', 1, 1, ?)`,
    );
    for (let i = 0; i < 1_000; i++)
      add.run(`old${i}`, Buffer.from(`${i}`), account_id, h.time + DAY);
    expect(await list()).toHaveLength(50);
    await h.another(owner);
    // With the one of the friend.
    expect(h.count("sessions")).toBe(MAX_SESSIONS + 1);
    expect((await owner.get("/api/session")).status).toBe(200);
  });

  it("use a plain cookie only with the development switch", async () => {
    const dev = await new Harness({
      NODE_ENV: "development",
      APP_ORIGIN: "http://localhost:8080",
      DEV_INSECURE_COOKIES: "1",
    }).start();
    const device = dev.device();
    const joined = await device.join(TOKEN, "Me");
    expect(joined.status).toBe(201);
    expect(joined.headers.get("set-cookie")).toMatch(
      /^formline_session=[\w-]{43}; Path=\/; Max-Age=31536000; HttpOnly; SameSite=Lax$/,
    );
    expect((await device.get("/api/session")).status).toBe(200);
    await dev.destroy();
  });
});

describe("passkeys", () => {
  it("can be added, renamed and removed, but never the last", async () => {
    const owner = await h.owner();
    const laptop = new SoftwareAuthenticator(ORIGIN);
    const added = await owner.addPasskey("Laptop", laptop);
    expect(added.status).toBe(201);
    const { id } = added.body.passkey;
    expect((await h.device(laptop).signIn()).body.account.displayName).toBe(
      "Owner",
    );
    expect((await owner.get("/api/passkeys")).body.passkeys).toEqual(
      expect.arrayContaining([
        {
          id: expect.stringMatching(UUID),
          name: "Unknown device",
          createdAt: expect.any(String),
          lastUsedAt: null,
          backedUp: true,
        },
        {
          id,
          name: "Laptop",
          createdAt: expect.any(String),
          lastUsedAt: expect.any(String),
          backedUp: true,
        },
      ]),
    );
    const path = `/api/passkeys/${id}`;
    expect(
      (await owner.send("PATCH", path, { name: "Old laptop" })).body.passkey
        .name,
    ).toBe("Old laptop");
    expect(await owner.send("PATCH", path, { name: "" })).toMatchObject(
      refused(400, "invalid_name"),
    );
    expect((await owner.send("DELETE", path)).status).toBe(204);
    expect(await h.device(laptop).signIn()).toMatchObject(
      refused(401, "passkey_rejected"),
    );
    const [last] = (await owner.get("/api/passkeys")).body.passkeys;
    expect(
      await owner.send("DELETE", `/api/passkeys/${last.id}`),
    ).toMatchObject(refused(409, "last_passkey"));
  });

  it("tell the device which passkeys the account already has", async () => {
    const owner = await h.owner();
    const { body } = await owner.send("POST", "/api/passkeys/options", {});
    expect(body.options.excludeCredentials).toEqual([
      {
        id: owner.authenticator.credentials[0].id,
        type: "public-key",
        transports: ["internal", "hybrid"],
      },
    ]);
  });

  it("of someone else are out of reach", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    await owner.addPasskey("Second");
    const [{ id }] = (await owner.get("/api/passkeys")).body.passkeys;
    const path = `/api/passkeys/${id}`;
    expect(await friend.send("PATCH", path, { name: "Mine" })).toMatchObject(
      refused(404, "not_found"),
    );
    expect(await friend.send("DELETE", path)).toMatchObject(
      refused(404, "not_found"),
    );
    expect((await owner.get("/api/passkeys")).body.passkeys).toHaveLength(2);
  });

  it("must be added by the session that started", async () => {
    const owner = await h.owner();
    const phone = await h.another(owner);
    const friend = await h.friend(owner);
    for (const other of [phone, friend]) {
      const { body } = await owner.send("POST", "/api/passkeys/options", {});
      const response = owner.authenticator.create(body.options);
      expect(
        await other.send("POST", "/api/passkeys", { response }),
      ).toMatchObject(refused(400, "challenge_expired"));
    }
    expect(h.count("passkeys")).toBe(2);
  });

  it("cannot be registered twice", async () => {
    const owner = await h.owner();
    // Same credential, as if the device ignored excludeCredentials.
    const id = owner.authenticator.credentials[0].id;
    h.db
      .prepare("UPDATE passkeys SET credential_id = ? WHERE credential_id = ?")
      .run("placeholder", id);
    const { body } = await owner.send("POST", "/api/passkeys/options", {});
    const response = owner.authenticator.create({
      ...body.options,
      excludeCredentials: [],
    });
    h.db.prepare("UPDATE passkeys SET credential_id = ?").run(response.id);
    expect(
      await owner.send("POST", "/api/passkeys", { response }),
    ).toMatchObject(refused(409, "passkey_exists"));
  });

  it("stop at twenty", async () => {
    const owner = await h.owner();
    for (let i = 1; i < 20; i++)
      expect((await owner.addPasskey()).status).toBe(201);
    expect(await owner.addPasskey()).toMatchObject(
      refused(409, "too_many_passkeys"),
    );
  });

  it("can only be swapped so often, and the trace of it is bounded", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    await friend.addPasskey();
    const swap = async () => {
      const added = await owner.addPasskey();
      if (added.status === 201)
        await owner.send("DELETE", `/api/passkeys/${added.body.passkey.id}`);
      return added;
    };
    for (let i = 0; i < 20; i++) expect((await swap()).status).toBe(201);
    // Before the browser makes one that would be left over.
    const stopped = await owner.send("POST", "/api/passkeys/options", {});
    expect(stopped).toMatchObject(refused(429, "rate_limited"));
    expect(stopped.headers.get("retry-after")).toBe("86400");
    h.time += DAY;
    await owner.verify();

    const { id } = (await owner.get("/api/session")).body.account;
    const events = () =>
      h.db
        .prepare(
          `SELECT id FROM audit WHERE actor_id = ? AND action LIKE 'passkey_%'
           ORDER BY id`,
        )
        .all(id)
        .map((row) => row.id as number);
    const add = h.db.prepare(
      "INSERT INTO audit (at, actor_id, action, subject_id) VALUES (?, ?, 'passkey_removed', 'x')",
    );
    for (let i = 0; i < MAX_PASSKEY_EVENTS; i++) add.run(h.time - DAY, id);
    const before = events();
    const rest = h.count("audit") - before.length;
    expect((await swap()).status).toBe(201);
    const after = events();
    expect(after).toHaveLength(MAX_PASSKEY_EVENTS);
    // The newest are left, and everything else of everyone.
    expect(after.slice(0, -2)).toEqual(before.slice(-MAX_PASSKEY_EVENTS + 2));
    expect(h.count("audit") - after.length).toBe(rest);
    const { security } = (await owner.get("/api/session")).body;
    expect(security.slice(0, 2)).toMatchObject([
      { type: "passkey_removed" },
      { type: "passkey_added" },
    ]);
  });
});

describe("recovery", () => {
  const link = async (owner: Device, id: string) =>
    owner.send("POST", `/api/accounts/${id}/recovery`, {});

  async function setup() {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const { id } = (await friend.get("/api/session")).body.account;
    return { owner, friend, id };
  }

  it("lets the owner of an account add a passkey, once", async () => {
    const { owner, friend, id } = await setup();
    await friend.put({ version: 1 }, null);
    const made = await link(owner, id);
    expect(made).toMatchObject({
      status: 201,
      body: {
        link: expect.stringMatching(
          /^https:\/\/formline\.test\/#\/recover\/[\w-]{27}$/,
        ),
        expiresAt: "2027-01-11T12:00:00.000Z",
      },
    });
    const code = codeIn(made.body.link);
    const phone = h.device();
    const recovered = await phone.recover(code);
    expect(recovered).toMatchObject({
      status: 200,
      body: { account: { id, displayName: "Friend" } },
    });
    expect((await phone.get("/api/sync")).status).toBe(200);
    expect((await phone.signIn()).status).toBe(200);
    expect((await phone.get("/api/session")).body.passkeyCount).toBe(2);
    expect(await h.device().recover(code)).toMatchObject(
      refused(404, "code_invalid"),
    );
    const actions = h.db
      .prepare("SELECT action, subject_id FROM audit WHERE action LIKE 'rec%'")
      .all();
    expect(actions.map((row) => ({ ...row }))).toEqual([
      { action: "recovery_created", subject_id: id },
      { action: "recovery_used", subject_id: id },
    ]);
  });

  it("expires after a day", async () => {
    const { owner, id } = await setup();
    const code = codeIn((await link(owner, id)).body.link);
    h.time += DAY;
    expect(await h.device().recover(code)).toMatchObject(
      refused(404, "code_invalid"),
    );
  });

  it("only honours the newest link, also halfway through", async () => {
    const { owner, id } = await setup();
    const code = codeIn((await link(owner, id)).body.link);
    const phone = h.device();
    const { body } = await phone.send("POST", "/api/recover/options", { code });
    const newer = codeIn((await link(owner, id)).body.link);
    const response = phone.authenticator.create(body.options);
    expect(
      await phone.send("POST", "/api/recover", { response }),
    ).toMatchObject(refused(404, "code_invalid"));
    expect(await phone.recover(code)).toMatchObject(
      refused(404, "code_invalid"),
    );
    expect((await phone.recover(newer)).status).toBe(200);
  });

  it("codes and invite codes are not interchangeable", async () => {
    const { owner, id } = await setup();
    const recovery = codeIn((await link(owner, id)).body.link);
    const invite = await h.invite(owner);
    expect((await h.device().join(recovery, "Me")).status).toBe(404);
    expect((await h.device().recover(invite)).status).toBe(404);

    const phone = h.device();
    const { body } = await phone.send("POST", "/api/recover/options", {
      code: recovery,
    });
    const response = phone.authenticator.create(body.options);
    expect(await phone.send("POST", "/api/join", { response })).toMatchObject(
      refused(400, "challenge_expired"),
    );
  });

  it("answers 404 for an account that does not exist", async () => {
    const { owner } = await setup();
    expect(await link(owner, "nobody")).toMatchObject(
      refused(404, "not_found"),
    );
  });
});

describe("the account", () => {
  it("can be renamed", async () => {
    const owner = await h.owner();
    const renamed = await owner.send("PATCH", "/api/account", {
      displayName: "New name",
    });
    expect(renamed.body.account.displayName).toBe("New name");
    expect((await owner.get("/api/session")).body.account.displayName).toBe(
      "New name",
    );
    expect(
      await owner.send("PATCH", "/api/account", { displayName: "" }),
    ).toMatchObject(refused(400, "invalid_name"));
  });

  it("is deleted, with everything in it, after a fresh check", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const phone = await h.another(friend);
    await friend.put({ version: 1 }, null);
    await owner.put({ version: 1 }, null);
    const remove = () => friend.send("DELETE", "/api/account");

    h.time += 5 * MINUTE + 1;
    expect(await remove()).toMatchObject(refused(403, "verification_required"));
    expect(await friend.verify()).toMatchObject({
      status: 200,
      body: { verifiedUntil: "2027-01-10T12:10:00.001Z" },
    });
    h.time += 5 * MINUTE + 1;
    expect(await remove()).toMatchObject(refused(403, "verification_required"));

    await friend.verify();
    const reply = await remove();
    expect(reply.status).toBe(204);
    expect(reply.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await phone.get("/api/session")).status).toBe(401);
    expect((await friend.signIn()).status).toBe(401);
    for (const table of ["accounts", "passkeys", "sessions", "sync_revisions"])
      expect(h.count(table)).toBe(1);
    expect((await owner.get("/api/sync")).status).toBe(200);
    // The invite stays on the list, without a name.
    expect((await owner.get("/api/invites")).body.invites[0]).toMatchObject({
      status: "used",
      usedBy: null,
    });
  });

  it("counts signing in as a fresh check, for this session only", async () => {
    const owner = await h.owner();
    h.time += 5 * MINUTE + 1;
    const phone = await h.another(owner);
    expect(await owner.send("DELETE", "/api/account")).toMatchObject(
      refused(403, "verification_required"),
    );
    expect((await phone.send("DELETE", "/api/account")).status).toBe(204);
  });

  it("cannot be checked with someone else's passkey or session", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const phone = await h.another(friend);
    const begin = async () =>
      (await friend.send("POST", "/api/session/verify/options", {})).body
        .options;

    const options = await begin();
    expect(options.allowCredentials).toHaveLength(1);
    const foreign = owner.authenticator.get({
      ...options,
      allowCredentials: [],
    });
    expect(
      await friend.send("POST", "/api/session/verify", { response: foreign }),
    ).toMatchObject(refused(401, "passkey_rejected"));

    const response = friend.authenticator.get(await begin());
    expect(
      await phone.send("POST", "/api/session/verify", { response }),
    ).toMatchObject(refused(400, "challenge_expired"));
    expect((await friend.verify({ rpId: "evil.example" })).status).toBe(401);
    // Security keys may leave the user handle out when they are named.
    expect((await friend.verify({ userHandle: null })).status).toBe(200);
  });
});

describe("an invite that is opened", () => {
  const open = (device: Device, code: unknown) =>
    device.send("POST", "/api/join/invite", { code });

  it("says who sent it, by the name they have now, and stays unused", async () => {
    const owner = await h.owner();
    const code = await h.invite(owner);
    await owner.send("PATCH", "/api/account", { displayName: "Asha" });
    const guest = h.device();
    for (let i = 0; i < 2; i++) {
      const { status, body, headers } = await open(guest, code);
      expect(status).toBe(200);
      // Nothing but the name.
      expect(body).toEqual({ invitedBy: "Asha" });
      expect(headers.get("set-cookie")).toBeNull();
    }
    expect((await owner.get("/api/invites")).body.invites).toMatchObject([
      { status: "open" },
    ]);
    expect((await guest.join(code, "Me")).status).toBe(201);
  });

  it("names nobody for the link that makes the first account", async () => {
    expect((await open(h.device(), TOKEN)).body).toEqual({ invitedBy: null });
  });

  it("names nobody once it is used, withdrawn or expired, or if it is wrong", async () => {
    const owner = await h.owner();
    const used = await h.invite(owner);
    await h.device().join(used, "Me");
    const withdrawn = await h.invite(owner);
    const [{ id }] = (await owner.get("/api/invites")).body.invites.filter(
      ({ status }: { status: string }) => status === "open",
    );
    await owner.send("DELETE", `/api/invites/${id}`);
    const expired = await h.invite(owner);
    h.time += 14 * 24 * HOUR;
    for (const code of [used, withdrawn, expired, "A".repeat(27), undefined, 7])
      expect(await open(h.device(), code)).toMatchObject(
        refused(404, "code_invalid"),
      );
  });

  it("counts wrong codes like any other try, and good ones too", async () => {
    const owner = await h.owner();
    const code = await h.invite(owner);
    const guesser = h.device();
    for (let i = 0; i < 10; i++)
      expect((await open(guesser, "A".repeat(27))).status).toBe(404);
    expect((await open(guesser, code)).status).toBe(429);
    for (let i = 0; i < 20; i++)
      expect((await open(h.device(), code)).status).toBe(200);
    expect((await open(h.device(), code)).status).toBe(429);
  });
});

describe("invites and accounts, for an admin", () => {
  it("are created with a link that is shown once", async () => {
    const owner = await h.owner();
    const made = await owner.send("POST", "/api/invites", { expiresInDays: 1 });
    expect(made).toMatchObject({
      status: 201,
      body: {
        id: expect.stringMatching(UUID),
        expiresAt: "2027-01-11T12:00:00.000Z",
        link: expect.stringMatching(
          /^https:\/\/formline\.test\/#\/join\/[\w-]{27}$/,
        ),
      },
    });
    const list = await owner.get("/api/invites");
    expect(list.body.invites).toMatchObject([{ status: "open", usedBy: null }]);
    expect(list.text).not.toContain(codeIn(made.body.link));
  });

  it.each([0, 31, 1.5, "7", null])(
    "reject an expiry of %j days",
    async (expiresInDays) => {
      const owner = await h.owner();
      expect(
        await owner.send("POST", "/api/invites", { expiresInDays }),
      ).toMatchObject(refused(400, "invalid_expiry"));
    },
  );

  it("cannot revoke an invite that is used or unknown", async () => {
    const owner = await h.owner();
    await h.friend(owner);
    const [{ id }] = (await owner.get("/api/invites")).body.invites;
    expect(await owner.send("DELETE", `/api/invites/${id}`)).toMatchObject(
      refused(409, "invite_used"),
    );
    expect(await owner.send("DELETE", "/api/invites/none")).toMatchObject(
      refused(404, "not_found"),
    );
  });

  it("list people without anything about their training", async () => {
    const owner = await h.owner();
    h.time += MINUTE;
    const friend = await h.friend(owner);
    await friend.put({ version: 1, state: "private" }, null);
    const { body, text } = await owner.get("/api/accounts");
    expect(body.accounts).toHaveLength(2);
    h.time += MINUTE;
    expect((await h.device().signUp("Newcomer")).status).toBe(201);
    expect(
      (await owner.get("/api/accounts")).body.accounts.map(
        (account: { joinedBy: unknown }) => account.joinedBy,
      ),
    ).toEqual([null, "invite", "sign_up"]);
    for (const account of body.accounts)
      expect(Object.keys(account).sort()).toEqual([
        "createdAt",
        "displayName",
        "id",
        "isAdmin",
        "joinedBy",
        "lastSeenAt",
      ]);
    expect(text).not.toContain("private");
  });
});

describe("a stolen cookie", () => {
  /** Someone else's browser that has only the cookie, an hour later. */
  function steal(victim: Device): Device {
    const thief = h.device();
    thief.cookie = victim.cookie;
    h.time += HOUR;
    return thief;
  }

  it("cannot take the account over, whatever the order of requests", async () => {
    const victim = await h.friend(await h.owner());
    await victim.addPasskey("Second");
    const [{ id }] = (await victim.get("/api/passkeys")).body.passkeys;
    const thief = steal(victim);
    expect((await thief.get("/api/session")).status).toBe(200);
    for (const attempt of [
      () => thief.addPasskey("Mine"),
      () => thief.send("POST", "/api/passkeys", { response: {} }),
      () => thief.send("DELETE", `/api/passkeys/${id}`),
      () => thief.send("DELETE", "/api/account"),
    ])
      expect(await attempt()).toMatchObject(
        refused(403, "verification_required"),
      );
    // The check offers the victim's passkeys only, and the thief has none.
    const { body } = await thief.send(
      "POST",
      "/api/session/verify/options",
      {},
    );
    expect(body.options.allowCredentials).toHaveLength(2);
    expect(() => thief.authenticator.get(body.options)).toThrow(/No passkey/);
    expect((await victim.get("/api/passkeys")).body.passkeys).toHaveLength(2);
    expect((await victim.signIn()).status).toBe(200);
  });

  it("of an admin cannot open other accounts", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const thief = steal(owner);
    for (const path of [
      `/api/accounts/${friend.account}/recovery`,
      "/api/invites",
    ])
      expect(await thief.send("POST", path, {})).toMatchObject(
        refused(403, "verification_required"),
      );
    expect(
      await thief.send("PUT", "/api/sign-up/settings", { enabled: false }),
    ).toMatchObject(refused(403, "verification_required"));
    expect(h.count("recoveries")).toBe(0);
    expect(h.count("invites")).toBe(1);
    // What needs no check: looking, renaming and signing out.
    expect((await thief.get("/api/accounts")).status).toBe(200);
    expect((await thief.send("DELETE", "/api/sessions")).status).toBe(204);
  });

  it("lets a passkey be finished after a check, without starting over", async () => {
    const owner = await h.owner();
    h.time += 4 * MINUTE;
    const { body } = await owner.send("POST", "/api/passkeys/options", {});
    const response = owner.authenticator.create(body.options);
    h.time += 2 * MINUTE;
    const finish = () => owner.send("POST", "/api/passkeys", { response });
    expect(await finish()).toMatchObject(refused(403, "verification_required"));
    owner.authenticator.credentials.reverse();
    expect((await owner.verify()).status).toBe(200);
    expect((await finish()).status).toBe(201);
  });
});

describe("security events", () => {
  const events = async (device: Device) =>
    (await device.get("/api/session")).body.security as {
      type: string;
      at: string;
      by: string;
      passkeyName: string | null;
    }[];

  it("tell the owner of an account what an admin and others did", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    const made = await owner.send(
      "POST",
      `/api/accounts/${friend.account}/recovery`,
      {},
    );
    h.time += MINUTE;
    const phone = h.device();
    await phone.recover(codeIn(made.body.link));
    expect(await events(friend)).toEqual([
      {
        type: "passkey_added",
        at: "2027-01-10T12:01:00.000Z",
        by: "account",
        passkeyName: "Unknown device",
      },
      {
        type: "recovery_link_used",
        at: "2027-01-10T12:01:00.000Z",
        by: "account",
        passkeyName: null,
      },
      {
        type: "recovery_link_created",
        at: "2027-01-10T12:00:00.000Z",
        by: "admin",
        passkeyName: null,
      },
    ]);
    // Nobody sees another account's events.
    expect(await events(owner)).toEqual([]);
  });

  it("include removals and go back 90 days", async () => {
    const owner = await h.owner();
    const { id } = (await owner.addPasskey("Old")).body.passkey;
    await owner.send("DELETE", `/api/passkeys/${id}`);
    expect((await events(owner))[0]).toMatchObject({
      type: "passkey_removed",
      passkeyName: null,
    });
    h.time += 90 * DAY;
    expect(await events(owner)).toEqual([]);
  });
});

describe("the last admin", () => {
  it("cannot leave while others are there", async () => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    expect(await owner.send("DELETE", "/api/account")).toMatchObject(
      refused(409, "last_admin"),
    );
    expect((await owner.get("/api/session")).status).toBe(200);
    expect((await owner.get("/api/invites")).body.invites).toHaveLength(1);
    // With a second admin it can, and so can anyone who is not one.
    const other = await h.friend(owner);
    expect((await other.send("DELETE", "/api/account")).status).toBe(204);
    h.db
      .prepare("UPDATE accounts SET is_admin = 1 WHERE id = ?")
      .run(friend.account);
    expect((await owner.send("DELETE", "/api/account")).status).toBe(204);
    // Alone, the last one may go.
    expect((await friend.send("DELETE", "/api/account")).status).toBe(204);
    expect(h.count("accounts")).toBe(0);
  });
});

it("never lets the bootstrap token work again, even with no accounts left", async () => {
  const owner = await h.owner();
  expect((await owner.send("DELETE", "/api/account")).status).toBe(204);
  const again = () => h.device().join(TOKEN, "Stranger");
  expect(await again()).toMatchObject(refused(404, "code_invalid"));
  // Also if the last account was not deleted through the server.
  h.db.exec("DELETE FROM audit");
  expect(await again()).toMatchObject(refused(404, "code_invalid"));
});

describe("access", () => {
  const ADMIN: [string, string][] = [
    ["GET", "/api/invites"],
    ["POST", "/api/invites"],
    ["DELETE", "/api/invites/ID"],
    ["GET", "/api/sign-up/settings"],
    ["PUT", "/api/sign-up/settings"],
    ["GET", "/api/accounts"],
    ["POST", "/api/accounts/ID/recovery"],
  ];
  const ACCOUNT: [string, string][] = [
    ["GET", "/api/session"],
    ["POST", "/api/session/verify/options"],
    ["POST", "/api/session/verify"],
    ["GET", "/api/sessions"],
    ["DELETE", "/api/sessions"],
    ["DELETE", "/api/sessions/ID"],
    ["PATCH", "/api/account"],
    ["DELETE", "/api/account"],
    ["GET", "/api/passkeys"],
    ["POST", "/api/passkeys/options"],
    ["POST", "/api/passkeys"],
    ["PATCH", "/api/passkeys/ID"],
    ["DELETE", "/api/passkeys/ID"],
    ["GET", "/api/sync"],
    ["PUT", "/api/sync"],
    ["GET", "/api/sync/revisions"],
    ["GET", "/api/sync/revisions/ID"],
    ["GET", "/api/push"],
    ["PUT", "/api/push/device"],
    ["DELETE", "/api/push/device"],
    ["PUT", "/api/push/items/ID"],
  ];
  const body = (method: string) => (method === "GET" ? undefined : {});

  it.each([...ADMIN, ...ACCOUNT])(
    "%s %s needs a session",
    async (method, path) => {
      await h.owner();
      expect(await h.device().send(method, path, body(method))).toMatchObject(
        refused(401, "signed_out"),
      );
    },
  );

  it.each(ADMIN)("%s %s needs an admin", async (method, path) => {
    const owner = await h.owner();
    const friend = await h.friend(owner);
    await h.invite(owner);
    const [open] = (await owner.get("/api/invites")).body.invites;
    const { id } = (await owner.get("/api/session")).body.account;
    // Real IDs, so a missing check could not hide behind a 404.
    const real = path.replace("ID", path.includes("invites") ? open.id : id);
    const before = h.count("audit");
    expect(await friend.send(method, real, body(method))).toMatchObject(
      refused(403, "admin_only"),
    );
    expect(h.count("audit")).toBe(before);
    expect(h.count("invites")).toBe(2);
    expect(h.count("recoveries")).toBe(0);
  });

  it("covers every route the server has", async () => {
    // Fails when a route is added without being listed above.
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("api.ts", import.meta.url), "utf8");
    const routes = (access: string) =>
      [...source.matchAll(new RegExp(`${access}\\("(\\w+)", "([^"]+)"`, "g"))]
        .map(([, method, path]) => `${method} ${path.replace(/:\w+/, "ID")}`)
        .sort();
    const listed = (rows: [string, string][]) =>
      rows.map((row) => row.join(" ")).sort();
    expect(routes("admin")).toEqual(listed(ADMIN));
    expect(routes("account")).toEqual(listed(ACCOUNT));
    // Two of them, for notifications, ask for a token instead.
    expect(routes("anyone")).toHaveLength(12);
  });
});
