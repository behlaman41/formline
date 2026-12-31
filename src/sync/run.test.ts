import type { State } from "../model";
import { documentOf } from "./document";
import { isEmpty, isOwn, type Link, type Write } from "./link";
import { type Action, type Event, nextStep, startRun } from "./run";
import {
  FakeDevice,
  FakeServer,
  NEW_PLAN,
  person,
  withActive,
  withWorkout,
  workouts,
} from "./testing/world";

let server: FakeServer;
let phone: FakeDevice;
let laptop: FakeDevice;
beforeEach(() => {
  server = new FakeServer();
  phone = new FakeDevice(server);
  laptop = new FakeDevice(server);
});

/** Both devices have the same workout, backed up. */
async function bothSynced() {
  phone.save(workouts(1));
  phone.save(phone.state!);
  phone.signIn("ann");
  await phone.run();
  laptop.signIn("ann");
  await laptop.run();
  expect(laptop.state).toEqual(phone.state);
  expect([phone.dirty, laptop.dirty]).toEqual([false, false]);
}
const types = (actions: Action[]) =>
  actions
    .map((action) =>
      action.type === "write" ? action.write.type : action.type,
    )
    .filter((type) => type !== "read");
const uploads = (actions: Action[]) =>
  actions.filter((action) => action.type === "upload");

describe("who syncs", () => {
  it("does nothing without an account, or signed out", async () => {
    phone.save(workouts(1));
    expect((await phone.run()).outcome).toEqual({ kind: "off" });
    phone.signIn("ann");
    phone.write({ type: "signedOut" });
    const { outcome, actions } = await phone.run();
    expect(outcome).toEqual({ kind: "off" });
    expect(types(actions)).toEqual([]);
  });

  it("stops when the session has ended, and keeps everything", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    const before = { ...phone.link };
    phone.cookie = null;
    expect((await phone.run()).outcome).toEqual({ kind: "signedOut" });
    expect(phone.link).toEqual({
      ...before,
      signedIn: null,
      endedByServer: true,
    });
    expect(phone.dirty).toBe(true);
    // Later the same person carries on where they were.
    phone.signIn("ann");
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(server.list("ann")).toHaveLength(2);
  });

  it("puts the log away when someone else turns out to be signed in", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    const { state } = phone;
    phone.cookie = "bob";
    const { outcome, actions } = await phone.run();
    expect(outcome).toEqual({ kind: "done" });
    expect(phone.log).toBeNull();
    expect(phone.link).toMatchObject({ accountId: "bob" });
    expect(phone.kept).toMatchObject([{ accountId: "ann", state }]);
    expect(uploads(actions)).toEqual([]);
  });

  it("does so after a 409 in the middle of a run", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    const { state } = phone;
    const { outcome } = await phone.run((action) => {
      if (action.type === "upload") phone.cookie = "bob";
    });
    expect(outcome).toEqual({ kind: "done" });
    expect(phone.kept).toMatchObject([
      { accountId: "ann", away: { clean: false }, state },
    ]);
    expect(server.list("bob")).toEqual([]);
    expect(server.list("ann")).toHaveLength(1);
    expect(phone.log).toBeNull();
  });
});

