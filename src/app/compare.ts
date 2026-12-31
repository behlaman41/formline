import { exercise } from "../model";
import type { Day, Entry, LoggedSet, Plan, Session, State } from "../model";
import { goalNames } from "../setup/edit";
import { sameJson } from "../sync/document";
import { dateText, daysBetween, isLogged, plural, setText } from "./data";

/*
 * What one log has that another does not. It is shown wherever one of the two
 * is about to take the place of the other.
 *
 * `differences` goes through all of both logs and names every difference, also
 * one that no line can say. `compare` puts the few that fit into words. So what
 * is said about the rest, or that there is none, never rests on what was shown.
 */

export interface Comparison {
  /** What the first log has, or has otherwise. Most recent first. */
  one: string[];
  other: string[];
  /** What is to be said about both, where the lines alone would not do. */
  note: string | null;
}
type Pair = [one: string, other: string];

interface Difference {
  kind: "workout" | "plan";
  /** In which of the two logs there is something of it. */
  in: [boolean, boolean];
  /** When, to show the most recent first. */
  at: number;
  /** Only called for what is shown. Null if no line can tell the two apart. */
  say: () => [string | null, string | null] | null;
}

/** More than this is counted, not listed. */
const WORKOUTS = 2;
const PLANS = 2;
const DETAILS = 2;
const SETS = 3;

const some = (all: string[], most: number, what: string) =>
  all.length > most
    ? `${all.slice(0, most).join(", ")} and ${plural(all.length - most, `more ${what}`, `more ${what}s`)}`
    : all.join(", ");

/** The first of these ways to say it in which the two are not the same. */
function told<T>(a: T, b: T, ways: ((value: T) => string)[]): Pair | null {
  for (const way of ways) {
    const pair: Pair = [way(a), way(b)];
    if (pair[0] !== pair[1]) return pair;
  }
  return null;
}

const two = (n: number, digits = 2) => String(n).padStart(digits, "0");
/** To the minute, the second or the millisecond. */
const clocks = [0, 1, 2].map((precision) => (ms: number) => {
  const date = new Date(ms);
  const seconds = `:${two(date.getSeconds())}`;
  const rest = `.${two(date.getMilliseconds(), 3)}`;
  return `${dateText(ms)}, ${two(date.getHours())}:${two(date.getMinutes())}${precision > 0 ? seconds : ""}${precision > 1 ? rest : ""}`;
});

// ---------------------------------------------------------------------------
// Workouts
// ---------------------------------------------------------------------------

/** The day it was trained on is the day it was started. */
const titled = (session: Session) =>
  `${session.name}, ${session.finishedAt === null ? "in progress" : dateText(session.startedAt)}`;

type Slot = Entry["sets"][number] | undefined;
const STOPS: Record<NonNullable<LoggedSet["stop"]>, string> = {
  effort: "target effort reached",
  failure: "couldn’t do another rep",
  interrupted: "interrupted",
  discomfort: "stopped for discomfort",
  unknown: "stopped early, reason unsure",
};
/** Everything there is to say about a set. */
export const setInWords = (set: Slot, exerciseId: string): string =>
  !set || set === "skip"
    ? set
      ? "skipped"
      : "not logged"
    : [
        setText(set, exerciseId),
        set.partial && "partial",
        set.rir !== null && `${set.rir} in reserve`,
        set.stop && STOPS[set.stop],
      ]
        .filter(Boolean)
        .join(", ");

/** A set in more and more words. The later ones only count if it is needed. */
const setWays = (exerciseId: string): ((set: Slot) => string)[] => {
  const word = (more: (set: LoggedSet) => string) => (set: Slot) =>
    !set
      ? "not logged"
      : set === "skip"
        ? "skipped"
        : `${setText(set, exerciseId)}${set.partial ? ", partial" : ""}${more(set)}`;
  return [
    word(() => ""),
    word(({ rir }) =>
      rir === null ? ", effort not noted" : `, ${rir} in reserve`,
    ),
    word(({ stop }) => `, ${stop ? STOPS[stop] : "no reason noted"}`),
    // Closer together than a weight is shown.
    word(({ kg, reps }) => `, exactly ${kg} kg and ${reps} reps`),
  ];
};

