import { ChevronLeft, ChevronRight, Search, TriangleAlert } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { loadable } from "../app/loadable";
import { here } from "../app/route";
import {
  equipment,
  exercises,
  muscles,
  type Accessory,
  type Muscle,
  type Priority,
  type Profile,
  type TrainingDay,
  type VolumeLevel,
} from "../model";
import { eligibleExercises } from "../planning/dose";
import type { RecentTraining } from "../planning/recent";
import {
  canAllowCutAdditions,
  clearCutOptIn,
  goalNames,
  muscleNames,
  musclesProblem,
  reconcileGoal,
  same,
  setGoal,
} from "./edit";
import {
  accessoryNames,
  assumedAccessories,
  equipmentNames,
  exercisesFor,
  relevantAccessories,
  restores,
  type Confirmed,
} from "./equipment";
import { useFit } from "../ui/pane";
import { canMove, play, watchQuietChange } from "../ui/motion";
import { coverTap } from "../ui/tap";
import { Mark, SwitchRow } from "../ui/marks";
import { Segments } from "../ui/Segmented";
import { templates } from "../builder/starts";
import { defaultVolume } from "../planning/levels";
import TrainingExperience from "./TrainingExperience";
import {
  autoVolume,
  experienceSummary,
  isFirstTimer,
  type ExperienceAnswers,
} from "./experience";
import { GoalGlyph, Sheet } from "./parts";
import { seedSchedule, withoutSchedule } from "./schedule";
import { START } from "./trail";
import { applyExtraMinutes, volumeNames } from "./volume-meta";
import { warmPlannerWorker } from "./worker-client";
import WeekFields from "./WeekFields";
import Slider from "../ui/Slider";

const VolumePicker = loadable(() => import("./VolumePicker"), { inline: true });
const OtherVolume = loadable(() => import("./OtherVolume"), { inline: true });

const goals: { id: Profile["goal"]; name: string; text: string }[] = [
  {
    id: "balanced",
    name: goalNames.balanced,
    text: "Train each muscle evenly.",
  },
  {
    id: "specialize",
    name: goalNames.specialize,
    text: "Give selected muscles more work.",
  },
  {
    id: "maintain",
    name: goalNames.maintain,
    text: "Keep your progress with fewer sets.",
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
  noteClass,
  headingRef,
  children,
}: {
  title: string;
  aside?: ReactNode;
  note?: string;
  noteClass?: string;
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
    {note && (
      <p className={noteClass ? `fs-note ${noteClass}` : "fs-note"}>{note}</p>
    )}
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

/** Concise status for the stations row; full inventory lives in SetupSheet. */
function stationsStatus(
  profile: Profile,
  confirmed: Confirmed,
  shown: Accessory[],
): string {
  if (!profile.accessories) return "Not set";
  const on = shown.filter((a) => profile.accessories!.includes(a));
  if (!on.length) return "None";
  return on.some((a) => confirmed[a] === undefined)
    ? `${on.length} assumed`
    : `${on.length} confirmed`;
}

/** Polite live summary for screen readers without duplicating visible text. */
function selectionSummary(chosen: Muscle[]): string {
  if (!chosen.length) return "0 selected.";
  const shown = chosen.length > 3 ? chosen.slice(0, 2) : chosen;
  const more = chosen.length - shown.length;
  const names = shown
    .map((m, i) =>
      i > 0
        ? `${i === shown.length - 1 && !more ? " and " : ", "}${muscleNames[m]}`
        : muscleNames[m],
    )
    .join("");
  return `${chosen.length} selected: ${names}${more > 0 ? ` and ${more} more` : ""}.`;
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
  const chosen = focused(profile);
  return (
    <>
      <section className="fs-field fs-muscles-field">
        <div className="fs-grid-meta">
          <p className="fs-lead">Tap a muscle to give it more work.</p>
          <span className="fs-count" aria-hidden="true">
            {chosen.length} selected
          </span>
          <p className="fs-sr" role="status" aria-live="polite">
            {selectionSummary(chosen)}
          </p>
        </div>
        <div
          className="ui-chips has-notes"
          role="group"
          aria-label="Priority muscles"
        >
          {gridOrder.map((m) => {
            const level = profile.priorities[m];
            const on = level === "emphasize";
            return (
              <button
                type="button"
                key={m}
                className={`ui-chip ${level === "off" ? "is-off" : ""}`}
                aria-pressed={on}
                onClick={() => toggle(m)}
              >
                <Mark />
                <span className="ui-chip-text">
                  <span>{muscleNames[m]}</span>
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
            <small>Optional</small>
          </span>
          <ChevronRight
            size={22}
            aria-hidden="true"
            className={recent ? "is-open" : ""}
          />
        </button>
        {recent && (
          <div className="fs-recent-wrap">
            <p className="fs-note fs-recent-note">
              Leave blank to use the suggested sets.
            </p>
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
                  <label className="ui-check-row" key={x.id}>
                    <input
                      type="checkbox"
                      checked={profile.excluded.includes(x.id)}
                      onChange={() => toggle(x.id)}
                    />
                    <span className="ui-row-text">
                      <b>{x.name}</b>
                    </span>
                    <Mark shape="square" />
                  </label>
                ))}
              </div>
            </fieldset>
          )
        );
      })}
      {!shown.length && <p className="fs-empty">No matching exercises</p>}
    </Sheet>
  );
}

