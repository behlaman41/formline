import { ChevronRight } from "lucide-react";
import { exercise } from "../model";
import type { Session } from "../model";
import { useApp } from "./context";
import {
  at,
  change,
  comparisonRuns,
  dateText,
  plural,
  sessionStats,
  setText,
  trend,
} from "./data";
import { go } from "./route";
import { Page, Section } from "./ui";

export function History({ tab }: { tab: "sessions" | "exercises" }) {
  const { state } = useApp();
  const { history } = state;
  return (
    <Page
      title="History"
      meta={
        history.length
          ? `${plural(history.length, "workout")} logged`
          : undefined
      }
    >
      {history.length === 0 ? (
        <div className="fl-empty">
          <p>
            Finish a workout and every set shows up here, with a trend for each
            exercise.
          </p>
          <button className="fl-secondary" onClick={() => go("today")}>
            Go to today’s workout
          </button>
        </div>
      ) : (
        <>
          <nav className="fl-segment" aria-label="History view">
            <a
              href="#/history"
              aria-current={tab === "sessions" ? "page" : undefined}
            >
              Workouts
            </a>
            <a
              href="#/exercises"
              aria-current={tab === "exercises" ? "page" : undefined}
            >
              Exercises
            </a>
          </nav>
          {tab === "sessions" ? (
            <Sessions history={history} />
          ) : (
            <Exercises history={history} />
          )}
        </>
      )}
    </Page>
  );
}

function Sessions({ history }: { history: Session[] }) {
  const { state } = useApp();
  const blocks = [...new Set(history.map((s) => s.blockId))].reverse();
  return blocks.map((blockId) => {
    const sessions = history.filter((s) => s.blockId === blockId).reverse();
    const current = blockId === state.blockId && !state.blockComplete;
    return (
      <Section
        key={blockId}
        title={
          current
            ? "This block"
            : `Block from ${dateText(sessions.at(-1)!.startedAt)}`
        }
        hint={plural(sessions.length, "workout")}
      >
        <ul className="fl-card fl-list">
          {sessions.map((session) => {
            const { logged, planned, minutes } = sessionStats(session);
            return (
              <li key={session.id}>
                <button
                  className="fl-row"
                  onClick={() => go("session", session.id)}
                >
                  <span className="fl-row-date fl-num">
                    {dateText(at(session))}
                  </span>
                  <span className="fl-row-text">
                    <strong>{session.name}</strong>
                    <span>
                      {session.deload ? "Deload" : `Week ${session.pass}`},{" "}
                      {logged} of {plural(planned, "set")}
                      {minutes && `, ${minutes} min`}
                    </span>
                  </span>
                  <ChevronRight size={17} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      </Section>
    );
  });
}

function Exercises({ history }: { history: Session[] }) {
  const ids = [
    ...new Set(
      [...history]
        .reverse()
        .flatMap((s) => s.entries.map((entry) => entry.slot.exerciseId)),
    ),
  ];
  const rows = ids.flatMap((id) => {
    const points = trend(history, id);
    return points.length ? [{ id, points }] : [];
  });
  if (!rows.length)
    return (
      <p className="fl-lead">
        No complete sets logged yet. Trends start with the first one.
      </p>
    );
  return (
    <Section title="Most recent first" hint="Top set">
      <ul className="fl-card fl-list">
        {rows.map(({ id, points }) => {
          const shown = comparisonRuns(points, id).at(-1) ?? points.slice(-1);
          return (
            <li key={id}>
              <button className="fl-row" onClick={() => go("exercise", id)}>
                <span className="fl-row-text">
                  <strong>{exercise(id).name}</strong>
                  <span className="fl-num">
                    {setText(shown.at(-1)!.top, id)}
                    {shown.length > 1 &&
                      `, ${change(shown[0].top, shown.at(-1)!.top).toLowerCase()} over ${shown.length} workouts`}
                  </span>
                </span>
                <ChevronRight size={17} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
