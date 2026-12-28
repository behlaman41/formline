import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Device } from "./testing/device.ts";
import { codeIn, Device as Browser } from "./testing/device.ts";
import { Harness, MINUTE, ORIGIN } from "./testing/harness.ts";
import { generateKeyPairSync, randomBytes } from "node:crypto";

/*
 * Two accounts, where one knows every ID the other has and tries to use them.
 * Each part ends by looking at what the first one still has.
 */

const KEYS = generateKeyPairSync("ec", { namedCurve: "P-256" });
const vapid = KEYS.privateKey.export({ format: "jwk" }).d!;

let h: Harness;
let owner: Device;
let ann: Device;
let bob: Device;
beforeEach(async () => {
  h = await new Harness({ VAPID_PRIVATE_KEY: vapid }).start();
  owner = await h.owner();
  ann = await h.friend(owner, "Ann");
  bob = await h.friend(owner, "Bob");
});
afterEach(() => h.destroy());

const refused = (status: number, error: string) => ({
  status,
  body: { error },
});
const idOf = async (device: Device) =>
  (await device.get("/api/session")).body.account.id as string;

const subscription = (name: string) => {
  const { x, y } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  }).publicKey.export({ format: "jwk" });
  const key = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(x!, "base64url"),
    Buffer.from(y!, "base64url"),
  ]);
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
    p256dh: key.toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
    rest: true,
    reminder: true,
  };
};
const items = (title: string) => ({
  now: new Date(h.time).toISOString(),
  items: [
    {
      when: new Date(h.time + 120 * MINUTE).toISOString(),
      title,
      body: "Text",
      open: "#/today",
    },
  ],
});
/** Everything an account has, straight from the database. */
const rowsOf = (id: string) =>
  JSON.stringify(
    [
      "SELECT * FROM accounts WHERE id = ?",
      "SELECT * FROM passkeys WHERE account_id = ? ORDER BY id",
      "SELECT * FROM sessions WHERE account_id = ? ORDER BY id",
      "SELECT * FROM sync_revisions WHERE account_id = ? ORDER BY seq",
      "SELECT * FROM sync_lineage WHERE account_id = ? ORDER BY seq",
      "SELECT * FROM push_devices WHERE account_id = ?",
      "SELECT * FROM push_items WHERE account_id = ?",
      "SELECT * FROM push_settings WHERE account_id = ?",
      "SELECT * FROM recoveries WHERE account_id = ?",
    ].map((sql) => h.db.prepare(sql).all(id)),
  );

