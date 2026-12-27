import { ChevronRight, Repeat2 } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import {
  dayLimit,
  exercise,
  type Day,
  type Muscle,
  type State,
} from "../model";
import { overlaps } from "../movements";
import { allowAgain } from "../plan-swap";
import { More, Notes, Rows } from "../notes";
import { dayMinutes } from "../planning/dose";
import { currentSchedule, planWarnings } from "../planning/explain";
import { DeloadSheet } from "./Deload";
import { useKept } from "../ui/pane";
import { useApp } from "./context";
import {
  muscleName,
  plural,
  setsPerMuscle,
  totalPasses,
  usualMinutes,
  weekdayName,
} from "./data";
import { go } from "./route";
import { EDITED_REASON } from "../setup/edit";
import { volumeSummary } from "../setup/volume-meta";
import { Chevron, Screen } from "./Screen";
import { SwapSheet } from "./SwapSheet";
import { Section } from "./ui";

const goals = {
  balanced: "Balanced growth",
  specialize: "Priority muscles",
  maintain: "Maintenance",
};

const cachedPlanWarnings = new WeakMap<State["plan"], string[]>();
function getPlanWarnings(plan: State["plan"]): string[] {
  let found = cachedPlanWarnings.get(plan);
  if (!found) {
    found = planWarnings(plan);
    cachedPlanWarnings.set(plan, found);
  }
  return found;
}

