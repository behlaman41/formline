import {
  MAX_BUILDING_PASSES,
  accessories,
  equipment,
  exercise,
  exercises,
  muscles,
  volumeLevels,
  type Day,
  type Entry,
  type LoggedSet,
  type Muscle,
  type Plan,
  type Profile,
  type Session,
  type Slot,
  type State,
} from "./model";

export type StorageErrorCode =
  /** What was read is damaged or inconsistent. Nothing has been overwritten. */
  | "corrupt"
  /** Written by a newer version of Formline. */
  | "unsupported"
  /** Another window saved since this one loaded. Reload before saving again. */
  | "conflict"
  /** The state passed in breaks an invariant, so it was not written. */
  | "invalid"
  /** The browser could not read or write, for example when storage is full. */
  | "unavailable";

/** `message` is written to be shown to the user. `cause` holds the detail. */
export class StorageError extends Error {
  constructor(
    readonly code: StorageErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StorageError";
  }
}

// ---------------------------------------------------------------------------
// Validation. One set of rules guards saving, loading, export and restore, so
// nothing can be written that cannot be read back.
// ---------------------------------------------------------------------------

type Fields = Record<string, unknown>;

function fail(path: string, problem: string): never {
  throw new Error(`${path} ${problem}`);
}

/** A plain object holding only known keys. `undefined` counts as absent. */
function fields(
  value: unknown,
  path: string,
  required: readonly string[],
  optional: readonly string[] = [],
): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    fail(path, "should be an object");
  const object = value as Fields;
  for (const key of Object.keys(object))
    if (!required.includes(key) && !optional.includes(key))
      fail(path, `has an unknown field "${key}"`);
  for (const key of required)
    if (!Object.hasOwn(object, key) || object[key] === undefined)
      fail(path, `is missing "${key}"`);
  return object;
}

function list<T>(
  value: unknown,
  path: string,
  check: (item: unknown, path: string) => T,
): T[] {
  if (!Array.isArray(value)) fail(path, "should be a list");
  // Array.from visits holes in sparse arrays, which map would skip.
  return Array.from(value as unknown[], (item, i) =>
    check(item, `${path}[${i}]`),
  );
}

function text(value: unknown, path: string): string {
  if (typeof value !== "string") fail(path, "should be text");
  return value as string;
}

function id(value: unknown, path: string): string {
  if (!text(value, path).trim()) fail(path, "should not be empty");
  return value as string;
}

function flag(value: unknown, path: string): void {
  if (typeof value !== "boolean") fail(path, "should be true or false");
}

function number(
  value: unknown,
  path: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    fail(path, "should be a number");
  if ((value as number) < min || (value as number) > max)
    fail(path, "is out of range");
  return value as number;
}

function whole(value: unknown, path: string, min: number, max?: number) {
  const result = number(value, path, min, max);
  if (!Number.isInteger(result)) fail(path, "should be a whole number");
  return result;
}

function choice(value: unknown, path: string, options: readonly string[]) {
  if (typeof value !== "string" || !options.includes(value))
    fail(path, "has an unknown value");
}

function unique(values: readonly string[], path: string) {
  if (new Set(values).size !== values.length) fail(path, "has duplicates");
}

function perMuscle(
  value: unknown,
  path: string,
  check: (item: unknown, path: string) => void,
  complete = false,
): Muscle[] {
  const object = fields(value, path, complete ? muscles : [], muscles);
  const present = muscles.filter((muscle) => object[muscle] !== undefined);
  for (const muscle of present) check(object[muscle], `${path}.${muscle}`);
  return present;
}

function exerciseId(value: unknown, path: string): string {
  if (!exercises.some((item) => item.id === value))
    fail(path, "is not a known exercise");
  return value as string;
}