describe("someone else's IDs", () => {
  it("open and change nothing, in a path, a body or a header", async () => {
    const annId = await idOf(ann);
    const { revision } = (await ann.put({ log: "Ann's" }, null)).body;
    await ann.send("PUT", "/api/push/device", {
      ...subscription("ann"),
      reminderAt: 600,
    });
    await ann.send("PUT", "/api/push/items/reminder", items("Ann's"));
    const [passkey] = (await ann.get("/api/passkeys")).body.passkeys;
    const { session } = (await ann.get("/api/session")).body;
    const credential = ann.authenticator.credentials[0].id;
    const before = rowsOf(annId);
    expect(before).toContain("Ann's");

    const claims = {
      id: annId,
      accountId: annId,
      account_id: annId,
      sessionId: session.id,
      passkeyId: passkey.id,
      credentialId: credential,
      isAdmin: true,
      is_admin: 1,
    };
    const missing = refused(404, "not_found");
    for (const id of [passkey.id, credential]) {
      expect(
        await bob.send("PATCH", `/api/passkeys/${id}`, {
          ...claims,
          name: "Mine",
        }),
      ).toMatchObject(missing);
      expect(
        await bob.send("DELETE", `/api/passkeys/${id}`, claims),
      ).toMatchObject(missing);
    }
    expect(
      await bob.send("DELETE", `/api/sessions/${session.id}`, claims),
    ).toMatchObject(missing);
    expect(await bob.get(`/api/sync/revisions/${revision}`)).toMatchObject(
      missing,
    );
    // Bob's own account, whatever else the request says.
    expect((await bob.get(`/api/sync?accountId=${annId}`)).status).toBe(204);
    expect((await bob.get("/api/sync/revisions")).body.revisions).toEqual([]);
    expect(
      (await bob.send("PATCH", "/api/account", { ...claims, displayName: "B" }))
        .body.account,
    ).toMatchObject({ id: await idOf(bob), isAdmin: false });
    for (const path of ["/api/sync", "/api/sync/revisions", "/api/push"])
      expect(await bob.get(path, { "Formline-Account": annId })).toMatchObject(
        refused(409, "account_mismatch"),
      );
    expect(
      await bob.send("PUT", "/api/sync", claims, {
        "Formline-Account": annId,
        "If-Match": `"${revision}"`,
      }),
    ).toMatchObject(refused(409, "account_mismatch"));
    expect(await bob.put(claims, revision)).toMatchObject({
      status: 412,
      body: { revision: null },
    });

    await bob.send("PUT", "/api/push/device", {
      ...claims,
      ...subscription("bob"),
      reminderAt: 60,
    });
    await bob.send("PUT", "/api/push/items/reminder", {
      ...claims,
      ...items("Bob's"),
    });
    await bob.send("PUT", "/api/push/items/rest", {
      ...claims,
      session_id: session.id,
      ...items("Bob's"),
      items: [],
    });
    await bob.send("DELETE", "/api/push/device", claims);
    expect((await bob.send("DELETE", "/api/sessions", claims)).status).toBe(
      204,
    );
    expect(rowsOf(annId)).toBe(before);
  });

  it("do not end up in another account's notifications", async () => {
    await ann.send("PUT", "/api/push/device", subscription("ann"));
    await bob.send("PUT", "/api/push/device", subscription("bob"));
    await ann.send("PUT", "/api/push/items/reminder", items("Ann's"));
    await bob.send("PUT", "/api/push/items/reminder", items("Bob's"));
    const targets = h.db
      .prepare(
        `SELECT i.title, d.endpoint FROM push_items i
         JOIN push_devices d ON d.account_id = i.account_id ORDER BY i.title`,
      )
      .all();
    expect(targets.map((row) => ({ ...row }))).toEqual([
      { title: "Ann's", endpoint: expect.stringMatching(/\/ann$/) },
      { title: "Bob's", endpoint: expect.stringMatching(/\/bob$/) },
    ]);
  });
});

describe("one browser that two people use", () => {
  it("has only the second one's session and notifications", async () => {
    const annId = await idOf(ann);
    const same = subscription("shared");
    await ann.send("PUT", "/api/push/device", same);
    await ann.send("PUT", "/api/push/items/reminder", items("Ann's"));
    // Bob signs in over Ann, who never signed out.
    const shared = new Browser(h.url, ORIGIN, bob.authenticator);
    shared.cookie = ann.cookie;
    const old = ann.cookie;
    expect((await shared.signIn()).status).toBe(200);
    expect(
      await ann.send("GET", "/api/session", undefined, { Cookie: old }),
    ).toMatchObject(refused(401, "signed_out"));
    expect(h.count("push_devices")).toBe(0);
    await shared.send("PUT", "/api/push/device", same);
    const [device] = h.db.prepare("SELECT account_id FROM push_devices").all();
    expect(device.account_id).not.toBe(annId);
  });
});

