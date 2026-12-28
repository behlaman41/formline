import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_LINK } from "../sync/link";
import { fresh } from "../session";
import { addLift, addUnknown, createDraft, finalPlan, openDay } from "./model";
import type { Draft } from "./model";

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
  ])("is kept but not opened with %s", async (_, change) => {
    stored(change);
    const text = kept.get(`${KEY}a`);
    const m = await opened();
    expect(m.shelfOf("a")).toEqual({ kind: "unreadable" });
    m.carryDraft("a", null);
    expect(kept.get(`${KEY}a`)).toBe(text);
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
