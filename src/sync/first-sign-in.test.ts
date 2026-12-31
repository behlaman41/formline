import type { Plan, State } from "../model";
import { CHOSEN_REASON } from "../planning/dose";
import { fresh, start } from "../session";
import { refresh } from "../setup/refresh";
import { documentOf } from "./document";
import type { Action } from "./run";
import {
  FakeDevice,
  FakeServer,
  NEW_PLAN,
  withWorkout,
  workouts,
} from "./testing/world";

/*
 * What becomes of a log that is on a device when someone signs in: every case
 * of the table in docs/ACCOUNTS.md, "First sign-in with existing local data".
 */

const NOW = 1_800_000_000_000;
const { plan } = NEW_PLAN;
const renamed: Plan = refresh(plan, {
  ...plan,
  days: plan.days.map((day, i) => (i ? day : { ...day, name: "My day" })),
});
const BUILT = fresh({ ...plan, reasons: [CHOSEN_REASON] }, NOW);
const EDITED = fresh(renamed, NOW);

/** How each log got here: every save after another. */
const LOCAL = {
  nothing: [],
  "a suggestion": [NEW_PLAN],
  "a suggestion, a workout begun and discarded": [
    NEW_PLAN,
    start(NEW_PLAN, NOW),
    NEW_PLAN,
  ],
  "a suggestion without a deload": [
    NEW_PLAN,
    { ...NEW_PLAN, skipDeload: true },
  ],
  "a built plan": [BUILT],
  "a plan edited in Setup": [EDITED],
  "a plan edited later": [NEW_PLAN, EDITED],
  "a suggestion and a workout": [NEW_PLAN, workouts(1)],
  "a built plan and a workout": [BUILT, withWorkout(BUILT)],
  "a suggestion and an open workout": [NEW_PLAN, start(NEW_PLAN, NOW)],
} satisfies Record<string, State[]>;
type Local = keyof typeof LOCAL;

type What =
  /** Nothing happens, and nothing is uploaded. */
  | "nothing"
  /** The account's log comes, without a question. */
  | "comes"
  | "which log"
  | "whose training";

function signIn(local: Local, account: State | null) {
  const server = new FakeServer();
  if (account) server.upload("ann", documentOf(account), null);
  const device = new FakeDevice(server);
  for (const state of LOCAL[local]) device.save(state);
  device.signIn("ann", false);
  return { server, device };
}

async function outcome(local: Local, account: State | null): Promise<What> {
  const { server, device } = signIn(local, account);
  const before = device.state;
  const held = server.list("ann").length;
  await device.run();
  // Whatever happens, nothing of this device's is uploaded before a yes.
  expect(server.list("ann")).toHaveLength(held);
  const { paused } = device.link;
  if (paused) {
    expect(device.state).toBe(before);
    expect(["ask", "claim"]).toContain(paused.kind);
    return paused.kind === "ask" ? "which log" : "whose training";
  }
  if (!account) {
    expect(device.state).toBe(before);
    return "nothing";
  }
  expect(documentOf(device.state!)).toEqual(documentOf(account));
  // What gave way is still here.
  if (before && before !== device.state)
    expect(device.kept.map(({ state }) => state)).toContain(before);
  return "comes";
}

const OTHER = workouts(2);
/** An account with workouts of the very plan that is on the device. */
const same = (local: Local) => withWorkout(LOCAL[local][0]);

describe("an account without a log", () => {
  it.each<[Local, What]>([
    ["nothing", "nothing"],
    ["a suggestion", "nothing"],
    ["a suggestion, a workout begun and discarded", "whose training"],
    ["a built plan", "nothing"],
    ["a plan edited in Setup", "nothing"],
    ["a plan edited later", "whose training"],
    ["a suggestion and a workout", "whose training"],
    ["a built plan and a workout", "whose training"],
    ["a suggestion and an open workout", "whose training"],
  ])("%s: %s", async (local, what) => {
    expect(await outcome(local, null)).toBe(what);
  });
});

