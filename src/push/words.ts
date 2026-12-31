import { loadText } from "../app/data";
import { scheduledDay } from "../app/Screen";
import { exercise, type Session, type State } from "../model";
import { dayMinutes } from "../planning/dose";
import { draftFor, nextOpenEntry, parseKg } from "../workout/logic";

/* What notifications say, and when reminders come. No browser here. */

export interface Item {
  /** ISO time. */
  when: string;
  title: string;
  body: string;
  /** The screen that a tap leads to. */
  open: string;
}

/** The server takes no more. */
const MAX_TITLE = 80;
const MAX_BODY = 160;
const cut = (text: string, max: number) => {
  const line = text.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
};

/** "Bench press · 60 kg × 8", for the set that the rest was for. */
export function nextSet(session: Session): string | null {
  const { entries } = session;
  const shown = Math.min(session.index, entries.length - 1);
  if (shown < 0) return null;
  const at = entries[shown].sets.includes(null)
    ? shown
    : nextOpenEntry(session, shown);
  if (at === null) return null;
  const entry = entries[at];
  const { name, isUnilateral } = exercise(entry.slot.exerciseId);
  const draft = draftFor(entry, entry.sets.indexOf(null));
  const kg = parseKg(draft.kg);
  const reps = `${draft.reps}${isUnilateral ? " each side" : ""}`;
  return `${name} · ${
    kg === null
      ? `${draft.reps} reps${isUnilateral ? " each side" : ""}`
      : `${loadText(kg, entry.slot.exerciseId)} × ${reps}`
  }`;
}

export function restItem(session: Session): Item | null {
  const next = nextSet(session);
  return session.restUntil === null || next === null
    ? null
    : {
        when: new Date(session.restUntil).toISOString(),
        title: "Rest over",
        body: cut(next, MAX_BODY),
        open: "#/workout",
      };
}

/**
 * After this many without the app being opened, they stop until it is. Who
 * ignores three in a row does not need a fourth.
 */
const UNANSWERED = 3;

/** The weekdays that were chosen, Monday = 0, or null if none were. */
export function weekdays({ plan }: State): number[] | null {
  const days = [
    ...new Set(plan.profile.schedule?.map(({ weekday }) => weekday)),
  ].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
  return days.length ? days.sort((a, b) => a - b) : null;
}

/** Without weekdays: how many days apart the plan's workouts are. */
export const spacing = ({ plan }: State) =>
  Math.max(1, Math.round(7 / plan.days.length));

/** Whole calendar days, in local time. */
const dayNumber = (ms: number) => {
  const date = new Date(ms);
  return (
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  );
};

/**
 * The next reminders, at `minute` of the day where the person is. Each names
 * the workout that is next now: if one is ignored, the same one still is.
 *
 * With weekdays, they come on those. Without, nobody knows which days are
 * training days, so they count from the last workout, or from the start of the
 * plan. Counting from today instead would remind someone daily who only looks
 * at the app.
 */
export function reminders(state: State, minute: number, now: number): Item[] {
  const day = state.plan.days.find(({ id }) => id === state.nextDayId);
  if (state.blockComplete || !day) return [];
  const last = state.history.at(-1);
  // One that was finished after midnight still counts for the day before.
  const trained = last ? last.startedAt : null;
  const today = dayNumber(now);
  const busy =
    !!state.active || (trained !== null && dayNumber(trained) >= today);
  const chosen = weekdays(state);
  const gap = spacing(state);
  const [, started] = /^block-(\d+)/.exec(state.blockId) ?? [];
  const from = dayNumber(trained ?? (Number(started) || now));

  const title = cut(day.name, MAX_TITLE - 10);
  const minutes = Math.round(dayMinutes(scheduledDay(state, day)));
  const items: Item[] = [];
  const date = new Date(now);
  for (let n = 0; n < 60 && items.length < UNANSWERED; n++) {
    const when = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate() + n,
      Math.floor(minute / 60),
      minute % 60,
    );
    if (when.getTime() <= now || (n === 0 && busy)) continue;
    if (
      chosen
        ? !chosen.includes((when.getDay() + 6) % 7)
        : (today + n - from) % gap !== 0
    )
      continue;
    items.push({
      when: when.toISOString(),
      title: `${title} · ${minutes} min`,
      body: "Next in your plan",
      open: "#/today",
    });
  }
  return items;
}