const exerciseOf = ({ slot }: Entry) => exercise(slot.exerciseId).name;

/** Null if the sets are the same or no words tell them apart. */
function setsApart(one: Entry, other: Entry): Pair | null {
  const ways = setWays(one.slot.exerciseId);
  const texts: Pair[] = [];
  for (let i = 0; i < Math.max(one.sets.length, other.sets.length); i++) {
    const pair = told(one.sets[i], other.sets[i], ways);
    if (pair) texts.push(pair);
  }
  if (!texts.length) return null;
  const side = (at: 0 | 1) =>
    `${exerciseOf(one)} ${some(
      texts.map((pair) => pair[at]),
      SETS,
      "set",
    )}`;
  const pair: Pair = [side(0), side(1)];
  return pair[0] === pair[1] ? null : pair;
}

/** Everything that can be told of two workouts that are not the same. */
function detailsApart(one: Session, other: Session) {
  const pairs: Pair[] = [];
  /** Something else is not the same, such as what was said about soreness. */
  let more = 0;
  const add = (pair: Pair | null) => (pair ? pairs.push(pair) : more++);
  const there = new Map(other.entries.map((entry) => [entry.slot.id, entry]));
  const alone = (entry: Entry) => {
    const sets = entry.sets.filter(isLogged).length;
    return `${exerciseOf(entry)} ${sets ? plural(sets, "set") : "without sets"}`;
  };
  let paired = true;
  for (const entry of one.entries) {
    const match = there.get(entry.slot.id);
    there.delete(entry.slot.id);
    if (!match) {
      paired = false;
      add([alone(entry), `no ${exerciseOf(entry)}`]);
    } else if (entry.slot.exerciseId !== match.slot.exerciseId)
      add(told(entry, match, [alone]));
    else if (!sameJson(entry.sets, match.sets)) add(setsApart(entry, match));
  }
  for (const entry of there.values()) {
    paired = false;
    add([`no ${exerciseOf(entry)}`, alone(entry)]);
  }
  const at = one.entries.findIndex(
    ({ slot }, i) => slot.id !== other.entries[i]?.slot.id,
  );
  if (paired && at >= 0)
    add(
      told(one, other, [
        ({ entries }) => `exercise ${at + 1} is ${exerciseOf(entries[at])}`,
      ]),
    );
  if (one.pass !== other.pass || one.deload !== other.deload)
    add(
      told(one, other, [
        ({ pass, deload }) => (deload ? "in the deload" : `in week ${pass}`),
      ]),
    );
  // Two times next to two sets would only be in the way, so they are counted.
  const named = pairs.length > 0;
  const time = (pair: Pair | null) => (named ? more++ : add(pair));
  if (one.startedAt !== other.startedAt)
    time(
      told(
        one.startedAt,
        other.startedAt,
        clocks.map((clock) => (ms: number) => `begun ${clock(ms)}`),
      ),
    );
  if (one.finishedAt !== other.finishedAt)
    time(
      told(
        one.finishedAt,
        other.finishedAt,
        clocks.map(
          (clock) => (ms: number | null) =>
            ms === null ? "not finished" : `finished ${clock(ms)}`,
        ),
      ),
    );
  // The rest timer is over by the time anyone reads this.
  const rest = ({ entries, feedback, recovery }: Session) => ({
    feedback,
    recovery,
    targets: new Map(entries.map(({ slot, target }) => [slot.id, target])),
  });
  const [a, b] = [rest(one), rest(other)];
  if (
    !sameJson([a.feedback, a.recovery], [b.feedback, b.recovery]) ||
    [...a.targets].some(
      ([id, target]) =>
        b.targets.has(id) && !sameJson(target, b.targets.get(id)),
    )
  )
    more++;
  return { pairs, more };
}

