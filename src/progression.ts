import {
  dayLimit,
  exercise,
  muscles,
  type Day,
  type Entry,
  type Exercise,
  type Feedback,
  type LoggedSet,
  type Muscle,
  type Offer,
  type Plan,
  type Recovery,
  type Session,
  type Slot,
  type State,
  type Target,
} from "./model";
import { overlaps, pattern, type usedMuscles } from "./movements";
import { usualMinutes } from "./duration";
import { dayMinutes } from "./planner";
import {
  MAX_SLOT_SETS,
  ceilingOf,
  countFor,
  loadOn,
  usesOf,
} from "./planning/dose";
import { dayCap } from "./planning/levels";
import {
  comparablePlaces,
  hadDiscomfort,
  isLogged,
  performedContext,
  plannedContext,
  reserve,
  sameContext,
  settled,
  usualContext,
  type Context,
  type Place,
} from "./progression/context";

// Formline product choices from Training Methodology v1, not research findings.
const EXPOSURES = 2; // comparable sessions needed before any change
const LARGE_STEP = 0.1; // a jump above this needs extra reps first
const WIDER_REPS = 3;
const NO_STEP_TOP = 30; // rep ceiling when no weight step is available
const COLLAPSE = 0.6; // a later set below this share of the first is unusual
const PATTERN_REPS = 2;
const PATTERN_SHARE = 0.3;
const STALLED_TRIES = 3;
const DELOAD_RESERVE = 2;
const CLEAR_SURPLUS = 2; // extra reps in reserve worth pointing out
const LONG_GAP = 10 * 24 * 60 * 60 * 1000;

type Kind =
  | "discomfort"
  | "skipped"
  | "incomplete"
  | "unknown"
  | "outlier"
  | "early"
  | "failure"
  | "collapse"
  | "miss"
  | "ok";

interface Exposure {
  session: Session;
  entry: Entry;
  kind: Kind;
  /** The first working set. Never a later set standing in for a missing one. */
  first: LoggedSet | null;
  /** Reps this set supports at its own target effort. No credit for spare reserve. */
  effective: number;
  short: boolean;
  /** The reps this session is judged against. */
  goal: number;
  /** Nothing comparable came before, so it can be neither a gain nor a miss. */
  fresh: boolean;
}

const usable = (x: Exposure) =>
  x.kind === "failure" ||
  x.kind === "collapse" ||
  x.kind === "miss" ||
  x.kind === "ok";
const same = (a: number, b: number) => Math.abs(a - b) < 0.001;
const tidy = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, low: number, high: number) =>
  Math.min(high, Math.max(low, n));
const isDeload = (state: State) =>
  !state.skipDeload && state.pass > state.buildingPasses;
const muscleOf = (slot: Slot) => exercise(slot.exerciseId).muscleGroup;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** For bodyweight exercises kg means added load, so zero is bodyweight alone. */
function weight(kg: number, item: Exercise): string {
  if (item.type !== "bodyweight") return `${tidy(kg)} kg`;
  return kg === 0 ? "bodyweight" : `bodyweight + ${tidy(kg)} kg`;
}

function lowest(...loads: (number | null | undefined)[]): number | null {
  const known = loads.filter((kg): kg is number => typeof kg === "number");
  return known.length ? Math.min(...known) : null;
}

function supports(set: LoggedSet, rir: number): number {
  return set.reps - Math.max(0, rir - (reserve(set) ?? 0));
}

function collapsed(
  sets: LoggedSet[],
  item: Exercise,
  previous?: Exposure,
): boolean {
  const first = sets[0]!;
  // Lighter back-off sets count for less, heavier later sets for more. Added
  // load is only part of a bodyweight set, so its ratio says nothing.
  const relative = (set: LoggedSet, base: LoggedSet) =>
    set.reps *
    (item.type !== "bodyweight" && base.kg > 0 ? set.kg / base.kg : 1);
  const usual =
    previous?.kind === "ok" &&
    previous.first &&
    same(previous.first.kg, first.kg)
      ? previous
      : undefined;
  return sets.slice(1).some((set, i) => {
    const reps = relative(set, first);
    if (reps < first.reps * COLLAPSE - 0.001) return true;
    const before = usual?.entry.sets[i + 1];
    if (!before || !isLogged(before)) return false;
    const expected = relative(before, usual!.first!);
    return (
      reps < expected - Math.max(PATTERN_REPS, expected * PATTERN_SHARE) - 0.001
    );
  });
}

/**
 * Loads up to this are found by bucket. Far above any real load, and far below
 * where `kg * 1000` nears 2^53 and whole-number buckets stop being exact.
 */
const SAFE_BUCKET_KG = 1_000_000_000;
/** Loads above this are kept in a plain list; the 1 kg overlap means a lookup near the limit checks both. */
const LISTED_KG = SAFE_BUCKET_KG - 1;

/** Incremental state for O(K) classification across exposures of one exercise. */
interface ClassifyState {
  hasComparable: boolean;
  lastComparable: Exposure | undefined;
  lastWithFirst: Exposure | undefined;
  /** Bucketed by floor(kg * 1000) so `same(a, b)` (|a - b| < 0.001) checks bucket + (-1..1). */
  byKgBucket: Map<number, { kg: number; maxEff: number }[]>;
  /** Extreme loads (|kg| > LISTED_KG), compared one by one so `same()` stays exact. */
  largeKg: { kg: number; maxEff: number }[];
}

const newClassifyState = (): ClassifyState => ({
  hasComparable: false,
  lastComparable: undefined,
  lastWithFirst: undefined,
  byKgBucket: new Map(),
  largeKg: [],
});

function maxShownAt(cs: ClassifyState, kg: number): number | null {
  let best = -Infinity;
  if (Math.abs(kg) <= SAFE_BUCKET_KG) {
    const bucket = Math.floor(kg * 1000);
    for (let delta = -1; delta <= 1; delta++) {
      const list = cs.byKgBucket.get(bucket + delta);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const item = list[i]!;
        if (same(item.kg, kg) && item.maxEff > best) best = item.maxEff;
      }
    }
  }
  if (cs.largeKg.length) {
    for (let i = 0; i < cs.largeKg.length; i++) {
      const item = cs.largeKg[i]!;
      if (same(item.kg, kg) && item.maxEff > best) best = item.maxEff;
    }
  }
  return best === -Infinity ? null : best;
}

function recordExposure(cs: ClassifyState, exp: Exposure): void {
  if (exp.first) cs.lastWithFirst = exp;
  if (usable(exp)) {
    cs.hasComparable = true;
    cs.lastComparable = exp;
    const kg = exp.first!.kg;
    let list: { kg: number; maxEff: number }[];
    if (Math.abs(kg) <= LISTED_KG) {
      const bucket = Math.floor(kg * 1000);
      let existing = cs.byKgBucket.get(bucket);
      if (!existing) cs.byKgBucket.set(bucket, (existing = []));
      list = existing;
    } else {
      list = cs.largeKg;
    }
    for (let i = 0; i < list.length; i++) {
      if (list[i]!.kg === kg) {
        if (exp.effective > list[i]!.maxEff) list[i]!.maxEff = exp.effective;
        return;
      }
    }
    list.push({ kg, maxEff: exp.effective });
  }
}

