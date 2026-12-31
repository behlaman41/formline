import type { State } from "../model";
import { CHOSEN_REASON } from "../planning/dose";
import { fresh, start } from "../session";
import { documentOf } from "./document";
import type { Action } from "./run";
import type { Kept } from "./link";
import {
  FakeDevice,
  FakeServer,
  NEW_PLAN,
  withActive,
  withWorkout,
  workouts,
} from "./testing/world";

/*
 * What becomes of a log that is on a device when someone signs in, and of what
 * they add to it: every case of the tables in docs/ACCOUNTS.md, "Whose log it
 * is". The server and the storage are in memory, the rules are the real ones.
 */

const NOW = 1_800_000_000_000;
const { plan } = NEW_PLAN;
const profile = (change: Partial<typeof plan.profile>) =>
  fresh({ ...plan, profile: { ...plan.profile, ...change } }, NOW);
const BUILT = fresh(
  { ...plan, name: "Private split", reasons: [CHOSEN_REASON] },
  NOW,
);

/** What is on the device before anyone signs in, save after save. */
const LOCAL = {
  "a suggestion": [NEW_PLAN],
  // The reviewer's: nothing in these says that a person made them.
  "a suggestion with other building weeks": [
    profile({ buildingPasses: plan.profile.buildingPasses + 1 }),
  ],
  "a suggestion with other reps in reserve": [
    profile({ rir: plan.profile.rir + 1 }),
  ],
  "a suggestion named “Maintenance”": [
    fresh({ ...plan, name: "Maintenance" }, NOW),
  ],
  "a suggestion without a deload": [
    NEW_PLAN,
    { ...NEW_PLAN, skipDeload: true },
  ],
  "a built plan": [BUILT],
  "a plan that was saved again": [NEW_PLAN, BUILT],
  "a plan and a workout": [BUILT, withWorkout(BUILT)],
  "a plan and an open workout": [BUILT, start(BUILT, NOW)],
} satisfies Record<string, State[]>;
type Local = keyof typeof LOCAL;
const LOCALS = Object.keys(LOCAL) as Local[];
/** Nobody trained with it and it was saved once, so nobody asks whose it is. */
const UNUSED = LOCALS.slice(0, 4).concat("a built plan");
const isUsed = (local: Local) => !UNUSED.includes(local);

const OTHER = workouts(2);

let server: FakeServer;
let device: FakeDevice;
beforeEach(() => {
  server = new FakeServer();
  device = new FakeDevice(server);
});
const inAccount = (state: State, id = "ann") =>
  server.upload(id, documentOf(state), server.latest(id)?.revision ?? null);
const here = (local: Local) => {
  for (const state of LOCAL[local]) device.save(state);
  return device.state!;
};
const signOut = () => device.write({ type: "signedOut" });
const states = (kept: Kept[]) => kept.map(({ state }) => state);
/** The first request for the account's log gets no answer. */
const offline = (action: Action) =>
  action.type === "fetch"
    ? ({ type: "fetched", now: 0, answer: { kind: "unreachable" } } as const)
    : undefined;

/** Open to whoever holds the device, without a passkey. */
const expectOpen = (state: State) => {
  expect(device.link).toMatchObject({ accountId: null, signedIn: null });
  expect(device.state).toBe(state);
};
/** Behind the passkey of its account, and put away for anyone else. */
const expectClosed = (state: State, id: string) => {
  expect(device.link).toMatchObject({ accountId: id, signedIn: null });
  expect(device.state).toBe(state);
  device.signIn("eve", false);
  expect(device.state).toBeNull();
  expect(device.kept.at(-1)).toMatchObject({ accountId: id, away: {} });
  expect(device.kept.at(-1)!.state).toBe(state);
  signOut();
  device.signIn(id, false);
  expect(device.state).toBe(state);
};

