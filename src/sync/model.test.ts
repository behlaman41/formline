/// <reference types="node" />
import { AsyncLocalStorage } from "node:async_hooks";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import type { State } from "../model";
import type { SyncRecords } from "../storage";
import type {
  Answer,
  FetchAnswer,
  SessionAnswer,
  UploadAnswer,
} from "./answers";
import { readFetch, readSession, readUpload } from "./answers";
import { documentOf, sameJson } from "./document";
import type { Shown, SyncEngine } from "./engine";
import {
  afterChanges,
  applyWrite,
  isDirty,
  isEmpty,
  type Kept,
  type Link,
  NO_LINK,
  type Records,
  type Verdict,
  type Write,
} from "./link";
import type { SyncStore, Written } from "./store";
import {
  NEW_PLAN,
  person,
  withActive,
  withWorkout,
  workoutNames,
} from "./testing/world";

/*
 * The real engine, storage and saver of up to two windows on each of three
 * devices, against a server that prunes with the real rule. Everything runs at
 * the same time and can fail or be closed anywhere. One device has neither Web
 * Locks nor BroadcastChannel, and every device's clock is wrong.
 *
 * fuzz.test.ts checks the rules one step at a time. This checks that the parts
 * around them, which take turns, cancel and wait, do not undo that.
 *
 * SEEDS=500 FROM=1000 runs more of them.
 */

const SEEDS = Number(process.env.SEEDS ?? 25);
const FROM = Number(process.env.FROM ?? 1);

interface Row {
  seq: number;
  at: number;
  bytes: number;
  replacedAt?: number;
}
// By name, so that the app's type check does not take the server along.
const serverSync = "../../server/sync.ts";
const { revisionsToKeep } = (await import(serverSync)) as {
  revisionsToKeep: (rows: Row[], now: number) => Set<number>;
};

type Storage = typeof import("../storage");
type Saver = ReturnType<(typeof import("../app/saver"))["createSaver"]>;

/** Which window the code that is running now belongs to. */
const here = new AsyncLocalStorage<Tab>();
const inside = () => here.getStore()!;

// ---------------------------------------------------------------------------
// What a browser gives each window
// ---------------------------------------------------------------------------

interface Holder {
  name: string;
  mode: string;
  tab: Tab;
  start: () => void;
}

/** Web Locks for the windows of one device. A closed window lets go. */
class Locks {
  held: Holder[] = [];
  queue: Holder[] = [];

  free({ name, mode }: Holder) {
    return !this.held.some(
      (other) =>
        other.name === name &&
        (mode === "exclusive" || other.mode === "exclusive"),
    );
  }
  next() {
    this.queue = this.queue.filter(({ tab }) => !tab.closed);
    for (const each of [...this.queue])
      if (this.free(each)) {
        this.queue.splice(this.queue.indexOf(each), 1);
        each.start();
      }
  }
  drop(tab: Tab) {
    this.held = this.held.filter((other) => other.tab !== tab);
    this.next();
  }

  for(tab: Tab) {
    const request = (name: string, a: unknown, b?: unknown) => {
      const work = (b ?? a) as (lock: unknown) => unknown;
      const { mode = "exclusive", ifAvailable = false } = (b ? a : {}) as {
        mode?: string;
        ifAvailable?: boolean;
      };
      return new Promise((resolve, reject) => {
        if (tab.closed) return;
        const run = (lock: unknown) =>
          Promise.resolve()
            .then(() => work(lock))
            .then(resolve, reject);
        const start = () => {
          this.held.push(holder);
          void run({ name }).finally(() => {
            this.held = this.held.filter((other) => other !== holder);
            this.next();
          });
        };
        const holder: Holder = { name, mode, tab, start };
        if (this.free(holder)) start();
        else if (ifAvailable) void run(null);
        else this.queue.push(holder);
      });
    };
    return { request };
  }
}

