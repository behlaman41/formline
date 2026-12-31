import type { State } from "../model";
import { documentOf, sameJson } from "./document";
import type { Answer } from "./answers";
import { readFetch, readSession, readUpload } from "./answers";
import { isEmpty, type Link, type Write } from "./link";
import { type Action, type Event, nextStep, type Run, startRun } from "./run";
import {
  FakeDevice,
  FakeServer,
  NEW_PLAN,
  type Stored,
  withActive,
  withWorkout,
  workoutNames,
} from "./testing/world";

/** Small seeded generator, so a failure can be replayed. */
function random(seed: number) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

const PEOPLE = ["ann", "bob"];
const failure = (status: number, error: string | null, retryAfter = 5) =>
  ({
    status,
    body: error === null ? null : { error },
    retryAfter,
    storeId: null,
  }) satisfies Answer;
const FAILURES = [
  failure(0, null),
  failure(502, null),
  failure(429, "rate_limited"),
  failure(503, "busy"),
  failure(503, "storage_unavailable"),
  failure(507, "storage_full"),
  failure(500, "internal_error"),
  failure(428, "precondition_required"),
  { ...failure(413, null), body: { error: "body_too_large", maxBytes: 1e9 } },
];

class Simulation {
  server = new FakeServer();
  devices = Array.from({ length: 3 }, () => new FakeDevice(this.server));
  /** Runs under way, one per device, as the lock allows. */
  runs = new Map<FakeDevice, [Run, Action]>();
  /** Whose log a device holds, going only by what its person did. */
  owner = new Map<FakeDevice, string | null>();
  /** What was on a device when someone signed in beside it. */
  before = new Map<FakeDevice, FakeDevice["log"]>();
  /** Workouts that were saved while someone was signed in, and by whom. */
  underPasskey = new Map<number, string>();
  /**
   * Whose log the run on a device has read. If another window signs someone
   * else in, the run goes on with that until the server refuses it.
   */
  reader = new Map<FakeDevice, string | null>();
  /** Every workout anyone finished. */
  logged = new Set<number>();
  backups: Map<string, Stored[]>[] = [];
  counts = {
    adopted: 0,
    uploaded: 0,
    asked: 0,
    answered: 0,
    restored: 0,
    away: 0,
    back: 0,
    taken: 0,
  };
  next: () => number;

  constructor(seed: number) {
    this.next = random(seed);
    for (const device of this.devices) this.owner.set(device, null);
  }
  chance = (p: number) => this.next() < p;
  pick = <T>(items: readonly T[]): T =>
    items[Math.floor(this.next() * items.length)];

