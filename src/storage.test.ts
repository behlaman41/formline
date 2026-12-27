import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import "fake-indexeddb/auto";
import type { Muscle, Plan, Priority, Session, State } from "./model";
import { muscles } from "./model";

type Storage = typeof import("./storage");
let storage: Storage;

/** A second copy of the module behaves like a second browser window. */
async function openWindow(): Promise<Storage> {
  vi.resetModules();
  return import("./storage");
}

beforeEach(async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  storage = await openWindow();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function plan(): Plan {
  return {
    name: "Upper / Lower",
    profile: {
      goal: "balanced",
      cutting: false,
      experience: "beginner",
      days: 2,
      minutes: 60,
      equipment: ["barbell", "cable"],
      excluded: ["pec-deck"],
      priorities: Object.fromEntries(
        muscles.map((muscle) => [muscle, "grow"]),
      ) as Record<Muscle, Priority>,
      recent: { chest: 8 },
      rir: 2,
      buildingPasses: 4,
    },
    days: [
      {
        id: "a",
        name: "Upper",
        slots: [{ id: "a1", exerciseId: "barbell-bench-press", sets: 3 }],
      },
      {
        id: "b",
        name: "Upper 2",
        slots: [
          { id: "b1", exerciseId: "cable-fly", sets: 2, increment: 1.25 },
        ],
      },
    ],
    reasons: ["Two days fit your week."],
    warnings: [],
  };
}

function session(dayId: string, over: Partial<Session> = {}): Session {
  const slot = plan().days.find((day) => day.id === dayId)!.slots[0];
  return {
    id: `one:1:${dayId}`,
    blockId: "one",
    dayId,
    name: "Upper",
    pass: 1,
    deload: false,
    startedAt: 1000,
    finishedAt: 2000,
    index: 0,
    restUntil: null,
    entries: [
      {
        slot,
        target: { kg: null, reps: 8, rir: 2, sets: 2, reason: "Find a weight" },
        sets: [
          { kg: 62.5, reps: 8, rir: 2, stop: "effort" },
          { kg: 60, reps: 6, rir: null, partial: true },
          "skip",
        ],
      },
    ],
    feedback: { chest: { workload: "right", pump: "good", recovery: "ready" } },
    recovery: {},
    ...over,
  };
}

/** Day a is done and day b is being logged. */
function state(): State {
  const active = session("b", { finishedAt: null, restUntil: 5000 });
  active.entries[0].sets = [{ kg: 20, reps: 12, rir: 1.5 }, null];
  active.feedback = {};
  active.recovery = { chest: "ready" };
  return {
    version: 1,
    plan: plan(),
    baseline: plan(),
    blockId: "one",
    pass: 1,
    buildingPasses: 4,
    skipDeload: false,
    blockComplete: false,
    nextDayId: "b",
    doneDayIds: ["a"],
    active,
    history: [session("a")],
    resolved: ["one:1:chest"],
  };
}

const named = (name: string) => ({
  ...state(),
  blockId: "one",
  plan: { ...plan(), name },
});

/** Reads or replaces the raw record, bypassing the module. */
function raw(value?: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("formline", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("snapshots");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("snapshots", "readwrite");
      const store = tx.objectStore("snapshots");
      if (value !== undefined) store.put(value, "current");
      const current = store.get("current");
      const damaged = store.get("damaged");
      tx.oncomplete = () => {
        open.result.close();
        resolve({ current: current.result, damaged: damaged.result });
      };
    };
  });
}

