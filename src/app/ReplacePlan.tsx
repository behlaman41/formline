import type { State } from "../model";
import { Dialog } from "../ui/Dialog";
import { totalPasses } from "./data";

/**
 * The last question before another plan takes the place of the one in use,
 * whichever way it was made. Until it is answered nothing has changed.
 */
export function ReplacePlan({
  first,
  state,
  newer = false,
  keepsWeights = false,
  onReplace,
  onClose,
}: {
  first: string;
  state: State;
  /** It is not the plan that was there when the draft was started. */
  newer?: boolean;
  /** Nobody was asked where the weights of the new plan start. */
  keepsWeights?: boolean;
  onReplace: () => void;
  onClose: () => void;
}) {
  const { plan, blockComplete, pass, nextDayId } = state;
  const next = plan.days.find((day) => day.id === nextDayId)?.name;
  return (
    <Dialog
      title="Replace your plan?"
      detail={
        newer && (
          <p className="be-newer">
            Your plan has changed since you started this split. It is now
            <b>{plan.name}</b>
            {blockComplete
              ? "Block complete"
              : `Week ${pass} of ${totalPasses(state)} · next ${next}`}
          </p>
        )
      }
      body={`Your next workout will be ${first}. ${blockComplete ? "" : "This ends the current block. "}Past workouts stay in History.${keepsWeights ? " Weights carry on from them." : ""}`}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="ui-danger" onClick={onReplace}>
            Replace plan
          </button>
          <button type="button" className="ui-secondary" onClick={onClose}>
            Cancel
          </button>
        </>
      }
    />
  );
}