  save(device: FakeDevice) {
    this.#save(device);
    const { signedIn } = device.link;
    if (signedIn)
      for (const name of workoutNames(device.state))
        if (!this.known.has(name)) this.underPasskey.set(name, signedIn.id);
    for (const name of workoutNames(device.state)) this.known.add(name);
    // Whatever is saved under an account is that account's.
    if (this.owner.get(device) === null)
      this.owner.set(device, device.link.accountId);
  }
  known = new Set<number>();
  #save(device: FakeDevice) {
    const { state } = device;
    if (!state) return device.save(NEW_PLAN);
    if (state.active || this.chance(0.7)) {
      const next = withWorkout(state);
      this.logged.add(workoutNames(next).at(-1)!);
      device.save(next);
    } else if (this.chance(0.5) && !state.blockComplete)
      device.save(withActive(state));
    // An edit, which could also be a change taken back.
    else device.save({ ...state, skipDeload: !state.skipDeload });
  }

  signIn(device: FakeDevice, id: string) {
    this.handOver(device, () => device.signIn(id, false));
  }
  signOut(device: FakeDevice) {
    this.handOver(device, () => device.write({ type: "signedOut" }));
  }

  /**
   * Someone comes or goes. If the log is another person's, it is put away as
   * it is, and what is here then is their own or nothing.
   */
  handOver(device: FakeDevice, work: () => unknown) {
    const owner = this.owner.get(device)!;
    const { log, state, dirty, link, kept } = device;
    work();
    const { accountId } = device.link;
    if (owner === null && accountId) this.before.set(device, log);
    if (owner === null || owner === accountId) {
      expect(device.log).toBe(log);
      return this.own(device, "signedIn");
    }
    this.owner.set(device, accountId);
    if (log) {
      this.counts.away++;
      expect(device.kept.at(-1)).toMatchObject({
        accountId: owner,
        away: { clean: !dirty, baseRevision: link.baseRevision },
      });
      expect(device.kept.at(-1)!.state).toBe(state);
    }
    const theirs = kept.find((c) => c.away && c.accountId === accountId);
    expect(device.state).toBe(theirs?.state ?? null);
    if (!theirs) return;
    this.counts.back++;
    expect(device.dirty).toBe(!theirs.away!.clean);
    expect(device.link.baseRevision).toBe(theirs.away!.baseRevision);
  }

  /**
   * Keeps track of whose log it is. A log from before the first sign-in is
   * nobody's, until something happens that settles it.
   */
  own(device: FakeDevice, by: Write["type"]) {
    const { log, link } = device;
    const owner = this.owner.get(device);
    if (!log) this.owner.set(device, link.accountId);
    else if (owner === null && link.accountId) {
      const settles = ["claim", "base", "keepDevice", "useAccount", "goBack"];
      if (settles.includes(by)) this.owner.set(device, link.accountId);
      // Signing in settles nothing, nor does any request that follows.
      else expect(log).toBe(this.before.get(device));
    }
  }

  /**
   * What was recorded under a passkey is with its account, or behind it. A log
   * that is open to whoever holds the device has none of it.
   */
  nothingOpen() {
    for (const { state, link, kept } of this.devices) {
      const open = [
        ...(link.accountId === null ? [state] : []),
        ...kept.filter((c) => !c.accountId).map((c) => c.state),
      ];
      for (const log of open)
        for (const name of workoutNames(log))
          expect(this.underPasskey.get(name)).toBeUndefined();
      if (link.accountId && !link.unclaimed)
        for (const name of workoutNames(state)) {
          const by = this.underPasskey.get(name);
          if (by) expect(by).toBe(link.accountId);
        }
    }
  }

  /** One action of a run, with everything that can go wrong with it. */
  async step(device: FakeDevice, faults: boolean) {
    const [run, action] = this.runs.get(device) ?? startRun(0);
    if (action.type === "rest") return void this.runs.delete(device);
    let event: Event | undefined;
    if (action.type === "upload") {
      // Never to anyone but the person whose log it is.
      expect(action.accountId).toBe(this.reader.get(device));
    }
    if (faults && this.chance(0.25)) event = this.fault(device, action);
    if (action.type === "write" && action.write.type === "signedIn") {
      // It found someone else's session.
      let wrote!: Promise<Event>;
      this.handOver(device, () => (wrote = device.perform(action)));
      event = await wrote;
    }
    if (!event && action.type === "write") {
      event = await this.checked(device, action.write, () =>
        device.perform(action),
      );
      this.own(device, action.write.type);
    }
    event ??= await device.perform(action);
    if (event.type === "read" || (event.type === "wrote" && event.result.ok))
      this.reader.set(device, this.owner.get(device)!);
    if (action.type === "upload" && device.cookie !== action.accountId)
      expect(event).not.toMatchObject({ answer: { kind: "stored" } });
    if (event.type === "uploaded" && event.answer.kind === "stored")
      this.counts.uploaded++;
    this.runs.set(device, nextStep(run, event));
  }

  fault(device: FakeDevice, action: Action): Event | undefined {
    const answer = this.pick(FAILURES);
    const now = 0;
    switch (action.type) {
      case "session":
        return { type: "session", answer: readSession(answer) };
      case "fetch":
        return { type: "fetched", now, answer: readFetch(answer) };
      case "upload":
        // Half of the uploads without an answer did arrive.
        if (this.chance(0.5) && device.cookie === action.accountId) {
          const { accountId, document, base, replaces } = action;
          this.server.upload(accountId, document, base, replaces);
          return {
            type: "uploaded",
            now,
            answer: readUpload(failure(0, null)),
          };
        }
        return { type: "uploaded", now, answer: readUpload(answer) };
    }
  }

  /** Whoever wrote it, nothing may replace a log that has something to lose. */
  async checked<T>(device: FakeDevice, write: Write, work: () => T) {
    const { log, dirty, link, kept, state } = device;
    const result = await work();
    if (device.log === log) return result;
    const decided = ["useAccount", "startFresh", "goBack"];
    if (!decided.includes(write.type)) {
      expect(write.type).toBe("adopt");
      this.counts.adopted++;
      if (log) {
        expect(dirty).toBe(false);
        expect(write).toMatchObject({ remote: { storeId: link.storeId } });
        // The account had this very log, and what it has now came after.
        const line = this.server.list(link.accountId!);
        expect(line.some((r) => r.revision === link.baseRevision)).toBe(true);
      }
    } else if (log)
      expect(device.kept.at(-1)).toMatchObject({ unsynced: true });
    // The log that was replaced was set aside, and no other only copy went.
    if (log) expect(device.kept.at(-1)!.state).toBe(state);
    for (const copy of kept)
      if (copy.unsynced || !copy.uploaded)
        expect(device.kept.some((now) => sameJson(now.state, copy.state))).toBe(
          true,
        );
    return result;
  }

  async answer(device: FakeDevice) {
    const { link, log } = device;
    const { paused } = link;
    if (!paused || this.runs.has(device)) return;
    const saveId = log?.saveId ?? null;
    const now = Math.floor(this.next() * 1e9);
    let write: Write;
    if (paused.kind === "ask") {
      const { revision, data } = paused.remote;
      const { state } = data as { state: State };
      write = this.chance(0.5)
        ? { type: "keepDevice", revision, saveId, state, now }
        : { type: "useAccount", revision, saveId, state, now };
    } else if (paused.kind === "claim") {
      const accountId = paused.account.id;
      write = this.chance(0.7)
        ? { type: "claim", accountId, saveId }
        : { type: "startFresh", accountId, saveId, now };
    } else return;
    const { ok } = await this.checked(device, write, () => device.write(write));
    if (!ok) return;
    this.counts.answered++;
    this.own(device, write.type);
  }

  async goBack(device: FakeDevice) {
    const { accountId } = device.link;
    if (!accountId || this.runs.has(device)) return;
    const list = this.server.list(accountId);
    if (!list.length || device.cookie !== accountId) return;
    const { state } = this.pick(list).data as { state: State };
    const write: Write = {
      type: "goBack",
      accountId,
      saveId: device.log?.saveId ?? null,
      state,
      now: Math.floor(this.next() * 1e9),
    };
    await this.checked(device, write, () => device.write(write));
  }

  async act() {
    const device = this.pick(this.devices);
    const asked = device.link.paused?.kind === "ask";
    const dice = this.next();
    if (dice < 0.1) this.save(device);
    else if (dice < 0.76) await this.step(device, true);
    else if (dice < 0.86) await this.answer(device);
    else if (dice < 0.9) this.signIn(device, this.pick(PEOPLE));
    // Another tab signed out, or the session was ended from elsewhere.
    else if (dice < 0.92) {
      device.cookie = null;
      if (this.chance(0.5)) this.signOut(device);
    }
    // Someone else's cookie, without this device having been told.
    else if (dice < 0.93) device.cookie = this.pick(PEOPLE);
    else if (dice < 0.95) await this.goBack(device);
    else if (dice < 0.965) this.backups.push(this.server.snapshot());
    else if (dice < 0.975 && this.backups.length) {
      this.server.restore(this.pick(this.backups));
      this.counts.restored++;
      for (const each of this.devices) each.cookie = null;
    } else device.busy = this.chance(0.5);
    const { paused }: Link = device.link;
    if (!asked && paused?.kind === "ask") this.counts.asked++;
    this.nothingLost();
    this.nothingOpen();
  }

  /** Every workout is on a device, set aside on one, or was backed up. */
  nothingLost() {
    const found = new Set<number>();
    const add = (state: State | null) =>
      workoutNames(state).forEach((name) => found.add(name));
    for (const { state, kept } of this.devices) {
      add(state);
      for (const copy of kept) add(copy.state);
    }
    for (const { data } of this.server.ever)
      add((data as { state: State }).state);
    for (const name of this.logged) expect(found).toContain(name);
  }

  /** The network is quiet and people answer what they are asked. */
  async settle() {
    for (const device of this.devices) {
      device.busy = false;
      const owner = this.owner.get(device) ?? "ann";
      this.signIn(device, owner);
    }
    for (let round = 0; round < 12; round++)
      for (const device of this.devices) {
        do await this.step(device, false);
        while (this.runs.has(device));
        for (let i = 0; i < 20 && device.link.paused; i++)
          await this.answer(device);
        // The server may have ended the session. They come back as themselves.
        if (!device.cookie || !device.link.signedIn)
          this.signIn(device, this.owner.get(device) ?? "ann");
      }
  }
}

it.each(Array.from({ length: 60 }, (_, i) => i + 1))(
  "never loses or mixes up anything, and settles (seed %i)",
  async (seed) => {
    const sim = new Simulation(seed);
    for (let i = 0; i < 500; i++) await sim.act();
    await sim.settle();
    sim.nothingLost();
    for (const device of sim.devices) {
      expect(device.link.paused).toBeNull();
      const latest = sim.server.latest(sim.owner.get(device)!);
      if (isEmpty(device)) {
        expect(latest).toBeUndefined();
        continue;
      }
      expect(device.dirty).toBe(false);
      expect(device.link.baseRevision).toBe(latest!.revision);
      expect(sameJson(documentOf(device.state!), latest!.data)).toBe(true);
    }
    totals.push(sim.counts);
  },
  30_000,
);

const totals: Simulation["counts"][] = [];
afterAll(() => {
  // The simulation has to reach everything it claims to check.
  const sum = (key: keyof Simulation["counts"]) =>
    totals.reduce((all, counts) => all + counts[key], 0);
  for (const key of [
    "adopted",
    "uploaded",
    "asked",
    "answered",
    "restored",
    "away",
    "back",
  ] as const)
    expect(sum(key), key).toBeGreaterThan(50);
});
