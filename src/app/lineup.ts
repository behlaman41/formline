import type { LoggedSet, Target } from "../model";
import { sentences } from "../notes";
import { effortText, isLogged, plural, setText } from "./data";
import type { Point } from "./data";

/* What an opened exercise says. The engine's reasons are stored with every
   workout, so they are only trimmed here, where a row already said the same. */

const EXTRA = /^Try \d+ (?:on the first set|only) if you can still keep \d+/;
const ENOUGH = /^\d+ is fine\.$/;
const FIRST = "First time here.";
const FIRST_LOAD = /^Choose a weight you can lift for about \d+ reps? with/;
const FIRST_BODY = /^Start with bodyweight and stop with about \d+ reps? in/;

/** The effort is in the line above it already. */
const AGAIN = /Repeat it with \d+ in reserve to/;

/** What to do, and then why. A sentence it does not know is always kept.
 * `spent` once the first set, the only one with an optional rep, is behind. */
export function guide(
  target: Target,
  spent = false,
): { lead: string; why: string } {
  const effort = effortText(target);
  const [first, second, ...rest] = sentences(target.reason);
  if (first === FIRST && FIRST_LOAD.test(second ?? ""))
    return {
      lead: `Choose a weight you can control. ${effort}`,
      why: rest.join(" "),
    };
  if (first === FIRST && FIRST_BODY.test(second ?? ""))
    return { lead: `Start with bodyweight. ${effort}`, why: rest.join(" ") };
  if (!target.tryExtra)
    return { lead: effort, why: target.reason.replace(AGAIN, "Repeat it to") };
  const more = target.reps + 1;
  return {
    lead: spent
      ? effort
      : target.rir
        ? `${effort.slice(0, -1)}, even if you try ${more} on set\u00a01.`
        : `${effort} On set\u00a01, try ${more} if you can.`,
    why: sentences(target.reason)
      .filter((text) => !EXTRA.test(text) && !ENOUGH.test(text))
      .join(" "),
  };
}

/** An offer in its parts, or null when the engine worded it in a new way. */
export function offerParts(
  reason: string,
): { change: string; from: number; why: string } | null {
  const found = reason.match(
    /^(.+?\.) (.+ on .+) could go from (\d+) to (\d+) sets?(?:, about (.+) for the day)?\.(.*)$/,
  );
  if (!found) return null;
  const [, evidence, where, from, to, time, rest] = found;
  return {
    change: `${where}: ${from} to ${to} sets`,
    from: Number(from),
    why: `${evidence}${time ? ` The day becomes about ${time}.` : ""}${rest.replace("It also takes some work off your", "It also eases your")}`,
  };
}

const ended: Record<NonNullable<LoggedSet["stop"]>, string> = {
  effort: "",
  failure: "to failure",
  interrupted: "interrupted",
  discomfort: "stopped for discomfort",
  unknown: "stopped early",
};

/** "4 sets of 60 kg × 6". Sets that differ in any way are never merged. */
export function setsText({ session, sets }: Point, id: string): string {
  const efforts = new Set(sets.map((set) => set.rir)).size > 1;
  const names = sets.map((set) => {
    const notes = [
      efforts && set.rir !== null && `${set.rir} left`,
      set.partial && "partial",
      set.stop && ended[set.stop],
    ].filter(Boolean);
    return `${setText(set, id)}${notes.length ? ` (${notes.join(", ")})` : ""}`;
  });
  const parts: string[] = [];
  for (let i = 0; i < names.length;) {
    let end = i + 1;
    while (names[end] === names[i]) end++;
    parts.push(
      end - i > 1 ? `${plural(end - i, "set")} of ${names[i]}` : names[i],
    );
    i = end;
  }
  const skipped = session.entries
    .filter((entry) => entry.slot.exerciseId === id)
    .flatMap((entry) => entry.sets)
    .filter((set) => !isLogged(set)).length;
  if (skipped) parts.push(`${skipped} skipped`);
  return parts.join(", ");
}
