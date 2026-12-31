import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Account,
  afterChanges,
  applyWrite,
  NO_LINK,
  type Records,
  type Write,
} from "../sync/link";
import { fresh } from "../session";
import type { State } from "../model";
import { moveToWeekday, setDayMinutes } from "../setup/schedule";
import { exportData } from "../storage";
import { dayState, finishDay } from "./days-done";
import {
  addDraftDay,
  addLift,
  addUnknown,
  createDraft,
  finalPlan,
  moveDraftDay,
  nameDay,
  openDay,
  removeLift,
  saveProblem,
  startWeekdays,
} from "./model";
import type { Draft } from "./model";
import { copyPlan } from "./starts";

const KEY = "formline-builder:";
const kept = new Map<string, string>();
let full = false;
let blocked = false;
const refuse = (when: boolean) => {
  if (when) throw new DOMException("No", "QuotaExceededError");
};

/** The module as a newly opened app has it, over the same stored data. */
async function opened() {
  vi.resetModules();
  return import("./storage");
}
type Module = Awaited<ReturnType<typeof opened>>;
const draftIn = (m: Module, owner: string) => {
  const shelf = m.shelfOf(owner);
  return shelf.kind === "draft" ? shelf.draft : null;
};

beforeEach(() => {
  kept.clear();
  full = blocked = false;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => {
      refuse(blocked);
      return kept.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      refuse(full || blocked);
      kept.set(key, value);
    },
    removeItem: (key: string) => {
      refuse(blocked);
      kept.delete(key);
    },
  });
});

const some = (): Draft => ({
  ...addUnknown(
    addLift(createDraft(3, null), "barbell-bench-press"),
    "Belt squat",
  ),
  filter: "search",
  query: "belt",
  scroll: 420,
});
const plan = () => {
  let d = createDraft(2, null);
  for (const { id } of d.plan.days) d = addLift(openDay(d, id), "back-squat");
  return finalPlan(d);
};