function classifyNext(
  session: Session,
  entry: Entry,
  cs: ClassifyState,
): Exposure {
  const { target } = entry;
  const item = exercise(entry.slot.exerciseId);
  const opening =
    entry.sets[0] && isLogged(entry.sets[0]) ? entry.sets[0] : null;
  // "Reached my target effort" answers the reserve question by itself.
  const first =
    opening?.stop === "effort" && opening.rir === null
      ? { ...opening, rir: target.rir }
      : opening;
  const sets = entry.sets.filter(isLogged);
  // Sets added during the workout are a bonus. Leaving one out costs nothing.
  const planned = entry.sets.slice(0, target.sets).filter(isLogged);
  const fresh = !cs.hasComparable;
  const asked =
    first && target.kg !== null && same(first.kg, target.kg)
      ? target.reps
      : Math.min(target.reps, item.repLow);
  // A target carried in from another spot asks for no more than was shown here.
  const shownMax = first && !fresh ? maxShownAt(cs, first.kg) : null;
  const goal = fresh
    ? Math.min(asked, item.repLow)
    : shownMax !== null
      ? Math.min(asked, Math.max(item.repLow, shownMax))
      : asked;
  const result = (kind: Kind, effective = 0, short = false): Exposure => ({
    session,
    entry,
    kind,
    first,
    effective,
    short,
    goal,
    fresh,
  });

  if (hadDiscomfort(session, entry)) return result("discomfort");
  if (!sets.length) return result("skipped");
  if (
    !first ||
    planned.length < target.sets ||
    planned.some(
      (set) =>
        set.partial ||
        set.stop === "interrupted" ||
        !Number.isFinite(set.kg) ||
        !Number.isFinite(set.reps),
    )
  )
    return result("incomplete");
  if (reserve(first) === null || sets.some((set) => set.stop === "unknown"))
    return result("unknown");

  const previous = cs.lastWithFirst;
  if (
    item.type !== "bodyweight" &&
    target.kg !== null &&
    target.kg > 0 &&
    (first.kg >= target.kg * 2 || first.kg <= target.kg / 2) &&
    !(previous && same(previous.first!.kg, first.kg))
  )
    return result("outlier");

  const effective = supports(first, target.rir);
  const short = effective < goal;
  if (first.reps < asked && reserve(first)! > target.rir)
    return result("early");
  if (target.rir > 0 && sets.some((set) => reserve(set) === 0))
    return result("failure", effective, short);
  if (collapsed(planned, item, cs.lastComparable))
    return result("collapse", effective, short);
  return result(short ? "miss" : "ok", effective, short);
}

/**
 * The latest session that can supply a load. Complete work with unknown effort
 * is a fallback, read as if nothing was left in reserve.
 */
function latestLoad(list: Exposure[]): Exposure | undefined {
  for (let i = list.length - 1; i >= 0; i--)
    if (usable(list[i]!)) return list[i];
  for (let i = list.length - 1; i >= 0; i--)
    if (list[i]!.kind === "unknown") return list[i];
  return undefined;
}

/** Normal completed sessions for this exercise, oldest first. */
function placesOf(slot: Slot, state: State, anywhere = false): Place[] {
  // Only prescription evidence resets. The discomfort check still reads all history.
  const out: Place[] = [];
  const history = state.history;
  const rawStart = state.loadStart ?? 0;
  const start =
    rawStart < 0 ? Math.max(history.length + rawStart, 0) : rawStart;
  const exId = slot.exerciseId;
  const slotId = slot.id;
  for (let i = start; i < history.length; i++) {
    const session = history[i]!;
    if (session.deload || session.finishedAt === null) continue;
    const entries = session.entries;
    for (let j = 0; j < entries.length; j++) {
      const s = entries[j]!.slot;
      if (s.exerciseId === exId && (anywhere || s.id === slotId))
        out.push({ session, index: j });
    }
  }
  return out;
}

function classifyAll(places: Place[]): Exposure[] {
  const found: Exposure[] = new Array(places.length);
  const cs = newClassifyState();
  for (let i = 0; i < places.length; i++) {
    const { session, index } = places[i]!;
    const exp = classifyNext(session, session.entries[index]!, cs);
    found[i] = exp;
    recordExposure(cs, exp);
  }
  return found;
}

/** Every session, whatever came before it. A record of loads, not of progress. */
const exposures = (slot: Slot, state: State, anywhere = false): Exposure[] =>
  classifyAll(placesOf(slot, state, anywhere));

/** Related work before this exercise in today's plan. */
function contextNow(slot: Slot, state: State): Context | undefined {
  const slots = state.plan.days.find((d) =>
    d.slots.some((s) => s.id === slot.id),
  )?.slots;
  return (
    slots &&
    plannedContext(
      slots.map((s) => (s.id === slot.id ? slot : s)),
      slots.findIndex((s) => s.id === slot.id),
    )
  );
}

/**
 * Sessions with the same related work before this exercise. Only these can show
 * a gain or a miss. The default is the order in today's plan. Volume decisions
 * rely on that default, because they are about the planned work.
 */
function comparable(
  slot: Slot,
  state: State,
  context = contextNow(slot, state),
  planned = context,
): Exposure[] {
  const places = placesOf(slot, state);
  return classifyAll(
    context ? comparablePlaces(places, context, planned) : places,
  );
}

function stepOf(slot: Slot, item: Exercise): number {
  const step = slot.increment ?? item.loadIncrement;
  return Number.isFinite(step) && step > 0 ? step : 0;
}

interface Caution {
  /** Discomfort is the latest thing logged. Skipping does not change that. */
  active: boolean;
  /**
   * Heaviest load to suggest: the lightest one tied to the report, then the
   * heaviest completed without discomfort since. Null when nothing was logged.
   */
  kg: number | null;
  /** Last known ceiling, kept for the explanation when `kg` is null. */
  limit: number | null;
  reps: number;
  /** History index of the report. Earlier evidence no longer earns progress. */
  since: number;
}

/**
 * What discomfort still means for this exercise in any slot, block or lighter
 * week. It never expires on its own, but it follows comfortable work upwards.
 */
function cautionFor(slot: Slot, state: State): Caution | null {
  const history = state.history;
  const exId = slot.exerciseId;
  // Fast exit: if discomfort was never reported for this exercise, caution is null.
  let anyDiscomfort = false;
  for (let i = 0; i < history.length; i++) {
    const session = history[i]!;
    if (session.finishedAt === null) continue;
    const entries = session.entries;
    for (let j = 0; j < entries.length; j++) {
      const entry = entries[j]!;
      if (entry.slot.exerciseId === exId && hadDiscomfort(session, entry)) {
        anyDiscomfort = true;
        break;
      }
    }
    if (anyDiscomfort) break;
  }
  if (!anyDiscomfort) return null;

  let caution = null as Caution | null;
  const cs = newClassifyState();
  for (let since = 0; since < history.length; since++) {
    const session = history[since]!;
    if (session.finishedAt === null) continue;
    const found: Exposure[] = [];
    for (let j = 0; j < session.entries.length; j++) {
      const entry = session.entries[j]!;
      if (entry.slot.exerciseId !== exId) continue;
      // Note: within one session, every matching entry classifies against the
      // prior sessions' state (matching original `session.entries.filter(...).map(...); past.push(...found)`).
      found.push(classifyNext(session, entry, cs));
    }
    for (let j = 0; j < found.length; j++) recordExposure(cs, found[j]!);

    const affected = found.filter((x) => x.kind === "discomfort");
    if (affected.length) {
      const logged = affected.flatMap((x) => x.entry.sets.filter(isLogged));
      const telling = affected.flatMap((x) =>
        x.entry.sets
          .filter(isLogged)
          .filter((set, i) => i === 0 || set.stop === "discomfort"),
      );
      const before: number | null = caution?.limit ?? null;
      const kg: number | null = logged.length
        ? lowest(before, ...logged.map((set) => set.kg))
        : null;
      caution = {
        active: true,
        kg,
        limit: kg ?? before,
        reps: logged.length ? Math.min(...telling.map((set) => set.reps)) : 1,
        since,
      };
      continue;
    }

    for (const { kind, entry } of found) {
      const set = entry.sets.find(isLogged);
      if (!caution || !set) continue;
      // Only a complete, controlled session shows a heavier load is fine.
      const clean = kind === "ok" || kind === "unknown" || kind === "early";
      if (!caution.active && !(clean && set.kg > caution.kg!)) continue;
      const kg: number = clean ? set.kg : lowest(set.kg, caution.limit)!;
      caution = { ...caution, active: false, kg, limit: kg, reps: set.reps };
    }
  }
  return caution;
}

