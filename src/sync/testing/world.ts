import type { State } from "../../model";
import { defaultProfile, generatePlan } from "../../planner";
import { finish, fresh, start } from "../../session";
import type { FetchAnswer, SessionAnswer, UploadAnswer } from "../answers";
import { readDocument } from "../document";
import type { SyncApi } from "../engine";
import {
  type Account,
  afterChanges,
  applyWrite,
  type Kept,
  type Link,
  NO_LINK,
  type Records,
  type Remote,
  type Write,
} from "../link";
import {
  type Action,
  type Event,
  nextStep,
  type Outcome,
  startRun,
} from "../run";
import type { StoredLog } from "../../storage";

/*
 * A server and devices in memory, for tests. The server follows
 * docs/ACCOUNTS.md. The devices use the real state machine and the real rules
 * for writing, with an object in the place of IndexedDB.
 */

const plan = generatePlan(defaultProfile());
export const NEW_PLAN: State = fresh(plan, 1_800_000_000_000);

/** A log with one more finished workout. Every call gives another one. */
let clock = 1_800_000_000_000;
export function withWorkout(state: State): State {
  const begun = state.active ? state : start(state, (clock += 1000));
  const next = finish(begun, (clock += 1000));
  return next.blockComplete ? fresh(plan, (clock += 1000), next) : next;
}
export const withActive = (state: State): State =>
  start(state, (clock += 1000));
export const workouts = (count: number, from = NEW_PLAN): State => {
  let state = from;
  for (let i = 0; i < count; i++) state = withWorkout(state);
  return state;
};
/** Start times are unique here, so they name a workout. */
export const workoutNames = (state: State | null) =>
  (state?.history ?? []).map((session) => session.startedAt);

export const person = (id: string): Account => ({
  id,
  displayName: id.toUpperCase(),
  isAdmin: false,
  createdAt: "2027-01-01T00:00:00.000Z",
});

export interface Stored {
  revision: string;
  updatedAt: string;
  data: unknown;
  /** Someone knowingly replaced it. */
  replaced?: boolean;
}

export class FakeServer {
  storeId = "store-1";
  accounts = new Map<string, Stored[]>();
  /** Every revision that was ever stored, whatever happened to it since. */
  ever: Stored[] = [];
  #time = Date.parse("2027-01-10T12:00:00Z");
  #count = 0;

  list(accountId: string): Stored[] {
    return this.accounts.get(accountId) ?? [];
  }
  latest(accountId: string) {
    return this.list(accountId).at(-1);
  }

  fetch(accountId: string, base: string | null): FetchAnswer {
    const { storeId } = this;
    const current = this.latest(accountId);
    if (!current) return { kind: "nothing", storeId };
    if (current.revision === base) return { kind: "same", storeId };
    const list = this.list(accountId);
    const at = list.findIndex((r) => r.revision === base);
    const { revision, updatedAt, data } = structuredClone(current);
    const deviceLabel = "Chrome on Mac";
    const remote: Remote = { storeId, deviceLabel, revision, updatedAt, data };
    return {
      kind: "document",
      accountId,
      remote,
      baseStatus: base === null ? "none" : at < 0 ? "unknown" : "ancestor",
      baseReplaced: at >= 0 && list.slice(at).some((r) => r.replaced),
    };
  }

