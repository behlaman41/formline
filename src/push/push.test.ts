import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../pwa/sw.js?raw";
import type { Entry, Session, State } from "../model";
import { PushClient } from "./client";
import { applyWrite, NO_LINK, type Link, type Write } from "../sync/link";
import { isOwnLog, Outbox, RestWatch, WATCHING } from "./outbox";
import { type Item, nextSet, reminders, restItem } from "./words";

const entry = (
  exerciseId: string,
  sets: Entry["sets"],
  kg: number | null = 60,
): Entry => ({
  slot: { id: exerciseId, exerciseId, sets: sets.length },
  target: { kg, reps: 8, rir: 2, sets: sets.length, reason: "" },
  sets,
});
const done = { kg: 62.5, reps: 8, rir: 2 };
const session = (entries: Entry[], more: Partial<Session> = {}): Session => ({
  id: "s",
  blockId: "b",
  dayId: "upper",
  name: "Upper",
  pass: 1,
  deload: false,
  startedAt: 0,
  finishedAt: null,
  index: 0,
  restUntil: null,
  entries,
  feedback: {},
  recovery: {},
  ...more,
});
const BENCH = "barbell-bench-press";

describe("the end of a rest", () => {
  it("names the set that comes next, with the weight it will open with", () => {
    expect(nextSet(session([entry(BENCH, [done, null])]))).toMatch(
      /^.*bench press · 62\.5 kg × 8$/i,
    );
    // Before a weight is chosen there is none to name.
    expect(nextSet(session([entry(BENCH, [null], null)]))).toMatch(
      / · 8 reps$/,
    );
    expect(nextSet(session([entry("pull-up", [null], 0)]))).toMatch(
      / · Bodyweight × 8$/,
    );
  });

  it("names the next exercise after the last set of one", () => {
    const next = nextSet(
      session([entry("pull-up", [null], 0), entry(BENCH, [done])], {
        index: 1,
      }),
    );
    expect(next).toMatch(/Bodyweight/);
    expect(nextSet(session([entry(BENCH, [done, "skip"])]))).toBeNull();
    expect(nextSet(session([]))).toBeNull();
  });
});