describe("an account with another log", () => {
  it("comes to an empty device without a question", async () => {
    inAccount(OTHER);
    device.signIn("ann", false);
    await device.run();
    expect(documentOf(device.state!)).toEqual(documentOf(OTHER));
    expect(device.link.paused).toBeNull();
    expect(device.kept).toEqual([]);
  });

  it.each(LOCALS)("%s: asks which log, and changes nothing", async (local) => {
    const mine = here(local);
    inAccount(OTHER);
    device.signIn("ann", false);
    await device.run();
    expect(device.link.paused).toMatchObject({ kind: "ask", reason: "first" });
    expect(device.state).toBe(mine);
    expect(device.kept).toEqual([]);
    expect(server.list("ann")).toHaveLength(1);
  });

  it.each(LOCALS)(
    "%s, also if the account has its plan with more workouts",
    async (local) => {
      const mine = here(local);
      inAccount(withWorkout(withWorkout(mine)));
      device.signIn("ann", false);
      await device.run();
      expect(device.link.paused).toMatchObject({ kind: "ask" });
      expect(device.state).toBe(mine);
    },
  );

  it.each(LOCALS)("%s: signing out instead leaves it open", async (local) => {
    const mine = here(local);
    inAccount(OTHER);
    device.signIn("ann", false);
    await device.run();
    signOut();
    expectOpen(mine);
    // Whoever is next is asked about it as the first one was.
    device.signIn("bob", false);
    inAccount(OTHER, "bob");
    await device.run();
    expect(device.link.paused).toMatchObject({ kind: "ask" });
    expect(device.state).toBe(mine);
  });

  it.each(LOCALS)(
    "%s: the account’s log is used, and it stays as a copy through every pull",
    async (local) => {
      const mine = here(local);
      inAccount(OTHER);
      device.signIn("ann", false);
      await device.run();
      const { paused } = device.link;
      if (paused?.kind !== "ask") throw new Error("Not asked");
      const saveId = device.log!.saveId;
      const { revision } = paused.remote;
      const write = { type: "useAccount", revision, saveId, now: 1 } as const;
      device.busy = false;
      const { ok } = device.write({ ...write, state: OTHER });
      // A workout in progress has to be finished first.
      expect(ok).toBe(!mine.active);
      if (!ok) return expect(device.state).toBe(mine);
      let theirs = OTHER;
      for (let pull = 0; pull < 3; pull++) {
        inAccount((theirs = withWorkout(theirs)));
        await device.run();
        expect(documentOf(device.state!)).toEqual(documentOf(theirs));
        expect(states(device.kept)).toContain(mine);
      }
      // Of what the account had anyway, only the newest is here.
      expect(device.kept).toHaveLength(2);
      const { keptAt } = device.kept.find(({ state }) => state === mine)!;
      device.write({ type: "removeKept", keptAt });
      expect(states(device.kept)).not.toContain(mine);
    },
  );
});

describe("an account without a log", () => {
  it.each(LOCALS)("%s: nothing goes up before a yes", async (local) => {
    const mine = here(local);
    device.signIn("ann", false);
    await device.run();
    expect(device.state).toBe(mine);
    expect(server.list("ann")).toEqual([]);
    expect(device.link.paused?.kind ?? null).toBe(
      isUsed(local) ? "claim" : null,
    );
    signOut();
    expectOpen(mine);
  });

  it("takes the plan with the first workout someone does there", async () => {
    here("a built plan");
    device.signIn("ann", false);
    await device.run();
    const trained = withWorkout(device.state!);
    device.save(trained);
    await device.run();
    expect(server.list("ann")).toHaveLength(1);
    signOut();
    expectClosed(trained, "ann");
  });
});

describe("the very same log", () => {
  it.each(LOCALS)("%s: nothing to ask, nothing replaced", async (local) => {
    const mine = here(local);
    inAccount(mine);
    device.signIn("ann", false);
    await device.run();
    expect(device.link.paused).toBeNull();
    expect(device.state).toBe(mine);
    expect(device.dirty).toBe(false);
    expect(device.kept).toEqual([]);
    signOut();
    expectClosed(mine, "ann");
  });
});

describe("a sign-in whose requests fail", () => {
  it.each(LOCALS)("%s keeps the owner it had", async (local) => {
    const mine = here(local);
    inAccount(OTHER, "asha");
    device.signIn("asha", false);
    for (let i = 0; i < 2; i++) await device.run(offline);
    expect(device.link.paused).toBeNull();
    signOut();
    expectOpen(mine);
    // Nothing of it is put away for Asha when Bob comes.
    device.signIn("bob", false);
    expect(device.state).toBe(mine);
    expect(device.kept).toEqual([]);
  });

  it.each(LOCALS)("%s, if the session ends by itself", async (local) => {
    const mine = here(local);
    device.signIn("asha", false);
    await device.run(offline);
    device.cookie = null;
    await device.run();
    expectOpen(mine);
  });

  it.each(LOCALS)("%s, if someone else’s passkey follows", async (local) => {
    const mine = here(local);
    device.signIn("asha", false);
    await device.run(offline);
    device.signIn("bob", false);
    expect(device.state).toBe(mine);
    signOut();
    expectOpen(mine);
  });
});

