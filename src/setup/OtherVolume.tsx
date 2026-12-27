import { useMemo } from "react";
import {
  exercise,
  muscles,
  type Muscle,
  type Plan,
  type Profile,
} from "../model";
import { dayMinutes, generatePlan } from "../planner";
import { muscleNames } from "./edit";

const totals = (plan: Plan) => {
  const sets: Partial<Record<Muscle, number>> = {};
  for (const s of plan.days.flatMap((d) => d.slots)) {
    const m = exercise(s.exerciseId).muscleGroup;
    sets[m] = (sets[m] ?? 0) + s.sets;
  }
  return {
    sets,
    minutes: plan.days.reduce((n, d) => n + dayMinutes(d), 0),
  };
};
const signed = (n: number) => (n > 0 ? `+${n}` : n ? `−${-n}` : "0");

/** What full volume would really cost, from the two plans it chooses between. */
export function volumeCost(profile: Profile) {
  const { keepOtherVolume: _, ...base } = profile;
  const lean = totals(generatePlan(base));
  const full = totals(generatePlan({ ...base, keepOtherVolume: true }));
  const changes = muscles
    .map((m) => ({
      muscle: m,
      delta: (full.sets[m] ?? 0) - (lean.sets[m] ?? 0),
    }))
    .filter((c) => c.delta);
  return {
    changes,
    sets: changes.reduce((n, c) => n + c.delta, 0),
    minutes: full.minutes - lean.minutes,
  };
}

export default function OtherVolume({
  profile,
  onChange,
}: {
  profile: Profile;
  onChange: (on: boolean) => void;
}) {
  const cost = useMemo(() => {
    try {
      return volumeCost(profile);
    } catch {
      return null;
    }
  }, [profile]);
  return (
    <div className="fs-surface">
      <label className="fs-switch-row">
        <span>
          <b>Keep other muscles at full volume</b>
          <small>
            Off by default. Your focus plan gives other growing muscles fewer
            sets to make room.
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={!!profile.keepOtherVolume}
          onChange={(e) => onChange(e.target.checked)}
        />
        <i aria-hidden="true" />
      </label>
      <p className="fs-cost" aria-live="polite">
        {!cost ? (
          "The cost can’t be estimated with these choices."
        ) : cost.changes.length ? (
          <>
            <b>
              Full volume: {signed(cost.sets)}{" "}
              {Math.abs(cost.sets) === 1 ? "set" : "sets"} and about{" "}
              {signed(cost.minutes)} min a week
            </b>
            {cost.changes
              .map((c) => `${muscleNames[c.muscle]} ${signed(c.delta)}`)
              .join(", ")}
          </>
        ) : (
          "Full volume adds nothing with your current time and equipment."
        )}
      </p>
    </div>
  );
}
