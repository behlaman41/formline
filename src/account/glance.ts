import type { Plan, State } from "../model";
import { readDocument } from "../sync/document";
import type { Remote } from "../sync/link";

/** What tells one log from another without opening it. */
export interface Glance {
  workouts: number;
  /** When the last one was: the day it was started. */
  last: number | null;
  active: boolean;
  plan: Plan;
}

export function glance(log: State | null): Glance | null {
  if (!log) return null;
  const last = log.history.at(-1);
  return {
    workouts: log.history.length,
    last: last ? last.startedAt : null,
    active: !!log.active,
    plan: log.plan,
  };
}

let known: { key: string; state: State | null } | null = null;

/**
 * The account's log, or null if it can't be read here. Reading a
 * long log takes longer than a frame, so it is done once for a revision, which
 * never changes, and before the sheet that shows it opens.
 */
export function stateAt({ storeId, revision, data }: Remote): State | null {
  const key = `${storeId} ${revision}`;
  if (known?.key !== key) known = { key, state: readDocument(data) };
  return known.state;
}
