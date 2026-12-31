import { AlertTriangle, Check, Pencil, TrendingUp } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { exercise } from "../model";
import type {
  Day,
  Entry,
  LoggedSet,
  Muscle,
  Session,
  Slot,
  State,
  Target,
} from "../model";
import { Reason } from "../notes";
import { Whole } from "../ui/Whole";
import { dayMinutes } from "../planning/dose";
import { prescribe } from "../progression";
import { comesBack, correctSet, removeSession, returnsAfter } from "../correct";
import { StatusAt } from "../ui/InlineStatus";
import { focusQuietly } from "../ui/focus";
import { useKept } from "../ui/pane";
import { Context, useApp } from "./context";
import {
  at,
  change,
  dateText,
  DELOAD,
  effortText,
  finishedText,
  isDeload,
  isLogged,
  isSkipped,
  loadText,
  muscleName,
  number,
  plural,
  previousPoint,
  setText,
  sameWorkContext,
  sessionStats,
  targetText,
  totalPasses,
  trend,
  weekdayName,
  whenNext,
} from "./data";
import { Offers } from "./Offers";
import { loadable } from "./loadable";
import { go, goBack, here, leave } from "./route";
import {
  Fact,
  scheduledDay,
  Screen,
  SetFigures,
  SetTicks,
  TargetFigures,
} from "./Screen";
import { Page, Section } from "./ui";
import { unfold } from "./unfold";
import { summaryTitle } from "./warm";

const EditSet = loadable(
  () => import("./EditSet").then((m) => ({ default: m.EditSet })),
  { inline: true },
);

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

/** Lightweight chevron SVG without per-row Lucide context overhead. */
const DisclosureChevron = ({ className }: { className?: string }) => (
  <svg
    className={className}
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m9 18 6-6-6-6" />
  </svg>
);

