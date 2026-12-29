import { describe, expect, it } from "vitest";
import { exercises, type Profile, type State } from "../model";
import { available } from "../movements";
import { defaultProfile } from "../planning/dose";
import {
  blocked,
  gymName,
  labelOf,
  library,
  sameLabel,
  search,
  shapes,
  shortlist,
  usedLifts,
} from "./lifts";

const gym = defaultProfile();
const home: Profile = {
  ...gym,
  equipment: ["dumbbell", "bodyweight"],
  accessories: [],
};
const ids = (list: readonly { id: string }[]) => list.map((x) => x.id);
const names = (query: string, profile = gym) =>
  search(profile, query).lifts.map((x) => x.name);

describe("shortlist", () => {
  it("starts a new full gym with the six upper and five lower lifts", () => {
    expect(ids(shortlist(gym, undefined))).toEqual([
      "barbell-bench-press",
      "seated-cable-row",
      "lat-pulldown",
      "db-lateral-raise",
      "cable-curl",
      "triceps-pushdown",
      "back-squat",
      "romanian-deadlift",
      "leg-extension",
      "seated-leg-curl",
      "standing-calf-raise",
    ]);
    expect(ids(shortlist(gym, "Upper"))).toHaveLength(6);
    expect(ids(shortlist(gym, "Lower"))).toHaveLength(5);
  });

  it("only offers what can be set up, once each, for every shape", () => {
    for (const profile of [gym, home])
      for (const shape of [undefined, ...shapes]) {
        const list = ids(shortlist(profile, shape));
        expect(list.length).toBeGreaterThan(2);
        expect(new Set(list).size).toBe(list.length);
        expect(list.every((id) => available(profile, id))).toBe(true);
      }
  });

  it("puts lifts someone has done first, within the shape", () => {
    const used = ["hack-squat", "pec-deck", "barbell-bench-press"];
    expect(ids(shortlist(gym, "Upper", used)).slice(0, 3)).toEqual([
      "pec-deck",
      "barbell-bench-press",
      "seated-cable-row",
    ]);
    expect(ids(shortlist(gym, "Lower", used))[0]).toBe("hack-squat");
    const all = ids(exercises);
    expect(shortlist(gym, undefined, all).length).toBeLessThanOrEqual(12);
  });

  it("reads used lifts from logged sets, the latest first", () => {
    const entry = (exerciseId: string, set: unknown) => ({
      slot: { id: exerciseId, exerciseId, sets: 1 },
      sets: [set],
    });
    const done = { kg: 20, reps: 8, rir: 2 };
    const state = {
      history: [
        { entries: [entry("back-squat", done), entry("dip", "skip")] },
        { entries: [entry("pec-deck", done), entry("gone", done)] },
      ],
    } as unknown as State;
    expect(usedLifts(state)).toEqual(["pec-deck", "back-squat"]);
    expect(usedLifts(null)).toEqual([]);
  });
});

describe("library", () => {
  it("holds every lift of a full gym once", () => {
    const all = library(gym).flatMap((group) => ids(group.lifts));
    expect(all).toHaveLength(
      exercises.filter((x) => available(gym, x.id)).length,
    );
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("search", () => {
  it.each([
    ["RDL", ["Romanian Deadlift", "Dumbbell Romanian Deadlift"]],
    ["DB bench", ["Dumbbell Bench Press", "Incline Dumbbell Press"]],
    ["pullup", ["Pull-Up"]],
    ["pull ups", ["Pull-Up"]],
    ["skull crusher", ["EZ-Bar Skullcrusher"]],
    ["dips", ["Dip"]],
    ["incline db", ["Incline Dumbbell Press", "Incline Dumbbell Curl"]],
  ])("understands %s", (query, expected) => {
    expect(names(query)).toEqual(expected);
  });

  it("finds the lift while it is still being typed", () => {
    for (const query of ["b", "ba", "bar", "barbell be", "barbell bench p"])
      expect(names(query)).toContain("Barbell Bench Press");
    expect(names("OHP")[0]).toBe("Overhead Press");
    expect(names("calves")).toHaveLength(5);
  });

  it("keeps a filtered match apart from an unknown name", () => {
    const found = search(home, "incline dumbbell press");
    expect(found.lifts).toEqual([]);
    expect(found.blocked[0]).toMatchObject({
      reason: "Needs an incline bench",
      avoided: false,
    });
    expect(search(gym, "belt squat")).toEqual({ lifts: [], blocked: [] });
    expect(search(gym, "  ")).toEqual({ lifts: [], blocked: [] });
  });

  it("names the avoid list before the equipment", () => {
    const avoiding = { ...home, excluded: ["incline-dumbbell-press"] };
    expect(search(avoiding, "incline dumbbell press").blocked[0]).toMatchObject(
      { reason: "On your avoid list", avoided: true },
    );
  });

  it("gives a reason for exactly the lifts that are not offered", () => {
    for (const profile of [gym, home])
      for (const { id } of exercises)
        expect(blocked(profile, id) === null).toBe(available(profile, id));
    expect(blocked(home, "back-squat")).toBe("Needs a barbell and a rack");
  });
});

describe("words", () => {
  it("keeps a typed name readable", () => {
    expect(labelOf("  belt   squat ")).toBe("Belt squat");
    expect(sameLabel("Belt-Squat", "belt squat")).toBe(true);
  });

  it("names the gym", () => {
    expect(gymName(gym)).toBe("Full gym");
    expect(gymName(home)).toBe("Dumbbells, bodyweight");
    expect(gymName({ ...gym, accessories: [] })).toBe("Partial gym");
    const none = gymName({ ...gym, equipment: [] });
    expect(none).toBe("No equipment selected");
    // It has the same line as the others, so it is no longer than they get.
    expect(none.length).toBeLessThanOrEqual(gymName(home).length);
  });
});
