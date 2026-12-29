import { randomBytes } from "node:crypto";
import { request } from "node:http";
import {
  connect,
  createServer,
  type Server as SocketServer,
  type Socket,
} from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { reusableBytes } from "./db.ts";
import {
  MAX_ACCOUNT_BYTES,
  MAX_DOCUMENT_BYTES,
  MIN_DISK_BYTES,
  MIN_FREE_BYTES,
  revisionsToKeep,
} from "./sync.ts";
import type { Device } from "./testing/device.ts";
import { DAY, Harness, HOUR, MINUTE } from "./testing/harness.ts";

let h: Harness;
let owner: Device;
beforeEach(async () => {
  h = await new Harness({ MAX_SYNC_BYTES: "20000" }).start();
  owner = await h.owner();
});
afterEach(() => h.destroy());

const doc = (n: number) => ({
  format: "formline-backup",
  version: 1,
  state: { n },
});

const store = async (device: Device): Promise<string> =>
  (await device.get("/api/session")).body.storeId;

/** Writes `count` documents in a row, `every` milliseconds apart. */
async function write(device: Device, count: number, every = 0) {
  let known: string | null =
    (await device.get("/api/session")).body.lastSync?.revision ?? null;
  const revisions: string[] = [];
  for (let i = 0; i < count; i++) {
    const { status, body, text } = await device.put(doc(i), known);
    if (status !== 200) throw new Error(text);
    known = body.revision as string;
    revisions.push(known);
    h.time += every;
  }
  return revisions;
}

const list = async (device: Device) =>
  (await device.get("/api/sync/revisions")).body.revisions as {
    revision: string;
    updatedAt: string;
    bytes: number;
    current: boolean;
  }[];

describe("GET /api/sync", () => {
  it("answers 204 before the first upload", async () => {
    const { status, text } = await owner.get("/api/sync");
    expect(status).toBe(204);
    expect(text).toBe("");
    expect((await owner.get("/api/sync/revisions")).body).toEqual({
      accountId: owner.account,
      storeId: await store(owner),
      revisions: [],
    });
  });

  it("returns what was stored and where it came from", async () => {
    owner.headers["User-Agent"] =
      "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
    await owner.signIn();
    const put = await owner.put(doc(1), null);
    const origin = {
      accountId: owner.account,
      storeId: await store(owner),
    };
    expect(put.body).toEqual({
      ...origin,
      revision: expect.stringMatching(/^1\.[\w-]{12}$/),
      updatedAt: "2027-01-10T12:00:00.000Z",
    });
    const { revision, updatedAt } = put.body;
    expect(put.headers.get("etag")).toBe(`"${revision}"`);
    const got = await (await h.another(owner)).get("/api/sync");
    expect(got.body).toEqual({
      ...origin,
      baseStatus: "none",
      baseReplaced: false,
      revision,
      updatedAt,
      deviceLabel: "Chrome on Android",
      formatVersion: 1,
      data: doc(1),
    });
    expect(got.headers.get("etag")).toBe(`"${revision}"`);
    expect((await owner.get("/api/session")).body.lastSync).toEqual({
      revision,
      updatedAt,
      deviceLabel: "Chrome on Android",
    });
  });

  it("answers 304 when the device is up to date", async () => {
    const [old, current] = await write(owner, 2);
    for (const tag of [`"${current}"`, `W/"${current}"`, `"x", "${current}"`]) {
      const reply = await owner.get("/api/sync", { "If-None-Match": tag });
      expect(reply.status).toBe(304);
      expect(reply.text).toBe("");
      expect(reply.headers.get("etag")).toBe(`"${current}"`);
      expect(reply.headers.get("cache-control")).toBe("no-store");
    }
    expect(
      (await owner.get("/api/sync", { "If-None-Match": `"${old}"` })).status,
    ).toBe(200);
  });

  it("keeps accounts apart", async () => {
    const friend = await h.friend(owner);
    const [revision] = await write(owner, 1);
    expect((await friend.get("/api/sync")).status).toBe(204);
    expect(await friend.get(`/api/sync/revisions/${revision}`)).toMatchObject({
      status: 404,
      body: { error: "not_found" },
    });
    expect(await friend.put(doc(9), revision)).toMatchObject({
      status: 412,
      body: { revision: null, updatedAt: null, deviceLabel: null },
    });
    expect((await friend.put(doc(2), null)).status).toBe(200);
    expect((await owner.get("/api/sync")).body.data).toEqual(doc(0));
  });
});

