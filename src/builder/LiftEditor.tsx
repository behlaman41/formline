import { ChevronDown, ChevronRight, Repeat2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  dayLimit,
  muscles,
  type Exercise,
  type Muscle,
  type Profile,
} from "../model";
import { MAX_SLOT_SETS, eligibleExercises, plural } from "../planning/dose";
import { MAX_SETS, muscleNames, patchSlot } from "../setup/edit";
import { equipmentNames, hiddenBySetup, rankSwaps } from "../setup/equipment";
import { Stepper } from "../setup/parts";
import { Sheet } from "../ui/Sheet";
import { cueOf } from "./descriptions";
import { blocked, library, search } from "./lifts";
import { LiftStatus, tellChange, useLastChange } from "./LiftStatus";
import { LongTitle } from "./LongTitle";
import {
  moveLift,
  removeLift,
  swapLift,
  type BuilderProps,
  type Draft,
} from "./model";
import { compareMoves, type Destination } from "./moves";
import {
  changeOf,
  findSlot,
  liftOf,
  minutesOf,
  nameOf,
  range,
  readStep,
  stepText,
  weekSets,
} from "./slot-edits";
import { lower } from "./week-facts";
import "./day.css";

type View = "lift" | "swap" | "move";

/** One number a set changes, and what it was. Its room never changes. */
function Fact({
  title,
  value,
  was,
  unit,
  note,
  over,
}: {
  title: string;
  value: string;
  /** Only while it differs. */
  was?: string;
  unit: string;
  note: string;
  over?: boolean;
}) {
  return (
    <div className="be-fact">
      <span className="be-fact-title">{title}</span>
      <span className="be-fact-value">
        <b>{value}</b> {unit}
      </span>
      <small className={over ? "is-over" : undefined}>
        {[was && `was ${was}`, note].filter(Boolean).join(" · ")}
      </small>
    </div>
  );
}

const JOINS: Record<Destination["kind"], string> = {
  empty: ", the first on this day",
  same: ", new on this day",
  legs: ", new on a leg day",
  upper: ", new on an upper-body day",
};

/** One day with everything that changes there. A tap makes the move. */
function DayRow({
  to: { day, number, taken, minutes, limit, sets, kind, effects, pick },
  muscle,
  onPick,
}: {
  to: Destination;
  muscle: Muscle;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className="be-row be-day"
      disabled={taken}
      onClick={onPick}
    >
      <span className="be-day-number">{number}</span>
      <span className="ui-row-text">
        <b>{day.name}</b>
        {pick && (
          <small className="be-pick">
            {pick === "match" ? "Good match" : "Most room"}
          </small>
        )}
        {taken ? (
          <small>Already has this lift</small>
        ) : (
          <>
            <small>
              {minutes.was > 0 && `~${minutes.was} → `}~{minutes.now} min
              {"\u00a0"}·{" "}
              {minutes.now > limit ? (
                <em>
                  {minutes.now - limit} over your {limit}
                </em>
              ) : (
                `${limit} limit`
              )}
            </small>
            <small>
              {muscleNames[muscle]} {sets.was} → {plural(sets.now, "set")}
              {!sets.was && JOINS[kind]}
            </small>
            {effects.map((text) => (
              <small key={text}>{text}</small>
            ))}
          </>
        )}
      </span>
      {!taken && <ChevronRight size={18} strokeWidth={1.8} aria-hidden />}
    </button>
  );
}

/** One lift that a tap puts in the place of another. */
export function LiftRow({
  lift,
  note,
  step,
  cue,
  off,
  onPick,
}: {
  lift: Exercise;
  note: ReactNode;
  /** What becomes of a weight step set by hand. */
  step?: string;
  /** What it looks like, for someone who is looking for a name. */
  cue?: string;
  off?: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" className="be-row" disabled={off} onClick={onPick}>
      <span className="ui-row-text">
        <b>{lift.name}</b>
        <small>{note}</small>
        {step && <small>{step}</small>}
        {cue && <span className="be-cue">{cue}</span>}
      </span>
      {!off && <Repeat2 size={18} strokeWidth={1.8} aria-hidden />}
    </button>
  );
}