function ContributingWork({ days }: { days: Day[] }) {
  const sources = new Map<Muscle, Map<string, number>>();
  for (const day of days)
    for (const slot of day.slots) {
      for (const muscle of overlaps(slot.exerciseId)) {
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
        These sets already count toward another muscle. How much they help
        varies by lift.
      </p>
      <div className="fl-card">
        {totals.map(({ muscle, lifts, count }) => (
          <details className="fl-target" key={muscle}>
            <summary>
              <span className="fl-row-text">
                <strong>{muscleName(muscle)}</strong>
              </span>
              <span className="fl-num">{plural(count, "set")}</span>
              <Chevron />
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
  if (!ids.length) return null;
  return (
    <details className="fl-target fl-fold fl-avoided-fold">
      <summary>
        <strong>
          Exercises you avoid{" "}
          <span className="fl-count fl-count-quiet">{ids.length}</span>
        </strong>
        <Chevron />
      </summary>
      <ul className="nt-body fl-list" aria-label="Exercises you avoid">
        {ids.map((id) => (
          <li className="fl-avoided" key={id}>
            <span>{exercise(id).name}</span>
            <button
              type="button"
              className="fl-link"
              aria-label={`Allow ${exercise(id).name} again`}
              onClick={() =>
                act(`${exercise(id).name} can be suggested again`, (s) =>
                  allowAgain(s, id),
                )
              }
            >
              Allow again
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** "60 min available each", or the range when days differ. */
function availability(limits: number[]) {
  const low = Math.min(...limits);
  const high = Math.max(...limits);
  return low === high
    ? `${low} min available${limits.length > 1 ? " each" : ""}`
    : `${low} to ${high} min available`;
}

/** Every week of the block, the lighter one softer. Opens deload timing. */
function BlockWeeks({ state }: { state: State }) {
  const [timing, setTiming] = useState(false);
  const count = totalPasses(state);
  const shape = state.skipDeload
    ? "No lighter week"
    : `${state.buildingPasses} building, then 1 lighter`;
  return (
    <section className="fl-weeks" aria-label="Block">
      <div className="fl-section-head">
        <h2>{count}-week block</h2>
        {state.blockComplete ? (
          <span>Complete</span>
        ) : (
          <button
            className="fl-link"
            onClick={(event) => {
              // WebKit does not focus a tapped button, so the sheet could not return focus.
              event.currentTarget.focus({ preventScroll: true });
              setTiming(true);
            }}
          >
            <span className="fl-sr">Deload timing: </span>
            {shape}
            <ChevronRight size={16} aria-hidden />
          </button>
        )}
      </div>
      <ol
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
              className={pass > state.buildingPasses ? "is-light" : undefined}
              aria-current={now ? "step" : undefined}
            >
              <span className="fl-sr">Week </span>
              {pass}
              {now && <span className="fl-now"> Now</span>}
            </li>
          );
        })}
      </ol>
      {timing && <DeloadSheet onClose={() => setTiming(false)} />}
    </section>
  );
}

function DayTime({ minutes, limit }: { minutes: number; limit: number }) {
  const spare = limit - minutes;
  return (
    <span className="fl-day-time">
      <span className="fl-figure">
        {minutes} <span className="fl-unit">min</span>
      </span>
      {spare < 0 ? (
        <small className="is-tight">{-spare} min over</small>
      ) : spare <= 5 ? (
        <small className="is-tight">Tight, {spare} min spare</small>
      ) : (
        <small>of {limit}</small>
      )}
    </span>
  );
}

export function PlanView() {
  const { state, ask } = useApp();
  const { plan, baseline, active } = state;
  const { schedule } = plan.profile;
  const warnings = useMemo(() => getPlanWarnings(plan), [plan]);
  const [swapping, setSwapping] = useState<string | null>(null);
  const [expanded, setExpanded] = useKept(
    "days",
    () => new Set([state.nextDayId ?? plan.days[0]?.id]),
  );
  const edited = useMemo(
    () =>
      plan.reasons.includes(EDITED_REASON) ||
      JSON.stringify(plan.days) !== JSON.stringify(baseline.days),
    [plan, baseline],
  );
  const { start, sets, most, limits, volumeLine, usualByDay } = useMemo(() => {
    const s = setsPerMuscle(baseline.days);
    const list = [...setsPerMuscle(plan.days)].sort((a, b) => b[1] - a[1]);
    return {
      start: s,
      sets: list,
      most: Math.max(...list.map(([, n]) => n)),
      limits: plan.days.map((day) => dayLimit(plan, day)),
      volumeLine: volumeSummary(plan),
      usualByDay: plan.days.map((day) => usualMinutes(day, state.history)),
    };
  }, [plan, baseline, state.history]);

  return (
    <Screen title={plan.name} className="fl-plan">
      <p className="fl-meta">
        {plural(plan.days.length, "day")} a week, {availability(limits)}
        <br />
        {goals[plan.profile.goal]}
        {plan.profile.cutting && ", while cutting"}
        {volumeLine && (
          <>
            <br />
            {volumeLine}
          </>
        )}
      </p>
      <div className="fl-pair">
        <button
          className="fl-secondary"
          disabled={!!active}
          onClick={() => go("edit")}
        >
          Edit plan and goals
        </button>
        <button
          className="fl-secondary"
          disabled={!!active}
          onClick={() =>
            ask({
              title: "Build a new plan?",
              body: `Saving it ends this block and replaces upcoming workouts. Your ${plural(state.history.length, "logged workout")} will stay in history.`,
              action: "Build a new plan",
              onConfirm: () => go("new"),
            })
          }
        >
          New plan
        </button>
      </div>
      {active && (
        <p className="fl-hint">
          Finish {active.name} before editing the plan. You can still swap an
          exercise below.
        </p>
      )}

      <BlockWeeks state={state} />

      <section className="fl-section" aria-label="Workouts">
        <div className="fl-section-head">
          <h2>Each week</h2>
        </div>
        {schedule && (
          <div className="fl-rhythm" aria-hidden>
            {[..."MTWTFSS"].map((letter, weekday) => (
              <span
                key={weekday}
                className={
                  schedule.some((d) => d.weekday === weekday)
                    ? "is-on"
                    : undefined
                }
              >
                {letter}
              </span>
            ))}
          </div>
        )}
        {plan.days.map((day, index) => {
          const open = expanded.has(day.id);
          const time = usualByDay[index];
          const limit = limits[index];
          const weekday = schedule?.[index]?.weekday;
          const following = schedule?.[index + 1]?.weekday;
          // Rest days only between workouts, and only where the week runs on.
          const rests =
            weekday !== undefined && following !== undefined
              ? Array.from(
                  { length: Math.max(0, following - weekday - 1) },
                  (_, i) => weekday + 1 + i,
                )
              : [];
          return (
            <Fragment key={day.id}>
              <div className="fl-day">
                <h3>
                  <button
                    className="fl-day-head"
                    aria-expanded={open}
                    onClick={() => {
                      const updated = new Set(expanded);
                      if (open) updated.delete(day.id);
                      else updated.add(day.id);
                      setExpanded(updated);
                    }}
                  >
                    <span className="fl-dow" aria-hidden>
                      {weekday === undefined
                        ? index + 1
                        : weekdayName(weekday).slice(0, 3)}
                    </span>
                    <span className="fl-day-text">
                      {weekday !== undefined && (
                        <span className="fl-sr">
                          {weekdayName(weekday)} · {limit} min available{" "}
                        </span>
                      )}
                      <span className="fl-day-name">{day.name}</span>
                      <small>{plural(day.slots.length, "exercise")}</small>
                    </span>
                    <DayTime
                      minutes={Math.round(dayMinutes(day))}
                      limit={limit}
                    />
                    <ChevronRight
                      className="fl-chevron"
                      size={19}
                      aria-hidden
                    />
                  </button>
                </h3>
                {open && (
                  <div className="fl-day-body">
                    <ul>
                      {day.slots.map((slot) => (
                        <li key={slot.id}>
                          <span>{exercise(slot.exerciseId).name}</span>
                          <span className="fl-num">
                            {plural(slot.sets, "set")}
                          </span>
                          <button
                            type="button"
                            className="fl-icon"
                            aria-haspopup="dialog"
                            aria-label={`Swap ${exercise(slot.exerciseId).name}`}
                            onClick={(event) => {
                              event.currentTarget.focus({
                                preventScroll: true,
                              });
                              setSwapping(slot.id);
                            }}
                          >
                            <Repeat2 size={18} aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                    {time && (
                      <p className="fl-hint">
                        Typically {time.minutes} min across {time.samples}{" "}
                        matching workouts.
                        {time.minutes >= limit + 5 &&
                          " This runs over your time limit. You can move an exercise or adjust your plan."}
                      </p>
                    )}
                  </div>
                )}
              </div>
              {rests.map((rest) => (
                <p className="fl-rest" key={rest}>
                  <span>
                    <span aria-hidden>{weekdayName(rest).slice(0, 3)}</span>
                    <span className="fl-sr">{weekdayName(rest)}</span>
                  </span>{" "}
                  Rest
                </p>
              ))}
            </Fragment>
          );
        })}
      </section>

      {swapping && (
        <SwapSheet
          slotId={swapping}
          prefer="always"
          onClose={() => setSwapping(null)}
        />
      )}

      {warnings.length > 0 && (
        <details className="fl-target fl-fold">
          <summary>
            <strong>
              Plan notes <span className="fl-count">{warnings.length}</span>
            </strong>
            <Chevron />
          </summary>
          <div className="nt-body">
            <Notes items={warnings} caution />
          </div>
        </details>
      )}
      {plan.reasons.length > 0 && (
        <details className="fl-target fl-fold">
          <summary>
            <strong>Why this split?</strong>
            <Chevron />
          </summary>
          <div className="nt-body">
            <Notes items={edited ? currentSchedule(plan) : plan.reasons} />
            {edited &&
              plan.reasons.some((reason) => reason !== EDITED_REASON) && (
                <More title="Original suggestion before your edits">
                  <Notes
                    items={plan.reasons.filter((r) => r !== EDITED_REASON)}
                  />
                </More>
              )}
          </div>
        </details>
      )}

      <Avoided ids={plan.profile.excluded} />

      <Section title="Direct sets per week">
        <ul className="fl-card fl-muscles">
          {sets.map(([muscle, count]) => {
            const delta = count - (start.get(muscle) ?? 0);
            return (
              <li key={muscle}>
                <span>{muscleName(muscle)}</span>
                <span className="fl-meter" aria-hidden>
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

      <ContributingWork days={plan.days} />
    </Screen>
  );
}