class Channel {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  tab = inside();
  constructor() {
    this.tab.device.channels.add(this);
  }
  postMessage(data: unknown) {
    for (const other of this.tab.device.channels)
      if (other !== this)
        setImmediate(() => {
          if (!other.tab.closed)
            here.run(other.tab, () => other.onmessage?.({ data }));
        });
  }
  close() {
    this.tab.device.channels.delete(this);
  }
}
class NoChannel {
  postMessage() {}
  close() {}
}

// ---------------------------------------------------------------------------
// The server
// ---------------------------------------------------------------------------

interface Revision extends Row {
  revision: string;
  data: { state: State };
}

class Server {
  storeId = "s0";
  clock = Date.parse("2027-01-10T10:00:00Z");
  accounts = new Map<string, Revision[]>();
  /** Every name of an account's line, with whether it was replaced. */
  lineage = new Map<string, Map<string, { seq: number; replaced: boolean }>>();
  ever: Revision[] = [];
  #count = 0;

  list(id: string) {
    return this.accounts.get(id) ?? [];
  }
  line(id: string) {
    return this.lineage.get(id) ?? new Map<string, never>();
  }

  fetch(id: string, base: string | null): FetchAnswer {
    const { storeId } = this;
    const current = this.list(id).at(-1);
    if (!current) return { kind: "nothing", storeId };
    const { revision, at, data } = current;
    if (revision === base) return { kind: "same", storeId };
    const known = base === null ? undefined : this.line(id).get(base);
    return {
      kind: "document",
      accountId: id,
      baseStatus: base === null ? "none" : known ? "ancestor" : "unknown",
      baseReplaced:
        !!known &&
        [...this.line(id).values()].some(
          ({ seq, replaced }) => replaced && seq >= known.seq,
        ),
      remote: {
        storeId,
        revision,
        updatedAt: new Date(at).toISOString(),
        deviceLabel: "Chrome on Mac",
        data: structuredClone(data),
      },
    };
  }

  upload(
    id: string,
    document: unknown,
    base: string | null,
    replaces: boolean,
  ): UploadAnswer {
    const current = this.list(id).at(-1);
    if ((current?.revision ?? null) !== base) return { kind: "conflict" };
    const at = (this.clock += 2 * 60_000);
    const seq = (current?.seq ?? 0) + 1;
    const revision = `${seq}.${++this.#count}`;
    const data = structuredClone(document) as Revision["data"];
    const stored = { revision, seq, at, bytes: 1, data };
    const list = this.list(id).map((each) =>
      replaces && each === current ? { ...each, replacedAt: at } : each,
    );
    list.push(stored);
    const keep = revisionsToKeep([...list].reverse(), at);
    this.accounts.set(
      id,
      list.filter((each) => keep.has(each.seq)),
    );
    const line = new Map(this.line(id));
    if (replaces) line.set(base!, { seq: seq - 1, replaced: true });
    line.set(revision, { seq, replaced: false });
    this.lineage.set(id, line);
    this.ever.push(stored);
    const updatedAt = new Date(at).toISOString();
    const { storeId } = this;
    return {
      kind: "stored",
      accountId: id,
      base: { storeId, revision, updatedAt },
    };
  }

  snapshot() {
    // Lists and lines are replaced, never changed.
    return {
      accounts: new Map(this.accounts),
      lineage: new Map(this.lineage),
    };
  }
  restore({ accounts, lineage }: ReturnType<Server["snapshot"]>) {
    this.accounts = new Map(accounts);
    this.lineage = new Map(lineage);
    this.storeId = `s${++this.#count}`;
  }
}

// ---------------------------------------------------------------------------
// Devices and their windows
// ---------------------------------------------------------------------------

class Device {
  indexedDB = new IDBFactory();
  channels = new Set<Channel>();
  tabs: Tab[] = [];
  /** Whose session cookie the browser has. */
  cookie: string | null = null;
  locks: Locks | null;
  /** Milliseconds, up to 200 days either way. */
  clockError: number;

  constructor(
    readonly world: World,
    readonly name: string,
    modern: boolean,
  ) {
    this.locks = modern ? new Locks() : null;
    this.clockError = Math.floor((world.random() - 0.5) * 400 * 86_400_000);
  }
}