describe("a stored draft", () => {
  it("comes back whole, with the place someone was at", async () => {
    const draft = some();
    expect((await opened()).putDraft("a", draft, "mark")).toBe(true);
    expect((await opened()).shelfOf("a")).toEqual({
      kind: "draft",
      draft,
      base: "mark",
      saved: true,
    });
  });

  it("tells a number someone typed from one that Formline gave", async () => {
    const days = (draft: Draft) => draft.plan.days.map((day) => day.name);
    const start = createDraft(3, null);
    const typed = nameDay(start, start.plan.days[0].id, "Day 5", false);
    (await opened()).putDraft("a", typed, null);
    const back = draftIn(await opened(), "a")!;
    expect(days(back)).toEqual(["Day 5", "Day 2", "Day 3"]);
    const moved = moveDraftDay(back, back.plan.days[0].id, 2);
    expect(days(moved)).toEqual(["Day 1", "Day 2", "Day 5"]);
    expect(finalPlan(moved).days[2].name).toBe("Day 5");
  });

  it("belongs to one person", async () => {
    const m = await opened();
    m.putDraft("a", some(), null);
    expect(m.shelfOf("b")).toEqual({ kind: "empty" });
    m.putDraft("b", createDraft(5, null), null);
    m.clearDraft("b");
    expect(draftIn(await opened(), "a")?.plan.days).toHaveLength(3);
  });

  it("is the same object until it changes", async () => {
    const m = await opened();
    m.putDraft("a", some(), null);
    const heard = vi.fn();
    const stop = m.subscribeDrafts(heard);
    expect(m.shelfOf("a")).toBe(m.shelfOf("a"));
    m.putDraft("a", some(), null);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  it("stays in memory when it cannot be stored, until a retry works", async () => {
    const m = await opened();
    const first = some();
    m.putDraft("a", first, null);
    full = true;
    const next = addLift(first, "cable-curl");
    expect(m.putDraft("a", next, null)).toBe(false);
    expect(m.shelfOf("a")).toMatchObject({ draft: next, saved: false });
    expect(m.draftsAtRisk()).toBe(true);
    expect(m.retryDraft("a")).toBe(false);
    // What was stored before is still there.
    expect(draftIn(await opened(), "a")).toEqual(first);
    full = false;
    expect(m.retryDraft("a")).toBe(true);
    expect(m.draftsAtRisk()).toBe(false);
    expect(draftIn(await opened(), "a")).toEqual(next);
  });

  it("keeps the stored one, shown as stored, when a new one cannot replace it", async () => {
    const m = await opened();
    const first = some();
    m.putDraft("a", first, "mark");
    const before = m.shelfOf("a");
    full = true;
    expect(m.replaceDraft("a", createDraft(2, null), null)).toBe(false);
    expect(m.shelfOf("a")).toEqual({
      kind: "draft",
      draft: first,
      base: "mark",
      saved: true,
    });
    expect(m.shelfOf("a")).toEqual(before);
    expect(m.draftsAtRisk()).toBe(false);
    expect(draftIn(await opened(), "a")).toEqual(first);
    full = false;
    const next = createDraft(2, null);
    expect(m.replaceDraft("a", next, null)).toBe(true);
    expect(draftIn(await opened(), "a")).toEqual(next);
  });

  it("works in memory without any storage, and can be discarded", async () => {
    blocked = true;
    const m = await opened();
    expect(m.shelfOf("a")).toEqual({ kind: "empty" });
    expect(m.putDraft("a", some(), null)).toBe(false);
    expect(m.clearDraft("a")).toBe(true);
    expect(m.shelfOf("a")).toEqual({ kind: "empty" });
  });

  it("is not reported gone while it is still stored", async () => {
    const m = await opened();
    m.putDraft("a", some(), null);
    blocked = true;
    expect(m.clearDraft("a")).toBe(false);
    expect(m.shelfOf("a").kind).toBe("draft");
  });
});

const dates = (weekdays: number[], minutes: number) =>
  weekdays.map((weekday) => ({ weekday, minutes }));

describe("a draft that is not as it should be", () => {
  const stored = (change: (value: any) => void) => {
    const value = { version: 1, base: null, draft: some() as any };
    change(value);
    kept.set(`${KEY}a`, JSON.stringify(value));
  };

  it.each<[string, (value: any) => void]>([
    ["a newer version", (v) => (v.version = 2)],
    ["no plan", (v) => delete v.draft.plan],
    ["one day", (v) => (v.draft.plan.days.length = 1)],
    ["two days alike", (v) => (v.draft.plan.days[1] = v.draft.plan.days[0])],
    ["a broken goal", (v) => (v.draft.plan.profile.goal = "win")],
    ["a slot without sets", (v) => delete v.draft.plan.days[0].slots[0].sets],
    ["a blank day ID", (v) => (v.draft.plan.days[1].id = " \t")],
    ["a blank slot ID", (v) => (v.draft.plan.days[0].slots[0].id = "  ")],
    ["no list to avoid", (v) => (v.draft.plan.profile.excluded = "dip")],
    ["a number to avoid", (v) => (v.draft.plan.profile.excluded = ["dip", 4])],
    ["a blank to avoid", (v) => (v.draft.plan.profile.excluded = [" "])],
    [
      "a lost lift to avoid twice",
      (v) => (v.draft.plan.profile.excluded = ["nordic-curl", "nordic-curl"]),
    ],
    [
      "too long a weekday",
      (v) => (v.draft.plan.profile.schedule = dates([0, 2, 4], 150)),
    ],
    [
      "too long a weekday, and too few",
      (v) =>
        Object.assign(v.draft.plan.profile, {
          days: 2,
          schedule: dates([0, 2], 150),
        }),
    ],
  ])("is kept but not opened with %s", async (_, change) => {
    stored(change);
    const text = kept.get(`${KEY}a`);
    const m = await opened();
    expect(m.shelfOf("a")).toEqual({ kind: "unreadable" });
    m.carryDraft("a", null);
    expect(kept.get(`${KEY}a`)).toBe(text);
  });

  it("remembers what someone keeps as it is, if it can be read", async () => {
    stored(({ draft }) => void (draft.kept = ["second-day:quads"]));
    expect(draftIn(await opened(), "a")!.kept).toEqual(["second-day:quads"]);
    stored(({ draft }) => void Object.assign(draft, { kept: [1] }));
    expect(draftIn(await opened(), "a")).not.toHaveProperty("kept");
  });

  it("opens at the start when the place is unknown", async () => {
    stored(({ draft }) => {
      Object.assign(draft, { dayId: "x", view: "x", muscle: "x", scroll: -1 });
      draft.acceptedFocus = true;
    });
    const draft = draftIn(await opened(), "a")!;
    expect(draft).toMatchObject({ view: "lifts", scroll: 0 });
    expect(draft.dayId).toBe(draft.plan.days[0].id);
    expect(draft).not.toHaveProperty("muscle");
    expect(draft).not.toHaveProperty("acceptedFocus");
  });

  it.each([
    [2, [0, 2]],
    [4, [0, 2, 4, 5]],
  ])("drops %i weekdays that do not go with 3 days", async (days, on) => {
    stored(({ draft }) => {
      const { profile } = draft.plan;
      Object.assign(profile, { days, minutes: 75, schedule: dates(on, 40) });
    });
    const draft = draftIn(await opened(), "a")!;
    const { schedule, ...profile } = draft.plan.profile;
    expect(schedule).toBeUndefined();
    // Everything else is as it was.
    expect(profile).toEqual({ ...some().plan.profile, days: 3, minutes: 75 });
    expect(draft.plan.days[0].slots).toHaveLength(2);
    // Weekdays can be chosen again, and changed.
    const dated = startWeekdays(draft.plan);
    const { id } = dated.days[2];
    expect(setDayMinutes(dated, id, 50).profile.schedule?.[2].minutes).toBe(50);
    expect(moveToWeekday(dated, id, 6).profile.schedule?.[2].weekday).toBe(6);
  });

  it("keeps weekdays that go with the days", async () => {
    const schedule = dates([1, 3, 6], 40);
    stored(({ draft }) => (draft.plan.profile.schedule = schedule));
    const draft = draftIn(await opened(), "a")!;
    expect(draft.plan.profile.schedule).toEqual(schedule);
  });

  it("avoids what the library still has, and forgets the rest", async () => {
    stored(({ draft }) => {
      draft.plan.profile.excluded = ["dip", "nordic-curl", "back-squat"];
      draft.plan.days[1].slots = [
        { id: "lost", exerciseId: "nordic-curl", sets: 5 },
      ];
    });
    const draft = draftIn(await opened(), "a")!;
    expect(draft.plan.profile.excluded).toEqual(["dip", "back-squat"]);
    // Work for the same lift is not forgotten. It waits for a match.
    expect(draft.plan.days[1].slots).toEqual([
      { id: "lost", exerciseId: "", sets: 5 },
    ]);
    expect(draft.unknown.lost).toBe("nordic curl");
    expect(Object.values(draft.unknown)).toContain("Belt squat");
    expect(saveProblem(draft)).toMatch(/^Choose a library lift for/);
  });

  it("keeps the name of a lift the library no longer has", async () => {
    stored(({ draft }) => {
      draft.plan.days[0].slots[0].exerciseId = "nordic-curl";
    });
    const draft = draftIn(await opened(), "a")!;
    const [slot] = draft.plan.days[0].slots;
    expect(slot.exerciseId).toBe("");
    expect(draft.unknown[slot.id]).toBe("nordic curl");
  });
});

describe("the days that are done in a stored draft", () => {
  /** Two days, of which the first is done. */
  const some = () => {
    const d = createDraft(2, null);
    return finishDay(addLift(d, "back-squat"), d.dayId);
  };
  const states = (d: Draft) => d.plan.days.map((day) => dayState(d, day));

  it("are done when the app opens again", async () => {
    const draft = some();
    (await opened()).putDraft("a", draft, null);
    const back = draftIn(await opened(), "a")!;
    expect(back).toEqual(draft);
    expect(states(back)).toEqual(["done", "empty"]);
  });

  it.each<[string, unknown]>([
    ["no marks", undefined],
    ["marks that are a list", ["x"]],
    ["a mark that is none", { x: 3 }],
  ])("are open again with %s, and nothing is lost", async (_, done) => {
    const { done: _marks, ...draft } = some();
    const text = JSON.stringify({
      version: 1,
      base: null,
      draft: { ...draft, done },
    });
    kept.set(`${KEY}a`, text);
    const back = draftIn(await opened(), "a")!;
    expect(back).toEqual(draft);
    expect(back).not.toHaveProperty("done");
    expect(states(back)).toEqual(["open", "empty"]);
  });

  it("keep their marks when another one is bad or of no day", async () => {
    const draft = some();
    const [first, second] = draft.plan.days;
    const done = {
      ...draft.done,
      [second.id]: "[]",
      gone: draft.done![first.id],
    };
    (await opened()).putDraft("a", { ...draft, done }, null);
    expect(draftIn(await opened(), "a")!.done).toEqual(draft.done);
  });

  it("start anew when a lift comes back to an emptied day", async () => {
    const draft = some();
    const [first] = draft.plan.days;
    const removed = openDay(removeLift(draft, first.slots[0].id), first.id);
    (await opened()).putDraft("a", removed, null);
    const back = draftIn(await opened(), "a")!;
    expect(back).toEqual(removed);
    expect(back).not.toHaveProperty("done");
    expect(states(addLift(back, "back-squat"))).toEqual(["open", "empty"]);

    // As it was stored while an emptied day still kept its mark.
    (await opened()).putDraft("a", { ...removed, done: draft.done }, null);
    const older = draftIn(await opened(), "a")!;
    expect(older).toEqual(removed);
    expect(older).not.toHaveProperty("done");
    expect(states(addLift(older, "back-squat"))).toEqual(["open", "empty"]);
  });

  it("make no other split", async () => {
    const m = await opened();
    const marked = some();
    const { done, ...draft } = marked;
    expect(done).toBeDefined();
    expect(m.sameSplit(marked, draft)).toBe(true);
  });
});

describe("weekdays for a plan with a time that weekdays cannot have", () => {
  /** A plan like those in older backups, which hold any number of minutes. */
  const older = (minutes: number): State => {
    const { profile, ...rest } = plan();
    return fresh({ ...rest, profile: { ...profile, minutes } }, 1000);
  };
  const limits = (draft: Draft) =>
    draft.plan.profile.schedule?.map((day) => day.minutes);
  const reopened = async (draft: Draft) => {
    (await opened()).putDraft("a", draft, null);
    return (await opened()).shelfOf("a");
  };

  it.each([
    [15, 20],
    [19.6, 20],
    [47.5, 48],
    [120.4, 120],
    [150, 120],
    // These are fine, so they stay.
    [20, 20],
    [47, 47],
    [120, 120],
  ])("turns %d minutes into %d per day", async (minutes, limit) => {
    const state = older(minutes);
    expect(() => exportData(state)).not.toThrow();
    const copy = copyPlan(state);
    const dated = { ...copy, plan: startWeekdays(copy.plan) };
    expect(limits(dated)).toEqual([limit, limit]);
    // The time without weekdays is still the one they had.
    expect(dated.plan.profile.minutes).toBe(minutes);
    expect(await reopened(dated)).toMatchObject({ draft: dated });

    const added = addDraftDay(dated)!;
    expect(limits(added)).toEqual([limit, limit, limit]);
    expect(await reopened(added)).toMatchObject({ draft: added });
    const at = added.plan.days.findIndex((day) => !day.slots.length);
    const whole = addLift(openDay(added, added.plan.days[at].id), "back-squat");
    for (const draft of [dated, whole]) {
      expect(saveProblem(draft)).toBeNull();
      expect(() => exportData(fresh(finalPlan(draft), 1000))).not.toThrow();
    }
  });

  it("fits a day that is added beside the weekdays of a plan", () => {
    const state = older(150);
    state.plan.profile.schedule = [
      { weekday: 0, minutes: 35 },
      { weekday: 3, minutes: 90 },
    ];
    const added = addDraftDay(copyPlan(state))!;
    expect(limits(added)).toEqual([35, 90, 120]);
    expect(added.plan.profile.minutes).toBe(150);
    expect(() => exportData(state)).not.toThrow();
  });
});

const person = (id: string): Account => ({
  id,
  displayName: id,
  isAdmin: false,
  createdAt: "",
});

describe("when the log gets another owner", () => {
  it("knows whose draft it is", async () => {
    const { DEVICE } = await opened();
    vi.stubGlobal("window", globalThis);
    const { ownerOf } = await import("./owner");
    expect(ownerOf(NO_LINK)).toBe(DEVICE);
    expect(ownerOf({ accountId: "a", unclaimed: false })).toBe("a");
    // Someone signed in beside a log they have not said is theirs.
    expect(ownerOf({ accountId: "a", unclaimed: true })).toBe(DEVICE);
  });

  it("shows whoever signed in only their own, before they answer", async () => {
    const { DEVICE } = await opened();
    vi.stubGlobal("window", globalThis);
    const { readerOf } = await import("./owner");
    const link = { accountId: "a", unclaimed: false, signedIn: null };
    expect(readerOf(NO_LINK)).toBe(DEVICE);
    expect(readerOf(link)).toBe("a");
    // "Is this training yours?", and before their own log is here.
    expect(readerOf({ ...link, unclaimed: true, signedIn: person("a") })).toBe(
      "a",
    );
    expect(readerOf({ ...link, signedIn: person("b") })).toBe("b");
  });

  it("shows no split of someone who left, where nobody checks who is here", async () => {
    const { DEVICE } = await opened();
    vi.stubGlobal("window", globalThis);
    const { visitorOf } = await import("./owner");
    const link = { ...NO_LINK, accountId: "a" };
    expect(visitorOf(NO_LINK)).toBe(DEVICE);
    expect(visitorOf(link)).toBe(DEVICE);
    expect(visitorOf({ ...link, signedIn: person("a") })).toBe("a");
    expect(visitorOf({ ...link, signedIn: person("b") })).toBe("b");
    // The server ended the session, which locks nobody out of their log.
    expect(visitorOf({ ...link, endedByServer: true })).toBe("a");
  });

  it("becomes the plan only of the log it was made beside", async () => {
    const { DEVICE } = await opened();
    vi.stubGlobal("window", globalThis);
    const { refusalOf } = await import("./owner");
    // Nothing may be stored about accounts, or only what an older version knew.
    expect(refusalOf(DEVICE, undefined)).toBeNull();
    expect(refusalOf(DEVICE, {})).toBeNull();
    expect(refusalOf(DEVICE, NO_LINK)).toBeNull();
    expect(refusalOf(DEVICE, NO_LINK, true)).toBeNull();
    const asked = {
      ...NO_LINK,
      accountId: "b",
      unclaimed: true,
      signedIn: person("b"),
    };
    // Until they answer, the log takes no split, not even theirs.
    for (const owner of [DEVICE, "b", "a"]) {
      expect(refusalOf(owner, asked)).toMatch(/Is this training yours/);
      expect(refusalOf(owner, asked, true)).toMatch(/may be someone else’s/);
    }
    const claimed = { ...asked, unclaimed: false };
    expect(refusalOf("b", claimed)).toBeNull();
    expect(refusalOf("b", claimed, true)).toBeNull();
    for (const owner of [DEVICE, "a"])
      expect(refusalOf(owner, claimed)).toMatch(/^Someone else signed in/);
    // As earlier versions left the log of one person to another.
    const left = { ...claimed, accountId: "a" };
    for (const owner of [DEVICE, "a", "b"])
      expect(refusalOf(owner, left)).toMatch(/^Someone else signed in/);
  });

  it("does not become the plan of someone who signed out", async () => {
    const { DEVICE } = await opened();
    vi.stubGlobal("window", globalThis);
    const { refusalOf } = await import("./owner");
    const out = { ...NO_LINK, accountId: "a" };
    // Another window can still show the split as it was before that.
    for (const owner of ["a", DEVICE, "b"]) {
      expect(refusalOf(owner, out)).toMatch(/^Nobody is signed in here/);
      expect(refusalOf(owner, out, true)).toMatch(/may be someone else’s/);
    }
    // The server ended the session, which locks nobody out of their log.
    const ended = { ...out, endedByServer: true };
    expect(refusalOf("a", ended)).toBeNull();
    expect(refusalOf("a", ended, true)).toBeNull();
    expect(refusalOf("b", ended)).not.toBeNull();
    // Nor does it matter whether the server can be reached.
    expect(refusalOf("a", { ...out, signedIn: person("a") })).toBeNull();
  });

  it("goes with the same log to its account", async () => {
    const m = await opened();
    const state = fresh(plan(), 1000);
    m.putDraft(m.DEVICE, some(), m.blockMark(state));
    m.carryDraft("a", state);
    expect(draftIn(m, "a")).not.toBeNull();
    expect(m.shelfOf(m.DEVICE)).toEqual({ kind: "empty" });
  });

  it("stays behind when the account has other training", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), m.blockMark(fresh(plan(), 1000)));
    m.carryDraft("a", null);
    m.carryDraft("a", fresh(plan(), 2000));
    expect(m.shelfOf("a")).toEqual({ kind: "empty" });
    expect(draftIn(m, m.DEVICE)).not.toBeNull();
  });

  it("never replaces a draft the account has", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), null);
    m.putDraft("a", createDraft(6, null), null);
    m.carryDraft("a", null);
    expect(draftIn(m, "a")?.plan.days).toHaveLength(6);
    expect(draftIn(m, m.DEVICE)).not.toBeNull();
  });
});