describe("PUT /api/sync", () => {
  it("needs a precondition", async () => {
    expect(await owner.send("PUT", "/api/sync", doc(1))).toMatchObject({
      status: 428,
      body: { error: "precondition_required" },
    });
    expect(h.count("sync_revisions")).toBe(0);
  });

  it("refuses preconditions that could overwrite blindly", async () => {
    const [revision] = await write(owner, 1);
    const attempts: Record<string, string>[] = [
      { "If-Match": "*" },
      { "If-Match": revision },
      { "If-Match": `W/"${revision}"` },
      { "If-Match": `"${revision}", "x"` },
      { "If-Match": "" },
      { "If-Match": `"${revision}"`, "If-None-Match": "*" },
      { "If-None-Match": `"${revision}"` },
    ];
    for (const headers of attempts)
      expect(
        await owner.send("PUT", "/api/sync", doc(5), headers),
      ).toMatchObject({ status: 400, body: { error: "invalid_precondition" } });
    expect(h.count("sync_revisions")).toBe(1);
  });

  it("does not overwrite what the device has not seen", async () => {
    const phone = await h.another(owner);
    const [first] = await write(owner, 1);
    const second = await phone.put(doc(2), first);
    expect(second.status).toBe(200);
    for (const known of [first, null, "9.made-up"])
      expect(await owner.put(doc(3), known)).toMatchObject({
        status: 412,
        body: {
          error: "revision_mismatch",
          ...second.body,
          deviceLabel: "Unknown device",
        },
      });
    expect((await owner.get("/api/sync")).body.data).toEqual(doc(2));
    // Having seen it, the device may go on.
    expect((await owner.put(doc(3), second.body.revision)).status).toBe(200);
  });

  it("lets exactly one of several simultaneous writes through", async () => {
    const phone = await h.another(owner);
    const race = async (known: string | null) => {
      const results = await Promise.all(
        [0, 1, 2, 3, 4, 5].map((i) =>
          (i % 2 ? owner : phone).put(doc(i), known),
        ),
      );
      expect(results.map(({ status }) => status).sort()).toEqual([
        200, 412, 412, 412, 412, 412,
      ]);
      const winner = results.findIndex(({ status }) => status === 200);
      expect((await owner.get("/api/sync")).body).toMatchObject({
        revision: results[winner].body.revision,
        data: doc(winner),
      });
      return results[winner].body.revision as string;
    };
    await race(await race(null));
    expect(h.count("sync_revisions")).toBe(2);
  });

  it("stores the text untouched", async () => {
    const text =
      '{"version":3,"big":12345678901234567890,"n":1.0,"__proto__":{"a":1},"é":"🏋️ \\u0000 \\ud800","version2":null}\n';
    expect((await owner.put(text, null)).status).toBe(200);
    const got = await owner.get("/api/sync");
    expect(got.text).toContain(
      `"formatVersion":3,"baseStatus":"none","baseReplaced":false,"data":${text}}`,
    );
  });

  it.each([
    [{ state: {} }, null],
    [{ version: "1" }, null],
    [{ version: 1.5 }, null],
    [{ version: 7 }, 7],
  ])("records the declared version of %j as %s", async (body, version) => {
    await owner.put(body, null);
    expect((await owner.get("/api/sync")).body.formatVersion).toBe(version);
  });

  it.each([
    ["", "malformed_json"],
    ["{", "malformed_json"],
    ['{"a":1}{"b":2}', "malformed_json"],
    [Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]), "malformed_json"],
    ["[".repeat(19_000), "malformed_json"],
    ["[]", "json_object_required"],
    ["null", "json_object_required"],
    ['"text"', "json_object_required"],
    ["1", "json_object_required"],
  ])("rejects a body of %j", async (body, error) => {
    expect(await owner.put(body, null)).toMatchObject({
      status: 400,
      body: { error },
    });
    expect(h.count("sync_revisions")).toBe(0);
  });

  it("accepts a body at the limit and rejects one byte more", async () => {
    const sized = (bytes: number) =>
      JSON.stringify({ a: "x".repeat(bytes - 8) });
    expect(sized(20_000)).toHaveLength(20_000);
    const { body } = await owner.put(sized(20_000), null);
    expect(await owner.put(sized(20_001), body.revision)).toMatchObject({
      status: 413,
      body: { error: "body_too_large", maxBytes: 20_000 },
    });
    expect(h.count("sync_revisions")).toBe(1);
  });

  it("stops reading a stream that does not say how long it is", async () => {
    const { port } = new URL(h.url);
    let sent = 0;
    const reply = await new Promise<{ status: number; body: string }>(
      (resolve, reject) => {
        const upload = request({
          port,
          method: "PUT",
          path: "/api/sync",
          headers: {
            Cookie: owner.cookie,
            "Formline-Account": owner.account!,
            Origin: owner.origin,
            "Content-Type": "application/json",
            "If-None-Match": "*",
          },
        });
        const timer = setInterval(() => {
          sent += 8_000;
          upload.write(Buffer.alloc(8_000, " "));
        }, 5);
        upload.on("response", async (response) => {
          clearInterval(timer);
          let body = "";
          for await (const chunk of response) body += chunk;
          upload.destroy();
          resolve({ status: response.statusCode!, body });
        });
        upload.on("error", reject);
      },
    );
    expect(reply.status).toBe(413);
    expect(JSON.parse(reply.body).error).toBe("body_too_large");
    expect(sent).toBeLessThan(1_000_000);
  });

  it("stores nothing when the upload breaks off", async () => {
    const { port } = new URL(h.url);
    const upload = request({
      port,
      method: "PUT",
      path: "/api/sync",
      headers: {
        Cookie: owner.cookie,
        "Formline-Account": owner.account!,
        Origin: owner.origin,
        "Content-Type": "application/json",
        "If-None-Match": "*",
        "Content-Length": 100,
      },
    });
    upload.on("error", () => {});
    upload.write('{"version":1}');
    setTimeout(() => upload.destroy(), 30);
    await expect
      .poll(() => h.lines.join("\n"))
      .toMatch(/PUT \/api\/sync aborted/);
    expect(h.count("sync_revisions")).toBe(0);
    expect(h.lines.join()).not.toContain("Error in");
  });

  it("does not write for a session that ended during the upload", async () => {
    const { port } = new URL(h.url);
    const status = await new Promise<number>((resolve, reject) => {
      const body = JSON.stringify(doc(1));
      const upload = request({
        port,
        method: "PUT",
        path: "/api/sync",
        headers: {
          Cookie: owner.cookie,
          "Formline-Account": owner.account!,
          Origin: owner.origin,
          "Content-Type": "application/json",
          "If-None-Match": "*",
          "Content-Length": body.length,
        },
      });
      upload.on("response", (response) => {
        response.resume();
        resolve(response.statusCode!);
      });
      upload.on("error", reject);
      upload.write(body.slice(0, 5));
      setTimeout(() => {
        h.db.exec("DELETE FROM sessions");
        upload.end(body.slice(5));
      }, 30);
    });
    expect(status).toBe(401);
    expect(h.count("sync_revisions")).toBe(0);
  });
});