const refusal = (status: number, error: string | null): Answer => ({
  status,
  body: error === null ? null : { error, maxBytes: 1e9 },
  retryAfter: 0,
  storeId: null,
});
const REFUSALS = [
  refusal(0, null),
  refusal(500, "internal_error"),
  refusal(503, "busy"),
  refusal(400, "invalid_precondition"),
  refusal(413, "body_too_large"),
  refusal(428, "precondition_required"),
];

class Tab {
  closed = false;
  /** An editor is open in it. */
  editing = false;
  /** The log on its screen. */
  screen: State | null = null;
  open = false;
  /** It has to be reloaded, as the app says then. */
  conflict = false;
  /** What a person who is answering was shown. */
  shown: Shown | null = null;
  storage!: Storage;
  store!: SyncStore;
  engine!: SyncEngine;
  saver!: Saver;

  constructor(readonly device: Device) {}

  run<T>(work: () => T): T {
    return here.run(this, work);
  }

  async start() {
    const { device } = this;
    const { world } = device;
    vi.resetModules();
    const storage = (this.storage = await import("../storage"));
    const { SyncEngine } = await import("./engine");
    const { createSaver } = await import("../app/saver");
    this.store = this.#store();
    this.saver = createSaver(
      async (state) => {
        await storage.saveState(state);
        for (const name of workoutNames(state)) world.saved.add(name);
      },
      (status) => {
        if (status.kind === "saved") this.engine.saved();
        if (
          status.kind === "failed" &&
          (status.error as { code?: string }).code === "conflict"
        )
          this.conflict = true;
      },
    );
    this.engine = new SyncEngine({
      store: this.store,
      api: this.#api(),
      host: {
        busy: () => !this.saver.idle() || this.editing,
        refresh: () => void this.#refresh(),
      },
      build: "1",
      changed: () => {},
    });
    try {
      this.screen = await storage.loadState();
      this.open = true;
      await this.engine.start();
    } catch {
      // The disk was full just then. Someone opens another window.
    }
  }

  /** The store of the app, with every write looked at. */
  #store(): SyncStore {
    const { changeRecords, readLink } = this.storage;
    const { world } = this.device;
    const linkOf = (link: unknown): Link => ({ ...NO_LINK, ...(link as Link) });
    const recordsOf = (stored: SyncRecords): Records => ({
      ...stored,
      link: linkOf(stored.link),
      kept: (stored.kept as Kept[] | undefined) ?? [],
    });
    return {
      link: async () => linkOf(await readLink()),
      read: () => changeRecords((stored) => ({ value: recordsOf(stored) })),
      write: (write) =>
        changeRecords<Written>((stored) => {
          const records = recordsOf(stored);
          const verdict = applyWrite(records, write);
          world.check(this, records, write, verdict);
          if (!verdict.ok)
            return { value: { ok: false, why: verdict.why, records } };
          const { changes } = verdict;
          return {
            changes,
            value: { ok: true, records: afterChanges(records, changes) },
          };
        }),
    };
  }

  #api() {
    const { device } = this;
    const { world } = device;
    const { server, random } = world;
    const lag = async () => {
      for (let i = Math.floor(random() * 6); i > 0; i--)
        await new Promise((resolve) => setImmediate(resolve));
      // Nothing after this runs in a window that was closed.
      if (this.closed) await new Promise(() => {});
    };
    const request = async <T>(
      read: (answer: Answer) => T,
      work: () => T,
    ): Promise<T> => {
      await lag();
      const dice = world.faults ? random() : 1;
      const lost = read(refusal(0, null));
      // It never arrives, is refused, or its answer is lost.
      const answer =
        dice < 0.15
          ? read(world.pick(REFUSALS))
          : dice < 0.3
            ? (work(), lost)
            : work();
      await lag();
      return answer;
    };
    const as = <T>(id: string, work: () => T) => {
      if (!device.cookie) return { kind: "signedOut" as const };
      if (device.cookie !== id) return { kind: "mismatch" as const };
      return work();
    };
    return {
      session: () =>
        request<SessionAnswer>(readSession, () =>
          device.cookie
            ? ({
                kind: "session",
                info: { account: person(device.cookie) },
              } as SessionAnswer)
            : { kind: "signedOut" },
        ),
      fetch: (id: string, base: string | null) =>
        request<FetchAnswer>(readFetch, () =>
          as(id, () => server.fetch(id, base)),
        ),
      upload: (
        id: string,
        document: unknown,
        base: string | null,
        replaces: boolean,
      ) =>
        request<UploadAnswer>(readUpload, () =>
          as(id, () => {
            const answer = server.upload(id, document, base, replaces);
            if (answer.kind === "stored")
              world.uploaded(id, (document as { state: State }).state);
            return answer;
          }),
        ),
    };
  }

  /** As App.tsx does it. */
  async #refresh() {
    const before = this.screen;
    const { peekState, holdsVersion, acceptVersion } = this.storage;
    const stored = await peekState().catch(() => undefined);
    if (stored === undefined || !this.open) return;
    const version = stored?.version ?? null;
    if (
      holdsVersion(version) ||
      this.screen !== before ||
      !this.saver.idle() ||
      (before && this.editing)
    )
      return;
    acceptVersion(version);
    this.screen = stored?.state ?? null;
  }

  save(state: State) {
    this.screen = state;
    void this.saver.save(state);
  }

  close() {
    this.closed = true;
    this.engine?.stop();
    this.device.locks?.drop(this);
    this.device.tabs = this.device.tabs.filter((tab) => tab !== this);
  }
}