/** The library, for a name that is not in it. Suggests no lift by itself. */
function Library({
  profile,
  taken,
  onPick,
}: {
  profile: Profile;
  taken: (id: string) => boolean;
  onPick: (id: string) => void;
}) {
  const [muscle, setMuscle] = useState<Muscle | "all">("all");
  const [query, setQuery] = useState("");
  const found = query.trim() ? search(profile, query) : null;
  const inside = (x: Exercise) => muscle === "all" || x.muscleGroup === muscle;
  const groups = library(profile)
    .map((group) => ({
      muscle: group.muscle,
      lifts: (found
        ? found.lifts.filter((x) => x.muscleGroup === group.muscle)
        : group.lifts
      ).filter(inside),
    }))
    .filter(({ lifts }) => lifts.length > 0);
  const missing = found?.blocked.filter((x) => inside(x.exercise)) ?? [];
  return (
    <>
      <div className="be-find">
        <input
          className="ui-input"
          type="search"
          aria-label="Search the library"
          placeholder="Search"
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <span className="be-select">
          <select
            className="ui-input"
            aria-label="Muscle"
            value={muscle}
            onChange={(e) => setMuscle(e.target.value as Muscle | "all")}
          >
            <option value="all">All muscles</option>
            {muscles.map((m) => (
              <option key={m} value={m}>
                {muscleNames[m]}
              </option>
            ))}
          </select>
          <ChevronDown size={17} aria-hidden />
        </span>
      </div>
      {groups.map(({ muscle: m, lifts }) => (
        <section key={m} aria-label={muscleNames[m]}>
          <h3 className="be-label">{muscleNames[m]}</h3>
          {lifts.map((x) => (
            <LiftRow
              key={x.id}
              lift={x}
              off={taken(x.id)}
              note={
                taken(x.id)
                  ? "Already on this day"
                  : `${range(x)} · ${equipmentNames[x.type]}`
              }
              cue={found ? cueOf(x.id) : undefined}
              onPick={() => onPick(x.id)}
            />
          ))}
        </section>
      ))}
      {missing.length > 0 && (
        <section aria-label="Not available">
          <h3 className="be-label">Not available</h3>
          {missing.map(({ exercise: x, reason }) => (
            <LiftRow
              key={x.id}
              lift={x}
              off
              note={reason}
              cue={cueOf(x.id)}
              onPick={() => {}}
            />
          ))}
        </section>
      )}
      {!groups.length && !missing.length && (
        <p className="be-note" role="status">
          No lift matches.
        </p>
      )}
    </>
  );
}

/**
 * One lift of the draft. Sets and the weight step are only a preview until Done.
 * Every other choice counts at once, together with that preview, and can be
 * undone. A screen that shows a `LiftStatus` passes `onChanged`, and the sheet
 * goes. Without it the sheet stays, because the way back is only there.
 */
