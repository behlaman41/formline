import { type SaveVersion, StorageError } from "../storage";
import type {
  FetchAnswer,
  SessionAnswer,
  SessionInfo,
  UploadAnswer,
} from "./answers";
import {
  type Account,
  goesUp,
  isDirty,
  isEmpty,
  isOwn,
  type Kept,
  type Link,
  NO_LINK,
  predates,
  type Records,
  type Remote,
  type Write,
} from "./link";
import { readDocument } from "./document";
import {
  type Action,
  type Event,
  nextStep,
  type Outcome,
  startRun,
} from "./run";
import {
  afterRun,
  type Cause,
  NEW_SCHEDULE,
  request,
  type Schedule,
} from "./schedule";
import type { SyncStore, Written } from "./store";
import type { State } from "../model";

/** The three requests a run makes. */
export interface SyncApi {
  session(): Promise<SessionAnswer>;
  /** `base` is a revision, or null to fetch whatever there is. */
  fetch(accountId: string, base: string | null): Promise<FetchAnswer>;
  upload(
    accountId: string,
    document: unknown,
    base: string | null,
    /** The person decided to replace `base`, so the server keeps it longer. */
    replaces: boolean,
  ): Promise<UploadAnswer>;
}

/** The window the engine runs in. */
export interface SyncHost {
  /**
   * Shows what is stored, after sync changed it here or in another window.
   * A promise ends once it is on screen.
   */
  refresh(): void | Promise<void>;
  /** Whether replacing the log now would pull it from under someone. */
  busy(): boolean;
}

export interface SyncView {
  link: Link;
  dirty: boolean;
  /** There is nothing to back up yet. */
  empty: boolean;
  /** The log was here before they signed in, and stays open without them. */
  fromBefore: boolean;
  running: boolean;
  /** How the last run in this window ended. */
  outcome: Outcome | null;
}

/** The log a question is about, as it was when it was shown. */
export interface Shown {
  saveId: string | null;
  savedAt: number | null;
  state: State | null;
  dirty: boolean;
  /** Whose it is, and whether a log in its place replaces theirs too. */
  accountId: string | null;
  uploads: boolean;
  version: SaveVersion | null;
}

interface Message {
  /** The account or the data changed, so what others are doing is out of date. */
  stop: boolean;
}

/** Another window took over, or the account changed under this run. */
class Cancelled extends Error {}

const RUN_LOCK = "formline-sync";
/** Shared by windows in which someone is working on the log. */
const BUSY_LOCK = "formline-busy";

/** How long a run, and a person who answered, wait for another window. */
const RUN_PATIENCE = 20_000;
const ANSWER_PATIENCE = 8_000;

/** Another window did not finish in time. Nothing was done here. */
export class InUse extends Error {
  constructor() {
    super(
      "Formline is busy in another window. Close that window and try again.",
    );
    this.name = "InUse";
  }
}

/** Runs one at a time in this window where the browser has no locks. */
let chain: Promise<unknown> = Promise.resolve();

/**
 * Does `work` while no other window does such work, or throws InUse after
 * `patience`. The lock is never stolen: the window that holds it may only be
 * slow, and would carry on beside this one.
 *
 * Without Web Locks only this window takes turns, so two windows can sync at
 * once. That costs requests, not data. Every write checks in its transaction
 * what it was decided on (`applyWrite`), and the server refuses an upload that
 * does not name its latest revision.
 */
function exclusively<T>(work: () => Promise<T>, patience: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const waiting = new AbortController();
    const timer = setTimeout(() => {
      waiting.abort();
      reject(new InUse());
    }, patience);
    const turn = async () => {
      // Its turn came in the very moment that it gave up.
      if (waiting.signal.aborted) return;
      clearTimeout(timer);
      await work().then(resolve, reject);
    };
    const { locks } = navigator;
    if (!locks) chain = chain.then(turn);
    else
      locks
        .request(RUN_LOCK, { signal: waiting.signal }, turn)
        .catch((error: unknown) => {
          clearTimeout(timer);
          reject(error);
        });
  });
}

export class SyncEngine {
  view: SyncView = {
    link: NO_LINK,
    dirty: false,
    empty: true,
    fromBefore: false,
    running: false,
    outcome: null,
  };
  /** Told about the session each run starts with. */
  onSession: (info: SessionInfo) => void = () => {};

