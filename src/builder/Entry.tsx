import { useCallback, useEffect, useRef, useState } from "react";
import { message, totalPasses } from "../app/data";
import { here, leave } from "../app/route";
import type { Plan, State } from "../model";
import { idbStore } from "../sync/store";
import { Dialog } from "../ui/Dialog";
import Builder from "./Builder";
import { finalPlan, saveProblem, settle, type Draft } from "./model";
import { refusalOf, useOwner, useShelf } from "./owner";
import {
  blockMark,
  checkDraft,
  finishDraft,
  isTaken,
  putDraft,
  retryDraft,
  sameSplit,
  shelfOf,
} from "./storage";
import "./entry.css";

/**
 * Makes a finished split the plan. It is `stored` once it is on the device, and
 * only if the log there is that of `owner`, is what this window shows, has no
 * workout in progress, and `same` still says yes at that very moment. Otherwise
 * nothing is written, and this says why:
 * - `newer`: another plan than this window had. `state` is that one from now on.
 * - `cleared`: there is no plan any more, and `state` is null from now on.
 * - `changed`: `same` said no.
 * - `workout`: one is in progress, which the app shows and explains by itself.
 * Rejects with words to show if it is someone else's log or could not be saved.
 */
export type Activate = (
  plan: Plan,
  reuseWeights: boolean,
  draft: { owner: string; same: () => boolean; stored: () => void },
) => Promise<"stored" | "newer" | "cleared" | "changed" | "workout">;

const UNSAVED = "Draft hasn’t saved. Keep this open and retry.";
const TAKEN =
  "Your account already has another draft, so this one is only in this window. Save it as your plan to keep it.";

interface Props {
  state: State | null;
  onActivate: Activate;
}

/** The builder, with the draft of whoever's log is on this device. */
export default function Entry({ state, onActivate }: Props) {
  const { owner, doubt } = useOwner();
  const shelf = useShelf(owner, state);
  const parent = state ? "plan" : "today";
  const gone = owner !== null && shelf.kind !== "draft";
  // It would show a split beside a plan that may be someone else's.
  const barred = state !== null && doubt !== null;
  useEffect(() => {
    // Back can land between drawing this and now. Leaving again would then
    // replace the screen it led to.
    const exit = () => here().page === "build" && leave(parent);
    // An address without a draft, or one that another window finished with. One
    // that came along with the log this very moment counts.
    if (!barred) {
      if (gone && shelfOf(owner).kind !== "draft") exit();
      return;
    }
    // They may have said this very moment, elsewhere, that the log is theirs.
    let current = true;
    const out = () => current && exit();
    void idbStore
      .link()
      .then((link) => owner !== null && refusalOf(owner, link) && out(), out);
    return () => {
      current = false;
    };
  }, [barred, gone, owner, parent]);
  if (owner === null || barred || shelf.kind !== "draft") return null;
  return (
    <Open
      key={owner}
      owner={owner}
      draft={shelf.draft}
      base={shelf.base}
      saved={shelf.saved}
      state={state}
      onActivate={onActivate}
    />
  );
}

function Open({
  owner,
  draft,
  base,
  saved,
  state,
  onActivate,
}: Props & {
  owner: string;
  draft: Draft;
  base: string | null;
  saved: boolean;
}) {
  /** The split that the question is about, as it was then. */
  const [asking, setAsking] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const running = useRef(false);
  const [failed, setFailed] = useState<{
    text: string;
    again: () => void;
  } | null>(null);

  useEffect(() => {
    if (saved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [saved]);

  const update = (next: Draft) => {
    const shelf = shelfOf(owner);
    // A late scroll must not bring back a draft that has become the plan.
    if (running.current || shelf.kind !== "draft" || next === shelf.draft)
      return;
    putDraft(owner, settle(shelf.draft, next), shelf.base);
    setFailed(null);
  };

  /** An answer was about another split than there is now. Nothing is saved. */
  const recheck = useCallback(
    (now: Draft) => {
      setAsking(null);
      setFailed({
        text: `Your split changed in another window. ${saveProblem(now) ?? "Check it, then save again."}`,
        again: () => {
          setFailed(null);
          const shelf = checkDraft(owner);
          if (shelf.kind === "draft" && shelf.draft.view !== "week")
            putDraft(owner, { ...shelf.draft, view: "week" }, shelf.base);
        },
      });
    },
    [owner],
  );
  useEffect(() => {
    if (asking && !sameSplit(asking, draft)) recheck(draft);
  }, [asking, draft, recheck]);

  /** `reviewed` had no problem when it was said to be saved. */
  const activate = async (reviewed: Draft) => {
    if (running.current) return;
    running.current = true;
    setAsking(null);
    setFailed(null);
    setSaving(true);
    // Another window can have stored a change that this one has yet to hear of.
    const now = () => {
      const shelf = checkDraft(owner);
      return shelf.kind === "draft" ? shelf.draft : null;
    };
    const same = () => {
      const current = now();
      return current !== null && sameSplit(reviewed, current);
    };
    const again = () => void latest.current(reviewed);
    try {
      const result = same()
        ? await onActivate(finalPlan(reviewed), reviewed.reuseWeights, {
            owner,
            same,
            stored: () => finishDraft(owner, reviewed),
          })
        : "changed";
      const current = now();
      // The newer plan has to be seen before it is replaced.
      if (result === "newer") setAsking(reviewed);
      else if (result === "cleared")
        setFailed({
          text: "Your plan was cleared in another window. Save again to start this split.",
          again,
        });
      // Without a draft this screen closes by itself.
      else if (result === "changed" && current) recheck(current);
    } catch (error) {
      setFailed({ text: message(error), again });
    } finally {
      running.current = false;
      setSaving(false);
    }
  };
  /** A retry can come after renders that changed what saving means. */
  const latest = useRef(activate);
  latest.current = activate;

  const save = () => {
    if (running.current) return;
    const problem = saveProblem(draft);
    if (problem) setFailed({ text: problem, again: () => setFailed(null) });
    else if (state) setAsking(draft);
    else void activate(draft);
  };

  return (
    <>
      <Builder
        draft={draft}
        update={update}
        state={state}
        onExit={() => leave(state ? "plan" : "today")}
        onSave={save}
        saved={saved}
        error={
          failed?.text ?? (saved ? undefined : isTaken(owner) ? TAKEN : UNSAVED)
        }
        retry={() => (failed ? failed.again() : void retryDraft(owner))}
        saving={saving}
      />
      {asking && state && (
        <Replace
          first={finalPlan(asking).days[0].name}
          state={state}
          newer={base !== blockMark(state)}
          onReplace={() => void activate(asking)}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}

function Replace({
  first,
  state,
  newer,
  onReplace,
  onClose,
}: {
  first: string;
  state: State;
  /** It is not the plan that was there when the draft was started. */
  newer: boolean;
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
      body={`Your next workout will be ${first}. ${blockComplete ? "" : "This ends the current block. "}Past workouts stay in History.`}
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
