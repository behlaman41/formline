import {
  ARRIVAL,
  CHECK_GAP,
  IDLE,
  decide,
  due,
  safeToReload,
  putOff,
  type Moment,
  type Presence,
} from "./update";

const resting: Moment = {
  page: "today",
  ready: true,
  workout: false,
  occupied: false,
  account: false,
  writing: false,
};

describe("checking for an update", () => {
  it("is limited, but not by a clock that was set back", () => {
    expect(due(CHECK_GAP - 1, 0, CHECK_GAP)).toBe(false);
    expect(due(CHECK_GAP, 0, CHECK_GAP)).toBe(true);
    expect(due(1_000, 9_000, CHECK_GAP)).toBe(true);
  });
});

describe("safe to reload", () => {
  it.each(["today", "history", "exercise", "session", "summary", "plan"])(
    "on %s",
    (page) => expect(safeToReload({ ...resting, page })).toBe(true),
  );
  it.each(
    // Settings opens file pickers and passkeys. Unknown pages are not trusted.
    ["workout", "new", "edit", "settings", "account", "people", "create", "x"],
  )("not on %s", (page) =>
    expect(safeToReload({ ...resting, page })).toBe(false),
  );
  it.each([
    { ready: false },
    { workout: true },
    { occupied: true },
    { account: true },
    { writing: true },
  ])("not with %o", (change) =>
    expect(safeToReload({ ...resting, ...change })).toBe(false),
  );
});

describe("a version that is ready", () => {
  const at = 1_000_000;
  const back: Presence = { returned: at, touched: 0, later: false };
  const used: Presence = { ...back, touched: at + 1 };

  it("opens when the app comes back into view", () => {
    expect(decide(at, back, false, resting)).toBe("open");
    expect(decide(at + ARRIVAL, back, false, resting)).toBe("ask");
  });
  it("waits a moment for the sync that coming back starts", () => {
    const syncing = { ...resting, writing: true };
    expect(decide(at, back, false, syncing)).toBe("wait");
    expect(decide(at + ARRIVAL, back, false, syncing)).toBe("ask");
    expect(decide(at, back, false, { ...syncing, workout: true })).toBe("ask");
  });
  it("asks someone who is using the app, until they are idle", () => {
    expect(decide(at + 2, used, false, resting)).toBe("ask");
    expect(decide(at + IDLE, used, false, resting)).toBe("ask");
    expect(decide(at + IDLE + 1, used, false, resting)).toBe("open");
  });
  it("never opens by itself during a workout", () => {
    const workout = { ...resting, workout: true };
    expect(decide(at, back, false, workout)).toBe("ask");
    expect(decide(at + 9 * IDLE, used, false, workout)).toBe("ask");
  });
  it("opens by itself once at most", () => {
    expect(decide(at, back, true, resting)).toBe("ask");
    expect(decide(at + IDLE + 1, used, true, resting)).toBe("ask");
  });
  it("is quiet after Later", () => {
    for (const later of ["pause", "return"] as const) {
      const quiet: Presence = { ...used, later };
      expect(decide(at + 9 * IDLE, quiet, false, resting)).toBe("wait");
      expect(decide(at + 2, quiet, true, resting)).toBe("wait");
    }
  });
  it("is offered once more when a workout is finished, and only offered", () => {
    const summary = { ...resting, page: "summary" };
    const put: Presence = { ...used, later: putOff(false, "workout") };
    const long = at + 9 * IDLE;
    expect(decide(long, put, false, { ...resting, workout: true })).toBe(
      "wait",
    );
    expect(decide(long, put, false, summary)).toBe("ask");
    // It stays there on the way back to Today, and never opens by itself.
    const again: Presence = { ...used, later: "again" };
    expect(decide(long, again, false, summary)).toBe("ask");
    expect(decide(long, again, false, resting)).toBe("ask");
    // A second Later is the last word.
    for (const answer of [putOff("again", "today"), putOff(false, "summary")])
      expect(decide(long, { ...used, later: answer }, false, summary)).toBe(
        "wait",
      );
  });
});