function lightTarget(slot: Slot, state: State): Target {
  const item = exercise(slot.exerciseId);
  const own = exposures(slot, state);
  const effort = state.plan.profile.rir;
  const rir = effort + DELOAD_RESERVE;
  const recent = own.filter((x) => x.entry.sets.some(isLogged)).at(-1);
  const logged = recent?.entry.sets.filter(isLogged) ?? [];
  const sets = Math.min(
    slot.sets,
    Math.ceil(slot.sets / 2),
    logged.length || slot.sets,
  );
  const caution = cautionFor(slot, state);

  const block = own.filter(
    (x) => usable(x) && x.session.blockId === state.blockId,
  );
  const latest =
    block.at(-1) ??
    own.filter(usable).at(-1) ??
    latestLoad(exposures(slot, state, true));
  const start = block.find((x) => x.kind === "ok") ?? latest;

  if (caution?.active && (!start || caution.kg === null))
    return {
      kg: item.type === "bodyweight" ? 0 : null,
      reps: 1,
      rir,
      sets,
      reason: `Lighter week. You reported discomfort and there is no comfortable load to go by.${caution.limit === null ? "" : ` Do not go above ${weight(caution.limit, item)}.`} Skipping or swapping is fine. If you do train it, use only what feels comfortable.`,
    };
  if (!start || !latest) {
    const known = caution?.kg ?? null;
    return {
      kg: known ?? (item.type === "bodyweight" ? 0 : null),
      reps:
        known === null
          ? item.repLow
          : Math.max(1, Math.min(item.repHigh, caution!.reps) - DELOAD_RESERVE),
      rir,
      sets,
      reason:
        known === null
          ? `Lighter week. There is no comparable weight to use, so choose one that feels easy and leaves ${plural(rir, "rep")} in reserve.`
          : `Lighter week. ${weight(known, item)} is the most you have lifted without discomfort since your report, so go no heavier than that. Adjust or skip if it returns.`,
    };
  }

  const base = start.first!.kg <= latest.first!.kg ? start : latest;
  const earlier = base.first!.kg;
  // Whatever was lifted most recently also caps the week, even if that session
  // was too incomplete or uncertain to set a normal target.
  const cap = logged[0];
  const kg = lowest(earlier, cap?.kg, caution?.kg)!;
  const easier =
    Math.min(item.repHigh, supports(base.first!, effort)) - DELOAD_RESERVE;
  const reps = Math.max(
    1,
    Math.min(
      easier,
      // Fewer reps at a heavier weight say nothing about this one.
      cap && cap.kg <= earlier ? cap.reps : easier,
      caution && (caution.active || same(kg, caution.kg!))
        ? caution.reps
        : easier,
    ),
  );
  const amount = `${plural(sets, "set")} with about ${plural(rir, "rep")} in reserve`;
  return {
    kg,
    reps,
    rir,
    sets,
    reason: caution?.active
      ? `Lighter week. You reported discomfort, so treat ${weight(kg, item)} as a ceiling, not a goal. Skipping or swapping is fine. If it feels comfortable, do up to ${amount}.`
      : caution && kg < earlier && same(kg, caution.kg!)
        ? `Lighter week. ${weight(kg, item)} is the most you have lifted without discomfort since your report, so go no heavier than that. Do up to ${amount}, and adjust or skip if it returns.`
        : kg < earlier
          ? `Lighter week. You last used ${weight(kg, item)}, so go no heavier than that. Do ${amount}. This will not affect your normal targets.`
          : `Lighter week. Use ${weight(kg, item)}, a load you have already handled, for ${amount}. This will not affect your normal targets.`,
  };
}

function toolsFor(slot: Slot, state: State) {
  const item = exercise(slot.exerciseId);
  const rir = state.plan.profile.rir;
  const step = stepOf(slot, item);
  const low = item.repLow;
  const isLarge = (kg: number) =>
    item.type !== "bodyweight" && kg > 0 && step / kg > LARGE_STEP;
  const topAt = (kg: number) =>
    step === 0
      ? Math.max(item.repHigh, NO_STEP_TOP)
      : item.repHigh + (isLarge(kg) ? WIDER_REPS : 0);
  const show = (kg: number) => weight(kg, item);
  const make = (
    kg: number | null,
    reps: number,
    reason: string,
    tryExtra = false,
  ): Target => ({
    kg: kg === null ? null : tidy(kg),
    reps,
    rir,
    sets: slot.sets,
    reason,
    ...(tryExtra ? { tryExtra: true } : {}),
  });
  const cold = (reason: string) =>
    make(item.type === "bodyweight" ? 0 : null, low, reason);
  return { item, rir, step, low, isLarge, topAt, show, make, cold };
}

