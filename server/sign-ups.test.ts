import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SIGN_UPS_PER_DAY } from "./sign-ups.ts";
import type { Device } from "./testing/device.ts";
import { DAY, Harness, HOUR, MINUTE, TOKEN } from "./testing/harness.ts";

let h: Harness;
beforeEach(async () => {
  h = await new Harness({ MAX_ACCOUNTS: "4" }).start();
});
afterEach(() => h.destroy());

const refused = (status: number, error: string) => ({
  status,
  body: { error },
});
const state = async () => (await h.device().get("/healthz")).body.signUp;
const toggle = (owner: Device, enabled: unknown) =>
  owner.send("PUT", "/api/sign-up/settings", { enabled });
const start = (device: Device, displayName: unknown = "Me") =>
  device.send("POST", "/api/sign-up/options", { displayName });

let people = 0;
/** Someone who looks at the passkey prompt. Returns how they finish. */
async function halfway(device = h.device()) {
  const { status, body } = await start(device, `Person ${++people}`);
  expect(status).toBe(200);
  const response = device.authenticator.create(body.options);
  return () => device.send("POST", "/api/sign-up", { response });
}

describe("signing up", () => {
  it("makes an ordinary account, signed in, without a code", async () => {
    await h.owner();
    expect(await state()).toBe("open");
    const device = h.device();
    const made = await device.signUp("  Zoë ");
    expect(made).toMatchObject({
      status: 201,
      body: { account: { displayName: "Zoë", isAdmin: false } },
    });
    expect(device.cookie).toMatch(/^__Host-formline_session=/);
    expect((await device.put({ version: 1 }, null)).status).toBe(200);
    expect((await device.get("/api/accounts")).status).toBe(403);
    // Like anyone else, they can come back and leave.
    expect((await device.signIn()).body.account).toEqual(made.body.account);
    expect((await device.send("DELETE", "/api/account")).status).toBe(204);
  });

  it.each([undefined, "", "a\nb", "x".repeat(61), 5])(
    "refuses the name %j",
    async (name) => {
      await h.owner();
      expect(
        await h.device().send("POST", "/api/sign-up/options", {
          displayName: name,
        }),
      ).toMatchObject(refused(400, "invalid_name"));
    },
  );

  it("never makes the first account, so a stranger cannot be admin", async () => {
    expect(await state()).toBe("closed");
    expect(await h.device().signUp("Stranger")).toMatchObject(
      refused(403, "no_admin_yet"),
    );
    expect(h.count("accounts")).toBe(0);
    const owner = await h.owner();
    expect((await owner.get("/api/session")).body.account.isAdmin).toBe(true);
    // Nor after the only admin has left, also halfway through.
    const finish = await halfway();
    await owner.send("DELETE", "/api/account");
    expect(await state()).toBe("closed");
    expect(await finish()).toMatchObject(refused(403, "no_admin_yet"));
    expect(h.count("accounts")).toBe(0);
  });

  it("cannot use a passkey made for something else, or twice", async () => {
    const owner = await h.owner();
    const device = h.device();
    const { body } = await device.send("POST", "/api/join/options", {
      code: await h.invite(owner),
      displayName: "Me",
    });
    const response = device.authenticator.create(body.options);
    expect(
      await device.send("POST", "/api/sign-up", { response }),
    ).toMatchObject(refused(400, "challenge_expired"));
    const finish = await halfway();
    expect((await finish()).status).toBe(201);
    expect(await finish()).toMatchObject(refused(400, "challenge_expired"));
    const late = await halfway();
    h.time += 5 * MINUTE;
    expect(await late()).toMatchObject(refused(400, "challenge_expired"));
  });
});

describe("the cap", () => {
  it("counts everyone, and holds for people who sign up at once", async () => {
    const owner = await h.owner();
    await h.friend(owner);
    const finishes = [await halfway(), await halfway(), await halfway()];
    const answers = await Promise.all(finishes.map((finish) => finish()));
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 201, 403]);
    expect(h.count("accounts")).toBe(4);
    expect(h.count("passkeys")).toBe(4);
    expect(await state()).toBe("full");
    expect(await start(h.device())).toMatchObject(refused(403, "sign_up_full"));

    // An invite is the admin's exception. It counts towards the cap.
    const fifth = await h.friend(owner, "Fifth");
    expect((await owner.get("/api/sign-up/settings")).body).toEqual({
      enabled: true,
      accounts: 5,
      maxAccounts: 4,
    });
    await fifth.send("DELETE", "/api/account");
    expect(await state()).toBe("full");
  });
});