/** The two in a line each, which are never the same line. */
function workoutsApart(one: Session, other: Session): Pair | null {
  const { pairs, more } = detailsApart(one, other);
  if (!pairs.length)
    return titled(one) === titled(other) ? null : [sample(one), sample(other)];
  const left = Math.max(0, pairs.length - DETAILS) + more;
  const side = (at: 0 | 1) =>
    `${titled(at ? other : one)}: ${pairs
      .slice(0, DETAILS)
      .map((pair) => pair[at])
      .join(", ")}${left ? ` and ${plural(left, "more difference")}` : ""}`;
  return [side(0), side(1)];
}

/** One that has no counterpart, with a set to know it by. */
function sample(session: Session): string {
  const all = session.entries.map(({ sets }) => sets.filter(isLogged));
  const first = all.findIndex((sets) => sets.length > 0);
  if (first < 0) return `${titled(session)}: no sets logged`;
  const entry = session.entries[first];
  return `${titled(session)}: ${plural(all.flat().length, "set")}, ${exerciseOf(entry)} ${setText(all[first][0], entry.slot.exerciseId)}`;
}

function sessionsApart(one: State, other: State): Difference[] {
  const all = ({ history, active }: State) =>
    active ? [...history, active] : history;
  const found: Difference[] = [];
  // An ID names a place in a plan, which two devices can both have trained.
  const there = new Map(all(other).map((session) => [session.id, session]));
  const alone: [Session[], Session[]] = [[], []];
  for (const session of all(one)) {
    const match = there.get(session.id);
    there.delete(session.id);
    if (!match) alone[0].push(session);
    else if (!sameJson(session, match))
      found.push({
        kind: "workout",
        in: [true, true],
        at: session.startedAt,
        say: () => workoutsApart(session, match),
      });
  }
  alone[1].push(...there.values());
  alone.forEach((sessions, i) => {
    for (const session of sessions)
      found.push({
        kind: "workout",
        in: [i === 0, i === 1],
        at: session.startedAt,
        say: () => {
          // Not the same workout, but one that would read the same.
          const twin = alone[1 - i].find(
            (each) =>
              each.name === session.name &&
              (each.finishedAt === null) === (session.finishedAt === null) &&
              daysBetween(each.startedAt, session.startedAt) === 0,
          );
          const line = twin
            ? workoutsApart(session, twin)?.[0]
            : sample(session);
          return !line ? null : i ? [null, line] : [line, null];
        },
      });
  });
  return found;
}

// ---------------------------------------------------------------------------
// The plan, its block and the place in it
// ---------------------------------------------------------------------------

/** "Balanced growth, 3 days: Upper, Lower, Arms". */
export const planText = ({ name, days }: Plan) =>
  `${name}, ${plural(days.length, "day")}: ${days.map((day) => day.name).join(", ")}`;

export const place = ({ pass, blockComplete, plan, nextDayId }: State) =>
  blockComplete
    ? "Block complete"
    : `Week ${pass}, ${plan.days.find(({ id }) => id === nextDayId)?.name ?? plan.days[0].name} next`;

type Placed = [day: Day, at: number];

/** What is in a day, with its own name and place on each side. */
function dayApart(...days: [Placed, Placed]): Pair | null {
  const heads = days.map(([day, at]) => `Plan, day ${at + 1}, ${day.name}: `);
  const sets = days.map(([{ slots }]) => {
    const all = new Map<string, number[]>();
    for (const slot of slots)
      all.set(slot.exerciseId, [
        ...(all.get(slot.exerciseId) ?? []),
        slot.sets,
      ]);
    return all;
  });
  const texts: Pair[] = [];
  for (const id of new Set([...sets[0].keys(), ...sets[1].keys()])) {
    const { name } = exercise(id);
    const pair = sets.map((all) => {
      const own = all.get(id);
      return own ? `${name} ${own.join(" + ")} sets` : `no ${name}`;
    });
    if (pair[0] !== pair[1]) texts.push([pair[0], pair[1]]);
  }
  const side = (i: 0 | 1) =>
    heads[i] +
    some(
      texts.map((pair) => pair[i]),
      DETAILS,
      "exercise",
    );
  if (texts.length) return [side(0), side(1)];
  const [a, b] = days.map(([{ slots }]) => slots);
  const n = a.findIndex(({ exerciseId }, i) => exerciseId !== b[i].exerciseId);
  if (n < 0) return null;
  const nth = (slots: Day["slots"]) =>
    `exercise ${n + 1} is ${exercise(slots[n].exerciseId).name}`;
  return [heads[0] + nth(a), heads[1] + nth(b)];
}

