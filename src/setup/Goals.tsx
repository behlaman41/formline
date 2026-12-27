import {
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
  TriangleAlert,
} from "lucide-react";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { loadable } from "../app/loadable";
import {
  equipment,
  exercises,
  muscles,
  type Accessory,
  type Muscle,
  type Priority,
  type Profile,
  type VolumeLevel,
} from "../model";
import { eligibleExercises } from "../planning/dose";
import type { RecentTraining } from "../planning/recent";
import {
  canAllowCutAdditions,
  clearCutOptIn,
  muscleNames,
  musclesProblem,
  reconcileGoal,
  setGoal,
} from "./edit";
import {
  accessoryNames,
  assumedAccessories,
  equipmentNames,
  exercisesFor,
  relevantAccessories,
  restores,
  setupSummary,
  type Confirmed,
} from "./equipment";
import { GoalGlyph, Segments, Sheet } from "./parts";
import { seedSchedule, withoutSchedule } from "./schedule";
import { applyExtraMinutes } from "./volume-meta";
import WeekFields from "./WeekFields";

const VolumePicker = loadable(() => import("./VolumePicker"), { inline: true });
const OtherVolume = loadable(() => import("./OtherVolume"), { inline: true });

const goals: { id: Profile["goal"]; name: string; text: string }[] = [
  {
    id: "balanced",
    name: "Balanced growth",
    text: "Spread the work across every muscle you train.",
  },
  {
    id: "specialize",
    name: "Specialize",
    text: "Give a few muscles more work across the week.",
  },
  {
    id: "maintain",
    name: "Maintain",
    text: "Hold what you have with fewer sets.",
  },
];

const levels: { value: Priority; label: string; long: string }[] = [
  { value: "emphasize", label: "Focus", long: "Focus" },
  { value: "grow", label: "Grow", long: "Grow" },
  { value: "maintain", label: "Hold", long: "Hold" },
  { value: "off", label: "Off", long: "Off, no direct work" },
];

/** Upper body first, then arms, legs and core. */
const gridOrder: Muscle[] = [
  "chest",
  "back",
  "side_delts",
  "rear_delts",
  "front_delts",
  "traps",
  "biceps",
  "triceps",
  "quads",
  "hamstrings",
  "glutes",
  "calves",
  "abs",
  "forearms",
];

const regions: { name: string; list: Muscle[] }[] = [
  {
    name: "Upper body",
    list: ["chest", "back", "side_delts", "rear_delts", "front_delts", "traps"],
  },
  { name: "Arms", list: ["biceps", "triceps", "forearms"] },
  {
    name: "Legs and core",
    list: ["quads", "hamstrings", "glutes", "calves", "abs"],
  },
];

export const numbers = (list: number[], current: number, unit = "") =>
  [...new Set([...list, current])]
    .sort((a, b) => a - b)
    .map((n) => ({
      value: n,
      label: `${n}`,
      long: n === 1 && unit === "days" ? "1 day" : unit && `${n} ${unit}`,
    }));

const Field = ({
  title,
  aside,
  note,
  headingRef,
  children,
}: {
  title: string;
  aside?: ReactNode;
  note?: string;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}) => (
  <section className="fs-field">
    <div className="fs-field-head">
      <h2 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
        {title}
      </h2>
      {aside && <span className="fs-field-value">{aside}</span>}
    </div>
    {children}
    {note && <p className="fs-note">{note}</p>}
  </section>
);

/** "2 focus, 12 grow", leaving out levels nobody uses. */
const levelSummary = (profile: Profile) =>
  levels
    .map((l) => ({
      label: l.label.toLowerCase(),
      count: muscles.filter((m) => profile.priorities[m] === l.value).length,
    }))
    .filter((l) => l.count)
    .map((l) => `${l.count} ${l.label}`)
    .join(", ");

const focused = (profile: Profile) =>
  gridOrder.filter((m) => profile.priorities[m] === "emphasize");

