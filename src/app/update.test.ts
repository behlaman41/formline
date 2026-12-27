import {
  ARRIVAL,
  CHECK_GAP,
  IDLE,
  decide,
  due,
  safeToReload,
  type Moment,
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
  const back = { returned: at, touched: 0, later: false };
  const used = { ...back, touched: at + 1 };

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
    const later = { ...used, later: true };
    expect(decide(at + 9 * IDLE, later, false, resting)).toBe("wait");
    expect(decide(at + 2, later, true, resting)).toBe("wait");
  });
});