describe("the switch", () => {
  it("stops sign-ups at once, but not invites", async () => {
    const owner = await h.owner();
    expect(await owner.get("/api/sign-up/settings")).toMatchObject({
      status: 200,
      body: { enabled: true, accounts: 1, maxAccounts: 4 },
    });
    const finish = await halfway();
    expect(await toggle(owner, false)).toMatchObject({
      status: 200,
      body: { enabled: false, accounts: 1, maxAccounts: 4 },
    });
    expect(await state()).toBe("closed");
    expect(await start(h.device())).toMatchObject(
      refused(403, "sign_up_closed"),
    );
    expect(await finish()).toMatchObject(refused(403, "sign_up_closed"));
    await h.friend(owner);

    // It is stored, not remembered.
    await h.stop();
    await h.start();
    owner.url = h.url;
    expect(await state()).toBe("closed");
    expect((await toggle(owner, true)).body.enabled).toBe(true);
    expect((await h.device().signUp("Me")).status).toBe(201);
  });

  it("needs a passkey check and a clear answer", async () => {
    const owner = await h.owner();
    for (const enabled of [undefined, null, 0, "false"])
      expect(await toggle(owner, enabled)).toMatchObject(
        refused(400, "invalid_setting"),
      );
    h.time += HOUR;
    expect(await toggle(owner, false)).toMatchObject(
      refused(403, "verification_required"),
    );
    expect(await state()).toBe("open");
    await owner.verify();
    expect((await toggle(owner, false)).status).toBe(200);
    // Doing it twice is no second event.
    const events = h.count("audit");
    expect((await toggle(owner, false)).status).toBe(200);
    expect(h.count("audit")).toBe(events);
  });

  it("does not open the bootstrap", async () => {
    await toggle(await h.owner(), false);
    expect((await h.device().join(TOKEN, "Me")).status).toBe(404);
  });
});

describe("limits on sign-ups", () => {
  let owner: Device;
  beforeEach(async () => {
    await h.destroy();
    h = await new Harness({ MAX_ACCOUNTS: "500" }).start();
    owner = await h.owner();
  });
  const retry = ({ headers }: { headers: Headers }) =>
    Number(headers.get("retry-after"));

  it("let one address make five accounts a day", async () => {
    let made = 0;
    const make = () => {
      const device = h.device();
      device.headers = { "Fly-Client-IP": "203.0.113.9" };
      return device.signUp(`Me ${++made}`);
    };
    for (let i = 0; i < 5; i++) expect((await make()).status).toBe(201);
    const sixth = await make();
    expect(sixth).toMatchObject(refused(429, "sign_up_limit"));
    expect(retry(sixth)).toBe(DAY / 1000);
    expect((await h.device().signUp("Else")).status).toBe(201);
    // Whoever has an invite is not held up.
    const invited = h.device();
    invited.headers = { "Fly-Client-IP": "203.0.113.9" };
    expect((await invited.join(await h.invite(owner), "Me")).status).toBe(201);
    h.time += DAY;
    expect((await make()).status).toBe(201);
  });

  it("allow ten accounts a day in all, whatever happens to them", async () => {
    const begun = h.time;
    for (let i = 0; i < SIGN_UPS_PER_DAY; i++) {
      const device = h.device();
      expect((await device.signUp(`No ${i}`)).status).toBe(201);
      if (i % 2) await device.send("DELETE", "/api/account");
      h.time += MINUTE;
    }
    const late = await h.device().signUp("Late");
    expect(late).toMatchObject(refused(429, "sign_up_limit"));
    expect(h.time + retry(late) * 1000).toBe(begun + DAY);
    // The machine stops whenever it is quiet, which forgets what is in memory.
    await h.stop();
    await h.start();
    owner.url = h.url;
    expect((await h.device().signUp("Late")).status).toBe(429);
    await owner.verify();
    await h.friend(owner);
    h.time = begun + DAY;
    expect((await h.device().signUp("Late")).status).toBe(201);
  });

  it("bound how many can be started, and so how many are pending", async () => {
    const one = h.device();
    for (let i = 0; i < 20; i++) expect((await start(one)).status).toBe(200);
    expect(await start(one)).toMatchObject(refused(429, "rate_limited"));
    for (let i = 20; i < 200; i++)
      expect((await start(h.device())).status).toBe(200);
    expect(await start(h.device())).toMatchObject(refused(429, "rate_limited"));
    expect(h.count("challenges")).toBe(200);
    // The people who have an account do not notice.
    expect((await owner.signIn()).status).toBe(200);
    h.time += HOUR;
    expect((await start(one)).status).toBe(200);
    expect(h.count("challenges")).toBe(1);
  });
});
