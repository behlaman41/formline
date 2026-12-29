import { IDBFactory } from "fake-indexeddb";
import "fake-indexeddb/auto";
import type { SyncApi, SyncEngine, SyncHost } from "./engine";
import {
  FakeDevice,
  FakeServer,
  person,
  withWorkout,
  workouts,
} from "./testing/world";

type Storage = typeof import("../storage");
interface Window {
  storage: Storage;
  engine: SyncEngine;
  refresh: ReturnType<typeof vi.fn<() => void>>;
  host: SyncHost;
}

let server: FakeServer;
/** The browser: one cookie for every window. */
let browser: FakeDevice;
let api: SyncApi;
const open: Window[] = [];

/** A lock manager as in browsers, because Node only has one since 24.5. */
function fakeLocks() {
  const held = new Map<string, { shared: number; exclusive: boolean }>();
  const waiting = new Set<() => void>();
  return {
    async request(name: string, a: unknown, b?: unknown) {
      const options = (b ? a : {}) as {
        mode?: string;
        ifAvailable?: boolean;
        signal?: AbortSignal;
      };
      const work = (b ?? a) as (lock: unknown) => unknown;
      const state = held.get(name) ?? { shared: 0, exclusive: false };
      held.set(name, state);
      const shared = options.mode === "shared";
      const free = () => !state.exclusive && (shared || state.shared === 0);
      if (!free() && options.ifAvailable) return work(null);
      while (!free())
        await new Promise<void>((resolve, reject) => {
          waiting.add(resolve);
          options.signal?.addEventListener("abort", () =>
            reject(new DOMException("Gave up", "AbortError")),
          );
        });
      if (shared) state.shared++;
      else state.exclusive = true;
      try {
        return await work({ name });
      } finally {
        if (shared) state.shared--;
        else state.exclusive = false;
        for (const wake of waiting) wake();
        waiting.clear();
      }
    },
  };
}

async function openWindow(): Promise<Window> {
  vi.resetModules();
  const storage = await import("../storage");
  const { idbStore } = await import("./store");
  const { SyncEngine } = await import("./engine");
  const refresh = vi.fn<() => void>();
  const host: SyncHost = { refresh, busy: () => false };
  const engine = new SyncEngine({
    store: idbStore,
    api: {
      session: () => api.session(),
      fetch: (...args) => api.fetch(...args),
      upload: (...args) => api.upload(...args),
    },
    host,
    build: "1",
    changed: () => {},
  });
  const window = { storage, engine, refresh, host };
  open.push(window);
  await storage.loadState();
  await engine.start();
  return window;
}

const settled = (engine: SyncEngine, outcome = "done") =>
  vi.waitFor(() => {
    expect(engine.view.running).toBe(false);
    expect(engine.view.outcome?.kind).toBe(outcome);
  });

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("navigator", { locks: fakeLocks() });
  server = new FakeServer();
  browser = new FakeDevice(server);
  api = browser.api;
});
afterEach(() => {
  for (const { engine } of open.splice(0)) engine.stop();
  vi.unstubAllGlobals();
});

async function signedIn() {
  const window = await openWindow();
  await window.storage.saveState(workouts(1));
  await window.storage.saveState(workouts(1));
  browser.cookie = "ann";
  await window.engine.signedIn(person("ann"));
  await settled(window.engine, "paused");
  // It was here before, so nothing goes out unasked.
  expect(server.list("ann")).toEqual([]);
  const { engine } = window;
  expect(await engine.claim(person("ann"), await engine.shown())).toBe(true);
  await settled(engine);
  expect(server.list("ann")).toHaveLength(1);
  return window;
}

it("backs up after signing in, and again after a finished workout", async () => {
  const { storage, engine } = await signedIn();
  expect(engine.view).toMatchObject({ dirty: false, empty: false });
  await storage.saveState(workouts(2));
  engine.saved(true);
  expect(engine.view.dirty).toBe(true);
  await vi.waitFor(() => expect(server.list("ann")).toHaveLength(2));
  await settled(engine);
  expect(engine.view.dirty).toBe(false);
});

it("does not upload an ordinary save at once", async () => {
  const { storage, engine } = await signedIn();
  await storage.saveState(workouts(2));
  engine.saved();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(server.list("ann")).toHaveLength(1);
  // The next launch does.
  engine.stop();
  await openWindow();
  await vi.waitFor(() => expect(server.list("ann")).toHaveLength(2));
});

it("tells the other windows about a sign-out and an adopted log", async () => {
  const first = await signedIn();
  const second = await openWindow();
  await settled(second.engine);
  second.refresh.mockClear();

  const base = first.engine.view.link.baseRevision;
  const { documentOf } = await import("./document");
  server.upload("ann", documentOf(workouts(4)), base);
  first.engine.ask("now");
  await vi.waitFor(() => expect(second.refresh).toHaveBeenCalled());
  expect(first.refresh).toHaveBeenCalled();
  expect((await second.storage.peekState())!.state.history).toHaveLength(4);

  await first.engine.signedOut();
  await vi.waitFor(() => expect(second.engine.active).toBe(false));
  // The data stays, and so does whose it is.
  expect(second.engine.view.link).toMatchObject({ accountId: "ann" });
});

it("stops a run when the account changes under it", async () => {
  const { engine, storage } = await signedIn();
  await storage.saveState(workouts(2));
  const { fetch } = api;
  api = {
    ...api,
    async fetch(...args) {
      const answer = await fetch(...args);
      // Someone else signs in while the answer is on its way.
      browser.cookie = "bob";
      await engine.signedIn(person("bob"));
      return answer;
    },
  };
  engine.saved(true);
  await vi.waitFor(() => expect(engine.view.link.accountId).toBe("bob"));
  await settled(engine);
  expect(server.list("bob")).toEqual([]);
  expect(server.list("ann")).toHaveLength(1);
});