describe("what is made or trained under an account", () => {
  /** Up to a question that is put off. */
  const asked = async () => {
    await device.run();
    expect(device.link.paused).not.toBeNull();
  };

  it("belongs to it, as the reviewer had it: made, asked, put off, trained", async () => {
    device.signIn("ann", false);
    device.save(BUILT);
    await device.run();
    inAccount(OTHER);
    await asked();
    const trained = withWorkout(BUILT);
    device.save(trained);
    await device.run();
    signOut();
    expectClosed(trained, "ann");
    // The question is still theirs to answer.
    expect(device.link.paused).toMatchObject({ kind: "ask" });
  });

  it("also if nothing was trained", async () => {
    device.signIn("ann", false);
    device.save(BUILT);
    inAccount(OTHER);
    await asked();
    signOut();
    expectClosed(BUILT, "ann");
  });

  it.each(LOCALS)("%s from before, and then a workout", async (local) => {
    const mine = here(local);
    inAccount(OTHER);
    device.signIn("ann", false);
    await asked();
    const trained = withWorkout(mine);
    device.save(trained);
    signOut();
    expectClosed(trained, "ann");
  });

  it.each(LOCALS)("%s from before, and then an edit", async (local) => {
    const mine = here(local);
    device.signIn("ann", false);
    const edited = { ...mine, skipDeload: !mine.skipDeload };
    device.save(edited);
    signOut();
    expectClosed(edited, "ann");
  });

  it("a workout that was only begun", async () => {
    here("a built plan");
    device.signIn("ann", false);
    const begun = withActive(device.state!);
    device.save(begun);
    signOut();
    expectClosed(begun, "ann");
  });

  it("before the first answer of the server, and it is still asked about", async () => {
    here("a plan and a workout");
    device.signIn("ann", false);
    await device.run(offline);
    const trained = withWorkout(device.state!);
    device.save(trained);
    signOut();
    expectClosed(trained, "ann");
    await asked();
    expect(device.link.paused).toMatchObject({ kind: "claim" });
    expect(server.list("ann")).toEqual([]);
  });

  it("a file that is restored there", async () => {
    here("a built plan");
    device.signIn("ann", false);
    device.write({
      type: "restore",
      accountId: "ann",
      saveId: device.log!.saveId,
      uploads: false,
      state: OTHER,
      now: 1,
    });
    signOut();
    expectClosed(OTHER, "ann");
  });

  it("a session that the server ended keeps it open and theirs", async () => {
    device.signIn("ann", false);
    device.save(withWorkout(BUILT));
    device.cookie = null;
    await device.run();
    expect(device.link).toMatchObject({
      accountId: "ann",
      signedIn: null,
      endedByServer: true,
    });
  });
});

it("is theirs for good once they keep it", async () => {
  const mine = here("a built plan");
  inAccount(OTHER);
  device.signIn("ann", false);
  await device.run();
  device.keepDevice();
  signOut();
  expectClosed(mine, "ann");
  await device.run();
  expect(server.list("ann").at(-1)!.data).toEqual(documentOf(mine));
  expect(states(device.kept).map(documentOf)).toContainEqual(documentOf(OTHER));
});

it("does not replace a plan that was made after the decision to adopt", async () => {
  inAccount(OTHER);
  device.signIn("ann", false);
  let changed = false;
  await device.run((action: Action) => {
    if (action.type !== "write" || action.write.type !== "adopt" || changed)
      return;
    changed = true;
    device.save(BUILT);
  });
  expect(changed).toBe(true);
  expect(device.link.paused).toMatchObject({ kind: "ask" });
  expect(device.state).toBe(BUILT);
});

it("never drops a copy that nothing says the account had", async () => {
  inAccount(OTHER);
  device.signIn("ann");
  await device.run();
  // As a version set it aside that did not note where it had been.
  const older = { keptAt: 5, savedAt: 5, unsynced: false, accountId: "ann" };
  device.kept = [{ ...older, state: BUILT }];
  let theirs = OTHER;
  for (let pull = 0; pull < 3; pull++) {
    inAccount((theirs = withWorkout(theirs)));
    await device.run();
  }
  expect(states(device.kept)).toContain(BUILT);
  expect(device.kept).toHaveLength(2);
});
