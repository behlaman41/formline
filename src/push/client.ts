import { send } from "../account/api";
import { AccountError, errorFrom } from "../account/errors";
import { isIOS, isStandalone } from "../app/install";
import type { Answer } from "../sync/answers";
import type { Item } from "./words";

/**
 * What this device can do about notifications.
 * - `install`: only once Formline is on the Home Screen, as on an iPhone.
 * - `blocked`: someone said no, and only the system's settings can undo that.
 */
export type Support = "ready" | "install" | "blocked" | "unsupported";

export interface PushView {
  support: Support;
  /** Whether this site sends notifications. Null until that is known. */
  offered: boolean | null;
  /** What is on, on this device. */
  rest: boolean;
  reminder: boolean;
  /** Whether any device of this account gets reminders. */
  reminders: boolean;
  /** A whole hour, in minutes after midnight. The same on every device. */
  reminderAt: number;
}

/** What was on when this device last heard from the server. */
interface Saved {
  account: string;
  key: string | null;
  rest: boolean;
  reminder: boolean;
  reminders: boolean;
  reminderAt: number | null;
  /** The address that the server has for this browser. */
  endpoint: string | null;
}

const STORED = "formline-push";
const DEFAULT_TIME = 17 * 60;
/** Coming back to the app asks the server at most this often. */
const ASK_GAP = 15 * 60_000;
/** A browser’s first answer from its push service can take half a minute. */
const PATIENCE = 45_000;
/** For a worker that has to start first, on a slow phone. */
const WORKER_PATIENCE = 3_000;

function recall(account: string): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORED) ?? "null");
    return saved?.account === account ? saved : null;
  } catch {
    return null;
  }
}

function look(): Support {
  const possible =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  if (!possible) return isIOS() && !isStandalone() ? "install" : "unsupported";
  return Notification.permission === "denied" ? "blocked" : "ready";
}

const allowed = () =>
  "Notification" in window && Notification.permission === "granted";

const bytes = (base64url: string) =>
  Uint8Array.from(
    atob(base64url.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
const text = (buffer: ArrayBuffer | null) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer ?? new ArrayBuffer())))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

/**
 * The question that the browser is still busy with. Giving up on it does not
 * end it, and asking again meanwhile would leave the server with an address
 * that takes messages and delivers none.
 */
let asking: { key: string; answer: Promise<PushSubscription> } | null = null;

function ask(manager: PushManager, key: string): Promise<PushSubscription> {
  if (asking?.key === key) return asking.answer;
  const answer = manager
    .subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) })
    .finally(() => (asking = null));
  asking = { key, answer };
  return answer;
}

/** The worker in charge is from before there were notifications. */
class OldWorker extends Error {}

/**
 * After an update the worker of the version before stays in charge until every
 * window is closed, also while it already serves the new pages. It would take
 * messages and show nothing, which can cost the permission on an iPhone.
 */
const showsNotifications = (worker: ServiceWorker) =>
  new Promise<boolean>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const done = (answer: boolean) => {
      clearTimeout(timer);
      port1.close();
      resolve(answer);
    };
    const timer = setTimeout(done, WORKER_PATIENCE, false);
    port1.onmessage = () => done(true);
    worker.postMessage("shows-notifications", [port2]);
  });

/**
 * This browser's address for messages from the site with this key. `known` is
 * the one that the server has. It was made with a worker that shows them, so
 * that one is not asked again: it can be slow, and messages arrive either way.
 */
async function subscribe(
  key: string,
  known: string | null | undefined,
): Promise<PushSubscription> {
  // `ready` would wait for ever where there is no worker.
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) throw new Error("No worker yet");
  const { pushManager } = registration;
  const current = await pushManager.getSubscription();
  const fits = current && text(current.options.applicationServerKey) === key;
  if (fits && current.endpoint === known) return current;
  if (!(await showsNotifications(registration.active))) throw new OldWorker();
  if (fits) return current;
  // The site got a new key, and nothing sent with it would arrive here.
  await current?.unsubscribe();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    ask(pushManager, key),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("No answer")), PATIENCE);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Everything about notifications on this device, for whoever is signed in. */