it("shows nobody what someone else has here", async () => {
  const { engine, storage, refresh } = await signedIn();
  await engine.goBack("ann", workouts(3), await engine.shown());
  await settled(engine);
  expect(await engine.kept()).toHaveLength(1);

  refresh.mockClear();
  browser.cookie = "bob";
  await engine.signedIn(person("bob"));
  expect(refresh).toHaveBeenCalled();
  expect(await storage.peekState()).toBeNull();
  expect(await engine.kept()).toEqual([]);
  // An answer about a copy of Ann's comes too late.
  const late = engine.goBack("ann", workouts(2), await engine.shown());
  expect(await late).toBe(false);
  expect(await storage.peekState()).toBeNull();

  browser.cookie = "ann";
  await engine.signedIn(person("ann"));
  expect((await storage.peekState())!.state.history).toHaveLength(3);
  expect(await engine.kept()).toHaveLength(1);
});

it("does not replace the log while any window is working on it", async () => {
  const first = await signedIn();
  const second = await openWindow();
  await settled(second.engine);
  second.engine.setBusy(true);
  const { documentOf } = await import("./document");
  const base = first.engine.view.link.baseRevision;
  server.upload("ann", documentOf(workouts(4)), base);
  first.engine.ask("now");
  await settled(first.engine, "busy");
  expect((await first.storage.peekState())!.state.history).toHaveLength(1);

  second.engine.setBusy(false);
  first.engine.ask("now");
  await settled(first.engine);
  expect((await first.storage.peekState())!.state.history).toHaveLength(4);
});

it("answers only what was shown", async () => {
  const { engine, storage } = await signedIn();
  const { documentOf } = await import("./document");
  server.upload("ann", documentOf(workouts(4)), engine.view.link.baseRevision);
  await storage.saveState(workouts(2));
  engine.saved(true);
  await settled(engine, "paused");
  const { paused } = engine.view.link;
  if (paused?.kind !== "ask") throw new Error("Not asked");
  const shown = await engine.shown();
  await storage.saveState(withWorkout(workouts(2)));
  expect(await engine.keepDevice(paused.remote, shown)).toBe(false);
  expect(await engine.useAccount(paused.remote, shown)).toBe(false);
  expect(await engine.useAccount(paused.remote, await engine.shown())).toBe(
    true,
  );
  expect((await storage.peekState())!.state.history).toHaveLength(4);
  expect(await engine.kept()).toMatchObject([{ unsynced: true }]);
});

describe("a window that does not let go of the lock", () => {
  const release: (() => void)[] = [];
  const hold = () =>
    void navigator.locks.request(
      "formline-sync",
      () => new Promise<void>((resolve) => release.push(resolve)),
    );
  afterEach(() => {
    for (const each of release.splice(0)) each();
    vi.useRealTimers();
  });

  it("does not hold up the others for ever, and nobody syncs beside it", async () => {
    const { engine, storage } = await signedIn();
    hold();
    await storage.saveState(workouts(2));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    engine.saved(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.view.running).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(engine.view).toMatchObject({
      running: false,
      dirty: true,
      outcome: { kind: "elsewhere" },
    });
    expect(server.list("ann")).toHaveLength(1);

    // It tries again by itself, and works once the lock is free.
    release.pop()!();
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    await vi.waitFor(() => expect(server.list("ann")).toHaveLength(2));
    await settled(engine);
  });

  it("makes an answer fail with a reason, and never does it later", async () => {
    const { engine, storage } = await signedIn();
    const { documentOf } = await import("./document");
    const base = engine.view.link.baseRevision;
    server.upload("ann", documentOf(workouts(4)), base);
    await storage.saveState(workouts(2));
    engine.saved(true);
    await settled(engine, "paused");
    const { paused } = engine.view.link;
    if (paused?.kind !== "ask") throw new Error("Not asked");
    const shown = await engine.shown();
    hold();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const answer = engine.keepDevice(paused.remote, shown);
    const refused = expect(answer).rejects.toThrow("busy in another window");
    await vi.advanceTimersByTimeAsync(8_000);
    await refused;
    vi.useRealTimers();
    release.pop()!();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(engine.view.link.paused).toMatchObject({ kind: "ask" });
    expect(await engine.keepDevice(paused.remote, shown)).toBe(true);
  });
});

it("works without Web Locks, and still gives up on a run that hangs", async () => {
  vi.stubGlobal("navigator", {});
  const { engine, storage } = await signedIn();
  const { session } = api;
  let answer = () => {};
  api = {
    ...api,
    session: async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return session();
    },
  };
  await storage.saveState(workouts(2));
  engine.saved(true);
  await vi.waitFor(() => expect(engine.view.running).toBe(true));
  const { state } = (await storage.peekState())!;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const back = engine.goBack("ann", state, await engine.shown());
  const refused = expect(back).rejects.toThrow("busy in another window");
  await vi.advanceTimersByTimeAsync(8_000);
  await refused;
  vi.useRealTimers();
  answer();
  await settled(engine);
  expect(server.list("ann")).toHaveLength(2);
});

it("waits as long as it is told to", async () => {
  const { engine } = await signedIn();
  api = {
    ...api,
    session: vi.fn(async () => ({ kind: "wait" as const, seconds: 600 })),
  };
  engine.ask("now");
  await settled(engine, "wait");
  engine.ask("now");
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(api.session).toHaveBeenCalledTimes(1);
});
