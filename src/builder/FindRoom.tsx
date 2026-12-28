import { Check, ChevronRight } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { dayLimit, exercise, exercises, type Muscle } from "../model";
import { eligibleExercises, priorityOf } from "../planning/dose";
import { muscleNames } from "../setup/edit";
import { equipmentNames, restores } from "../setup/equipment";
import { coverTap } from "../ui/Modal";
import { Segments } from "../ui/Segmented";
import { Sheet } from "../ui/Sheet";
import Slider from "../ui/Slider";
import { blocked } from "./lifts";
import { tellChange } from "./LiftStatus";
import { counted, type BuilderProps } from "./model";
import {
  applyRoom,
  findRoom,
  whyNot,
  type Choice,
  type DayChange,
  type LiftChange,
  type Room,
} from "./room";
import { Field } from "./Settings";
import { changeOf, minutesOf, range, type Change } from "./slot-edits";
import { dayFor, levelNames, listed, lower, plural } from "./week-facts";
import "./day.css";
import "./room.css";

type View = "ask" | "lift" | "choices" | "choice";

const Chevron = () => <ChevronRight size={18} strokeWidth={1.8} aria-hidden />;
const minutesText = ({ minutes: { was, now } }: DayChange) =>
  was === now ? `~${now} min, as now` : `~${was} → ~${now} min`;
const kg = (n: number) => (n ? `${n} kg` : "none");
const stepText = ({ was, now }: NonNullable<LiftChange["step"]>) =>
  was === now
    ? ` Weight step ${kg(now)}, as now.`
    : ` Weight step ${kg(was)} → ${kg(now)}.`;
const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

/** Where one lift goes and with how many sets, in one sentence. */
function liftText({
  slot,
  replaces,
  step,
  sets,
  from,
  day,
  place,
  last,
}: LiftChange) {
  const at = `${place}${last ? ", the last" : ""} on ${day.name}`;
  const count = plural(sets.now, "set");
  if (replaces)
    return `Takes the place of ${exercise(replaces).name}, number ${at}. ${count} of ${range(exercise(slot.exerciseId))}.${step ? stepText(step) : ""}`;
  if (!sets.was)
    return `New, number ${at}. ${count} of ${range(exercise(slot.exerciseId))}.`;
  const cut = sets.was !== sets.now && `${sets.was} → ${count}`;
  if (from)
    return `From ${from.name} to number ${at}. ${cut || `Keeps ${count}`}.`;
  return `${cut} on ${day.name}. Stays number ${place}.`;
}

/** One way to do it, with what it costs. Opens the whole change. */
function ChoiceRow({
  choice,
  room,
  onOpen,
}: {
  choice: Choice;
  room: Room;
  onOpen: () => void;
}) {
  const { title, days, muscles, over } = choice;
  const others = muscles.filter((x) => x.muscle !== room.ask.muscle);
  return (
    <button type="button" className="be-row be-day" onClick={onOpen}>
      <span className="ui-row-text">
        <b>{title}</b>
        {days
          .filter((x) => x.changed)
          .map((x) => (
            <small key={x.day.id}>
              {x.day.name} {minutesText(x)}
            </small>
          ))}
        <small>
          {muscles
            .map(
              ({ muscle, sets }) =>
                `${muscleNames[muscle]} ${signed(sets.now - sets.was)}`,
            )
            .join(", ")}
          {!others.length && ". Nothing else loses sets"}
        </small>
        {over > 0 && (
          <small>
            <em>{whyNot(choice, room.ask)}</em>
          </small>
        )}
      </span>
      <Chevron />
    </button>
  );
}

/**
 * Room for more direct work on one day: what someone asks for, a few ways to do
 * it, and one of them in full. The draft changes only with Apply.
 */
