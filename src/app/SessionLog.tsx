import { ChevronRight } from "lucide-react";
import { exercise } from "../model";
import type {
  Day,
  Entry,
  LoggedSet,
  Muscle,
  Session,
  Slot,
  State,
} from "../model";
import { Reason } from "../notes";
import { dayMinutes } from "../planning/dose";
import { prescribe } from "../progression";
import { useApp } from "./context";
import {
  at,
  change,
  dateText,
  effortText,
  isDeload,
  isLogged,
  loadText,
  muscleName,
  plural,
  previousPoint,
  sameWorkContext,
  sessionStats,
  targetText,
  totalPasses,
  trend,
  weekdayName,
  whenNext,
} from "./data";
import { Offers } from "./Offers";
import { go, leave } from "./route";
import {
  Chevron,
  Fact,
  scheduledDay,
  Screen,
  SetFigures,
  SetTicks,
  TargetFigures,
} from "./Screen";
import { Page, Section } from "./ui";

const stops: Record<NonNullable<LoggedSet["stop"]>, string> = {
  effort: "Reached target effort",
  failure: "Couldn’t do another rep",
  interrupted: "Interrupted",
  discomfort: "Stopped for discomfort",
  unknown: "Stopped early, reason unsure",
};
const workload = {
  easy: "Easy workload",
  right: "Workload about right",
  hard: "Too much work",
};
const recovery = {
  early: "Recovered early",
  ready: "Recovered in time",
  sore: "Still sore next time",
};
const pump = { low: "Low pump", good: "Good pump", high: "Big pump" };

function EntryLog({ entry, session }: { entry: Entry; session: Session }) {
  const { state } = useApp();
  const id = entry.slot.exerciseId;
  const now = trend([session], id).at(0);
  const before = previousPoint(state.history, session, id);
  return (
    <section
      className="fl-card fl-entry"
      aria-label={exercise(id).name}
      data-item={entry.slot.id}
    >
      <div className="fl-entry-head">
        <button className="fl-link" onClick={() => go("exercise", id)}>
          {exercise(id).name}
        </button>
        <p className="fl-num">
          Target {targetText(entry.target, id)}, {entry.target.rir} in reserve
        </p>
      </div>
      <table className="fl-num">
        <thead>
          <tr>
            <th scope="col">Set</th>
            <th scope="col">Weight</th>
            <th scope="col">Reps</th>
            <th scope="col">Reserve</th>
          </tr>
        </thead>
        <tbody>
          {entry.sets.map((set, i) =>
            isLogged(set) ? (
              <tr key={i}>
                <th scope="row">{i + 1}</th>
                <td>{loadText(set.kg, id)}</td>
                <td>
                  {set.sides
                    ? `${set.sides.left} L / ${set.sides.right} R`
                    : set.reps}
                  {set.partial && <small> partial</small>}
                  {set.stop && (
                    <small className="fl-stop">{stops[set.stop]}</small>
                  )}
                </td>
                <td>{set.rir ?? (i === 0 ? "Not sure" : "–")}</td>
              </tr>
            ) : (
              <tr key={i} className="is-skipped">
                <th scope="row">{i + 1}</th>
                <td colSpan={3}>Skipped</td>
              </tr>
            ),
          )}
        </tbody>
      </table>
      {now && before && (
        <p className="fl-entry-foot fl-num">
          {session.deload
            ? "Lighter on purpose, so not compared."
            : !sameWorkContext(before.session, session, id)
              ? "New comparison. Earlier work, planned sets or effort changed."
              : `${change(before.top, now.top)} compared with ${dateText(at(before.session))}.`}
        </p>
      )}
    </section>
  );
}

function facts(session: Session) {
  const { logged, planned, minutes } = sessionStats(session);
  return `${dateText(at(session), true)}. ${logged} of ${plural(planned, "set")} logged${minutes ? ` in ${minutes} minutes` : ""}.`;
}