function checkSlot(value: unknown, path: string): Slot {
  const slot = fields(value, path, ["id", "exerciseId", "sets"], ["increment"]);
  id(slot.id, `${path}.id`);
  exerciseId(slot.exerciseId, `${path}.exerciseId`);
  whole(slot.sets, `${path}.sets`, 1, 100);
  if (
    slot.increment !== undefined &&
    number(slot.increment, `${path}.increment`, 0) === 0
  )
    fail(`${path}.increment`, "should be more than zero");
  return value as Slot;
}

function checkDay(value: unknown, path: string): Day {
  const day = fields(value, path, ["id", "name", "slots"]);
  id(day.id, `${path}.id`);
  text(day.name, `${path}.name`);
  if (!list(day.slots, `${path}.slots`, checkSlot).length)
    fail(`${path}.slots`, "should have at least one exercise");
  return value as Day;
}

function checkProfile(value: unknown, path: string): asserts value is Profile {
  const profile = fields(
    value,
    path,
    [
      "goal",
      "cutting",
      "experience",
      "days",
      "minutes",
      "equipment",
      "excluded",
      "priorities",
      "recent",
      "rir",
      "buildingPasses",
    ],
    [
      "allowCutAdditions",
      "schedule",
      "accessories",
      "keepOtherVolume",
      "splitStyle",
      "volume",
    ],
  );
  if (profile.volume !== undefined)
    choice(profile.volume, `${path}.volume`, volumeLevels);
  if (profile.splitStyle !== undefined)
    choice(profile.splitStyle, `${path}.splitStyle`, ["focused", "flexible"]);
  if (profile.schedule !== undefined) {
    const at = `${path}.schedule`;
    const days = list(profile.schedule, at, (item, field) => {
      const day = fields(item, field, ["weekday", "minutes"]);
      whole(day.minutes, `${field}.minutes`, 20, 120);
      return whole(day.weekday, `${field}.weekday`, 0, 6);
    });
    if (days.length !== profile.days || days.length > 6 || days.length < 1)
      fail(at, "must match the number of training days");
    if (days.some((weekday, index) => index > 0 && weekday <= days[index - 1]))
      fail(at, "must list each chosen weekday once in Monday to Sunday order");
  }
  if (profile.accessories !== undefined) {
    const at = `${path}.accessories`;
    unique(
      list(profile.accessories, at, (item, field) => {
        choice(item, field, accessories);
        return item as string;
      }),
      at,
    );
  }
  if (profile.keepOtherVolume !== undefined)
    flag(profile.keepOtherVolume, `${path}.keepOtherVolume`);
  if (profile.allowCutAdditions !== undefined)
    flag(profile.allowCutAdditions, `${path}.allowCutAdditions`);
  choice(profile.goal, `${path}.goal`, ["balanced", "specialize", "maintain"]);
  flag(profile.cutting, `${path}.cutting`);
  choice(profile.experience, `${path}.experience`, [
    "beginner",
    "intermediate",
    "advanced",
  ]);
  whole(profile.days, `${path}.days`, 1);
  number(profile.minutes, `${path}.minutes`, 1);
  unique(
    list(profile.equipment, `${path}.equipment`, (item, at) => {
      choice(item, at, equipment);
      return item as string;
    }),
    `${path}.equipment`,
  );
  unique(
    list(profile.excluded, `${path}.excluded`, exerciseId),
    `${path}.excluded`,
  );
  perMuscle(
    profile.priorities,
    `${path}.priorities`,
    (item, at) => choice(item, at, ["emphasize", "grow", "maintain", "off"]),
    true,
  );
  perMuscle(profile.recent, `${path}.recent`, (item, at) =>
    number(item, at, 0),
  );
  // The deload prescription adds two reps in reserve.
  whole(profile.rir, `${path}.rir`, 0, 8);
  whole(
    profile.buildingPasses,
    `${path}.buildingPasses`,
    1,
    MAX_BUILDING_PASSES,
  );
}