describe("planning preferences", () => {
  it("saves a scheduled block and keeps old plans and workouts untouched", async () => {
    const old = state();
    const saved = structuredClone(old);
    for (const plan of [saved.plan, saved.baseline]) {
      plan.profile.schedule = [
        { weekday: 0, minutes: 60 },
        { weekday: 6, minutes: 35 },
      ];
      plan.profile.accessories = ["bench", "support", "two_pulleys"];
      plan.profile.keepOtherVolume = true;
      plan.profile.volume = "high";
    }
    await storage.saveState(saved);
    expect(await storage.loadState()).toEqual(saved);
    expect(storage.importData(storage.exportData(saved))).toEqual(saved);
    expect(saved.active).toEqual(old.active);
    expect(saved.history).toEqual(old.history);
    expect(storage.importData(storage.exportData(old))).toEqual(old);
  });

  const day = { weekday: 1, minutes: 45 };
  it.each([
    { schedule: [day] },
    { schedule: [day, day] },
    { schedule: [day, { weekday: 0, minutes: 30 }] },
    { schedule: [day, { weekday: 7, minutes: 30 }] },
    { schedule: [day, { weekday: 2, minutes: 19 }] },
    { schedule: [day, { weekday: 3, minutes: 121 }] },
    { schedule: [day, { weekday: 4, minutes: 30.5 }] },
    { accessories: ["support", "support"] },
    { accessories: ["unknown"] },
    { keepOtherVolume: "true" },
    { volume: "medium" },
    { volume: 2 },
    { volume: null },
  ])("rejects invalid planning preferences %j", (patch) => {
    const backup = JSON.parse(storage.exportData(state()));
    Object.assign(backup.state.plan.profile, patch);
    expect(() => storage.importData(JSON.stringify(backup))).toThrow();
  });
});