describe("the table", () => {
  it("304 and dirty: uploads with If-Match", async () => {
    await bothSynced();
    const base = phone.link.baseRevision;
    phone.save(withWorkout(phone.state!));
    const { outcome, actions } = await phone.run();
    expect(uploads(actions)).toMatchObject([{ accountId: "ann", base }]);
    expect(outcome).toEqual({ kind: "done" });
    expect(phone.dirty).toBe(false);
    expect(phone.link.baseRevision).toBe(server.latest("ann")!.revision);
  });

  it("304 and not dirty: stores a new store ID, and that is all", async () => {
    await bothSynced();
    server.storeId = "other";
    const { outcome, actions } = await phone.run();
    expect(types(actions)).toEqual(["session", "fetch", "checked"]);
    expect(outcome).toEqual({ kind: "done" });
    expect(phone.link.storeId).toBe("other");
  });

  it("204 with data: uploads with If-None-Match, dirty or not", async () => {
    await bothSynced();
    server.restore(new Map());
    const { actions } = await phone.run();
    expect(uploads(actions)).toMatchObject([{ base: null }]);
    expect(server.latest("ann")!.data).toEqual(documentOf(phone.state!));
  });

  it.each([null, NEW_PLAN])("204 without data: done", async (state) => {
    if (state) phone.save(state);
    phone.signIn("ann");
    const { outcome, actions } = await phone.run();
    expect(outcome).toEqual({ kind: "done" });
    expect(types(actions)).toEqual(["session", "fetch"]);
  });

  it("200 that this app cannot read: waits for an update", async () => {
    await bothSynced();
    server.upload(
      "ann",
      { format: "formline-backup", version: 2, state: {} },
      phone.link.baseRevision,
    );
    const before = phone.log;
    expect((await phone.run()).outcome).toEqual({ kind: "paused" });
    expect(phone.link.paused).toEqual({ kind: "update_needed", build: "1" });
    phone.save(withWorkout(phone.state!));
    const { actions } = await phone.run();
    expect(types(actions)).toEqual([]);
    expect(before!.state).toEqual(phone.state && before!.state);
    // A newer version of the app tries again.
    phone.build = "2";
    expect(types((await phone.run()).actions)).toContain("fetch");
    expect(phone.link.paused).toEqual({ kind: "update_needed", build: "2" });
    expect(server.list("ann")).toHaveLength(2);
  });

  it("200 that equals the local data: takes the base and asks nothing", async () => {
    phone.save(workouts(1));
    phone.save(phone.state!);
    laptop.save(JSON.parse(JSON.stringify(phone.state)));
    laptop.save(laptop.state!);
    phone.signIn("ann");
    laptop.signIn("ann");
    await phone.run();
    const { saveId } = laptop.log!;
    expect((await laptop.run()).outcome).toEqual({ kind: "done" });
    expect(laptop.log!.saveId).toBe(saveId);
    expect(laptop.dirty).toBe(false);
    expect(laptop.link.baseRevision).toBe(server.latest("ann")!.revision);
  });

  it("200 on a device without a log: adopts", async () => {
    phone.save(workouts(2));
    phone.save(phone.state!);
    phone.signIn("ann");
    await phone.run();
    laptop.signIn("ann");
    expect((await laptop.run()).outcome).toEqual({ kind: "done" });
    expect(laptop.state).toEqual(phone.state);
    expect(laptop.kept).toEqual([]);
  });

  it("200 that is this device's own lost upload: uploads the rest", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    const lost = await phone.run((action) => {
      if (action.type !== "upload") return;
      server.upload("ann", action.document, action.base);
      return {
        type: "uploaded",
        now: 0,
        answer: { kind: "unreachable" },
      } satisfies Event;
    });
    expect(lost.outcome).toEqual({ kind: "unreachable" });
    expect(phone.dirty).toBe(true);
    phone.save(withWorkout(phone.state!));
    const second = server.latest("ann")!.revision;
    const { outcome, actions } = await phone.run();
    expect(uploads(actions)).toMatchObject([{ base: second }]);
    expect(outcome).toEqual({ kind: "done" });
    expect(phone.link.sent).toBeNull();
    expect(phone.kept).toEqual([]);
  });

  it("recognizes the very first upload too", async () => {
    phone.save(workouts(1));
    phone.save(phone.state!);
    phone.signIn("ann");
    await phone.run((action) => {
      if (action.type !== "upload") return;
      server.upload("ann", action.document, action.base);
      return { type: "uploaded", now: 0, answer: { kind: "unreachable" } };
    });
    phone.save(withWorkout(phone.state!));
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(server.list("ann")).toHaveLength(2);
  });

  it("200 from a descendant, not dirty: adopts and keeps a copy", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    await phone.run();
    const before = laptop.state;
    expect((await laptop.run()).outcome).toEqual({ kind: "done" });
    expect(laptop.state).toEqual(phone.state);
    expect(laptop.dirty).toBe(false);
    expect(laptop.kept).toMatchObject([{ unsynced: false, state: before }]);
  });

  it("asks when both changed, whatever the lineage says", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    laptop.save(withWorkout(laptop.state!));
    const mine = laptop.log;
    await phone.run();
    const { outcome, actions } = await laptop.run();
    expect(outcome).toEqual({ kind: "paused" });
    expect(laptop.link.paused).toMatchObject({ kind: "ask", reason: "both" });
    expect(laptop.log).toBe(mine);
    expect(uploads(actions)).toEqual([]);
    // Nothing more happens until the person answers.
    expect(types((await laptop.run()).actions)).toEqual([]);
  });

  it("asks after a restore, although nothing changed here", async () => {
    await bothSynced();
    const old = server.snapshot();
    phone.save(withWorkout(phone.state!));
    await phone.run();
    await laptop.run();
    server.restore(old);
    const { state } = phone;
    expect((await phone.run()).outcome).toEqual({ kind: "paused" });
    expect(phone.link.paused).toMatchObject({
      kind: "ask",
      reason: "restored",
    });
    expect(phone.state).toBe(state);
    // The contract's walk-through: the phone keeps its log, and the laptop,
    // which has the same one, is not asked.
    phone.keepDevice();
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect((await laptop.run()).outcome).toEqual({ kind: "done" });
    expect(laptop.link.baseRevision).toBe(server.latest("ann")!.revision);
  });

  it.each([
    ["another store", { storeId: "elsewhere" }, "ancestor"],
    ["an unknown base", {}, "unknown"],
    ["no lineage", {}, "none"],
    [
      "a clock that went back",
      { updatedAt: "2020-01-01T00:00:00Z" },
      "ancestor",
    ],
  ])("does not adopt with %s", async (_, change, baseStatus) => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    await phone.run();
    const before = laptop.log;
    const { outcome } = await laptop.run((action) => {
      if (action.type !== "fetch") return;
      const answer = server.fetch(action.accountId, action.base);
      if (answer.kind !== "document") throw new Error("Nothing to adopt");
      return {
        type: "fetched",
        now: 0,
        answer: {
          ...answer,
          baseStatus,
          remote: { ...answer.remote, ...change },
        },
      };
    });
    expect(outcome).toEqual({ kind: "paused" });
    expect(laptop.log).toBe(before);
  });
});