// The plan is not compared with its profile. The user may add or remove days,
// or keep an exercise they once excluded, and those edits are legitimate.
function checkPlan(value: unknown, path: string): Plan {
  const plan = fields(value, path, [
    "name",
    "profile",
    "days",
    "reasons",
    "warnings",
  ]);
  text(plan.name, `${path}.name`);
  checkProfile(plan.profile, `${path}.profile`);
  const days = list(plan.days, `${path}.days`, checkDay);
  if (!days.length) fail(`${path}.days`, "should have at least one day");
  if (plan.profile.schedule?.length === 1 && days.length !== 1)
    fail(
      `${path}.profile.schedule`,
      "a single weekday requires a single workout",
    );
  unique(
    days.map((day) => day.id),
    `${path}.days`,
  );
  unique(
    days.flatMap((day) => day.slots.map((slot) => slot.id)),
    `${path} slots`,
  );
  list(plan.reasons, `${path}.reasons`, text);
  list(plan.warnings, `${path}.warnings`, text);
  return value as Plan;
}

function checkLoggedSet(
  value: unknown,
  path: string,
  unilateral: boolean,
): LoggedSet {
  const set = fields(
    value,
    path,
    ["kg", "reps", "rir"],
    ["partial", "stop", "sides"],
  );
  number(set.kg, `${path}.kg`, 0);
  whole(set.reps, `${path}.reps`, 0);
  if (set.rir !== null) number(set.rir, `${path}.rir`, 0, 10);
  if (set.partial !== undefined) flag(set.partial, `${path}.partial`);
  if (set.sides !== undefined) {
    if (!unilateral || set.partial)
      fail(path, "side counts require a completed unilateral pair");
    const sides = fields(set.sides, `${path}.sides`, ["left", "right"]);
    const left = whole(sides.left, `${path}.sides.left`, 1, 200);
    const right = whole(sides.right, `${path}.sides.right`, 1, 200);
    if (Math.min(left, right) !== set.reps)
      fail(path, "reps must match the lower side count");
  }
  if (set.stop !== undefined)
    choice(set.stop, `${path}.stop`, [
      "effort",
      "failure",
      "interrupted",
      "discomfort",
      "unknown",
    ]);
  return value as LoggedSet;
}

function checkEntry(value: unknown, path: string, finished: boolean): Entry {
  const entry = fields(value, path, ["slot", "target", "sets"]);
  const slot = checkSlot(entry.slot, `${path}.slot`);
  const unilateral = exercise(slot.exerciseId).isUnilateral;
  const target = fields(
    entry.target,
    `${path}.target`,
    ["kg", "reps", "rir", "sets", "reason"],
    ["tryExtra"],
  );
  if (target.kg !== null) number(target.kg, `${path}.target.kg`, 0);
  whole(target.reps, `${path}.target.reps`, 1);
  number(target.rir, `${path}.target.rir`, 0, 10);
  whole(target.sets, `${path}.target.sets`, 1, 100);
  text(target.reason, `${path}.target.reason`);
  if (target.tryExtra !== undefined)
    flag(target.tryExtra, `${path}.target.tryExtra`);
  // The number of sets may differ from the target: the user can add sets.
  list(entry.sets, `${path}.sets`, (item, at) => {
    if (item === "skip") return;
    if (item !== null) checkLoggedSet(item, at, unilateral);
    else if (finished) fail(at, "is unlogged in a finished session");
  });
  return value as Entry;
}

const MAX_DATE_MS = 8_640_000_000_000_000;