export default function FindRoom({
  draft,
  update,
  muscle,
  onApply,
  onSettings,
  onClose,
  onBack,
}: Pick<BuilderProps, "draft" | "update"> & {
  muscle: Muscle;
  /** Called right before the draft changes. */
  onApply: (change: Change) => void;
  onSettings: () => void;
  onClose: () => void;
  onBack: () => void;
}) {
  const { plan } = draft;
  const { profile } = plan;
  const [view, setView] = useState<View>("ask");
  const [dayId, setDayId] = useState(() => dayFor(counted(plan), muscle).id);
  /* Until someone answers, both follow the day. */
  const [minutes, setMinutes] = useState<number | null>(null);
  const [liftId, setLiftId] = useState<string | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const [every, setEvery] = useState(false);
  const [room, setRoom] = useState<Room | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);

  // Rows and buttons come up right where the last tap was.
  useLayoutEffect(coverTap, [view]);

  const what = `Find room for ${lower(muscle)}`;
  const day = plan.days.find((d) => d.id === dayId) ?? plan.days[0];
  const lifts = eligibleExercises(profile, muscle);
  const setsOf = (id: string) =>
    day.slots.find((s) => s.exerciseId === id)?.sets ?? 0;
  const lift =
    lifts.find((x) => x.id === liftId) ??
    lifts.find((x) => !setsOf(x.id)) ??
    lifts[0];

  if (!lift) {
    const need = restores(profile, muscle);
    return (
      <Sheet
        title={what}
        view="room"
        onClose={onClose}
        onBack={onBack}
        footer={
          <button type="button" className="ui-primary" onClick={onSettings}>
            Open settings
          </button>
        }
      >
        <p className="be-note">
          No lift you can use trains {lower(muscle)} directly.{" "}
          {need
            ? `Add ${need}, or allow a lift you avoid.`
            : "Allow a lift you avoid first."}
        </p>
      </Sheet>
    );
  }

  const limit = dayLimit(plan, day);
  const time = minutes ?? Math.min(120, Math.max(20, limit));
  const scope = (ask: { minutes: number; every: boolean }, name: string) =>
    `${ask.minutes} min on ${ask.every ? "every day" : name}`;

  if (view === "lift") {
    const missing = exercises.flatMap((x) => {
      const reason = x.muscleGroup === muscle && blocked(profile, x.id);
      return reason ? [{ x, reason }] : [];
    });
    return (
      <Sheet
        title={`Lifts for ${lower(muscle)}`}
        view="room-lift"
        onClose={onClose}
        onBack={() => setView("ask")}
      >
        {lifts.map((x) => (
          <button
            type="button"
            className="be-row"
            key={x.id}
            aria-pressed={x.id === lift.id}
            onClick={() => {
              setLiftId(x.id);
              setView("ask");
            }}
          >
            <span className="ui-row-text">
              <b>{x.name}</b>
              <small>
                {range(x)} · {equipmentNames[x.type]}
                {setsOf(x.id) > 0 &&
                  ` · ${plural(setsOf(x.id), "set")} on ${day.name} already`}
              </small>
            </span>
            {x.id === lift.id && (
              <Check size={18} strokeWidth={2.2} aria-hidden />
            )}
          </button>
        ))}
        {missing.length > 0 && (
          <section aria-label="Not available">
            <h3 className="be-label">Not available</h3>
            {missing.map(({ x, reason }) => (
              <button type="button" className="be-row" key={x.id} disabled>
                <span className="ui-row-text">
                  <b>{x.name}</b>
                  <small>{reason}</small>
                </span>
              </button>
            ))}
          </section>
        )}
      </Sheet>
    );
  }

  // What was compared no longer counts once the week is another one.
  const current = !!room && !!choice && !!applyRoom(draft, room, choice);

  if (view === "choice" && room && choice) {
    const { ask, uncounted } = room;
    const to = plan.days.find((d) => d.id === ask.dayId)?.name ?? "that day";
    const fits = !choice.over;
    const apply = () => {
      const next = applyRoom(draft, room, choice);
      if (!next) return;
      const change = changeOf(draft, next, {
        text: choice.done,
        at: choice.lifts[0].slot.id,
        dayId: ask.dayId,
      });
      tellChange(change);
      onApply(change);
      update(next);
      onClose();
    };
    return (
      <Sheet
        title={choice.title}
        view="room-choice"
        onClose={onClose}
        onBack={() => setView("choices")}
        footer={
          <div className="fr-pair">
            <button type="button" className="ui-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="ui-primary"
              disabled={!current}
              onClick={apply}
            >
              {fits ? "Apply" : "Apply anyway"}
            </button>
          </div>
        }
      >
        <p className={`be-note ${fits && !uncounted ? "" : "is-warning"}`}>
          {!current
            ? "Your split has changed since. Go back and compare again."
            : !fits
              ? `Doesn’t fit ${scope(ask, to)}. ${whyNot(choice, ask)}`
              : uncounted
                ? `Can’t say if it fits. ${plural(uncounted, "lift")} in this week ${uncounted === 1 ? "isn’t" : "aren’t"} counted yet.`
                : `Fits ${scope(ask, to)}.`}
        </p>
        <h3 className="be-label">Lifts</h3>
        <ul className="fr-list">
          {choice.lifts.map((x) => (
            <li key={x.slot.id}>
              <span className="ui-row-text">
                <b>{exercise(x.slot.exerciseId).name}</b>
                <small>{liftText(x)}</small>
              </span>
            </li>
          ))}
        </ul>
        <h3 className="be-label">Time</h3>
        <ul className="fr-list">
          {choice.days.map((x) => (
            <li key={x.day.id}>
              <span className="ui-row-text">
                <b>{x.day.name}</b>
                <small>{minutesText(x)}</small>
                <small>
                  {x.over.now > 0 && <em>{x.over.now} over · </em>}
                  {x.cap === x.limit
                    ? `${x.limit} limit`
                    : `${x.cap} here, ${x.limit} in your settings`}
                </small>
              </span>
            </li>
          ))}
        </ul>
        <h3 className="be-label">Direct sets per week</h3>
        <ul className="fr-list">
          {choice.muscles.map(({ muscle: m, sets }) => (
            <li key={m}>
              <span className="ui-row-text">
                <b>{muscleNames[m]}</b>
                <small>
                  {sets.was} → {sets.now} · Set to{" "}
                  {levelNames[priorityOf(profile, m)]}
                </small>
              </span>
              <b className="fr-by">{signed(sets.now - sets.was)}</b>
            </li>
          ))}
        </ul>
        {choice.notes.length > 0 && (
          <>
            <h3 className="be-label">Worth knowing</h3>
            {choice.notes.map((text) => (
              <p className="fr-note" key={text}>
                {text}
              </p>
            ))}
          </>
        )}
      </Sheet>
    );
  }

  if (view === "choices" && room) {
    const { ask, uncounted, fits, misses, problem } = room;
    const empty = plan.days.filter(
      (d) => !d.slots.length && d.id !== ask.dayId,
    );
    const groups = [
      { title: uncounted ? "May fit" : "Fits", items: fits },
      { title: "Doesn’t fit", items: misses },
    ];
    return (
      <Sheet
        title={scope(ask, day.name)}
        view="room-choices"
        onClose={onClose}
        onBack={() => setView("ask")}
      >
        <p className="be-note">
          {problem ??
            (fits.length
              ? ask.every
                ? "Your settings stay as they are."
                : "Other days keep their own limits."
              : `Nothing fits ${scope(ask, day.name)}. These come closest. More time, another day or another lift may help.`)}
        </p>
        {uncounted > 0 && (
          <p className="be-note is-warning">
            {plural(uncounted, "lift")} in this week{" "}
            {uncounted === 1 ? "isn’t" : "aren’t"} counted yet, so no time here
            is certain.
          </p>
        )}
        {empty.length > 0 && !problem && (
          <p className="be-note">
            {listed(empty.map((d) => d.name))}{" "}
            {empty.length === 1 ? "has" : "have"} no lifts yet, so there is less
            room than it looks.
          </p>
        )}
        {groups.map(
          ({ title, items }) =>
            items.length > 0 && (
              <section key={title} aria-label={title}>
                <h3 className="be-label">{title}</h3>
                {items.map((x, i) => (
                  <ChoiceRow
                    key={i}
                    choice={x}
                    room={room}
                    onOpen={() => {
                      setChoice(x);
                      setView("choice");
                    }}
                  />
                ))}
              </section>
            ),
        )}
      </Sheet>
    );
  }

  const already = setsOf(lift.id);
  return (
    <Sheet
      title={what}
      view="room"
      onClose={onClose}
      onBack={onBack}
      footer={
        <button
          type="button"
          className="ui-primary"
          onClick={() => {
            const ask = { muscle, exerciseId: lift.id, dayId: day.id };
            setRoom(findRoom(draft, { ...ask, minutes: time, every }));
            setView("choices");
          }}
        >
          See options
        </button>
      }
    >
      <p className="bs-note">Only compares. Your settings stay as they are.</p>
      <Field
        title="Time to fit"
        aside={
          <span className="bs-minutes fr-minutes" aria-hidden="true">
            <b>{shown ?? time}</b> min
          </span>
        }
      >
        <Slider
          min={20}
          max={120}
          step={5}
          value={time}
          label="Time to fit"
          valueText={(n) => `${n} minutes`}
          ends={["20", "120"]}
          onPreview={setShown}
          onChange={(n) => {
            setShown(null);
            setMinutes(n);
          }}
        />
      </Field>
      <Field
        title="Day"
        note={`${day.name} · ~${minutesOf(plan, day.id)} min now · ${limit} limit`}
      >
        <Segments
          label="Day"
          value={day.id}
          options={plan.days.map(({ id, name }, i) => ({
            value: id,
            label: `${i + 1}`,
            long: `Day ${i + 1}, ${name}`,
          }))}
          onChange={setDayId}
        />
      </Field>
      <Field
        title="Applies to"
        note={
          every
            ? `Every day has to fit ${shown ?? time} min.`
            : "Other days keep their own limits."
        }
      >
        <Segments
          label="Applies to"
          value={every ? "every" : "day"}
          options={[
            { value: "day", label: "This day" },
            { value: "every", label: "Every day" },
          ]}
          onChange={(value) => setEvery(value === "every")}
        />
      </Field>
      <Field title="Lift">
        <button
          type="button"
          className="be-row be-day"
          onClick={() => setView("lift")}
        >
          <span className="ui-row-text">
            <b>{lift.name}</b>
            <small>
              {already
                ? `${plural(already, "set")} on ${day.name} already`
                : `New on ${day.name}`}
            </small>
          </span>
          <span className="fr-other">Change</span>
        </button>
      </Field>
    </Sheet>
  );
}
