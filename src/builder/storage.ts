import { hasExercise, muscles } from "../model";
import type { Day, Muscle, Profile, Slot, State } from "../model";
import { MAX_DAYS } from "../setup/edit";
import { MIN_DAYS, withoutSchedule } from "../setup/schedule";
import { validateBackup } from "../storage";
import type { Records } from "../sync/link";
import { idbStore } from "../sync/store";
import { readMarks } from "./days-done";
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
      /**
       * The block that was active at the start, from `blockMark`. Null before
       * any plan, until `tieDraft` names the first one that is made here.
       */
      base: string | null;
      /** False if the newest changes are only in memory. */
      saved: boolean;
    };

export const EMPTY: Shelf = { kind: "empty" };
const shelves = new Map<string, Shelf>();
/** What this window last knew to be stored for each owner, to tell news by. */
const texts = new Map<string, string | null>();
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
const isId = (value: unknown): value is string =>
  isText(value) && !!value.trim();
const isTexts = (value: unknown): value is Record<string, string> =>
  isFields(value) && Object.values(value).every(isText);

const isSlot = (value: unknown): value is Slot =>
  isFields(value) &&
  isId(value.id) &&
  isText(value.exerciseId) &&
  typeof value.sets === "number" &&
  (value.increment === undefined || typeof value.increment === "number");

const isDay = (value: unknown): value is Day =>
  isFields(value) &&
  isId(value.id) &&
  isText(value.name) &&
  Array.isArray(value.slots) &&
  value.slots.every(isSlot);