// ---------------------------------------------------------------------------
// The world, and what must always hold in it
// ---------------------------------------------------------------------------

/** Lets everything else go on for a while. */
async function pause(rounds: number) {
  for (let i = 0; i < rounds; i++)
    await new Promise((resolve) => setTimeout(resolve, 0));
}

class World {
  server = new Server();
  devices: Device[];
  faults = true;
  /** Workouts that a device said are saved. */
  saved = new Set<number>();
  /** Workouts that someone agreed to have in an account. */
  allowed = new Map<string, Set<number>>();
  backups: ReturnType<Server["snapshot"]>[] = [];
  problems: string[] = [];
  history: string[] = [];
  counts: Record<string, number> = {};
  random: () => number;

  constructor(seed: number) {
    let state = seed * 7919;
    this.random = () =>
      (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
    this.devices = ["a", "b", "c"].map(
      (name) => new Device(this, name, name !== "b"),
    );
  }

  pick = <T>(items: readonly T[]): T =>
    items[Math.floor(this.random() * items.length)];
  count(what: string) {
    this.counts[what] = (this.counts[what] ?? 0) + 1;
  }
  allow(id: string, name: number) {
    if (!this.allowed.has(id)) this.allowed.set(id, new Set());
    this.allowed.get(id)!.add(name);
  }

  /** Logs that sync put in place. All others were saved by a person. */
  bySync = new WeakSet<object>();
  /** Workouts saved while someone was signed in, and by whom. */
  underPasskey = new Map<number, string>();
  known = new Set<number>();
  /**
   * Whoever's log it is when someone saves agrees to have it there. Read in the
   * transaction of the save, as another window can upload right after it.
   */
  savedIn(store: IDBObjectStore, state: State) {
    if (this.bySync.has(state)) return;
    store.get("sync").addEventListener("success", (event) => {
      const link = (event.target as IDBRequest<Link | undefined>).result;
      for (const name of workoutNames(state)) {
        if (!this.known.has(name) && link?.signedIn)
          this.underPasskey.set(name, link.signedIn.id);
        this.known.add(name);
      }
      if (link?.accountId && !link.unclaimed)
        for (const name of workoutNames(state))
          this.allow(link.accountId, name);
    });
  }

  uploaded(id: string, state: State) {
    this.count("uploaded");
    this.history.push(`upload to ${id}`);
    for (const name of workoutNames(state))
      if (!this.allowed.get(id)?.has(name))
        this.problems.push(`Workout ${name} went to ${id} without a yes`);
  }

  /** Looks at a write in the transaction that does it. */
  check(tab: Tab, records: Records, write: Write, verdict: Verdict) {
    const { log, link, kept } = records;
    const wrong = (text: string) =>
      this.problems.push(`${tab.device.name} ${write.type}: ${text}`);
    this.history.push(
      `${tab.device.name} ${write.type} ${verdict.ok ? "ok" : verdict.why}`,
    );
    if (!verdict.ok) return this.count(`refused ${write.type}`);
    this.count(write.type);
    const { changes } = verdict;
    const next = changes.link;
    if (changes.state) this.bySync.add(changes.state);

    const claims =
      write.type === "claim" ||
      (link.unclaimed && !next.unclaimed && next.accountId !== null);
    if (claims)
      for (const name of workoutNames(log?.state ?? null))
        this.allow(next.accountId!, name);

    const after = (changes.kept as Kept[] | undefined) ?? kept;
    const here = changes.state === undefined ? log?.state : changes.state;
    const open = [
      next.accountId === null ? here : null,
      ...after.filter((c) => !c.accountId).map((c) => c.state),
    ];
    for (const state of open)
      for (const name of workoutNames(state ?? null))
        if (this.underPasskey.has(name))
          wrong("something recorded under a passkey is open without one");
    for (const copy of kept)
      if (
        write.type !== "removeKept" &&
        !copy.away &&
        !copy.uploaded &&
        ![...after.map((c) => c.state), changes.state].some((state) =>
          sameJson(state, copy.state),
        )
      )
        wrong("a copy that the account never had was dropped");
    const owned = link.accountId !== null && link.before !== log?.saveId;
    if (owned && link.accountId !== next.accountId) {
      if (log) {
        // Saved here just now, before anyone could say whose it is.
        for (const name of workoutNames(log.state))
          this.allow(link.accountId!, name);
        this.count("put away");
        const { accountId, away, state } = after.at(-1) ?? {};
        if (
          state !== log.state ||
          accountId !== link.accountId ||
          away?.clean !== !isDirty(records) ||
          away.baseRevision !== link.baseRevision
        )
          wrong("the log was not put away as it was");
      }
      const theirs = kept.find(
        (copy) => copy.away && copy.accountId === next.accountId,
      );
      if (theirs) this.count("brought back");
      if (
        (log || theirs) &&
        (changes.state === undefined ||
          !sameJson(changes.state, theirs?.state ?? null))
      )
        wrong("someone has a log that is not theirs");
      if (next.baseRevision !== (theirs?.away!.baseRevision ?? null))
        wrong("someone has a base that is not theirs");
    }

    if (changes.state !== undefined && log) {
      const copies = changes.kept as Kept[];
      if (copies?.at(-1)?.state !== log.state)
        wrong("the replaced log was not set aside");
      if (write.type === "adopt") {
        const base = this.server.ever.find(
          ({ revision }) => revision === link.baseRevision,
        );
        if (isDirty(records)) wrong("replaced changes unasked");
        if (link.storeId !== write.remote.storeId) wrong("from another store");
        if (!base || !sameJson(documentOf(log.state), base.data))
          wrong("a clean log differs from its base");
      }
    }
    if (changes.kept && write.type !== "removeKept")
      for (const { unsynced, state } of kept)
        if (
          unsynced &&
          !sameJson(changes.state, state) &&
          !(changes.kept as Kept[]).some(
            (copy) => copy.unsynced && sameJson(copy.state, state),
          )
        )
          wrong("a copy that may be the only one was dropped");

    const answers = [
      "keepDevice",
      "useAccount",
      "claim",
      "startFresh",
      "goBack",
    ];
    if (
      answers.includes(write.type) &&
      tab.shown &&
      (log?.saveId ?? null) !== tab.shown.saveId
    )
      wrong("the answer was about another log");
  }

  async answer(tab: Tab) {
    const { engine } = tab;
    const { paused } = engine.view.link;
    if (!paused) return;
    const either = this.random() < 0.5;
    try {
      const shown = (tab.shown = await engine.shown());
      await pause(Math.floor(this.random() * 4));
      if (tab.closed) return;
      if (paused.kind === "ask")
        await (either
          ? engine.keepDevice(paused.remote, shown)
          : engine.useAccount(paused.remote, shown));
      else if (paused.kind === "claim")
        await (either
          ? engine.claim(paused.account, shown)
          : engine.startFresh(paused.account, shown));
    } finally {
      tab.shown = null;
    }
  }

  /** The next thing a person does, in some window of some device. */
  async act(tab: Tab) {
    const { device, engine } = tab;
    const dice = this.random();
    if (dice < 0.3) {
      if (!tab.open || tab.conflict) return tab.close();
      const { screen } = tab;
      if (!screen) return tab.save(NEW_PLAN);
      if (screen.active || this.random() < 0.7)
        return tab.save(withWorkout(screen));
      if (this.random() < 0.3 && !screen.blockComplete)
        return tab.save(withActive(screen));
      return tab.save({ ...screen, skipDeload: !screen.skipDeload });
    }
    if (dice < 0.6) return engine.ask("now");
    if (dice < 0.72) return this.answer(tab);
    if (dice < 0.78) {
      const id = this.pick(["ann", "ann", "bob"]);
      device.cookie = id;
      // Or it was another window, and its message never came.
      if (this.random() < 0.9) await engine.signedIn(person(id));
      return;
    }
    if (dice < 0.81) {
      device.cookie = null;
      if (this.random() < 0.6) await engine.signedOut();
      return;
    }
    if (dice < 0.86) return tab.close();
    if (dice < 0.89) {
      tab.editing = !tab.editing;
      return engine.setBusy(tab.editing);
    }
    if (dice < 0.91) return void this.backups.push(this.server.snapshot());
    if (dice < 0.925 && this.backups.length) {
      this.server.restore(this.pick(this.backups));
      this.count("restored");
      for (const each of this.devices) each.cookie = null;
      return;
    }
    const { accountId, paused } = engine.view.link;
    if (dice >= 0.925 && accountId && !paused) {
      const list = this.server.list(accountId);
      if (!list.length) return;
      const shown = (tab.shown = await engine.shown());
      await engine.goBack(accountId, this.pick(list).data.state, shown);
      tab.shown = null;
    }
  }

  async openTab(device: Device) {
    const tab = new Tab(device);
    await tab.run(() => tab.start());
    device.tabs.push(tab);
    return tab;
  }

  async live() {
    for (let i = 0; i < 160 && !this.problems.length; i++) {
      const device = this.pick(this.devices);
      if (
        !device.tabs.length ||
        (device.tabs.length < 2 && this.random() < 0.1)
      )
        await this.openTab(device);
      const tab = this.pick(device.tabs);
      // Not waited for: other things happen meanwhile.
      void tab.run(() =>
        this.act(tab).catch(() => {
          tab.shown = null;
          this.count("threw");
        }),
      );
      await pause(Math.floor(this.random() * 3));
    }
    await pause(10);
  }

  /** Everything works, and everyone comes back and answers. */
  async settle() {
    this.faults = false;
    for (const device of this.devices)
      for (const tab of [...device.tabs]) tab.close();
    await pause(20);
    for (const device of this.devices) {
      const tab = await this.openTab(device);
      const id = tab.engine.view.link.accountId ?? "ann";
      device.cookie = id;
      await tab.run(() => tab.engine.signedIn(person(id)));
    }
    for (let round = 0; round < 14; round++)
      for (const { tabs } of this.devices) {
        const [tab] = tabs;
        await tab.run(async () => {
          for (let i = 0; i < 4 && tab.engine.view.link.paused; i++) {
            await this.answer(tab);
            await pause(2);
          }
          tab.engine.ask("now");
        });
        for (let i = 0; i < 60 && (tab.engine.view.running || i < 3); i++)
          await pause(2);
      }
  }

  async checkSettled() {
    for (const { name, tabs } of this.devices) {
      const [tab] = tabs;
      const records = await tab.run(() => tab.store.read());
      const { log, link } = records;
      const latest = this.server.list(link.accountId!).at(-1);
      const state = log?.state ?? null;
      if (link.paused)
        this.problems.push(`${name} still asks: ${link.paused.kind}`);
      else if (
        !isEmpty(records) &&
        (isDirty(records) || !sameJson(documentOf(state!), latest?.data))
      )
        this.problems.push(`${name} did not get in step`);
      if (!sameJson(tab.screen, state))
        this.problems.push(`${name} shows something else than it has`);
    }
  }

  /**
   * Every workout that was ever saved can still be reached: on a device, in a
   * copy there, or on the server. Not only in what the server once had.
   */
  async checkNothingLost() {
    const found = new Set<number>();
    const add = (state: State | null | undefined) =>
      workoutNames(state ?? null).forEach((name) => found.add(name));
    for (const { tabs } of this.devices) {
      const { log, kept } = await tabs[0].run(() => tabs[0].store.read());
      add(log?.state);
      for (const { state } of kept) add(state);
    }
    for (const list of this.server.accounts.values())
      for (const { data } of list) add(data.state);
    const lost = [...this.saved].filter((name) => !found.has(name));
    if (lost.length) this.problems.push(`Lost workouts ${lost}`);
  }
}

// ---------------------------------------------------------------------------

const totals: Record<string, number> = {};

beforeAll(() => {
  const real = Date.now.bind(Date);
  vi.spyOn(Date, "now").mockImplementation(
    () => real() + (here.getStore()?.device.clockError ?? 0),
  );
  const define = (name: string, get: () => unknown) =>
    Object.defineProperty(globalThis, name, { configurable: true, get });
  define("indexedDB", () => inside().device.indexedDB);
  define("navigator", () => {
    const tab = here.getStore();
    return { onLine: true, locks: tab?.device.locks?.for(tab) };
  });
  define("BroadcastChannel", () =>
    inside().device.locks ? Channel : NoChannel,
  );
  const { put } = IDBObjectStore.prototype;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
    this: IDBObjectStore,
    ...args: Parameters<typeof put>
  ) {
    const world = here.getStore()?.device.world;
    if (world?.faults && world.random() < 0.03)
      throw new DOMException("Full", "QuotaExceededError");
    const request = put.apply(this, args);
    const [value, key] = args;
    if (key === "current")
      world?.savedIn(this, (value as Records["log"])!.state);
    return request;
  } as never);
});

