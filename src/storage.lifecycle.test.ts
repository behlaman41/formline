import { equipment, exercise, muscles } from "./model";
import type { LoggedSet, Muscle, Priority, Profile, State } from "./model";
import { defaultProfile, generatePlan } from "./planner";
import { volumeOffers } from "./progression";
import {
  decide,
  finish,
  fresh,
  nextBlock,
  revise,
  scheduleDeload,
  start,
} from "./session";
import { exportData, importData } from "./storage";

/** Small seeded generator, so a failure can be replayed. */
function random(seed: number) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

// Whatever the app can legitimately produce must survive saving and restoring.
it.each(Array.from({ length: 30 }, (_, i) => i + 1))(
  "accepts every state of a simulated user (seed %i)",
  (seed) => {
    const next = random(seed);
    const pick = <T>(items: readonly T[]): T =>
      items[Math.floor(next() * items.length)];
    const profile: Profile = {
      ...defaultProfile(),
      goal: pick(["balanced", "specialize", "maintain"]),
      experience: pick(["beginner", "intermediate", "advanced"]),
      cutting: next() < 0.3,
      days: 2 + Math.floor(next() * 5),
      minutes: pick([20, 45, 60, 90]),
      equipment: [...equipment],
      priorities: Object.fromEntries(
        muscles.map((muscle) => [
          muscle,
          pick(["emphasize", "grow", "maintain", "off"]),
        ]),
      ) as Record<Muscle, Priority>,
      buildingPasses: 1 + Math.floor(next() * 4),
    };
    profile.priorities.chest = "grow";
    let now = 1_800_000_000_000;
    let state: State;
    const keep = (value: State) => {
      expect(importData(exportData(value))).toEqual(
        JSON.parse(JSON.stringify(value)),
      );
      state = value;
    };
    keep(fresh(generatePlan(profile), now));

    for (let workout = 0; workout < 40; workout++) {
      if (state!.blockComplete) keep(nextBlock(state!, (now += 1000)));
      keep(start(state!, (now += 86_400_000)));
      const active = structuredClone(state!.active!);
      for (const entry of active.entries) {
        const { muscleGroup } = exercise(entry.slot.exerciseId);
        if (next() < 0.2) entry.sets.push(null);
        entry.sets = entry.sets.map((set): LoggedSet | "skip" | null =>
          next() < 0.1
            ? pick([null, "skip"])
            : {
                kg: pick([0, 22.5, 60]),
                reps: 1 + Math.floor(next() * 20),
                rir: pick([null, 0, 2, 4]),
              },
        );
        active.recovery[muscleGroup] = pick(["early", "ready", "sore"]);
        active.feedback[muscleGroup] = {
          workload: pick(["easy", "right", "hard"]),
        };
      }
      keep({ ...state!, active });
      if (next() < 0.1)
        keep(scheduleDeload(state!, pick(["next", "later", "skip"])));
      // Occasionally the device clock is wrong.
      keep(finish(state!, now + pick([3_600_000, -5_000_000])));
      for (const offer of volumeOffers(state!))
        keep(decide(state!, offer, next() < 0.7));
      if (next() < 0.2)
        keep(scheduleDeload(state!, pick(["next", "later", "skip"])));
      if (next() < 0.25) {
        const plan = structuredClone(state!.plan);
        const at = Math.floor(next() * plan.days.length);
        if (plan.days.length > 1 && next() < 0.5) plan.days.splice(at, 1);
        else
          plan.days.splice(at, 0, {
            id: `extra-${workout}`,
            name: "Extra",
            slots: [
              { id: `extra-${workout}-1`, exerciseId: "cable-fly", sets: 2 },
            ],
          });
        keep(revise(state!, plan));
      }
      if (next() < 0.03)
        keep(fresh(generatePlan(profile), (now += 1000), state!));
    }
  },
);