  #store: SyncStore;
  #api: SyncApi;
  #host: SyncHost;
  #build: string;
  #changed: () => void;
  #schedule: Schedule = NEW_SCHEDULE;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #channel: BroadcastChannel | null = null;
  /** Goes up whenever a run under way must not go on. */
  #generation = 0;
  /** Asked for during a run, so its end cannot forget them. */
  #waiting: Cause[] = [];
  #release: (() => void) | null = null;

  constructor(options: {
    store: SyncStore;
    api: SyncApi;
    host: SyncHost;
    build: string;
    changed: () => void;
  }) {
    this.#store = options.store;
    this.#api = options.api;
    this.#host = options.host;
    this.#build = options.build;
    this.#changed = options.changed;
  }

  /** Call it once the log is open. Safe to call again. */
  async start(): Promise<void> {
    if (!this.#channel && "BroadcastChannel" in globalThis) {
      this.#channel = new BroadcastChannel("formline-sync");
      this.#channel.onmessage = ({ data }: MessageEvent<Message>) =>
        void this.#heard(data);
    }
    await this.reload();
    this.ask("now");
  }

  stop(): void {
    this.#cancel();
    this.#channel?.close();
    this.#channel = null;
    this.setBusy(false);
  }

  get active(): boolean {
    const { accountId, signedIn } = this.view.link;
    return accountId !== null && signedIn !== null;
  }

  /** Reads what is stored. The log is only read if it is linked to someone. */
  async reload(): Promise<void> {
    const link = await this.#store.link();
    if (link.accountId === null) this.#set({ link });
    else
      try {
        this.#show(await this.#store.read());
      } catch {
        this.#set({ link });
      }
  }

  /** After every local save. Never waits for anything. */
  saved(finishedWorkout = false): void {
    if (this.view.link.accountId === null) return;
    this.#set({ dirty: true, empty: false, fromBefore: false });
    this.ask(finishedWorkout ? "now" : "save");
  }

  ask(cause: Cause): void {
    if (!this.active) return;
    if (this.view.running) {
      this.#waiting.push(cause);
      return;
    }
    const { link, dirty } = this.view;
    this.#plan(
      request(this.#schedule, cause, Date.now(), link.lastUploadAt, dirty),
    );
  }

  /**
   * While an editor or a workout is on screen, no window replaces the log. The
   * shared lock is how the others know.
   */
  setBusy(busy: boolean): void {
    if (busy === (this.#release !== null)) return;
    if (!busy) {
      this.#release!();
      this.#release = null;
      if (this.view.outcome?.kind === "busy") this.ask("now");
      return;
    }
    const held = new Promise<void>((resolve) => (this.#release = resolve));
    void navigator.locks
      ?.request(BUSY_LOCK, { mode: "shared" }, () => held)
      .catch(() => {});
  }

  // -------------------------------------------------------------------------
  // Signing in and out
  // -------------------------------------------------------------------------

  async signedIn(account: Account): Promise<void> {
    this.#cancel();
    // How long to wait was said to the last person, about their uploads.
    const notBefore =
      account.id === this.view.link.accountId ? this.#schedule.notBefore : 0;
    await this.#change({ type: "signedIn", account, now: Date.now() });
    // The log may have been put away with its owner, or have come back.
    void this.#host.refresh();
    this.#schedule = { ...NEW_SCHEDULE, notBefore };
    this.#set({ outcome: null });
    this.ask("now");
  }

  /** `byServer` if nobody here asked for it, so that they are told. */
  async signedOut(byServer = false): Promise<void> {
    this.#cancel();
    await this.#change({ type: "signedOut", byServer });
    void this.#host.refresh();
  }

  /**
   * Puts a file or a kept copy in place of the log that was shown, also without
   * an account. The window shows it once this says that it is stored.
   */
  async restore(state: State, shown: Shown): Promise<SaveVersion | null> {
    const { accountId, saveId, uploads } = shown;
    const now = Date.now();
    const written = await this.#change({
      type: "restore",
      accountId,
      saveId,
      uploads,
      state,
      now,
    });
    return written.ok ? written.records.log!.version : null;
  }

  /** The same person, with a new name for example. */
  async renamed(account: Account): Promise<void> {
    if (this.view.link.signedIn?.id !== account.id) return;
    const written = await this.#store.write({
      type: "signedIn",
      account,
      now: Date.now(),
    });
    this.#show(written.records);
    this.#tell({ stop: false });
  }

