import { useMemo } from "react";
import { exercise } from "../model";
import type { Session } from "../model";
import { SegmentLinks } from "../ui/Segmented";
import { useApp } from "./context";
import {
  allTrends,
  at,
  change,
  comparisonRuns,
  dateText,
  plural,
  sessionStats,
  setText,
} from "./data";
import { go } from "./route";
import { Page, Section } from "./ui";

/** Same 17px Lucide ChevronRight vector without per-row IconContext overhead. */
const RowChevron = () => (
  <svg
    width="17"
    height="17"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m9 18 6-6-6-6" />
  </svg>
);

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
      pinned={
        history.length > 0 && (
          <div className="fl-segment">
            <SegmentLinks
              label="History view"
              current={tab === "sessions" ? "#/history" : "#/exercises"}
              links={[
                { href: "#/history", label: "Workouts" },
                { href: "#/exercises", label: "Exercises" },
              ]}
            />
          </div>
        )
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
        <Entries tab={tab} history={history} />
      )}
    </Page>
  );
}

const Entries = ({
  tab,
  history,
}: {
  tab: "sessions" | "exercises";
  history: Session[];
}) =>
  tab === "sessions" ? (
    <Sessions history={history} />
  ) : (
    <Exercises history={history} />
  );

function Sessions({ history }: { history: Session[] }) {
  const { state } = useApp();
  const grouped = useMemo(() => {
    const byBlock = new Map<string, Session[]>();
    const order: string[] = [];
    for (let i = 0; i < history.length; i++) {
      const s = history[i]!;
      let list = byBlock.get(s.blockId);
      if (!list) {
        byBlock.set(s.blockId, (list = []));
        order.push(s.blockId);
      }
      list.push(s);
    }
    order.reverse();
    return order.map((blockId) => {
      const list = byBlock.get(blockId)!;
      const sessions = list.slice().reverse();
      return {
        blockId,
        firstStartedAt: sessions.at(-1)!.startedAt,
        sessions: sessions.map((session) => ({
          session,
          date: dateText(at(session)),
          stats: sessionStats(session),
        })),
      };
    });
  }, [history]);

  return grouped.map(({ blockId, firstStartedAt, sessions }) => {
    const current = blockId === state.blockId && !state.blockComplete;
    return (
      <Section
        key={blockId}
        title={
          current ? "This block" : `Block from ${dateText(firstStartedAt)}`
        }
        hint={plural(sessions.length, "workout")}
      >
        <ul className="fl-card fl-list">
          {sessions.map(
            ({ session, date, stats: { logged, planned, minutes } }) => (
              <li key={session.id} data-item={session.id}>
                <button
                  className="fl-row"
                  onClick={() => go("session", session.id)}
                >
                  <span className="fl-row-date fl-num">{date}</span>
                  <span className="fl-row-text">
                    <strong>{session.name}</strong>
                    <span>
                      {session.deload ? "Deload" : `Week ${session.pass}`},{" "}
                      {logged} of {plural(planned, "set")}
                      {minutes && `, ${minutes} min`}
                    </span>
                  </span>
                  <RowChevron />
                </button>
              </li>
            ),
          )}
        </ul>
      </Section>
    );
  });
}

function Exercises({ history }: { history: Session[] }) {
  const rows = useMemo(() => {
    return allTrends(history).map(({ id, points }) => {
      const shown = comparisonRuns(points, id).at(-1) ?? points.slice(-1);
      return {
        id,
        name: exercise(id).name,
        summary: `${setText(shown.at(-1)!.top, id)}${
          shown.length > 1
            ? `, ${change(shown[0]!.top, shown.at(-1)!.top).toLowerCase()} over ${shown.length} workouts`
            : ""
        }`,
      };
    });
  }, [history]);
  if (!rows.length)
    return (
      <p className="fl-lead">
        No complete sets logged yet. Trends start with the first one.
      </p>
    );
  return (
    <Section title="Most recent first" hint="Top set">
      <ul className="fl-card fl-list">
        {rows.map(({ id, name, summary }) => (
          <li key={id} data-item={id}>
            <button className="fl-row" onClick={() => go("exercise", id)}>
              <span className="fl-row-text">
                <strong>{name}</strong>
                <span className="fl-num">{summary}</span>
              </span>
              <RowChevron />
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}