/** Names the first few, so choosing every muscle still fits the footer. */
function FocusLine({ profile }: { profile: Profile }) {
  const chosen = focused(profile);
  const shown = chosen.length > 3 ? chosen.slice(0, 2) : chosen;
  const more = chosen.length - shown.length;
  return (
    <p className="fs-picked" aria-live="polite">
      {chosen.length ? (
        <>
          Focus ·{" "}
          {shown.map((m, i) => (
            <Fragment key={m}>
              {i > 0 && (i === shown.length - 1 && !more ? " and " : ", ")}
              <b>{muscleNames[m]}</b>
            </Fragment>
          ))}
          {more > 0 && ` and ${more} more`}
        </>
      ) : (
        "No focus muscles chosen."
      )}
    </p>
  );
}

function MuscleStep({
  profile,
  onChange,
}: {
  profile: Profile;
  onChange: (p: Profile) => void;
}) {
  const [adjusting, setAdjusting] = useState(false);
  /** What each muscle was before it became a focus, so a second tap undoes the first. */
  const before = useRef<Partial<Record<Muscle, Priority>>>({});
  const usual: Priority = profile.goal === "maintain" ? "maintain" : "grow";
  const setLevel = (m: Muscle, level: Priority) => {
    const now = profile.priorities[m];
    if (now !== "emphasize") before.current[m] = now;
    onChange({
      ...profile,
      priorities: { ...profile.priorities, [m]: level },
    });
  };
  const toggle = (m: Muscle) =>
    setLevel(
      m,
      profile.priorities[m] === "emphasize"
        ? (before.current[m] ?? usual)
        : "emphasize",
    );
  return (
    <>
      <section className="fs-field">
        <div className="fs-field-head">
          <h2 id="focus-muscles">Priority muscles</h2>
          <span className="fs-count">{focused(profile).length} chosen</span>
        </div>
        <div className="fs-tiles" role="group" aria-labelledby="focus-muscles">
          {gridOrder.map((m) => {
            const level = profile.priorities[m];
            const on = level === "emphasize";
            return (
              <button
                type="button"
                key={m}
                className={`fs-tile ${level === "off" ? "is-off" : ""}`}
                aria-pressed={on}
                onClick={() => toggle(m)}
              >
                {on && <Check size={16} strokeWidth={2.6} aria-hidden="true" />}
                <span>
                  {muscleNames[m]}
                  {!on && level !== usual && (
                    <small>
                      {" "}
                      {levels.find((l) => l.value === level)!.label}
                    </small>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>
      <div className="fs-rows">
        <button
          type="button"
          className="fs-link-row"
          onClick={(event) => {
            // Safari doesn't focus tapped buttons. Give the modal a return target.
            event.currentTarget.focus({ preventScroll: true });
            setAdjusting(true);
          }}
        >
          <span>
            <b>Adjust all muscles</b>
            <small>{levelSummary(profile)}</small>
          </span>
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </div>
      {adjusting && (
        <LevelSheet
          profile={profile}
          onLevel={setLevel}
          onChange={onChange}
          onClose={() => setAdjusting(false)}
        />
      )}
    </>
  );
}

function LevelSheet({
  profile,
  onLevel,
  onChange,
  onClose,
}: {
  profile: Profile;
  onLevel: (m: Muscle, level: Priority) => void;
  onChange: (p: Profile) => void;
  onClose: () => void;
}) {
  const [recent, setRecent] = useState(
    () => Object.keys(profile.recent).length > 0,
  );
  const active = muscles.filter((m) => profile.priorities[m] !== "off");
  const setCount = (m: Muscle, text: string) => {
    const digits = text.replace(/\D/g, "").slice(0, 2);
    const next = { ...profile.recent };
    if (digits) next[m] = Math.min(40, Number(digits));
    else delete next[m];
    onChange({ ...profile, recent: next });
  };
  return (
    <Sheet
      title="All muscles"
      view="levels"
      onClose={onClose}
      footer={
        <button type="button" className="fs-primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <p className="fs-note">
        Focus gets the most work. Hold keeps what you have. Off gets no direct
        work.
      </p>
      {regions.map((r) => (
        <section key={r.name}>
          <h3 className="fs-label">{r.name}</h3>
          {r.list.map((m) => (
            <div className="fs-muscle" key={m}>
              <span>{muscleNames[m]}</span>
              <Segments
                className="is-levels"
                label={`${muscleNames[m]} priority`}
                value={profile.priorities[m]}
                options={levels}
                onChange={(value) => onLevel(m, value)}
              />
            </div>
          ))}
        </section>
      ))}
      <div className="fs-rows">
        <button
          type="button"
          className="fs-link-row"
          aria-expanded={recent}
          onClick={() => setRecent(!recent)}
        >
          <span>
            <b>Recent weekly sets</b>
            <small>
              Optional. If you know what you handle well, the plan starts there.
            </small>
          </span>
          <ChevronRight
            size={22}
            aria-hidden="true"
            className={recent ? "is-open" : ""}
          />
        </button>
        {recent && (
          <div className="fs-recent">
            {active.map((m) => (
              <label key={m}>
                <span>{muscleNames[m]}</span>
                <input
                  inputMode="numeric"
                  autoComplete="off"
                  value={profile.recent[m] ?? ""}
                  placeholder="–"
                  aria-label={`${muscleNames[m]}, sets per week`}
                  onChange={(e) => setCount(m, e.target.value)}
                />
              </label>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}

function AvoidSheet({
  profile,
  onChange,
  onClose,
}: {
  profile: Profile;
  onChange: (p: Profile) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const shown = exercises.filter(
    (x) =>
      (profile.equipment.includes(x.type) || profile.excluded.includes(x.id)) &&
      `${x.name} ${muscleNames[x.muscleGroup]}`.toLowerCase().includes(words),
  );
  const toggle = (id: string) =>
    onChange({
      ...profile,
      excluded: profile.excluded.includes(id)
        ? profile.excluded.filter((x) => x !== id)
        : [...profile.excluded, id],
    });
  return (
    <Sheet
      title="Exercises to avoid"
      view="avoid"
      onClose={onClose}
      footer={
        <button type="button" className="fs-primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <p className="fs-note">
        Checked exercises are never suggested. Leave the rest alone.
      </p>
      <SearchBox value={query} onChange={setQuery} />
      {muscles.map((m) => {
        const list = shown.filter((x) => x.muscleGroup === m);
        return (
          list.length > 0 && (
            <fieldset className="fs-group" key={m}>
              <legend>{muscleNames[m]}</legend>
              <div className="fs-surface">
                {list.map((x) => (
                  <label className="fs-check-row" key={x.id}>
                    <input
                      type="checkbox"
                      checked={profile.excluded.includes(x.id)}
                      onChange={() => toggle(x.id)}
                    />
                    <span>{x.name}</span>
                    <i aria-hidden="true">
                      <Check size={14} strokeWidth={2.6} />
                    </i>
                  </label>
                ))}
              </div>
            </fieldset>
          )
        );
      })}
      {!shown.length && (
        <p className="fs-empty">No exercise matches “{query.trim()}”.</p>
      )}
    </Sheet>
  );
}

function SetupSheet({
  profile,
  onConfirm,
  onClose,
}: {
  profile: Profile;
  onConfirm: (choices: Confirmed) => void;
  onClose: () => void;
}) {
  const shown = relevantAccessories(profile.equipment);
  // A plan that was never asked shows the assumptions, and stores nothing yet.
  const list = profile.accessories ?? assumedAccessories(profile.equipment);
  const has = (a: Accessory) => list.includes(a);
  return (
    <Sheet
      title="Benches, racks and stations"
      view="setup"
      onClose={onClose}
      footer={
        <button
          type="button"
          className="fs-primary"
          onClick={() => {
            onConfirm(Object.fromEntries(shown.map((a) => [a, has(a)])));
            onClose();
          }}
        >
          This is what I have
        </button>
      }
    >
      <p className="fs-note">
        Untick anything you can’t use. Exercises that need it won’t be
        suggested.
      </p>
      <div className="fs-surface fs-setup-list">
        {shown.map((a) => {
          const uses = exercisesFor(a, profile.equipment);
          return (
            <label className="fs-check-row" key={a}>
              <input
                type="checkbox"
                checked={has(a)}
                aria-label={accessoryNames[a]}
                onChange={() => onConfirm({ [a]: !has(a) })}
              />
              <span>
                {accessoryNames[a]}
                <small>
                  For {uses[0].name}
                  {uses.length > 1 && ` and ${uses.length - 1} more`}
                </small>
              </span>
              <i aria-hidden="true">
                <Check size={14} strokeWidth={2.6} />
              </i>
            </label>
          );
        })}
      </div>
    </Sheet>
  );
}

export const SearchBox = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) => (
  <label className="fs-search">
    <Search size={17} aria-hidden="true" />
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Search by exercise or muscle"
      aria-label="Search exercises"
      autoComplete="off"
    />
  </label>
);

const steps = [
  { name: "Goal", title: "Choose your goal", next: "Continue" },
  {
    name: "Priorities",
    title: "Set muscle priorities",
    text: "Tap a muscle to give it more work. Adjust the others below.",
    next: "Continue",
  },
  {
    name: "Time",
    title: "Plan your time",
    text: "Sessions are built to fit, including warm-ups and rest.",
    next: "Continue",
  },
  {
    name: "Equipment",
    title: "Equipment and effort",
    text: "Only exercises you can do will be suggested.",
    next: "",
  },
];

export default function Goals({
  startStep = 0,
  startSection,
  profile,
  confirmed,
  logged,
  usingLogged,
  manualRecent,
  onPickVolume,
  onPickLogged,
  reuseWeights,
  onReuseWeights,
  onChange,
  onConfirm,
  finishLabel,
  error,
  onFinish,
  onLeave,
  leaveLabel,
  onRestore,
}: {
  startStep?: number;
  startSection?: "volume";
  profile: Profile;
  confirmed: Confirmed;
  logged: RecentTraining | null;
  usingLogged: boolean;
  manualRecent: Profile["recent"];
  onPickVolume: (level: VolumeLevel) => void;
  onPickLogged: () => void;
  reuseWeights?: boolean;
  onReuseWeights: (on: boolean) => void;
  onChange: (p: Profile) => void;
  /** Records what someone says they have, or don't have. */
  onConfirm: (choices: Confirmed) => void;
  finishLabel: string;
  error: string | null;
  onFinish: () => void;
  onLeave?: () => void;
  leaveLabel: string;
  onRestore?: () => void;
}) {
  const [step, setStep] = useState(startStep);
  const [tuning, setTuning] = useState(false);
  const [avoiding, setAvoiding] = useState(false);
  const [checking, setChecking] = useState(false);
  const [cleared, setCleared] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const volumeHeading = useRef<HTMLHeadingElement>(null);
  const first = useRef(step);
  useEffect(() => {
    if (first.current !== step) heading.current?.focus();
    first.current = -1;
    // Warm-preload later setup chunks once past the opening screen so step 3
    // and Build my plan open with zero wait.
    if (step >= 1) {
      void VolumePicker.preload().catch(() => {});
      void OtherVolume.preload().catch(() => {});
      void import("./PlanEditor").catch(() => {});
      void import("../planner").catch(() => {});
    }
  }, [step]);
  useEffect(() => {
    if (startSection === "volume" && step === 3 && volumeHeading.current) {
      volumeHeading.current.scrollIntoView({ block: "start" });
      volumeHeading.current.focus({ preventScroll: true });
    }
  }, [startSection, step]);
  const set = (patch: Partial<Profile>) => onChange({ ...profile, ...patch });

  /** Weekdays belong to a day count, so a new count starts them over. */
  const setDays = (days: number) => {
    if (days === profile.days) return;
    setCleared(!!profile.schedule);
    onChange({ ...withoutSchedule(profile), days });
  };

  const trained = muscles.filter((m) => profile.priorities[m] !== "off");
  const gaps =
    step === 3 && profile.equipment.length
      ? trained.filter((m) => !eligibleExercises(profile, m).length)
      : [];
  const problem =
    step === 1
      ? musclesProblem(profile)
      : step === 3 && !profile.equipment.length
        ? "Choose at least one type of equipment."
        : gaps.length === trained.length && gaps.length
          ? "No exercises are left. Add equipment or allow more exercises."
          : null;

  const next = () => {
    if (problem) return;
    if (step === 1) onChange(reconcileGoal(profile));
    if (step < steps.length - 1) setStep(step + 1);
    else onFinish();
  };

  const { title, text } =
    step === 1 && profile.goal === "specialize"
      ? {
          title: "Specialize",
          text: "Pick the muscles you want to focus on. Adjust the others below.",
        }
      : steps[step];

  return (
    <form
      className="fs-page"
      onSubmit={(e) => {
        e.preventDefault();
        next();
      }}
    >
      <header className="fs-nav">
        {step > 0 ? (
          <button
            type="button"
            className="fs-back"
            onClick={() => setStep(step - 1)}
          >
            <ChevronLeft size={22} aria-hidden="true" />
            {steps[step - 1].name}
          </button>
        ) : (
          <span className="fs-brand">Formline</span>
        )}
        <span className="fs-nav-mid">
          Step {step + 1} of {steps.length}
        </span>
        {onLeave && (
          <button type="button" className="fs-action" onClick={onLeave}>
            {leaveLabel}
          </button>
        )}
      </header>
      <div className="fs-progress" aria-hidden="true">
        {steps.map((s, i) => (
          <i key={s.title} className={i <= step ? "is-on" : ""} />
        ))}
      </div>
      <div className="fs-scroll" key={step}>
        <div className="fs-column">
          <h1 className="fs-heading" ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {text && <p className="fs-lead">{text}</p>}

          {step === 0 && (
            <>
              <div
                className="fs-surface fs-goals"
                role="radiogroup"
                aria-label="Goal"
              >
                {goals.map((g) => (
                  <label className="fs-goal" key={g.id}>
                    <input
                      type="radio"
                      name="goal"
                      checked={profile.goal === g.id}
                      onChange={() => onChange(setGoal(profile, g.id))}
                    />
                    <GoalGlyph goal={g.id} />
                    <span>
                      <b>{g.name}</b>
                      <small>{g.text}</small>
                    </span>
                    <i aria-hidden="true">
                      <Check size={13} strokeWidth={3} />
                    </i>
                  </label>
                ))}
              </div>
              {reuseWeights !== undefined && (
                <Field
                  title="Starting weights"
                  note="Your workout history stays either way."
                >
                  <Segments
                    label="Starting weights"
                    value={reuseWeights ? "history" : "manual"}
                    options={[
                      { value: "manual", label: "Choose myself" },
                      { value: "history", label: "Use past lifts" },
                    ]}
                    onChange={(value) => onReuseWeights(value === "history")}
                  />
                </Field>
              )}
              <div className="fs-surface fs-cut">
                <label className="fs-switch-row">
                  <span>
                    <b>I’m in a calorie deficit</b>
                    <small>
                      Sets hold steady by default. You may be offered fewer if
                      the work gets too much.
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={profile.cutting}
                    onChange={(e) =>
                      onChange(
                        clearCutOptIn({
                          ...profile,
                          cutting: e.target.checked,
                        }),
                      )
                    }
                  />
                  <i aria-hidden="true" />
                </label>
                {canAllowCutAdditions(profile) && (
                  <label className="fs-switch-row">
                    <span>
                      <b>Suggest extra sets anyway</b>
                      <small>You approve each one before it’s added.</small>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={!!profile.allowCutAdditions}
                      onChange={(e) =>
                        set({ allowCutAdditions: e.target.checked })
                      }
                    />
                    <i aria-hidden="true" />
                  </label>
                )}
              </div>
            </>
          )}

          {step === 1 && <MuscleStep profile={profile} onChange={onChange} />}

          {step === 2 && (
            <>
              <Field
                title="Workout style"
                note={
                  profile.splitStyle === "focused"
                    ? "Group related lifts into push, pull and leg sessions."
                    : "Mix muscle groups across the week to fit your time."
                }
              >
                <Segments<"focused" | "flexible">
                  label="Workout style"
                  value={profile.splitStyle ?? "flexible"}
                  options={[
                    { value: "focused", label: "Focused" },
                    { value: "flexible", label: "Flexible" },
                  ]}
                  onChange={(splitStyle) => set({ splitStyle })}
                />
              </Field>
              <Field title="Training days a week">
                <Segments
                  label="Training days a week"
                  value={profile.days}
                  options={numbers([2, 3, 4, 5, 6], profile.days, "days")}
                  onChange={setDays}
                />
              </Field>
              {!profile.schedule && (
                <Field
                  title="Time per session"
                  aside={
                    <>
                      <b>{profile.minutes}</b> min
                    </>
                  }
                >
                  <input
                    className="fs-range"
                    type="range"
                    min={20}
                    max={120}
                    step={5}
                    value={profile.minutes}
                    aria-label="Time per session"
                    aria-valuetext={`${profile.minutes} minutes`}
                    style={
                      {
                        "--fill": `${profile.minutes - 20}%`,
                      } as React.CSSProperties
                    }
                    onChange={(e) => set({ minutes: Number(e.target.value) })}
                  />
                  <div className="fs-range-ends" aria-hidden="true">
                    <span>20</span>
                    <span>120</span>
                  </div>
                </Field>
              )}
              <section className="fs-field fs-week">
                <div className="fs-surface">
                  <label className="fs-switch-row">
                    <span>
                      <b>Choose weekdays</b>
                      <small>
                        Optional. Set your real days and a time limit for each.
                      </small>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={!!profile.schedule}
                      onChange={(e) => {
                        setCleared(false);
                        onChange(
                          e.target.checked
                            ? {
                                ...profile,
                                schedule: seedSchedule(
                                  profile.days,
                                  profile.minutes,
                                ),
                              }
                            : withoutSchedule(profile),
                        );
                      }}
                    />
                    <i aria-hidden="true" />
                  </label>
                </div>
                {cleared && (
                  <p className="fs-note" role="status">
                    You changed to {profile.days} days, so your weekdays and
                    their time limits were cleared. Turn this on to choose them
                    again.
                  </p>
                )}
                {profile.schedule && (
                  <WeekFields profile={profile} onChange={onChange} />
                )}
              </section>
              <Field title="Lifting experience">
                <Segments
                  label="Lifting experience"
                  value={profile.experience}
                  options={[
                    { value: "beginner", label: "Beginner" },
                    { value: "intermediate", label: "Intermediate" },
                    { value: "advanced", label: "Advanced" },
                  ]}
                  onChange={(experience) => set({ experience })}
                />
              </Field>
            </>
          )}

          {step === 3 && (
            <>
              <Field title="What can you use?">
                <div className="fs-tiles">
                  {equipment.map((t) => (
                    <label className="fs-tile" key={t}>
                      <input
                        type="checkbox"
                        checked={profile.equipment.includes(t)}
                        onChange={() =>
                          set({
                            equipment: equipment.filter(
                              (x) =>
                                profile.equipment.includes(x) !== (x === t),
                            ),
                          })
                        }
                      />
                      <Check size={16} strokeWidth={2.6} aria-hidden="true" />
                      <span>{equipmentNames[t]}</span>
                    </label>
                  ))}
                </div>
                <div className="fs-rows">
                  {relevantAccessories(profile.equipment).length > 0 && (
                    <button
                      type="button"
                      className="fs-link-row"
                      onClick={(event) => {
                        // WebKit does not focus a tapped button, so the sheet could not return focus.
                        event.currentTarget.focus({ preventScroll: true });
                        setChecking(true);
                      }}
                    >
                      <span>
                        <b>Benches, racks and stations</b>
                        <small>{setupSummary(profile, confirmed)}</small>
                      </span>
                      <ChevronRight size={18} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="fs-link-row"
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      setAvoiding(true);
                    }}
                  >
                    <span>
                      <b>Exercises to avoid</b>
                    </span>
                    <em>{profile.excluded.length || "None"}</em>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </div>
                {gaps.length > 0 && (
                  <p className="fs-alert" role="status">
                    <TriangleAlert size={17} aria-hidden="true" />
                    <span>
                      Nothing here trains{" "}
                      {gaps.map((m) => muscleNames[m].toLowerCase()).join(", ")}
                      .
                      {gaps.map((m) => {
                        const fix = restores(profile, m);
                        return (
                          <span className="fs-fix" key={m}>
                            {muscleNames[m]}:{" "}
                            {fix ? `add ${fix}` : "allow an avoided exercise"}
                          </span>
                        );
                      })}
                    </span>
                  </p>
                )}
              </Field>
              {!problem &&
                (profile.goal === "maintain" ? (
                  <Field
                    title="Training volume"
                    headingRef={volumeHeading}
                    note="Maintenance holds your muscle with the same lower volume at every level."
                  >
                    {null}
                  </Field>
                ) : (
                  <Field title="Training volume" headingRef={volumeHeading}>
                    <VolumePicker
                      profile={profile}
                      manualRecent={manualRecent}
                      logged={logged}
                      usingLogged={usingLogged}
                      onSelectLevel={onPickVolume}
                      onSelectLogged={onPickLogged}
                      onApplyMinutes={(extra) =>
                        onChange(applyExtraMinutes(profile, extra))
                      }
                      onEditTime={() => setStep(2)}
                    />
                  </Field>
                ))}
              {profile.goal === "specialize" && !problem && (
                <Field title="Other muscles">
                  <OtherVolume
                    profile={profile}
                    onChange={(on) => {
                      const { keepOtherVolume: _, ...rest } = profile;
                      onChange(on ? { ...rest, keepOtherVolume: true } : rest);
                    }}
                  />
                </Field>
              )}
              <div className="fs-rows">
                <button
                  type="button"
                  className="fs-link-row"
                  aria-expanded={tuning}
                  onClick={() => setTuning(!tuning)}
                >
                  <span>
                    <b>Effort and block length</b>
                    <small>
                      {profile.rir} in reserve, {profile.buildingPasses}{" "}
                      building weeks
                    </small>
                  </span>
                  <ChevronRight
                    size={22}
                    aria-hidden="true"
                    className={tuning ? "is-open" : ""}
                  />
                </button>
                {tuning && (
                  <div className="fs-tuning">
                    <Field
                      title="Reps left in reserve"
                      note="How many more reps you could do when you stop a set. Two is a good place to start."
                    >
                      <Segments
                        label="Reps left in reserve"
                        value={profile.rir}
                        options={numbers([1, 2, 3], profile.rir, "in reserve")}
                        onChange={(rir) => set({ rir })}
                      />
                    </Field>
                    <Field
                      title="Building weeks"
                      note="A lighter week follows. You can move or skip it later."
                    >
                      <Segments
                        label="Building weeks"
                        value={profile.buildingPasses}
                        options={numbers(
                          [3, 4, 5, 6],
                          profile.buildingPasses,
                          "weeks",
                        )}
                        onChange={(buildingPasses) => set({ buildingPasses })}
                      />
                    </Field>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <footer className="fs-foot">
        <div className="fs-column">
          {problem || error ? (
            <p className="fs-problem" role="alert">
              {problem || error}
            </p>
          ) : (
            step === 1 && <FocusLine profile={profile} />
          )}
          <button type="submit" className="fs-primary" disabled={!!problem}>
            {steps[step].next || finishLabel}
          </button>
          {step === 0 && onRestore && (
            <button type="button" className="fs-quiet" onClick={onRestore}>
              Restore a backup
            </button>
          )}
        </div>
      </footer>
      {checking && (
        <SetupSheet
          profile={profile}
          onConfirm={onConfirm}
          onClose={() => setChecking(false)}
        />
      )}
      {avoiding && (
        <AvoidSheet
          profile={profile}
          onChange={onChange}
          onClose={() => setAvoiding(false)}
        />
      )}
    </form>
  );
}