describe("reminders", () => {
  // A Monday, in whatever time zone this runs.
  const monday = (hour = 9, day = 0) =>
    new Date(2027, 0, 11 + day, hour).getTime();
  const plan = (more: object = {}, days = 2) =>
    ({
      plan: {
        days: ["upper", "lower", "full", "arms"].slice(0, days).map((id) => ({
          id,
          name: id[0].toUpperCase() + id.slice(1),
          slots: [{ id, exerciseId: BENCH, sets: 3 }],
        })),
        profile: {},
      },
      blockId: `block-${monday(8)}`,
      blockComplete: false,
      skipDeload: true,
      pass: 1,
      buildingPasses: 4,
      nextDayId: "upper",
      active: null,
      history: [],
      ...more,
    }) as unknown as State;
  const onDays = (weekdays: number[], more: object = {}) => {
    const state = plan(more);
    state.plan.profile.schedule = weekdays.map((weekday) => ({
      weekday,
      minutes: 60,
    }));
    return state;
  };
  const trained = (at: number) => ({
    history: [session([], { startedAt: at - 1, finishedAt: at })],
  });
  const at = (items: Item[]) =>
    items.map(({ when }) => {
      const date = new Date(when);
      return `${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
    });
  const TIME = 17 * 60 + 30;

  it("come on the chosen weekdays, and name the workout and its length", () => {
    const items = reminders(onDays([0, 3]), TIME, monday());
    expect(at(items)).toEqual(["11 17:30", "14 17:30", "18 17:30"]);
    expect(items[0]).toMatchObject({
      title: expect.stringMatching(/^Upper · \d+ min$/),
      open: "#/today",
    });
  });

  it("stop after three until the app is opened", () => {
    expect(
      reminders(onDays([0, 1, 2, 3, 4, 5, 6]), TIME, monday()),
    ).toHaveLength(3);
  });

  it("leave today out once it is past, done or in progress", () => {
    const first = (more: object, now = monday()) =>
      at(reminders(onDays([0, 3], more), TIME, now))[0];
    expect(first({}, monday(18))).toBe("14 17:30");
    expect(first(trained(monday(7)))).toBe("14 17:30");
    expect(first({ active: session([]) })).toBe("14 17:30");
    expect(first(trained(monday(20, -1)))).toBe("11 17:30");
  });

  it("count a workout that ended after midnight for the day it was started", () => {
    const late = {
      history: [
        session([], {
          startedAt: monday(23, -1),
          finishedAt: monday(0) + 20 * 60_000,
        }),
      ],
    };
    // Monday is still to come.
    expect(at(reminders(onDays([0, 3], late), TIME, monday(9)))[0]).toBe(
      "11 17:30",
    );
    expect(at(reminders(plan(late), TIME, monday(9)))[0]).toBe("14 17:30");
  });

  it("count from the last workout where no weekdays were chosen", () => {
    // Two workouts a week are about four days apart.
    const state = plan(trained(monday(7)));
    expect(at(reminders(state, TIME, monday(9)))).toEqual([
      "15 17:30",
      "19 17:30",
      "23 17:30",
    ]);
    // Opening the app without training does not move them.
    expect(at(reminders(state, TIME, monday(9, 2)))[0]).toBe("15 17:30");
    expect(at(reminders(state, TIME, monday(9, 5)))[0]).toBe("19 17:30");
    expect(at(reminders(plan({}, 4), TIME, monday(9)))[0]).toBe("11 17:30");
  });

  it("have nothing to say between blocks", () => {
    expect(
      reminders(onDays([0], { blockComplete: true }), TIME, monday()),
    ).toEqual([]);
  });

  it("keep to what the server takes, whatever a day is called", () => {
    const state = onDays([0]);
    state.plan.days[0].name = `Legs\nand ${"more ".repeat(40)}`;
    const [{ title }] = reminders(state, TIME, monday());
    expect(title.length).toBeLessThanOrEqual(80);
    expect(title).toMatch(/^Legs and .*… · \d+ min$/);
  });
});

describe("what the server is told", () => {
  const item = (title: string): Item => ({
    when: "2027-01-11T12:00:00.000Z",
    title,
    body: "b",
    open: "#/today",
  });
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => void vi.useRealTimers());

  it("is one list at a time, and ends with the latest", async () => {
    const sent: string[] = [];
    const answers: ((ok: boolean) => void)[] = [];
    const box = new Outbox((items) => {
      sent.push(items.map(({ title }) => title).join());
      return new Promise((resolve) => answers.push(resolve));
    }, []);
    box.want([]);
    expect(sent).toEqual([]);
    box.want([item("a")]);
    box.want([item("b")]);
    box.want([item("c")]);
    expect(sent).toEqual(["a"]);
    answers.shift()!(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(["a", "c"]);
    // No answer: it is sent again, but only when asked to.
    answers.shift()!(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(2);
    box.again();
    expect(sent).toEqual(["a", "c", "c"]);
  });

  /** The lists that arrived, as seconds until the end of the rest. */
  function watch() {
    const sent: (number | null)[] = [];
    const phone = { visible: true, sent };
    const rest = new RestWatch(
      async (items) => {
        sent.push(
          items[0] ? (Date.parse(items[0].when) - Date.now()) / 1000 : null,
        );
        return true;
      },
      () => phone.visible,
    );
    return { phone, rest };
  }
  const resting = (seconds: number) =>
    session([entry(BENCH, [done, null])], {
      restUntil: Date.now() + seconds * 1000,
    });
  const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

  it("is the rest at once, and that it is seen when the app stays open", async () => {
    const { phone, rest } = watch();
    rest.update(resting(120));
    await pass(0);
    expect(phone.sent).toEqual([120]);
    await pass(120 - WATCHING / 1000 + 0.1);
    expect(phone.sent).toEqual([120, null]);
    // Locked in the last seconds after all.
    phone.visible = false;
    rest.look();
    await pass(0);
    expect(phone.sent).toHaveLength(3);
    expect(phone.sent[2]).toBeCloseTo(7.9);
    await pass(60);
    rest.look();
    expect(phone.sent).toHaveLength(3);
  });

  it("is nothing more while the phone is locked", async () => {
    const { phone, rest } = watch();
    rest.update(resting(120));
    phone.visible = false;
    rest.look();
    await pass(300);
    phone.visible = true;
    rest.look();
    await pass(300);
    expect(phone.sent).toEqual([120]);
    // The rest after it is new.
    rest.update(resting(90));
    await pass(0);
    expect(phone.sent).toEqual([120, 90]);
  });

  it("is that there is none, after a reload in the middle of one", async () => {
    const { phone, rest } = watch();
    rest.update(null);
    await pass(0);
    expect(phone.sent).toEqual([null]);
    rest.look();
    await pass(300);
    expect(phone.sent).toEqual([null]);
  });

  it("is that it is over when the next set is logged early or the rest is skipped", async () => {
    const { phone, rest } = watch();
    rest.update(resting(120));
    await pass(30);
    rest.update(resting(120));
    await pass(5);
    rest.update({ ...resting(1), restUntil: null });
    await pass(0);
    expect(phone.sent).toEqual([120, 120, null]);
    rest.update(resting(120));
    await pass(0);
    // The workout was finished.
    rest.update(null);
    await pass(300);
    expect(phone.sent).toEqual([120, 120, null, 120, null]);
    expect(restItem(resting(60))).toMatchObject({
      title: "Rest over",
      open: "#/workout",
    });
  });
});

describe("this browser", () => {
  const KEY = "BAAA";
  const CHOSEN = { rest: true, reminder: true };
  let calls: string[];
  let works: boolean;
  let subscribed: boolean;
  let answers: boolean;
  /** What the server was told last. */
  let told: Record<string, unknown>;

  beforeEach(() => {
    calls = [];
    works = true;
    subscribed = false;
    answers = true;
    const subscription = {
      endpoint: "https://fcm.googleapis.com/x",
      options: { applicationServerKey: Uint8Array.from([4, 0, 0]).buffer },
      getKey: () => new ArrayBuffer(4),
    };
    const store = new Map([
      [
        "formline-push",
        JSON.stringify({
          account: "a",
          key: KEY,
          ...CHOSEN,
          reminderAt: 1020,
          endpoint: "https://fcm.googleapis.com/x",
        }),
      ],
    ]);
    vi.stubGlobal("localStorage", {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => store.set(name, value),
    });
    vi.stubGlobal("window", { PushManager: 1, Notification: 1 });
    vi.stubGlobal("Notification", { permission: "granted" });
    vi.stubGlobal("navigator", {
      onLine: true,
      userAgent: "",
      serviceWorker: {
        getRegistration: async () => ({
          active: {
            postMessage: (question: string, [port]: MessagePort[]) => {
              if (answers && question === "shows-notifications")
                port.postMessage("yes");
            },
          },
          pushManager: {
            getSubscription: async () => (subscribed ? subscription : null),
            subscribe: async () => {
              calls.push("subscribe");
              if (!works) throw new Error("Push service unreachable");
              subscribed = true;
              return subscription;
            },
          },
        }),
      },
    });
    vi.stubGlobal(
      "fetch",
      async (path: string, { method, body }: RequestInit) => {
        calls.push(`${method} ${path}`);
        if (body) told = JSON.parse(String(body));
        return new Response(
          JSON.stringify({
            key: KEY,
            device: CHOSEN,
            reminders: true,
            reminderAt: 1020,
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const launch = async () => {
    const client = new PushClient();
    client.use("a");
    await client.refresh();
    return client;
  };

  it("keeps what was chosen when it cannot subscribe for once", async () => {
    works = false;
    const failed = await launch();
    // Nothing would arrive.
    expect(failed.view).toMatchObject({ rest: false, reminder: false });
    works = true;
    expect((await launch()).view).toMatchObject(CHOSEN);
    // Coming back to the app is enough, too.
    await failed.refresh();
    expect(failed.view).toMatchObject(CHOSEN);
  });

  it("shows what is on when the worker is slow, and can turn it off", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    subscribed = true;
    answers = false;
    const launching = launch();
    await vi.advanceTimersByTimeAsync(5_000);
    const client = await launching;
    // The server sends to this address, and that arrives.
    expect(client.view).toMatchObject(CHOSEN);
    const turningOff = client.change({ rest: false });
    await vi.advanceTimersByTimeAsync(5_000);
    await turningOff;
    expect(told).toMatchObject({ rest: false, reminder: true });
  });

  it("does not forget one choice when the other is turned on again", async () => {
    works = false;
    const client = await launch();
    expect(client.view).toMatchObject({ rest: false, reminder: false });
    works = true;
    await client.change({ rest: true });
    expect(told).toMatchObject(CHOSEN);
  });

  it("asks for whoever is signed in now, also in the middle of asking", async () => {
    const client = new PushClient();
    client.use("a");
    client.use("b");
    await client.refresh();
    expect(client.view.offered).toBe(true);
    expect(calls.filter((call) => call === "GET /api/push")).toHaveLength(2);
  });

  it("still has to ask after a late answer for someone else", async () => {
    const answer = fetch;
    let late = () => {};
    vi.stubGlobal(
      "fetch",
      vi
        .fn(answer)
        .mockImplementationOnce(async (...request) => {
          await new Promise<void>((resolve) => (late = resolve));
          return answer(...request);
        })
        .mockRejectedValueOnce(new TypeError("offline")),
    );
    const client = new PushClient();
    client.use("a");
    const first = client.refresh();
    client.use("b");
    await client.refresh();
    late();
    await first;
    await new Promise((resolve) => setTimeout(resolve));
    expect(client.view.offered).not.toBe(true);
    await client.refresh();
    expect(client.view.offered).toBe(true);
  });

  it("does not subscribe while an old worker is in charge", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    answers = false;
    const launching = launch();
    await vi.advanceTimersByTimeAsync(5_000);
    const client = await launching;
    expect(client.view).toMatchObject({ rest: false, reminder: false });
    const turningOn = client.change({ rest: true }).catch((error) => error);
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await turningOn).message).toMatch(/^Close Formline completely/);
    expect(calls).toEqual(["GET /api/push"]);
    vi.useRealTimers();
    // Closed and opened again.
    answers = true;
    expect((await launch()).view).toMatchObject(CHOSEN);
  });
});

describe("the worker", () => {
  const SCOPE = "https://example.test/app/";
  type Win = {
    url: string;
    visibilityState: string;
    focus: () => void;
    postMessage: () => void;
  };
  function start({
    windows = [] as Win[],
    endpoint = "https://fcm.googleapis.com/x",
  } = {}) {
    const listeners: Record<string, ((event: unknown) => void)[]> = {};
    const close = vi.fn();
    const self = {
      registration: {
        scope: SCOPE,
        pushManager: { getSubscription: async () => ({ endpoint }) },
        showNotification: vi.fn(async () => {}),
        getNotifications: vi.fn(async () => [{ close }]),
      },
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        void (listeners[type] ??= []).push(listener),
      clients: {
        matchAll: async () => windows,
        openWindow: vi.fn(async () => {}),
      },
    };
    new Function(
      "self",
      "caches",
      "fetch",
      worker.replace("= __PRECACHE__", "= []"),
    )(self, {}, () => {});
    const send = async (type: string, event: object) => {
      let work: unknown;
      listeners[type][0]({
        ...event,
        waitUntil: (value: unknown) => (work = value),
      });
      await work;
    };
    return {
      self,
      listeners,
      close,
      show: self.registration.showNotification,
      push: (data: unknown) =>
        send("push", {
          data: {
            json: () => (typeof data === "string" ? JSON.parse(data) : data),
          },
        }),
      tap: (open?: string) =>
        send("notificationclick", { notification: { close, data: { open } } }),
    };
  }
  const win = (visibilityState: string, url = `${SCOPE}#/today`) => ({
    url,
    visibilityState,
    focus: vi.fn(),
    postMessage: vi.fn(),
  });
  const REST = {
    kind: "rest",
    title: "Rest over",
    body: "Bench · 60 kg × 8",
    open: "#/workout",
  };

  it("says that it shows notifications, and answers nothing else", () => {
    const { listeners } = start();
    const ask = (data: string) => {
      const port = { postMessage: vi.fn() };
      for (const listener of listeners.message)
        listener({ data, ports: [port], waitUntil: () => {} });
      return port.postMessage;
    };
    expect(ask("shows-notifications")).toHaveBeenCalledExactlyOnceWith("yes");
    expect(ask("anything")).not.toHaveBeenCalled();
  });

  it("shows what was sent, with the app closed, hidden or on another page", async () => {
    for (const windows of [
      [],
      [win("hidden")],
      [win("visible", "https://example.test/other")],
    ]) {
      const { push, show, close } = start({ windows });
      await push(REST);
      expect(show).toHaveBeenCalledExactlyOnceWith(
        "Rest over",
        expect.objectContaining({
          body: "Bench · 60 kg × 8",
          tag: "rest",
          renotify: true,
          silent: false,
          icon: `${SCOPE}icons/icon-192.png`,
          data: { open: "#/workout" },
        }),
      );
      expect(close).not.toHaveBeenCalled();
    }
  });

  it("leaves someone alone who is looking at the timer", async () => {
    const chrome = start({ windows: [win("visible")] });
    await chrome.push(REST);
    expect(chrome.show).not.toHaveBeenCalled();
    // Apple counts pushes that show nothing, so it is shown and taken back.
    const apple = start({
      windows: [win("visible")],
      endpoint: "https://web.push.apple.com/x",
    });
    await apple.push(REST);
    expect(apple.show).toHaveBeenCalledWith(
      "Rest over",
      expect.objectContaining({ silent: true }),
    );
    expect(apple.close).toHaveBeenCalled();
    // A reminder is news, also on another screen of the app.
    await chrome.push({ ...REST, kind: "reminder" });
    expect(chrome.show).toHaveBeenCalledOnce();
  });

  it("always shows something, even for a message it cannot read", async () => {
    const { push, show } = start();
    await push("{not json");
    expect(show).toHaveBeenCalledWith("Formline", expect.anything());
  });

  it("leads a tap to the open app, or opens it", async () => {
    const [hidden, visible] = [win("hidden"), win("visible")];
    const open = start({ windows: [hidden, visible] });
    await open.tap("#/workout");
    expect(open.close).toHaveBeenCalled();
    expect(visible.focus).toHaveBeenCalled();
    expect(visible.postMessage).toHaveBeenCalledWith({
      formlineOpen: "#/workout",
    });
    expect(open.self.clients.openWindow).not.toHaveBeenCalled();
    const closed = start();
    await closed.tap("#/workout");
    expect(closed.self.clients.openWindow).toHaveBeenCalledWith(
      `${SCOPE}#/workout`,
    );
  });

  it("never leads out of the app", async () => {
    for (const open of [
      "https://evil.test",
      "//evil.test",
      "#/a?b",
      undefined,
    ]) {
      const { tap, self } = start();
      await tap(open);
      expect(self.clients.openWindow).toHaveBeenCalledWith(`${SCOPE}#/today`);
    }
  });
});

