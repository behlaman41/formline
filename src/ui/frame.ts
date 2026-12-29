/** Frames stop while a window is covered. What was tapped still happens. */
const STOPPED = 100;

/** Runs `work` once: when `plan` says so, or now if the result is called. */
function once(work: () => void, plan: (run: () => void) => void): () => void {
  let over = false;
  const run = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    work();
  };
  const timer = setTimeout(run, STOPPED);
  plan(run);
  return run;
}

/** At the start of the next frame, and drawn in that same one. */
export const atFrame = (work: () => void) =>
  once(work, (run) => requestAnimationFrame(run));

let paced = false;
/**
 * Whether `afterFrame` is drawing. What places or focuses something then, which
 * lays it out, does that with `atFrame`, before it is seen for the first time.
 */
export const inPace = () => paced;

/**
 * Right after the next frame is drawn, with all the time until the one after.
 *
 * A tap or an answer comes at any moment of a frame. Something large takes most
 * of one to build and lay out, so started right away it runs past the end, and
 * a frame is missed. Not for a change of screen, which comes with the tap.
 */
export const afterFrame = (work: () => void) =>
  once(
    () => {
      paced = true;
      try {
        work();
      } finally {
        paced = false;
      }
    },
    (run) =>
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
          port1.close();
          run();
        };
        port2.postMessage(0);
      }),
  );
