import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Fragment, memo, useMemo, type ReactNode, type RefObject } from "react";
import type { Day, Exercise, Muscle, Profile } from "../model";
import { ORDER, plural } from "../planning/dose";
import { muscleNames } from "../setup/edit";
import { Mark } from "../ui/marks";
import { cueOf } from "./descriptions";
import { LiftStatus } from "./LiftStatus";
import {
  hiddenLifts,
  labelOf,
  library,
  sameLabel,
  search,
  shortlist,
  type Shape,
} from "./lifts";
import type { Draft } from "./model";

/** The row for a lift that is not in the library. */
export const UNKNOWN = "unknown";
export interface Edited {
  slotId: string;
  row: string;
}

type Tap = (id: string) => void;

/** off: a tap adds it. picked: a tap takes it back. in: a tap opens it. */
type Standing = "off" | "picked" | "in";

const Row = memo(function Row({
  id,
  name,
  sets,
  low,
  high,
  standing,
  cue,
  onTap,
}: {
  id: string;
  name: string;
  sets: number;
  low: number;
  high: number;
  standing: Standing;
  /** What it looks like. Only results say it. */
  cue?: string;
  onTap: Tap;
}) {
  return (
    <button
      type="button"
      className="sb-row"
      data-item={id}
      data-standing={standing}
      aria-pressed={standing === "in" ? undefined : standing === "picked"}
      aria-haspopup={standing === "in" ? "dialog" : undefined}
      aria-describedby={cue && `cue-${id}`}
      onClick={() => onTap(id)}
    >
      <Mark shape="circle" />
      <span className="sb-row-text">
        {cue ? (
          <span className="sb-what">
            <b>{name}</b>
            {/* Read as the description, after the name and the numbers. */}
            <span className="sb-cue" id={`cue-${id}`} aria-hidden>
              {cue}
            </span>
          </span>
        ) : (
          <b>{name}</b>
        )}
        <small>
          <span className="sb-figures" aria-hidden="true">
            {sets} × {low}–{high}
          </span>
          <span className="sb-sr">
            {plural(sets, "set")} of {low} to {high} reps
          </span>
          {standing === "in" && <span className="sb-in"> In day</span>}
        </small>
      </span>
    </button>
  );
});

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="sb-group">
    <h2>{title}</h2>
    <div className="sb-paper">{children}</div>
  </section>
);

