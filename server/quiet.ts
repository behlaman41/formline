import type { IncomingMessage, Server, ServerResponse } from "node:http";

/*
 * After the hourly visit the server stops itself, so that a visit costs seconds
 * of machine time and not the minutes until Fly's proxy notices that nobody is
 * there. Fly leaves a machine alone that ends without an error, and starts it
 * at the next request. docs/NOTIFICATIONS.md has what this relies on.
 *
 * It only ever follows a visit that found the server otherwise unused. In every
 * other case the machine is left to Fly, as if this did not exist.
 */

/** The answer to the visit is out by then, and anyone who came along is seen. */
export const PAUSE_MS = 3_000;
/** Whoever was here this recently may be back in a moment. */
export const VISITOR_MS = 5 * 60_000;

const TICK = "/api/push/tick";

export interface QuietOptions {
  /** Whether a rest runs, something is sent or the database is checked. */
  busy: () => boolean;
  /** Ends the server in the ordinary way. */
  stop: () => void;
  now?: () => number;
}

export class Quiet {
  #busy: () => boolean;
  #stop: () => void;
  #now: () => number;
  #timer: NodeJS.Timeout | undefined;
  /** Requests under way, whoever they are from. */
  #open = 0;
  #visitor = -Infinity;

  constructor({ busy, stop, now = Date.now }: QuietOptions) {
    this.#busy = busy;
    this.#stop = stop;
    this.#now = now;
  }

  watch(server: Server): void {
    server.on("request", (request, response) => this.#see(request, response));
  }

  #see(request: IncomingMessage, response: ServerResponse): void {
    const path = request.url?.split("?")[0];
    // Fly's own check comes straight to the machine. One that came in through
    // the proxy is the app of someone, asking whether the site is there.
    if (path === "/healthz" && !request.headers["fly-client-ip"]) return;
    const visit = path === TICK;
    this.#open++;
    if (!visit) this.#someone();
    response.on("close", () => {
      this.#open--;
      // Without the token it was anybody.
      if (!visit || response.statusCode !== 200) return this.#someone();
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => this.#decide(), PAUSE_MS);
    });
  }

  #someone(): void {
    this.#visitor = this.#now();
    clearTimeout(this.#timer);
  }

  #decide(): void {
    if (this.#open || this.#now() - this.#visitor < VISITOR_MS) return;
    try {
      if (this.#busy()) return;
    } catch {
      // The database cannot be read. Nobody should lose the server over that.
      return;
    }
    this.#stop();
  }
}