function checkSession(
  value: unknown,
  path: string,
  finished: boolean,
): Session {
  const session = fields(value, path, [
    "id",
    "blockId",
    "dayId",
    "name",
    "pass",
    "deload",
    "startedAt",
    "finishedAt",
    "index",
    "restUntil",
    "entries",
    "feedback",
    "recovery",
  ]);
  id(session.id, `${path}.id`);
  id(session.blockId, `${path}.blockId`);
  id(session.dayId, `${path}.dayId`);
  text(session.name, `${path}.name`);
  whole(session.pass, `${path}.pass`, 1);
  flag(session.deload, `${path}.deload`);
  const startedAt = number(
    session.startedAt,
    `${path}.startedAt`,
    0,
    MAX_DATE_MS,
  );
  if (finished)
    number(session.finishedAt, `${path}.finishedAt`, startedAt, MAX_DATE_MS);
  else if (session.finishedAt !== null)
    fail(`${path}.finishedAt`, "should be empty while in progress");
  if (session.restUntil !== null)
    number(session.restUntil, `${path}.restUntil`, 0);

  const entries = list(session.entries, `${path}.entries`, (item, at) =>
    checkEntry(item, at, finished),
  );
  if (!entries.length) fail(`${path}.entries`, "should not be empty");
  unique(
    entries.map((entry) => entry.slot.id),
    `${path}.entries`,
  );
  // One past the end is allowed: every exercise is done, not yet finished.
  whole(session.index, `${path}.index`, 0, entries.length);

  const trained = new Set(
    entries.map((entry) => exercise(entry.slot.exerciseId).muscleGroup),
  );
  const soreness = (item: unknown, at: string) =>
    choice(item, at, ["early", "ready", "sore"]);
  const reported = [
    ...perMuscle(session.feedback, `${path}.feedback`, (item, at) => {
      const feedback = fields(
        item,
        at,
        [],
        ["workload", "discomfort", "pump", "recovery"],
      );
      if (feedback.workload !== undefined)
        choice(feedback.workload, `${at}.workload`, ["easy", "right", "hard"]);
      if (feedback.discomfort !== undefined)
        flag(feedback.discomfort, `${at}.discomfort`);
      if (feedback.pump !== undefined)
        choice(feedback.pump, `${at}.pump`, ["low", "good", "high"]);
      if (feedback.recovery !== undefined)
        soreness(feedback.recovery, `${at}.recovery`);
    }),
    ...perMuscle(session.recovery, `${path}.recovery`, soreness),
  ];
  for (const muscle of reported)
    if (!trained.has(muscle))
      fail(path, `has feedback for ${muscle}, which was not trained`);
  return value as Session;
}

function checkState(value: unknown): State {
  const raw = fields(
    value,
    "state",
    [
      "version",
      "plan",
      "baseline",
      "blockId",
      "pass",
      "buildingPasses",
      "skipDeload",
      "blockComplete",
      "nextDayId",
      "doneDayIds",
      "active",
      "history",
      "resolved",
    ],
    ["loadStart"],
  );
  if (raw.version !== 1) fail("state.version", "is not supported");
  const plan = checkPlan(raw.plan, "plan");
  checkPlan(raw.baseline, "baseline");
  const blockId = id(raw.blockId, "state.blockId");
  const pass = whole(raw.pass, "state.pass", 1);
  // The only pass after the building passes is the lighter one.
  if (
    pass >
    whole(raw.buildingPasses, "state.buildingPasses", 1, MAX_BUILDING_PASSES) +
      1
  )
    fail("state.pass", "is past the end of the block");
  flag(raw.skipDeload, "state.skipDeload");
  flag(raw.blockComplete, "state.blockComplete");
  const nextDayId = id(raw.nextDayId, "state.nextDayId");
  const done = list(raw.doneDayIds, "state.doneDayIds", id);
  const resolved = list(raw.resolved, "state.resolved", id);
  unique(done, "state.doneDayIds");
  unique(resolved, "state.resolved");

  // Past sessions may refer to days, slots and blocks the plan no longer has.
  // List order is authoritative. Start times can go backwards when the device
  // clock is corrected, so they are not compared between sessions.
  const history = list(raw.history, "history", (item, at) =>
    checkSession(item, at, true),
  );
  if (raw.loadStart !== undefined)
    whole(raw.loadStart, "state.loadStart", 0, history.length);
  const active =
    raw.active === null ? null : checkSession(raw.active, "active", false);
  unique(
    [...history, ...(active ? [active] : [])].map((session) => session.id),
    "sessions",
  );

  unique(
    history.map(({ blockId, pass, dayId }) =>
      JSON.stringify([blockId, pass, dayId]),
    ),
    "workouts in a pass",
  );
  const planned = new Set(plan.days.map((day) => day.id));
  if (!planned.has(nextDayId)) fail("state.nextDayId", "is not in the plan");
  const block = history.filter((session) => session.blockId === blockId);
  if (block.some((session) => session.pass > pass))
    fail("history", "is ahead of the current pass");
  // Day completion and history must agree in both directions, or a workout
  // would be lost or repeated. A completed day may have left the plan since.
  const finished = new Set(
    block
      .filter((session) => session.pass === pass)
      .map((session) => session.dayId),
  );
  for (const day of done)
    if (!finished.has(day))
      fail("state.doneDayIds", "names a day with no completed session");
  for (const day of finished)
    if (planned.has(day) && !done.includes(day))
      fail("state.doneDayIds", "is missing a completed day");
  if (!raw.blockComplete && done.includes(nextDayId))
    fail("state.nextDayId", "is already done in this pass");

  if (active) {
    if (raw.blockComplete) fail("active", "belongs to a completed block");
    if (active.blockId !== blockId) fail("active", "is from another block");
    if (active.pass !== pass) fail("active", "is from another pass");
    if (active.dayId !== nextDayId) fail("active", "is not the next day");
  }
  return value as State;
}

