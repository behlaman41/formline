import type { Draft } from "./model";
import { shareAnswers } from "./same-fact";
import { stillAway } from "./week-facts";
import { reviewWeek } from "./week-observations";

/**
 * What was put away on Week, for as long as Week is open. It also knows what no
 * longer applies, for when an Undo brings it back, which the draft does not.
 * Another window can put something away as well, or let it be said again.
 */
export function createAway() {
  const ids = new Set<string>();
  let last: Draft | undefined;

  /** Takes in the draft as it is now, whoever wrote it. */
  const read = (draft: Draft) => {
    if (draft === last) return;
    const now = new Set(draft.dismissed);
    const gone = (last?.dismissed ?? []).filter((id) => !now.has(id));
    last = draft;
    if (gone.length) {
      // What does not apply just now is left out of a draft without being let
      // go. Only what is there to see, and not put away, was.
      const said = new Set(reviewWeek(draft).map(({ id }) => id));
      for (const id of gone) if (said.has(id)) ids.delete(id);
    }
    for (const id of now) ids.add(id);
  };

  return {
    read,
    has: (id: string) => ids.has(id),
    add: (id: string) => void ids.add(id),
    /** `next` with every answer in it, those given in the review too. */
    write: (before: Draft, next: Draft): Draft => {
      const looks = reviewWeek(next);
      // First, because this can change what is away.
      const kept = shareAnswers(before, next, looks, ids);
      const left: Draft = {
        ...next,
        dismissed: ids.size ? stillAway(next.plan, looks, ids) : undefined,
        kept,
      };
      read(left);
      return left;
    },
  };
}