export function prescribe(slot: Slot, state: State): Target {
  if (isDeload(state)) return lightTarget(slot, state);

  const { item, rir, low, topAt, show, make, cold } = toolsFor(slot, state);
  const caution = cautionFor(slot, state);
  const everything = exposures(slot, state);
  if (caution?.active) {
    if (caution.kg === null)
      return cold(
        `You reported discomfort and logged no load, so there is no weight to suggest.${caution.limit === null ? "" : ` Do not go above ${show(caution.limit)}.`} Skip, swap or adjust this exercise. If you do train it, use only what feels comfortable, for as few reps as you like.`,
      );
    const source = (
      everything.some((x) => x.kind !== "skipped")
        ? everything
        : exposures(slot, state, true)
    )
      .filter((x) => x.kind !== "skipped")
      .at(-1);
    const ceiling = lowest(
      source?.entry.target.kg,
      source?.first?.kg,
      caution.kg,
    )!;
    return make(
      ceiling,
      Math.min(source?.entry.target.reps ?? low, Math.max(1, caution.reps)),
      `You reported discomfort last time. Treat ${show(ceiling)} and the rep count as limits, not goals. Skip or swap this exercise if needed. Stop if discomfort returns.`,
    );
  }

  // Work from before a discomfort report cannot earn or restore a target.
  const since = (list: Exposure[]) =>
    list.filter(
      (x) =>
        x.kind !== "skipped" &&
        (!caution || state.history.indexOf(x.session) > caution.since),
    );
  const trained = since(everything);
  const latest = trained.at(-1);

  if (caution) {
    // A heavier attempt that was cut short or too hard does not count yet.
    const unproven =
      latest?.first &&
      latest.first.kg > Math.max(caution.kg!, latest.entry.target.kg ?? 0);
    if (!latest || unproven) {
      const before = everything.filter(usable).at(-1)?.first;
      const kg = lowest(before?.kg, caution.kg)!;
      return make(
        kg,
        clamp(
          Math.min(before ? supports(before, rir) : Infinity, caution.reps),
          low,
          topAt(kg),
        ),
        `You reported discomfort with this exercise earlier. ${show(caution.kg!)} is the most you have used without discomfort since, so ${same(kg, caution.kg!) ? "continue from there" : `${show(kg)} is a safe place to restart`}. Comfortable sessions build it back up, or you can choose a heavier weight yourself when ready. Adjust or skip if it returns.`,
      );
    }
  }

  if (!latest) {
    const other = latestLoad(exposures(slot, state, true));
    if (
      !other &&
      state.loadStart &&
      !everything.length &&
      item.type !== "bodyweight"
    )
      return cold(
        "Choose your starting weight. Past sets are still in History.",
      );
    if (!other)
      return cold(
        item.type === "bodyweight"
          ? `First time here. Start with bodyweight and stop with about ${plural(rir, "rep")} in reserve. Use an easier variation if ${plural(low, "rep")} is too many.`
          : `First time here. Choose a weight you can lift for about ${plural(low, "rep")} with ${rir} left. Two complete workouts set your baseline.`,
      );
    // An attempt that fell below range does not become the load elsewhere.
    const tried = other.entry.target;
    const failed =
      other.kind !== "ok" &&
      tried.kg !== null &&
      other.first!.kg > tried.kg &&
      supports(other.first!, tried.rir) < low;
    const kg = failed ? tried.kg! : other.first!.kg;
    return make(
      kg,
      clamp(
        failed
          ? tried.reps - Math.max(0, rir - tried.rir)
          : supports(other.first!, rir),
        low,
        topAt(kg),
      ),
      `${failed ? `${show(kg)} was your target` : `You last used ${show(kg)}`} for this exercise at a different point in your plan. Start there and adjust if needed. Two complete workouts here set the baseline.`,
    );
  }

  /** Keeps a load as a reference, without any increase it had earned. */
  const withhold = (from: Target, list: Exposure[], reason: string): Target => {
    const proof = latestLoad(list)?.first;
    const kg = lowest(
      from.kg,
      from.kg === null ? null : proof?.kg,
      caution?.kg,
    );
    const reps =
      proof && from.kg !== null && kg !== null && kg < from.kg
        ? clamp(supports(proof, rir), low, topAt(kg))
        : from.reps;
    return make(kg, reps, reason);
  };

  // Regularly doing more or fewer earlier sets than planned is still a fair
  // comparison, as long as it is the same from one session to the next.
  const planned = contextNow(slot, state);
  const usual = planned && usualContext(placesOf(slot, state), planned);
  const habit =
    planned && usual && !sameContext(usual, planned)
      ? ` This compares workouts with your usual earlier related work, about ${plural(usual.sets, "set")} instead of the planned ${planned.sets}.`
      : "";
  const performed = since(comparable(slot, state, usual, planned));
  const last = performed.at(-1);
  if (!last) {
    // Read the old sessions by their own order, then carry over only the load.
    const index = latest.session.entries.indexOf(latest.entry);
    const before = since(
      comparable(slot, state, performedContext(latest.session, index)),
    );
    const list = before.at(-1)?.session === latest.session ? before : trained;
    const from = fromEvidence(slot, state, list);
    const target = withhold(from, list, "");
    return {
      ...target,
      reason: `The related work before this exercise is different from last time, so this starts a new comparison. ${target.kg === null ? "Choose a comfortable weight" : `Use ${show(target.kg)} as a reference, not a test`}. Reps may differ. Two comparable sessions here set the baseline. This goes by planned order, because the order you actually trained in is not recorded.`,
    };
  }

  const evidence = fromEvidence(slot, state, performed);
  const target = { ...evidence, reason: `${evidence.reason}${habit}` };
  if (latest.session === last.session) return target;
  const cutShort =
    habit &&
    !settled({
      session: latest.session,
      index: latest.session.entries.indexOf(latest.entry),
    });
  const aside = `Earlier related work was ${cutShort ? "uncomfortable or cut short" : "different"} last workout, so that result is not compared.`;
  // It cannot count as a miss, but a hard day is no reason to push on either.
  return latest.kind === "ok"
    ? { ...target, reason: `${target.reason} ${aside}` }
    : withhold(
        target,
        performed,
        `${aside} The target holds until you repeat the usual workout.`,
      );
}