describe("a passkey", () => {
  /** The same credential, offered for another challenge. */
  const again = async (device: Device, path: string, start: object) => {
    const { options } = (await device.send("POST", `${path}/options`, start))
      .body;
    const made = device.authenticator.create(options);
    const known = ann.authenticator.credentials[0].id;
    // The ID is in the signed part, so it is changed there as well.
    const from = Buffer.from(made.id, "base64url");
    const data = Buffer.from(made.response.attestationObject, "base64url");
    Buffer.from(known, "base64url").copy(data, data.indexOf(from));
    return device.send("POST", path, {
      response: {
        ...made,
        id: known,
        rawId: known,
        response: {
          ...made.response,
          attestationObject: data.toString("base64url"),
        },
      },
    });
  };

  it("belongs to one account, however a second one asks for it", async () => {
    const taken = refused(409, "passkey_exists");
    const accounts = h.count("accounts");
    const keys = h.count("passkeys");
    const code = await h.invite(owner);
    const recovery = codeIn(
      (
        await owner.send(
          "POST",
          `/api/accounts/${await idOf(bob)}/recovery`,
          {},
        )
      ).body.link,
    );
    const stranger = h.device();
    expect(
      await again(stranger, "/api/sign-up", { displayName: "New" }),
    ).toMatchObject(taken);
    expect(
      await again(stranger, "/api/join", { code, displayName: "New" }),
    ).toMatchObject(taken);
    expect(
      await again(stranger, "/api/recover", { code: recovery }),
    ).toMatchObject(taken);
    expect(await again(bob, "/api/passkeys", {})).toMatchObject(taken);
    expect(await again(ann, "/api/passkeys", {})).toMatchObject(taken);
    expect(stranger.cookie).toBe("");
    expect(h.count("accounts")).toBe(accounts);
    expect(h.count("passkeys")).toBe(keys);
    // The refusal used neither code up, and Ann's own passkey still opens hers.
    expect((await h.device().join(code, "Newcomer")).status).toBe(201);
    expect((await stranger.recover(recovery)).body.account.displayName).toBe(
      "Bob",
    );
    ann.authenticator.credentials.length = 1;
    expect((await ann.signIn()).body.account.displayName).toBe("Ann");
  });

  it("cannot be finished anywhere but where it was started", async () => {
    const start = async (device: Device, path: string, body: object = {}) => {
      const { options } = (await device.send("POST", `${path}/options`, body))
        .body;
      return { response: device.authenticator.create(options) };
    };
    const over = refused(400, "challenge_expired");
    const before = h.count("passkeys");
    expect(
      await bob.send(
        "POST",
        "/api/passkeys",
        await start(ann, "/api/passkeys"),
      ),
    ).toMatchObject(over);
    const name = { displayName: "New" };
    for (const path of ["/api/join", "/api/recover"])
      expect(
        await bob.send("POST", path, await start(bob, "/api/sign-up", name)),
      ).toMatchObject(over);
    expect(
      await bob.send(
        "POST",
        "/api/passkeys",
        await start(h.device(), "/api/sign-up", name),
      ),
    ).toMatchObject(over);
    expect(
      await h
        .device()
        .send("POST", "/api/sign-up", await start(bob, "/api/passkeys")),
    ).toMatchObject(over);
    expect(h.count("passkeys")).toBe(before);
  });

  it("does not sign in for the account that another handle names", async () => {
    const { userHandle } = bob.authenticator.credentials[0];
    expect(
      await h.device(ann.authenticator).signIn({ userHandle }),
    ).toMatchObject(refused(401, "passkey_rejected"));
  });
});

describe("a deleted account", () => {
  it("leaves nothing but the audit log, and nobody else is touched", async () => {
    const annId = await idOf(ann);
    const bobId = await idOf(bob);
    for (const device of [ann, bob]) {
      await device.put({ version: 1 }, null);
      await device.send("PUT", "/api/push/device", {
        ...subscription(device === ann ? "ann" : "bob"),
        reminderAt: 600,
      });
      await device.send("PUT", "/api/push/items/reminder", items("Time"));
    }
    await owner.send("POST", `/api/accounts/${annId}/recovery`, {});
    const second = await h.another(ann);
    const kept = rowsOf(bobId);
    expect((await ann.send("DELETE", "/api/account")).status).toBe(204);
    expect(JSON.parse(rowsOf(annId)).flat()).toEqual([]);
    expect(rowsOf(bobId)).toBe(kept);
    expect(await second.get("/api/session")).toMatchObject(
      refused(401, "signed_out"),
    );
    expect(await h.device(ann.authenticator).signIn()).toMatchObject(
      refused(401, "passkey_rejected"),
    );
  });
});

