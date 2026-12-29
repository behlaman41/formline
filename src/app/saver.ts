import type { State } from "../model";

export type SaveStatus =
  { kind: "saved" } | { kind: "saving" } | { kind: "failed"; error: unknown };

/**
 * One write at a time, always ending on the newest state. Changes made during a
 * write wait for it, and only the newest waits because each is a full snapshot.
 */
export function createSaver(
  write: (state: State, replace: boolean) => Promise<void>,
  report: (status: SaveStatus) => void,
) {
  let waiting: { state: State; replace: boolean } | null = null;
  let running = false;
  /** The write under way, or the last one. */
  let writing = Promise.resolve();
  /** Goes up when what is held must not be written any more. */
  let dropped = 0;

  function drain() {
    if (!running && waiting) writing = run();
    return writing;
  }

  async function run() {
    running = true;
    report({ kind: "saving" });
    let failure: { error: unknown } | null = null;
    while (waiting && !failure) {
      const job: { state: State; replace: boolean } = waiting;
      waiting = null;
      const at = dropped;
      try {
        await write(job.state, job.replace);
      } catch (error) {
        if (at !== dropped) continue;
        // Hold on to the newest state, and to any permission to replace.
        const newer = waiting as typeof job | null;
        waiting = newer
          ? { state: newer.state, replace: newer.replace || job.replace }
          : job;
        if (!newer) failure = { error };
      }
    }
    running = false;
    report(failure ? { kind: "failed", ...failure } : { kind: "saved" });
  }

  return {
    /**
     * Resolves when this state, or a newer one, is stored or has failed.
     * `replace` allows stored data that cannot be read to be overwritten.
     */
    save(state: State, replace = false) {
      waiting = { state, replace: replace || (waiting?.replace ?? false) };
      return drain();
    },
    retry: drain,
    /** Lets go of what is not stored. It belongs to a log that left. */
    drop() {
      waiting = null;
      dropped++;
    },
    /** Everything is stored: nothing is being written, waits or failed. */
    idle: () => !running && !waiting,
  };
}
