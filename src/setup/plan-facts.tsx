import { useEffect, useState } from "react";
import { dayLimit, type Day, type Plan } from "../model";
import { More, Notes } from "../notes";
import { dayMinutes } from "../planning/dose";
import { currentSchedule } from "../planning/explain";
import { EDITED_REASON } from "./edit";
import { weekdays } from "./schedule";
import { requestPlanWarnings } from "./worker-client";
import "./plan-facts.css";

/* What the Plan tab and the plan editor both say about a plan. One place, so
   the same plan reads the same in both. Nothing here is saved. */

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const minutesOf = (day: Day) =>
  day.slots.length ? Math.round(dayMinutes(day)) : 0;

/** "4 days · 60 min limit", or the range when days differ. */
export function timeFacts(plan: Plan): string {
  const limits = plan.days.map((day) => dayLimit(plan, day));
  const low = Math.min(...limits);
  const high = Math.max(...limits);
  return `${plural(plan.days.length, "day")} · ${low === high ? low : `${low}–${high}`} min limit`;
}

/** The weekday someone chose, or only the place in the order. */
export const placeOf = (plan: Plan, index: number, long = false): string => {
  const at = plan.profile.schedule?.[index];
  return at ? weekdays[at.weekday][long ? 2 : 1] : `Day ${index + 1}`;
};

/** What is left of the limit. Only going over asks for attention. */
export const spareText = (minutes: number, limit: number): string =>
  minutes > limit
    ? `${minutes - limit} min over`
    : minutes === limit
      ? "At limit"
      : `${limit - minutes} min left`;

/** The estimate for one day. A limit is named when it is this day's own. */
export function DayTime({ plan, day }: { plan: Plan; day: Day }) {
  const minutes = minutesOf(day);
  const limit = dayLimit(plan, day);
  const own = plan.days.some((other) => dayLimit(plan, other) !== limit);
  return (
    <span className="pf-time">
      <span className="pf-minutes">
        {minutes} <span>min</span>
      </span>
      <small className={minutes > limit ? "is-over" : undefined}>
        {own && minutes < limit ? (
          `of ${limit} min`
        ) : (
          <>
            {spareText(minutes, limit)}
            <span className="pf-sr"> of {limit} min</span>
          </>
        )}
      </small>
    </span>
  );
}

const known = new WeakMap<Plan, string[]>();
/** Long enough for the screen to have arrived. */
const SETTLED = 300;

/**
 * planWarnings(plan) as it stands now. Working it out solves the whole week
 * again, which is far too much for the tap that opens a screen, so a worker
 * does it. Until then these are the notes from the last change to the plan.
 */
export function usePlanWarnings(plan: Plan): string[] {
  const [, show] = useState(0);
  useEffect(() => {
    if (known.has(plan)) return;
    let current = true;
    const timer = setTimeout(() => {
      requestPlanWarnings(plan).then(
        (warnings) => {
          known.set(plan, warnings);
          if (current && warnings.join("\n") !== plan.warnings.join("\n"))
            show((n) => n + 1);
        },
        () => {},
      );
    }, SETTLED);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [plan]);
  return known.get(plan) ?? plan.warnings;
}

/** Work that a coming tap will need, done while nobody is waiting. */
export function whenIdle(work: () => void): () => void {
  let idle: number | undefined;
  const timer = setTimeout(() => {
    if (typeof requestIdleCallback === "function")
      idle = requestIdleCallback(work);
    else work();
  }, 500);
  return () => {
    clearTimeout(timer);
    if (idle !== undefined) cancelIdleCallback(idle);
  };
}

/** How the plan came to be, or what it is now that someone changed it. */
export function Reasons({ plan, edited }: { plan: Plan; edited: boolean }) {
  const original = plan.reasons.filter((reason) => reason !== EDITED_REASON);
  return (
    <>
      <Notes items={edited ? currentSchedule(plan) : plan.reasons} />
      {edited && original.length > 0 && (
        <More title="Original suggestion before your edits">
          <Notes items={original} />
        </More>
      )}
    </>
  );
}