describe("earlier revisions", () => {
  it("can be listed and read back", async () => {
    const revisions = await write(owner, 3, MINUTE);
    expect(await list(owner)).toEqual(
      revisions.toReversed().map((revision, i) => ({
        revision,
        updatedAt: new Date(h.time - (i + 1) * MINUTE).toISOString(),
        deviceLabel: "Unknown device",
        formatVersion: 1,
        bytes: JSON.stringify(doc(0)).length,
        current: i === 0,
      })),
    );
    const { status, body } = await owner.get(
      `/api/sync/revisions/${revisions[0]}`,
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({ revision: revisions[0], data: doc(0) });
    // Going back is an ordinary write, so nothing is lost by it either.
    expect((await owner.put(body.data, revisions[2])).status).toBe(200);
    expect((await owner.get("/api/sync")).body.data).toEqual(doc(0));
    expect(await list(owner)).toHaveLength(4);
    expect((await owner.get("/api/sync/revisions/none")).status).toBe(404);
  });

  it("keep the latest 20 of a busy hour, and its first", async () => {
    const revisions = await write(owner, 25, MINUTE);
    expect((await list(owner)).map(({ revision }) => revision)).toEqual(
      [revisions[0], ...revisions.slice(-20)].reverse(),
    );
  });

  it("also keep the last of each day for 30 days", async () => {
    // Two a day for 40 days, then a burst of 20 on the next day.
    const daily: string[] = [];
    for (let day = 0; day < 40; day++) {
      const [, evening] = await write(owner, 2, HOUR);
      daily.push(evening);
      h.time += DAY - 2 * HOUR;
    }
    const burst = await write(owner, 20, MINUTE);
    const kept = (await list(owner)).map(({ revision }) => revision);
    // Evening copies are from 13:00, so 30 are younger than 30 days.
    expect(kept).toEqual([...burst.reverse(), ...daily.slice(-30).reverse()]);
  });

  it("are pruned for one account only, and never the current one", async () => {
    const friend = await h.friend(owner);
    const [theirs] = await write(friend, 1);
    h.time += 200 * DAY;
    await write(owner, 25);
    expect(await list(friend)).toMatchObject([
      { revision: theirs, current: true },
    ]);
    expect((await friend.put(doc(1), theirs)).status).toBe(200);
  });

  it("never reuse a revision, even after the database goes back in time", async () => {
    const [first, second] = await write(owner, 2);
    // What restoring an older backup does.
    h.db.prepare("DELETE FROM sync_revisions WHERE revision = ?").run(second);
    const phone = await h.another(owner);
    const replacement = await phone.put(doc(7), first);
    expect(replacement.body.revision).toMatch(/^2\./);
    // The device that wrote the lost "2" is stopped instead of matching.
    expect((await owner.put(doc(8), second)).status).toBe(412);
  });
});

describe("a version that someone knowingly replaced", () => {
  /** Uploads that carry on from the current version, until `until`. */
  async function carryOn(until: number, every: number) {
    let known = (await list(owner))[0].revision;
    while (h.time + every <= until) {
      h.time += every;
      const { status, body, text } = await owner.put(doc(h.time), known);
      if (status !== 200) throw new Error(text);
      known = body.revision;
    }
    return known;
  }
  const kept = async (revision: string) =>
    (await list(owner)).some((each) => each.revision === revision);

  it("stays for 30 days, however busy the account is", async () => {
    // The next day: a conflict at 10:10, answered at 10:12, and then a workout
    // that is uploaded every 2 minutes.
    h.time = Date.parse("2027-01-11T10:00:00Z");
    const [, base] = await write(owner, 2, 5 * MINUTE);
    const lost = (await owner.put(doc(-1), base)).body.revision;
    h.time += 2 * MINUTE;
    await owner.put(doc(-2), lost, true);
    const answered = h.time;
    await carryOn(Date.parse("2027-01-11T11:02:00Z"), 2 * MINUTE);
    expect(await kept(lost)).toBe(true);
    expect((await owner.get(`/api/sync/revisions/${lost}`)).body.data).toEqual(
      doc(-1),
    );
    // An ordinary version of that hour is gone by now.
    await carryOn(Date.parse("2027-01-11T12:02:00Z"), 2 * MINUTE);
    expect(await kept(base)).toBe(false);
    expect(await kept(lost)).toBe(true);
    await carryOn(answered + 30 * DAY, 12 * HOUR);
    expect(await kept(lost)).toBe(true);
    await carryOn(h.time + DAY, DAY);
    expect(await kept(lost)).toBe(false);
  });

  it("is only what the upload replaces, and only if it is stored", async () => {
    const [first, second] = await write(owner, 2);
    for (const [headers, known] of [
      [{ "Formline-Replaces": `"${first}"` }, second],
      [{ "Formline-Replaces": second }, second],
      [{ "Formline-Replaces": "*" }, second],
    ] as const)
      expect(
        await owner.send("PUT", "/api/sync", doc(3), {
          "If-Match": `"${known}"`,
          ...headers,
        }),
      ).toMatchObject({ status: 400, body: { error: "invalid_precondition" } });
    expect(
      (
        await owner.send("PUT", "/api/sync", doc(3), {
          "If-None-Match": "*",
          "Formline-Replaces": "*",
        })
      ).status,
    ).toBe(400);
    expect((await owner.put(doc(3), first, true)).status).toBe(412);
    expect(
      h.db
        .prepare("SELECT count(*) AS n FROM sync_lineage WHERE replaced_at")
        .get()!.n,
    ).toBe(0);
  });

  it("is said to every device that had it or something before it", async () => {
    const [first, lost] = await write(owner, 2);
    const winner = (await owner.put(doc(5), lost, true)).body.revision;
    const latest = (await owner.put(doc(6), winner)).body.revision;
    const replaced = async (base: string) =>
      (await owner.get("/api/sync", { "If-None-Match": `"${base}"` })).body
        .baseReplaced;
    expect(await replaced(first)).toBe(true);
    expect(await replaced(lost)).toBe(true);
    expect(await replaced(winner)).toBe(false);
    expect(await replaced("9.unknown")).toBe(false);
    expect((await owner.get("/api/sync")).body.baseReplaced).toBe(false);
    // Also long after the document itself is gone.
    h.time += 100 * DAY;
    await write(owner, 25);
    expect(await kept(lost)).toBe(false);
    expect(await replaced(lost)).toBe(true);
    expect(await replaced(latest)).toBe(false);
  });

  it("gives way after 20 newer ones, and otherwise only to the newest 5", () => {
    const now = Date.parse("2027-01-10T12:00:00Z");
    const row = (seq: number, replaced: boolean, bytes = 100) => ({
      seq,
      at: now - (200 - seq) * MINUTE,
      bytes,
      replacedAt: replaced ? now - (199 - seq) * MINUTE : null,
    });
    const rows = Array.from({ length: 200 }, (_, seq) =>
      row(seq, seq < 60 && seq % 2 === 0),
    ).reverse();
    const pinned = [...revisionsToKeep(rows, now)].filter(
      (seq) => seq < 60 && seq % 2 === 0,
    );
    expect(pinned.length).toBeGreaterThanOrEqual(20);
    for (let seq = 20; seq < 60; seq += 2) expect(pinned).toContain(seq);
    // All fit at the size of five years of the heaviest training.
    const large = (count: number, bytes: number) =>
      Array.from({ length: count }, (_, seq) =>
        row(seq, seq < 20, bytes),
      ).reverse();
    expect(revisionsToKeep(large(25, 411_000), now).size).toBe(25);
    // No document is larger than this, so nothing passes the limit.
    const kept = revisionsToKeep(large(25, MAX_DOCUMENT_BYTES), now).size;
    expect(kept).toBe(5);
    expect(kept * MAX_DOCUMENT_BYTES).toBeLessThanOrEqual(MAX_ACCOUNT_BYTES);
  });
});

it("stores large random documents faithfully", async () => {
  const data = { version: 1, noise: randomBytes(14_000).toString("base64") };
  await owner.put(data, null);
  expect((await owner.get("/api/sync")).body.data).toEqual(data);
});

describe("whose data it is", () => {
  it("has to be said, and to be right, on every sync request", async () => {
    const friend = await h.friend(owner);
    const [revision] = await write(owner, 1);
    await friend.put(doc(9), null);
    const ACCOUNT = "Formline-Account";
    // A tab of the owner's stays open while the friend signs in.
    owner.cookie = friend.cookie;
    const requests = (headers: Record<string, string | null>) => [
      owner.send("GET", "/api/sync", undefined, headers),
      owner.send("PUT", "/api/sync", doc(1), {
        "If-None-Match": "*",
        ...headers,
      }),
      owner.send("PUT", "/api/sync", doc(1), {
        "If-Match": `"${revision}"`,
        ...headers,
      }),
      owner.send("GET", "/api/sync/revisions", undefined, headers),
      owner.send("GET", `/api/sync/revisions/${revision}`, undefined, headers),
    ];
    for (const value of [owner.account, null, "", "someone"])
      for (const reply of await Promise.all(requests({ [ACCOUNT]: value })))
        expect(reply).toMatchObject({
          status: 409,
          body: { error: "account_mismatch", accountId: friend.account },
        });
    expect(h.count("sync_revisions")).toBe(2);
    expect((await friend.get("/api/sync")).body.data).toEqual(doc(9));
  });

  it("stops a first upload into an account that is still empty", async () => {
    const friend = await h.friend(owner);
    owner.cookie = friend.cookie;
    expect((await owner.put(doc(1), null)).status).toBe(409);
    expect((await friend.get("/api/sync")).status).toBe(204);
  });

  it("can be said on other requests too, such as deleting the account", async () => {
    const friend = await h.friend(owner);
    owner.cookie = friend.cookie;
    expect(
      await owner.send("DELETE", "/api/account", undefined, {
        "Formline-Account": owner.account,
      }),
    ).toMatchObject({ status: 409, body: { error: "account_mismatch" } });
    expect(h.count("accounts")).toBe(2);
  });

  it("is in every answer, with the store", async () => {
    const storeId = await store(owner);
    const empty = await owner.get("/api/sync");
    const put = await owner.put(doc(1), null);
    const { revision } = put.body;
    const replies = [
      empty,
      put,
      await owner.put(doc(1), null),
      await owner.get("/api/sync"),
      await owner.get("/api/sync", { "If-None-Match": `"${revision}"` }),
      await owner.get("/api/sync/revisions"),
      await owner.get(`/api/sync/revisions/${revision}`),
    ];
    expect(replies.map(({ status }) => status)).toEqual([
      204, 200, 412, 200, 304, 200, 200,
    ]);
    for (const { headers, body } of replies) {
      expect(headers.get("formline-account")).toBe(owner.account);
      expect(headers.get("formline-store")).toBe(storeId);
      if (body)
        expect(body).toMatchObject({ accountId: owner.account, storeId });
    }
  });
});

describe("baseStatus", () => {
  const status = async (known: string) =>
    (await owner.get("/api/sync", { "If-None-Match": known })).body.baseStatus;

  it("is ancestor only for a revision the current one descends from", async () => {
    const friend = await h.friend(owner);
    const [first, second] = await write(owner, 3);
    const [theirs] = await write(friend, 1);
    expect(await status(`"${first}"`)).toBe("ancestor");
    expect(await status(`"${second}"`)).toBe("ancestor");
    for (const known of [
      '"9.lost"',
      `"${theirs}"`,
      `"${first}", "9.lost"`,
      first,
      "",
    ])
      expect(await status(known)).toBe("unknown");
  });

  it("still knows a revision whose document was pruned long ago", async () => {
    const [first] = await write(owner, 1);
    h.time += 60 * DAY;
    await write(owner, 25, MINUTE);
    expect((await owner.get(`/api/sync/revisions/${first}`)).status).toBe(404);
    expect(await status(`"${first}"`)).toBe("ancestor");
  });

  it("is unknown once the server has gone back, even past the same number", async () => {
    const [, lost] = await write(owner, 2);
    for (const table of ["sync_revisions", "sync_lineage"])
      h.db.prepare(`DELETE FROM ${table} WHERE revision = ?`).run(lost);
    expect(await status(`"${lost}"`)).toBe("unknown");
    await write(owner, 3);
    expect(await status(`"${lost}"`)).toBe("unknown");
  });
});

describe("room", () => {
  it("survives a device that uploads rubbish for an hour", async () => {
    const [good] = await write(owner, 1);
    h.time += 5 * MINUTE;
    await write(owner, 25, MINUTE);
    expect((await owner.get(`/api/sync/revisions/${good}`)).body.data).toEqual(
      doc(0),
    );
  });

  it("is kept for the first and last of each hour of a day", async () => {
    // Four an hour for 30 hours.
    const all = await write(owner, 120, 15 * MINUTE);
    const kept = new Set((await list(owner)).map(({ revision }) => revision));
    for (let hour = 7; hour < 30; hour++) {
      expect(kept).toContain(all[hour * 4]);
      expect(kept).toContain(all[hour * 4 + 3]);
    }
    expect(kept).not.toContain(all[40 + 1]);
    expect(kept.size).toBeLessThan(65);
  });

  it("is capped per account, giving up the least useful copies first", () => {
    const now = 100 * DAY - 1;
    // One a day for 40 days, then one every 10 minutes for 5 hours.
    const daily = Array.from({ length: 40 }, (_, i) => now - (40 - i) * DAY);
    const busy = Array.from({ length: 30 }, (_, i) => now - (29 - i) * 6e5);
    const rows = [...daily, ...busy]
      .map((at, seq) => ({ seq, at, bytes: 100 }))
      .reverse();
    const kept = (maxBytes?: number) =>
      [...revisionsToKeep(rows, now, maxBytes)].sort((a, b) => a - b);
    const newest = [65, 66, 67, 68, 69];
    expect(kept(0)).toEqual(newest);
    expect(kept(1_000)).toEqual([35, 36, 37, 38, 39, ...newest]);
    // All 29 days with the newest 5, and nothing else.
    expect(kept(3_400)).toEqual([
      ...Array.from({ length: 29 }, (_, i) => i + 11),
      ...newest,
    ]);
    expect(kept().length).toBeGreaterThan(50);
  });

  it("runs out before the disk does, without touching what is there", async () => {
    const [revision] = await write(owner, 1);
    h.free = MIN_FREE_BYTES - 1;
    expect(await owner.put(doc(5), revision)).toMatchObject({
      status: 507,
      body: { error: "storage_full" },
    });
    expect((await owner.get("/api/sync")).body.data).toEqual(doc(0));
    h.free = MIN_FREE_BYTES;
    expect((await owner.put(doc(5), revision)).status).toBe(200);
  });

  it("comes back when accounts are deleted, though the file stays as large", async () => {
    // A disk with 1 MB for the database, above what always stays free.
    const size = () =>
      Number(h.db.prepare("PRAGMA page_count").get()!.page_count) * 4096;
    const disk = size() + 1024 * 1024 + MIN_FREE_BYTES;
    Object.defineProperty(h, "free", { get: () => disk - size() });
    const noise = () => ({ n: randomBytes(14_000).toString("base64") });
    const people = [];
    let refused;
    while (!refused) {
      const friend = await h.friend(owner);
      people.push(friend);
      let known: string | null = null;
      for (let i = 0; i < 20 && !refused; i++) {
        const reply = await friend.put(noise(), known);
        if (reply.status === 200) known = reply.body.revision;
        else refused = reply;
      }
    }
    expect(refused).toMatchObject({
      status: 507,
      body: { error: "storage_full" },
    });
    expect(people.length).toBeGreaterThan(2);
    const health = async () => (await owner.get("/healthz")).body.degraded;
    expect(await health()).toEqual(["low_space"]);
    expect((await owner.put(noise(), null)).status).toBe(507);

    const full = size();
    for (const friend of people.slice(1))
      expect((await friend.send("DELETE", "/api/account")).status).toBe(204);
    expect(size()).toBe(full);
    expect(reusableBytes(h.db)).toBeGreaterThan(500_000);
    let known = null;
    for (let i = 0; i < 20; i++) {
      const reply = await owner.put(noise(), known);
      expect(reply.status).toBe(200);
      known = reply.body.revision;
    }
    expect(size()).toBe(full);
    // Not without room for the write-ahead log, however much is free inside.
    Object.defineProperty(h, "free", { value: MIN_DISK_BYTES - 1 });
    expect((await owner.put(noise(), known)).status).toBe(507);
  });

  it("is refused cleanly when the disk is full after all", async () => {
    const [revision] = await write(owner, 1);
    const pages = h.db.prepare("PRAGMA page_count").get()!.page_count;
    h.db.exec(`PRAGMA max_page_count = ${pages}`);
    const noise = { noise: randomBytes(14_000).toString("base64") };
    let last = revision;
    let reply = await owner.put(noise, last);
    // Free pages inside the file are used up first.
    while (reply.status === 200) {
      last = reply.body.revision;
      reply = await owner.put(noise, last);
    }
    expect(reply).toMatchObject({
      status: 507,
      body: { error: "storage_full" },
    });
    // Reading goes on, also for a session that is due to be extended.
    h.time += 2 * DAY;
    expect((await owner.get("/api/sync")).body.revision).toBe(last);
  });

  it("is shared by two uploads at a time", async () => {
    const friends = [await h.friend(owner), await h.friend(owner)];
    const { port } = new URL(h.url);
    const slow = friends.map((friend) => {
      const socket = connect(Number(port), "127.0.0.1");
      socket.on("error", () => {});
      socket.write(
        `PUT /api/sync HTTP/1.1\r\nHost: x\r\nCookie: ${friend.cookie}\r\nFormline-Account: ${friend.account}\r\nOrigin: ${owner.origin}\r\nContent-Type: application/json\r\nIf-Match: "x"\r\nContent-Length: 15000\r\n\r\n{`,
      );
      return socket;
    });
    await new Promise((done) => setTimeout(done, 100));
    const started = performance.now();
    const refused = await owner.put(doc(1), null);
    expect(refused).toMatchObject({ status: 503, body: { error: "busy" } });
    expect(refused.headers.get("retry-after")).toBe("5");
    expect(performance.now() - started).toBeGreaterThan(4_000);
    // Reading is not held up, and a waiting upload goes on when one leaves.
    expect((await owner.get("/api/sync")).status).toBe(204);
    const waiting = owner.put(doc(1), null);
    setTimeout(() => slow[0].destroy(), 50);
    expect((await waiting).status).toBe(200);
    slow[1].destroy();
  }, 15_000);
});

describe("someone who stalls", () => {
  let big: Harness;
  let other: Device;
  /**
   * A second way into the same server, through a Unix socket. Over TCP, Linux
   * lets its buffers grow until they can hold all of a large download. The
   * server is then done with it at once, however little the client reads, and
   * nothing stalls. The buffers of a Unix socket stay small.
   */
  let door: SocketServer;
  let doorPath: string;
  const sockets: Socket[] = [];
  const LARGE = { version: 1, notes: "x".repeat(6_000_000) };

  beforeEach(async () => {
    big = new Harness();
    big.transferMs = 1_500;
    await big.start();
    door = createServer((socket) => big.server.emit("connection", socket));
    doorPath = join(big.dir, "door");
    await new Promise<void>((done) => door.listen(doorPath, done));
    other = await big.owner();
  });
  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.destroy();
    door.close();
    await big.destroy();
  });

  /** Sends a request by hand. Nobody reads the answer unless a test does. */
  function begin(device: Device, method: string, more = "") {
    const socket = connect(doorPath);
    socket.on("error", () => {});
    socket.pause();
    socket.write(
      `${method} /api/sync HTTP/1.1\r\nHost: x\r\nCookie: ${device.cookie}\r\nFormline-Account: ${device.account}\r\nOrigin: ${device.origin}\r\nContent-Type: application/json\r\n${more}\r\n`,
    );
    sockets.push(socket);
    return socket;
  }
  const soon = (ms = 200) => new Promise((done) => setTimeout(done, ms));
  async function quickly<T>(work: Promise<T>): Promise<T> {
    const started = performance.now();
    const result = await work;
    expect(performance.now() - started).toBeLessThan(1_000);
    return result;
  }

  it("in two uploads holds up only their own account, and not for long", async () => {
    const friend = await big.friend(other);
    for (let i = 0; i < 2; i++)
      begin(friend, "PUT", "If-None-Match: *\r\nContent-Length: 9000\r\n");
    await soon();
    expect((await quickly(other.put(doc(1), null))).status).toBe(200);
    // Both have run out of time by then.
    expect((await friend.put(doc(1), null)).status).toBe(200);
  }, 15_000);

  it("in six downloads holds up only their own account, and not for long", async () => {
    const friend = await big.friend(other);
    expect((await friend.put(LARGE, null)).status).toBe(200);
    await other.put(doc(1), null);
    const slow = Array.from({ length: 6 }, () => begin(friend, "GET"));
    await soon();
    expect((await quickly(other.get("/api/sync"))).status).toBe(200);
    // Reading a little now and then does not help either. Only one of the six
    // is sent the log at a time, and which comes first is up to the network:
    // the rest wait for their turn or are told to come back.
    const read = slow.map(() => 0);
    const served = new Promise<number>((found) =>
      slow.forEach((socket, i) =>
        socket.on("data", (chunk: Buffer) => {
          if (!read[i] && chunk.toString("latin1").startsWith("HTTP/1.1 200"))
            found(i);
          read[i] += chunk.length;
          socket.pause();
        }),
      ),
    );
    const trickle = setInterval(() => {
      for (const socket of slow) socket.resume();
    }, 50);
    const started = performance.now();
    const first = await served;
    // A download that is not cut off ends as well, but leaves its connection
    // open, so waiting for "close" alone would say nothing but "timed out".
    await new Promise<void>((done) => {
      if (slow[first].destroyed) return done();
      slow[first].on("close", () => done());
      slow[first].on("data", () => {
        if (read[first] >= LARGE.notes.length) done();
      });
    });
    clearInterval(trickle);
    expect(read[first]).toBeLessThan(LARGE.notes.length);
    // The server gave up on it. The only one it finished is the other account's.
    const downloads = big.lines.filter((line) =>
      line.startsWith("GET /api/sync "),
    );
    expect(downloads).toContainEqual(expect.stringContaining(" aborted "));
    expect(downloads.filter((line) => line.includes(" 200 "))).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(10_000);
  }, 20_000);

  it("gets an answer that says to come back", async () => {
    const friend = await big.friend(other);
    expect((await friend.put(LARGE, null)).status).toBe(200);
    for (let i = 0; i < 9; i++) begin(friend, "GET");
    await soon();
    const refused = await quickly(friend.get("/api/sync"));
    expect(refused).toMatchObject({ status: 503, body: { error: "busy" } });
    expect(refused.headers.get("retry-after")).toBe("5");
  });
});

it("refuses a document that hardly shrinks, and says how large is too large", async () => {
  const roomy = await new Harness().start();
  try {
    const device = await roomy.owner();
    const text = (bytes: number) =>
      JSON.stringify({ n: randomBytes(bytes).toString("base64") });
    const large = text(2_500_000);
    expect(await device.put(large, null)).toMatchObject({
      status: 413,
      body: { error: "body_too_large", maxBytes: large.length - 1 },
    });
    expect((await device.put(text(1_900_000), null)).status).toBe(200);
  } finally {
    await roomy.destroy();
  }
});
