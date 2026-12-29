import { ChevronRight, Repeat2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  dayLimit,
  exercise,
  type Day,
  type Muscle,
  type State,
} from "../model";
import { helpedMuscles, overlaps } from "../movements";
import { NewPlan } from "../builder/Start";
import { allowAgain } from "../plan-swap";
import { Notes, Rows } from "../notes";
import { CHOSEN_REASON } from "../planning/dose";
import { isGeneratedName } from "../planning/explain";
import { EDITED_REASON } from "../setup/edit";
import {
  DayTime,
  placeOf,
  Reasons,
  timeFacts,
  usePlanWarnings,
} from "../setup/plan-facts";
import { volumeSummary } from "../setup/volume-meta";
import { StatusAt } from "../ui/InlineStatus";
import { useKept } from "../ui/pane";
import { useApp } from "./context";
import {
  muscleName,
  plural,
  setsPerMuscle,
  totalPasses,
  usualMinutes,
} from "./data";
import { DeloadSheet } from "./Deload";
import { go } from "./route";
import { Screen } from "./Screen";
import { SwapSheet } from "./SwapSheet";
import { Section } from "./ui";
import "./plan.css";

const goals = {
  balanced: "Balanced growth",
  specialize: "Priority muscles",
  maintain: "Maintenance",
};

/** The goal, unless the name of the plan already says it. */
function goalLine({ name, profile }: State["plan"]): string | null {
  if (isGeneratedName(profile, name)) return null;
  const goal = goals[profile.goal];
  const said = name.toLowerCase().includes(goal.toLowerCase());
  if (profile.cutting) return said ? "While cutting" : `${goal}, while cutting`;
  return said ? null : goal;
}

const Turn = () => (
  <ChevronRight className="pl-turn" size={18} strokeWidth={1.8} aria-hidden />
);

function ContributingWork({ days, chosen }: { days: Day[]; chosen: boolean }) {
  const sources = new Map<Muscle, Map<string, number>>();
  for (const day of days)
    for (const slot of day.slots) {
      for (const muscle of (chosen ? helpedMuscles : overlaps)(
        slot.exerciseId,
      )) {
        const lifts = sources.get(muscle) ?? new Map<string, number>();
        lifts.set(
          slot.exerciseId,
          (lifts.get(slot.exerciseId) ?? 0) + slot.sets,
        );
        sources.set(muscle, lifts);
      }
    }
  if (!sources.size) return null;
  const totals = Array.from(sources, ([muscle, lifts]) => ({
    muscle,
    lifts,
    count: [...lifts.values()].reduce((a, b) => a + b, 0),
  })).sort((a, b) => b.count - a.count);
  return (
    <Section title="Also trained">
      <p className="fl-hint">
        These lifts help. Their sets are not in the totals above.
      </p>
      <div className="fl-card">
        {totals.map(({ muscle, lifts, count }) => (
          <details className="fl-target" key={muscle}>
            <summary>
              <span className="fl-row-text">
                <strong>{muscleName(muscle)}</strong>
              </span>
              <span className="fl-num">{plural(count, "set")}</span>
              <Turn />
            </summary>
            <div className="nt-body">
              <Rows
                rows={[...lifts].map(([id, n]) => ({
                  key: id,
                  name: (
                    <>
                      {exercise(id).name}
                      <span className="fl-sr"> · </span>
                    </>
                  ),
                  value: plural(n, "set"),
                }))}
              />
            </div>
          </details>
        ))}
      </div>
    </Section>
  );
}

