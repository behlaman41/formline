import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

// The same as starting node with --expose-gc, without everyone who starts the
// server having to know.
setFlagsFromString("--expose-gc");
const collect = runInNewContext("gc") as () => void;

/** Below this, waiting for V8 is cheaper. */
const LARGE = 1024 * 1024;

/**
 * Call it after handling `bytes` of training data. V8 lets about 64 MB of dead
 * buffers pile up before it looks, which is a quarter of this machine. It takes
 * a few milliseconds, as the heap itself is small.
 */
export function tidyUp(bytes: number): void {
  if (bytes >= LARGE) collect();
}
