import type { Draft } from "./model";
import type { Observation } from "./observations";
import { review, type Finding, type FindingKind } from "./review";

/**
 * What Week says below the days and the review says as well, by how its ID
 * starts there. Everything else is a fact or an offer of its own: a repeat is
 * not one pair of it, and a muscle that is short is not a second day for it.
 */
const SAME: Partial<Record<FindingKind, string>> = {
  time: "time:",
  order: "order:",
  crowded: "day:",
  ceiling: "most:",
};

export function sameFact(look: Observation, finding: Finding): boolean {
  const start = SAME[finding.kind];
  return (
    !!start &&
    look.id.startsWith(start) &&
    look.dayIds[0] === finding.dayIds[0] &&
    look.muscle === finding.muscle
  );
}

/**
 * Keeping a fact as it is in one place keeps it in the other. `looks` is what
 * Week says about `next`, and `away` what it leaves out, which follows what the
 * review kept or let go since `before`. Returns what the review keeps, with what
 * was put away on Week since then.
 */
export function shareAnswers(
  before: Draft,
  next: Draft,
  looks: readonly Observation[],
  away: Set<string>,
): string[] | undefined {
  const had = new Set(before.dismissed);
  const put = looks.filter(({ id }) => away.has(id) && !had.has(id));
  if (next.kept === before.kept && !put.length) return next.kept;
  const { findings, kept } = review(next);
  const was = new Set(before.kept);
  const now = new Set(next.kept);
  for (const finding of [...findings, ...kept]) {
    const { id } = finding;
    if (was.has(id) !== now.has(id)) {
      for (const look of looks)
        if (sameFact(look, finding))
          if (now.has(id)) away.add(look.id);
          else away.delete(look.id);
    } else if (put.some((look) => sameFact(look, finding))) now.add(id);
  }
  return now.size > (next.kept?.length ?? 0) ? [...now] : next.kept;
}