describe("what happens meanwhile", () => {
  it("stays dirty when something is saved during the upload", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    const { outcome } = await phone.run((action) => {
      if (action.type === "upload") phone.save(withWorkout(phone.state!));
    });
    expect(outcome).toEqual({ kind: "more" });
    expect(phone.dirty).toBe(true);
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(server.latest("ann")!.data).toEqual(documentOf(phone.state!));
  });

  it("does not adopt over something saved after the decision", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    await phone.run();
    let mine: unknown;
    const { outcome } = await laptop.run((action) => {
      if (action.type !== "write" || action.write.type !== "adopt") return;
      laptop.save(withWorkout(laptop.state!));
      mine = laptop.log;
    });
    expect(outcome).toEqual({ kind: "paused" });
    expect(laptop.log).toBe(mine);
  });

  it("fetches again after a 412 and never uses its revision", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    laptop.save(withWorkout(laptop.state!));
    let once = true;
    const { outcome, actions } = await phone.run((action) => {
      if (action.type !== "upload" || !once) return;
      once = false;
      // The laptop is faster.
      server.upload("ann", documentOf(laptop.state!), action.base);
    });
    expect(uploads(actions)).toHaveLength(1);
    expect(types(actions).filter((type) => type === "session")).toHaveLength(1);
    expect(outcome).toEqual({ kind: "paused" });
    expect(phone.link.paused?.kind).toBe("ask");
  });

  it("ends even if every upload conflicts", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    const { outcome } = await phone.run((action) =>
      action.type === "upload"
        ? { type: "uploaded", now: 0, answer: { kind: "conflict" } }
        : undefined,
    );
    expect(outcome).toEqual({ kind: "failing" });
    expect(phone.dirty).toBe(true);
  });

  it("waits while the log is in use", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    await phone.run();
    laptop.busy = true;
    const before = laptop.log;
    expect((await laptop.run()).outcome).toEqual({ kind: "busy" });
    expect(laptop.log).toBe(before);
    laptop.busy = false;
    expect((await laptop.run()).outcome).toEqual({ kind: "done" });
    expect(laptop.state).toEqual(phone.state);
  });

  it("does not get stuck on a workout that came from another device", async () => {
    await bothSynced();
    phone.save(withActive(phone.state!));
    await phone.run();
    await laptop.run();
    expect(laptop.state!.active).not.toBeNull();
    phone.save(withWorkout(phone.state!));
    await phone.run();
    expect((await laptop.run()).outcome).toEqual({ kind: "done" });
    expect(laptop.state!.active).toBeNull();
  });
});