export function SessionLog({ session }: { session: Session }) {
  const notes = Object.entries(session.feedback).flatMap(([muscle, value]) => {
    const said = [
      value.workload && workload[value.workload],
      value.pump && pump[value.pump],
      value.discomfort && "Discomfort reported",
      value.recovery && recovery[value.recovery],
    ].filter(Boolean);
    return said.length
      ? [{ muscle: muscle as Muscle, said: said.join(", ") }]
      : [];
  });
  return (
    <Page
      title={session.name}
      back={{ page: "history", label: "History" }}
      meta={`${session.deload ? "Deload" : `Week ${session.pass}`}. ${facts(session)}`}
    >
      <Section title="Exercises">
        <div className="fl-stack">
          {session.entries.map((entry) => (
            <EntryLog key={entry.slot.id} entry={entry} session={session} />
          ))}
        </div>
      </Section>
      {notes.length > 0 && (
        <Section title="How it felt">
          <dl className="fl-card fl-facts">
            {notes.map(({ muscle, said }) => (
              <div key={muscle}>
                <dt>{muscleName(muscle)}</dt>
                <dd>{said}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
    </Page>
  );
}

/** Discomfort was reported for this exercise or the muscle it trains. */
function hurt(session: Session, slot: Slot): boolean {
  const entry = session.entries.find(
    (e) => e.slot.id === slot.id && e.slot.exerciseId === slot.exerciseId,
  );
  if (!entry?.sets.some(isLogged)) return false;
  const muscle = exercise(slot.exerciseId).muscleGroup;
  return (
    !!session.feedback[muscle]?.discomfort ||
    entry.sets.some((set) => isLogged(set) && set.stop === "discomfort")
  );
}

/** The one thing to carry into the next time, in the engine's own words. */
function insight(session: Session, day: Day, state: State, later: State) {
  const rows = day.slots.map((slot) => {
    const entry = session.entries.find((e) => e.slot.id === slot.id);
    const id = slot.exerciseId;
    const target = prescribe(slot, later);
    // A swapped exercise has no earlier target to compare with.
    const was = entry?.slot.exerciseId === id ? entry.target : undefined;
    const logged = !!was && entry!.sets.some(isLogged);
    return {
      id,
      target,
      logged,
      first: logged && !previousPoint(state.history, session, id),
      sore: hurt(session, slot),
      move:
        !was || was.kg === null || target.kg === null
          ? 0
          : Math.sign(target.kg - was.kg || target.reps - was.reps),
    };
  });
  const logged = rows.filter((row) => row.logged);
  if (!logged.length) return null;
  const pick = (title: string, row = logged[0]) => ({ title, row });
  const sore = logged.find((row) => row.sore);
  if (sore) return pick("Take care next time", sore);
  if (isDeload(later) && !session.deload) return pick("Next week is lighter");
  const up = logged.filter((row) => row.move > 0);
  if (up.length)
    return pick(`${plural(up.length, "target")} up next time`, up[0]);
  const down = logged.filter((row) => row.move < 0);
  if (down.length)
    return pick(`${plural(down.length, "target")} down next time`, down[0]);
  if (logged.every((row) => row.first)) return pick("Starting point saved");
  return pick("Targets hold next time");
}

/** Straight after a workout: what happened, then what it changes. */
export function Summary({ session }: { session: Session }) {
  const { state } = useApp();
  const day = state.plan.days.find((d) => d.id === session.dayId);
  const later = day && whenNext(state, day);
  const next = state.plan.days.find((d) => d.id === state.nextDayId);
  const stats = sessionStats(session);
  const lead = day && later && insight(session, day, state, later);
  const ids = [
    ...new Set(session.entries.map((entry) => entry.slot.exerciseId)),
  ];
  const weekday =
    next && state.plan.profile.schedule?.[state.plan.days.indexOf(next)];
  const week = session.deload
    ? "deload"
    : `week ${session.pass}${session.blockId === state.blockId ? ` of ${totalPasses(state)}` : ""}`;
  return (
    <Screen
      className="fl-summary"
      eyebrow={`${dateText(at(session), true)}, ${week}`}
      title={`${session.name} finished`}
      footer={
        <button className="fl-primary" onClick={() => leave("today")}>
          Done
        </button>
      }
    >
      <p className="fl-facts-line">
        <Fact value={stats.logged}>
          of <b>{stats.planned}</b> {stats.planned === 1 ? "set" : "sets"}{" "}
          logged
        </Fact>
        {stats.minutes && <Fact value={stats.minutes}>min</Fact>}
      </p>
      <SetTicks entries={session.entries} />
      {lead && (
        <section className="fl-insight" aria-label="For next time">
          <h2>{lead.title}</h2>
          <p>
            {exercise(lead.row.id).name},{" "}
            {targetText(lead.row.target, lead.row.id)}. {lead.row.target.reason}
          </p>
        </section>
      )}
      <Offers />
      <Section title="Best sets">
        <ul className="fl-best">
          {ids.map((id) => {
            const now = trend([session], id).at(0);
            const partialOnly =
              !now &&
              session.entries.some(
                (e) =>
                  e.slot.exerciseId === id &&
                  e.sets.some((s) => isLogged(s) && s.partial),
              );
            const before = previousPoint(state.history, session, id);
            return (
              <li key={id}>
                <span>{exercise(id).name}</span>
                <span className="fl-figures">
                  {now ? (
                    <SetFigures set={now.top} id={id} />
                  ) : (
                    <span className="fl-none">
                      {partialOnly ? "Partial" : "Skipped"}
                    </span>
                  )}
                  {now && before && !session.deload && (
                    <small>
                      {sameWorkContext(before.session, session, id)
                        ? change(before.top, now.top)
                        : "New comparison"}
                    </small>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </Section>
      {state.blockComplete ? (
        <p className="fl-lead">That was the last workout of this block.</p>
      ) : (
        next && (
          <div className="fl-nextup">
            <p className="fl-sr">{next.name} is next, whenever you’re ready.</p>
            <p aria-hidden>
              <span>Next workout</span>
              <strong>{next.name}</strong>
              <span>
                {weekday && `${weekdayName(weekday.weekday)}, `}
                {plural(next.slots.length, "exercise")}
              </span>
            </p>
            <span className="fl-figure">
              {Math.round(dayMinutes(scheduledDay(state, next)))}{" "}
              <span className="fl-unit">min</span>
            </span>
          </div>
        )
      )}
      {day && later && (
        <Section title={`Next time you do ${day.name}`}>
          <div className="fl-changes">
            {day.slots.map((slot) => {
              const target = prescribe(slot, later);
              return (
                <details
                  className="fl-target fl-change"
                  key={slot.id}
                  open={hurt(session, slot)}
                >
                  <summary>
                    <strong>{exercise(slot.exerciseId).name}</strong>
                    <TargetFigures
                      target={target}
                      id={slot.exerciseId}
                      always
                    />
                    <Chevron />
                  </summary>
                  <div className="nt-body">
                    <p className="nt-lead">{effortText(target)}</p>
                    <Reason text={target.reason} />
                  </div>
                </details>
              );
            })}
          </div>
        </Section>
      )}
      <button
        className="fl-line-link"
        onClick={() => go("session", session.id)}
      >
        <span>See every set</span>
        <ChevronRight size={17} aria-hidden />
      </button>
    </Screen>
  );
}
