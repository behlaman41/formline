import { describe, expect, it } from "vitest";
import type { LoggedSet, Session, Target } from "../model";
import { guide, offerParts, setsText } from "./lineup";

const target = (more: Partial<Target>): Target => ({
  kg: 60,
  reps: 6,
  rir: 2,
  sets: 4,
  reason: "",
  ...more,
});

describe("guide", () => {
  it("says how to choose a first weight once", () => {
    expect(
      guide(
        target({
          kg: null,
          reason:
            "First time here. Choose a weight you can lift for about 6 reps with 2 left. Two complete sessions set your baseline.",
        }),
      ),
    ).toEqual({
      lead: "Choose a weight you can control. Stop with 2 in reserve.",
      why: "Two complete sessions set your baseline.",
    });
  });

  it("keeps the easier variation for a first bodyweight exercise", () => {
    expect(
      guide(
        target({
          kg: 0,
          reason:
            "First time here. Start with bodyweight and stop with about 2 reps in reserve. Use an easier variation if 6 reps is too many.",
        }),
      ),
    ).toEqual({
      lead: "Start with bodyweight. Stop with 2 in reserve.",
      why: "Use an easier variation if 6 reps is too many.",
    });
  });

  it("states the condition for an extra rep once", () => {
    const evidence =
      "You completed 6 reps at 60 kg at the intended effort twice.";
    expect(
      guide(
        target({
          tryExtra: true,
          reason: `${evidence} Try 7 on the first set if you can still keep 2 in reserve. 6 is fine.`,
        }),
      ),
    ).toEqual({
      lead: "Stop with 2 in reserve, even if you try 7 on set 1.",
      why: evidence,
    });
    expect(
      guide(target({ tryExtra: true, rir: 1, reason: evidence })).lead,
    ).toMatch(/^Stop with 1 in reserve, even if you try 7/);
    expect(
      guide(target({ tryExtra: true, rir: 0, reason: evidence })).lead,
    ).toMatch(/On set\s1, try 7 if you can\.$/);
  });

  it("drops the extra rep once the first set is behind", () => {
    const evidence =
      "You completed 6 reps at 60 kg at the intended effort twice.";
    const reason = `${evidence} Try 7 on the first set if you can still keep 2 in reserve. 6 is fine.`;
    expect(guide(target({ tryExtra: true, reason }), true)).toEqual({
      lead: "Stop with 2 in reserve.",
      why: evidence,
    });
  });

  it("leaves every other reason as the engine wrote it", () => {
    const reason =
      "You reported discomfort last time. Treat 60 kg and the rep count as limits, not goals.";
    expect(guide(target({ reason })).why).toBe(reason);
  });
});

describe("offerParts", () => {
  it("leads with the change and keeps the evidence and its cost", () => {
    expect(
      offerParts(
        "Chest stayed sore twice in a row and the workload felt hard. Barbell Bench Press on Upper could go from 4 to 3 sets. It also takes some work off your triceps and front delts.",
      ),
    ).toEqual({
      change: "Barbell Bench Press on Upper: 4 to 3 sets",
      from: 4,
      why: "Chest stayed sore twice in a row and the workload felt hard. It also eases your triceps and front delts.",
    });
    const more = offerParts(
      "You finished all planned chest work, found it easy and recovered early. Cable Fly on Push could go from 3 to 4 sets, about 52 minutes of your 60 for the day. It also adds work for your front delts. This overlaps with the triceps offer, so accepting one changes or withdraws the other until you train the new plan.",
    )!;
    expect(more.change).toBe("Cable Fly on Push: 3 to 4 sets");
    expect(more.why).toContain("The day becomes about 52 minutes of your 60.");
    expect(more.why).toContain("It also adds work for your front delts.");
    expect(more.why).toContain("This overlaps with the triceps offer");
  });

  it("shows wording it does not know in full", () => {
    expect(offerParts("Something new.")).toBeNull();
  });
});

describe("setsText", () => {
  const text = (sets: (LoggedSet | "skip" | null)[]) => {
    const slot = {
      id: "a",
      exerciseId: "barbell-bench-press",
      sets: sets.length,
    };
    const session = {
      entries: [{ slot, target: target({}), sets }],
    } as unknown as Session;
    const logged = sets.filter((s): s is LoggedSet => !!s && s !== "skip");
    return setsText(
      { session, sets: logged, top: logged[0], work: 0 },
      "barbell-bench-press",
    );
  };
  const set = (more: Partial<LoggedSet> = {}): LoggedSet => ({
    kg: 60,
    reps: 6,
    rir: 2,
    ...more,
  });

  it("groups identical sets", () => {
    expect(text([set(), set(), set(), set()])).toBe("4 sets of 60 kg × 6");
    expect(text([set()])).toBe("60 kg × 6");
  });

  it("keeps unequal, missed, partial, stopped and harder sets apart", () => {
    expect(text([set(), set(), set({ reps: 5 })])).toBe(
      "2 sets of 60 kg × 6, 60 kg × 5",
    );
    expect(text([set(), set(), "skip"])).toBe("2 sets of 60 kg × 6, 1 skipped");
    expect(text([set(), set({ partial: true })])).toBe(
      "60 kg × 6, 60 kg × 6 (partial)",
    );
    expect(text([set(), set({ stop: "discomfort" })])).toBe(
      "60 kg × 6, 60 kg × 6 (stopped for discomfort)",
    );
    expect(text([set(), set({ rir: 0 })])).toBe(
      "60 kg × 6 (2 left), 60 kg × 6 (0 left)",
    );
  });
});
