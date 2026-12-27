import type { Session } from "../model";
import type { Draft } from "./logic";

/**
 * Typed but unlogged entries, kept for this tab only. They live outside the
 * session, so they never count as logged work or reach a backup. One slot is
 * enough: only the open workout has entries in progress.
 */
const KEY = "formline-workout-draft";

export type Drafts = Record<string, Draft>;

/** Any difference in the workout means the entries belong to something else. */
const stamp = (session: Session): string =>
  JSON.stringify([session.id, session.startedAt, session.entries]);

/** Edits to a logged set are not kept, so the log is never misleading. */
function pending(session: Session, drafts: Drafts): Drafts {
  const open = new Set(
    session.entries.flatMap(({ slot, sets }) =>
      sets.flatMap((set, i) => (set === null ? [`${slot.id}:${i}`] : [])),
    ),
  );
  return Object.fromEntries(
    Object.entries(drafts).filter(([key]) => open.has(key)),
  );
}

function isDraft(value: unknown): value is Draft {
  if (typeof value !== "object" || value === null) return false;
  const { kg, reps, left, right, side, rir } = value as Record<string, unknown>;
  return (
    [kg, reps, left, right].every((text) => typeof text === "string") &&
    ["both", "one", "unequal"].includes(side as string) &&
    (rir === undefined || rir === null || typeof rir === "number")
  );
}

// Storage can be blocked or full. Entries then last only while on screen.
export function clearDrafts(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}

export function saveDrafts(session: Session, drafts: Drafts): void {
  const kept = pending(session, drafts);
  if (!Object.keys(kept).length) return clearDrafts();
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ stamp: stamp(session), drafts: kept }),
    );
  } catch {
    // An older copy must not come back in place of what was just typed.
    clearDrafts();
  }
}

export function loadDrafts(session: Session): Drafts {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    if (saved?.stamp !== stamp(session)) return {};
    const drafts = Object.entries(saved.drafts ?? {}).filter(
      (item): item is [string, Draft] => isDraft(item[1]),
    );
    return pending(session, Object.fromEntries(drafts));
  } catch {
    return {};
  }
}

/**
 * After a swap or its undo, entries typed for other exercises stay. A load typed
 * for one exercise must never appear on the one that takes its place.
 */
export function carryDrafts(before: Session | null, after: Session | null) {
  if (!before || before.id !== after?.id) return;
  const was = new Map(
    before.entries.map((e) => [e.slot.id, e.slot.exerciseId]),
  );
  const changed = after.entries
    .filter((e) => was.get(e.slot.id) !== e.slot.exerciseId)
    .map((e) => e.slot.id);
  if (!changed.length) return;
  saveDrafts(
    after,
    Object.fromEntries(
      Object.entries(loadDrafts(before)).filter(
        ([key]) => !changed.some((id) => key.startsWith(`${id}:`)),
      ),
    ),
  );
}
