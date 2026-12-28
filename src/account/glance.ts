import { at } from "../app/data";
import type { State } from "../model";
import { readDocument } from "../sync/document";
import type { Remote } from "../sync/link";

/** What tells one log from another without opening it. */
export interface Glance {
  workouts: number;
  /** When the last one was. */
  last: number | null;
  active: boolean;
}

export function glance(log: State | null): Glance | null {
  if (!log) return null;
  const last = log.history.at(-1);
  return {
    workouts: log.history.length,
    last: last ? at(last) : null,
    active: !!log.active,
  };
}

let known: { key: string; found: Glance | null } | null = null;

/**
 * The same for the account's log, or null if it can't be read here. Reading a
 * long log takes longer than a frame, so it is done once for a revision, which
 * never changes, and before the sheet that shows it opens.
 */
export function glanceAt({ storeId, revision, data }: Remote): Glance | null {
  const key = `${storeId} ${revision}`;
  if (known?.key !== key) known = { key, found: glance(readDocument(data)) };
  return known.found;
}