/** The next target from comparable sessions, oldest first and never empty. */
function fromEvidence(slot: Slot, state: State, performed: Exposure[]): Target {
  const { item, rir, step, low, isLarge, topAt, show, make, cold } = toolsFor(
    slot,
    state,
  );
  const last = performed.at(-1)!;
  const planned = last.entry.target;
  const first = last.first;
  // More reserve at the same weight means fewer reps.
  const plannedReps = Math.max(
    low,
    planned.reps - Math.max(0, rir - planned.rir),
  );

  // A heavier choice stays only if it was within range at the planned effort.
  if (
    first &&
    planned.kg !== null &&
    first.kg > planned.kg &&
    ["unknown", "failure", "collapse", "miss"].includes(last.kind) &&
    supports(first, planned.rir) < low
  )
    return make(
      planned.kg,
      plannedReps,
      `You tried ${show(first.kg)} for ${plural(first.reps, "rep")} with ${reserve(first) === null ? "unknown effort" : `${reserve(first)} in reserve`}. That does not yet show ${plural(low, "rep")} with ${planned.rir} left, so return to ${show(planned.kg)} for now. You can still choose a heavier weight yourself.`,
    );

  if (!usable(last)) {
    const hold = (
      reason: string,
      kg = planned.kg ?? first?.kg ?? null,
      reps = plannedReps,
    ) => (kg === null ? cold(reason) : make(kg, reps, reason));
    if (last.kind === "unknown") {
      let unknown = 0;
      for (const x of [...performed].reverse()) {
        if (x.kind !== "unknown") break;
        unknown++;
      }
      // Planned reps belong to the planned weight, not a heavier choice.
      const reps =
        planned.kg !== null && first!.kg > planned.kg
          ? Math.min(plannedReps, Math.max(low, supports(first!, rir)))
          : plannedReps;
      return hold(
        unknown >= EXPOSURES
          ? `Effort was unknown ${unknown} times in a row, so ${show(first!.kg)} stays. Review the weight or reps yourself, or ${reserve(first!) === null ? "estimate reps in reserve on the first set" : "note what stopped any set that falls short"}.`
          : reserve(first!) === null
            ? `Effort was unknown last time, so ${show(first!.kg)} stays. Estimate reps in reserve on the first set to unlock progress.`
            : `You were not sure why a set ended last time, so ${show(first!.kg)} stays. If a set falls short again, note what stopped it to unlock progress.`,
        first!.kg,
        reps,
      );
    }
    if (last.kind === "outlier")
      return hold(
        `You logged ${show(first!.kg)} against a target of ${show(planned.kg!)}. Check that entry. The target stays until a second workout confirms it.`,
      );
    if (last.kind === "early")
      return hold(
        `You stopped at ${plural(first!.reps, "rep")} with ${first!.rir} left. That is an early stop, not lost strength, so the target stays.`,
      );
    return hold(
      first
        ? "Last workout was incomplete or interrupted, so the target stays."
        : "The first set was missing last time, so there is nothing fair to compare. The target stays.",
    );
  }

  const kg = first!.kg;
  const top = topAt(kg);
  const atTarget = planned.kg !== null && same(kg, planned.kg);
  // A first sample sets its own level, whatever the carried target said.
  let base = clamp(
    atTarget && !last.fresh ? last.goal : last.effective,
    low,
    top,
  );
  if (last.kind === "ok")
    base = clamp(Math.max(base, last.effective), low, top);

  if (planned.rir !== rir) {
    const reps = clamp(base - Math.max(0, rir - planned.rir), low, top);
    return make(
      kg,
      reps,
      `Your effort target changed from ${planned.rir} to ${rir} in reserve. Keep ${show(kg)} and settle into the new effort first.`,
    );
  }

  const sameBlock = last.session.blockId === state.blockId;
  if (slot.sets > planned.sets || (sameBlock && slot.sets < planned.sets))
    return make(
      kg,
      base,
      `Sets changed from ${planned.sets} to ${slot.sets}. Weight and reps stay put so only one thing changes at a time.`,
    );

  // Trailing sessions at this weight. Missing evidence is neutral.
  const recent: Exposure[] = [];
  for (const x of [...performed].reverse()) {
    if (!usable(x)) continue;
    if (!same(x.first!.kg, kg)) break;
    recent.push(x);
  }

  if (last.kind !== "ok") {
    const misses = recent.slice(0, EXPOSURES);
    if (misses.length === EXPOSURES && misses.every((x) => x.short)) {
      const best = Math.max(...misses.map((x) => x.effective));
      if (best >= low && best < base)
        return make(
          kg,
          best,
          `Two workouts fell short of the target at the intended effort. Keep ${show(kg)} and aim for ${plural(best, "rep")}, then build again.`,
        );
      if (best < low) {
        const lighter = tidy(kg - step);
        if (
          step > 0 &&
          (lighter > 0 || (item.type === "bodyweight" && lighter === 0))
        ) {
          const met = performed
            .filter((x) => x.kind === "ok" && same(x.first!.kg, lighter))
            .at(-1);
          return make(
            lighter,
            met ? clamp(supports(met.first!, rir), low, topAt(lighter)) : low,
            `Two workouts at ${show(kg)} fell below ${plural(low, "rep")} at the intended effort. Take one step back to ${show(lighter)}.`,
          );
        }
        return make(
          kg,
          low,
          `Two workouts fell below ${plural(low, "rep")} and no smaller weight step is available. Stop at your effort target, or choose an easier variation.`,
        );
      }
    }
    if (last.kind === "collapse") {
      const again = recent[1]?.kind === "collapse";
      return make(
        kg,
        base,
        again
          ? `Later sets dropped sharply again, so ${show(kg)} stays. Review rest time, first-set effort or setup before pushing further.`
          : `Later sets dropped sharply, so ${show(kg)} stays. Check rest time and first-set effort.`,
      );
    }
    if (last.kind === "failure")
      return make(
        kg,
        base,
        `You reached failure when the plan was to keep ${rir} in reserve. Keep ${show(kg)} and stop at that effort, even if it means fewer reps.`,
      );
    if (last.fresh)
      return make(
        kg,
        base,
        `First comparable workout here: ${plural(last.effective, "rep")} at the intended effort. It is a starting sample, so ${show(kg)} stays. Stop at your effort target, even below ${plural(low, "rep")}.`,
      );
    return make(
      kg,
      base,
      `One workout came in under target. That can be normal variation, so ${show(kg)} × ${base} stays.`,
    );
  }

  let confirmed = 0;
  for (const x of recent) {
    if (x.kind !== "ok" || supports(x.first!, rir) < base) break;
    confirmed++;
  }
  if (confirmed < EXPOSURES)
    return make(
      kg,
      base,
      !atTarget && planned.kg !== null
        ? `You chose ${show(kg)} instead of ${show(planned.kg)}, so that is the new baseline. Repeat ${plural(base, "rep")} to confirm it.`
        : `You supported ${plural(base, "rep")} at ${show(kg)} once. Repeat it with ${rir} in reserve to confirm the baseline.`,
    );

  const shown = recent.slice(0, confirmed);
  const reserves = shown.slice(0, EXPOSURES).map((x) => reserve(x.first!)!);
  const spare = Math.min(...reserves);
  const surplus = spare - rir >= CLEAR_SURPLUS;
  const times = confirmed === 2 ? "twice" : `${confirmed} times`;
  const evidence = surplus
    ? `You completed ${plural(base, "rep")} at ${show(kg)} ${times}, most recently with at least ${spare} in reserve against a target of ${rir}.`
    : shown.some((x) => reserve(x.first!)! < rir)
      ? `Allowing for the effort you logged, you have shown ${plural(base, "rep")} at ${show(kg)} ${times}.`
      : `You completed ${plural(base, "rep")} at ${show(kg)} at the intended effort${shown.some((x) => reserve(x.first!)! > rir) ? " or easier" : ""} ${times}.`;
  // Estimated reserve is noisy, so a larger jump is the lifter's own choice.
  const recalibrate = surplus
    ? step > 0
      ? " If that estimate feels right, this weight may be too light. You can choose a heavier one yourself, and it becomes your new baseline."
      : " If that estimate feels right, you can choose a harder variation or add load yourself."
    : "";

  if (base < top) {
    const tries = shown.filter(
      (x) => x.entry.target.tryExtra && x.effective === base,
    ).length;
    const wider =
      base >= item.repHigh
        ? step === 0
          ? " No weight step is set, so progress comes from reps."
          : ` The next step is a big jump to ${show(kg + step)}, so build a few more reps first.`
        : "";
    return make(
      kg,
      base,
      tries >= STALLED_TRIES
        ? `${plural(base, "rep")} at ${show(kg)} is steady, but the extra rep has not come in ${tries} tries. Review rest, setup or rep range. Try ${base + 1} only if you can still keep ${rir} in reserve.${recalibrate}`
        : `${evidence} Try ${base + 1} on the first set if you can still keep ${rir} in reserve. ${base} is fine.${wider}${recalibrate}`,
      true,
    );
  }

  if (step === 0)
    return make(
      kg,
      base,
      `You are at ${plural(base, "rep")} with no weight step set. Add a weight step or choose a harder variation to progress.`,
    );
  const heavier = tidy(kg + step);
  return make(
    heavier,
    low,
    `${evidence} Move to ${show(heavier)} and restart at ${plural(low, "rep")}.${isLarge(kg) ? ` This is a big jump, so treat it as a trial and return to ${show(kg)} if needed.` : ""}${recalibrate}`,
  );
}

interface Work {
  session: Session;
  entries: Entry[];
}

interface BlockCache {
  /** Finished non-deload sessions of `state.blockId`, in history order. */
  sessions: Session[];
  /** Non-deload sessions of `state.blockId` (including unfinished) for reservedPlan. */
  nonDeload: Session[];
  byPass: Map<number, Session[]>;
  workByMuscle: Map<Muscle, Work[]>;
  indexOf: Map<Session, number>;
  /** The muscles that the plan of today has a lift for. */
  uses: Uses;
}

type Uses = typeof usedMuscles;

/** Whether the plan has the lift for this muscle. */
const serves = (uses: Uses, slot: Slot, muscle: Muscle) =>
  uses(slot.exerciseId).includes(muscle);

/**
 * What was said about a muscle after a workout. A workout asks about the muscle
 * in the library, so a lift that a plan has for another one has its answers
 * there. `entries` are the ones for the muscle. An answer about the muscle
 * itself comes first.
 */
const saidOf = (
  session: Session,
  entries: Entry[],
  muscle: Muscle,
): Feedback | undefined =>
  session.feedback[
    entries.some((e) => muscleOf(e.slot) === muscle)
      ? muscle
      : muscleOf(entries[0]!.slot)
  ];

