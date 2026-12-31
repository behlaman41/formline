import { useState } from "react";
import { exercise } from "../model";
import type { Session, State } from "../model";
import { place, setInWords } from "./compare";
import { dateText, isDeload, plural } from "./data";

/** So many workouts at a time. */
const PAGE = 10;
const timeFmt = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * A log to look through before choosing between two. Everything in it can be
 * read and nothing changed. It is only drawn once it is opened.
 */
export function LogContents({ label, log }: { label: string; log: State }) {
  const [open, setOpen] = useState(false);
  const [most, setMost] = useState(PAGE);
  const { plan, history, active } = log;
  const sessions = open
    ? [...(active ? [active] : []), ...[...history].reverse()]
    : [];
  return (
    <details
      className="ac-contents"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{label}</summary>
      {open && (
        <div>
          <h3>{plan.name}</h3>
          <p>
            {place(log)}. {plural(log.buildingPasses, "building week")}
            {log.skipDeload ? ", no deload" : ", then a deload"} (lighter week).{" "}
            {plural(plan.profile.rir, "rep")} in reserve.
          </p>
          <ul>
            {plan.days.map((day) => (
              <li key={day.id}>
                <b>{day.name}</b>
                {day.slots
                  .map(
                    ({ exerciseId, sets }) =>
                      `${exercise(exerciseId).name} ${plural(sets, "set")}`,
                  )
                  .join(", ")}
              </li>
            ))}
          </ul>
          <h3>
            {sessions.length
              ? plural(sessions.length, "workout")
              : "No workouts"}
          </h3>
          <ul>
            {sessions.slice(0, most).map((session) => (
              <Workout key={session.id} session={session} />
            ))}
          </ul>
          {sessions.length > most && (
            <button
              type="button"
              className="ui-quiet"
              onClick={() => setMost(most + PAGE)}
            >
              Show more workouts
            </button>
          )}
        </div>
      )}
    </details>
  );
}

function Workout({ session }: { session: Session }) {
  const { name, startedAt, finishedAt, entries, deload } = session;
  return (
    <li>
      <b>
        {name}, {dateText(startedAt)}, {timeFmt.format(startedAt)}
        {finishedAt === null
          ? ", in progress"
          : ` to ${timeFmt.format(finishedAt)}`}
        {deload && ", deload"}
      </b>
      {entries.map(({ slot, sets }) => (
        <span key={slot.id}>
          {exercise(slot.exerciseId).name}:{" "}
          {sets.map((set) => setInWords(set, slot.exerciseId)).join("; ")}
        </span>
      ))}
    </li>
  );
}
