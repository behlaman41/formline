import { hasExercise, muscles } from "../model";
import type { Day, Muscle, Slot, State } from "../model";
import { MAX_DAYS } from "../setup/edit";
import { MIN_DAYS } from "../setup/schedule";
import { validateBackup } from "../storage";
import { shapeOf } from "./lifts";
import type { Draft } from "./model";

/*
 * One split in progress per person whose log is on this device. It lives beside
 * the training log, never in it, so it reaches no backup and no account.
 *
 * What is on screen is always the newest. A write that fails keeps it here for
 * as long as the app is open, and says so.
 */

const KEY = "formline-builder:";
const VERSION = 1;

/** The owner of a log that belongs to no account. */
export const DEVICE = "device";

export type Shelf =
  | { kind: "empty" }
  /** Something is stored that this version cannot open. */
  | { kind: "unreadable" }
  | {
      kind: "draft";
      draft: Draft;
      /** The block that was active at the start, from `blockMark`. */
      base: string | null;
      /** False if the newest changes are only in memory. */
      saved: boolean;
    };

export const EMPTY: Shelf = { kind: "empty" };
const shelves = new Map<string, Shelf>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Tells one active block, with its workouts, from another. */
export const blockMark = (state: State | null): string | null =>
  state &&
  JSON.stringify([
    state.blockId,
    state.plan.days.map((day) => [
      day.id,
      day.name,
      day.slots.map((slot) => [slot.exerciseId, slot.sets]),
    ]),
  ]);

/* Reading */

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isTexts = (value: unknown): value is Record<string, string> =>
  isFields(value) && Object.values(value).every(isText);

const isSlot = (value: unknown): value is Slot =>
  isFields(value) &&
  isText(value.id) &&
  !!value.id &&
  isText(value.exerciseId) &&
  typeof value.sets === "number" &&
  (value.increment === undefined || typeof value.increment === "number");

const isDay = (value: unknown): value is Day =>
  isFields(value) &&
  isText(value.id) &&
  !!value.id &&
  isText(value.name) &&
  Array.isArray(value.slots) &&
  value.slots.every(isSlot);

/** The rules for a saved plan, applied to training settings alone. */
function isProfile(profile: unknown): boolean {
  const plan = {
    name: "",
    profile,
    days: [
      {
        id: "day",
        name: "",
        slots: [{ id: "slot", exerciseId: "back-squat", sets: 1 }],
      },
    ],
    reasons: [],
    warnings: [],
  };
  try {
    validateBackup({
      format: "formline-backup",
      version: 1,
      state: {
        version: 1,
        plan,
        baseline: plan,
        blockId: "block",
        pass: 1,
        buildingPasses: 1,
        skipDeload: false,
        blockComplete: false,
        nextDayId: "day",
        doneDayIds: [],
        active: null,
        history: [],
        resolved: [],
      },
    });
    return true;
  } catch {
    return false;
  }
}

const SCROLLS = [
  "muscleScroll",
  "searchScroll",
  "dayScroll",
  "weekScroll",
] as const;
const isPlace = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

const unique = (ids: string[]) => new Set(ids).size === ids.length;

/** Throws when it is not a draft that the builder can open. */
function readDraft(value: unknown): Draft {
  const bad = () => new Error("This draft cannot be opened");
  if (!isFields(value) || !isFields(value.plan)) throw bad();
  const { plan } = value;
  const { days } = plan;
  if (
    !isText(plan.name) ||
    !Array.isArray(days) ||
    days.length < MIN_DAYS ||
    days.length > MAX_DAYS ||
    !days.every(isDay) ||
    !unique(days.map((day) => day.id)) ||
    !unique(days.flatMap((day) => day.slots.map((slot) => slot.id))) ||
    !isProfile(plan.profile) ||
    !Array.isArray(plan.reasons) ||
    !plan.reasons.every(isText) ||
    !Array.isArray(plan.warnings) ||
    !plan.warnings.every(isText) ||
    !isTexts(value.shapes) ||
    !isTexts(value.unknown)
  )
    throw bad();
  const unknown = { ...value.unknown };
  const { muscle, acceptedFor } = value;
  // Where someone was matters less than what they built, so it may be reset.
  const draft: Draft = {
    ...(value as Draft),
    plan: {
      ...(plan as unknown as Draft["plan"]),
      days: days.map((day) => ({
        ...day,
        // The library can lose a lift. Its name stays, to be matched again.
        slots: day.slots.map((slot) => {
          if (hasExercise(slot.exerciseId)) return slot;
          unknown[slot.id] ??= slot.exerciseId.replace(/-/g, " ") || "A lift";
          return { ...slot, exerciseId: "" };
        }),
      })),
    },
    dayId: days.some((day) => day.id === value.dayId)
      ? (value.dayId as string)
      : days[0].id,
    view: value.view === "day" || value.view === "week" ? value.view : "lifts",
    filter:
      value.filter === "muscle" || value.filter === "search"
        ? value.filter
        : "browse",
    query: isText(value.query) ? value.query : "",
    scroll: isPlace(value.scroll) ? value.scroll : 0,
    unknown,
    reuseWeights: value.reuseWeights === true,
  };
  for (const key of SCROLLS) if (!isPlace(value[key])) delete draft[key];
  // A place is only good for what was there.
  if (draft.dayId !== value.dayId) delete draft.dayScroll;
  if (!muscles.includes(muscle as Muscle)) {
    delete draft.muscle;
    if (muscle !== undefined) delete draft.muscleScroll;
  }
  if (!Array.isArray(value.dismissed) || !value.dismissed.every(isText))
    delete draft.dismissed;
  if (typeof value.alsoOpen !== "boolean") delete draft.alsoOpen;
  if (!isText(value.shortlist) || !shapeOf(value.shortlist))
    delete draft.shortlist;
  if (
    value.acceptedFocus !== true ||
    !Array.isArray(acceptedFor) ||
    !acceptedFor.every((m) => muscles.includes(m))
  ) {
    delete draft.acceptedFocus;
    delete draft.acceptedFor;
  }
  return draft;
}