describe("backup", () => {
  it("preserves paired reps and rejects inconsistent or partial pairs", () => {
    const snapshot = state();
    const entry = snapshot.active!.entries[0];
    entry.slot.exerciseId = "dumbbell-row";
    snapshot.active!.recovery = {};
    entry.sets[0] = { kg: 20, reps: 8, rir: 2, sides: { left: 11, right: 8 } };
    const json = storage.exportData(snapshot);
    expect(storage.importData(json)).toEqual(snapshot);
    const raw = JSON.parse(json);
    const row = raw.state.active.entries[0];
    row.sets[0].reps = 11;
    expect(() => storage.importData(JSON.stringify(raw))).toThrow();
    row.sets[0].reps = 8;
    row.sets[0].partial = true;
    expect(() => storage.importData(JSON.stringify(raw))).toThrow();
    delete row.sets[0].partial;
    row.slot.exerciseId = "barbell-bench-press";
    expect(() => storage.importData(JSON.stringify(raw))).toThrow();
  });

  it("keeps explicit volume preferences on a cut and rejects non-booleans", () => {
    const snapshot = state();
    snapshot.plan.profile.cutting = true;
    snapshot.plan.profile.allowCutAdditions = true;
    const json = storage.exportData(snapshot);
    expect(storage.importData(json)).toEqual(snapshot);
    expect(() =>
      storage.importData(
        json.replace(
          /"allowCutAdditions"\s*:\s*true/,
          '"allowCutAdditions":"yes"',
        ),
      ),
    ).toThrow();
  });

  it("round-trips everything, including an active session", () => {
    const before = state();
    expect(storage.importData(storage.exportData(before))).toEqual(before);
    expect(before).toEqual(state());
  });

  it("accepts history from days, slots and blocks no longer planned", () => {
    const edited = state();
    edited.plan.days = [
      {
        id: "new",
        name: "",
        slots: [{ id: "n1", exerciseId: "cable-fly", sets: 7 }],
      },
    ];
    edited.nextDayId = "new";
    edited.active = null;
    edited.history.unshift(
      session("b", { id: "old", blockId: "zero", pass: 5, startedAt: 1500 }),
    );
    expect(storage.importData(storage.exportData(edited))).toEqual(edited);
  });

  it("accepts a completed block", () => {
    const complete: State = {
      ...state(),
      active: null,
      blockComplete: true,
      nextDayId: "a",
      doneDayIds: ["a", "b"],
      history: [session("a"), session("b")],
    };
    expect(storage.importData(storage.exportData(complete))).toEqual(complete);
  });

  it.each([
    ["not JSON", "{", "corrupt"],
    ["empty", "", "corrupt"],
    ["null", "null", "corrupt"],
    ["another app's file", '{"plan":{}}', "corrupt"],
    [
      "a newer version",
      '{"format":"formline-backup","version":2}',
      "unsupported",
    ],
    ["no state", '{"format":"formline-backup","version":1}', "corrupt"],
  ])("rejects %s", (_, json, code) => {
    expect(() => storage.importData(json)).toThrow(
      expect.objectContaining({ name: "StorageError", code }),
    );
  });

  const damage: [string, (s: any) => void][] = [
    ["state version", (s) => (s.version = 2)],
    ["missing field", (s) => delete s.resolved],
    ["unknown field", (s) => (s.plan.days[0].slots[0].increments = 2)],
    [
      "unknown exercise",
      (s) => (s.history[0].entries[0].slot.exerciseId = "x"),
    ],
    [
      "prototype name as exercise",
      (s) => (s.plan.days[0].slots[0].exerciseId = "toString"),
    ],
    ["missing priority", (s) => delete s.plan.profile.priorities.chest],
    ["unknown muscle", (s) => (s.plan.profile.recent.wings = 1)],
    ["no days", (s) => (s.plan.days = [])],
    ["empty day", (s) => (s.plan.days[0].slots = [])],
    ["duplicate day", (s) => (s.plan.days[1].id = "a")],
    ["duplicate slot across days", (s) => (s.plan.days[1].slots[0].id = "a1")],
    ["broken baseline", (s) => (s.baseline.days[0].slots[0].sets = 0)],
    ["unallocatable sets", (s) => (s.plan.days[0].slots[0].sets = 1e12)],
    ["too many building weeks", (s) => (s.buildingPasses = 1e12)],
    ["unsupported deload RIR", (s) => (s.plan.profile.rir = 10)],
    [
      "invalid timestamp",
      (s) => (s.history[0].finishedAt = Number.MAX_SAFE_INTEGER),
    ],
    [
      "duplicate workout under another id",
      (s) => s.history.push({ ...s.history[0], id: "different" }),
    ],
    ["fractional sets", (s) => (s.plan.days[0].slots[0].sets = 2.5)],
    ["zero increment", (s) => (s.plan.days[0].slots[0].increment = 0)],
    ["next day not planned", (s) => ((s.nextDayId = "z"), (s.active = null))],
    ["next day already done", (s) => ((s.nextDayId = "a"), (s.active = null))],
    ["done day without a session", (s) => (s.history = [])],
    ["completed day not marked done", (s) => (s.doneDayIds = [])],
    [
      "pass beyond the block",
      (s) => ((s.pass = 6), (s.doneDayIds = []), (s.active = null)),
    ],
    ["history ahead of the pass", (s) => (s.history[0].pass = 2)],
    ["duplicate session", (s) => s.history.push(s.history[0])],
    ["active also in history", (s) => (s.active.id = "one:1:a")],
    ["active from another block", (s) => (s.active.blockId = "two")],
    ["active from another pass", (s) => (s.active.pass = 2)],
    ["active on another day", (s) => (s.active.dayId = "a")],
    ["active in a complete block", (s) => (s.blockComplete = true)],
    ["active already finished", (s) => (s.active.finishedAt = 3000)],
    ["active index outside entries", (s) => (s.active.index = 2)],
    ["history not finished", (s) => (s.history[0].finishedAt = null)],
    ["finished before it started", (s) => (s.history[0].finishedAt = 1)],
    [
      "unlogged set in history",
      (s) => (s.history[0].entries[0].sets[0] = null),
    ],
    ["negative load", (s) => (s.history[0].entries[0].sets[0].kg = -1)],
    ["text load", (s) => (s.history[0].entries[0].sets[0].kg = "60")],
    ["missing RIR", (s) => delete s.history[0].entries[0].sets[0].rir],
    ["unknown stop", (s) => (s.history[0].entries[0].sets[0].stop = "tired")],
    [
      "feedback for an untrained muscle",
      (s) => (s.history[0].feedback.quads = {}),
    ],
    [
      "recovery for an untrained muscle",
      (s) => (s.active.recovery.quads = "sore"),
    ],
    ["unknown recovery", (s) => (s.active.recovery.chest = "fine")],
  ];
  it.each(damage)("rejects %s", (_, change) => {
    const backup = JSON.parse(storage.exportData(state()));
    change(backup.state);
    expect(() => storage.importData(JSON.stringify(backup))).toThrow(
      expect.objectContaining({ code: "corrupt" }),
    );
    // The same rule protects saving, so the app cannot lock itself out.
    expect(() => storage.exportData(backup.state)).toThrow(
      expect.objectContaining({ code: "invalid" }),
    );
  });

  it.each([NaN, Infinity])("refuses to export %s", (kg) => {
    const bad = state();
    bad.history[0].entries[0].target.kg = kg;
    expect(() => storage.exportData(bad)).toThrow(/target\.kg/);
  });
});