/** The field takes the place of the title and the filters. */
export function SearchBar({
  query,
  input,
  onQuery,
  onClose,
}: {
  query: string;
  input: RefObject<HTMLInputElement | null>;
  onQuery: (query: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="sb-search">
      <button
        type="button"
        className="ui-icon sb-back"
        aria-label="Close search"
        onClick={onClose}
      >
        <ChevronLeft size={22} strokeWidth={1.8} aria-hidden />
      </button>
      <div className="sb-field">
        <Search size={18} strokeWidth={1.8} aria-hidden />
        <input
          ref={input}
          type="search"
          className="ui-input"
          value={query}
          placeholder="Search lifts"
          aria-label="Search lifts"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={60}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter puts the keyboard away. The results stay.
            if (event.key === "Enter") event.currentTarget.blur();
            else if (event.key === "Escape") {
              event.preventDefault();
              if (query) onQuery("");
              else onClose();
            }
          }}
        />
        {query && (
          <button
            type="button"
            className="ui-icon sb-clear"
            aria-label="Clear search"
            onClick={() => {
              onQuery("");
              input.current?.focus();
            }}
          >
            <X size={18} strokeWidth={1.8} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

/** The list itself. Its order comes from the profile and the shape alone. */
export function Picker({
  draft,
  day,
  fresh,
  shape,
  used,
  edited,
  update,
  onTap,
  onUnknown,
  onMuscle,
  onAllow,
  onSetup,
}: {
  draft: Draft;
  day: Day;
  /** Slots picked since the list was opened, which a tap takes back. */
  fresh: ReadonlySet<string>;
  shape: Shape | undefined;
  /** Fixed for as long as the list is open. */
  used: readonly string[];
  edited: Edited | null;
  update: (next: Draft) => void;
  onTap: Tap;
  onUnknown: (label: string) => void;
  onMuscle: (muscle: Muscle | undefined) => void;
  onAllow: (id: string) => void;
  onSetup: () => void;
}) {
  const { profile } = draft.plan;
  const { filter, muscle } = draft;
  const query = filter === "search" ? draft.query.trim() : "";
  const top = useMemo(
    () => shortlist(profile, shape, used),
    [profile, shape, used],
  );
  const groups = useMemo(() => library(profile), [profile]);
  const found = useMemo(() => search(profile, query), [profile, query]);

  const slots = new Map(day.slots.map((slot) => [slot.exerciseId, slot]));
  const status = (row: string) =>
    edited?.row === row && (
      <LiftStatus
        draft={draft}
        update={update}
        at={edited.slotId}
        className="sb-status"
      />
    );
  const row = (x: Exercise) => {
    const slot = slots.get(x.id);
    return (
      <Fragment key={x.id}>
        <Row
          id={x.id}
          name={x.name}
          sets={
            slot?.sets ??
            (profile.priorities[x.muscleGroup] === "maintain" ? 2 : 3)
          }
          low={x.repLow}
          high={x.repHigh}
          standing={!slot ? "off" : fresh.has(slot.id) ? "picked" : "in"}
          cue={query ? cueOf(x.id) : undefined}
          onTap={onTap}
        />
        {status(x.id)}
      </Fragment>
    );
  };

  if (query) {
    const label = labelOf(query);
    const kept = day.slots.find(
      (slot) =>
        !slot.exerciseId && sameLabel(draft.unknown[slot.id] ?? "", query),
    );
    const none = !found.lifts.length && !found.blocked.length;
    return (
      <div className="sb-list">
        <p className="sb-sr" role="status">
          {none
            ? "Nothing in the library matches"
            : `${plural(found.lifts.length, "lift")} ${found.described ? "may fit that description" : "found"}`}
        </p>
        {found.lifts.length > 0 && (
          <div className="sb-paper">{found.lifts.map(row)}</div>
        )}
        {found.blocked.length > 0 && (
          <Group
            title={
              found.lifts.length ? "Not available" : "Known, not available"
            }
          >
            {found.blocked.map(({ exercise: x, reason, avoided }) => (
              <div className="sb-blocked" key={x.id}>
                <span className="ui-row-text">
                  <b>{x.name}</b>
                  <small>{reason}</small>
                </span>
                {avoided && (
                  <button
                    type="button"
                    className="ui-quiet"
                    aria-label={`Allow ${x.name} again`}
                    onClick={() => onAllow(x.id)}
                  >
                    Allow again
                  </button>
                )}
                <span className="sb-cue">{cueOf(x.id)}</span>
              </div>
            ))}
            {found.blocked.some(({ avoided }) => !avoided) && (
              <button type="button" className="sb-link" onClick={onSetup}>
                Change equipment
                <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
              </button>
            )}
          </Group>
        )}
        {(none || kept || found.described) && (
          <Group
            title={
              none
                ? "Not in the library"
                : kept
                  ? "In your draft"
                  : "None of these?"
            }
          >
            <button
              type="button"
              className="sb-row"
              aria-pressed={
                kept && !fresh.has(kept.id) ? undefined : kept !== undefined
              }
              aria-haspopup={kept && !fresh.has(kept.id) ? "dialog" : undefined}
              data-standing={
                !kept ? "off" : fresh.has(kept.id) ? "picked" : "in"
              }
              onClick={() => onUnknown(label)}
            >
              <Mark shape="circle" />
              <span className="ui-row-text">
                <b>Keep ‘{label}’ in draft</b>
                <small>Uncounted until you choose a library lift</small>
              </span>
            </button>
            {status(UNKNOWN)}
          </Group>
        )}
      </div>
    );
  }

  if (filter === "muscle") {
    if (!muscle)
      return (
        <div className="ui-chips sb-muscles" role="group" aria-label="Muscle">
          {ORDER.map((m) => (
            <button
              type="button"
              className="ui-chip"
              key={m}
              onClick={() => onMuscle(m)}
            >
              <span>{muscleNames[m]}</span>
            </button>
          ))}
        </div>
      );
    const lifts = groups.find((group) => group.muscle === muscle)?.lifts ?? [];
    return (
      <div className="sb-list">
        <div className="sb-muscle-head">
          <h2>{muscleNames[muscle]}</h2>
          <button
            type="button"
            className="ui-quiet"
            onClick={() => onMuscle(undefined)}
          >
            All muscles
          </button>
        </div>
        {lifts.length > 0 ? (
          <div className="sb-paper">{lifts.map(row)}</div>
        ) : (
          <p className="sb-note">
            No {muscleNames[muscle].toLowerCase()} lift fits your equipment.
          </p>
        )}
        <Hidden profile={profile} muscle={muscle} onSetup={onSetup} />
      </div>
    );
  }

  const first = new Set(top.map((x) => x.id));
  return (
    <div className="sb-list">
      <section aria-label={shape ? `${shape} shortlist` : "Shortlist"}>
        <div className="sb-paper">{top.map(row)}</div>
      </section>
      {groups.map(({ muscle: m, lifts }) => {
        const rest = lifts.filter((x) => !first.has(x.id));
        const name = muscleNames[m];
        return (
          rest.length > 0 && (
            <Group
              key={m}
              title={
                rest.length < lifts.length ? `More ${name.toLowerCase()}` : name
              }
            >
              {rest.map(row)}
            </Group>
          )
        );
      })}
      <Hidden profile={profile} onSetup={onSetup} />
    </div>
  );
}

function Hidden({
  profile,
  muscle,
  onSetup,
}: {
  profile: Profile;
  muscle?: Muscle;
  onSetup: () => void;
}) {
  const count = useMemo(() => hiddenLifts(profile, muscle), [profile, muscle]);
  return (
    count > 0 && (
      <div className="sb-hidden">
        <p className="sb-note">
          {plural(count, "more lift")} need other equipment or{" "}
          {count === 1 ? "is" : "are"} on your avoid list.
        </p>
        <button type="button" className="ui-quiet" onClick={onSetup}>
          Change equipment
        </button>
      </div>
    )
  );
}
