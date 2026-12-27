import { defaultProfile, generatePlan } from "./planner";
import { points, sentences } from "./notes";

describe("explanations", () => {
  it("splits on sentences without changing a word", () => {
    const plans = [2, 3, 4, 5, 6].flatMap((days) =>
      (["focused", "flexible"] as const).map((splitStyle) =>
        generatePlan({ ...defaultProfile(), days, splitStyle, minutes: 45 }),
      ),
    );
    const texts = plans.flatMap((p) => [...p.reasons, ...p.warnings]);
    expect(texts.length).toBeGreaterThan(20);
    for (const text of texts) {
      expect(sentences(text).join(" ")).toBe(text);
      expect(points(text).join(" ")).toBe(text);
    }
  });

  it("gives each step of a long reason its own point", () => {
    expect(
      points(
        "You reported discomfort last time. Treat 52.5 kg and the rep count as limits, not goals. Skip or swap this exercise if needed. Stop if discomfort returns.",
      ),
    ).toEqual([
      "You reported discomfort last time.",
      "Treat 52.5 kg and the rep count as limits, not goals.",
      "Skip or swap this exercise if needed.",
      "Stop if discomfort returns.",
    ]);
  });

  it("keeps a fragment beside what it refers to", () => {
    expect(
      points("Lighter week. 50 kg is the most you have lifted. Adjust it."),
    ).toEqual(["Lighter week. 50 kg is the most you have lifted. Adjust it."]);
    expect(points("First time here.")).toEqual(["First time here."]);
    expect(points("")).toEqual([]);
  });

  it("does not break a name at its abbreviation", () => {
    expect(sentences("Dr. Arms takes about 70 min. Move an exercise.")).toEqual(
      ["Dr. Arms takes about 70 min.", "Move an exercise."],
    );
  });
});