function read(owner: string): Shelf {
  let text: string | null;
  try {
    text = localStorage.getItem(KEY + owner);
  } catch {
    // Storage is turned off. The first write will fail too, and say so.
    return EMPTY;
  }
  if (text === null) return EMPTY;
  try {
    const stored: unknown = JSON.parse(text);
    if (!isFields(stored) || stored.version !== VERSION)
      return { kind: "unreadable" };
    return {
      kind: "draft",
      draft: readDraft(stored.draft),
      base: isText(stored.base) ? stored.base : null,
      saved: true,
    };
  } catch {
    return { kind: "unreadable" };
  }
}

/** The same object until something changes, as React needs it. */
export function shelfOf(owner: string): Shelf {
  let shelf = shelves.get(owner);
  if (!shelf) shelves.set(owner, (shelf = read(owner)));
  return shelf;
}

/* Writing */

function store(owner: string, draft: Draft, base: string | null): boolean {
  try {
    localStorage.setItem(
      KEY + owner,
      JSON.stringify({ version: VERSION, base, draft }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Replaces whatever is there. Returns whether it is stored on the device. */
export function putDraft(
  owner: string,
  draft: Draft,
  base: string | null,
): boolean {
  const saved = store(owner, draft, base);
  shelves.set(owner, { kind: "draft", draft, base, saved });
  changed();
  return saved;
}

/** Tries once more to store what only this window has. */
export function retryDraft(owner: string): boolean {
  const shelf = shelfOf(owner);
  return (
    shelf.kind !== "draft" ||
    shelf.saved ||
    putDraft(owner, shelf.draft, shelf.base)
  );
}

/** Returns false, and keeps it, if it could not be removed. */
export function clearDraft(owner: string): boolean {
  try {
    localStorage.removeItem(KEY + owner);
  } catch {
    const shelf = shelfOf(owner);
    // It was never stored, so forgetting it is enough.
    if (shelf.kind !== "draft" || shelf.saved) return false;
  }
  shelves.set(owner, EMPTY);
  changed();
  return true;
}

/**
 * A log that belonged to nobody now belongs to an account, and so does the
 * split someone was building beside it. Only for the same log: a draft next to
 * other training is someone else's. It never replaces a draft that is there.
 */
export function carryDraft(owner: string, state: State | null): void {
  if (owner === DEVICE || shelfOf(owner).kind !== "empty") return;
  const shelf = shelfOf(DEVICE);
  if (shelf.kind !== "draft" || shelf.base !== blockMark(state)) return;
  if (putDraft(owner, shelf.draft, shelf.base)) clearDraft(DEVICE);
}

/** Whether leaving the app now would lose a change to a split. */
export function draftsAtRisk(): boolean {
  let risk = false;
  shelves.forEach((shelf) => {
    if (shelf.kind === "draft" && !shelf.saved) risk = true;
  });
  return risk;
}

/** Another window wrote. What only this window has is newer, so it stays. */
function heard({ key }: StorageEvent) {
  for (const [owner, shelf] of [...shelves])
    if (key === null || key === KEY + owner)
      if (shelf.kind !== "draft" || shelf.saved) shelves.delete(owner);
  changed();
}

globalThis.addEventListener?.("storage", heard);

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