describe("persistence", () => {
  it("returns null before anything is saved", async () => {
    expect(await storage.loadState()).toBeNull();
  });

  it("survives a reload", async () => {
    await storage.saveState(state());
    expect(await (await openWindow()).loadState()).toEqual(state());
  });

  it("commits overlapping saves in call order, before a later load", async () => {
    await storage.loadState();
    const names = Array.from({ length: 20 }, (_, i) => `Plan ${i}`);
    const saves = names.map((name) => storage.saveState(named(name)));
    expect((await storage.loadState())?.plan.name).toBe("Plan 19");
    await Promise.all(saves);
    expect((await raw()).current.revision).toBe(20);
  });

  it("saves the state as it was when called", async () => {
    const changing = named("Before");
    const saved = storage.saveState(changing);
    changing.plan.name = "After";
    await saved;
    expect((await storage.loadState())?.plan.name).toBe("Before");
  });

  it("does not write an invalid state", async () => {
    await storage.saveState(state());
    const bad = { ...state(), nextDayId: "z" };
    await expect(storage.saveState(bad)).rejects.toMatchObject({
      code: "invalid",
    });
    expect(await storage.loadState()).toEqual(state());
  });

  it("reports an aborted transaction, keeps the old data and recovers", async () => {
    await storage.saveState(named("First"));
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(function (
      this: IDBObjectStore,
      ...args
    ) {
      const request = put.apply(this, args);
      // Abort after the write was accepted, as a full disk can.
      request.addEventListener("success", () => this.transaction.abort());
      return request;
    } as typeof put);
    const failed = storage.saveState(named("Second"));
    const next = storage.saveState(named("Third"));
    await expect(failed).rejects.toMatchObject({ code: "unavailable" });
    await next;
    expect((await raw()).current).toMatchObject({
      revision: 2,
      state: { plan: { name: "Third" } },
    });
  });

  it("explains a full device", async () => {
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await expect(storage.saveState(state())).rejects.toThrow(/out of storage/);
    expect((await raw()).current).toBeUndefined();
  });

  it("retries opening after a failure", async () => {
    const open = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    await expect(storage.loadState()).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(await storage.loadState()).toBeNull();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("reopens a connection the browser closed", async () => {
    await storage.saveState(named("First"));
    const spy = vi
      .spyOn(
        (await import("fake-indexeddb")).IDBDatabase.prototype,
        "transaction",
      )
      .mockImplementationOnce(() => {
        throw new DOMException("closing", "InvalidStateError");
      });
    await storage.saveState(named("Second"));
    expect(spy).toHaveBeenCalledTimes(2);
    expect((await storage.loadState())?.plan.name).toBe("Second");
  });

  it("does not let a stale window overwrite a newer save", async () => {
    await storage.saveState(named("First"));
    const other = await openWindow();
    await other.loadState();
    await other.saveState(named("Newer"));
    await expect(storage.saveState(named("Stale"))).rejects.toMatchObject({
      code: "conflict",
    });
    expect((await storage.loadState())?.plan.name).toBe("Newer");
    await storage.saveState(named("Reloaded"));
  });

  it("does not mistake a restarted log for the one it loaded", async () => {
    // Both logs are at revision 1, because clearing site data starts again.
    vi.spyOn(Date, "now").mockReturnValue(1000);
    await storage.saveState(named("Before clearing"));
    const other = await openWindow();
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase("formline");
      request.onsuccess = resolve;
      request.onerror = reject;
    });
    expect(await other.loadState()).toBeNull();
    await expect(storage.saveState(named("Stale"))).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await other.loadState()).toBeNull();
    // Browser timestamps can repeat, particularly with reduced timer precision.
    await other.saveState(named("After clearing"));

    await expect(storage.saveState(named("Stale"))).rejects.toMatchObject({
      code: "conflict",
    });
    expect((await other.loadState())?.plan.name).toBe("After clearing");
  });

  it("does not replace a log that only failed to open once", async () => {
    await storage.saveState(state());
    const reopened = await openWindow();
    vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
      throw new DOMException("Connection lost", "UnknownError");
    });
    await expect(reopened.loadState()).rejects.toMatchObject({
      code: "unavailable",
    });
    await expect(
      reopened.replaceState(named("New plan")),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await reopened.loadState()).toEqual(state());
    // Having seen it, replacing it is a deliberate choice.
    await reopened.replaceState(named("New plan"));
    expect((await reopened.loadState())?.plan.name).toBe("New plan");
  });

  it("does not replace a log another window has already repaired", async () => {
    await raw("junk");
    await expect(storage.loadState()).rejects.toMatchObject({
      code: "corrupt",
    });
    const other = await openWindow();
    await other.replaceState(named("Repaired"));
    await other.saveState(named("Repaired, then trained"));

    await expect(storage.replaceState(named("Late"))).rejects.toMatchObject({
      code: "conflict",
    });
    expect((await other.loadState())?.plan.name).toBe("Repaired, then trained");
    expect((await raw()).damaged).toBe("junk");
  });

  it("does not overwrite data that was never loaded", async () => {
    await storage.saveState(state());
    await expect((await openWindow()).saveState(state())).rejects.toMatchObject(
      {
        code: "conflict",
      },
    );
  });

  it.each([
    ["junk", "junk", "corrupt"],
    ["null", null, "corrupt"],
    [
      "an inconsistent state",
      {
        version: 1,
        revision: 3,
        savedAt: 1,
        state: { ...state(), history: [] },
      },
      "corrupt",
    ],
  ])("keeps %s until the user replaces it", async (_, record, code) => {
    await raw(record);
    await expect(storage.loadState()).rejects.toMatchObject({ code });
    await expect(storage.saveState(state())).rejects.toMatchObject({ code });
    expect((await raw()).current).toEqual(record);

    await storage.replaceState(state());
    expect((await raw()).damaged).toEqual(record);
    await storage.saveState(named("Onward"));
    expect((await storage.loadState())?.plan.name).toBe("Onward");
  });

  it("never overwrites a newer format even during recovery", async () => {
    const record = { version: 2, revision: 3 };
    await raw(record);
    for (const action of [
      () => storage.loadState(),
      () => storage.saveState(state()),
      () => storage.replaceState(state()),
    ]) {
      await expect(action()).rejects.toMatchObject({ code: "unsupported" });
      expect((await raw()).current).toEqual(record);
    }
  });
});