/** The same sets while the workout is edited. Each row opens its set. */
function EditRows({
  entry,
  onEdit,
}: {
  entry: Entry;
  onEdit: (slotId: string, index: number) => void;
}) {
  const id = entry.slot.exerciseId;
  return (
    <ul className="fl-list fl-edit-rows">
      {entry.sets.map((set, i) => (
        <li key={i}>
          <button
            type="button"
            className="fl-row"
            aria-haspopup="dialog"
            data-set={`${entry.slot.id}:${i}`}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              onEdit(entry.slot.id, i);
            }}
          >
            <span className="fl-num">
              <span className="fl-sr">Edit set </span>
              {i + 1}
            </span>{" "}
            <span className="fl-row-text">
              {isLogged(set) ? (
                <strong className="fl-num">{setText(set, id)}</strong>
              ) : (
                <span>Skipped</span>
              )}
              {isLogged(set) && (set.rir !== null || set.partial) && (
                <span>
                  {[
                    set.partial && "One side",
                    set.rir !== null && `${set.rir} RIR`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </span>
            <Pencil size={16} strokeWidth={1.8} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

const EntryLog = memo(function EntryLog({
  entry,
  session,
  onEdit,
}: {
  entry: Entry;
  session: Session;
  onEdit?: (slotId: string, index: number) => void;
}) {
  const { state } = useApp();
  const id = entry.slot.exerciseId;
  const name = exercise(id).name;
  const now = trend([session], id).at(0);
  const before = previousPoint(state.history, session, id);
  const comparison =
    now && before
      ? session.deload
        ? {
            kind: "deload" as const,
            text: "Deload · lighter on purpose, not compared.",
          }
        : !sameWorkContext(before.session, session, id)
          ? {
              kind: "new" as const,
              text: "New comparison · earlier work, planned sets or effort changed.",
            }
          : {
              kind: "delta" as const,
              text: `${change(before.top, now.top) === "Same top set" ? "Unchanged" : change(before.top, now.top)} vs ${dateText(at(before.session))}`,
            }
      : session.deload && now
        ? { kind: "deload" as const, text: "Deload · lighter on purpose." }
        : null;

  return (
    <section
      className="fl-card fl-entry"
      aria-label={name}
      data-item={entry.slot.id}
    >
      <div className="fl-entry-head">
        <button className="fl-entry-link" onClick={() => go("exercise", id)}>
          <span>{name}</span>
          <TrendingUp
            className="fl-entry-trend"
            size={16}
            strokeWidth={1.8}
            aria-hidden
          />
        </button>
        <p className="fl-entry-target fl-num">
          Target {targetText(entry.target, id)} · {entry.target.rir} RIR
        </p>
      </div>
      {onEdit && <EditRows entry={entry} onEdit={onEdit} />}
      <table className="fl-num" hidden={!!onEdit}>
        <caption className="fl-sr">{name} sets</caption>
        <thead>
          <tr>
            <th scope="col">Set</th>
            <th scope="col">Weight</th>
            <th scope="col">Reps</th>
            <th scope="col">RIR</th>
          </tr>
        </thead>
        <tbody>
          {entry.sets.map((set, i) =>
            isLogged(set) ? (
              <tr key={i}>
                <th scope="row">{i + 1}</th>
                <td>{loadText(set.kg, id)}</td>
                <td>
                  {set.sides ? (
                    <span
                      aria-label={`${set.sides.left} left, ${set.sides.right} right`}
                    >
                      {set.sides.left} L / {set.sides.right} R
                    </span>
                  ) : (
                    set.reps
                  )}
                  {set.partial && (
                    <small className="fl-partial"> partial</small>
                  )}
                  {set.stop && (
                    <small
                      className={`fl-stop${set.stop === "discomfort" ? " is-caution" : ""}`}
                    >
                      {stops[set.stop]}
                    </small>
                  )}
                </td>
                <td>
                  {set.rir !== null ? (
                    set.rir
                  ) : i === 0 ? (
                    "Not sure"
                  ) : (
                    <span aria-label="Not recorded">–</span>
                  )}
                </td>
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
      <StatusAt
        at={`entry:${entry.slot.id}`}
        className="fl-entry-said"
        returnTo={`[data-item="${entry.slot.id}"] button`}
      />
      {comparison && (
        <p className={`fl-entry-foot fl-num is-${comparison.kind}`}>
          {comparison.text}
        </p>
      )}
    </section>
  );
});

/** When it was, then what was done. The two never share a broken line. */
function SessionMeta({ session }: { session: Session }) {
  const { logged, planned, minutes } = sessionStats(session);
  const when = `${session.deload ? DELOAD : `Week ${session.pass}`} · ${dateText(at(session), true)}`;
  const finished = finishedText(session, true);
  const parts = [
    isSkipped(session)
      ? "Skipped, nothing logged"
      : logged >= planned && planned > 0
        ? plural(logged, "set")
        : `${logged} of ${plural(planned, "set")} logged`,
  ];
  if (minutes !== null) parts.push(`${minutes} min`);
  return (
    <>
      <Whole>{when}</Whole>
      <br />
      {finished && (
        <>
          <Whole>{finished}</Whole>
          <br />
        </>
      )}
      <Whole>{parts.join(" · ")}</Whole>
    </>
  );
}

export function SessionLog({ session }: { session: Session }) {
  const { state, act, ask } = useApp();
  // Someone who looks at the open workout and comes back goes on editing here.
  const [editing, setEditing] = useKept("editing", false);
  const [row, setRow] = useKept<string | null>("row", null);
  const [set, setSet] = useState<{ slot: string; index: number } | null>(null);
  const onEdit = useCallback(
    (slot: string, index: number) => {
      setSet({ slot, index });
      setRow(`${slot}:${index}`);
    },
    [setRow],
  );
  const [resumed] = useState(editing ? row : null);
  useLayoutEffect(() => {
    if (!resumed) return;
    const last = document.querySelector<HTMLElement>(
      `[data-set="${CSS.escape(resumed)}"]`,
    );
    if (last) focusQuietly(last);
  }, [resumed]);
  const opened = set && session.entries.find((e) => e.slot.id === set.slot);
  const remove = () => {
    const { logged } = sessionStats(session);
    const after = returnsAfter(state, session);
    ask({
      title: "Delete this workout?",
      body: [
        logged
          ? logged === 1
            ? `The set you logged on ${dateText(at(session))} leaves History and your trends, and your next targets are worked out without it.`
            : `The ${logged} sets you logged on ${dateText(at(session))} leave History and your trends, and your next targets are worked out without them.`
          : `Nothing was logged in it. It leaves History.`,
        comesBack(state, session)
          ? `${session.name} returns to this week’s queue${after ? `, after ${after.name}` : ""}.`
          : "Your place in the plan stays the same.",
      ].join(" "),
      action: "Delete workout",
      danger: true,
      onConfirm: () => {
        // Its summary is about nothing now. Anywhere else is still there.
        if (here().from === "summary") go("history", undefined, true);
        else goBack("history");
        act("Workout deleted", (s) => removeSession(s, session.id));
      },
    });
  };
  const notes = useMemo(
    () =>
      Object.entries(session.feedback).flatMap(([muscle, value]) => {
        const said = [
          value.workload && workload[value.workload],
          value.pump && pump[value.pump],
          value.discomfort && "Discomfort reported",
          value.recovery && recovery[value.recovery],
        ].filter(Boolean);
        return said.length
          ? [
              {
                muscle: muscle as Muscle,
                said: said.join(", "),
                discomfort: !!value.discomfort,
              },
            ]
          : [];
      }),
    [session.feedback],
  );
  return (
    <Page
      title={session.name}
      back={{ page: "history", label: "History" }}
      meta={<SessionMeta session={session} />}
      action={
        <button
          type="button"
          className="ui-quiet"
          onClick={() => setEditing(!editing)}
        >
          {editing ? "Done" : "Edit"}
        </button>
      }
    >
      {editing && (
        <p className="fl-hint">
          Tap a set to correct it. Each change is saved at once, and your next
          targets and trends follow it.
        </p>
      )}
      <div className="fl-stack fl-session-entries">
        {session.entries.map((entry) => (
          <EntryLog
            key={entry.slot.id}
            entry={entry}
            session={session}
            onEdit={editing ? onEdit : undefined}
          />
        ))}
      </div>
      {notes.length > 0 && (
        <Section title="How it felt">
          <dl className="fl-card fl-facts">
            {notes.map(({ muscle, said, discomfort }) => (
              <div key={muscle}>
                <dt>{muscleName(muscle)}</dt>
                <dd className={discomfort ? "is-caution" : undefined}>
                  {said}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      {editing && (
        <button
          type="button"
          className="ui-secondary fl-delete-workout"
          onClick={remove}
        >
          Delete workout
        </button>
      )}
      {set && opened && (
        <EditSet
          entry={opened}
          index={set.index}
          open={!!state.active}
          onClose={() => setSet(null)}
          onSave={(value) => {
            const before = opened.sets[set.index];
            setSet(null);
            if (JSON.stringify(before) === JSON.stringify(value)) return;
            act(
              value === "skip"
                ? `Set ${set.index + 1} marked as skipped`
                : `Set ${set.index + 1} saved`,
              (s) => correctSet(s, session.id, set.slot, set.index, value),
              undefined,
              `entry:${set.slot}`,
            );
          }}
        />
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

/** Concise per-lift target change tag for the next occurrence of this day. */
function targetDeltaLabel(
  session: Session,
  slot: Slot,
  target: Target,
  nextIsDeload: boolean,
  isHurt: boolean,
): { text: string; tone: "up" | "caution" | "muted" } | null {
  if (isHurt) return { text: "Limit · discomfort", tone: "caution" };
  if (nextIsDeload && !session.deload) return { text: "Deload", tone: "muted" };
  const entry = session.entries.find(
    (e) => e.slot.id === slot.id && e.slot.exerciseId === slot.exerciseId,
  );
  if (!entry || !entry.sets.some(isLogged)) return null;
  const was = entry.target;
  if (was.kg === null && target.kg !== null)
    return { text: "Starting weight set", tone: "muted" };
  if (was.kg === null || target.kg === null) return null;
  const kgDiff = target.kg - was.kg;
  if (kgDiff > 0) return { text: `+${number(kgDiff)} kg`, tone: "up" };
  if (kgDiff < 0)
    return { text: `−${number(Math.abs(kgDiff))} kg`, tone: "muted" };
  const repDiff = target.reps - was.reps;
  if (repDiff > 0) return { text: `+${plural(repDiff, "rep")}`, tone: "up" };
  if (repDiff < 0)
    return { text: `−${plural(Math.abs(repDiff), "rep")}`, tone: "muted" };
  return null;
}

/** Collect all discomfort flags from the finished workout so they stay expanded above optional advice. */
function discomfortFlags(
  session: Session,
  day: Day | undefined,
  later: State | null | undefined,
) {
  const flagged: { key: string; name: string; reason: string }[] = [];
  const coveredMuscles = new Set<Muscle>();

  for (const entry of session.entries) {
    if (!entry.sets.some(isLogged)) continue;
    const id = entry.slot.exerciseId;
    const muscle = exercise(id).muscleGroup;
    const stoppedForHurt = entry.sets.some(
      (s) => isLogged(s) && s.stop === "discomfort",
    );
    const muscleHurt = !!session.feedback[muscle]?.discomfort;
    if (!stoppedForHurt && !muscleHurt) continue;
    coveredMuscles.add(muscle);
    const hasNext =
      !!day?.slots.some((s) => s.id === entry.slot.id && s.exerciseId === id) &&
      !!later;
    flagged.push({
      key: entry.slot.id,
      name: exercise(id).name,
      reason: hasNext
        ? "Next target is held as a limit. Stop or swap if discomfort returns."
        : "Go lighter or skip if discomfort returns.",
    });
  }

  for (const [muscle, value] of Object.entries(session.feedback)) {
    if (value.discomfort && !coveredMuscles.has(muscle as Muscle)) {
      flagged.push({
        key: `muscle-${muscle}`,
        name: muscleName(muscle as Muscle),
        reason: "Discomfort was reported. Go lighter or skip if it returns.",
      });
    }
  }
  return flagged;
}

/** Below-the-fold next occurrence targets, deferred past first paint on large workouts. */
const NextTargets = memo(function NextTargets({
  session,
  day,
  later,
}: {
  session: Session;
  day: Day;
  later: State;
}) {
  const nextIsDeload = isDeload(later) && !session.deload;
  const rows = useMemo(
    () =>
      day.slots.map((slot) => {
        const target = prescribe(slot, later);
        const isHurt = hurt(session, slot);
        const delta = targetDeltaLabel(
          session,
          slot,
          target,
          nextIsDeload,
          isHurt,
        );
        return { slot, target, isHurt, delta };
      }),
    [day.slots, later, session, nextIsDeload],
  );

  const upCount = rows.filter((t) => t.delta?.tone === "up").length;
  const nextHint = nextIsDeload
    ? DELOAD
    : upCount > 0
      ? `${plural(upCount, "target")} up`
      : undefined;

  return (
    <Section title={`Next ${day.name}`} hint={nextHint}>
      <div className="fl-card fl-changes">
        {rows.map(({ slot, target, isHurt, delta }) => (
          <details className="fl-target fl-change" key={slot.id} open={isHurt}>
            <summary onClick={unfold}>
              <span className="fl-change-name">
                <strong>{exercise(slot.exerciseId).name}</strong>
                <span className="fl-change-sub">
                  {delta && (
                    <>
                      <span className={`fl-change-tag is-${delta.tone}`}>
                        {delta.text}
                      </span>
                      <span aria-hidden> · </span>
                    </>
                  )}
                  <span className="fl-why-label">Why</span>
                </span>
              </span>
              <TargetFigures target={target} id={slot.exerciseId} always />
              <DisclosureChevron className="fl-disclosure-chevron" />
            </summary>
            <div className="nt-body">
              <p className="nt-lead">{effortText(target)}</p>
              <Reason text={target.reason} />
            </div>
          </details>
        ))}
      </div>
    </Section>
  );
});

/** The top set of every lift, and what changed since last time. */
const BestSets = memo(function BestSets({ session }: { session: Session }) {
  const { state } = useApp();
  const bestRows = useMemo(() => {
    const ids = [
      ...new Set(session.entries.map((entry) => entry.slot.exerciseId)),
    ];
    return ids.map((id) => {
      const now = trend([session], id).at(0);
      const partialOnly =
        !now &&
        session.entries.some(
          (e) =>
            e.slot.exerciseId === id &&
            e.sets.some((s) => isLogged(s) && s.partial),
        );
      const before = previousPoint(state.history, session, id);
      const sameCtx =
        now && before ? sameWorkContext(before.session, session, id) : false;
      const rawDelta =
        now && before && sameCtx ? change(before.top, now.top) : null;
      return {
        id,
        name: exercise(id).name,
        now,
        partialOnly,
        hasComparison: !!(now && before && !session.deload),
        sameCtx,
        rawDelta,
      };
    });
  }, [state.history, session]);

  // Said once above the list, so that only what changed stands out in it.
  const same = bestRows.filter(
    ({ hasComparison, rawDelta }) =>
      hasComparison && rawDelta === "Same top set",
  ).length;
  const sameText = !same
    ? undefined
    : same === bestRows.length
      ? "Same as last time"
      : `${same} unchanged`;

  return (
    <>
      <Section title="Best sets" hint={sameText}>
        <ul className="fl-card fl-best">
          {bestRows.map(
            ({
              id,
              name,
              now,
              partialOnly,
              hasComparison,
              sameCtx,
              rawDelta,
            }) => (
              <li key={id}>
                <span className="fl-best-name">{name}</span>
                <span className="fl-figures">
                  {now ? (
                    <SetFigures set={now.top} id={id} />
                  ) : (
                    <span
                      className={`fl-none ${partialOnly ? "is-partial" : "is-skipped"}`}
                    >
                      {partialOnly ? "Partial" : "Skipped"}
                    </span>
                  )}
                  {hasComparison && rawDelta !== "Same top set" && (
                    <small
                      className={
                        !sameCtx
                          ? "fl-delta-new"
                          : rawDelta?.startsWith("+")
                            ? "fl-delta-up"
                            : undefined
                      }
                    >
                      {sameCtx ? rawDelta : "New comparison"}
                    </small>
                  )}
                </span>
              </li>
            ),
          )}
        </ul>
      </Section>

      <button
        className="fl-line-link fl-summary-all"
        onClick={() => go("session", session.id)}
      >
        <span>See every set</span>
        <DisclosureChevron />
      </button>
    </>
  );
});

/** "11 workouts finished, 1 skipped" */
function blockText(sessions: Session[]): string {
  const skipped = sessions.filter(isSkipped).length;
  const finished = sessions.length - skipped;
  if (!finished) return `${plural(skipped, "workout")} skipped`;
  return `${plural(finished, "workout")} finished${skipped ? `, ${skipped} skipped` : ""}`;
}

/** Straight after a workout: what happened, what is next, then best sets and next targets. */
export function Summary({ session }: { session: Session }) {
  const { state } = useApp();
  const day = useMemo(
    () => state.plan.days.find((d) => d.id === session.dayId),
    [state.plan.days, session.dayId],
  );
  const later = useMemo(
    () => (day ? whenNext(state, day) : null),
    [state, day],
  );
  const next = useMemo(
    () => state.plan.days.find((d) => d.id === state.nextDayId),
    [state.plan.days, state.nextDayId],
  );
  const stats = useMemo(() => sessionStats(session), [session]);
  const cautions = useMemo(
    () => discomfortFlags(session, day, later),
    [session, day, later],
  );
  // The first frame after Finish says that it is finished, and what is next.
  // The lists below that follow in the two frames after it, so that none of
  // the three is late. Someone who comes back finds the best sets in place.
  const [step, setStep] = useState(() => (here().move === "task" ? 0 : 1));
  useEffect(() => {
    if (step > 1) return;
    const id = requestAnimationFrame(() => setStep(step + 1));
    return () => cancelAnimationFrame(id);
  }, [step]);

  const weekday =
    next && state.plan.profile.schedule?.[state.plan.days.indexOf(next)];
  const nextMinutes = useMemo(
    () =>
      next && !state.blockComplete
        ? Math.round(dayMinutes(scheduledDay(state, next)))
        : null,
    [next, state],
  );
  const week = session.deload
    ? DELOAD
    : `Week ${session.pass}${session.blockId === state.blockId ? ` of ${totalPasses(state)}` : ""}`;
  const finished = finishedText(session);
  const fullFinish = stats.logged >= stats.planned && stats.planned > 0;

  return (
    <Screen
      className="fl-summary"
      eyebrow={`${dateText(at(session), true)} · ${week}${finished ? ` · ${finished}` : ""}`}
      title={summaryTitle(session.name, isSkipped(session))}
      footer={
        <button className="fl-primary" onClick={() => leave("today")}>
          Done
        </button>
      }
    >
      <p className={`fl-facts-line${fullFinish ? " is-full" : ""}`}>
        {fullFinish && (
          <span className="fl-done-mark" aria-hidden>
            <Check size={14} strokeWidth={3} />
          </span>
        )}
        {fullFinish ? (
          <Fact value={stats.logged}>
            {stats.logged === 1 ? "set" : "sets"}
          </Fact>
        ) : (
          <Fact value={stats.logged}>
            of <b>{stats.planned}</b> {stats.planned === 1 ? "set" : "sets"}{" "}
            logged
          </Fact>
        )}
        {stats.minutes !== null && (
          <>
            <span className="fl-facts-sep" aria-hidden>
              ·
            </span>
            <Fact value={stats.minutes}>min</Fact>
          </>
        )}
      </p>
      <SetTicks entries={session.entries} />

      {cautions.length > 0 && (
        <section className="fl-caution-card" aria-label="Discomfort reported">
          <div className="fl-caution-head">
            <AlertTriangle size={18} strokeWidth={2} aria-hidden />
            <h2>Discomfort reported</h2>
          </div>
          <div className="fl-caution-items">
            {cautions.map((item) => (
              <div key={item.key} className="fl-caution-item">
                <strong>{item.name}</strong>
                <Reason text={item.reason} />
              </div>
            ))}
          </div>
        </section>
      )}

      {state.blockComplete ? (
        <section
          className="fl-card fl-nextup-card is-complete"
          aria-label="Block complete"
        >
          <div className="fl-nextup-copy">
            <span className="fl-nextup-kicker">Block complete</span>
            <strong>
              {blockText(
                state.history.filter((s) => s.blockId === state.blockId),
              )}
            </strong>
            <span className="fl-nextup-meta">
              Start your next block from Today when ready.
            </span>
          </div>
        </section>
      ) : (
        next && (
          <section className="fl-card fl-nextup-card" aria-label="Next workout">
            <div className="fl-nextup-copy">
              <span className="fl-nextup-kicker">
                Next workout
                <span className="fl-sr"> · </span>
              </span>
              <strong>{next.name}</strong>
              <span className="fl-nextup-meta">
                {weekday
                  ? `Planned for ${weekdayName(weekday.weekday)} · `
                  : ""}
                {plural(next.slots.length, "exercise")}
              </span>
            </div>
            <span className="fl-figure">
              {nextMinutes} <span className="fl-unit">min</span>
            </span>
          </section>
        )
      )}

      <Offers />

      {/* A skipped workout has none. */}
      {step > 0 && !isSkipped(session) && <BestSets session={session} />}

      {day && later && step > 1 && (
        <NextTargets session={session} day={day} later={later} />
      )}
    </Screen>
  );
}

/**
 * The summary, laid out where nobody sees or hears it, and gone again before
 * the next frame. See `warmSummary`.
 */
export function Rehearsal({
  state,
  onDone,
}: {
  state: State;
  onDone: () => void;
}) {
  const app = useApp();
  const context = useMemo(() => ({ ...app, state }), [app, state]);
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    void stage.current!.offsetHeight;
    onDone();
  }, [onDone]);
  const session = state.history[state.history.length - 1];
  const day = state.plan.days.find((d) => d.id === session.dayId);
  const later = day && whenNext(state, day);
  return createPortal(
    <div
      ref={stage}
      aria-hidden
      style={{
        position: "fixed",
        inset: 0,
        visibility: "hidden",
        contain: "strict",
      }}
    >
      <Context.Provider value={context}>
        <Summary session={session} />
        <BestSets session={session} />
        {day && later && (
          <NextTargets session={session} day={day} later={later} />
        )}
      </Context.Provider>
    </div>,
    document.body,
  );
}