  upload(
    accountId: string,
    data: unknown,
    base: string | null,
    replaces = false,
  ): UploadAnswer {
    if ((this.latest(accountId)?.revision ?? null) !== base)
      return { kind: "conflict" };
    const stored: Stored = {
      revision: `${this.list(accountId).length + 1}.${++this.#count}`,
      updatedAt: new Date((this.#time += 60_000)).toISOString(),
      data: structuredClone(data),
    };
    const before = this.list(accountId).map((r) =>
      replaces && r.revision === base ? { ...r, replaced: true } : r,
    );
    this.accounts.set(accountId, [...before, stored]);
    this.ever.push(stored);
    const { revision, updatedAt } = stored;
    return {
      kind: "stored",
      accountId,
      base: { storeId: this.storeId, revision, updatedAt },
    };
  }

  snapshot() {
    return new Map([...this.accounts].map(([id, list]) => [id, [...list]]));
  }
  /** What `ops.ts restore` does: older data under a new store ID. */
  restore(copy: Map<string, Stored[]>) {
    this.accounts = new Map([...copy].map(([id, list]) => [id, [...list]]));
    this.storeId = `store-${++this.#count}`;
  }
}

let saves = 0;

export class FakeDevice {
  log: StoredLog | null = null;
  link: Link = NO_LINK;
  kept: Kept[] = [];
  /** Whose cookie the browser has. */
  cookie: string | null = null;
  busy = false;
  build = "1";
  server: FakeServer;

  constructor(server: FakeServer) {
    this.server = server;
  }

  get state() {
    return this.log?.state ?? null;
  }
  get dirty() {
    return this.log !== null && this.log.saveId !== this.link.cleanSaveId;
  }

  save(state: State) {
    const saveId = `save-${++saves}`;
    this.log = {
      state,
      saveId,
      savedAt: saves,
      first: this.log === null,
      version: { revision: saves, saveId },
    };
  }

  write(write: Write) {
    const records: Records = {
      log: this.log,
      link: this.link,
      kept: this.kept,
      nextSaveId: `save-${++saves}`,
    };
    const verdict = applyWrite(records, write);
    if (verdict.ok) {
      const after = afterChanges(records, verdict.changes);
      this.log = after.log;
      this.link = after.link;
      this.kept = after.kept;
    }
    return verdict;
  }

  /** `claims`: they already said that the data here is theirs. */
  signIn(id: string, claims = true) {
    this.cookie = id;
    const now = 1_800_000_000_000;
    const verdict = this.write({ type: "signedIn", account: person(id), now });
    if (claims) this.link = { ...this.link, unclaimed: false, before: null };
    return verdict;
  }

  /** The answer to the open question, about the log that was shown. */
  keepDevice(saveId = this.log?.saveId ?? null) {
    const { paused } = this.link;
    if (paused?.kind !== "ask") throw new Error("Not asked");
    const { revision, data } = paused.remote;
    const state = readDocument(data)!;
    const now = 1_800_000_000_000;
    return this.write({ type: "keepDevice", revision, saveId, state, now });
  }

  session(): SessionAnswer {
    if (!this.cookie) return { kind: "signedOut" };
    return {
      kind: "session",
      info: {
        storeId: this.server.storeId,
        account: person(this.cookie),
      } as (SessionAnswer & { kind: "session" })["info"],
    };
  }

  /** The cookie decides, and the header has to agree. */
  #refuse(accountId: string) {
    if (!this.cookie) return { kind: "signedOut" as const };
    if (this.cookie !== accountId) return { kind: "mismatch" as const };
  }

  api: SyncApi = {
    session: async () => this.session(),
    fetch: async (accountId, base) =>
      this.#refuse(accountId) ?? this.server.fetch(accountId, base),
    upload: async (accountId, document, base, replaces) =>
      this.#refuse(accountId) ??
      this.server.upload(accountId, document, base, replaces),
  };

  /** Does one action. `perform` can be given faults by the caller. */
  async perform(action: Exclude<Action, { type: "rest" }>): Promise<Event> {
    const now = 1_800_000_000_000;
    switch (action.type) {
      case "read": {
        const { log, link, build, busy } = this;
        return { type: "read", now, device: { log, link, build, busy } };
      }
      case "session":
        return { type: "session", answer: await this.api.session() };
      case "fetch":
        return {
          type: "fetched",
          now,
          answer: await this.api.fetch(action.accountId, action.base),
        };
      case "upload":
        return {
          type: "uploaded",
          now,
          answer: await this.api.upload(
            action.accountId,
            action.document,
            action.base,
            action.replaces,
          ),
        };
      case "write": {
        const verdict = this.write(action.write);
        return {
          type: "wrote",
          result: verdict.ok
            ? { ok: true, dirty: this.dirty }
            : { ok: false, why: verdict.why },
        };
      }
    }
  }

  /** A whole run. `before` can change the world ahead of each action. */
  async run(
    before: (action: Action) => Event | void = () => {},
  ): Promise<{ outcome: Outcome; actions: Action[] }> {
    const actions: Action[] = [];
    let [run, action] = startRun(0);
    while (action.type !== "rest") {
      actions.push(action);
      [run, action] = nextStep(
        run,
        before(action) ?? (await this.perform(action)),
      );
    }
    return { outcome: action.outcome, actions };
  }
}