it.each(Array.from({ length: SEEDS }, (_, i) => i + FROM))(
  "whole devices never lose or mix up anything, and get in step (seed %i)",
  async (seed) => {
    const world = new World(seed);
    await world.live();
    if (!world.problems.length) {
      await world.settle();
      await world.checkSettled();
      await world.checkNothingLost();
    }
    for (const device of world.devices)
      for (const tab of [...device.tabs]) tab.close();
    for (const [what, n] of Object.entries(world.counts))
      totals[what] = (totals[what] ?? 0) + n;
    expect(world.problems, world.history.slice(-15).join("\n")).toEqual([]);
  },
  60_000,
);

afterAll(() => {
  if (process.env.SHOW) process.stdout.write(JSON.stringify(totals, null, 1));
  vi.restoreAllMocks();
  // It has to reach what it claims to check. How often depends on how fast the
  // machine is, as a slow one gets through fewer steps: 4 to 20 for one of
  // these with 25 seeds. So this asks for some, not for many.
  for (const what of [
    "adopt",
    "uploaded",
    "restored",
    "claim",
    "startFresh",
    "keepDevice",
    "useAccount",
    "goBack",
    "put away",
    "brought back",
  ])
    expect(totals[what] ?? 0, what).toBeGreaterThan(0);
});