export class PushClient {
  view: PushView = {
    support: look(),
    offered: null,
    rest: false,
    reminder: false,
    reminders: false,
    reminderAt: DEFAULT_TIME,
  };
  #saved: Saved | null = null;
  /** Nothing arrives here for now, whatever was chosen. */
  #unreachable = false;
  #account: string | null = null;
  #asked = -Infinity;
  #loading: Promise<void> | null = null;
  #listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  getView = () => this.view;

  #show(): void {
    const saved = this.#saved;
    const on = allowed() && !this.#unreachable;
    const view: PushView = {
      support: look(),
      offered: saved && saved.key !== null,
      rest: on && !!saved?.rest,
      reminder: on && !!saved?.reminder,
      reminders: !!saved?.reminders,
      reminderAt: saved?.reminderAt ?? DEFAULT_TIME,
    };
    if (JSON.stringify(view) === JSON.stringify(this.view)) return;
    this.view = view;
    for (const listener of this.#listeners) listener();
  }

  #save(saved: Saved): void {
    if (saved.account !== this.#account) return;
    this.#saved = saved;
    try {
      localStorage.setItem(STORED, JSON.stringify(saved));
    } catch {
      // Then the server is asked again at the next launch.
    }
    this.#show();
  }

  /** Who is signed in now, or null. */
  use(account: string | null): void {
    if (account === this.#account) return;
    this.#account = account;
    this.#asked = -Infinity;
    this.#unreachable = false;
    // What is under way is about someone else.
    this.#loading = null;
    this.#saved = account === null ? null : recall(account);
    this.#show();
    void this.refresh();
  }

  /**
   * Finds out what is on, and signs this browser up again if the server or the
   * browser has lost it. Never asks the person anything, and fails in silence.
   */
  refresh(force = false): Promise<void> {
    const before = this.view.support;
    this.#show();
    if (this.#account === null || !navigator.onLine) return Promise.resolve();
    const recent = Date.now() - this.#asked < ASK_GAP;
    if (!force && recent && before === this.view.support)
      return this.#loading ?? Promise.resolve();
    if (this.#loading) return this.#loading;
    const loading = this.#load(this.#account)
      .catch(() => {})
      .finally(() => {
        if (this.#loading === loading) this.#loading = null;
      });
    this.#loading = loading;
    return loading;
  }

  async #load(account: string): Promise<void> {
    const { status, body } = await this.#send(account, "GET", "/api/push");
    if (status !== 200 || !body || account !== this.#account) return;
    this.#asked = Date.now();
    const saved = this.#read(account, body, this.#saved?.endpoint ?? null);
    const there = body.device as { rest: boolean; reminder: boolean } | null;
    // What was chosen on this device counts. The server forgets it when the
    // session ends, for example by signing in again.
    const { rest, reminder } = this.#saved ??
      there ?? { rest: false, reminder: false };
    this.#save({ ...saved, rest, reminder });
    if (saved.key === null || !(rest || reminder)) return;
    if (!allowed()) {
      if (there) await this.#send(account, "DELETE", "/api/push/device");
      return;
    }
    const subscription = await subscribe(saved.key, saved.endpoint).catch(
      () => null,
    );
    if (account !== this.#account) return;
    // Then the switches must not say that something would arrive. What was
    // chosen stays, and coming back to the app tries again.
    this.#unreachable = !subscription;
    this.#show();
    if (!subscription) {
      this.#asked = -Infinity;
      return;
    }
    if (
      there?.rest === rest &&
      there.reminder === reminder &&
      subscription.endpoint === saved.endpoint
    )
      return;
    await this.#register(account, subscription, { rest, reminder });
  }

  #read(
    account: string,
    body: Record<string, unknown>,
    endpoint: string | null,
  ): Saved {
    const device = body.device as { rest: boolean; reminder: boolean } | null;
    return {
      account,
      key: typeof body.key === "string" ? body.key : null,
      rest: !!device?.rest,
      reminder: !!device?.reminder,
      reminders: body.reminders === true,
      reminderAt: typeof body.reminderAt === "number" ? body.reminderAt : null,
      endpoint,
    };
  }

  async #register(
    account: string,
    subscription: PushSubscription,
    choice: { rest: boolean; reminder: boolean; reminderAt?: number },
  ): Promise<void> {
    const { endpoint } = subscription;
    const answer = await this.#send(account, "PUT", "/api/push/device", {
      endpoint,
      p256dh: text(subscription.getKey("p256dh")),
      auth: text(subscription.getKey("auth")),
      ...choice,
    });
    if (answer.body?.error === "push_service_unknown")
      throw new AccountError(
        "push_service_unknown",
        "Formline can’t send notifications to this browser. Try Chrome, Edge, Firefox or Safari.",
      );
    if (answer.status !== 200 || !answer.body) throw errorFrom(answer);
    this.#unreachable = false;
    this.#save(this.#read(account, answer.body, endpoint));
  }

  /**
   * Changes what is on. Call it straight from a tap, because the system only
   * then lets the app ask. Rejects with an AccountError that can be shown.
   */
  async change(
    change: Partial<Pick<PushView, "rest" | "reminder" | "reminderAt">>,
  ): Promise<void> {
    // Before anything else that waits, or the tap no longer counts.
    if ((change.rest || change.reminder) && !allowed())
      await Notification.requestPermission();
    this.#show();
    const account = this.#account;
    const saved = this.#saved;
    if (account === null || !saved?.key) return;
    // From what was chosen. While nothing arrives, the switches show less.
    const { rest, reminder, reminderAt } = {
      rest: saved.rest,
      reminder: saved.reminder,
      reminderAt: this.view.reminderAt,
      ...change,
    };
    if (!rest && !reminder) {
      const answer = await this.#send(account, "DELETE", "/api/push/device");
      if (answer.status !== 200 || !answer.body) throw errorFrom(answer);
      this.#save(this.#read(account, answer.body, null));
      const registration = await navigator.serviceWorker.getRegistration();
      const current = await registration?.pushManager.getSubscription();
      await current?.unsubscribe().catch(() => {});
      return;
    }
    // They said no, or closed the question. The switch stays off. After a no
    // Settings says how to change it, and otherwise asking again is the way.
    if (!allowed()) {
      if (Notification.permission === "denied") return;
      throw new AccountError(
        "unanswered",
        "Notifications are still off. Turn this on again and choose Allow.",
      );
    }
    let subscription: PushSubscription;
    try {
      subscription = await subscribe(saved.key, saved.endpoint);
    } catch (error) {
      if (error instanceof OldWorker)
        throw new AccountError(
          "old_worker",
          "Close Formline completely, then open it again to turn this on.",
        );
      throw new AccountError(
        "unsubscribed",
        "Notifications couldn’t be turned on. Check your connection and try again.",
      );
    }
    await this.#register(account, subscription, {
      rest,
      reminder,
      // The first time, what is shown becomes what is saved.
      ...(reminder && { reminderAt }),
    });
  }

  /** Replaces what the server has still to send. False to try again later. */
  async put(kind: "rest" | "reminder", items: Item[]): Promise<boolean> {
    const account = this.#account;
    if (account === null) return true;
    const ask = () =>
      this.#send(account, "PUT", `/api/push/items/${kind}`, {
        now: new Date().toISOString(),
        items,
      });
    let { status, body } = await ask();
    if (status === 404 && body?.error === "not_subscribed") {
      if (!items.length) return true;
      // The server lost this browser. Sign it up again first.
      await this.refresh(true);
      ({ status, body } = await ask());
    }
    return status === 204;
  }

  #send(
    account: string,
    method: "GET" | "PUT" | "DELETE",
    path: string,
    body?: object,
  ): Promise<Answer> {
    return send(method, path, {
      account,
      body: body && JSON.stringify(body),
      // The phone is often locked right after a set is logged.
      keepalive: method !== "GET",
    });
  }
}

export const push = new PushClient();