/** Throws a StorageError with `code` when `value` is not a consistent State. */
function assertState(value: unknown, code: StorageErrorCode, message: string) {
  try {
    return checkState(value);
  } catch (cause) {
    throw new StorageError(code, `${message} (${(cause as Error).message})`, {
      cause,
    });
  }
}

// ---------------------------------------------------------------------------
// Backup files
// ---------------------------------------------------------------------------

const BACKUP_FORMAT = "formline-backup";
const BACKUP_VERSION = 1;

/** A complete, readable backup. Throws rather than produce an unusable one. */
export function exportData(state: State): string {
  assertState(state, "invalid", "This data could not be exported.");
  return JSON.stringify(
    { format: BACKUP_FORMAT, version: BACKUP_VERSION, state },
    null,
    2,
  );
}

/** Reads a backup without saving it. Pass the result to saveState. */
export function importData(json: string): State {
  let backup: unknown;
  try {
    backup = JSON.parse(json);
  } catch (cause) {
    throw new StorageError(
      "corrupt",
      "This file is not a readable Formline backup.",
      { cause },
    );
  }
  const header = backup as Fields | null;
  if (typeof header !== "object" || header?.format !== BACKUP_FORMAT)
    throw new StorageError("corrupt", "This file is not a Formline backup.");
  if (header.version !== BACKUP_VERSION)
    throw new StorageError(
      "unsupported",
      "This backup was made by a different version of Formline.",
    );
  try {
    fields(header, "backup", ["format", "version", "state"]);
  } catch (cause) {
    throw new StorageError("corrupt", "This backup is damaged.", { cause });
  }
  return assertState(header.state, "corrupt", "This backup is damaged.");
}

// ---------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------

const DB_NAME = "formline";
const DB_VERSION = 1;
const STORE = "snapshots";
const CURRENT = "current";
const DAMAGED = "damaged";
/** Kept beside the log, so that both can change in one transaction. */
const LINK = "sync";
const KEPT = "kept";
const RECORD_VERSION = 1;

interface Snapshot {
  version: number;
  revision: number;
  savedAt: number;
  saveId?: string;
  state: unknown;
}

let connection: Promise<IDBDatabase> | null = null;
/** Every operation joins this chain, so they run in the order requested. */
let queue: Promise<unknown> = Promise.resolve();
// Revisions and timestamps can repeat after site data is cleared. Older
// snapshots get a unique save ID on their next write, without a migration.
let known: Pick<Snapshot, "revision" | "saveId"> | undefined;
let askedToPersist = false;