/** Left out by a swap or in the plan's setup. Allowed again from here. */
function Avoided({ ids }: { ids: string[] }) {
  const { act } = useApp();
  /** Allowed a moment ago. It keeps its place for the way back. */
  const [gone, setGone] = useState<{ id: string; index: number } | null>(null);
  const vacant = gone && !ids.includes(gone.id);
  const rows = vacant
    ? [...ids.slice(0, gone.index), gone.id, ...ids.slice(gone.index)]
    : ids;

  if (!rows.length) return null;
  return (
    <details className="fl-target pl-fold pl-avoids">
      <summary>
        <strong>Exercises you avoid · {ids.length || "None"}</strong>
        <Turn />
      </summary>
      <ul className="nt-body fl-list" aria-label="Exercises you avoid">
        {rows.map((id, index) => {
          const { name } = exercise(id);
          const here = ids.includes(id);
          return (
            <li className={here ? "fl-avoided" : undefined} key={id}>
              {here && (
                <div className="pl-avoid">
                  <span>{name}</span>
                  <button
                    type="button"
                    className="ui-quiet"
                    aria-label={`Allow ${name} again`}
                    onClick={() => {
                      setGone({ id, index });
                      act(
                        `${name} can be suggested again`,
                        (s) => allowAgain(s, id),
                        undefined,
                        `avoid:${id}`,
                      );
                    }}
                  >
                    Allow again
                  </button>
                </div>
              )}
              <StatusAt
                key="status"
                at={`avoid:${id}`}
                vacated={!here}
                // Back on the row, or on its list when it stays allowed.
                returnTo={
                  here
                    ? `[aria-label="Allow ${name} again"]`
                    : ".pl-avoids > summary"
                }
              />
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** Every week of the block, the lighter one lower. Opens deload timing. */
function BlockWeeks({ state }: { state: State }) {
  const [timing, setTiming] = useState(false);
  const count = totalPasses(state);
  const shape = state.skipDeload
    ? "No lighter week"
    : `${state.buildingPasses} building, then 1 lighter`;
  return (
    <section className="pl-block" aria-label="Block">
      <div className="pl-block-head">
        <h2>
          {count}-week block
          {!state.blockComplete && (
            <>
              {" · "}
              <span>Week {state.pass}</span>
            </>
          )}
        </h2>
        {state.blockComplete ? (
          <span>Complete</span>
        ) : (
          <button
            className="ui-quiet"
            onClick={(event) => {
              // WebKit does not focus a tapped button, so the sheet could not return focus.
              event.currentTarget.focus({ preventScroll: true });
              setTiming(true);
            }}
          >
            <span className="fl-sr">Deload timing: </span>
            {shape}
            <ChevronRight size={16} strokeWidth={1.8} aria-hidden />
          </button>
        )}
      </div>
      <ol
        className="pf-weeks"
        style={{
          gridTemplateColumns: `repeat(${Math.min(count, 8)}, minmax(0, 1fr))`,
        }}
      >
        {Array.from({ length: count }, (_, i) => {
          const pass = i + 1;
          const now = !state.blockComplete && pass === state.pass;
          return (
            <li
              key={pass}
              className={[
                pass > state.buildingPasses && "is-light",
                (state.blockComplete || pass < state.pass) && "is-done",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-current={now ? "step" : undefined}
            >
              <span className="fl-sr">Week </span>
              {pass}
              {now && <span className="fl-sr">, now</span>}
            </li>
          );
        })}
      </ol>
      <StatusAt
        at="deload"
        className="pl-deload"
        returnTo=".pl-block-head > button"
      />
      {timing && <DeloadSheet onClose={() => setTiming(false)} />}
    </section>
  );
}

/** What this day took lately, which can differ from the estimate. */
function Usual({
  time,
  limit,
}: {
  time: ReturnType<typeof usualMinutes>;
  limit: number;
}) {
  if (!time) return null;
  return (
    <p className="pl-usual">
      Usually {time.minutes} min over {plural(time.samples, "workout")}.
      {time.minutes >= limit + 5 &&
        " That is over your limit. Move an exercise or edit your plan."}
    </p>
  );
}

/** Until a sheet that leaves is well under way. */
const UNCOVER = 100;

export function PlanView() {
  const { state } = useApp();
  const { plan, baseline, active } = state;
  const warnings = usePlanWarnings(plan);
  const [swapping, setSwapping] = useState<string | null>(null);
  /** The swap sheet has just begun to leave, and still covers most of this. */
  const [uncovering, setUncovering] = useState(false);
  useEffect(() => {
    if (!uncovering) return;
    const timer = setTimeout(() => setUncovering(false), UNCOVER);
    return () => clearTimeout(timer);
  }, [uncovering]);
  const lower = useRef<ReactNode>(null);
  const [replanning, setReplanning] = useState(false);
  const [expanded, setExpanded] = useKept(
    "days",
    () => new Set([state.nextDayId ?? plan.days[0]?.id]),
  );
  // The first time, what is below the workouts comes a moment after them.
  const [whole, setWhole] = useKept("whole", false);
  useEffect(() => {
    const timer = setTimeout(() => setWhole(true), 60);
    return () => clearTimeout(timer);
  }, [setWhole]);
  const edited = useMemo(
    () =>
      plan.reasons.includes(EDITED_REASON) ||
      JSON.stringify(plan.days) !== JSON.stringify(baseline.days),
    [plan, baseline],
  );
  const chosen = plan.reasons.includes(CHOSEN_REASON);
  const { start, sets, most, usual } = useMemo(() => {
    const list = [...setsPerMuscle(plan.days, chosen)].sort(
      (a, b) => b[1] - a[1],
    );
    return {
      start: setsPerMuscle(baseline.days, chosen),
      sets: list,
      most: Math.max(...list.map(([, n]) => n)),
      usual: plan.days.map((day) => usualMinutes(day, state.history)),
    };
  }, [plan, baseline, chosen, state.history]);
  const facts = [timeFacts(plan), volumeSummary(plan), goalLine(plan)].filter(
    (line) => line !== null,
  );
  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (!next.delete(id)) next.add(id);
    setExpanded(next);
  };

  // What follows the workouts comes just after them, so that the frame in which
  // the sheet leaves only draws what changed. The very same element until then.
  const below: ReactNode =
    uncovering && lower.current ? (
      lower.current
    ) : (
      <>
        {warnings.length > 0 && (
          <details className="fl-target pl-fold">
            <summary>
              <strong>Plan notes · {warnings.length}</strong>
              <Turn />
            </summary>
            <div className="nt-body">
              <Notes items={warnings} />
            </div>
          </details>
        )}
        {plan.reasons.length > 0 && (
          <details className="fl-target pl-fold">
            <summary>
              <strong>Why this split?</strong>
              <Turn />
            </summary>
            <div className="nt-body">
              <Reasons plan={plan} edited={edited} />
            </div>
          </details>
        )}

        <Avoided ids={plan.profile.excluded} />

        <Section title="Direct sets per week">
          <ul className="fl-card pl-muscles">
            {sets.map(([muscle, count]) => {
              const delta = count - (start.get(muscle) ?? 0);
              return (
                <li key={muscle}>
                  <span>{muscleName(muscle)}</span>
                  <span className="pl-meter" aria-hidden>
                    <span style={{ width: `${(count / most) * 100}%` }} />
                  </span>
                  <span className="fl-num">
                    {count}
                    {delta !== 0 && (
                      <small>
                        {" "}
                        {delta > 0 ? "up" : "down"} {Math.abs(delta)}
                      </small>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </Section>

        <ContributingWork days={plan.days} chosen={chosen} />
      </>
    );
  useEffect(() => void (lower.current = below));

  return (
    <Screen title={plan.name} className="fl-plan">
      <div className="pl-facts">
        {facts.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <div className="pl-actions">
        <button
          className="ui-secondary"
          aria-label="Edit plan and goals"
          disabled={!!active}
          onClick={() => go("edit")}
        >
          Edit plan
        </button>
        <button
          className="ui-secondary"
          disabled={!!active}
          onClick={() => setReplanning(true)}
        >
          New plan
        </button>
      </div>
      {active && (
        <p className="pl-locked">Finish this workout to edit your plan.</p>
      )}

      <BlockWeeks state={state} />

      <section className="pl-days" aria-label="Workouts">
        <h2>Workouts</h2>
        {plan.days.map((day, index) => {
          const open = expanded.has(day.id);
          return (
            <div className="fl-day" key={day.id} data-item={day.id}>
              <h3>
                <button
                  className="pl-day"
                  aria-expanded={open}
                  onClick={() => toggle(day.id)}
                >
                  <span className="pf-place">
                    <span aria-hidden>{placeOf(plan, index)}</span>
                    <span className="fl-sr">{placeOf(plan, index, true)}</span>
                  </span>{" "}
                  <span className="pl-day-text">
                    <span className="fl-day-name">{day.name}</span>{" "}
                    <small>{plural(day.slots.length, "exercise")}</small>
                  </span>{" "}
                  <DayTime plan={plan} day={day} />
                  <Turn />
                </button>
              </h3>
              {open && (
                <div className="pl-day-body">
                  <ul role="list">
                    {day.slots.map((slot) => {
                      const { name } = exercise(slot.exerciseId);
                      return (
                        <li key={slot.id}>
                          <span>{name}</span>
                          <span className="fl-num">
                            {plural(slot.sets, "set")}
                          </span>
                          <button
                            type="button"
                            className="fl-icon"
                            aria-haspopup="dialog"
                            aria-label={`Swap ${name}`}
                            onClick={(event) => {
                              event.currentTarget.focus({
                                preventScroll: true,
                              });
                              setSwapping(slot.id);
                            }}
                          >
                            <Repeat2 size={18} strokeWidth={1.8} aria-hidden />
                          </button>
                          <StatusAt
                            at={`slot:${slot.id}`}
                            className="pl-status"
                          />
                        </li>
                      );
                    })}
                  </ul>
                  <Usual time={usual[index]} limit={dayLimit(plan, day)} />
                </div>
              )}
            </div>
          );
        })}
      </section>

      {replanning && !active && (
        <NewPlan
          state={state}
          body={`Saving it ends this block and replaces upcoming workouts. Your ${plural(state.history.length, "logged workout")} will stay in history.`}
          onClose={() => setReplanning(false)}
        />
      )}
      {swapping && (
        <SwapSheet
          slotId={swapping}
          prefer="always"
          onClose={() => {
            setSwapping(null);
            setUncovering(true);
          }}
        />
      )}

      {whole && below}
    </Screen>
  );
}
