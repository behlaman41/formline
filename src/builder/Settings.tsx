import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import {
  equipment,
  exercise,
  exercises,
  muscles,
  volumeLevels,
  type Muscle,
  type Plan,
  type Priority,
  type Profile,
} from "../model";
import { withExperience } from "../planning/levels";
import {
  canAllowCutAdditions,
  clearCutOptIn,
  clearOtherVolume,
  goalNames,
  muscleNames,
} from "../setup/edit";
import {
  accessoryNames,
  assumedAccessories,
  equipmentNames,
  exercisesFor,
  relevantAccessories,
} from "../setup/equipment";
import { numbers } from "../setup/Goals";
import {
  minuteOptions,
  moveToWeekday,
  setDayMinutes,
  weekdays,
  withoutSchedule,
} from "../setup/schedule";
import { volumeNames } from "../setup/volume-meta";
import { Mark, SwitchRow } from "../ui/marks";
import { Segments } from "../ui/Segmented";
import { Sheet } from "../ui/Sheet";
import Slider from "../ui/Slider";
import {
  counted,
  moveDraftDay,
  startWeekdays,
  type BuilderProps,
} from "./model";
import {
  levelNames,
  listed,
  lower,
  plural,
  prioritySummary,
  ruledOut,
  setPriority,
  toggleAccessory,
  toggleEquipment,
} from "./week-facts";
import "./week-view.css";

type View = "main" | "muscles" | "stations" | "avoid";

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
const levels = (["emphasize", "grow", "maintain", "off"] as const).map(
  (value): { value: Priority; label: string; long: string } => ({
    value,
    label: levelNames[value],
    long: value === "off" ? "Off, no direct work" : levelNames[value],
  }),
);

export function Field({
  title,
  aside,
  note,
  children,
}: {
  title: string;
  aside?: ReactNode;
  note?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="bs-field" aria-labelledby={id}>
      <div className="bs-head">
        <h3 id={id}>{title}</h3>
        {aside}
      </div>
      {children}
      {note && <p className="bs-note">{note}</p>}
    </section>
  );
}

const LinkRow = ({
  title,
  value,
  onClick,
}: {
  title: string;
  value: string;
  onClick: () => void;
}) => (
  <button type="button" className="bw-row" onClick={onClick}>
    <span className="ui-row-text">
      <b>{title}</b>
      <small>{value}</small>
    </span>
    <ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" />
  </button>
);

function Pick({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: number;
  options: { value: number; label: string }[];
  onChange: (value: number) => void;
}) {
  return (
    <span className="bs-select" data-press>
      <select
        className="ui-input"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown size={16} aria-hidden="true" />
    </span>
  );
}

/** One limit for every day. The week is only counted again on release. */
function Minutes({
  value,
  onChange,
}: {
  value: number;
  onChange: (minutes: number) => void;
}) {
  const [shown, setShown] = useState<number | null>(null);
  return (
    <Field
      title="Time per workout"
      note="Includes warm-up and rest."
      aside={
        <span className="bs-minutes" aria-hidden="true">
          <b>{shown ?? value}</b> min
        </span>
      }
    >
      <Slider
        min={20}
        max={120}
        step={5}
        value={value}
        label="Time per workout"
        valueText={(minutes) => `${minutes} minutes`}
        ends={["20", "120"]}
        onPreview={setShown}
        onChange={(minutes) => {
          setShown(null);
          onChange(minutes);
        }}
      />
    </Field>
  );
}

/**
 * What the advice is measured against. Nothing here adds, drops or swaps a
 * lift. Choosing a weekday is the one thing that can change which day is first.
 */