export default function LiftEditor({
  draft,
  update,
  slotId,
  start = "lift",
  onClose,
  onBack,
  onChanged,
}: BuilderProps & {
  slotId: string;
  /** What it opens with. */
  start?: "lift" | "move";
  onClose: () => void;
  /** Where Back leads from what it opened with. */
  onBack?: () => void;
  /** The screen behind says what changed. Called right before the change. */
  onChanged?: () => void;
}) {
  const id = useId();
  const [view, setView] = useState<View>(start);
  const [sets, setSets] = useState<number | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [here, setHere] = useState(false);
  const last = useLastChange();
  const said = here && last?.at === slotId ? last : null;
  const stepInput = useRef<HTMLInputElement>(null);

  const found = findSlot(draft.plan, slotId);
  // It can go while this is open. What was said about it stays readable.
  const over = !found && !said;
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (over) close.current();
  }, [over]);

  const status = (
    <LiftStatus
      draft={draft}
      update={update}
      at={here ? slotId : ""}
      className="be-status"
    />
  );

  if (!found)
    return said ? (
      <Sheet
        title="Lift removed"
        onClose={onClose}
        footer={
          <button type="button" className="ui-primary" onClick={onClose}>
            Done
          </button>
        }
      >
        {status}
      </Sheet>
    ) : null;

  const { day, slot } = found;
  const { plan } = draft;
  const lift = liftOf(slot);
  const name = nameOf(draft, slot);

  /** Saves one change and leaves, unless its way back is only here. */
  const commit = (next: Draft, text: string, leaves = !!onChanged) => {
    if (next === draft) return onClose();
    tellChange(changeOf(draft, next, { text, at: slotId, dayId: day.id }));
    onChanged?.();
    update(next);
    if (leaves) return onClose();
    setSets(null);
    setStep(null);
    setHere(true);
    setView("lift");
  };
  const remove = () => commit(removeLift(draft, slotId), `${name} removed`);

  if (!lift)
    return (
      <Sheet
        title={name}
        view="match"
        onClose={onClose}
        onBack={onBack}
        footer={
          <button
            type="button"
            className="ui-secondary be-remove"
            onClick={remove}
          >
            Remove from {day.name}
          </button>
        }
      >
        <LongTitle>{name}</LongTitle>
        {status}
        <p className="be-note">
          Not in the library, so its sets and time are not counted. Choose the
          lift you will do instead, or remove it.
        </p>
        <Library
          profile={plan.profile}
          taken={(x) => day.slots.some((s) => s.exerciseId === x)}
          onPick={(x) =>
            commit(swapLift(draft, slotId, x), `Replaced “${name}”`)
          }
        />
      </Sheet>
    );

  const standard = lift.loadIncrement;
  const current = `${slot.increment ?? standard}`;
  const typed = step ?? current;
  const read =
    step === null ? { increment: slot.increment } : readStep(step, standard);
  const now = sets ?? slot.sets;
  const adjusted =
    now !== slot.sets || (read && read.increment !== slot.increment);
  /** The draft with what the sheet shows, still unsaved. */
  const preview: Draft = adjusted
    ? {
        ...draft,
        plan: patchSlot(plan, day.id, slotId, {
          sets: now,
          increment: read ? read.increment : slot.increment,
        }),
      }
    : draft;

  const muscle = lift.muscleGroup;
  const limit = dayLimit(plan, day);
  const [week, wasWeek] = [
    weekSets(preview.plan, muscle),
    weekSets(plan, muscle),
  ];
  const [minutes, wasMinutes] = [
    minutesOf(preview.plan, day.id),
    minutesOf(plan, day.id),
  ];

  /** What is not saved yet, in words. */
  const pending = [
    now !== slot.sets && `${plural(now, "set")}, was ${slot.sets}`,
    read &&
      read.increment !== slot.increment &&
      `${read.increment ?? standard} kg weight step`,
  ].filter(Boolean);
  const done = () => {
    if (read) return commit(preview, pending.join(" · "), true);
    setWrong(true);
    stepInput.current?.focus();
  };

  /** The week for its muscle, and its day with this many minutes. */
  const facts = (minutes: number) => (
    <div className="be-facts" role="status">
      <Fact
        title={muscleNames[muscle]}
        value={`${week}`}
        unit={week === 1 ? "set" : "sets"}
        was={week === wasWeek ? undefined : `${wasWeek}`}
        note="this week"
      />
      <Fact
        title={day.name}
        value={`~${minutes}`}
        unit="min"
        was={minutes === wasMinutes ? undefined : `~${wasMinutes}`}
        note={minutes > limit ? `${minutes - limit} over` : `${limit} limit`}
        over={minutes > limit}
      />
    </div>
  );

  if (view === "swap") {
    const swaps = rankSwaps(lift.id, eligibleExercises(plan.profile, muscle));
    const hidden = hiddenBySetup(plan.profile, muscle, lift.id);
    const groups = [
      { title: "Same movement", items: swaps.filter((x) => x.close) },
      { title: "Different movement", items: swaps.filter((x) => !x.close) },
    ];
    // Set by hand here, or else in the draft. The next lift takes over neither.
    const own = read?.increment ?? slot.increment;
    const saved = own === slot.increment ? undefined : slot.increment;
    return (
      <Sheet
        title={`Swap ${name}`}
        view="swap"
        onClose={onClose}
        onBack={() => setView("lift")}
      >
        {groups.map(
          ({ title, items }) =>
            items.length > 0 && (
              <section key={title} aria-label={title}>
                <h3 className="be-label">{title}</h3>
                {items.map(({ exercise: x }) => {
                  const taken = day.slots.some((s) => s.exerciseId === x.id);
                  return (
                    <LiftRow
                      key={x.id}
                      lift={x}
                      off={taken}
                      note={
                        taken
                          ? `Already on ${day.name}`
                          : `${now} × ${range(x)} · ${equipmentNames[x.type]}`
                      }
                      step={
                        taken || own === undefined
                          ? undefined
                          : stepText({ was: own, saved, now: x.loadIncrement })
                      }
                      onPick={() =>
                        commit(
                          swapLift(preview, slotId, x.id),
                          `Replaced ${name}`,
                        )
                      }
                    />
                  );
                })}
              </section>
            ),
        )}
        {!swaps.length && (
          <p className="be-note">
            Nothing else in your equipment trains{" "}
            {muscleNames[muscle].toLowerCase()} directly.
          </p>
        )}
        {hidden > 0 && (
          <p className="be-note">
            {hidden} close {hidden === 1 ? "match" : "matches"} hidden by your
            equipment.
          </p>
        )}
      </Sheet>
    );
  }

  if (view === "move") {
    const { from, to } = compareMoves(draft, preview, slotId)!;
    return (
      <Sheet
        title={`Move ${name}`}
        view="move"
        onClose={onClose}
        onBack={start === "move" ? onBack : () => setView("lift")}
      >
        {facts(from.minutes.now)}
        <p className="be-note">
          {day.name} goes from {from.sets.was} to {from.sets.now} direct{" "}
          {lower(muscle)} sets
          {day.slots.length === 1 && " and has no lift left"}. {name} goes last
          on its new day.
          {pending.length > 0 && ` Not saved yet: ${pending.join(" · ")}.`}
        </p>
        <div className="be-days">
          {to.map((x) => (
            <DayRow
              key={x.day.id}
              to={x}
              muscle={muscle}
              onPick={() =>
                commit(
                  moveLift(preview, slotId, x.day.id),
                  `${name} moved to ${x.day.name}`,
                )
              }
            />
          ))}
        </div>
      </Sheet>
    );
  }

  const problem = blocked(plan.profile, lift.id);
  const bad = !read && wrong;
  return (
    <Sheet
      title={name}
      view="lift"
      onClose={onClose}
      onBack={onBack}
      footer={
        <button type="button" className="ui-primary" onClick={done}>
          Done
        </button>
      }
    >
      {status}
      <p className="be-cue">{cueOf(lift.id)}</p>
      {facts(minutes)}
      <div className="be-tune be-sets">
        <span className="be-tune-text">
          <b>Sets</b>
          <small>
            {now > MAX_SLOT_SETS
              ? "Consider a second exercise"
              : `1 to ${MAX_SETS}`}
          </small>
        </span>
        <Stepper
          label="Sets"
          value={now}
          min={1}
          max={MAX_SETS}
          onChange={setSets}
        />
      </div>
      <div className="be-tune is-plain">
        <b>Reps</b>
        <span className="be-reps">{range(lift)}</span>
      </div>
      <div className="be-tune">
        <label className="be-tune-text" htmlFor={id}>
          <b>Smallest weight increase</b>
          <small
            id={`${id}-note`}
            className={bad ? "is-bad" : undefined}
            role={bad ? "alert" : undefined}
          >
            {bad
              ? "Enter 0.1 to 50 kg"
              : standard
                ? `Usually ${standard} kg`
                : "Usually none"}
          </small>
        </label>
        <span className="be-kg">
          <input
            id={id}
            ref={stepInput}
            className="ui-input"
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            value={typed}
            aria-invalid={bad || undefined}
            aria-describedby={`${id}-note`}
            onChange={(e) => {
              setStep(e.target.value);
              setWrong(false);
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            onBlur={() => {
              if (!typed.trim()) setStep(`${standard}`);
              setWrong(!read);
            }}
          />
          kg
        </span>
      </div>
      {problem && <p className="be-note is-warning">{problem}.</p>}
      <div className="be-actions">
        <button
          type="button"
          className="ui-secondary"
          onClick={() => setView("swap")}
        >
          Swap
        </button>
        <button
          type="button"
          className="ui-secondary"
          onClick={() => setView("move")}
        >
          Move to day
        </button>
        <button type="button" className="ui-quiet be-remove" onClick={remove}>
          Remove
        </button>
      </div>
    </Sheet>
  );
}
