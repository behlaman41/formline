import { accessories, muscles } from "../model";
import type { Muscle, Plan, Profile } from "../model";
import { checkProfile } from "../storage";
import type { Confirmed } from "./equipment";
import { isExperienceAnswers, type ExperienceAnswers } from "./experience";
import { currentStop, START, type SetupStop, type SetupTrail } from "./trail";

/**
 * What has been chosen in Setup, for as long as Setup is not finished.
 *
 * All of it is kept in memory, for Back and Forward within this launch. The
 * choices and the step are also kept for this tab, for a reload and for coming
 * back after leaving. Neither is ever part of the log, a backup or the sync.
 */
export interface Choices {
  profile: Profile;
  answers?: ExperienceAnswers;
  templateName?: string;
  styleChosen?: boolean;
  confirmed: Confirmed;
  volumeChosen: boolean;
  usingLogged: boolean;
  manualRecent: Profile["recent"];
  reuseWeights: boolean;
  agreed: Muscle[];
  trail: SetupTrail;
}
export interface SetupDraft extends Choices {
  /** Only in memory: a plan that was built or changed, and what it was. */
  plan?: Plan | null;
  origin?: Plan | null;
  options?: Plan[];
  reviewedChoices?: Pick<
    Choices,
    | "answers"
    | "templateName"
    | "styleChosen"
    | "manualRecent"
    | "usingLogged"
    | "volumeChosen"
  >;
}
/** The first plan of this device, a start over damaged data, or the others. */
export type SetupKind = "first" | "over" | "new" | "edit";
export interface DraftId {
  kind: SetupKind;
  /** The visit of the screen, which a reload keeps and a new visit does not. */
  visit: string;
  /** The plan that is edited. */
  initial: Plan | null;
}

const KEY = "formline.setup";
const VERSION = 1;
const LIMIT = 5;
const memory = new Map<string, { id: DraftId; draft: SetupDraft }>();

/** Tells whether it is still the plan that the draft was started from. */
function mark(plan: Plan | null): number {
  let hash = 0;
  for (const char of JSON.stringify(plan))
    hash = (hash * 31 + char.codePointAt(0)!) | 0;
  return hash;
}

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const oneOf = (list: readonly string[], value: unknown) =>
  typeof value === "string" && list.includes(value);

const isStop = (value: unknown): value is SetupStop =>
  plain(value) &&
  (value.kind === "review" ||
    (value.kind === "goals" &&
      [START, 0, 1, 2, 3].includes(value.step as number) &&
      (value.section === undefined || value.section === "volume")));

/** The choices, if they are what this version of the app would have written. */
function check(value: unknown): Choices | null {
  if (!plain(value) || !plain(value.trail)) return null;
  const { profile, confirmed, manualRecent, agreed, trail } = value;
  const flags = [value.volumeChosen, value.usingLogged, value.reuseWeights];
  const { stops, cursor } = trail as Record<string, unknown>;
  if (
    !flags.every((flag) => typeof flag === "boolean") ||
    (value.answers !== undefined && !isExperienceAnswers(value.answers)) ||
    (value.templateName !== undefined &&
      typeof value.templateName !== "string") ||
    (value.styleChosen !== undefined &&
      typeof value.styleChosen !== "boolean") ||
    "options" in value ||
    "plan" in value ||
    "origin" in value ||
    "reviewedChoices" in value ||
    !plain(confirmed) ||
    !Object.entries(confirmed).every(
      ([item, has]) => oneOf(accessories, item) && typeof has === "boolean",
    ) ||
    !Array.isArray(agreed) ||
    !agreed.every((muscle) => oneOf(muscles, muscle)) ||
    !Array.isArray(stops) ||
    !stops.every(isStop) ||
    !Number.isInteger(cursor) ||
    !stops[cursor as number]
  )
    return null;
  try {
    checkProfile(profile, "profile");
    checkProfile({ ...profile, recent: manualRecent }, "profile");
  } catch {
    return null;
  }
  return value as unknown as Choices;
}

/** Without the plan there is no review to go to, only the way up to it. */
function beforeReview({ stops, cursor }: SetupTrail): SetupTrail | null {
  const review = stops.findIndex(({ kind }) => kind === "review");
  if (review === 0) return null;
  const steps = review < 0 ? stops : stops.slice(0, review);
  return { stops: steps, cursor: Math.min(cursor, steps.length - 1) };
}

/**
 * Versions up to 0.9.0 began a new plan at its goal. Whoever has not gone on
 * from there gets the question that now comes first, with what they chose.
 */
function fromStart(trail: SetupTrail): SetupTrail {
  const [first] = trail.stops;
  if (first.kind === "goals" && first.step === START) return trail;
  return {
    stops: [{ kind: "goals", step: START }, ...trail.stops],
    cursor: trail.cursor && trail.cursor + 1,
  };
}

function stored(): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    return plain(value) && value.version === VERSION ? value : null;
  } catch {
    return null;
  }
}
function forget() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage is blocked, so nothing was written either.
  }
}

export function readDraft(id: DraftId): SetupDraft | null {
  const { kind, visit, initial } = id;
  const kept = memory.get(visit);
  if (kept?.id.kind === kind && mark(kept.id.initial) === mark(initial))
    return kept.draft;
  const saved = stored();
  if (!saved || saved.kind !== kind || saved.plan !== mark(initial))
    return null;
  // There is only one first plan, however someone comes back to it.
  if (kind !== "first" && saved.visit !== visit) return null;
  const choices = check(saved.choices);
  if (!choices) return null;
  if (initial)
    // On review it is the saved plan again. Its unsaved changes are not kept.
    return currentStop(choices.trail).kind === "review" ? null : choices;
  const trail = beforeReview(choices.trail);
  return trail && { ...choices, trail: fromStart(trail) };
}

export function writeDraft(id: DraftId, draft: SetupDraft) {
  memory.delete(id.visit);
  memory.set(id.visit, { id, draft });
  if (memory.size > LIMIT) memory.delete(memory.keys().next().value!);
  const {
    plan: _plan,
    origin: _origin,
    options: _options,
    reviewedChoices: _reviewed,
    ...choices
  } = draft;
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({
        version: VERSION,
        kind: id.kind,
        visit: id.visit,
        plan: mark(id.initial),
        choices,
      }),
    );
  } catch {
    // Blocked or full. Setup works, and only a reload starts it over.
  }
}

/** Setup is finished, or was cancelled. */
export function dropDraft(visit: string) {
  memory.delete(visit);
  if (stored()?.visit === visit) forget();
}

/** A device with a plan has no first plan to make, and one without no other. */
export function dropOtherDrafts(hasPlan: boolean) {
  const over = (kind: unknown) =>
    (kind === "new" || kind === "edit") !== hasPlan;
  for (const [visit, { id }] of memory) if (over(id.kind)) memory.delete(visit);
  const saved = stored();
  if (saved && over(saved.kind)) forget();
}

/** For when whoever made them is not signed in any more. */
export function forgetSetup() {
  memory.clear();
  forget();
}