describe("whose log it is", () => {
  const ann = { id: "ann", displayName: "", isAdmin: false, createdAt: "" };
  const state = { active: null, history: [{}] } as unknown as State;
  const log = {
    state,
    saveId: "1",
    savedAt: 1,
    first: false,
    version: { revision: 2, saveId: "1" },
  };
  const after = (link: Link, write: Write) => {
    const records = { log, link, kept: [], nextSaveId: "2" };
    const verdict = applyWrite(records, write);
    if (!verdict.ok) throw new Error(verdict.why);
    return verdict.changes.link;
  };

  it("sends nothing of a workout that nobody said is theirs", () => {
    expect(isOwnLog(NO_LINK)).toBe(false);
    // Someone trained here without an account, and then Ann signed in.
    const link = after(NO_LINK, { type: "signedIn", account: ann, now: 1 });
    expect(link).toMatchObject({ signedIn: { id: "ann" }, unclaimed: true });
    expect(isOwnLog(link)).toBe(false);
    const asked = after(link, {
      type: "pause",
      accountId: "ann",
      pause: { kind: "claim", account: ann },
    });
    expect(isOwnLog(asked)).toBe(false);
    const hers = after(asked, { type: "claim", accountId: "ann", saveId: "1" });
    expect(isOwnLog(hers)).toBe(true);
    expect(isOwnLog(after(hers, { type: "signedOut" }))).toBe(false);
    // As earlier versions left it when someone else signed in.
    const bob = { ...ann, id: "bob" };
    expect(isOwnLog({ ...hers, signedIn: bob })).toBe(false);
  });
});