function buildBlockCache(state: State): BlockCache {
  const sessions: Session[] = [];
  const nonDeload: Session[] = [];
  const byPass = new Map<number, Session[]>();
  const workByMuscle = new Map<Muscle, Work[]>();
  const indexOf = new Map<Session, number>();
  const uses = usesOf(state.plan);
  const { history, blockId } = state;
  for (let i = 0; i < history.length; i++) {
    const s = history[i]!;
    indexOf.set(s, i);
    if (s.blockId !== blockId || s.deload) continue;
    nonDeload.push(s);
    if (s.finishedAt === null) continue;
    sessions.push(s);
    let passList = byPass.get(s.pass);
    if (!passList) byPass.set(s.pass, (passList = []));
    passList.push(s);
    let grouped: Map<Muscle, Entry[]> | null = null;
    for (let j = 0; j < s.entries.length; j++) {
      const e = s.entries[j]!;
      for (const m of uses(e.slot.exerciseId)) {
        grouped ??= new Map();
        let list = grouped.get(m);
        if (!list) grouped.set(m, (list = []));
        list.push(e);
      }
    }
    if (grouped) {
      for (const [m, entries] of grouped) {
        let w = workByMuscle.get(m);
        if (!w) workByMuscle.set(m, (w = []));
        w.push({ session: s, entries });
      }
    }
  }
  return { sessions, nonDeload, byPass, workByMuscle, indexOf, uses };
}

/** The pass must match today's plan, or its recovery describes other work. */
function matchesPlan(
  state: State,
  pass: number,
  muscle: Muscle,
  work: Work[],
  cache: BlockCache,
) {
  const days = new Set(state.plan.days.map((d) => d.id));
  const passSessions = cache.byPass.get(pass) ?? [];
  const trained = new Set(passSessions.map((s) => s.dayId));
  if (days.size !== trained.size || [...days].some((id) => !trained.has(id)))
    return false;
  const key = (dayId: string, s: Slot) =>
    JSON.stringify([dayId, s.id, s.exerciseId, s.sets]);
  const now = state.plan.days
    .flatMap((d) =>
      d.slots
        .filter((s) => serves(cache.uses, s, muscle))
        .map((s) => key(d.id, s)),
    )
    .sort();
  const then = work
    .flatMap((x) => x.entries.map((e) => key(x.session.dayId, e.slot)))
    .sort();
  return now.length > 0 && now.join() === then.join();
}

interface Verdict {
  delta: 0 | 1 | -1;
  /** Everything is in except the final recovery answer. */
  pending: boolean;
  declined: Set<string>;
}

/** One decision from every exposure in a pass, never one per session. */
function assess(
  state: State,
  muscle: Muscle,
  pass: number,
  cache: BlockCache,
  assumed?: Recovery,
): Verdict {
  const declined = new Set<string>();
  const hold: Verdict = { delta: 0, pending: false, declined };
  const all = cache.workByMuscle.get(muscle) ?? [];
  const work = all.filter((x) => x.session.pass === pass);
  if (!work.length || !matchesPlan(state, pass, muscle, work, cache))
    return hold;

  const final = work.at(-1)!;
  const finalPos = all.indexOf(final);
  const later = all[finalPos + 1];
  const said = (x: Work) => saidOf(x.session, x.entries, muscle);
  const missing = said(final)?.recovery === undefined;
  if (missing && assumed === undefined) return { ...hold, pending: !later };
  const recoveryOf = (x: Work) =>
    said(x)?.recovery ?? (x === final ? assumed : undefined);

  if (
    work.some(
      (x) => recoveryOf(x) === undefined || said(x)?.workload === undefined,
    )
  )
    return hold;

  const next = finalPos + 1;
  const wantsGrow =
    work.every(
      (x) => recoveryOf(x) === "early" && said(x)!.workload === "easy",
    ) &&
    !all.slice(next).some((x) => {
      const feedback = said(x);
      return feedback?.workload === "hard" || feedback?.recovery === "sore";
    });
  const lastTwo = all.slice(0, next).slice(-2);
  let wantsShrink = false;
  if (lastTwo.length === 2 && lastTwo.every((x) => recoveryOf(x) === "sore")) {
    const sets = new Map(
      state.plan.days.flatMap((d) => d.slots.map((s) => [s.id, s.sets])),
    );
    wantsShrink = lastTwo.every((x) =>
      x.entries.every((e) => e.slot.sets <= (sets.get(e.slot.id) ?? 0)),
    );
  }
  // If neither growth nor reduction signals are present, the verdict is always hold.
  if (!wantsGrow && !wantsShrink) return hold;

  // Discomfort vetoes growth until later work has set a new baseline.
  let reported = -1;
  for (let i = state.history.length - 1; i >= 0; i--) {
    const s = state.history[i]!;
    if (
      s.finishedAt !== null &&
      s.entries.some(
        (e) => serves(cache.uses, e.slot, muscle) && hadDiscomfort(s, e),
      )
    ) {
      reported = i;
      break;
    }
  }
  let steady = true;
  for (const { session, entries } of work) {
    const sessionIdx = cache.indexOf.get(session) ?? -1;
    for (const entry of entries) {
      const until = (list: Exposure[]) =>
        list.filter((x) => (cache.indexOf.get(x.session) ?? -1) <= sessionIdx);
      const every = until(exposures(entry.slot, state));
      const latest = every.at(-1);
      if (!latest || latest.session !== session || !usable(latest)) return hold;
      // The first usable session calibrates, so it says nothing about volume.
      if (!every.slice(0, -1).some(usable)) return hold;

      // After an order change, soreness still counts but reps prove nothing.
      const past = until(comparable(entry.slot, state));
      const now = past.at(-1);
      const before = past.slice(0, -1).filter(usable).at(-1);
      if (!now || now.session !== session || !before) {
        steady = false;
        continue;
      }
      if (
        now.kind !== "ok" ||
        (cache.indexOf.get(before.session) ?? -1) <= reported
      )
        steady = false;
      if (
        now.kind !== "ok" &&
        same(now.first!.kg, before.first!.kg) &&
        (now.effective < before.effective || now.kind === "collapse")
      )
        declined.add(entry.slot.id);
    }
  }

  // Recovery may be answered after skipped sessions, so measure rest from
  // training to training.
  const trained = (x: Work) => x.entries.some((e) => e.sets.some(isLogged));
  const back = all.findIndex((x, i) => i >= next && trained(x));
  let rested = work[0]!.session.startedAt;
  const spaced = all
    .slice(all.indexOf(work[0]!), back < 0 ? all.length : back + 1)
    .every((x) => {
      const close = x.session.startedAt - rested < LONG_GAP;
      if (trained(x)) rested = x.session.startedAt;
      return close;
    });
  if (wantsGrow && steady && spaced)
    return { delta: 1, pending: false, declined };

  // Two sore exposures in a row, which may span passes, plus a second signal.
  // Soreness from before a set was removed says nothing about what is left.
  if (
    wantsShrink &&
    (declined.size > 0 || work.some((x) => said(x)!.workload === "hard"))
  )
    return { delta: -1, pending: false, declined };
  return hold;
}

const offerId = (state: State, pass: number, muscle: Muscle) =>
  `${state.blockId}:${pass}:${muscle}`;

/** Growth is opt-in on a cut. Reductions suit any muscle given direct work. */
function allows(state: State, muscle: Muscle, delta: 1 | -1): boolean {
  const { profile } = state.plan;
  const priority = profile.priorities[muscle];
  if (delta === -1) return priority !== "off";
  return (
    (!profile.cutting || profile.allowCutAdditions === true) &&
    profile.goal !== "maintain" &&
    (priority === "grow" || priority === "emphasize")
  );
}

/**
 * The plan used to check room for growth. A set removed by a recent decision
 * keeps its place until that slot is trained again, so accepting one offer
 * cannot move another that is still on screen.
 */
