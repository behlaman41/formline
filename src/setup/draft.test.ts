import { beforeEach, describe, expect, test, vi } from "vitest";
import { defaultProfile } from "../planning/dose";
import { handPlan } from "../simulation/driver";
import type { DraftId, SetupDraft } from "./draft";
import { emptyAnswers } from "./experience";
import { START } from "./trail";

const plan = handPlan({ A: [["leg-press", 2]] }, {});
const draft: SetupDraft = {
  profile: { ...defaultProfile(), minutes: 95 },
  confirmed: { ab_wheel: false },
  volumeChosen: true,
  usingLogged: false,
  manualRecent: { chest: 8 },
  reuseWeights: false,
  agreed: ["calves"],
  trail: {
    stops: [
      { kind: "goals", step: START },
      { kind: "goals", step: 0 },
      { kind: "goals", step: 3, section: "volume" },
      { kind: "review" },
    ],
    cursor: 3,
  },
  plan,
  origin: plan,
};
const first: DraftId = { kind: "first", visit: "a", initial: null };

let kept: Map<string, string>;
/** The module as it is after a reload, when only storage is left. */
const load = async () => {
  vi.resetModules();
  return import("./draft");
};
const text = () => kept.get("formline.setup")!;
const rewrite = (change: (saved: any) => void) => {
  const saved = JSON.parse(text());
  change(saved);
  kept.set("formline.setup", JSON.stringify(saved));
};

beforeEach(async () => {
  kept = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  (await load()).writeDraft(first, draft);
});

describe("Setup's draft", () => {
  test("restores the intake and layout, not alternate workouts or in-memory review data", async () => {
    const { readDraft, writeDraft } = await load();
    const choices = {
      answers: { ...emptyAnswers, duration: "never" as const },
      templateName: "Upper / Lower",
      styleChosen: false,
    };
    writeDraft(first, {
      ...draft,
      ...choices,
      options: [plan],
      reviewedChoices: { ...draft, ...choices },
    });
    expect(readDraft(first)?.options).toEqual([plan]);
    expect(text()).not.toContain("slots");
    const restored = (await load()).readDraft(first);
    expect(restored).toMatchObject(choices);
    expect(restored?.reviewedChoices).toBeUndefined();
    expect(restored?.options).toBeUndefined();
  });

  test("keeps the choices and the step, never the plan", async () => {
    expect(text()).not.toContain("slots");
    const { plan: _, origin: __, ...choices } = draft;
    // Without the plan, review is the step before it.
    expect((await load()).readDraft({ ...first, visit: "b" })).toEqual({
      ...choices,
      trail: { stops: draft.trail.stops.slice(0, 3), cursor: 2 },
    });
  });

  test("from before the question how to start, begins with it", async () => {
    const start = { kind: "goals" as const, step: START };
    const steps = [0, 1, 2].map((step) => ({ kind: "goals" as const, step }));
    for (const [cursor, now] of [
      // Still on the goals: the question is asked, and nothing chosen is lost.
      [0, 0],
      [2, 3],
    ]) {
      (await load()).writeDraft(first, {
        ...draft,
        trail: { stops: steps, cursor },
      });
      const read = (await load()).readDraft(first);
      expect(read?.trail).toEqual({ stops: [start, ...steps], cursor: now });
      expect(read?.profile).toEqual(draft.profile);
    }
    // Plan → New plan asks the same since then.
    const fresh: DraftId = { kind: "new", visit: "n", initial: null };
    (await load()).writeDraft(fresh, {
      ...draft,
      trail: { stops: steps, cursor: 1 },
    });
    expect((await load()).readDraft(fresh)?.trail).toEqual({
      stops: [start, ...steps],
      cursor: 2,
    });
  });

  test("belongs to one kind of Setup, one visit and one plan", async () => {
    const { readDraft, writeDraft } = await load();
    for (const kind of ["new", "edit", "over"] as const)
      expect(readDraft({ ...first, kind })).toBeNull();

    const fresh: DraftId = { kind: "new", visit: "n", initial: null };
    writeDraft(fresh, draft);
    let again = await load();
    expect(again.readDraft(fresh)).not.toBeNull();
    expect(again.readDraft({ ...fresh, visit: "m" })).toBeNull();
    expect(again.readDraft(first)).toBeNull();

    const edit: DraftId = { kind: "edit", visit: "e", initial: plan };
    const trail = {
      stops: [{ kind: "review" as const }, { kind: "goals" as const, step: 2 }],
      cursor: 1,
    };
    writeDraft(edit, { ...draft, trail });
    again = await load();
    expect(again.readDraft(edit)?.trail).toEqual(trail);
    const other = { ...plan, name: "Other" };
    expect(again.readDraft({ ...edit, initial: other })).toBeNull();
  });

  test("is ignored when it is not what this version writes", async () => {
    const good = text();
    const changes: ((saved: any) => void)[] = [
      (saved) => (saved.version = 2),
      (saved) => delete saved.choices,
      (saved) => delete saved.choices.profile.equipment,
      (saved) => (saved.choices.profile.added = 1),
      (saved) => (saved.choices.profile.goal = "strength"),
      (saved) => (saved.choices.manualRecent = { chest: "8" }),
      (saved) => (saved.choices.confirmed = { sled: true }),
      (saved) => (saved.choices.agreed = ["wings"]),
      (saved) => (saved.choices.answers = { ...emptyAnswers, override: "pro" }),
      (saved) => (saved.choices.styleChosen = "yes"),
      (saved) => (saved.choices.templateName = {}),
      (saved) => (saved.choices.options = [plan]),
      (saved) => (saved.choices.usingLogged = undefined),
      (saved) => (saved.choices.trail.cursor = 9),
      (saved) => (saved.choices.trail.stops[0].step = 7),
      (saved) => (saved.choices.trail.stops = []),
    ];
    for (const change of changes) {
      kept.set("formline.setup", good);
      rewrite(change);
      expect((await load()).readDraft(first), String(change)).toBeNull();
    }
    kept.set("formline.setup", "{");
    expect((await load()).readDraft(first)).toBeNull();
  });

  test("goes when Setup is finished or no longer applies", async () => {
    let { dropDraft, dropOtherDrafts, readDraft, writeDraft } = await load();
    dropOtherDrafts(false);
    dropDraft("someone else");
    expect(readDraft(first)).not.toBeNull();
    dropDraft("a");
    expect(kept.size).toBe(0);

    writeDraft(first, draft);
    dropOtherDrafts(true);
    expect(kept.size).toBe(0);
    expect(readDraft(first)).toBeNull();
    writeDraft({ ...first, kind: "new" }, draft);
    dropOtherDrafts(true);
    expect(kept.size).toBe(1);
    dropOtherDrafts(false);
    expect(kept.size).toBe(0);
  });

  test("does without storage that is blocked", async () => {
    vi.stubGlobal("sessionStorage", undefined);
    const { dropDraft, readDraft, writeDraft } = await load();
    writeDraft(first, draft);
    expect(readDraft(first)).toEqual(draft);
    dropDraft("a");
    expect(readDraft(first)).toBeNull();
  });
});