describe("refusals", () => {
  const upload = (answer: (Event & { type: "uploaded" })["answer"]) =>
    phone.run((action) =>
      action.type === "upload"
        ? { type: "uploaded", now: 0, answer }
        : undefined,
    );
  beforeEach(async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
  });

  it.each([
    { kind: "wait", seconds: 90 },
    { kind: "failing" },
    { kind: "unreachable" },
    { kind: "broken" },
  ] as const)("keeps dirty and the base after $kind", async (answer) => {
    const { baseRevision } = phone.link;
    expect((await upload(answer)).outcome).toEqual(answer);
    expect(phone.dirty).toBe(true);
    expect(phone.link).toMatchObject({ baseRevision, paused: null });
    expect(phone.link.sent).toEqual(documentOf(phone.state!));
  });

  it("stops at 413 until there is less to upload", async () => {
    await upload({ kind: "too_large", maxBytes: 10 });
    expect(phone.link.paused).toEqual({ kind: "too_large", maxBytes: 10 });
    expect((await phone.run()).outcome).toEqual({ kind: "paused" });
    phone.link = {
      ...phone.link,
      paused: { kind: "too_large", maxBytes: 1e9 },
    };
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
  });
});

describe("answers", () => {
  async function asked() {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    laptop.save(withWorkout(laptop.state!));
    await phone.run();
    await laptop.run();
    const { paused } = laptop.link;
    if (paused?.kind !== "ask") throw new Error("Not asked");
    return paused.remote;
  }

  it("keeps this device's data and uploads it over the version shown", async () => {
    const remote = await asked();
    laptop.keepDevice();
    const { actions } = await laptop.run();
    expect(uploads(actions)).toMatchObject([{ base: remote.revision }]);
    expect(server.latest("ann")!.data).toEqual(documentOf(laptop.state!));
    // The other version can still be fetched.
    expect(server.list("ann").at(-2)!.data).toEqual(remote.data);
  });

  it("asks again if something else arrived meanwhile", async () => {
    await asked();
    phone.save(withWorkout(phone.state!));
    await phone.run();
    laptop.keepDevice();
    const { outcome, actions } = await laptop.run();
    expect(outcome).toEqual({ kind: "paused" });
    expect(uploads(actions)).toEqual([]);
  });

  it("uses the account's data only over the log that was shown", async () => {
    const remote = await asked();
    const use = (saveId: string) =>
      laptop.write({
        type: "useAccount",
        revision: remote.revision,
        saveId,
        state: phone.state!,
        now: 5,
      });
    const { saveId, state } = laptop.log!;
    laptop.save(withWorkout(state));
    expect(use(saveId)).toEqual({ ok: false, why: "changed" });
    const mine = laptop.state;
    expect(use(laptop.log!.saveId).ok).toBe(true);
    expect(laptop.state).toEqual(phone.state);
    expect(laptop.dirty).toBe(false);
    expect(laptop.kept.at(-1)).toMatchObject({ unsynced: true, state: mine });
    expect((await laptop.run()).outcome).toEqual({ kind: "done" });
  });

  it("does not replace a workout in progress", async () => {
    const remote = await asked();
    laptop.save(withActive(laptop.state!));
    const result = laptop.write({
      type: "useAccount",
      revision: remote.revision,
      saveId: laptop.log!.saveId,
      state: phone.state!,
      now: 5,
    });
    expect(result).toEqual({ ok: false, why: "active" });
  });

  it("never lets a routine copy push out one that may be the only one", async () => {
    const remote = await asked();
    laptop.write({
      type: "useAccount",
      revision: remote.revision,
      saveId: laptop.log!.saveId,
      state: phone.state!,
      now: 5,
    });
    for (let i = 0; i < 3; i++) {
      phone.save(withWorkout(phone.state!));
      await phone.run();
      await laptop.run();
    }
    expect(laptop.kept.map((copy) => copy.unsynced)).toEqual([true, false]);
  });
});