/** The rules for a saved plan, applied to training settings alone. */
function isProfile(profile: unknown): profile is Profile {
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

/** The library can lose a lift, and then there is nothing left to avoid. */
function withoutLost(profile: unknown): unknown {
  if (!isFields(profile)) return profile;
  const { excluded } = profile;
  // Anything but a list of different IDs is not for this to put right.
  if (!Array.isArray(excluded) || !excluded.every(isId) || !unique(excluded))
    return profile;
  return { ...profile, excluded: excluded.filter(hasExercise) };
}

/** Weekdays go by position, so they mean nothing for another number of days. */
const withDays = (profile: Profile, days: number): Profile =>
  profile.schedule && profile.schedule.length !== days
    ? { ...withoutSchedule(profile), days }
    : profile;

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
  const profile = withoutLost(plan.profile);
  if (
    !isText(plan.name) ||
    !Array.isArray(days) ||
    days.length < MIN_DAYS ||
    days.length > MAX_DAYS ||
    !days.every(isDay) ||
    !unique(days.map((day) => day.id)) ||
    !unique(days.flatMap((day) => day.slots.map((slot) => slot.id))) ||
    !isProfile(profile) ||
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
      profile: withDays(profile, days.length),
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
  if (!Array.isArray(value.kept) || !value.kept.every(isText))
    delete draft.kept;
  if (typeof value.alsoOpen !== "boolean") delete draft.alsoOpen;
  if (!isText(value.shortlist) || !shapeOf(value.shortlist))
    delete draft.shortlist;
  const done = readMarks(value.done, days);
  if (done) draft.done = done;
  else delete draft.done;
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

/** Undefined if nobody can tell. */
function look(owner: string): string | null | undefined {
  try {
    return localStorage.getItem(KEY + owner);
  } catch {
    return undefined;
  }
}

/** If storage is turned off, the first write will fail too, and say so. */
const stored = (owner: string): string | null => look(owner) ?? null;

function read(owner: string): Shelf {
  const text = stored(owner);
  texts.set(owner, text);
  return open(text);
}

function open(text: string | null): Shelf {
  if (text === null) return EMPTY;
  try {
    const value: unknown = JSON.parse(text);
    if (!isFields(value) || value.version !== VERSION)
      return { kind: "unreadable" };
    return {
      kind: "draft",
      draft: readDraft(value.draft),
      base: isText(value.base) ? value.base : null,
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

/** Whether this window has changes that are not stored, which are newer. */
const isAhead = (shelf: Shelf | undefined): boolean =>
  shelf?.kind === "draft" && !shelf.saved;

/** Also what another window stored a moment ago and this one has yet to hear. */
function latest(owner: string): Shelf {
  const text = look(owner);
  // What cannot be read is no reason to forget what is on screen.
  if (
    text !== undefined &&
    text !== texts.get(owner) &&
    !isAhead(shelves.get(owner))
  )
    shelves.delete(owner);
  return shelfOf(owner);
}

/** Whether two drafts would become the same plan. Places in it do not count. */
export function sameSplit(a: Draft, b: Draft): boolean {
  const what = ({ plan, unknown, reuseWeights, ...draft }: Draft) =>
    JSON.stringify([
      plan,
      unknown,
      reuseWeights,
      !!draft.acceptedFocus,
      draft.acceptedFor,
    ]);
  return a === b || what(a) === what(b);
}

/* Writing */

const textOf = (draft: Draft, base: string | null) =>
  JSON.stringify({ version: VERSION, base, draft });

function store(owner: string, draft: Draft, base: string | null): boolean {
  try {
    const text = textOf(draft, base);
    localStorage.setItem(KEY + owner, text);
    texts.set(owner, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The device's draft on its way to an account, until the account has it stored.
 * The one on the device stays until then, as the only copy that is stored.
 */
interface Carry {
  /** The device's shelf, and what was stored for it. */
  from: Shelf & { kind: "draft" };
  text: string | null;
  /** The same draft as it is stored for the account. */
  copy: string;
}
const carries = new Map<string, Carry>();

/**
 * Whether another window stored a draft for an account that had none when this
 * window began to carry one there. The same draft, carried twice, is no other,
 * wherever someone was in it. Until it is gone, no Retry can store the one here.
 */
export function isTaken(owner: string): boolean {
  const carry = carries.get(owner);
  const text = carry ? stored(owner) : null;
  if (!carry || text === null || text === carry.copy) return false;
  const there = open(text);
  return there.kind !== "draft" || !sameSplit(there.draft, carry.from.draft);
}

/** Ends a carry. The device lets go of what was carried, and of nothing else. */
function handOver(owner: string): void {
  const carry = carries.get(owner);
  if (!carry) return;
  carries.delete(owner);
  const shelf = shelves.get(DEVICE);
  const newer = isAhead(shelf) && shelf !== carry.from;
  if (!newer && stored(DEVICE) === carry.text) clearDraft(DEVICE);
  else if (shelf === carry.from) shelves.delete(DEVICE);
}

/** Without changes here, a draft that the account got meanwhile goes first. */
function giveWay(owner: string): void {
  const carry = carries.get(owner);
  const shelf = shelves.get(owner);
  if (!carry || shelf?.kind !== "draft") return;
  if (shelf.draft !== carry.from.draft || stored(owner) === null) return;
  if (isTaken(owner)) carries.delete(owner);
  else handOver(owner);
  shelves.delete(owner);
  changed();
}

/**
 * Replaces whatever is there, except a draft that the account got elsewhere
 * while one was carried to it. Returns whether it is stored on the device.
 */
export function putDraft(
  owner: string,
  draft: Draft,
  base: string | null,
): boolean {
  const saved = !isTaken(owner) && store(owner, draft, base);
  shelves.set(owner, { kind: "draft", draft, base, saved });
  if (saved) handOver(owner);
  changed();
  return saved;
}

/**
 * `putDraft` for a new split over another one. If the new one cannot be stored,
 * this window goes on showing what it showed, which is still what is stored.
 */
export function replaceDraft(
  owner: string,
  draft: Draft,
  base: string | null,
): boolean {
  const before = shelves.get(owner);
  if (putDraft(owner, draft, base)) return true;
  if (before) shelves.set(owner, before);
  else shelves.delete(owner);
  changed();
  return false;
}

/**
 * As if the browser had just told this window what others stored, which it can
 * be late with. Not for rendering, because what is shown can change.
 */
export function checkDraft(owner: string): Shelf {
  const before = shelfOf(owner);
  if (latest(owner) !== before) changed();
  giveWay(owner);
  return shelfOf(owner);
}

/** Tries once more to store what only this window has. */
export function retryDraft(owner: string): boolean {
  giveWay(owner);
  const shelf = shelfOf(owner);
  return (
    shelf.kind !== "draft" ||
    shelf.saved ||
    putDraft(owner, shelf.draft, shelf.base)
  );
}

/** Returns false, and keeps it, if it could not be removed. */
export function clearDraft(owner: string): boolean {
  if (isTaken(owner)) {
    // What is stored is another draft, so only the one here goes.
    handOver(owner);
    shelves.delete(owner);
    changed();
    return true;
  }
  try {
    localStorage.removeItem(KEY + owner);
    texts.set(owner, null);
  } catch {
    const shelf = shelfOf(owner);
    // It was never stored, so forgetting it is enough.
    if (shelf.kind !== "draft" || shelf.saved) return false;
  }
  shelves.set(owner, EMPTY);
  // Or the next look at the log would bring it back from the device.
  handOver(owner);
  changed();
  return true;
}

/**
 * Whether what is stored is what this window had there, or was `reviewed`, but
 * for where someone was in it. Not if it cannot be read.
 */
function isKnown(owner: string, reviewed: Draft): boolean {
  const text = look(owner);
  if (text === undefined) return false;
  const known = texts.get(owner) ?? null;
  if (text === null || text === known) return true;
  const there = open(text);
  const here = open(known);
  return (
    there.kind === "draft" &&
    (sameSplit(there.draft, reviewed) ||
      (here.kind === "draft" && sameSplit(there.draft, here.draft)))
  );
}

/**
 * Lets go of a draft that has become the plan, as it was `reviewed`. What
 * another window changed or started meanwhile is not in that plan, so it stays.
 */
export function finishDraft(owner: string, reviewed: Draft): void {
  const before = shelfOf(owner);
  const shelf = latest(owner);
  if (shelf.kind === "draft" && sameSplit(shelf.draft, reviewed)) {
    // One on its way to an account knows by itself what is another's there.
    if (carries.has(owner) || isKnown(owner, reviewed))
      return void clearDraft(owner);
    shelves.delete(owner);
  }
  if (shelfOf(owner) !== before) changed();
}

/* When someone says that a log nobody had claimed is theirs */

/** A log that was here when someone signed in, until they say whose it is. */
interface Unclaimed {
  accountId: string;
  /** The blocks it had then, which tell it from any other log. */
  blocks: string[];
}

const UNCLAIMED = "formline-builder-unclaimed";

function unclaimedLog(): Unclaimed | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(UNCLAIMED) ?? "");
    return isFields(value) &&
      isText(value.accountId) &&
      Array.isArray(value.blocks) &&
      value.blocks.every(isText)
      ? { accountId: value.accountId, blocks: value.blocks }
      : null;
  } catch {
    return null;
  }
}

const blocksOf = ({ blockId, history }: State): string[] => [
  ...new Set([blockId, ...history.map((session) => session.blockId)]),
];

/**
 * Ties a draft from before any plan to the first plan made on this device, if
 * `records` show that plan here and nobody's account. A log that was restored
 * instead can be anyone's, so it never gets here and the draft stays untied.
 */
export function tieDraft(
  { log, link }: Pick<Records, "log" | "link">,
  blockId: string,
): void {
  if (link.accountId !== null || link.signedIn) return;
  if (log?.state.blockId !== blockId) return;
  const shelf = shelfOf(DEVICE);
  if (shelf.kind !== "draft" || shelf.base !== null) return;
  // Never equal to a `blockMark`: the plan is still newer than the draft.
  const base = JSON.stringify([blockId, null]);
  const tied = store(DEVICE, shelf.draft, base);
  // If that failed, the draft itself is as safe as it was before.
  shelves.set(DEVICE, { ...shelf, base, saved: tied || shelf.saved });
  changed();
}

/** Call it once Setup's first plan is saved. It never rejects. */
export async function tieToFirstPlan({ blockId }: State): Promise<void> {
  try {
    tieDraft(await idbStore.read(), blockId);
  } catch {
    // The draft stays with the device.
  }
}

/**
 * Gives the device's draft to the account that claimed `state`, the log it was
 * made beside. One that is tied to no block may be anyone's, so it stays. It
 * never replaces a draft that is there. Returns false if it could not be stored
 * yet, and tries that again on the next call.
 */
export function carryDraft(owner: string, state: State | null): boolean {
  if (owner === DEVICE || state === null) return true;
  if (carries.has(owner)) return retryDraft(owner);
  const own = latest(owner);
  if (own.kind !== "empty") return own.kind !== "draft" || own.saved;
  const shelf = latest(DEVICE);
  if (shelf.kind !== "draft") return true;
  const { draft, base } = shelf;
  // Every base starts with its block.
  const made = (block: string) =>
    base?.startsWith(`[${JSON.stringify(block)},`);
  if (!blocksOf(state).some(made)) return true;
  const text = texts.get(DEVICE) ?? null;
  carries.set(owner, { from: shelf, text, copy: textOf(draft, base) });
  return putDraft(owner, draft, base);
}

/**
 * Notes a log that waits for "Is this training yours?", and carries the draft
 * once that same log is in that same account. A log that made room for a fresh
 * start is gone by then, and so is the note. Without a note nothing is carried.
 */
export function followLog({ log, link }: Pick<Records, "log" | "link">): void {
  const { accountId, unclaimed } = link;
  const noted = unclaimedLog();
  const blocks = log ? blocksOf(log.state) : [];
  try {
    if (accountId !== null && unclaimed && log) {
      // The first note counts. Another log may be restored over that one.
      if (noted?.accountId !== accountId)
        localStorage.setItem(UNCLAIMED, JSON.stringify({ accountId, blocks }));
      return;
    }
    if (!noted) return;
    const claimed =
      noted.accountId === accountId &&
      blocks.some((block) => noted.blocks.includes(block));
    if (claimed && !carryDraft(accountId, log!.state)) return;
    localStorage.removeItem(UNCLAIMED);
    changed();
  } catch {
    // Storage is turned off, so there is no draft to carry either.
  }
}

/** Reads what is stored, because what a window shows can be out of date. */
export async function checkLog(): Promise<void> {
  try {
    if (!unclaimedLog()) {
      if (shelfOf(DEVICE).kind !== "draft") return;
      if (!(await idbStore.link()).unclaimed) return;
    }
    followLog(await idbStore.read());
  } catch {
    // The note stays, for the next time.
  }
}

/**
 * Whether `checkLog` has yet to say if this account gets the draft. Another
 * window can be the one to carry it, so an empty shelf is not remembered here.
 */
export const awaitsDraft = (owner: string): boolean =>
  unclaimedLog()?.accountId === owner &&
  (shelves.get(owner) ?? read(owner)).kind === "empty";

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
      if (!isAhead(shelf)) shelves.delete(owner);
  for (const owner of [...carries.keys()]) giveWay(owner);
  changed();
}

globalThis.addEventListener?.("storage", heard);

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// The app loads this module on every screen, and the answer can come on any.
// Sync tells its channel about each one, which reaches this window too.
if ("document" in globalThis) {
  if ("BroadcastChannel" in globalThis)
    new BroadcastChannel("formline-sync").onmessage = () => void checkLog();
  void checkLog();
}
