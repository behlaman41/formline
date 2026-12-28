import { describe, expect, it } from "vitest";
import { exercises, type Exercise, type Profile } from "../model";
import { defaultProfile } from "../planning/dose";
import { cueOf } from "./descriptions";
import { search } from "./lifts";

const gym = defaultProfile();
const names = (query: string, profile = gym) =>
  search(profile, query).lifts.map((x) => x.name);
const NOTHING = { lifts: [], blocked: [] };

describe("cues", () => {
  it("say for every lift something short that no other lift says", () => {
    const cues = exercises.map((x) => cueOf(x.id));
    expect(new Set(cues).size).toBe(exercises.length);
    for (const cue of cues) {
      expect(cue).toMatch(/^[A-Z].*[^.]$/);
      // Two lines in a result at 320 px.
      expect(cue.length).toBeLessThanOrEqual(54);
    }
  });

  it.each(exercises.map((x): [string, Exercise] => [x.name, x]))(
    "lead back to %s",
    (_, x) => {
      const found = search(gym, cueOf(x.id));
      expect(found.described).toBe(true);
      expect(found.lifts[0]).toBe(x);
    },
  );
});

describe("a remembered movement", () => {
  it.each([
    ["face the pad and open my arms", "Reverse Pec Deck"],
    ["the one where I face the pad and open my arms", "Reverse Pec Deck"],
    ["The one where I'm facing the pad", "Reverse Pec Deck"],
    ["back against the pad and bring my arms together", "Pec Deck"],
    ["face away from the pad and close my arms", "Pec Deck"],
    ["kick one leg back with a cable", "Cable Glute Kickback"],
    ["pull a rope to my face", "Face Pull"],
    ["lie face down and curl my heels up", "Lying Leg Curl"],
    ["roll a wheel on my knees", "Ab Wheel Rollout"],
    ["squat with my back foot on a bench", "Bulgarian Split Squat"],
    ["hang and raise my legs", "Hanging Leg Raise"],
    ["lower a bar to my forehead", "EZ-Bar Skullcrusher"],
    ["curl with palms facing each other", "Hammer Curl"],
    ["curl with palms down", "Barbell Reverse Curl"],
    ["push a bar over my head", "Overhead Press"],
  ])("%s", (query, name) => {
    const found = search(gym, query);
    expect(found.described).toBe(true);
    expect(found.lifts.map((x) => x.name)).toEqual([name]);
  });

  it.each([
    [
      "open my arms",
      [
        "Reverse Pec Deck",
        "Bent-Over Dumbbell Reverse Fly",
        "Cable Reverse Fly",
      ],
    ],
    ["bring my arms together", ["Pec Deck", "Cable Fly"]],
    [
      "lower a dumbbell behind my head",
      ["Dumbbell Pullover", "Dumbbell Overhead Triceps Extension"],
    ],
  ])("offers each lift that %s can mean", (query, expected) => {
    expect(names(query).sort()).toEqual(expected.sort());
  });

  it("stays found while the last word is typed", () => {
    const whole = "face the pad and open my arms";
    for (let end = "face the pad".length; end <= whole.length; end++)
      expect(names(whole.slice(0, end)), whole.slice(0, end)).toEqual([
        "Reverse Pec Deck",
      ]);
  });

  it("needs whole words that tell a lift apart", () => {
    for (const query of ["pad", "the pad", "my arms", "bar down", "sit up"])
      expect(search(gym, query), query).toEqual(NOTHING);
    // One word that is not known, or a denial, and it is another lift.
    for (const query of [
      "face the pad and open my arms with a band",
      "don't face the pad and open my arms",
      "fac pa and ope arm",
    ])
      expect(search(gym, query), query).toEqual(NOTHING);
  });
});

describe("names", () => {
  it.each([
    "RDL",
    "DB bench",
    "face",
    "machine",
    "curl",
    "pec deck",
    "back",
    "push press",
  ])("always win over descriptions: %s", (query) => {
    const found = search(gym, query);
    expect(found.lifts.length).toBeGreaterThan(0);
    expect(found.described).toBeUndefined();
  });

  it("find every lift as before", () => {
    for (const { id, name } of exercises) {
      const found = search(gym, name);
      expect(found.lifts[0].id).toBe(id);
      expect(found.described).toBeUndefined();
    }
  });

  it.each([
    "belt squat",
    "belt sq",
    "smith machine squat",
    "sissy squat",
    "cable squat",
    "box squat",
    "nordic curl",
    "spider curl",
    "standing leg curl",
    "back extension",
    "hip abduction",
    "walking lunge",
    "step up",
    "chest supported row",
    "machine row",
    "one arm cable row",
    "standing cable row",
    "landmine press",
    "decline bench press",
    "one leg press",
    "single leg deadlift",
    "cable pull through",
    "rack pull",
    "trap bar deadlift",
    "good morning",
    "bench dip",
    "tricep kickback",
    "high pull",
    "toes to bar",
  ])("that are not in the library stay unknown: %s", (query) => {
    expect(search(gym, query)).toEqual(NOTHING);
  });
});

describe("a description of a lift that is not offered", () => {
  const query = "face the pad and open my arms";
  it("says what it needs", () => {
    const home: Profile = { ...gym, equipment: ["dumbbell", "bodyweight"] };
    expect(search(home, query)).toMatchObject({
      lifts: [],
      blocked: [
        {
          exercise: { name: "Reverse Pec Deck" },
          reason: "Needs machines",
          avoided: false,
        },
      ],
      described: true,
    });
    // What can be done is still offered, apart from what cannot.
    const some = search(home, "open my arms");
    expect(some.lifts.map((x) => x.id)).toEqual(["db-reverse-fly"]);
    expect(some.blocked.map((x) => x.exercise.id)).toEqual([
      "reverse-pec-deck",
      "cable-reverse-fly",
    ]);
  });

  it("says that it is on the avoid list", () => {
    const avoiding = { ...gym, excluded: ["reverse-pec-deck"] };
    expect(search(avoiding, query)).toMatchObject({
      lifts: [],
      blocked: [{ reason: "On your avoid list", avoided: true }],
    });
  });
});