function reservedPlan(state: State, cache: BlockCache): Plan {
  const decided = new Set(
    muscles.filter((m) =>
      [1, 2].some((ago) =>
        state.resolved.includes(offerId(state, state.pass - ago, m)),
      ),
    ),
  );
  const trained = new Map<string, number>();
  for (const { entries } of cache.nonDeload)
    for (const { slot } of entries) trained.set(slot.id, slot.sets);
  return {
    ...state.plan,
    days: state.plan.days.map((day) => ({
      ...day,
      slots: day.slots.map((slot) =>
        cache.uses(slot.exerciseId).some((m) => decided.has(m))
          ? { ...slot, sets: Math.max(slot.sets, trained.get(slot.id) ?? 0) }
          : slot,
      ),
    })),
  };
}

/** Whether a normal session of this day is still to come in the block. */
function hasFuture(state: State, day: Day): boolean {
  if (state.pass < state.buildingPasses) return true;
  return (
    state.pass === state.buildingPasses &&
    !state.doneDayIds.includes(day.id) &&
    state.active?.dayId !== day.id
  );
}

function withSets(day: Day, slotId: string, delta: number): Day {
  return {
    ...day,
    slots: day.slots.map((s) =>
      s.id === slotId ? { ...s, sets: s.sets + delta } : s,
    ),
  };
}

const nameOf = (muscle: Muscle) => muscle.replaceAll("_", " ");
const listed = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
/** Every muscle that a lift works, the one in the library first. */
const worked = (slot: Slot): Muscle[] => [
  muscleOf(slot),
  ...overlaps(slot.exerciseId),
];
/** It works the muscle, and the plan has it for another one. */
const contributes = (uses: Uses, slot: Slot, muscle: Muscle) =>
  worked(slot).includes(muscle) && !serves(uses, slot, muscle);

const inPass = (cache: BlockCache, pass: number): Session[] =>
  cache.byPass.get(pass) ?? [];

/**
 * Why other lifts that work this muscle make its easy recovery hard to read, or
 * null when they were all done and are still planned. A swap within the same
 * movement pattern counts as the same work.
 */
function contributorHold(
  state: State,
  muscle: Muscle,
  pass: number,
  cache: BlockCache,
): string | null {
  const key = (dayId: string, s: Slot) =>
    JSON.stringify([dayId, pattern(s.exerciseId), s.sets]);
  const done = inPass(cache, pass).flatMap((session) =>
    session.entries
      .filter((e) => contributes(cache.uses, e.slot, muscle))
      .map((entry) => ({ session, entry })),
  );
  const unfinished = done.find(({ entry }) => {
    const sets = entry.sets.slice(0, entry.slot.sets);
    return (
      sets.length < entry.slot.sets ||
      sets.some((x) => !isLogged(x) || x.partial || x.stop === "interrupted")
    );
  });
  if (unfinished)
    return `${exercise(unfinished.entry.slot.exerciseId).name} also works your ${nameOf(muscle)} and was not finished, so easy recovery may not reflect the full plan.`;

  const now = state.plan.days
    .flatMap((d) =>
      d.slots
        .filter((s) => contributes(cache.uses, s, muscle))
        .map((s) => key(d.id, s)),
    )
    .sort();
  const then = done.map((x) => key(x.session.dayId, x.entry.slot)).sort();
  if (now.join() !== then.join())
    return `Other exercises that work your ${nameOf(muscle)} have changed since then. Train the new plan for a full pass first.`;

  // Discomfort still counts when it is reported after the evidence was in.
  const from = Math.min(
    ...done.map((x) => cache.indexOf.get(x.session) ?? state.history.length),
    state.history.length,
  );
  for (let i = from; i < state.history.length; i++) {
    const session = state.history[i]!;
    if (session.finishedAt === null) continue;
    for (let j = 0; j < session.entries.length; j++) {
      const e = session.entries[j]!;
      if (contributes(cache.uses, e.slot, muscle) && hadDiscomfort(session, e))
        return `You reported discomfort around ${exercise(e.slot.exerciseId).name}, which also works your ${nameOf(muscle)}.`;
    }
  }
  return null;
}

/** Whether a set here for one muscle loads another that is not ready for more. */
function burdens(
  state: State,
  slot: Slot,
  target: Muscle,
  pass: number,
  cache: BlockCache,
): boolean {
  const others = worked(slot).filter((m) => m !== target);
  return others.some((muscle) => {
    const total = (slots: Slot[]) =>
      slots.reduce(
        (n, s) => n + (serves(cache.uses, s, muscle) ? s.sets : 0),
        0,
      );
    const evidence = inPass(cache, pass);
    // Its own direct work already grew on the same evidence.
    if (
      total(state.plan.days.flatMap((d) => d.slots)) >
      total(evidence.flatMap((s) => s.entries.map((e) => e.slot)))
    )
      return true;

    const direct = state.history.flatMap((session, index) => {
      const entries = session.entries.filter((e) =>
        serves(cache.uses, e.slot, muscle),
      );
      return session.finishedAt !== null && entries.length
        ? [{ session, index, entries }]
        : [];
    });
    const reported = direct.findLast(({ session, entries }) =>
      entries.some((e) => hadDiscomfort(session, e)),
    );
    if (reported) {
      const start = evidence[0] ? (cache.indexOf.get(evidence[0]) ?? 0) : 0;
      const settled = direct.some(
        (x) =>
          x.index > reported.index &&
          x.entries.every((e) =>
            e.sets.slice(0, e.target.sets).every((set) => isLogged(set)),
          ),
      );
      if (reported.index >= start || !settled) return true;
    }

    const answers = direct
      .filter(
        ({ session }) => session.blockId === state.blockId && !session.deload,
      )
      .map((x) => saidOf(x.session, x.entries, muscle)?.recovery)
      .filter((x) => x !== undefined)
      .slice(-2);
    return answers.length === 2 && answers.every((x) => x === "sore");
  });
}

function fits(
  state: State,
  day: Day,
  slot: Slot,
  delta: 1 | -1,
  uses: Uses,
): boolean {
  if (!hasFuture(state, day)) return false;
  if (delta === -1) return slot.sets > 1;
  return (
    slot.sets < MAX_SLOT_SETS &&
    uses(slot.exerciseId).every(
      (m) => loadOn(state.plan, [day], m) < dayCap(state.plan.profile),
    ) &&
    dayMinutes(withSets(day, slot.id, 1)) <= dayLimit(state.plan, day)
  );
}

/** An addition that looked earned, and why it is not offered. */
export interface Hold {
  muscle: Muscle;
  reason: string;
}

export const volumeOffers = (state: State): Offer[] =>
  reviewVolume(state).offers;
/** Optional explanations for the screen that shows offers. */
export const volumeHolds = (state: State): Hold[] => reviewVolume(state).holds;