describe("another person on the same device", () => {
  /** What Ann had here. The last workout is not in her account. */
  let log: State;
  let link: Link;
  beforeEach(async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    log = phone.state!;
    link = phone.link;
    phone.signIn("bob");
  });
  const place = ({ storeId, baseRevision, baseUpdatedAt }: Link) => ({
    storeId,
    baseRevision,
    baseUpdatedAt,
  });
  it("gives them an empty device, and puts the log away", async () => {
    expect(phone.log).toBeNull();
    expect(phone.link).toMatchObject({
      accountId: "bob",
      baseRevision: null,
      sent: null,
    });
    expect(phone.kept).toMatchObject([
      { accountId: "ann", unsynced: true, state: log, away: { clean: false } },
    ]);
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(server.list("bob")).toEqual([]);
    expect(server.list("ann")).toHaveLength(1);
  });

  it("keeps what each of them trains apart", async () => {
    phone.save(withWorkout(NEW_PLAN));
    const bobs = phone.state!;
    await phone.run();
    expect(server.latest("bob")!.data).toEqual(documentOf(bobs));

    phone.signIn("ann");
    expect(phone.state).toBe(log);
    expect(phone.link).toMatchObject(place(link));
    expect(phone.dirty).toBe(true);
    // No question, as nothing happened to it.
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(server.latest("ann")!.data).toEqual(documentOf(log));

    phone.signIn("bob");
    expect(phone.state).toEqual(bobs);
    expect(phone.dirty).toBe(false);
    expect(server.list("bob")).toHaveLength(1);
  });

  it("goes on with an upload whose answer never came", async () => {
    phone.signIn("ann");
    let lost = false;
    await phone.run((action) => {
      if (action.type !== "upload" || lost) return;
      lost = true;
      server.upload("ann", action.document, action.base);
      return { type: "uploaded", now: 0, answer: { kind: "unreachable" } };
    });
    expect(lost).toBe(true);
    phone.signIn("bob");
    phone.signIn("ann");
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(phone.link.paused).toBeNull();
    expect(server.list("ann")).toHaveLength(2);
  });

  it("brings a plan without workouts back as one that may be replaced", () => {
    const device = new FakeDevice(server);
    device.save(NEW_PLAN);
    device.signIn("cleo");
    expect(isEmpty(device)).toBe(true);
    device.signIn("dan");
    device.signIn("cleo");
    expect(device.state).toBe(NEW_PLAN);
    expect(isEmpty(device)).toBe(true);
  });

  it("leaves it alone while they use the app, sign out and come back", async () => {
    const away = phone.kept[0];
    phone.save(workouts(2));
    await phone.run();
    for (const byServer of [false, true]) {
      phone.write({ type: "signedOut", byServer });
      expect(phone.kept).toEqual([away]);
      expect(phone.link.accountId).toBe("bob");
      phone.signIn("bob");
      await phone.run();
    }
    expect(server.list("ann")).toHaveLength(1);
    phone.signIn("ann");
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(server.latest("ann")!.data).toEqual(documentOf(log));
  });

  it("does not open it for someone who came and went without a log", () => {
    phone.cookie = null;
    phone.write({ type: "signedOut" });
    expect(phone.log).toBeNull();
    expect(phone.link).toMatchObject({ accountId: "bob", signedIn: null });
    phone.signIn("ann");
    expect(phone.state).toBe(log);
  });

  it("can be the log that a third person finds nothing of", () => {
    phone.save(NEW_PLAN);
    phone.signIn("cleo");
    expect(phone.log).toBeNull();
    expect(phone.kept.map(({ accountId }) => accountId)).toEqual([
      "ann",
      "bob",
    ]);
    expect(phone.kept.some((copy) => isOwn(copy, "cleo"))).toBe(false);
    phone.signIn("ann");
    expect(phone.state).toBe(log);
  });

  it("does not mix up the copies of two people", () => {
    const copy = { savedAt: 1, unsynced: false, state: log };
    // From before copies had an owner: made while Ann's log was here.
    phone.signIn("ann");
    phone.kept = [{ ...copy, keptAt: 1 }];
    phone.signIn("bob");
    expect(phone.kept[0]).toMatchObject({ keptAt: 1, accountId: "ann" });
    // Bob's copies do not push Ann's out, even if they are the same.
    phone.save(log);
    phone.write({
      type: "goBack",
      accountId: "bob",
      saveId: phone.log!.saveId,
      state: NEW_PLAN,
      now: 5,
    });
    expect(phone.kept.map(({ accountId }) => accountId)).toEqual([
      "ann",
      "ann",
      "bob",
    ]);
    expect(phone.kept.filter((each) => isOwn(each, "bob"))).toHaveLength(1);
  });

  it("puts the log away where an earlier version was still asking", async () => {
    phone.signIn("ann");
    phone.link = {
      ...phone.link,
      signedIn: person("bob"),
      paused: { kind: "account", account: person("bob") },
    };
    phone.cookie = "bob";
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(phone.log).toBeNull();
    expect(phone.link).toMatchObject({ accountId: "bob" });
    expect(server.list("bob")).toEqual([]);
    phone.signIn("ann");
    expect(phone.state).toBe(log);
    expect(phone.link.paused).toBeNull();
  });
});

