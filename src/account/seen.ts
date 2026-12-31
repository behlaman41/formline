import { heldSave } from "../storage";
import type { Shown } from "../sync/engine";
import type { Accounts } from "./client";

/** What a question shows of this device. */
export interface Seen extends Shown {
  /**
   * False as soon as this window has learnt of any change since. An answer then
   * does nothing, not even a download, and the question is asked again. What
   * only another window knows is caught where the answer is written.
   */
  fresh: () => boolean;
}

export async function look({ engine }: Accounts): Promise<Seen> {
  const save = heldSave();
  const shown = await engine.shown();
  return { ...shown, fresh: () => heldSave() === save && engine.still(shown) };
}

/** How long the account keeps a log that was replaced. See docs/ACCOUNTS.md. */
export const EARLIER =
  "Earlier copies for up to 30 days, or less if logs are long or replaced often";