export function reviewVolume(state: State): { offers: Offer[]; holds: Hold[] } {
  if (state.blockComplete || state.pass > state.buildingPasses)
    return { offers: [], holds: [] };
  const cache = buildBlockCache(state);
  const { priorities } = state.plan.profile;
  const ranked = [...muscles].sort(
    (a, b) =>
      Number(priorities[b] === "emphasize") -
      Number(priorities[a] === "emphasize"),
  );
  // Additions reserve room in priority order, so all of them can be accepted.
  let reserved = reservedPlan(state, cache);
  const offers: Offer[] = [];
  const holds: Hold[] = [];
  // A lift can be there for two muscles. One set more or less is one offer.
  const taken = new Set<string>();
  // Logged time of the day as planned, from steady comparable workouts of this
  // block. The plan estimate alone can be well short for someone slower.
  const observed = new Map<string, ReturnType<typeof usualMinutes>>();
  const usual = (day: Day) => {
    if (!observed.has(day.id))
      observed.set(day.id, usualMinutes(day, state.history, state.blockId));
    return observed.get(day.id)!;
  };
  /** Minutes with one more set, going by logged time when it is reliable:
   * the usual time plus the estimate of every set reserved or added since. */
  const likely = (day: Day, slotId: string) => {
    const planned = state.plan.days.find((d) => d.id === day.id)!;
    const more = dayMinutes(withSets(day, slotId, 1));
    const usualTime = usual(planned);
    return usualTime
      ? { minutes: usualTime.minutes + more - dayMinutes(planned), usualTime }
      : { minutes: more, usualTime };
  };
  const inTime = ({ day, slot }: { day: Day; slot: Slot }) =>
    likely(day, slot.id).minutes <= dayLimit(state.plan, day);
  /** At or above the top of the weekly range. */
  const full = (days: Day[], muscle: Muscle) => {
    const { profile } = state.plan;
    // Plans from before volume levels never had a weekly ceiling.
    if (!profile.volume) return false;
    const today = days.map((day) => loadOn(state.plan, [day], muscle));
    const weekly = today.reduce((a, b) => a + b, 0);
    return weekly >= ceilingOf(profile, muscle, today.filter(Boolean).length);
  };

  for (const muscle of ranked) {
    let pass = state.pass - 1;
    // Every pass the verdict relies on.
    const used = [pass];
    let verdict = assess(state, muscle, pass, cache);
    if (verdict.pending) {
      // A muscle trained late in the pass reports recovery one pass later.
      const earlier = assess(state, muscle, pass - 1, cache);
      if (!earlier.delta) continue;
      const assumed = earlier.delta === 1 ? "early" : "sore";
      if (assess(state, muscle, pass, cache, assumed).delta !== earlier.delta)
        continue;
      pass -= 1;
      used.push(pass);
      verdict = earlier;
    }
    const { delta, declined } = verdict;
    if (!delta || !allows(state, muscle, delta)) continue;
    // After any decision, train a full pass before suggesting growth again.
    if (
      delta === 1 &&
      state.resolved.includes(offerId(state, pass - 1, muscle))
    )
      continue;

    const label = nameOf(muscle);
    const explain = (reason: string) => {
      if (!state.resolved.includes(offerId(state, pass, muscle)))
        holds.push({ muscle, reason });
    };
    if (delta === 1) {
      const reason = used
        .map((p) => contributorHold(state, muscle, p, cache))
        .find((x) => x !== null);
      if (reason) {
        explain(`No extra ${label} set for now. ${reason}`);
        continue;
      }
    }

    const source = delta === 1 ? reserved : state.plan;
    if (delta === 1 && full(source.days, muscle)) {
      const shown = countFor(state.plan)(source.days)[muscle] ?? 0;
      explain(
        `No extra ${label} set for now. You already have ${plural(shown, "direct set")} a week, at or above the top of the range Formline plans for this muscle. You can still add sets yourself.`,
      );
      continue;
    }
    /** The other muscle that the lift is for is one to grow, and has its most. */
    const spills = (slot: Slot) =>
      cache
        .uses(slot.exerciseId)
        .some(
          (m) =>
            m !== muscle &&
            (priorities[m] === "grow" || priorities[m] === "emphasize") &&
            full(source.days, m),
        );
    const room = source.days
      .flatMap((day) => day.slots.map((slot) => ({ day, slot })))
      .filter(
        ({ day, slot }) =>
          serves(cache.uses, slot, muscle) &&
          !taken.has(slot.id) &&
          fits(state, day, slot, delta, cache.uses) &&
          (delta === -1 || !spills(slot)),
      );
    // Only a slower logged pace narrows the room an estimate already allows.
    const timed = delta === 1 ? room.filter(inTime) : room;
    const [choice] = timed
      .filter(
        ({ slot }) =>
          delta === -1 || !burdens(state, slot, muscle, pass, cache),
      )
      .sort((a, b) =>
        delta === 1
          ? a.slot.sets - b.slot.sets
          : Number(declined.has(b.slot.id)) - Number(declined.has(a.slot.id)) ||
            b.slot.sets - a.slot.sets,
      );
    if (!choice) {
      if (room.length && !timed.length) {
        const { day, slot } = room[0]!;
        const { usualTime } = likely(day, slot.id);
        // The usual time is for the plan's day. Say so when sets reserved
        // since are what leave no room.
        const planned = state.plan.days.find((d) => d.id === day.id)!;
        const added = inTime({ day: planned, slot })
          ? " with the sets already added"
          : "";
        explain(
          `No extra ${label} set for now. Your last ${usualTime!.samples} ${day.name} workouts took about ${usualTime!.minutes} minutes, so${added} another set would likely go past your ${dayLimit(state.plan, day)} minutes for the day. You can still add sets yourself.`,
        );
      } else if (timed.length)
        explain(
          `No extra ${label} set for now. The exercises with room also work a muscle that has just had sets added, feels uncomfortable or keeps staying sore.`,
        );
      continue;
    }
    const { slot } = choice;
    taken.add(slot.id);
    if (delta === 1)
      reserved = {
        ...reserved,
        days: reserved.days.map((d) =>
          d.id === choice.day.id ? withSets(d, slot.id, 1) : d,
        ),
      };
    // A declined addition still holds its room above until the next pass, so
    // other pending offers stay put and no muscle inherits the time by default.
    const id = offerId(state, pass, muscle);
    if (state.resolved.includes(id)) continue;

    const day = state.plan.days.find((d) => d.id === choice.day.id)!;
    const now = day.slots.find((s) => s.id === slot.id)!.sets;
    const also = listed(
      worked(slot)
        .filter((m) => m !== muscle)
        .map(nameOf),
    );
    const effect = also
      ? delta === 1
        ? ` It also adds work for your ${also}.`
        : ` It also takes some work off your ${also}.`
      : "";
    const change = `${exercise(slot.exerciseId).name} on ${day.name} could go from ${now} to ${plural(now + delta, "set")}`;
    offers.push({
      id,
      muscle,
      slotId: slot.id,
      delta,
      reason:
        delta === 1
          ? `You finished all planned ${label} work, found it easy and recovered early. ${change}, about ${Math.round(likely(choice.day, slot.id).minutes)} minutes of your ${dayLimit(state.plan, day)} for the day.${effect}`
          : `${label[0]!.toUpperCase()}${label.slice(1)} stayed sore twice in a row and ${declined.size ? "performance dropped" : "the workload felt hard"}. ${change}.${effect}`,
    });
  }

  // Two additions that load the same muscle cannot both use this evidence.
  const slots = new Map(
    state.plan.days.flatMap((d) => d.slots.map((s) => [s.id, s])),
  );
  const clash = (a: Offer, b: Offer) =>
    a !== b &&
    a.delta === 1 &&
    b.delta === 1 &&
    (worked(slots.get(a.slotId)!).includes(b.muscle) ||
      worked(slots.get(b.slotId)!).includes(a.muscle));
  return {
    holds,
    offers: offers.map((offer) => {
      const rivals = offers.filter((x) => clash(offer, x));
      return rivals.length
        ? {
            ...offer,
            reason: `${offer.reason} This overlaps with the ${listed(rivals.map((x) => nameOf(x.muscle)))} offer, so accepting one changes or withdraws the other until you train the new plan.`,
          }
        : offer;
    }),
  };
}

/** An offer applies only while it is exactly what would be offered now. */
export function canApply(state: State, offer: Offer): boolean {
  return volumeOffers(state).some(
    (o) =>
      o.id === offer.id &&
      o.muscle === offer.muscle &&
      o.slotId === offer.slotId &&
      o.delta === offer.delta,
  );
}
