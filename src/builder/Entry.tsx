import { useEffect, useRef, useState } from "react";
import { message, totalPasses } from "../app/data";
import { leave } from "../app/route";
import type { Plan, State } from "../model";
import { idbStore } from "../sync/store";
import { Dialog } from "../ui/Dialog";
import Builder from "./Builder";
import { finalPlan, saveProblem, settle, type Draft } from "./model";
import { refusalOf, useOwner, useShelf } from "./owner";
import {
  blockMark,
  clearDraft,
  putDraft,
  retryDraft,
  shelfOf,
} from "./storage";
import "./entry.css";

/**
 * Makes a finished split the plan. Resolves once it is stored on the device,
 * after calling `stored`. Resolves to false, with nothing changed, if the log
 * was newer than what this window had: `state` is that newer one from then on.
 * Rejects with words to show when it could not be saved, or when the log here
 * is not known to be that of `owner` at that very moment.
 */
export type Activate = (
  plan: Plan,
  reuseWeights: boolean,
  draft: { owner: string; stored: () => void },
) => Promise<boolean>;

const UNSAVED = "Draft hasn’t saved. Keep this open and retry.";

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
    // An address without a draft, or one that another window finished with. One
    // that came along with the log this very moment counts.
    if (!barred) {
      if (gone && shelfOf(owner).kind !== "draft") leave(parent);
      return;
    }
    // They may have said this very moment, elsewhere, that the log is theirs.
    let current = true;
    const out = () => current && leave(parent);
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
  const [asking, setAsking] = useState(false);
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

  const activate = async () => {
    if (running.current) return;
    running.current = true;
    setAsking(false);
    setFailed(null);
    setSaving(true);
    try {
      const done = await onActivate(finalPlan(draft), draft.reuseWeights, {
        owner,
        stored: () => clearDraft(owner),
      });
      // The newer plan has to be seen before it is replaced.
      if (!done) setAsking(true);
    } catch (error) {
      setFailed({ text: message(error), again: () => void activate() });
    } finally {
      running.current = false;
      setSaving(false);
    }
  };

  const save = () => {
    if (running.current) return;
    const problem = saveProblem(draft);
    if (problem) setFailed({ text: problem, again: () => setFailed(null) });
    else if (state) setAsking(true);
    else void activate();
  };

  return (
    <>
      <Builder
        draft={draft}
        update={update}
        state={state}
        onExit={() => leave(state ? "plan" : "today")}
        onSave={save}
        error={failed?.text ?? (saved ? undefined : UNSAVED)}
        retry={() => (failed ? failed.again() : void retryDraft(owner))}
        saving={saving}
      />
      {asking && state && (
        <Replace
          first={finalPlan(draft).days[0].name}
          state={state}
          newer={base !== blockMark(state)}
          onReplace={() => void activate()}
          onClose={() => setAsking(false)}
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