describe("a name that someone has", () => {
  const taken = refused(409, "name_taken");
  const same = [
    "Ann",
    "ANN",
    "  ann ",
    "\uff21nn", // A full-width A
  ];
  const signUpOptions = (displayName: string) =>
    h.device().send("POST", "/api/sign-up/options", { displayName });

  it.each(same)("cannot be used to sign up or join, as %j", async (name) => {
    const accounts = h.count("accounts");
    expect(await h.device().signUp(name)).toMatchObject(taken);
    const code = await h.invite(owner);
    expect(await h.device().join(code, name)).toMatchObject(taken);
    expect(h.count("accounts")).toBe(accounts);
    // Nobody has made a passkey for nothing, and the invite still works.
    expect((await h.device().join(code, "Anna")).status).toBe(201);
  });

  it("compares spaces, accents and letters without a single small form", async () => {
    await h.device().signUp("Zoe\u0301  Gro\u00df");
    for (const name of ["Zoé Groß", "zoé gross", "ZOÉ\u00a0GROSS"])
      expect(await signUpOptions(name)).toMatchObject(taken);
    expect((await signUpOptions("Zoe Gross")).status).toBe(200);
    await h.device().signUp("Alex \u{1F3CB}\uFE0F");
    expect(await signUpOptions("alex \u{1F3CB}")).toMatchObject(taken);
  });

  it("goes to one of two people who sign up at the same moment", async () => {
    const finish = await Promise.all(
      ["Cleo", "cleo"].map(async (displayName) => {
        const device = h.device();
        const { options } = (
          await device.send("POST", "/api/sign-up/options", { displayName })
        ).body;
        const response = device.authenticator.create(options);
        return () => device.send("POST", "/api/sign-up", { response });
      }),
    );
    const answers = await Promise.all(finish.map((send) => send()));
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(answers.find(({ status }) => status === 409)).toMatchObject(taken);
  });

  it("cannot be taken by renaming either, but one's own can be respelled", async () => {
    const rename = (displayName: string) =>
      bob.send("PATCH", "/api/account", { displayName });
    expect(await rename("ann")).toMatchObject(taken);
    expect((await bob.get("/api/session")).body.account.displayName).toBe(
      "Bob",
    );
    expect((await rename("BOB")).body.account.displayName).toBe("BOB");
    expect((await rename("Robert")).status).toBe(200);
    expect((await signUpOptions("Bob")).status).toBe(200);
  });

  it("stays with accounts that shared one before", async () => {
    h.db.prepare("UPDATE accounts SET display_name = 'Ann'").run();
    expect((await bob.signIn()).body.account.displayName).toBe("Ann");
    expect((await bob.put({ version: 1 }, null)).status).toBe(200);
    expect(
      (await bob.send("PATCH", "/api/account", { displayName: "ann" })).status,
    ).toBe(200);
    expect(
      (await bob.send("PATCH", "/api/account", { displayName: "Bob" })).status,
    ).toBe(200);
  });

  it("cannot be guessed at without end", async () => {
    const answers = [];
    for (let i = 0; i < 25; i++)
      answers.push(
        (await bob.send("PATCH", "/api/account", { displayName: "Ann" }))
          .status,
      );
    expect(answers.at(0)).toBe(409);
    expect(answers.at(-1)).toBe(429);
    const stranger = h.device();
    for (let i = 0; i < 20; i++)
      await stranger.send("POST", "/api/sign-up/options", {
        displayName: "Ann",
      });
    expect(
      await stranger.send("POST", "/api/sign-up/options", {
        displayName: "Ann",
      }),
    ).toMatchObject(refused(429, "rate_limited"));
  });
});

describe("a passkey's label", () => {
  it.each(["", "   ", "\u200b", "a\u0000b", "x".repeat(61), 5, null, ["a"]])(
    "cannot be %j",
    async (name) => {
      const [{ id }] = (await ann.get("/api/passkeys")).body.passkeys;
      const wrong = refused(400, "invalid_name");
      expect(
        await ann.send("PATCH", `/api/passkeys/${id}`, { name }),
      ).toMatchObject(wrong);
      expect(await ann.addPasskey(name as string)).toMatchObject(wrong);
    },
  );
});