  /** `at` is the server's time. */
  async sawSecurity(accountId: string, at: string): Promise<void> {
    const written = await this.#store.write({
      type: "sawSecurity",
      accountId,
      at,
    });
    this.#show(written.records);
    this.#tell({ stop: false });
  }

  // -------------------------------------------------------------------------
  // Answers of the person. Each names what it was shown, so an answer to
  // something that changed meanwhile does nothing and returns false. If another
  // window does not let go of the lock, they throw InUse.
  // -------------------------------------------------------------------------

  /**
   * Whether an answer would still do what the question said, as far as this
   * window knows. For what has to happen on the tap, before anything is read.
   */
  still({ accountId, saveId, uploads }: Shown): boolean {
    const { link } = this.view;
    return (
      link.accountId === accountId &&
      uploads ===
        (saveId !== null && link.baseRevision !== null && link.paused === null)
    );
  }

  /** This device's side of a question, or of going back to an earlier copy. */
  async shown(): Promise<Shown> {
    const { log, link } = await this.#store.read();
    return {
      accountId: link.accountId,
      uploads: goesUp({ log, link }),
      version: log?.version ?? null,
      saveId: log?.saveId ?? null,
      savedAt: log?.savedAt ?? null,
      state: log?.state ?? null,
      dirty: isDirty({ log, link }),
    };
  }

  keepDevice(remote: Remote, { saveId }: Shown): Promise<boolean> {
    const state = readDocument(remote.data);
    if (!state) return Promise.resolve(false);
    return this.#answer({
      type: "keepDevice",
      revision: remote.revision,
      saveId,
      state,
      now: Date.now(),
    });
  }

  useAccount(remote: Remote, { saveId }: Shown): Promise<boolean> {
    const state = readDocument(remote.data);
    if (!state) return Promise.resolve(false);
    return this.#answer({
      type: "useAccount",
      revision: remote.revision,
      saveId,
      state,
      now: Date.now(),
    });
  }

  /** The data that was here before the sign-in goes to this account. */
  claim(account: Account, { saveId }: Shown): Promise<boolean> {
    return this.#answer({ type: "claim", accountId: account.id, saveId });
  }

  /** It does not. It is set aside, and the device starts empty. */
  startFresh(account: Account, { saveId }: Shown): Promise<boolean> {
    return this.#answer({
      type: "startFresh",
      accountId: account.id,
      saveId,
      now: Date.now(),
    });
  }

  /** `accountId` is whose copy it is. Someone else may be here by now. */
  goBack(
    accountId: string | null,
    state: State,
    { saveId }: Shown,
  ): Promise<boolean> {
    if (accountId === null) return Promise.resolve(false);
    return this.#answer({
      type: "goBack",
      accountId,
      saveId,
      state,
      now: Date.now(),
    });
  }

  /** Not those of anyone else who used this device. */
  async kept(): Promise<Kept[]> {
    const { kept, link } = await this.#store.read();
    return kept.filter((copy) => isOwn(copy, link.accountId));
  }

  async removeKept(keptAt: number): Promise<void> {
    await this.#store.write({ type: "removeKept", keptAt });
  }

  async #answer(write: Write): Promise<boolean> {
    const written = await exclusively(
      () => this.#replace(write),
      ANSWER_PATIENCE,
    );
    if (written === "busy" || !written.ok) return false;
    this.#schedule = { ...this.#schedule, failures: 0 };
    this.ask("now");
    return true;
  }

  // -------------------------------------------------------------------------
  // Runs
  // -------------------------------------------------------------------------

  #plan(schedule: Schedule): void {
    this.#schedule = schedule;
    clearTimeout(this.#timer);
    if (schedule.dueAt === null) return;
    this.#timer = setTimeout(
      () => void this.#run(),
      Math.max(0, schedule.dueAt - Date.now()),
    );
  }

  #cancel(): void {
    this.#generation++;
    clearTimeout(this.#timer);
    this.#waiting = [];
  }

  async #run(): Promise<void> {
    if (this.view.running) return;
    const generation = this.#generation;
    this.#set({ running: true });
    let outcome: Outcome | null;
    try {
      outcome = await exclusively(() => this.#steps(generation), RUN_PATIENCE);
    } catch (error) {
      if (error instanceof Cancelled) outcome = null;
      else if (error instanceof InUse) outcome = { kind: "elsewhere" };
      else outcome = { kind: "failing" };
    }
    if (outcome) {
      this.#schedule = afterRun(
        this.#schedule,
        outcome,
        Date.now(),
        Math.random(),
      );
      this.#set({ running: false, outcome });
      this.#tell({ stop: false });
    } else this.#set({ running: false });
    const waiting = this.#waiting;
    this.#waiting = [];
    if (this.#generation === generation) this.#plan(this.#schedule);
    for (const cause of waiting) this.ask(cause);
  }

  async #steps(generation: number): Promise<Outcome> {
    let [run, action] = startRun(Date.now());
    while (action.type !== "rest") {
      const event = await this.#perform(action, generation);
      [run, action] = nextStep(run, event);
    }
    return action.outcome;
  }

  async #perform(
    action: Exclude<Action, { type: "rest" }>,
    generation: number,
  ): Promise<Event> {
    const check = () => {
      if (generation !== this.#generation) throw new Cancelled();
    };
    switch (action.type) {
      case "read":
        return { type: "read", now: Date.now(), device: await this.#device() };
      case "session": {
        check();
        const answer = await this.#api.session();
        check();
        if (answer.kind === "session") this.onSession(answer.info);
        return { type: "session", answer };
      }
      case "fetch": {
        check();
        const { accountId, base } = action;
        const answer = await this.#api.fetch(accountId, base);
        return { type: "fetched", answer, now: Date.now() };
      }
      case "upload": {
        check();
        const { accountId, document, base, replaces } = action;
        const answer = await this.#api.upload(
          accountId,
          document,
          base,
          replaces,
        );
        return { type: "uploaded", answer, now: Date.now() };
      }
      case "write": {
        // What an upload achieved is stored even if the run is over.
        if (action.write.type !== "base") check();
        const written = await this.#replace(action.write);
        if (written === "busy")
          return { type: "wrote", result: { ok: false, why: "busy" } };
        return {
          type: "wrote",
          result: written.ok
            ? { ok: true, dirty: isDirty(written.records) }
            : { ok: false, why: written.why },
        };
      }
    }
  }

  async #device() {
    try {
      const records = await this.#store.read();
      this.#show(records);
      const { log, link } = records;
      return { log, link, build: this.#build, busy: this.#host.busy() };
    } catch (error) {
      if (error instanceof StorageError && error.code !== "unavailable")
        return null;
      throw error;
    }
  }

  /** Writes. If that replaces the log, not while any window is working on it. */
  async #replace(write: Write): Promise<Written | "busy"> {
    const replaces = ["adopt", "useAccount", "startFresh", "goBack"];
    // A run found someone else's session, so the log makes room for theirs.
    const swaps =
      write.type === "signedIn" &&
      write.account.id !== this.view.link.accountId;
    if (!swaps && !replaces.includes(write.type)) return this.#change(write);
    if (this.#host.busy()) return "busy";
    const replace = async () => {
      const written = await this.#change(write);
      if (written.ok) void this.#host.refresh();
      return written;
    };
    if (!navigator.locks) return replace();
    return navigator.locks.request(
      BUSY_LOCK,
      { ifAvailable: true },
      async (lock) => (lock ? await replace() : ("busy" as const)),
    );
  }

  async #change(write: Write): Promise<Written> {
    const written = await this.#store.write(write);
    this.#show(written.records);
    const quiet = ["checked", "sending", "base"].includes(write.type);
    if (written.ok && !quiet) this.#tell({ stop: true });
    return written;
  }

  // -------------------------------------------------------------------------
  // The other windows, and this one's screen
  // -------------------------------------------------------------------------

  #tell(message: Message): void {
    this.#channel?.postMessage(message);
  }

  async #heard({ stop }: Message): Promise<void> {
    if (stop) this.#cancel();
    await this.reload().catch(() => {});
    if (stop) void this.#host.refresh();
  }

  #show(records: Records): void {
    this.#set({
      link: records.link,
      dirty: isDirty(records),
      empty: isEmpty(records),
      fromBefore: predates(records),
    });
  }

  #set(change: Partial<SyncView>): void {
    this.view = { ...this.view, ...change };
    this.#changed();
  }
}
