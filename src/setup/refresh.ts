import type { Plan } from "../model";
import { planWarnings } from "../planning/explain";
import { EDITED_REASON, same } from "./edit";

/** Keeps the saved warnings and reasons in step with an edited plan. */
export function refresh(before: Plan, next: Plan): Plan {
  const reworked =
    !same(before.days, next.days) ||
    !same(before.profile.schedule, next.profile.schedule) ||
    before.profile.minutes !== next.profile.minutes;
  return {
    ...next,
    warnings: planWarnings(next),
    reasons:
      reworked && !next.reasons.includes(EDITED_REASON)
        ? [...next.reasons, EDITED_REASON]
        : next.reasons,
  };
}
