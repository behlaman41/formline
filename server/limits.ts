import { ApiError } from "./http.ts";

const MINUTE = 60_000;

/** At most `max` hits per key in a window that starts at the first hit. */
const RULES = {
  /** Every request that starts or finishes a passkey ceremony, per address. */
  ceremony: { max: 120, windowMs: 10 * MINUTE },
  /** Wrong, used or expired invite and recovery codes, per address. */
  badCode: { max: 10, windowMs: 15 * MINUTE },
  /** Ceremonies started with the same code. */
  code: { max: 20, windowMs: 15 * MINUTE },
  /** Rejected passkeys, per address and per account. */
  badPasskeyByAddress: { max: 20, windowMs: 15 * MINUTE },
  badPasskeyByAccount: { max: 10, windowMs: 15 * MINUTE },
  /** Recovery links made for the same account. */
  recovery: { max: 10, windowMs: 60 * MINUTE },
  /**
   * Uploads per account. docs/ACCOUNTS.md asks each device to leave two
   * minutes between uploads, so two devices in use at once stay below this.
   */
  sync: { max: 60, windowMs: 60 * MINUTE },
} as const;

export type Rule = keyof typeof RULES;

const MAX_KEYS = 20_000;

/**
 * Counts in memory. There is only one machine, and losing the counts when it
 * restarts is acceptable because codes and tokens are far too long to guess.
 */
export class Limits {
  #windows = new Map<string, { count: number; endsAt: number }>();
  #now: () => number;

  constructor(now: () => number) {
    this.#now = now;
  }

  #current(id: string) {
    const window = this.#windows.get(id);
    return window && window.endsAt > this.#now() ? window : undefined;
  }

  /** Throws a 429 if the limit has been reached. Does not count anything. */
  check(rule: Rule, key: string): void {
    const window = this.#current(`${rule} ${key}`);
    if (window && window.count >= RULES[rule].max)
      throw new ApiError(429, "rate_limited", {
        headers: {
          "Retry-After": String(
            Math.ceil((window.endsAt - this.#now()) / 1000),
          ),
        },
      });
  }

  count(rule: Rule, key: string): void {
    const id = `${rule} ${key}`;
    const window = this.#current(id);
    if (window) {
      window.count++;
      return;
    }
    if (this.#windows.size >= MAX_KEYS) this.#makeRoom();
    this.#windows.delete(id);
    this.#windows.set(id, {
      count: 1,
      endsAt: this.#now() + RULES[rule].windowMs,
    });
  }

  /** Counts this use, or throws a 429 if there are none left. */
  use(rule: Rule, key: string): void {
    this.check(rule, key);
    this.count(rule, key);
  }

  #makeRoom(): void {
    const now = this.#now();
    for (const [id, { endsAt }] of this.#windows)
      if (endsAt <= now) this.#windows.delete(id);
    // Still full means an attack from many addresses. Forget the oldest.
    for (const id of this.#windows.keys()) {
      if (this.#windows.size < MAX_KEYS) break;
      this.#windows.delete(id);
    }
  }
}

/**
 * Lets at most `max` tasks run at once. A few more may wait for a moment, and
 * the rest are asked to come back, so memory stays bounded.
 */
export class Gate {
  #free: number;
  #waiting: (() => void)[] = [];
  #maxWaiting: number;
  #waitMs: number;

  constructor(max: number, { maxWaiting = 20, waitMs = 5_000 } = {}) {
    this.#free = max;
    this.#maxWaiting = maxWaiting;
    this.#waitMs = waitMs;
  }

  /** Resolves with a function to call once when done, or throws a 503. */
  async enter(): Promise<() => void> {
    if (this.#free > 0) this.#free--;
    else await this.#wait();
    return () => {
      // The place goes straight to whoever is next.
      const next = this.#waiting.shift();
      if (next) next();
      else this.#free++;
    };
  }

  #wait(): Promise<void> {
    const busy = new ApiError(503, "busy", { headers: { "Retry-After": "5" } });
    if (this.#waiting.length >= this.#maxWaiting) return Promise.reject(busy);
    return new Promise((resolve, reject) => {
      const enter = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.#waiting.splice(this.#waiting.indexOf(enter), 1);
        reject(busy);
      }, this.#waitMs);
      this.#waiting.push(enter);
    });
  }
}
