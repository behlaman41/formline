export type SetupStop =
  { kind: "goals"; step: number; section?: "volume" } | { kind: "review" };

/** The question before the first step of a first plan: how to get one. */
export const START = -1;

export interface SetupTrail {
  stops: SetupStop[];
  cursor: number;
}

export function sameStop(a: SetupStop, b: SetupStop): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "review") return true;
  return (
    a.step ===
      (b as { kind: "goals"; step: number; section?: "volume" }).step &&
    a.section ===
      (b as { kind: "goals"; step: number; section?: "volume" }).section
  );
}

export function initTrail(
  startInReview: boolean,
  startStep: number,
): SetupTrail {
  return startInReview
    ? { stops: [{ kind: "review" }], cursor: 0 }
    : { stops: [{ kind: "goals", step: startStep }], cursor: 0 };
}

export function currentStop(trail: SetupTrail): SetupStop {
  return trail.stops[trail.cursor];
}

export function pushStop(trail: SetupTrail, next: SetupStop): SetupTrail {
  if (sameStop(currentStop(trail), next)) return trail;
  return {
    stops: [...trail.stops.slice(0, trail.cursor + 1), next],
    cursor: trail.cursor + 1,
  };
}

/**
 * Moves between Goals steps. Stepping back to the immediately preceding stop
 * moves the cursor back (preserving the forward trail for browser Forward)
 * instead of pushing a duplicate stop.
 */
export function stepTrail(
  trail: SetupTrail,
  step: number,
  section?: "volume",
): SetupTrail {
  const target: SetupStop = section
    ? { kind: "goals", step, section }
    : { kind: "goals", step };
  if (sameStop(currentStop(trail), target)) return trail;
  if (trail.cursor > 0) {
    const prev = trail.stops[trail.cursor - 1];
    if (
      prev.kind === "goals" &&
      prev.step === step &&
      (section === undefined || prev.section === section)
    ) {
      return { stops: trail.stops, cursor: trail.cursor - 1 };
    }
  }
  return pushStop(trail, target);
}

/**
 * Moves to Review. When an earlier Review stop is already on the trail (for
 * example after "Edit time" from Review), unwinds back to it instead of
 * stacking a second Review above it.
 */
export function reviewTrail(
  trail: SetupTrail,
  clearForward = false,
): SetupTrail {
  if (currentStop(trail).kind === "review") {
    return clearForward ? dropForward(trail) : trail;
  }
  for (let i = trail.cursor - 1; i >= 0; i--) {
    if (trail.stops[i].kind === "review") {
      return clearForward
        ? { stops: trail.stops.slice(0, i + 1), cursor: i }
        : { stops: trail.stops, cursor: i };
    }
  }
  return pushStop(trail, { kind: "review" });
}

export function backTrail(
  trail: SetupTrail,
  targetCursor?: number,
): SetupTrail {
  if (trail.cursor <= 0) return trail;
  const next =
    targetCursor === undefined
      ? trail.cursor - 1
      : Math.max(0, Math.min(trail.cursor - 1, targetCursor));
  return { stops: trail.stops, cursor: next };
}

export function forwardTrail(trail: SetupTrail, delta = 1): SetupTrail | null {
  if (delta <= 0) return null;
  const next = trail.cursor + delta;
  if (next >= trail.stops.length) return null;
  return { stops: trail.stops, cursor: next };
}

export function dropForward(trail: SetupTrail): SetupTrail {
  if (trail.cursor >= trail.stops.length - 1) return trail;
  return {
    stops: trail.stops.slice(0, trail.cursor + 1),
    cursor: trail.cursor,
  };
}
