import type { Session } from "../model";
import type { Link } from "../sync/link";
import { type Item, restItem } from "./words";

/**
 * Whether what is in the log may go to the account that is signed in. It may
 * be nobody's yet, or wait for an answer about which log to keep.
 */
export const isOwnLog = ({ signedIn, accountId, unclaimed, paused }: Link) =>
  signedIn !== null && accountId === signedIn.id && !unclaimed && !paused;

/** Sends the whole list. False if it has to be tried again. */
export type SendItems = (items: Item[]) => Promise<boolean>;

/**
 * Keeps one list on the server the same as the one wanted here. One request at
 * a time, so an earlier list can never arrive after a later one.
 */
export class Outbox {
  #send: SendItems;
  /** As JSON. Null if it is not known what the server has. */
  #there: string | null;
  #wanted: Item[] | null = null;
  #busy = false;

  constructor(send: SendItems, there: Item[] | null) {
    this.#send = send;
    this.#there = there && JSON.stringify(there);
  }

  want(items: Item[]): void {
    this.#wanted = items;
    void this.#run();
  }

  /** The server has nothing any more, because it was delivered. */
  delivered(): void {
    this.#wanted = [];
    if (!this.#busy) this.#there = "[]";
  }

  /** After a failure nothing is tried until this, or until the list changes. */
  again(): void {
    void this.#run();
  }

  async #run(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      while (this.#wanted) {
        const items = this.#wanted;
        const text = JSON.stringify(items);
        if (text === this.#there) return;
        // If no answer comes, it may or may not have arrived.
        this.#there = null;
        if (await this.#send(items)) this.#there = text;
        else if (this.#wanted === items) return;
      }
    } finally {
      this.#busy = false;
    }
  }
}

/** On screen this close to the end, they see it end. */
export const WATCHING = 8_000;
/** Nobody rests this long. The server takes 15 minutes, by its own clock. */
const TOO_LONG = 14 * 60_000;

/**
 * Has the server end the rest while the app cannot. A phone that locks stops
 * the app without warning, so the server is told as soon as a rest starts, and
 * told to forget it when the app is on screen as it ends.
 */
export class RestWatch {
  #outbox: Outbox;
  #visible: () => boolean;
  #session: Session | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(send: SendItems, visible: () => boolean) {
    // Not known: the page may have been loaded again while a rest was running.
    this.#outbox = new Outbox(send, null);
    this.#visible = visible;
  }

  /** The workout after each change, or null without one. */
  update(session: Session | null): void {
    this.#session = session;
    this.look();
  }

  /** Call it too when the app comes into view, leaves it or is online again. */
  look(): void {
    clearTimeout(this.#timer);
    const session = this.#session;
    const item = session && restItem(session);
    if (!item) return this.#outbox.want([]);
    const left = session.restUntil! - Date.now();
    if (left <= 0) return this.#outbox.delivered();
    const visible = this.#visible();
    if (left > TOO_LONG || (visible && left <= WATCHING))
      return this.#outbox.want([]);
    this.#outbox.want([item]);
    if (visible)
      this.#timer = setTimeout(() => this.look(), left - WATCHING + 1);
  }

  stop(): void {
    clearTimeout(this.#timer);
  }
}