function SetupSheet({
  profile,
  confirmed,
  onConfirm,
  onClose,
}: {
  profile: Profile;
  confirmed: Confirmed;
  onConfirm: (choices: Confirmed) => void;
  onClose: () => void;
}) {
  const shown = relevantAccessories(profile.equipment);
  // A plan that was never asked shows the assumptions, and stores nothing yet.
  const list = profile.accessories ?? assumedAccessories(profile.equipment);
  const has = (a: Accessory) => list.includes(a);
  const assumed =
    !!profile.accessories &&
    shown.some(
      (a) => profile.accessories!.includes(a) && confirmed[a] === undefined,
    );
  const note = !profile.accessories
    ? "Not set for this plan, so nothing is ruled out. Untick anything you can’t use."
    : assumed
      ? "Assumed for a full gym. Untick anything you can’t use."
      : "Untick anything you can’t use. Exercises that need it won’t be suggested.";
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
      <p className="fs-note">{note}</p>
      <div className="fs-surface fs-setup-list">
        {shown.map((a) => {
          const uses = exercisesFor(a, profile.equipment);
          return (
            <label className="ui-check-row" key={a}>
              <input
                type="checkbox"
                checked={has(a)}
                aria-label={accessoryNames[a]}
                onChange={() => onConfirm({ [a]: !has(a) })}
              />
              <span className="ui-row-text">
                <b>{accessoryNames[a]}</b>
                <small>
                  For {uses[0].name}
                  {uses.length > 1 && ` and ${uses.length - 1} more`}
                </small>
              </span>
              <Mark shape="square" />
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

/** The question has no name of its own, so its Back is only that. */
export const stepName = (step: number) => steps[step]?.name ?? "Back";

const steps: { name: string; title: string; text?: string; next: string }[] = [
  { name: "Goal", title: "Choose your goal", next: "Continue" },
  {
    name: "Priorities",
    title: "Muscle priorities",
    next: "Continue",
  },
  {
    name: "Time",
    title: "Plan your time",
    next: "Continue",
  },
  {
    name: "Equipment",
    title: "Equipment and effort",
    next: "",
  },
];

function TimeSessionField({
  minutes,
  onChange,
}: {
  minutes: number;
  onChange: (minutes: number) => void;
}) {
  const readoutRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (readoutRef.current) readoutRef.current.textContent = String(minutes);
  }, [minutes]);
  return (
    <Field
      title="Time per session"
      note="Includes warm-up and rest."
      aside={
        <span className="fs-time-readout" aria-hidden="true">
          <b ref={readoutRef}>{minutes}</b>
          <span>min</span>
        </span>
      }
    >
      <Slider
        min={20}
        max={120}
        step={5}
        value={minutes}
        label="Time per session"
        valueText={(v) => `${v} minutes`}
        ends={["20", "120"]}
        onPreview={(v) => {
          if (readoutRef.current) readoutRef.current.textContent = String(v);
        }}
        onChange={onChange}
      />
    </Field>
  );
}

const STEP_SHIFT_PX = 18;
const STEP_MOVE_MS = 190;
const STEP_MIN_MS = 70;
const STEP_EASE = "cubic-bezier(0.22, 0.7, 0.2, 1)";

export interface NavAction {
  label: string;
  onClick: () => void;
}

export default function Goals({
  step,
  fromReview = false,
  animateStep = true,
  onStep,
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
  busy = false,
  error,
  onFinish,
  back,
  aside,
  note,
  onRestore,
  question,
  own,
  answers,
  onAnswers,
  autoStyle,
  onStyle,
  volumeChosen,
  onAutoVolume,
  templateName,
  onReleaseTemplate,
  simple = false,
}: {
  step: number;
  /** True when returning to Goals from PlanEditor Review. */
  fromReview?: boolean;
  /** Off when the browser went back or forward: that shows a step at once. */
  animateStep?: boolean;
  onStep: (step: number) => void;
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
  busy?: boolean;
  error: string | null;
  onFinish: () => void;
  /** To whatever came before, by its name. */
  back?: NavAction;
  /** The other way out of this step. */
  aside?: NavAction;
  /** What these steps change, and when. */
  note?: string;
  onRestore?: () => void;
  /** Asked before the first step: how to get a plan. */
  question?: { title: string; text?: string };
  /** The ways to start a plan, shown on the opening question. */
  own?: ReactNode;
  /** A new suggestion asks about training experience on its first step. */
  answers?: ExperienceAnswers;
  onAnswers?: (answers: ExperienceAnswers) => void;
  autoStyle?: boolean;
  onStyle?: (style: Profile["splitStyle"]) => void;
  volumeChosen?: boolean;
  onAutoVolume?: () => void;
  /** A template whose days this suggestion fills. Its day count stays. */
  templateName?: string;
  /** Drops the template and carries on with a personalized split. */
  onReleaseTemplate?: () => void;
  /** Someone who never lifted and wants balance: no priorities step, fewer choices. */
  simple?: boolean;
}) {
  const [tuning, setTuning] = useState(false);
  const [avoiding, setAvoiding] = useState(false);
  const [checking, setChecking] = useState(false);
  const [cleared, setCleared] = useState(false);
  /** Simple path: style and experience folded away until asked for. */
  const [more, setMore] = useState(false);
  /** Simple path: volume is automatic until someone opens it. */
  const [manualVolume, setManualVolume] = useState(startSection === "volume");
  /** The weekdays chosen for each day count, until they are turned off. */
  const chosen = useRef(new Map<number, TrainingDay[]>());
  const [shortfall, setShortfall] = useState<string | null>(null);
  const [volBusy, setVolBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const volumeHeading = useRef<HTMLHeadingElement>(null);
  const stepMidRef = useRef<HTMLSpanElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useFit(scrollRef);
  const bodyRef = useRef<HTMLDivElement>(null);
  const prevStepRef = useRef(step);
  const stepAnimRef = useRef<Animation | null>(null);
  const stepAnimGenRef = useRef(0);
  const first = useRef<number | null>(step);
  const [freshProgress, setFreshProgress] = useState(false);
  useEffect(() => {
    if (!freshProgress) return;
    const stop = () => setFreshProgress(false);
    const onHidden = () => {
      if (document.visibilityState === "hidden") stop();
    };
    const timer = setTimeout(stop, 260);
    const unwatch = watchQuietChange(stop);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      clearTimeout(timer);
      unwatch();
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [freshProgress]);
  useEffect(() => {
    // The question follows the button on Plan, so it is read first there.
    if (first.current !== step || (step === START && here().from === "plan"))
      heading.current?.focus({ preventScroll: true });
    first.current = null;
    // Warm-preload later setup chunks and idle worker thread once past the
    // opening screen so Step 4 and Build my plan open without main-thread stalls.
    if (step >= 1) {
      warmPlannerWorker();
      void VolumePicker.preload().catch(() => {});
      void OtherVolume.preload().catch(() => {});
      void import("./PlanEditor").catch(() => {});
      void import("../planner").catch(() => {});
    }
  }, [step]);
  // Returning from Review glides in from the back edge.
  useLayoutEffect(() => {
    if (!fromReview) return;
    const body = bodyRef.current;
    if (!body) return;
    const ahead = getComputedStyle(body).direction === "rtl" ? -1 : 1;
    const anim = play(
      body,
      [
        { transform: `translate3d(${-16 * ahead}px, 0, 0)`, opacity: 0.2 },
        { transform: "translate3d(0, 0, 0)", opacity: 1 },
      ],
      "--t-move",
      "--e-move",
    );
    return () => anim?.cancel();
    // Only on initial return mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Each step is a screen of its own to whoever taps twice.
  useLayoutEffect(coverTap, [step]);
  useLayoutEffect(() => {
    const prev = prevStepRef.current;
    prevStepRef.current = step;
    const body = bodyRef.current;
    const scroller = scrollRef.current;
    if (prev === step) return;
    if (scroller && !(startSection === "volume" && step === 3)) {
      scroller.scrollTop = 0;
    }
    // The bar comes with the steps, and fills as they begin.
    setFreshProgress(prev === START && animateStep && canMove());
    if (!body || typeof body.animate !== "function") return;

    let currentX = 0;
    const running = stepAnimRef.current;
    if (running && running.playState === "running") {
      try {
        const tf = getComputedStyle(body).transform;
        if (tf && tf !== "none") {
          currentX = new DOMMatrix(tf).m41;
        }
      } catch {
        currentX = 0;
      }
      running.cancel();
    }
    for (const a of body.getAnimations?.() ?? []) a.cancel();
    stepAnimRef.current = null;
    stepAnimGenRef.current += 1;
    const gen = stepAnimGenRef.current;

    if (!animateStep || !canMove()) {
      body.style.willChange = "";
      return;
    }

    const rtl = getComputedStyle(body).direction === "rtl" ? -1 : 1;
    const dir = (step > prev ? 1 : -1) * rtl;
    let fromX = dir * STEP_SHIFT_PX;
    let duration = STEP_MOVE_MS;
    if (running && running.playState !== "finished" && currentX !== 0) {
      if (Math.sign(currentX) === dir) {
        fromX = currentX;
      } else {
        fromX = dir * Math.max(6, STEP_SHIFT_PX - Math.abs(currentX));
      }
      duration = Math.max(
        STEP_MIN_MS,
        Math.min(
          STEP_MOVE_MS,
          Math.round((Math.abs(fromX) / STEP_SHIFT_PX) * STEP_MOVE_MS),
        ),
      );
    }

    body.style.willChange = "transform, opacity";
    const anim = body.animate(
      [
        { transform: `translate3d(${fromX}px, 0, 0)`, opacity: 0.18 },
        {
          transform: `translate3d(${Math.round(fromX * 0.22)}px, 0, 0)`,
          opacity: 1,
          offset: 0.65,
        },
        { transform: "translate3d(0, 0, 0)", opacity: 1 },
      ],
      { duration, easing: STEP_EASE },
    );
    play(
      stepMidRef.current,
      [{ opacity: 0.35 }, { opacity: 1 }],
      150,
      "--e-out",
    );
    stepAnimRef.current = anim;
    const cleanup = () => {
      if (stepAnimGenRef.current !== gen) return;
      stepAnimRef.current = null;
      body.style.willChange = "";
    };
    anim.addEventListener("finish", cleanup, { once: true });
    anim.addEventListener("cancel", cleanup, { once: true });
  }, [step, startSection]);
  useEffect(() => {
    const stopMotion = () => {
      const running = stepAnimRef.current;
      if (running) {
        running.cancel();
        stepAnimRef.current = null;
      }
      if (bodyRef.current) bodyRef.current.style.willChange = "";
    };
    const onVisibility = () => {
      if (document.hidden) stopMotion();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const mq =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const onMotionPref = () => {
      if (mq?.matches) stopMotion();
    };
    mq?.addEventListener?.("change", onMotionPref);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      mq?.removeEventListener?.("change", onMotionPref);
      stopMotion();
    };
  }, []);
  useEffect(() => {
    if (startSection === "volume" && step === 3 && volumeHeading.current) {
      volumeHeading.current.scrollIntoView({ block: "start" });
      volumeHeading.current.focus({ preventScroll: true });
    }
  }, [startSection, step]);
  const set = (patch: Partial<Profile>) => onChange({ ...profile, ...patch });

  /**
   * Weekdays belong to a day count. A new count starts them over, and says so
   * until they are chosen again. On the way back to a count, those chosen for it
   * are there again with their limits.
   */
  const setDays = (days: number) => {
    if (days === profile.days) return;
    if (profile.schedule) chosen.current.set(profile.days, profile.schedule);
    const schedule = chosen.current.get(days);
    setCleared(!schedule && (cleared || !!profile.schedule));
    onChange({
      ...withoutSchedule(profile),
      days,
      ...(schedule && { schedule }),
    });
  };

  const trained = useMemo(
    () => muscles.filter((m) => profile.priorities[m] !== "off"),
    [profile.priorities],
  );
  const accessories = useMemo(
    () => relevantAccessories(profile.equipment),
    [profile.equipment],
  );
  const gaps = useMemo(
    () =>
      step === 3 && profile.equipment.length
        ? trained.filter((m) => !eligibleExercises(profile, m).length)
        : [],
    // Only recompute when exercise eligibility inputs change, not on volume taps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [step, trained, profile.equipment, profile.accessories, profile.excluded],
  );
  /** The steps shown. A history entry on priorities keeps all four. */
  const order = simple && step !== 1 ? [0, 2, 3] : [0, 1, 2, 3];
  const at = order.indexOf(step);
  const lockedDays = templateName
    ? (templates.find((t) => t.name === templateName)?.days.length ??
      profile.days)
    : null;
  const problem =
    step === 1
      ? musclesProblem(profile)
      : step >= 2 && lockedDays && profile.days !== lockedDays
        ? `${templateName} has ${lockedDays} days. Choose ${lockedDays} weekdays, or use a different split.`
        : step === 3 && !profile.equipment.length
          ? "Choose at least one type of equipment."
          : gaps.length === trained.length && gaps.length
            ? "No exercises are left. Add equipment or allow more exercises."
            : null;

  /** Whether the estimating picker is on screen, the only source of a shortfall. */
  const picking =
    step === 3 &&
    !problem &&
    profile.goal !== "maintain" &&
    !templateName &&
    (!simple || manualVolume);
  useEffect(() => {
    if (!picking) {
      setShortfall(null);
      setVolBusy(false);
    }
  }, [picking]);

  const next = () => {
    if (problem) return;
    // Priorities that can't be built from send the simple path through that step.
    const skipping = simple && step === 0;
    if (skipping && musclesProblem(profile)) return onStep(1);
    if (step === 1 || skipping) {
      const reconciled = reconcileGoal(profile);
      if (!same(reconciled, profile)) onChange(reconciled);
    }
    const following = order[at + 1];
    if (following !== undefined) onStep(following);
    else onFinish();
  };

  const starting = step === START;
  const { title, text } = starting
    ? question!
    : step === 1 && profile.goal === "specialize"
      ? {
          title: "Choose your focus",
          text: undefined,
        }
      : steps[step];

  /** A template keeps its layout, so its count and style are not asked. */
  const lock = templateName && (
    <Field
      title={templateName}
      aside={`${lockedDays} days`}
      note="Formline fills these days around your answers. The template sets how many."
    >
      <button
        type="button"
        className="fs-secondary"
        onClick={onReleaseTemplate}
      >
        Use a different split
      </button>
    </Field>
  );
  const styleField = !templateName && (
    <Field
      title="Workout style"
      noteClass="fs-style-note"
      note={
        autoStyle
          ? "Compare layouts for your priorities and available time."
          : profile.splitStyle === "focused"
            ? "Group related lifts into push, pull and leg sessions."
            : "Mix muscle groups across the week to fit your time."
      }
    >
      <Segments<"auto" | "focused" | "flexible">
        label="Workout style"
        value={autoStyle ? "auto" : (profile.splitStyle ?? "flexible")}
        options={[
          ...(onStyle ? [{ value: "auto" as const, label: "Auto" }] : []),
          { value: "focused", label: "Focused" },
          { value: "flexible", label: "Flexible" },
        ]}
        onChange={(value) => {
          const splitStyle = value === "auto" ? undefined : value;
          if (onStyle) onStyle(splitStyle);
          else set({ splitStyle });
        }}
      />
    </Field>
  );
  const experienceField = (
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
  );
  /** Estimates assume a free layout, so a template only offers the levels. */
  const volumeControl = templateName ? (
    <Segments<VolumeLevel>
      label="Training volume"
      value={profile.volume ?? defaultVolume(profile.experience)}
      options={(["lean", "standard", "high"] as const).map((v) => ({
        value: v,
        label: volumeNames[v],
      }))}
      onChange={onPickVolume}
    />
  ) : (
    <VolumePicker
      profile={profile}
      suggestedLevel={
        answers?.duration || answers?.override ? autoVolume(profile) : undefined
      }
      manualRecent={manualRecent}
      logged={logged}
      usingLogged={usingLogged}
      scrollContainer={scrollRef}
      onShortfallChange={setShortfall}
      onCalculatingChange={setVolBusy}
      onSelectLevel={onPickVolume}
      onSelectLogged={onPickLogged}
      onApplyMinutes={(extra) => onChange(applyExtraMinutes(profile, extra))}
      onEditTime={() => onStep(2)}
    />
  );
  const keepOther = (on: boolean) => {
    const { keepOtherVolume: _, ...rest } = profile;
    onChange(on ? { ...rest, keepOtherVolume: true } : rest);
  };
  /** What the answers chose, said once wherever volume is automatic. */
  const summary = onAnswers && answers && experienceSummary(answers, profile);
  const starter =
    answers && isFirstTimer(answers) && !volumeChosen && !usingLogged;
  const volumeNote = templateName
    ? "Set totals for this layout appear on Review, once its days are filled."
    : summary && !simple
      ? `${summary}.${volumeChosen ? " You chose this volume." : ""}`
      : undefined;

  const restore = onRestore && (
    <button type="button" className="fs-quiet fs-restore" onClick={onRestore}>
      Restore a backup
    </button>
  );
  return (
    <form
      className="fs-page"
      onSubmit={(e) => {
        e.preventDefault();
        next();
      }}
    >
      <header className="fs-nav">
        {back ? (
          <button type="button" className="fs-back" onClick={back.onClick}>
            <ChevronLeft size={22} aria-hidden="true" />
            {back.label}
          </button>
        ) : (
          <span className="fs-brand">Formline</span>
        )}
        <span className="fs-nav-mid" ref={stepMidRef}>
          {!starting && `Step ${at + 1} of ${order.length}`}
        </span>
        {aside && (
          <button type="button" className="fs-action" onClick={aside.onClick}>
            {aside.label}
          </button>
        )}
      </header>
      {!starting && (
        <div
          className={`fs-progress ${freshProgress ? "is-entering" : ""}`}
          aria-hidden="true"
        >
          {order.map((s, i) => (
            <i key={steps[s].title} className={i <= at ? "is-on" : ""} />
          ))}
        </div>
      )}
      <div className="fs-scroll" ref={scrollRef}>
        <div
          className={`fs-column fs-step-body ${starting ? "fs-start" : ""}`}
          ref={bodyRef}
        >
          <h1 className="fs-heading" ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {text && <p className="fs-lead">{text}</p>}
          {note && <p className="fs-lead">{note}</p>}

          {starting && (
            <>
              <div className="fs-ways">{own}</div>
              {restore}
            </>
          )}

          {step === 0 && (
            <>
              {lock}
              <div
                className="fs-surface fs-goals"
                role="radiogroup"
                aria-label="Goal"
              >
                {goals.map((g) => (
                  <label className="ui-option fs-goal" key={g.id}>
                    <input
                      type="radio"
                      name="goal"
                      checked={profile.goal === g.id}
                      onChange={() => onChange(setGoal(profile, g.id))}
                    />
                    <GoalGlyph goal={g.id} />
                    <span className="ui-row-text">
                      <b>{g.name}</b>
                      <small>{g.text}</small>
                    </span>
                    <Mark shape="circle" />
                  </label>
                ))}
              </div>
              {onAnswers && answers && (
                <TrainingExperience answers={answers} onChange={onAnswers} />
              )}
              {reuseWeights !== undefined && (
                <Field title="Starting weights" note="Your history stays.">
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
                <SwitchRow
                  title="I’m in a calorie deficit"
                  note="Extra sets are off by default."
                  checked={profile.cutting}
                  onChange={(cutting) =>
                    onChange(clearCutOptIn({ ...profile, cutting }))
                  }
                />
                {canAllowCutAdditions(profile) && (
                  <div className="fs-cut-extra">
                    <SwitchRow
                      title="Suggest extra sets anyway"
                      note="You approve each one before it’s added."
                      checked={!!profile.allowCutAdditions}
                      onChange={(allowCutAdditions) =>
                        set({ allowCutAdditions })
                      }
                    />
                  </div>
                )}
              </div>
            </>
          )}

          {step === 1 && <MuscleStep profile={profile} onChange={onChange} />}

          {step === 2 && (
            <>
              {lock || (
                <Field title="Days per week">
                  <Segments
                    label="Days per week"
                    value={profile.days}
                    options={numbers([2, 3, 4, 5, 6], profile.days, "days")}
                    onChange={setDays}
                  />
                </Field>
              )}
              {/* Above what it swaps, so it stays under the thumb that toggles it. */}
              <section className="fs-field fs-week">
                <div className="fs-surface">
                  <SwitchRow
                    title="Choose weekdays"
                    note="Set your days and a time limit for each."
                    checked={!!profile.schedule}
                    onChange={(on) => {
                      setCleared(false);
                      if (!on) chosen.current.clear();
                      onChange(
                        on
                          ? {
                              ...profile,
                              schedule: seedSchedule(
                                lockedDays ?? profile.days,
                                profile.minutes,
                              ),
                              ...(lockedDays && { days: lockedDays }),
                            }
                          : {
                              ...withoutSchedule(profile),
                              ...(lockedDays && { days: lockedDays }),
                            },
                      );
                    }}
                  />
                </div>
                {cleared && (
                  <p className="fs-note" role="status">
                    Weekdays cleared. Choose them again for {profile.days} days.
                  </p>
                )}
                {profile.schedule && (
                  <div className="fs-week-body">
                    <WeekFields profile={profile} onChange={onChange} />
                    {lockedDays && (
                      <p className="fs-note">
                        {lockedDays === 2
                          ? "To move a day, add the new day first."
                          : "To move a day, turn one off, then turn another on."}
                      </p>
                    )}
                    <p className="fs-note">Includes warm-up and rest.</p>
                  </div>
                )}
              </section>
              {!profile.schedule && (
                <TimeSessionField
                  minutes={profile.minutes}
                  onChange={(minutes) => set({ minutes })}
                />
              )}
              {simple ? (
                <div className="fs-rows">
                  <button
                    type="button"
                    className="fs-link-row"
                    aria-expanded={more}
                    onClick={() => setMore(!more)}
                  >
                    <span>
                      <b>More options</b>
                      <small>Optional</small>
                    </span>
                    <ChevronRight
                      size={22}
                      aria-hidden="true"
                      className={more ? "is-open" : ""}
                    />
                  </button>
                  {more && (
                    <div className="fs-tuning">
                      {styleField}
                      {experienceField}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {styleField}
                  {experienceField}
                </>
              )}
            </>
          )}

          {step === 3 && (
            <>
              {answers && isFirstTimer(answers) && (
                <p className="fs-lead">
                  No strength test or maxes needed. Start light: your next
                  workouts follow the sets you log.
                </p>
              )}
              <Field title="Equipment">
                <div className="ui-chips">
                  {equipment.map((t) => (
                    <label className="ui-chip" key={t}>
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
                      <Mark />
                      <span>{equipmentNames[t]}</span>
                    </label>
                  ))}
                </div>
                <div className="fs-rows">
                  {accessories.length > 0 && (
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
                      </span>
                      <em>{stationsStatus(profile, confirmed, accessories)}</em>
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
                  <Field
                    title="Training volume"
                    headingRef={volumeHeading}
                    note={volumeNote}
                    aside={
                      picking && volBusy ? (
                        <span
                          className="fs-vol-status"
                          role="status"
                          aria-live="polite"
                        >
                          Calculating sets…
                        </span>
                      ) : undefined
                    }
                  >
                    {starter && !manualVolume ? (
                      <>
                        {simple && <p className="fs-note">{summary}.</p>}
                        {/* Opening the levels is not a pick: the automatic
                            one shows as current until another is chosen. */}
                        <button
                          type="button"
                          className="fs-secondary"
                          onClick={() => setManualVolume(true)}
                        >
                          Choose a volume level instead
                        </button>
                      </>
                    ) : starter ? (
                      <>
                        {simple && <p className="fs-note">{summary}.</p>}
                        {volumeControl}
                      </>
                    ) : simple ? (
                      <>
                        <p className="fs-note">
                          Set for you:{" "}
                          {summary ??
                            volumeNames[
                              profile.volume ??
                                defaultVolume(profile.experience)
                            ]}
                          .
                        </p>
                        <div className="fs-rows">
                          <button
                            type="button"
                            className="fs-link-row"
                            aria-expanded={manualVolume}
                            onClick={() => setManualVolume(!manualVolume)}
                          >
                            <span>
                              <b>Choose it myself</b>
                              <small>Lean, Standard or High</small>
                            </span>
                            <ChevronRight
                              size={22}
                              aria-hidden="true"
                              className={manualVolume ? "is-open" : ""}
                            />
                          </button>
                        </div>
                        {manualVolume && volumeControl}
                      </>
                    ) : (
                      volumeControl
                    )}
                    {volumeChosen && onAutoVolume && (
                      <button
                        type="button"
                        className="fs-quiet"
                        onClick={onAutoVolume}
                      >
                        Use automatic volume
                      </button>
                    )}
                    {autoStyle && !templateName && !starter && (
                      <p className="fs-note">
                        Estimates use{" "}
                        {profile.splitStyle === "focused"
                          ? "Focused"
                          : "Flexible"}{" "}
                        workouts. Review compares both styles.
                      </p>
                    )}
                  </Field>
                ))}
              {profile.goal === "specialize" && !problem && (
                <Field title="Other muscles">
                  {templateName ? (
                    <div className="fs-surface">
                      <SwitchRow
                        title="Keep other muscles at full volume"
                        note="Other growing muscles take fewer sets by default."
                        checked={!!profile.keepOtherVolume}
                        onChange={keepOther}
                      />
                    </div>
                  ) : (
                    <OtherVolume profile={profile} onChange={keepOther} />
                  )}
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
                      {profile.rir} RIR · {profile.buildingPasses} building
                      weeks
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
                      note="Reps you could still do when you stop a set."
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
                      note="A lighter week follows."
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
      {!starting && (
        <footer className="fs-foot">
          <div className="fs-column">
            {(problem || error) && (
              <p className="fs-problem" role="alert">
                {problem || error}
              </p>
            )}
            {!problem && !error && step === 3 && shortfall && (
              <p className="fs-foot-shortfall">
                <TriangleAlert size={14} strokeWidth={2.2} aria-hidden="true" />
                <span>{shortfall}</span>
              </p>
            )}
            <button
              type="submit"
              className="fs-primary"
              disabled={!!problem || busy}
              aria-busy={busy || undefined}
            >
              {busy && <i className="ui-spinner" aria-hidden="true" />}
              {busy
                ? finishLabel === "Update plan"
                  ? "Updating plan…"
                  : "Building plan…"
                : steps[step].next || finishLabel}
            </button>
          </div>
        </footer>
      )}
      {checking && (
        <SetupSheet
          profile={profile}
          confirmed={confirmed}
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