describe("an account with another log", () => {
  it.each<[Local, What]>([
    ["nothing", "comes"],
    ["a suggestion", "comes"],
    ["a suggestion, a workout begun and discarded", "comes"],
    ["a built plan", "which log"],
    ["a plan edited in Setup", "which log"],
    ["a plan edited later", "which log"],
    ["a suggestion and a workout", "which log"],
    ["a built plan and a workout", "which log"],
    ["a suggestion and an open workout", "which log"],
  ])("%s: %s", async (local, what) => {
    // Its plan is the suggestion, and none of the others.
    expect(await outcome(local, OTHER)).toBe(what);
  });

  it("asks about a plan that is in there too, if something was decided about it", async () => {
    expect(
      await outcome(
        "a suggestion without a deload",
        withWorkout(LOCAL["a suggestion"][0]),
      ),
    ).toBe("which log");
  });

  it("asks about a suggestion that was used, if its plan is not in there", async () => {
    expect(
      await outcome(
        "a suggestion, a workout begun and discarded",
        withWorkout(EDITED),
      ),
    ).toBe("which log");
  });
});

describe("an account with the same plan or log", () => {
  it.each<Local>(["a built plan", "a plan edited in Setup"])(
    "%s and workouts of it in the account: comes",
    async (local) => {
      expect(await outcome(local, same(local))).toBe("comes");
    },
  );
  it.each<Local>([
    "a built plan",
    "a plan edited later",
    "a suggestion and a workout",
  ])(
    "%s, the very same log: nothing to ask, nothing replaced",
    async (local) => {
      const mine = LOCAL[local].at(-1)!;
      const { device } = signIn(local, mine);
      await device.run();
      expect(device.link.paused).toBeNull();
      expect(device.state).toBe(mine);
      expect(device.dirty).toBe(false);
      expect(device.kept).toEqual([]);
    },
  );
});

describe("a plan made after signing in", () => {
  it("is backed up once it is used", async () => {
    for (const plan of [BUILT, EDITED, NEW_PLAN]) {
      const server = new FakeServer();
      const device = new FakeDevice(server);
      device.signIn("ann");
      device.save(plan);
      await device.run();
      expect(server.list("ann")).toHaveLength(0);
      device.save(withWorkout(plan));
      await device.run();
      expect(server.list("ann")).toHaveLength(1);
    }
  });

  it("is a question if the account has got another log since", async () => {
    const server = new FakeServer();
    const device = new FakeDevice(server);
    device.signIn("ann");
    device.save(BUILT);
    server.upload("ann", documentOf(OTHER), null);
    await device.run();
    expect(device.link.paused).toMatchObject({ kind: "ask", reason: "first" });
    expect(device.state).toBe(BUILT);
  });
});

it.each<Local>(["a built plan", "a suggestion and a workout"])(
  "%s stays with the device if they sign out instead of answering",
  async (local) => {
    const { device } = signIn(local, OTHER);
    const mine = device.state;
    await device.run();
    expect(device.link.paused).toMatchObject({ kind: "ask" });
    device.write({ type: "signedOut" });
    expect(device.link).toMatchObject({ accountId: null, paused: null });
    expect(device.state).toBe(mine);
  },
);

it("is theirs for good once they keep it", async () => {
  const { server, device } = signIn("a built plan", OTHER);
  const mine = device.state;
  await device.run();
  device.keepDevice();
  await device.run();
  expect(device.link).toMatchObject({ unclaimed: false, paused: null });
  expect(server.list("ann").at(-1)!.data).toEqual(documentOf(mine!));
});

it("does not replace a plan that was edited after the decision to adopt", async () => {
  const { device } = signIn("a suggestion", OTHER);
  let changed = false;
  await device.run((action: Action) => {
    if (action.type !== "write" || action.write.type !== "adopt" || changed)
      return;
    changed = true;
    device.save(EDITED);
  });
  expect(changed).toBe(true);
  expect(device.link.paused).toMatchObject({ kind: "ask" });
  expect(device.state).toBe(EDITED);
});
