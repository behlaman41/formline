import {
  exercise,
  muscles,
  type Muscle,
  type Plan,
  type Profile,
} from "../model";
import { dayMinutes, generatePlan } from "../planner";
import { defaultVolume } from "../planning/levels";
import { volumeCacheKey } from "./volume";

export interface VolumeCost {
  changes: { muscle: Muscle; delta: number }[];
  sets: number;
  minutes: number;
}

const CACHE_LIMIT = 12;
const costCache = new Map<string, VolumeCost>();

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

export function volumeCostCacheKey(profile: Profile): string {
  const { keepOtherVolume: _, ...base } = profile;
  const level = base.volume ?? defaultVolume(base.experience);
  return `${level}:${volumeCacheKey(base)}`;
}

export function peekVolumeCost(profile: Profile): VolumeCost | undefined {
  return costCache.get(volumeCostCacheKey(profile));
}

export function storeVolumeCost(
  profile: Profile,
  value: VolumeCost,
): VolumeCost {
  const key = volumeCostCacheKey(profile);
  costCache.delete(key);
  costCache.set(key, value);
  if (costCache.size > CACHE_LIMIT) {
    const oldest = costCache.keys().next().value;
    if (oldest !== undefined) costCache.delete(oldest);
  }
  return value;
}

export function clearVolumeCostCache(): void {
  costCache.clear();
}

/** What full volume would really cost, from the two plans it chooses between. */
export function volumeCost(profile: Profile): VolumeCost {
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
