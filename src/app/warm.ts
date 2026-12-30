import type { ComponentType } from "react";
import type { Session, State } from "../model";

/** Keep compound names such as "Lower + arms" together instead of dangling "+". */
export function summaryTitle(name: string, skipped = false): string {
  return `${name.replace(/ ([+&/]) /g, "\u00A0$1\u00A0")} ${skipped ? "skipped" : "finished"}`;
}

type Rehearsal = ComponentType<{ state: State; onDone: () => void }>;

/**
 * The first time the summary is drawn costs more than any time after that: its
 * code, its styles and every size of its type are prepared then. So
 * it is drawn once, unseen, while the sheet before it is read, instead of
 * between the tap and the summary. Once a launch is enough. Nothing is stored,
 * and without it the summary is only slower. Returns how to call it off.
 */
let warm = false;
export function warmSummary(
  state: State,
  session: Session,
  show: (part: Rehearsal, finished: State) => void,
) {
  if (warm) return;
  let off = false;
  // After the sheet has come in, so it takes no frame from that.
  const timer = setTimeout(
    () =>
      void Promise.all([import("./SessionLog"), import("../session")]).then(
        ([{ Rehearsal }, { finish }]) => {
          if (off) return;
          warm = true;
          show(Rehearsal, finish({ ...state, active: session }, Date.now()));
        },
        () => {},
      ),
    400,
  );
  return () => {
    off = true;
    clearTimeout(timer);
  };
}