describe("another person on a device with a plan and no workouts", () => {
  it("puts away a plan that came with the account", async () => {
    laptop.save(NEW_PLAN);
    laptop.save({ ...NEW_PLAN, skipDeload: true });
    laptop.signIn("ann");
    await laptop.run();
    phone.signIn("ann");
    await phone.run();
    expect(phone.state).toMatchObject({ skipDeload: true, history: [] });
    const { state } = phone;
    phone.signIn("bob");
    await phone.run();
    expect(phone.log).toBeNull();
    expect(phone.link).toMatchObject({ accountId: "bob" });
    expect(phone.kept).toMatchObject([{ accountId: "ann", state }]);
    expect(server.list("bob")).toEqual([]);
  });

  it("does not take an older plan from a restored server for that reason", async () => {
    laptop.save(NEW_PLAN);
    laptop.save({ ...NEW_PLAN, skipDeload: true });
    laptop.signIn("ann");
    await laptop.run();
    const old = server.snapshot();
    laptop.save({ ...laptop.state!, skipDeload: false });
    await laptop.run();
    phone.signIn("ann");
    await phone.run();
    server.restore(old);
    expect((await phone.run()).outcome).toEqual({ kind: "paused" });
    expect(phone.state).toMatchObject({ skipDeload: false });
  });

  it("just changes accounts when there is nothing at all", () => {
    phone.signIn("ann");
    phone.signIn("bob");
    expect(phone.link).toMatchObject({ accountId: "bob", paused: null });
    expect(phone.link.signedIn).toEqual(person("bob"));
  });
});