/** What was chosen for the plan, and for the block that is under way. */
function settingsApart(one: State, other: State): Difference["say"][] {
  const found: Difference["say"][] = [];
  const add = <T>(a: T, b: T, way: (value: T) => string) => {
    if (a !== b) found.push(() => told(a, b, [way]));
  };
  add(
    one.buildingPasses,
    other.buildingPasses,
    (n) => `${plural(n, "building week")} in the block`,
  );
  add(one.skipDeload, other.skipDeload, (skip) =>
    skip
      ? "Block without a deload (lighter week)"
      : "Block with a deload (lighter week)",
  );
  const [a, b] = [one.plan.profile, other.plan.profile];
  add(a.rir, b.rir, (n) => `Goal: ${plural(n, "rep")} in reserve`);
  add(a.goal, b.goal, (goal) => `Goal: ${goalNames[goal]}`);
  add(a.cutting, b.cutting, (cutting) =>
    cutting ? "Goal: in a calorie deficit" : "Goal: not in a calorie deficit",
  );
  add(a.minutes, b.minutes, (n) => `Goal: ${n} minutes a workout`);
  // Equipment, priorities and the like, and what the lines above don't cover.
  const others = ({ plan, buildingPasses }: State) => {
    const { rir, goal, cutting, minutes, ...rest } = plan.profile;
    return {
      ...rest,
      days: rest.days - plan.days.length,
      buildingPasses: rest.buildingPasses - buildingPasses,
    };
  };
  if (!sameJson(others(one), others(other))) found.push(() => null);
  return found;
}

function plansApart(one: State, other: State): Difference["say"][] {
  const found: Difference["say"][] = [];
  const [a, b] = [one.plan, other.plan];
  const names = told(a, b, [planText]);
  if (names) found.push(() => [`Plan: ${names[0]}`, `Plan: ${names[1]}`]);

  const placed = ({ days }: Plan) => days.map((day, at): Placed => [day, at]);
  const theirs = new Map(placed(b).map((each) => [each[0].id, each]));
  const shared: [Placed, Placed][] = [];
  for (const mine of placed(a)) {
    // Two plans that were made apart have days with other IDs.
    const there = b.days[mine[1]];
    const match =
      theirs.get(mine[0].id) ??
      (there?.name === mine[0].name && !a.days.some(({ id }) => id === there.id)
        ? theirs.get(there.id)
        : undefined);
    if (match) shared.push([mine, match]);
  }
  for (const [mine, match] of shared)
    if (!sameJson(mine[0].slots, match[0].slots))
      found.push(() => dayApart(mine, match));
  // Days that changed places, unless their names above show it.
  const moved = shared.some(
    ([, match], i) => i > 0 && match[1] < shared[i - 1][1][1],
  );
  if (moved && !(names && shared.every(([x, y]) => x[0].name === y[0].name))) {
    const [mine, match] = shared.find(([x, y]) => x[1] !== y[1])!;
    const line = ([day, at]: Placed) => `Plan: “${day.name}” is day ${at + 1}`;
    found.push(() => [line(mine), line(match)]);
  }
  found.push(...settingsApart(one, other));

  // Another block has another start, which its own line stands for.
  if (
    one.blockId === other.blockId &&
    (!sameJson(
      [one.baseline, one.loadStart ?? null],
      [other.baseline, other.loadStart ?? null],
    ) ||
      (!found.length &&
        !sameJson([a.reasons, a.warnings], [b.reasons, b.warnings])))
  )
    found.push(() => null);
  return found;
}

