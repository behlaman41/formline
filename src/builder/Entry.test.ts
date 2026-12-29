import { beforeEach, describe, expect, it, vi } from "vitest";
import { fresh } from "../session";
import type { Activate } from "./Entry";
import {
  acceptFocus,
  addLift,
  createDraft,
  finalPlan,
  openDay,
  saveProblem,
  type BuilderProps,
  type Draft,
} from "./model";

/*
 * Saving a split while other windows write, before the browser tells this one.
 * No storage event is ever sent here, so each check has to look for itself.
 * Entry is rendered once, to a string, and then used through its props.
 */

const KEY = "formline-builder:";
const OWN = `${KEY}a`;
const DEVICES = `${KEY}device`;
const kept = new Map<string, string>();
let full = false;
let blocked = false;
const refuse = (when: boolean) => {
  if (when) throw new DOMException("No", "QuotaExceededError");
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

/** What another window with the same data has written by now. */
const elsewhere = (draft: Draft, key = OWN) =>
  kept.set(key, JSON.stringify({ version: 1, base: null, draft }));

const split = (): Draft => {
  let d = createDraft(2, null);
  for (const { id } of d.plan.days) d = addLift(openDay(d, id), "back-squat");
  return { ...d, view: "week" };
};
const edited = (d: Draft) => addLift(d, "cable-curl");
const moved = (d: Draft): Draft => ({
  ...d,
  view: "day",
  dayId: d.plan.days[0].id,
  scroll: 300,
  weekScroll: 40,
  query: "row",
});

type Storage = typeof import("./storage");
type Saving = Parameters<Activate>[2];

/** A window with the builder open on what `prepare` leaves on the shelf. */
async function opened(prepare: (m: Storage) => void) {
  vi.resetModules();
  let builder: BuilderProps | undefined;
  vi.doMock("./Builder", () => ({
    default: (props: BuilderProps) => {
      builder = props;
      return null;
    },
  }));
  const storage = await import("./storage");
  // Whose log it is has its own tests, and needs a browser.
  vi.doMock("./owner", () => ({
    refusalOf: () => null,
    useOwner: () => ({ owner: "a", doubt: null }),
    useShelf: storage.shelfOf,
  }));
  vi.doMock("../app/route", () => ({ leave: () => {} }));
  const { createElement } = await import("react");
  const { renderToString } = await import("react-dom/server");
  const { default: Entry } = await import("./Entry");
  prepare(storage);
  const activations: Saving[] = [];
  let outcome = "";
  /** What the app does between the two checks, while the plan is stored. */
  let during = (_: Saving) => {};
  const onActivate: Activate = async (_plan, _reuse, draft) => {
    activations.push(draft);
    during(draft);
    if (!draft.same()) return (outcome = "changed");
    await meanwhile();
    draft.stored();
    return (outcome = "stored");
  };
  let meanwhile = async () => {};
  renderToString(createElement(Entry, { state: null, onActivate }));
  return {
    storage,
    activations,
    builder: () => builder!,
    /** Save plan, with what other windows do before and during the commit. */
    async save({
      before = () => {},
      commit = () => {},
    }: { before?: () => void; commit?: () => void } = {}) {
      during = before;
      meanwhile = async () => commit();
      builder!.onSave();
      await vi.waitFor(() => expect(activations).toHaveLength(1));
      // Everything that the save still has to do.
      await new Promise((resolve) => setTimeout(resolve));
      return outcome;
    },
  };
}
const draftIn = (m: Storage) => {
  const shelf = m.shelfOf("a");
  return shelf.kind === "draft" ? shelf.draft : null;
};
/** What a newly opened app would find. */
const inStorage = (key = OWN): Draft | null =>
  kept.has(key) ? JSON.parse(kept.get(key)!).draft : null;

describe("a split that another window changed, which this one has yet to hear", () => {
  it.each<[string, (draft: Draft) => Draft]>([
    ["a lift was added", edited],
    ["a focus gap was accepted", (d) => acceptFocus(withGap(d))],
  ])("is not saved if %s before the tap", async (_, change) => {
    const draft = split();
    const w = await opened((m) => m.putDraft("a", draft, null));
    const theirs = change(draft);
    elsewhere(theirs);
    w.builder().onSave();
    await new Promise((resolve) => setTimeout(resolve));
    expect(w.activations).toHaveLength(0);
    expect(inStorage()).toEqual(theirs);
    expect(draftIn(w.storage)).toEqual(theirs);
  });

  it("is not saved if it changed just before the plan is stored", async () => {
    const draft = split();
    const w = await opened((m) => m.putDraft("a", draft, null));
    const heard = vi.fn();
    w.storage.subscribeDrafts(heard);
    const theirs = edited(draft);
    expect(await w.save({ before: () => elsewhere(theirs) })).toBe("changed");
    expect(inStorage()).toEqual(theirs);
    // It is shown at once, and looking again is no news.
    expect(draftIn(w.storage)).toEqual(theirs);
    const times = heard.mock.calls.length;
    expect(times).toBeGreaterThan(0);
    w.activations[0].same();
    expect(heard).toHaveBeenCalledTimes(times);
  });

  it("is not saved if a yes to a focus gap was taken back", async () => {
    const gap = withGap(split());
    const accepted = acceptFocus(gap);
    expect(saveProblem(gap)).toMatch(/no direct sets/);
    expect(saveProblem(accepted)).toBeNull();
    const w = await opened((m) => m.putDraft("a", accepted, null));
    expect(await w.save({ before: () => elsewhere(gap) })).toBe("changed");
    expect(inStorage()).toEqual(gap);
  });

  it("is not saved if it was discarded", async () => {
    const w = await opened((m) => m.putDraft("a", split(), null));
    expect(await w.save({ before: () => kept.delete(OWN) })).toBe("changed");
    expect(draftIn(w.storage)).toBeNull();
  });

  it("is saved if the other window only looked around in it", async () => {
    const draft = split();
    const w = await opened((m) => m.putDraft("a", draft, null));
    const look = () => elsewhere(moved(draft));
    expect(await w.save({ before: look })).toBe("stored");
    expect(kept.has(OWN)).toBe(false);
    expect(draftIn(w.storage)).toBeNull();
  });
});

/** A focus on the chest, which no lift here trains. */
function withGap(d: Draft): Draft {
  const { profile } = d.plan;
  return {
    ...d,
    plan: {
      ...d.plan,
      profile: {
        ...profile,
        priorities: { ...profile.priorities, chest: "emphasize" },
      } as typeof profile,
    },
  };
}

describe("what is left of a draft once it is the plan", () => {
  it("nothing, as long as nobody else touched it", async () => {
    const w = await opened((m) => m.putDraft("a", split(), null));
    expect(await w.save()).toBe("stored");
    expect(kept.size).toBe(0);
    expect(draftIn(w.storage)).toBeNull();
  });

  it("nothing if another window only looked around in it meanwhile", async () => {
    const draft = split();
    const w = await opened((m) => m.putDraft("a", draft, null));
    await w.save({ commit: () => elsewhere(moved(draft)) });
    expect(kept.has(OWN)).toBe(false);
    expect(draftIn(w.storage)).toBeNull();
  });

  it.each<[string, (draft: Draft) => Draft]>([
    ["what another window changed meanwhile", edited],
    ["another split that was started meanwhile", () => createDraft(6, null)],
  ])("%s", async (_, change) => {
    const draft = split();
    const theirs = change(draft);
    const w = await opened((m) => m.putDraft("a", draft, null));
    await w.save({ commit: () => elsewhere(theirs) });
    expect(inStorage()).toEqual(theirs);
    expect(draftIn(w.storage)).toEqual(theirs);
    expect(w.storage.draftsAtRisk()).toBe(false);
  });

  it("what this window heard was changed meanwhile", async () => {
    const draft = split();
    const theirs = edited(draft);
    const w = await opened((m) => m.putDraft("a", draft, null));
    await w.save({
      commit: () => {
        elsewhere(theirs);
        // As the event would, and then a render.
        w.activations[0].same();
        w.storage.shelfOf("a");
      },
    });
    expect(inStorage()).toEqual(theirs);
  });
});

describe("a split that is only in this window", () => {
  /** The first version is stored, and there is no room for the second. */
  const unsaved = (first: Draft) => (m: Storage) => {
    m.putDraft("a", first, null);
    full = true;
    expect(m.putDraft("a", edited(first), null)).toBe(false);
  };

  it("is not called saved, which one on the device is", async () => {
    const stored = await opened((m) => m.putDraft("a", split(), null));
    expect(stored.builder()).toMatchObject({ saved: true, error: undefined });
    const w = await opened(unsaved(split()));
    expect(w.builder().saved).toBe(false);
    expect(w.builder().error).toMatch("hasn’t saved");
  });

  it("is saved, and its older version goes", async () => {
    const w = await opened(unsaved(split()));
    expect(await w.save()).toBe("stored");
    expect(kept.has(OWN)).toBe(false);
    expect(draftIn(w.storage)).toBeNull();
    expect(w.storage.draftsAtRisk()).toBe(false);
  });

  it("takes along an older version that another window looked around in", async () => {
    const draft = split();
    const w = await opened(unsaved(draft));
    await w.save({ commit: () => elsewhere(moved(draft)) });
    expect(kept.has(OWN)).toBe(false);
  });

  it.each(["before", "commit"] as const)(
    "leaves another draft that was stored in its place (%s)",
    async (when) => {
      const theirs = createDraft(6, null);
      const w = await opened(unsaved(split()));
      // It is the newest that anyone sees here, so it is what is saved.
      const store = () => elsewhere(theirs);
      expect(await w.save({ [when]: store })).toBe("stored");
      expect(inStorage()).toEqual(theirs);
      expect(draftIn(w.storage)).toEqual(theirs);
      expect(w.storage.draftsAtRisk()).toBe(false);
    },
  );

  it("is saved without any storage", async () => {
    blocked = true;
    const w = await opened((m) => m.putDraft("a", split(), null));
    expect(await w.save()).toBe("stored");
    expect(draftIn(w.storage)).toBeNull();
    expect(w.storage.draftsAtRisk()).toBe(false);
  });

  it("is saved, and not lost, when storage stops being readable", async () => {
    const draft = split();
    const w = await opened((m) => m.putDraft("a", draft, null));
    expect(await w.save({ before: () => void (blocked = true) })).toBe(
      "stored",
    );
    blocked = false;
    // What cannot be read is not removed unseen.
    expect(inStorage()).toEqual(draft);
  });

  it("is still shown after a save that failed when storage stopped being readable", async () => {
    const draft = split();
    const w = await opened((m) => m.putDraft("a", draft, null));
    await w.save({
      before: () => {
        blocked = true;
        expect(w.activations[0].same()).toBe(true);
        throw new Error("Your plan wasn’t saved.");
      },
    });
    expect(draftIn(w.storage)).toEqual(draft);
  });

  it("is still there after a save that failed without storage", async () => {
    blocked = true;
    const draft = split();
    const w = await opened((m) => m.putDraft("a", draft, null));
    await w.save({
      before: () => {
        throw new Error("Your plan wasn’t saved.");
      },
    });
    expect(draftIn(w.storage)).toEqual(draft);
    expect(w.storage.draftsAtRisk()).toBe(true);
    blocked = false;
    w.builder().retry();
    expect(inStorage()).toEqual(draft);
  });
});

describe("a draft on its way to an account that got another one", () => {
  const state = fresh(finalPlan(split()), 1000);
  /** It did not fit, so it is in memory and still on the device. */
  const carried =
    (draft: Draft, next = draft) =>
    (m: Storage) => {
      m.putDraft(m.DEVICE, draft, m.blockMark(state));
      full = true;
      expect(m.carryDraft("a", state)).toBe(false);
      if (next !== draft) m.putDraft("a", next, m.blockMark(state));
      full = false;
    };

  it("gives way unsaved if nothing was changed here", async () => {
    const draft = split();
    const theirs = createDraft(6, null);
    const w = await opened(carried(draft));
    expect(await w.save({ before: () => elsewhere(theirs) })).toBe("changed");
    expect(draftIn(w.storage)).toEqual(theirs);
    expect(inStorage()).toEqual(theirs);
    expect(inStorage(DEVICES)).toEqual(draft);
  });

  it.each(["before", "commit"] as const)(
    "is saved with the changes made here, and leaves the other (%s)",
    async (when) => {
      const draft = split();
      const theirs = createDraft(6, null);
      const w = await opened(carried(draft, edited(draft)));
      const store = () => elsewhere(theirs);
      expect(await w.save({ [when]: store })).toBe("stored");
      expect(inStorage()).toEqual(theirs);
      expect(draftIn(w.storage)).toEqual(theirs);
      expect(kept.has(DEVICES)).toBe(false);
    },
  );

  it("keeps the changes made here if the save fails", async () => {
    const draft = split();
    const next = edited(draft);
    const theirs = createDraft(6, null);
    const w = await opened(carried(draft, next));
    await w.save({
      before: () => {
        elsewhere(theirs);
        throw new Error("Your plan wasn’t saved.");
      },
    });
    w.builder().retry();
    expect(draftIn(w.storage)).toEqual(next);
    expect(w.storage.draftsAtRisk()).toBe(true);
    expect(inStorage()).toEqual(theirs);
    expect(inStorage(DEVICES)).toEqual(draft);
  });

  it.each(["Retry", "a save"])(
    "is no other draft for being looked around in elsewhere, with %s",
    async (how) => {
      const draft = split();
      const next = edited(draft);
      const w = await opened(carried(draft, next));
      const look = () => elsewhere(moved(draft));
      if (how === "Retry") {
        look();
        w.builder().retry();
        expect(inStorage()).toEqual(next);
        expect(w.storage.draftsAtRisk()).toBe(false);
      } else {
        expect(await w.save({ before: look })).toBe("stored");
        expect(kept.has(OWN)).toBe(false);
      }
      expect(kept.has(DEVICES)).toBe(false);
    },
  );

  it("does not ask for a retry that cannot work", async () => {
    const draft = split();
    const conflict = await opened((m) => {
      carried(draft, edited(draft))(m);
      elsewhere(createDraft(6, null));
      expect(m.retryDraft("a")).toBe(false);
    });
    expect(conflict.builder().error).toMatch(/already has another draft/);
    expect(conflict.builder().error).not.toMatch(/retry/i);
    kept.clear();
    const noRoom = await opened(carried(draft));
    expect(noRoom.builder().error).toMatch(/Keep this open and retry/);
  });

  it("is used up if nobody got another", async () => {
    const w = await opened(carried(split()));
    expect(await w.save()).toBe("stored");
    expect(kept.size).toBe(0);
    expect(draftIn(w.storage)).toBeNull();
  });
});