describe("data from before anyone signed in", () => {
  const claim = () =>
    ({
      type: "claim",
      accountId: "ann",
      saveId: phone.log!.saveId,
    }) as const;
  beforeEach(async () => {
    phone.save(workouts(2));
    phone.signIn("ann", false);
    expect((await phone.run()).outcome).toEqual({ kind: "paused" });
    expect(phone.link.paused).toEqual({
      kind: "claim",
      account: person("ann"),
    });
    expect(server.list("ann")).toEqual([]);
  });

  it("is uploaded once they say so, and about the log they saw", async () => {
    const early = claim();
    phone.save(withWorkout(phone.state!));
    expect(phone.write(early)).toEqual({ ok: false, why: "changed" });
    expect(phone.write(claim()).ok).toBe(true);
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(server.latest("ann")!.data).toEqual(documentOf(phone.state!));
  });

  it("can be set aside for a fresh start", async () => {
    const { state } = phone;
    const { saveId } = phone.log!;
    phone.write({ type: "startFresh", accountId: "ann", saveId, now: 5 });
    expect(phone.log).toBeNull();
    expect(phone.kept).toMatchObject([{ unsynced: true, state }]);
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    // What is trained from now on is theirs without a question.
    phone.save(NEW_PLAN);
    phone.save(withWorkout(NEW_PLAN));
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(server.list("ann")).toHaveLength(1);
  });

  it("is nobody's again if they sign out without an answer", async () => {
    phone.cookie = null;
    phone.write({ type: "signedOut" });
    expect(phone.link).toMatchObject({ accountId: null, paused: null });
    phone.signIn("bob", false);
    await phone.run();
    expect(phone.link.paused).toMatchObject({
      kind: "claim",
      account: { id: "bob" },
    });
  });

  it("is one question, not two, if the account has a log", async () => {
    laptop.save(workouts(1));
    laptop.signIn("bob");
    await laptop.run();
    phone.write({ type: "signedOut" });
    phone.signIn("bob", false);
    await phone.run();
    expect(phone.link.paused).toMatchObject({ kind: "ask", reason: "first" });
    phone.keepDevice();
    expect((await phone.run()).outcome).toEqual({ kind: "done" });
    expect(server.latest("bob")!.data).toEqual(documentOf(phone.state!));
  });
});

describe("the losing side of a conflict", () => {
  /** The laptop logs a workout and backs it up. The phone keeps its own log. */
  async function conflict() {
    await bothSynced();
    laptop.save(withWorkout(laptop.state!));
    await laptop.run();
    phone.save(withWorkout(phone.state!));
    await phone.run();
    const lost = laptop.state!;
    expect(phone.keepDevice().ok).toBe(true);
    return lost;
  }

  it("is set aside where the answer was given", async () => {
    const lost = await conflict();
    expect(phone.kept).toMatchObject([
      { unsynced: true, from: "account", state: { history: lost.history } },
    ]);
  });

  it("stays on the device that logged it, whatever follows", async () => {
    const lost = await conflict();
    const { actions } = await phone.run();
    expect(uploads(actions)).toMatchObject([{ replaces: true }]);
    for (let i = 0; i < 30; i++) {
      await laptop.run();
      phone.save(withWorkout(phone.state!));
      expect(uploads((await phone.run()).actions)).toMatchObject([
        { replaces: false },
      ]);
    }
    await laptop.run();
    expect(laptop.state).toEqual(phone.state);
    // And not one copy for every sync that followed.
    expect(laptop.kept).toMatchObject([
      { unsynced: true, state: lost },
      { unsynced: false },
    ]);
  });

  it("is noticed by its workouts even if the server does not say it", async () => {
    const lost = await conflict();
    await phone.run();
    await laptop.run((action) => {
      if (action.type !== "fetch") return;
      const answer = server.fetch(action.accountId, action.base);
      if (answer.kind !== "document") throw new Error("Nothing to adopt");
      return {
        type: "fetched",
        now: 0,
        answer: { ...answer, baseReplaced: false },
      };
    });
    expect(laptop.kept).toMatchObject([{ unsynced: true, state: lost }]);
  });

  it("counts a changed plan, which no workout shows", async () => {
    await bothSynced();
    laptop.save({ ...laptop.state!, skipDeload: true });
    await laptop.run();
    phone.save(withWorkout(phone.state!));
    await phone.run();
    phone.keepDevice();
    await phone.run();
    await laptop.run();
    expect(laptop.kept).toMatchObject([
      { unsynced: true, state: { skipDeload: true } },
    ]);
  });

  it("is the person's to remove, and kept once", async () => {
    await conflict();
    const [copy] = phone.kept;
    await phone.run();
    phone.write({
      type: "goBack",
      accountId: "ann",
      saveId: phone.log!.saveId,
      state: copy.state,
      now: copy.keptAt,
    });
    // Two copies made in the same millisecond still have names of their own.
    expect(new Set(phone.kept.map(({ keptAt }) => keptAt)).size).toBe(2);
    phone.write({
      type: "goBack",
      accountId: "ann",
      saveId: phone.log!.saveId,
      state: workouts(1),
      now: 9,
    });
    expect(phone.kept).toHaveLength(2);
    phone.write({ type: "removeKept", keptAt: 9 });
    expect(phone.kept).toHaveLength(1);
  });
});