describe("fastCheckSession parity with checkSession", () => {
  const fullAccepts = (value: unknown, finished: boolean) => {
    try {
      storage.checkSession(value, "session", finished);
      return true;
    } catch {
      return false;
    }
  };

  const baseSession = (finished: boolean): Session => ({
    id: "sess-1",
    blockId: "block-1",
    dayId: "day-1",
    name: "Upper",
    pass: 1,
    deload: false,
    startedAt: 1_700_000_000_000,
    finishedAt: finished ? 1_700_000_003_600 : null,
    index: 1,
    restUntil: 1_700_000_001_000,
    entries: [
      {
        slot: {
          id: "slot-1",
          exerciseId: "barbell-bench-press",
          sets: 3,
          increment: 2.5,
        },
        target: {
          kg: 60,
          reps: 8,
          rir: 2,
          sets: 3,
          reason: "Hold",
          tryExtra: false,
        },
        sets: [
          { kg: 60, reps: 8, rir: 2, stop: "effort" },
          "skip",
          ...(finished ? [{ kg: 60, reps: 8, rir: null }] : [null]),
        ],
      },
      {
        slot: {
          id: "slot-2",
          exerciseId: "one-arm-dumbbell-row",
          sets: 2,
        },
        target: {
          kg: null,
          reps: 10,
          rir: 2,
          sets: 2,
          reason: "First",
        },
        sets: [
          {
            kg: 24,
            reps: 10,
            rir: 2,
            partial: false,
            sides: { left: 10, right: 11 },
          },
          { kg: 24, reps: 10, rir: 2 },
        ],
      },
    ],
    feedback: {
      chest: { workload: "right", discomfort: false, pump: "good" },
      back: { recovery: "ready" },
    },
    recovery: { chest: "ready", back: "early" },
  });

  const weirdNumbers: unknown[] = [
    -1,
    -0.1,
    0,
    0.5,
    10.5,
    101,
    201,
    Number.MAX_SAFE_INTEGER,
    Number.MAX_SAFE_INTEGER + 1,
    1e300,
    8_640_000_000_000_001,
    NaN,
    Infinity,
    -Infinity,
    "1",
    null,
    undefined,
    true,
    {},
    [],
  ];

  it("accepts and rejects the exact same mutated sessions as checkSession", () => {
    const cases: { name: string; value: unknown; finished: boolean }[] = [];
    const add = (
      name: string,
      finished: boolean,
      mutate: (s: Record<string, unknown>) => void,
    ) => {
      const s = structuredClone(baseSession(finished)) as unknown as Record<
        string,
        unknown
      >;
      mutate(s);
      cases.push({ name, value: s, finished });
    };

    for (const finished of [true, false]) {
      cases.push({
        name: `valid(${finished})`,
        value: baseSession(finished),
        finished,
      });
      for (const bad of [null, undefined, 1, "x", []])
        cases.push({ name: `root=${String(bad)}`, value: bad, finished });

      // Missing required session keys & extra keys (defined and undefined)
      for (const key of Object.keys(baseSession(finished))) {
        add(`delete session.${key}`, finished, (s) => {
          delete s[key];
        });
        add(`undef session.${key}`, finished, (s) => {
          s[key] = undefined;
        });
      }
      add("session extra defined", finished, (s) => {
        s.extra = 1;
      });
      add("session extra undefined", finished, (s) => {
        s.extra = undefined;
      });

      // Numeric fields on session, slot, target, set, sides
      for (const v of weirdNumbers) {
        for (const f of [
          "pass",
          "startedAt",
          "finishedAt",
          "index",
          "restUntil",
        ])
          add(`session.${f}=${String(v)}`, finished, (s) => {
            s[f] = v;
          });
        for (const f of ["sets", "increment"])
          add(`slot.${f}=${String(v)}`, finished, (s) => {
            (
              (s.entries as Record<string, unknown>[])[0]!.slot as Record<
                string,
                unknown
              >
            )[f] = v;
          });
        for (const f of ["kg", "reps", "rir", "sets"])
          add(`target.${f}=${String(v)}`, finished, (s) => {
            (
              (s.entries as Record<string, unknown>[])[0]!.target as Record<
                string,
                unknown
              >
            )[f] = v;
          });
        for (const f of ["kg", "reps", "rir"])
          add(`set.${f}=${String(v)}`, finished, (s) => {
            (
              (s.entries as Record<string, unknown>[])[0]!.sets as Record<
                string,
                unknown
              >[]
            )[0]![f] = v;
          });
        for (const f of ["left", "right"])
          add(`sides.${f}=${String(v)}`, finished, (s) => {
            (
              (
                (s.entries as Record<string, unknown>[])[1]!.sets as Record<
                  string,
                  unknown
                >[]
              )[0]!.sides as Record<string, unknown>
            )[f] = v;
          });
      }

      // Extra keys with defined and undefined values across nested objects
      for (const extraVal of [1, undefined]) {
        const tag = extraVal === undefined ? "undef" : "def";
        add(`entry extra ${tag}`, finished, (s) => {
          (s.entries as Record<string, unknown>[])[0]!.bogus = extraVal;
        });
        add(`slot extra ${tag}`, finished, (s) => {
          (
            (s.entries as Record<string, unknown>[])[0]!.slot as Record<
              string,
              unknown
            >
          ).bogus = extraVal;
        });
        add(`target extra ${tag}`, finished, (s) => {
          (
            (s.entries as Record<string, unknown>[])[0]!.target as Record<
              string,
              unknown
            >
          ).bogus = extraVal;
        });
        add(`set extra ${tag}`, finished, (s) => {
          (
            (s.entries as Record<string, unknown>[])[0]!.sets as Record<
              string,
              unknown
            >[]
          )[0]!.bogus = extraVal;
        });
        add(`sides extra ${tag}`, finished, (s) => {
          (
            (
              (s.entries as Record<string, unknown>[])[1]!.sets as Record<
                string,
                unknown
              >[]
            )[0]!.sides as Record<string, unknown>
          ).bogus = extraVal;
        });
        add(`feedback muscle extra ${tag}`, finished, (s) => {
          (s.feedback as Record<string, unknown>).bogus = extraVal;
        });
        add(`feedback.chest extra ${tag}`, finished, (s) => {
          (
            (s.feedback as Record<string, unknown>).chest as Record<
              string,
              unknown
            >
          ).bogus = extraVal;
        });
        add(`recovery muscle extra ${tag}`, finished, (s) => {
          (s.recovery as Record<string, unknown>).bogus = extraVal;
        });
      }

      // Optional known keys explicitly set to undefined (allowed by checkSession)
      add("feedback.chest known undef", finished, (s) => {
        (
          (s.feedback as Record<string, unknown>).chest as Record<
            string,
            unknown
          >
        ).workload = undefined;
      });
      add("feedback.quads undef", finished, (s) => {
        (s.feedback as Record<string, unknown>).quads = undefined;
      });
      add("recovery.quads undef", finished, (s) => {
        (s.recovery as Record<string, unknown>).quads = undefined;
      });
      add("feedback untrained muscle", finished, (s) => {
        (s.feedback as Record<string, unknown>).quads = { workload: "easy" };
      });
      add("recovery untrained muscle", finished, (s) => {
        (s.recovery as Record<string, unknown>).quads = "ready";
      });

      // Sparse arrays, duplicate slot ids, unilateral/partial rules, enums
      add("sparse entries", finished, (s) => {
        const arr = s.entries as unknown[];
        delete arr[0];
      });
      add("sparse sets", finished, (s) => {
        const arr = (s.entries as Record<string, unknown>[])[0]!
          .sets as unknown[];
        delete arr[0];
      });
      add("duplicate slot id", finished, (s) => {
        const entries = s.entries as Record<string, unknown>[];
        (entries[1]!.slot as Record<string, unknown>).id = "slot-1";
      });
      add("sides on bilateral", finished, (s) => {
        (
          (s.entries as Record<string, unknown>[])[0]!.sets as Record<
            string,
            unknown
          >[]
        )[0]!.sides = { left: 8, right: 8 };
      });
      add("sides with partial true", finished, (s) => {
        (
          (s.entries as Record<string, unknown>[])[1]!.sets as Record<
            string,
            unknown
          >[]
        )[0]!.partial = true;
      });
      add("sides mismatch reps", finished, (s) => {
        (
          (
            (s.entries as Record<string, unknown>[])[1]!.sets as Record<
              string,
              unknown
            >[]
          )[0]!.sides as Record<string, unknown>
        ).left = 9;
      });
      add("unknown stop", finished, (s) => {
        (
          (s.entries as Record<string, unknown>[])[0]!.sets as Record<
            string,
            unknown
          >[]
        )[0]!.stop = "tired";
      });
      add("unknown exerciseId", finished, (s) => {
        (
          (s.entries as Record<string, unknown>[])[0]!.slot as Record<
            string,
            unknown
          >
        ).exerciseId = "nope";
      });
      add("blank id", finished, (s) => {
        s.id = "   ";
      });
      add("finishedAt before startedAt", finished, (s) => {
        s.finishedAt = (s.startedAt as number) - 1;
      });
    }

    for (const c of cases) {
      expect(storage.fastCheckSession(c.value, c.finished), c.name).toBe(
        fullAccepts(c.value, c.finished),
      );
    }
  });
});
