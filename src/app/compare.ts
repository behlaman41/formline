import { exercise } from "../model";
import type { Day, Entry, Plan, Session, State } from "../model";
import { sameJson } from "../sync/document";
import { dateText, isLogged, isSkipped, plural, setText } from "./data";

/*
 * What one log has that another does not, in few words. It is shown wherever
 * one of the two is about to take the place of the other, because two logs can
 * have as many workouts, of the same days, and still not be the same.
 */

export interface Comparison {
  /** Only in the first log, the most recent first. */
  one: string[];
  /** Only in the second. */
  other: string[];
  /** What is to be said about both, where the lines alone would not do. */
  note: string | null;
}
type Pair = [one: string, other: string];

/** More than this is counted, not listed. */
const WORKOUTS = 2;
const EXERCISES = 2;
const SETS = 3;

const some = (all: string[], most: number, what: string) =>
  all.length > most
    ? `${all.slice(0, most).join(", ")} and ${plural(all.length - most, `more ${what}`, `more ${what}s`)}`
    : all.join(", ");

/** "Balanced growth, 3 days: Upper, Lower, Arms". */
export const planText = ({ name, days }: Plan) =>
  `${name}, ${plural(days.length, "day")}: ${days.map((day) => day.name).join(", ")}`;

const loggedIn = ({ entries }: Session) =>
  entries.reduce((n, { sets }) => n + sets.filter(isLogged).length, 0);
const begun = ({ startedAt }: Session) =>
  `${dateText(startedAt)}, ${new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(startedAt)}`;
/** The day it was trained on is the day it was started. */
const titled = (session: Session) =>
  `${session.name}, ${session.finishedAt === null ? "in progress" : dateText(session.startedAt)}`;
const summed = (session: Session) =>
  `${titled(session)}: ${isSkipped(session) ? "no sets logged" : plural(loggedIn(session), "set")}`;

type Set = Entry["sets"][number] | undefined;
const shortSet = (set: Set, exerciseId: string) =>
  !set
    ? "not logged"
    : set === "skip"
      ? "skipped"
      : `${setText(set, exerciseId)}${set.partial ? ", partial" : ""}`;
/** With what is only worth a word if the rest is the same. */
const longSet = (set: Set, exerciseId: string) =>
  set && set !== "skip"
    ? `${shortSet(set, exerciseId)}, ${set.rir === null ? "effort not noted" : `${set.rir} in reserve`}`
    : shortSet(set, exerciseId);

function setsApart(one: Entry, other: Entry): Pair | null {
  const { exerciseId } = one.slot;
  const texts: Pair[] = [];
  for (let i = 0; i < Math.max(one.sets.length, other.sets.length); i++) {
    const [a, b] = [one.sets[i], other.sets[i]];
    if (sameJson(a ?? null, b ?? null)) continue;
    const short: Pair = [shortSet(a, exerciseId), shortSet(b, exerciseId)];
    const long: Pair = [longSet(a, exerciseId), longSet(b, exerciseId)];
    const pair = short[0] === short[1] ? long : short;
    if (pair[0] !== pair[1]) texts.push(pair);
  }
  if (!texts.length) return null;
  const { name } = exercise(exerciseId);
  const side = (at: 0 | 1) =>
    `${name} ${some(
      texts.map((pair) => pair[at]),
      SETS,
      "set",
    )}`;
  return [side(0), side(1)];
}

const nameOf = ({ slot }: Entry) => `${slot.id}/${slot.exerciseId}`;

/** The same workout of the plan, trained or noted differently in each. */
function workoutsApart(one: Session, other: Session): Pair | null {
  if (sameJson(one, other)) return null;
  const sides: [string[], string[]] = [[], []];
  const there = new Map(other.entries.map((entry) => [nameOf(entry), entry]));
  const alone = (entry: Entry) =>
    `${exercise(entry.slot.exerciseId).name} ${plural(entry.sets.filter(isLogged).length, "set")}`;
  for (const entry of one.entries) {
    const match = there.get(nameOf(entry));
    there.delete(nameOf(entry));
    if (!match) sides[0].push(alone(entry));
    else {
      const apart = setsApart(entry, match);
      if (apart) sides.forEach((side, i) => side.push(apart[i]));
    }
  }
  for (const entry of there.values()) sides[1].push(alone(entry));
  const said = sides.some((side) => side.length);
  if (!said && one.startedAt === other.startedAt) return null;
  const side = (at: 0 | 1): string => {
    const session = at ? other : one;
    if (!said) return `${session.name}, begun ${begun(session)}`;
    return sides[at].length
      ? `${titled(session)}: ${some(sides[at], EXERCISES, "exercise")}`
      : summed(session);
  };
  return [side(0), side(1)];
}