it("tells the server when going back or restoring a file replaces a log", async () => {
  await bothSynced();
  phone.write({
    type: "goBack",
    accountId: "ann",
    saveId: phone.log!.saveId,
    state: workouts(3),
    now: 5,
  });
  expect(uploads((await phone.run()).actions)).toMatchObject([
    { replaces: true },
  ]);
  const { saveId } = phone.log!;
  const restore = { type: "restore", accountId: "ann", now: 6 } as const;
  const file = { state: workouts(2), uploads: true };
  // Neither about another log than the one shown, nor another account.
  for (const other of [{ saveId: "?" }, { saveId, accountId: "bob" }])
    expect(phone.write({ ...restore, ...file, ...other } as Write).ok).toBe(
      false,
    );
  expect(phone.write({ ...restore, ...file, saveId }).ok).toBe(true);
  expect(uploads((await phone.run()).actions)).toMatchObject([
    { replaces: true },
  ]);
  phone.save(withWorkout(phone.state!));
  expect(uploads((await phone.run()).actions)).toMatchObject([
    { replaces: false },
  ]);
});

it("does not blame a restore when the server only forgot an old revision", async () => {
  await bothSynced();
  phone.save(withWorkout(phone.state!));
  await phone.run();
  server.accounts.set("ann", server.list("ann").slice(-1));
  await laptop.run();
  expect(laptop.link.paused).toMatchObject({ kind: "ask", reason: "unknown" });
});

describe("a decision that came too late", () => {
  /** Takes a run up to, but not including, one kind of write. */
  async function until(device: FakeDevice, type: string) {
    let [run, action] = startRun(0);
    while (!(action.type === "write" && action.write.type === type)) {
      if (action.type === "rest") throw new Error("Ended before that");
      [run, action] = nextStep(run, await device.perform(action));
    }
    return action.write;
  }

  // Without locks, two windows of a browser can both be syncing.
  it("does not adopt after the person kept the same log elsewhere", async () => {
    await bothSynced();
    laptop.save(withWorkout(laptop.state!));
    await laptop.run();
    const adopt = await until(phone, "adopt");
    const mine = phone.log;
    server.restore(server.snapshot());
    await phone.run();
    phone.keepDevice();
    expect(phone.log).toBe(mine);
    expect(phone.dirty).toBe(true);
    expect(phone.write(adopt)).toEqual({ ok: false, why: "changed" });
    expect(phone.log).toBe(mine);
  });

  it("does not move the base back", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    const base = await until(phone, "base");
    const laptops = workouts(4);
    server.upload("ann", documentOf(laptops), server.latest("ann")!.revision);
    await phone.run();
    phone.keepDevice();
    expect(phone.write(base)).toEqual({ ok: false, why: "changed" });
    expect(phone.dirty).toBe(true);
  });

  it("does not keep a log that was not the one shown", async () => {
    await bothSynced();
    phone.save(withWorkout(phone.state!));
    laptop.save(withWorkout(laptop.state!));
    await phone.run();
    await laptop.run();
    const { saveId } = laptop.log!;
    laptop.save(withWorkout(laptop.state!));
    expect(laptop.keepDevice(saveId)).toEqual({ ok: false, why: "changed" });
    expect(laptop.keepDevice().ok).toBe(true);
  });
});

it("remembers that the server ended the session until someone signs in", async () => {
  await bothSynced();
  // On purpose, here or in another window: nothing to tell.
  phone.write({ type: "signedOut" });
  phone.write({ type: "signedOut", byServer: true });
  expect(phone.link.endedByServer).toBe(false);
  laptop.cookie = null;
  await laptop.run();
  expect(laptop.link.endedByServer).toBe(true);
  await laptop.run();
  expect(laptop.link.endedByServer).toBe(true);
  laptop.signIn("ann");
  expect(laptop.link.endedByServer).toBe(false);
});
