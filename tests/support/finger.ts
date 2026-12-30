import type { CDPSession, Page } from "@playwright/test";

export type Spot = readonly [x: number, y: number];

/**
 * One finger on the glass. In Chrome the browser itself gets the touches, so it
 * scrolls, cancels and makes taps of them as it does on a phone. Playwright has
 * no way to move a finger in WebKit, so there the page gets the events that
 * Safari would send. They reach whatever is under the finger, but the browser
 * does not scroll by them.
 */
export class Finger {
  #cdp: CDPSession | null = null;
  #at: Spot = [0, 0];

  /** `made` sends the page made events in Chrome as well, which holds back the
      first few pixels of a real finger. */
  constructor(
    readonly page: Page,
    private readonly made = false,
  ) {}

  get real() {
    if (this.made) return false;
    return this.page.context().browser()!.browserType().name() === "chromium";
  }

  async #send(
    type: "Start" | "Move" | "End" | "Cancel",
    others: Spot[] = [],
    timestamp?: number,
  ) {
    const [x, y] = this.#at;
    if (this.real) {
      this.#cdp ??= await this.page.context().newCDPSession(this.page);
      const lifted = type === "End" || type === "Cancel";
      await this.#cdp.send("Input.dispatchTouchEvent", {
        type: `touch${type}`,
        touchPoints: lifted
          ? []
          : [this.#at, ...others].map(([x, y], id) => ({ x, y, id })),
        timestamp,
      });
      return;
    }
    await this.page.evaluate(sendTouch, {
      type: `touch${type.toLowerCase()}`,
      spots: [[x, y], ...others],
    });
  }

  async down(at: Spot) {
    this.#at = at;
    await this.#send("Start");
  }
  /** There in a straight line, as many steps as it takes frames. */
  async move(to: Spot, ms = 160) {
    const [x, y] = this.#at;
    const steps = Math.max(1, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) {
      const part = i / steps;
      this.#at = [x + (to[0] - x) * part, y + (to[1] - y) * part];
      await this.#send("Move");
      if (steps > 1 || ms) await this.page.waitForTimeout(ms / steps);
    }
  }
  /**
   * Down, there and up in one go. A busy machine can take longer to send it than
   * a finger takes, so the browser is told when each part was made.
   */
  async flick(from: Spot, to: Spot, ms = 96) {
    const steps = Math.round(ms / 16);
    const spots = Array.from({ length: steps + 1 }, (_, i): Spot => [
      from[0] + ((to[0] - from[0]) * i) / steps,
      from[1] + ((to[1] - from[1]) * i) / steps,
    ]);
    if (!this.real) {
      await this.page.evaluate(
        `(async () => { const send = ${sendTouch}; const spots = ${JSON.stringify(spots)};
          send({ type: "touchstart", spots: [spots[0]] });
          for (const spot of spots.slice(1)) {
            await new Promise((done) => setTimeout(done, 12));
            send({ type: "touchmove", spots: [spot] });
          }
          send({ type: "touchend", spots: [spots.at(-1)] }); })()`,
      );
      return;
    }
    const start = Date.now() / 1000;
    for (const [i, spot] of spots.entries()) {
      this.#at = spot;
      await this.#send(i ? "Move" : "Start", [], start + i * 0.016);
      await this.page.waitForTimeout(8);
    }
    await this.#send("End", [], start + steps * 0.016 + 0.004);
  }
  async second(at: Spot) {
    await this.#send("Start", [at]);
  }
  /** Held still first, unless it is a flick. */
  async up({ still = false } = {}) {
    if (still) await this.page.waitForTimeout(140);
    await this.#send("End");
  }
  async cancel() {
    await this.#send("Cancel");
  }
}

/** Runs in the page. */
function sendTouch({
  type,
  spots,
}: {
  type: string;
  spots: (readonly [number, number])[];
}) {
  const page = window as Window & { fingerOn?: Element | null };
  if (type === "touchstart" && spots.length === 1)
    page.fingerOn = document.elementFromPoint(...spots[0]);
  const target = page.fingerOn;
  if (!target) return;
  const touches = spots.map(([clientX, clientY], identifier) => ({
    identifier,
    target,
    clientX,
    clientY,
  }));
  const gone = type === "touchend" || type === "touchcancel";
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, {
    touches: gone ? [] : touches,
    targetTouches: gone ? [] : touches,
    changedTouches: touches,
  });
  target.dispatchEvent(event);
}