/** Everything that is not the same in the two, whether it can be said or not. */
function differences(one: State, other: State): Difference[] {
  const found = sessionsApart(one, other);
  const both = (say: Difference["say"]) =>
    found.push({ kind: "plan", in: [true, true], at: 0, say });
  const trained = found.length > 0;
  plansApart(one, other).forEach(both);
  const at = ({ pass, blockComplete, nextDayId }: State) => ({
    pass,
    blockComplete,
    nextDayId,
  });
  const moved = !sameJson(at(one), at(other));
  if (moved) both(() => told(one, other, [place]));
  if (one.blockId !== other.blockId)
    both(() => {
      const [x, y] = [one, other].map(({ blockId }) =>
        Number(/^block-(\d+)/.exec(blockId)?.[1] ?? NaN),
      );
      return Number.isNaN(x) || Number.isNaN(y)
        ? null
        : told(
            x,
            y,
            clocks.map((clock) => (ms: number) => `Block started ${clock(ms)}`),
          );
    });
  // Which days of the week are done and which suggestions were answered. They
  // follow from the workouts, or from the place in the block.
  const done = ({ doneDayIds, resolved }: State) => [doneDayIds, resolved];
  if (!trained && !moved && !sameJson(done(one), done(other))) both(() => null);
  return found;
}

// ---------------------------------------------------------------------------
// In a few lines
// ---------------------------------------------------------------------------

export function compare(one: State, other: State): Comparison {
  if (sameJson(one, other))
    return { one: [], other: [], note: "Both are the same." };
  const all = differences(one, other);
  const lines: [string[], string[]] = [[], []];
  const shown = new Set<Difference>();
  const show = (difference: Difference) => {
    const said = difference.say();
    // The same words on both sides would tell nobody anything.
    if (
      !said ||
      said[0] === said[1] ||
      said.some((line, i) => line !== null && lines[1 - i].includes(line))
    )
      return false;
    said.forEach((line, i) => line !== null && lines[i].push(line));
    shown.add(difference);
    return true;
  };
  /** Shows up to `most` of these, the first that can be said. */
  const list = (from: Difference[], most: number) => {
    let n = 0;
    for (const each of from) {
      if (n === most) break;
      if (show(each)) n++;
    }
    return n;
  };
  const workouts = all
    .filter(({ kind }) => kind === "workout")
    .sort((a, b) => b.at - a.at);
  const pairs = list(
    workouts.filter((each) => each.in[0] && each.in[1]),
    WORKOUTS,
  );
  for (const i of [0, 1])
    list(
      workouts.filter((each) => each.in[i] && !each.in[1 - i]),
      Math.max(1, WORKOUTS - pairs),
    );
  list(
    all.filter(({ kind }) => kind === "plan"),
    PLANS,
  );

  if (!shown.size)
    return {
      one: [],
      other: [],
      note: "They aren’t the same, but only in details that aren’t shown here, such as feedback or equipment.",
    };
  [one, other].forEach((log, i) => {
    const more = all.filter((each) => each.in[i] && !shown.has(each));
    if (more.length)
      lines[i].push(
        `And ${plural(
          more.length,
          more.every((each) => each.kind === "workout" && !each.in[1 - i])
            ? "more workout"
            : "more difference",
        )}`,
      );
    // Said about all of them, whatever is listed above.
    if (log.history.length || log.active) {
      if (workouts.length && !workouts.some((each) => each.in[i]))
        lines[i].push("All its workouts are in the other log too.");
    } else if (!lines[i].length)
      lines[i].push("The same plan, without workouts.");
  });
  const trained = !!(one.history.length || one.active);
  return {
    one: lines[0],
    other: lines[1],
    note:
      trained && !workouts.length ? "The workouts are the same in both." : null,
  };
}