export default function Settings({
  draft,
  update,
  onClose,
  onBack,
}: BuilderProps & {
  onClose: () => void;
  /** Set when it was opened from another sheet. */
  onBack?: () => void;
}) {
  const [view, setView] = useState<View>("main");
  const { plan } = draft;
  const { profile } = plan;

  const setPlan = (next: Plan) => {
    if (next !== plan) update({ ...draft, plan: next });
  };
  const setProfile = (next: Profile) => {
    if (next !== profile) setPlan({ ...plan, profile: next });
  };
  const set = (patch: Partial<Profile>) => setProfile({ ...profile, ...patch });

  const back = () => setView("main");
  const done = (
    <button
      type="button"
      className="ui-primary"
      onClick={view === "main" ? onClose : back}
    >
      Done
    </button>
  );

  if (view === "muscles")
    return (
      <Sheet
        title="Muscle priorities"
        view="muscles"
        onClose={onClose}
        onBack={back}
        footer={done}
      >
        <Priorities profile={profile} onChange={setProfile} />
      </Sheet>
    );

  if (view === "stations") {
    // One that was never asked about shows what is assumed, and stores nothing.
    const shown = profile.accessories ?? assumedAccessories(profile.equipment);
    return (
      <Sheet
        title="Benches, racks and stations"
        view="stations"
        onClose={onClose}
        onBack={back}
        footer={done}
      >
        <p className="bs-note">Untick anything you can’t use.</p>
        <div className="bs-surface">
          {relevantAccessories(profile.equipment).map((item) => {
            const [first, ...rest] = exercisesFor(item, profile.equipment);
            return (
              <label className="ui-check-row" key={item}>
                <input
                  type="checkbox"
                  checked={shown.includes(item)}
                  onChange={() =>
                    setProfile(toggleAccessory(profile, item, shown))
                  }
                />
                <span className="ui-row-text">
                  <b>{accessoryNames[item]}</b>
                  <small>
                    For {first.name}
                    {rest.length > 0 && ` and ${rest.length} more`}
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

  if (view === "avoid")
    return (
      <Sheet
        title="Lifts to avoid"
        view="avoid"
        onClose={onClose}
        onBack={back}
        footer={done}
      >
        <Avoid profile={profile} onChange={setProfile} />
      </Sheet>
    );

  const out = ruledOut(counted(plan)).map((id) => exercise(id).name);
  const { schedule } = profile;
  const maintain = profile.goal === "maintain";
  const stations = relevantAccessories(profile.equipment);
  const owned = profile.accessories ?? assumedAccessories(profile.equipment);
  return (
    <Sheet
      title="Training settings"
      view="main"
      onClose={onClose}
      onBack={onBack}
      footer={done}
    >
      <p className="bs-note">These change the advice. Your lifts stay.</p>

      <Field title="Equipment">
        <div className="ui-chips">
          {equipment.map((type) => (
            <label className="ui-chip" key={type}>
              <input
                type="checkbox"
                checked={profile.equipment.includes(type)}
                onChange={() => setProfile(toggleEquipment(profile, type))}
              />
              <Mark />
              <span>{equipmentNames[type]}</span>
            </label>
          ))}
        </div>
        {/* Its line is always there, so nothing below it jumps. */}
        <p className="bs-out" role="status">
          {out.length > 0
            ? `${out.length > 2 ? `${out[0]} and ${out.length - 1} more lifts` : listed(out)} ${out.length === 1 ? "doesn’t" : "don’t"} fit these settings. Still in your split.`
            : ""}
        </p>
        <div className="bw-rows">
          {stations.length > 0 && (
            <LinkRow
              title="Benches, racks and stations"
              value={`${stations.filter((a) => owned.includes(a)).length} of ${stations.length}`}
              onClick={() => setView("stations")}
            />
          )}
          <LinkRow
            title="Lifts to avoid"
            value={
              profile.excluded.length
                ? plural(profile.excluded.length, "lift")
                : "None"
            }
            onClick={() => setView("avoid")}
          />
        </div>
      </Field>

      {!schedule && (
        <Minutes
          value={profile.minutes}
          onChange={(minutes) => set({ minutes })}
        />
      )}
      <section className="bs-field" aria-label="Weekdays">
        <div className="bs-surface">
          <SwitchRow
            title="Choose weekdays"
            note={
              schedule
                ? "A missed day waits. It never becomes a backlog."
                : "Without them, train on any days in this order."
            }
            checked={!!schedule}
            onChange={(on) =>
              setPlan(
                on
                  ? startWeekdays(plan)
                  : { ...plan, profile: withoutSchedule(profile) },
              )
            }
          />
          {schedule &&
            plan.days.map((day, i) => (
              <div className="bs-day" key={day.id}>
                <b>{day.name}</b>
                <span>
                  <Pick
                    label={`Weekday for ${day.name}`}
                    value={schedule[i]?.weekday ?? 0}
                    options={weekdays.map(([, short], value) => ({
                      value,
                      label: short,
                    }))}
                    onChange={(weekday) => {
                      const next = moveToWeekday(plan, day.id, weekday);
                      // Names that only count the days follow the new order.
                      if (next !== plan)
                        update(
                          moveDraftDay(
                            { ...draft, plan: next },
                            next.days[0].id,
                            0,
                          ),
                        );
                    }}
                  />
                  <Pick
                    label={`Time limit for ${day.name}`}
                    value={schedule[i]?.minutes ?? profile.minutes}
                    options={minuteOptions(
                      schedule[i]?.minutes ?? profile.minutes,
                    ).map((value) => ({ value, label: `${value} min` }))}
                    onChange={(minutes) =>
                      setPlan(setDayMinutes(plan, day.id, minutes))
                    }
                  />
                </span>
              </div>
            ))}
        </div>
      </section>

      <Field title="Goal">
        <div className="bw-rows">
          <LinkRow
            title={goalNames[profile.goal]}
            value={prioritySummary(profile)}
            onClick={() => setView("muscles")}
          />
        </div>
      </Field>

      {!maintain && (
        <Field
          title="Starting volume"
          note="Sets the weekly number each muscle is compared with."
        >
          <Segments
            label="Starting volume"
            value={profile.volume ?? "lean"}
            options={volumeLevels.map((value) => ({
              value,
              label: volumeNames[value],
            }))}
            onChange={(volume) => set({ volume })}
          />
        </Field>
      )}
      <Field title="Lifting experience">
        <Segments
          className="is-long"
          label="Lifting experience"
          value={profile.experience}
          options={[
            { value: "beginner", label: "Beginner" },
            { value: "intermediate", label: "Intermediate" },
            { value: "advanced", label: "Advanced" },
          ]}
          onChange={(experience) =>
            setProfile(withExperience(profile, experience))
          }
        />
      </Field>

      <section className="bs-field" aria-label="Recovery">
        <div className="bs-surface">
          <SwitchRow
            title="I’m in a calorie deficit"
            note="Extra sets are off by default."
            checked={profile.cutting}
            onChange={(cutting) =>
              setProfile(clearCutOptIn({ ...profile, cutting }))
            }
          />
          {canAllowCutAdditions(profile) && (
            <SwitchRow
              title="Suggest extra sets anyway"
              note="You approve each one before it’s added."
              checked={!!profile.allowCutAdditions}
              onChange={(allowCutAdditions) => set({ allowCutAdditions })}
            />
          )}
          {profile.goal === "specialize" && (
            <SwitchRow
              title="Full volume for other muscles"
              note="Otherwise they start a little lower to make room."
              checked={!!profile.keepOtherVolume}
              onChange={(keepOtherVolume) =>
                setProfile(clearOtherVolume({ ...profile, keepOtherVolume }))
              }
            />
          )}
        </div>
      </section>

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
      <Field title="Building weeks" note="A lighter week follows.">
        <Segments
          label="Building weeks"
          value={profile.buildingPasses}
          options={numbers([3, 4, 5, 6], profile.buildingPasses, "weeks")}
          onChange={(buildingPasses) => set({ buildingPasses })}
        />
      </Field>
    </Sheet>
  );
}

function Priorities({
  profile,
  onChange,
}: {
  profile: Profile;
  onChange: (profile: Profile) => void;
}) {
  const [last, setLast] = useState<Muscle | null>(null);
  const active = muscles.filter((m) => profile.priorities[m] !== "off");
  const setRecent = (muscle: Muscle, text: string) => {
    const digits = text.replace(/\D/g, "").slice(0, 2);
    const { [muscle]: _, ...recent } = profile.recent;
    onChange({
      ...profile,
      recent: digits
        ? { ...recent, [muscle]: Math.min(40, Number(digits)) }
        : recent,
    });
  };
  return (
    <>
      <p className="bs-note">
        Focus expects the most work. Hold keeps what you have. Off expects no
        direct work.
      </p>
      {regions.map(({ name, list }) => (
        <section className="bs-region" key={name}>
          <h3>{name}</h3>
          {list.map((muscle) => (
            <div className="bs-muscle" key={muscle}>
              <span>
                {muscleNames[muscle]}
                {last === muscle && active.length === 1 && (
                  <small role="alert">Keep at least one muscle</small>
                )}
              </span>
              <Segments
                label={`${muscleNames[muscle]} priority`}
                value={profile.priorities[muscle]}
                options={levels}
                onChange={(level) => {
                  const next = setPriority(profile, muscle, level);
                  setLast(next === profile ? muscle : null);
                  if (next !== profile) onChange(next);
                }}
              />
            </div>
          ))}
        </section>
      ))}
      <section className="bs-region">
        <h3>Recent weekly sets</h3>
        <p className="bs-note">
          Optional. Fill in what you did lately to start from there.
        </p>
        <div className="bs-recent">
          {active.map((muscle) => (
            <label key={muscle}>
              <span>{muscleNames[muscle]}</span>
              <input
                className="ui-input"
                inputMode="numeric"
                autoComplete="off"
                placeholder="–"
                aria-label={`Recent ${lower(muscle)} sets per week`}
                value={profile.recent[muscle] ?? ""}
                onChange={(event) => setRecent(muscle, event.target.value)}
              />
            </label>
          ))}
        </div>
      </section>
    </>
  );
}

function Avoid({
  profile,
  onChange,
}: {
  profile: Profile;
  onChange: (profile: Profile) => void;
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
    <>
      <p className="bs-note">
        Checked lifts are left out of the lists. One already in your split
        stays.
      </p>
      <input
        className="ui-input bs-search"
        type="search"
        aria-label="Search lifts to avoid"
        placeholder="Lift or muscle"
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {muscles.map((muscle) => {
        const list = shown.filter((x) => x.muscleGroup === muscle);
        return (
          list.length > 0 && (
            <section className="bs-region" key={muscle}>
              <h3>{muscleNames[muscle]}</h3>
              <div className="bs-surface">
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
            </section>
          )
        );
      })}
      {!shown.length && (
        <p className="bs-note" role="status">
          No lift matches.
        </p>
      )}
    </>
  );
}