describe("when someone signs in beside a log nobody has claimed", () => {
  const trained = (now: number): State => {
    const state = fresh(plan(), now);
    const { blockId } = state;
    // Only what tells one log from another matters here.
    const session = { id: `${blockId}:1`, blockId, startedAt: now };
    return { ...state, history: [session as State["history"][number]] };
  };
  const mine = trained(1000);
  let saves = 0;
  /** The records as sync changes them, one real write after another. */
  const device = (state: State | null) => {
    let records: Records = {
      log: null,
      link: NO_LINK,
      kept: [],
      nextSaveId: "",
    };
    const store = (state: State | null) => {
      const nextSaveId = `save-${++saves}`;
      records = afterChanges({ ...records, nextSaveId }, { state });
    };
    store(state);
    return {
      store,
      get records() {
        return records;
      },
      write(write: Write) {
        const nextSaveId = `save-${++saves}`;
        const verdict = applyWrite({ ...records, nextSaveId }, write);
        if (!verdict.ok) throw new Error(verdict.why);
        records = afterChanges({ ...records, nextSaveId }, verdict.changes);
      },
      /** Up to "Is this training yours?" */
      signIn(id: string) {
        this.write({ type: "signedIn", account: person(id), now: 1 });
        if (records.link.unclaimed)
          this.write({
            type: "pause",
            accountId: id,
            pause: { kind: "claim", account: person(id) },
          });
      },
      answer(type: "claim" | "startFresh", accountId: string) {
        const saveId = records.log?.saveId ?? null;
        this.write({ type, accountId, saveId, now: 1 });
      },
    };
  };

  /** Someone makes their first plan here and trains it. */
  const firstPlan = (m: Module) => {
    const d = device(null);
    d.store(fresh(plan(), 1000));
    m.tieDraft(d.records, mine.blockId);
    d.store(mine);
    return d;
  };

  it.each([
    ["before their plan", null],
    ["beside their log", mine],
  ])("carries a draft from %s after a yes", async (_, at) => {
    const m = await opened();
    const draft = some();
    m.putDraft(m.DEVICE, draft, m.blockMark(at));
    const d = firstPlan(m);
    d.signIn("a");
    m.followLog(d.records);
    expect(m.shelfOf("a")).toEqual({ kind: "empty" });
    expect(m.awaitsDraft("a")).toBe(true);
    d.answer("claim", "a");
    // The app was closed before it noticed, and more was trained since.
    const later = await opened();
    d.store({ ...mine, pass: 2 });
    later.followLog(d.records);
    expect(draftIn(later, "a")).toEqual(draft);
    expect(later.shelfOf(later.DEVICE)).toEqual({ kind: "empty" });
    expect(later.awaitsDraft("a")).toBe(false);
    // Whoever signs in after that gets nothing, and it waits for its owner.
    for (const id of ["b", "a"]) {
      d.write({ type: "signedIn", account: person(id), now: 2 });
      expect(d.records.log === null).toBe(id === "b");
      later.followLog(d.records);
      expect(later.shelfOf("b")).toEqual({ kind: "empty" });
      expect(draftIn(later, "a")).toEqual(draft);
    }
  });

  it.each([
    ["before any plan", null],
    ["beside the log", mine],
  ])("leaves a draft from %s after a fresh start", async (_, at) => {
    const m = await opened();
    const draft = some();
    m.putDraft(m.DEVICE, draft, m.blockMark(at));
    const d = firstPlan(m);
    d.signIn("a");
    m.followLog(d.records);
    d.answer("startFresh", "a");
    m.followLog(d.records);
    expect(m.awaitsDraft("a")).toBe(false);
    // Not with a plan of their own, nor with a copy of the log they refused.
    for (const state of [trained(2000), mine]) {
      d.store(state);
      m.followLog(d.records);
      expect(m.shelfOf("a")).toEqual({ kind: "empty" });
    }
    expect(draftIn(await opened(), m.DEVICE)).toEqual(draft);
  });

  it("gives a refused draft to nobody who comes later", async () => {
    // With training of their own by then, or with nothing.
    for (const after of [trained(2000), null]) {
      const m = await opened();
      m.putDraft(m.DEVICE, some(), null);
      const d = firstPlan(m);
      d.signIn("a");
      m.followLog(d.records);
      d.answer("startFresh", "a");
      // Not even if this moment was missed.
      if (after) d.store(after);
      d.write({ type: "signedOut" });
      d.write({ type: "signedIn", account: person("b"), now: 2 });
      // The device's own log is history, so this is never asked again.
      expect(d.records.link.unclaimed).toBe(false);
      // What the first one trained is put away for them.
      expect(d.records.log).toBeNull();
      expect(d.records.link.accountId).toBe("b");
      m.followLog(d.records);
      for (const owner of ["a", "b"]) {
        expect(m.awaitsDraft(owner)).toBe(false);
        expect(m.shelfOf(owner)).toEqual({ kind: "empty" });
      }
      expect(draftIn(m, m.DEVICE)).not.toBeNull();
    }
  });

  it("does not take a claim of another log for one of this", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), null);
    const d = firstPlan(m);
    d.signIn("a");
    m.followLog(d.records);
    // Their own backup, restored over the log that was here.
    d.store(trained(2000));
    m.followLog(d.records);
    d.answer("claim", "a");
    m.followLog(d.records);
    expect(m.shelfOf("a")).toEqual({ kind: "empty" });
    expect(draftIn(m, m.DEVICE)).not.toBeNull();
  });

  it.each([
    ["no plan was made here", false],
    ["a plan was made here first", true],
  ])(
    "keeps a draft from whoever restored their log before signing in, if %s",
    async (_, planned) => {
      const m = await opened();
      const draft = some();
      m.putDraft(m.DEVICE, draft, null);
      const d = planned ? firstPlan(m) : device(null);
      d.store(trained(2000));
      d.signIn("a");
      m.followLog(d.records);
      expect(m.awaitsDraft("a")).toBe(true);
      d.answer("claim", "a");
      expect(d.records.link).toMatchObject({
        accountId: "a",
        unclaimed: false,
      });
      m.followLog(d.records);
      expect(m.awaitsDraft("a")).toBe(false);
      const later = await opened();
      expect(later.shelfOf("a")).toEqual({ kind: "empty" });
      expect(draftIn(later, later.DEVICE)).toEqual(draft);
    },
  );

  it("ties a draft only to a plan that is stored here and nobody's", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), null);
    const base = () => {
      const shelf = m.shelfOf(m.DEVICE);
      return shelf.kind === "draft" ? shelf.base : undefined;
    };
    const first = fresh(plan(), 1000);
    // It was not saved, or another window's log is there.
    m.tieDraft(device(null).records, first.blockId);
    m.tieDraft(device(trained(2000)).records, first.blockId);
    // Someone signed in before they had a plan, and may have left since.
    const d = device(null);
    d.signIn("a");
    d.store(first);
    m.tieDraft(d.records, first.blockId);
    d.write({ type: "signedOut" });
    m.tieDraft(d.records, first.blockId);
    expect(base()).toBeNull();

    m.tieDraft(device(first).records, first.blockId);
    const tied = base();
    expect(tied).toContain(first.blockId);
    // The plan is still newer than the draft, and a later one changes nothing.
    expect(tied).not.toBe(m.blockMark(first));
    const next = fresh(plan(), 3000);
    m.tieDraft(device(next).records, next.blockId);
    expect(base()).toBe(tied);
    expect((await opened()).shelfOf(m.DEVICE)).toMatchObject({ base: tied });
  });

  it("does not call a draft unsaved because it could not be tied", async () => {
    const m = await opened();
    const draft = some();
    m.putDraft(m.DEVICE, draft, null);
    full = true;
    firstPlan(m);
    expect(m.draftsAtRisk()).toBe(false);
    expect(draftIn(await opened(), m.DEVICE)).toEqual(draft);
    blocked = true;
    const none = await opened();
    expect(() => firstPlan(none)).not.toThrow();
  });

  it("carries nothing that it did not see being claimed", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), null);
    // Nobody is asked about an empty device, or about a plan without work.
    for (const state of [null, fresh(plan(), 1000)]) {
      const d = device(state);
      if (state) m.tieDraft(d.records, state.blockId);
      d.signIn("a");
      m.followLog(d.records);
      expect(d.records.link).toMatchObject({ accountId: "a", paused: null });
      expect(m.awaitsDraft("a")).toBe(false);
      expect(m.shelfOf("a")).toEqual({ kind: "empty" });
    }
    expect(draftIn(m, m.DEVICE)).not.toBeNull();
  });

  it("forgets who left without an answer", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), null);
    const d = firstPlan(m);
    d.signIn("a");
    m.followLog(d.records);
    d.write({ type: "signedOut" });
    m.followLog(d.records);
    expect(m.awaitsDraft("a")).toBe(false);
    d.signIn("b");
    m.followLog(d.records);
    d.answer("claim", "b");
    m.followLog(d.records);
    expect(m.shelfOf("a")).toEqual({ kind: "empty" });
    expect(draftIn(m, "b")).not.toBeNull();
  });

  it("keeps the draft someone made while the question was open", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), null);
    const d = firstPlan(m);
    d.signIn("a");
    m.followLog(d.records);
    m.putDraft("a", createDraft(6, mine), m.blockMark(mine));
    d.answer("claim", "a");
    m.followLog(d.records);
    expect(draftIn(m, "a")?.plan.days).toHaveLength(6);
    expect(draftIn(m, m.DEVICE)?.plan.days).toHaveLength(3);
  });

  it("tries again if the device was full", async () => {
    const m = await opened();
    const draft = some();
    m.putDraft(m.DEVICE, draft, null);
    const d = firstPlan(m);
    d.signIn("a");
    m.followLog(d.records);
    d.answer("claim", "a");
    full = true;
    m.followLog(d.records);
    m.followLog(d.records);
    expect(m.shelfOf("a")).toMatchObject({ draft, saved: false });
    full = false;
    const later = await opened();
    expect(draftIn(later, later.DEVICE)).toEqual(draft);
    later.followLog(d.records);
    expect(later.shelfOf("a")).toMatchObject({ draft, saved: true });
    expect(later.shelfOf(later.DEVICE)).toEqual({ kind: "empty" });
  });

  /** A yes while nothing more fits on the device, with the draft in memory. */
  const stuck = async () => {
    const m = await opened();
    const draft = some();
    m.putDraft(m.DEVICE, draft, m.blockMark(mine));
    const d = device(mine);
    d.signIn("a");
    m.followLog(d.records);
    d.answer("claim", "a");
    full = true;
    m.followLog(d.records);
    m.followLog(d.records);
    expect(m.shelfOf("a")).toMatchObject({ draft, saved: false });
    // The only copy that would survive a reload.
    expect(kept.has(`${KEY}${m.DEVICE}`)).toBe(true);
    expect(m.awaitsDraft("a")).toBe(false);
    return { m, d, draft };
  };
  const NOTE = "formline-builder-unclaimed";
  const own = `${KEY}a`;
  const devices = `${KEY}device`;
  /** What another window with the same data has written by now. */
  const elsewhere = (draft: Draft, base: string | null = null) =>
    JSON.stringify({ version: 1, base, draft });
  const edit = (m: Module, draft: Draft) => {
    const shelf = m.shelfOf("a");
    return m.putDraft("a", draft, shelf.kind === "draft" ? shelf.base : null);
  };

  it("hands the draft over in the same window once there is room", async () => {
    const { m, d, draft } = await stuck();
    full = false;
    m.followLog(d.records);
    expect(m.shelfOf("a")).toMatchObject({ draft, saved: true });
    expect(m.shelfOf(m.DEVICE)).toEqual({ kind: "empty" });
    expect(kept.has(devices)).toBe(false);
    expect(kept.has(NOTE)).toBe(false);
    expect(m.draftsAtRisk()).toBe(false);
    // Looking again changes nothing.
    const text = kept.get(own);
    m.followLog(d.records);
    expect(kept.get(own)).toBe(text);
    expect(draftIn(await opened(), "a")).toEqual(draft);
  });

  it.each(["Retry", "an edit", "an edit and Retry", "an edit and a look"])(
    "hands the draft over with %s",
    async (how) => {
      const { m, d, draft } = await stuck();
      const next = addLift(draft, "cable-curl");
      const edited = how !== "Retry";
      if (how !== "an edit") {
        if (edited) expect(edit(m, next)).toBe(false);
        expect(m.retryDraft("a")).toBe(false);
      }
      expect(kept.has(devices)).toBe(true);
      full = false;
      if (how === "an edit") expect(edit(m, next)).toBe(true);
      else if (how === "an edit and a look") m.followLog(d.records);
      else expect(m.retryDraft("a")).toBe(true);
      expect(kept.has(devices)).toBe(false);
      expect(m.shelfOf(m.DEVICE)).toEqual({ kind: "empty" });
      m.followLog(d.records);
      expect(kept.has(NOTE)).toBe(false);
      const later = await opened();
      expect(draftIn(later, "a")).toEqual(edited ? next : draft);
      expect(later.shelfOf(later.DEVICE)).toEqual({ kind: "empty" });
    },
  );

  it("hands the draft over when the app looks at its log again", async () => {
    let read = {} as Records;
    vi.doMock("../sync/store", () => ({
      idbStore: { read: async () => read, link: async () => read.link },
    }));
    try {
      const { m, d, draft } = await stuck();
      read = d.records;
      await m.checkLog();
      expect(m.shelfOf("a")).toMatchObject({ draft, saved: false });
      full = false;
      await m.checkLog();
      await m.checkLog();
      expect(m.shelfOf("a")).toMatchObject({ draft, saved: true });
      expect(kept.has(devices)).toBe(false);
      expect(kept.has(NOTE)).toBe(false);
    } finally {
      vi.doUnmock("../sync/store");
    }
  });

  it("lets go of its copy when it hears that another window has it", async () => {
    let hear = (_: { key: string }) => {};
    vi.stubGlobal("addEventListener", (_: string, on: typeof hear) => {
      hear = on;
    });
    const { m, d, draft } = await stuck();
    vi.stubGlobal("addEventListener", undefined);
    full = false;
    (await opened()).followLog(d.records);
    for (const key of [own, devices]) hear({ key });
    expect(m.shelfOf("a")).toMatchObject({ draft, saved: true });
    expect(m.shelfOf(m.DEVICE)).toEqual({ kind: "empty" });
    expect(m.draftsAtRisk()).toBe(false);
  });

  it("does not bring back a draft that was used up or discarded", async () => {
    const { m, d } = await stuck();
    expect(m.clearDraft("a")).toBe(true);
    full = false;
    m.followLog(d.records);
    expect(m.shelfOf("a")).toEqual({ kind: "empty" });
    expect(m.shelfOf(m.DEVICE)).toEqual({ kind: "empty" });
  });

  it.each(["this window", "another window"])(
    "leaves a newer draft that %s put on the device",
    async (where) => {
      const { m, d, draft } = await stuck();
      full = false;
      const newer = createDraft(6, null);
      if (where === "this window") m.putDraft(m.DEVICE, newer, null);
      else kept.set(devices, elsewhere(newer));
      expect(m.retryDraft("a")).toBe(true);
      m.followLog(d.records);
      const later = await opened();
      expect(draftIn(later, "a")).toEqual(draft);
      expect(draftIn(later, later.DEVICE)).toEqual(newer);
    },
  );

  it("hands over what only this window has, and no other window's", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), m.blockMark(mine));
    const d = device(mine);
    d.signIn("a");
    m.followLog(d.records);
    d.answer("claim", "a");
    full = true;
    const newest = addLift(some(), "cable-curl");
    m.putDraft(m.DEVICE, newest, m.blockMark(mine));
    m.followLog(d.records);
    expect(draftIn(m, "a")).toEqual(newest);
    const other = createDraft(5, null);
    kept.set(devices, elsewhere(other));
    full = false;
    m.followLog(d.records);
    expect(draftIn(await opened(), "a")).toEqual(newest);
    expect(m.draftsAtRisk()).toBe(false);
    expect(draftIn(m, m.DEVICE)).toEqual(other);
  });

  it.each(["a look", "Retry"])(
    "never replaces a draft the account got meanwhile, with %s",
    async (how) => {
      const { m, d, draft } = await stuck();
      const theirs = createDraft(6, null);
      kept.set(own, elsewhere(theirs));
      full = false;
      if (how === "Retry") m.retryDraft("a");
      m.followLog(d.records);
      expect(draftIn(m, "a")).toEqual(theirs);
      const later = await opened();
      expect(draftIn(later, "a")).toEqual(theirs);
      // Nobody took this one, so it is not lost.
      expect(draftIn(later, later.DEVICE)).toEqual(draft);
    },
  );

  it("keeps an edited draft apart from another that the account got", async () => {
    const { m, d, draft } = await stuck();
    const next = addLift(draft, "cable-curl");
    edit(m, next);
    const theirs = createDraft(6, null);
    kept.set(own, elsewhere(theirs));
    full = false;
    m.followLog(d.records);
    expect(m.retryDraft("a")).toBe(false);
    expect(edit(m, next)).toBe(false);
    expect(m.shelfOf("a")).toMatchObject({ draft: next, saved: false });
    expect(m.draftsAtRisk()).toBe(true);
    expect(draftIn(await opened(), "a")).toEqual(theirs);
    // Discarding it is about this one only.
    expect(m.clearDraft("a")).toBe(true);
    expect(draftIn(m, "a")).toEqual(theirs);
  });

  it("saves an edit over the same draft that another window handed over", async () => {
    const { m, d, draft } = await stuck();
    const next = addLift(draft, "cable-curl");
    edit(m, next);
    full = false;
    const other = await opened();
    other.followLog(d.records);
    expect(draftIn(other, "a")).toEqual(draft);
    expect(m.retryDraft("a")).toBe(true);
    m.followLog(d.records);
    expect(draftIn(await opened(), "a")).toEqual(next);
    expect(kept.has(devices)).toBe(false);
  });

  it("goes by what is stored when another window was a moment earlier", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), m.blockMark(mine));
    const d = device(mine);
    d.signIn("a");
    m.followLog(d.records);
    expect(m.shelfOf("a")).toEqual({ kind: "empty" });
    d.answer("claim", "a");
    // Neither of these was heard of here yet.
    const theirs = createDraft(6, null);
    kept.set(own, elsewhere(theirs));
    m.followLog(d.records);
    expect(draftIn(await opened(), "a")).toEqual(theirs);
    expect(kept.has(devices)).toBe(true);
  });

  it("carries the newest device draft, not the one it remembers", async () => {
    const m = await opened();
    m.putDraft(m.DEVICE, some(), m.blockMark(mine));
    const d = device(mine);
    d.signIn("a");
    m.followLog(d.records);
    d.answer("claim", "a");
    const newest = addLift(some(), "cable-curl");
    kept.set(devices, elsewhere(newest, m.blockMark(mine)));
    m.followLog(d.records);
    expect(draftIn(await opened(), "a")).toEqual(newest);
    expect(kept.has(devices)).toBe(false);
  });
});

it("tells a changed block from the one a draft began with", async () => {
  const { blockMark } = await opened();
  const state = fresh(plan(), 1000);
  expect(blockMark(null)).toBeNull();
  expect(blockMark(structuredClone(state))).toBe(blockMark(state));
  expect(blockMark({ ...state, blockId: "other" })).not.toBe(blockMark(state));
  const edited = structuredClone(state);
  edited.plan.days[0].slots[0].sets++;
  expect(blockMark(edited)).not.toBe(blockMark(state));
  // Training the same block is not a change of plan.
  expect(blockMark({ ...state, pass: 2 })).toBe(blockMark(state));
});