function openDatabase(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const forget = () => (connection = null);
      db.onclose = forget;
      // Let another window upgrade or delete the database.
      db.onversionchange = () => {
        db.close();
        forget();
      };
      resolve(db);
    };
  }).catch((error) => {
    connection = null;
    throw error;
  });
  return connection;
}

/**
 * Runs one transaction, starting from the stored record. Settles only once it
 * has committed or aborted.
 */
function transact<T>(
  mode: IDBTransactionMode,
  run: (
    current: unknown,
    done: (value: T) => void,
    store: IDBObjectStore,
  ) => void,
  key = CURRENT,
): Promise<T> {
  return transactAll<T>(
    mode,
    ([current], done, store) => run(current, done, store),
    [key],
  );
}

async function transactAll<T>(
  mode: IDBTransactionMode,
  run: (
    records: unknown[],
    done: (value: T) => void,
    store: IDBObjectStore,
  ) => void,
  keys: string[],
): Promise<T> {
  const begin = async () =>
    (await openDatabase()).transaction(STORE, mode, { durability: "strict" });
  let tx: IDBTransaction;
  try {
    tx = await begin();
  } catch (error) {
    // iOS can close a connection while the app is in the background.
    if ((error as DOMException)?.name !== "InvalidStateError") throw error;
    connection = null;
    tx = await begin();
  }
  return new Promise<T>((resolve, reject) => {
    let value: T;
    let thrown: unknown;
    /** An exception inside a request callback must abort and be reported. */
    const guard = (work: () => void) => {
      try {
        work();
      } catch (error) {
        thrown = error;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(value);
    tx.onabort = () =>
      reject(thrown ?? tx.error ?? new Error("The transaction was aborted"));
    guard(() => {
      const store = tx.objectStore(STORE);
      const requests = keys.map((key) => store.get(key));
      // Requests of one transaction finish in the order they were made.
      requests.at(-1)!.onsuccess = () =>
        guard(() => {
          run(
            requests.map((request) => request.result),
            (result) => (value = result),
            store,
          );
        });
    });
  });
}

function enqueue<T>(work: () => Promise<T>, failure: string): Promise<T> {
  const result = queue.then(async () => {
    try {
      return await work();
    } catch (cause) {
      if (cause instanceof StorageError) throw cause;
      const name = (cause as DOMException | null)?.name;
      if (name === "VersionError")
        throw new StorageError(
          "unsupported",
          "Your data was saved by a newer version of Formline. Reload to update.",
          { cause },
        );
      throw new StorageError(
        "unavailable",
        name === "QuotaExceededError"
          ? `${failure} This device is out of storage.`
          : failure,
        { cause },
      );
    }
  });
  // One failure must not block later saves.
  queue = result.catch(() => {});
  return result;
}

function readSnapshot(record: unknown): Snapshot {
  const damaged = "Your saved data is damaged. Nothing has been overwritten.";
  const snapshot = record as Partial<Snapshot> | null;
  if (typeof snapshot !== "object" || snapshot === null)
    throw new StorageError("corrupt", damaged);
  if (typeof snapshot.version === "number" && snapshot.version > RECORD_VERSION)
    throw new StorageError(
      "unsupported",
      "Your data was saved by a newer version of Formline. Reload to update.",
    );
  if (
    snapshot.version !== RECORD_VERSION ||
    !Number.isSafeInteger(snapshot.revision)
  )
    throw new StorageError("corrupt", damaged);
  assertState(snapshot.state, "corrupt", damaged);
  return snapshot as Snapshot;
}

/**
 * Null means nothing has been saved yet. When the saved data cannot be read
 * this throws, and saveState keeps refusing until replaceState is called.
 */
export function loadState(): Promise<State | null> {
  return enqueue(async () => {
    known = undefined;
    const record = await transact<unknown>("readonly", (current, done) =>
      done(current),
    );
    if (record === undefined) return null;
    const snapshot = readSnapshot(record);
    known = { revision: snapshot.revision, saveId: snapshot.saveId };
    return snapshot.state as State;
  }, "Your saved data could not be opened.");
}

/** Unvalidated JSON for manual recovery only, never a restorable backup. */
export function damagedData(
  source: "current" | "previous",
): Promise<string | null> {
  return enqueue(async () => {
    const record = await transact<unknown>(
      "readonly",
      (value, done) => done(value),
      source === "current" ? CURRENT : DAMAGED,
    );
    if (record === undefined) return null;
    if (source === "current") {
      // Another window may already have repaired the log.
      try {
        readSnapshot(record);
        return null;
      } catch (error) {
        if (!(error instanceof StorageError && error.code === "corrupt"))
          throw error;
      }
    }
    return JSON.stringify(record, null, 2);
  }, "The damaged data could not be downloaded.");
}

const newSaveId = () => crypto.getRandomValues(new Uint32Array(4)).join("-");

/**
 * What replaces unreadable data was not made from the account's copy, however
 * the old data was. Without this, sync would put it over that copy unasked.
 */
function forgetBase(store: IDBObjectStore) {
  const request = store.get(LINK);
  request.onsuccess = () => {
    if (request.result)
      store.put(
        {
          ...request.result,
          storeId: null,
          baseRevision: null,
          baseUpdatedAt: null,
          cleanSaveId: null,
          sent: null,
        },
        LINK,
      );
  };
}

function write(state: State, replace: boolean): Promise<void> {
  let copy: State;
  try {
    // Copied now, so a change made while waiting cannot leak into this save.
    copy = structuredClone(state);
    assertState(copy, "invalid", "This change was not saved.");
  } catch (cause) {
    return Promise.reject(
      cause instanceof StorageError
        ? cause
        : new StorageError("invalid", "This change was not saved.", { cause }),
    );
  }
  return enqueue(async () => {
    const savedAt = Date.now();
    known = await transact<typeof known>(
      "readwrite",
      (current, done, store) => {
        let previous = 0;
        if (current === undefined && known)
          throw new StorageError(
            "conflict",
            "Your stored log was cleared. Export a copy before reloading to keep this window’s changes.",
          );
        if (current !== undefined) {
          let stored: Snapshot | null = null;
          try {
            stored = readSnapshot(current);
          } catch (error) {
            if (
              !replace ||
              !(error instanceof StorageError && error.code === "corrupt")
            )
              throw error;
            store.put(current, DAMAGED);
            forgetBase(store);
          }
          // Permission to replace covers unreadable data only. A log this window
          // has not seen is kept, even if opening it failed a moment ago.
          if (
            stored &&
            (stored.revision !== known?.revision ||
              stored.saveId !== known.saveId)
          )
            throw new StorageError(
              "conflict",
              replace
                ? "This change was not saved. Your earlier data can be read again, so it was kept. Reload to open it."
                : "This change was not saved. Formline was changed in another window. Reload to continue.",
            );
          previous = stored?.revision ?? 0;
        }
        const snapshot: Snapshot = {
          version: RECORD_VERSION,
          revision: previous + 1,
          savedAt,
          saveId: newSaveId(),
          state: copy,
        };
        store.put(snapshot, CURRENT);
        done({ revision: snapshot.revision, saveId: snapshot.saveId });
      },
    );
    keepData();
  }, "This change was not saved.");
}

/**
 * Resolves once the state is committed. Saves commit in call order. Rejects
 * without writing when the state is invalid, the stored data is unreadable or
 * another window has saved.
 */
export function saveState(state: State): Promise<void> {
  return write(state, false);
}

/**
 * Replaces unreadable data, for use after the user chooses to recover from a
 * failed load. The unreadable record is set aside. Readable data this window
 * has not loaded is a conflict, as in saveState.
 */
export function replaceState(state: State): Promise<void> {
  return write(state, true);
}

/** Asks the browser not to evict the only copy of the user's training log. */
function keepData() {
  if (askedToPersist) return;
  askedToPersist = true;
  void globalThis.navigator?.storage?.persist?.().catch(() => {});
}

// ---------------------------------------------------------------------------
// For sync (src/sync), which keeps its own record in the same store.
// ---------------------------------------------------------------------------

/** Names one save. A window may only save over the one it holds. */
export type SaveVersion = Pick<Snapshot, "revision" | "saveId">;

/** The training log as it is stored, whatever this window shows. */
export interface StoredLog {
  state: State;
  /** Changes with every save, whoever makes it. */
  saveId: string;
  savedAt: number;
  /** Nothing was saved here before this. */
  first: boolean;
  version: SaveVersion;
}

export interface SyncRecords {
  log: StoredLog | null;
  link: unknown;
  kept: unknown;
  /** The save ID the log gets if this transaction writes it. */
  nextSaveId: string;
}

export interface SyncChanges {
  /** Null removes the log. Leave it out to keep the log as it is. */
  state?: State | null;
  link?: unknown;
  kept?: unknown;
}

/**
 * Decides and writes in one transaction, so nothing can be saved in between.
 * It does not touch what this window believes is stored. After changing the
 * log, every window, this one too, has to read it with `peekState` and take it
 * over with `acceptVersion`. Until then its saves are conflicts, not losses.
 */
export function changeRecords<T>(
  decide: (records: SyncRecords) => { changes?: SyncChanges; value: T },
): Promise<T> {
  return enqueue(async () => {
    const savedAt = Date.now();
    return transactAll<T>(
      "readwrite",
      ([current, link, kept], done, store) => {
        const nextSaveId = newSaveId();
        const log = current === undefined ? null : storedLog(current);
        const { changes = {}, value } = decide({ log, link, kept, nextSaveId });
        if (changes.state === null) store.delete(CURRENT);
        else if (changes.state) {
          assertState(changes.state, "invalid", "This change was not saved.");
          const snapshot: Snapshot = {
            version: RECORD_VERSION,
            revision: (log?.version.revision ?? 0) + 1,
            savedAt,
            saveId: nextSaveId,
            state: changes.state,
          };
          store.put(snapshot, CURRENT);
        }
        if (changes.link !== undefined) store.put(changes.link, LINK);
        if (changes.kept !== undefined) store.put(changes.kept, KEPT);
        done(value);
      },
      [CURRENT, LINK, KEPT],
    );
  }, "Your synced data could not be saved.");
}

/** The sync record alone. Works when the log is damaged. */
export function readLink(): Promise<unknown> {
  return enqueue(
    () => transact<unknown>("readonly", (record, done) => done(record), LINK),
    "Your sync settings could not be opened.",
  );
}

function storedLog(record: unknown): StoredLog {
  const { state, revision, saveId, savedAt } = readSnapshot(record);
  return {
    state: state as State,
    // Snapshots from before save IDs get one from what they do have.
    saveId: saveId ?? `${revision}@${savedAt}`,
    savedAt,
    first: revision === 1,
    version: { revision, saveId },
  };
}

/** What is stored now, without this window taking it over. */
export function peekState(): Promise<StoredLog | null> {
  return enqueue(async () => {
    const record = await transact<unknown>("readonly", (current, done) =>
      done(current),
    );
    return record === undefined ? null : storedLog(record);
  }, "Your saved data could not be opened.");
}

/** Call it in the same step as showing that log, with no save under way. */
export function acceptVersion(version: SaveVersion | null) {
  known = version ?? undefined;
}

export const holdsVersion = (version: SaveVersion | null) =>
  known?.revision === version?.revision && known?.saveId === version?.saveId;