function plansApart(one: Plan, other: Plan): Pair | null {
  const full: Pair = [planText(one), planText(other)];
  if (full[0] !== full[1]) return [`Plan: ${full[0]}`, `Plan: ${full[1]}`];
  const match = (day: Day, at: number) =>
    other.days.find(({ id }) => id === day.id) ?? other.days[at];
  for (const [at, day] of one.days.entries()) {
    const list = ({ slots }: Day) =>
      slots.map((slot) => {
        const { name } = exercise(slot.exerciseId);
        return `${name} ${plural(slot.sets, "set")}`;
      });
    const [mine, theirs] = [list(day), list(match(day, at))];
    const only = (all: string[], others: string[]) =>
      some(
        all.filter((text) => !others.includes(text)),
        EXERCISES,
        "exercise",
      ) || `${plural(all.length, "exercise")}`;
    if (sameJson([...mine].sort(), [...theirs].sort())) continue;
    return [
      `Plan, ${day.name}: ${only(mine, theirs)}`,
      `Plan, ${day.name}: ${only(theirs, mine)}`,
    ];
  }
  return null;
}

const place = ({ pass, blockComplete, plan, nextDayId }: State) =>
  blockComplete
    ? "Block complete"
    : `Week ${pass}, ${plan.days.find(({ id }) => id === nextDayId)?.name ?? plan.days[0].name} next`;

export function compare(one: State, other: State): Comparison {
  const lines: [string[], string[]] = [[], []];
  const both = (pair: Pair) => lines.forEach((side, i) => side.push(pair[i]));

  // An ID names a place in the plan, which two devices can both have trained.
  const all = ({ history, active }: State) =>
    active ? [...history, active] : history;
  const there = new Map(all(other).map((session) => [session.id, session]));
  const apart: { at: number; pair: Pair }[] = [];
  const alone: [Session[], Session[]] = [[], []];
  for (const session of all(one)) {
    const match = there.get(session.id);
    there.delete(session.id);
    if (!match) alone[0].push(session);
    else {
      const pair = workoutsApart(session, match);
      if (pair) apart.push({ at: session.startedAt, pair });
    }
  }
  alone[1].push(...there.values());
  apart.sort((a, b) => b.at - a.at);
  for (const { pair } of apart.slice(0, WORKOUTS)) both(pair);
  const rest = Math.max(0, apart.length - WORKOUTS);
  alone.forEach((sessions, i) => {
    sessions.sort((a, b) => b.startedAt - a.startedAt);
    const room = Math.max(1, WORKOUTS - apart.length);
    lines[i].push(...sessions.slice(0, room).map(summed));
    const more = rest + Math.max(0, sessions.length - room);
    if (more) lines[i].push(`And ${plural(more, "more workout")}`);
  });

  const plans = plansApart(one.plan, other.plan);
  if (plans) both(plans);
  const places: Pair = [place(one), place(other)];
  if (!lines[0].length && !lines[1].length && places[0] !== places[1])
    both(places);

  const nothing = !lines[0].length && !lines[1].length;
  return {
    one: lines[0],
    other: lines[1],
    note: !nothing
      ? null
      : sameJson(one, other)
        ? "Both are the same."
        : "The workouts, sets and days are the same in both. Only details such as feedback, goals or the order of exercises differ.",
  };
}

const ALL_THERE = "Everything in it is in the other log too.";
/** One side's lines, also where only the other side has any. */
export const onlyIn = (lines: string[] = [], others: string[] = []) =>
  lines.length || !others.length ? lines : [ALL_THERE];
