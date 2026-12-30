import { ChevronRight } from "lucide-react";
import { useContext, useId, useState } from "react";
import { useAccounts } from "../account/context";
import { Context } from "../app/context";
import { go, here, leave } from "../app/route";
import type { State } from "../model";
import { MAX_DAYS } from "../setup/edit";
import { SplitGlyph, Way } from "../setup/parts";
import { plural } from "../planning/dose";
import { MIN_DAYS } from "../setup/schedule";
import { Dialog } from "../ui/Dialog";
import { Sheet } from "../ui/Sheet";
import { createDraft, type Draft } from "./model";
import { progress, useOwner, useShelf, type Doubt } from "./owner";
import {
  copyPlan,
  copyProblem,
  templateDays,
  templateDraft,
  templates,
} from "./starts";
import { blockMark, clearDraft, putDraft, type Shelf } from "./storage";
import "./entry.css";

/* The way into the builder, from the first question of Setup. */

/** On top of where it was asked for, so leaving it leads back there. */
const openBuilder = () => go("build");

const counts = Array.from(
  { length: MAX_DAYS - MIN_DAYS + 1 },
  (_, i) => MIN_DAYS + i,
);

function StartSheet({
  owner,
  state,
  replaces,
  onClose,
}: {
  owner: string;
  state: State | null;
  /** One that cannot be opened goes when a start is chosen, not before. */
  replaces: boolean;
  onClose: () => void;
}) {
  const [view, setView] = useState<"count" | "templates">("count");
  const start = (draft: Draft) => {
    putDraft(owner, draft, blockMark(state));
    onClose();
    openBuilder();
  };
  if (view === "templates")
    return (
      <Sheet
        title="Use a template"
        view="templates"
        onBack={() => setView("count")}
        onClose={onClose}
      >
        <p className="ui-panel-text be-note">
          It names the days. You pick the lifts.
          {replaces && " Choosing one replaces your old draft."}
        </p>
        <div className="be-templates">
          {templates.map((template) => (
            <button
              type="button"
              key={template.name}
              onClick={() => start(templateDraft(template, state))}
            >
              <span className="ui-row-text">
                <b>
                  {template.name}&nbsp;· {template.days.length}&nbsp;days
                </b>{" "}
                <small>{templateDays(template).join(", ")}</small>
              </span>
            </button>
          ))}
        </div>
      </Sheet>
    );
  // The plan belongs to a workout until that is finished.
  const live = state && !state.active ? state : null;
  const problem = live && copyProblem(live.plan);
  const copies = live !== null && problem === null;
  return (
    <Sheet title="How many days?" view="count" onClose={onClose}>
      <div className="be-counts" role="group" aria-label="Days per week">
        {counts.map((n) => (
          <button
            type="button"
            key={n}
            aria-label={`${n} days`}
            onClick={() => start(createDraft(n, state))}
          >
            {n}
          </button>
        ))}
      </div>
      {replaces && (
        <p className="ui-panel-text be-note">
          Choosing a number{copies && " or copying your plan"} replaces your old
          draft.
        </p>
      )}
      <p className="ui-panel-text be-note">
        Tap lifts to fill each day. Your draft saves on this device as you go.{" "}
        {state
          ? "Your current plan stays until you save this one."
          : "Only Save plan makes it active."}
      </p>
      <div className="be-shortcuts">
        <button
          type="button"
          className="ui-secondary"
          onClick={() => setView("templates")}
        >
          Use a template
        </button>
        {copies && (
          <button
            type="button"
            className="ui-secondary"
            onClick={() => start(copyPlan(live))}
          >
            Copy current plan
          </button>
        )}
      </div>
      {problem && (
        <p className="ui-panel-text be-note">
          Your current plan can’t be copied yet. {problem} Change that in Edit
          plan first.
        </p>
      )}
    </Sheet>
  );
}

/** The last question before a split in progress is gone for good. */
export function DeleteDraft({
  draft,
  state,
  owner,
  onClose,
}: {
  draft: Draft;
  state: State | null;
  owner: string;
  onClose: () => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <Dialog
      title="Delete this draft?"
      body={
        failed
          ? "It couldn’t be deleted. Try again."
          : `${lossIn(draft)} Once deleted, it can’t be brought back.${state ? " Your plan and History stay." : ""}`
      }
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className="ui-danger"
            onClick={() => (clearDraft(owner) ? onClose() : setFailed(true))}
          >
            Delete draft
          </button>
          <button type="button" className="ui-secondary" onClick={onClose}>
            Keep draft
          </button>
        </>
      }
    />
  );
}

const lossIn = ({ plan }: Draft) => {
  const lifts = plan.days.flatMap((day) => day.slots).length;
  return `A split of ${plan.days.length} days with ${lifts ? plural(lifts, "lift") : "no lifts yet"}.`;
};

/** What is there was made by another version, so nobody can say what is in it. */
function OldDraft({
  state,
  onReplace,
  onClose,
}: {
  state: State | null;
  onReplace: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      title="Replace your old draft?"
      body={`There is a split here that can’t be opened in this version of Formline. A new one replaces it.${state ? " Your plan and History stay." : ""}`}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="ui-danger" onClick={onReplace}>
            Replace draft
          </button>
          <button type="button" className="ui-secondary" onClick={onClose}>
            Keep draft
          </button>
        </>
      }
    />
  );
}

/**
 * Before a split takes anything from a log that may be someone else's. A sheet,
 * because a dialog keeps the height of the one it follows, and text that grows
 * after that leaves no room for the reason and cuts the last answer.
 */
function DoubtSheet({ doubt, onClose }: { doubt: Doubt; onClose: () => void }) {
  const { view, decide } = useAccounts();
  // Without a connection the question has yet to come.
  const asked = view.sync.link.paused?.kind === "claim";
  return (
    <Sheet
      title="Whose training is this?"
      onClose={onClose}
      footer={
        <>
          {asked && (
            <button
              type="button"
              className="ui-primary"
              onClick={() => {
                onClose();
                // Questions about the account wait while a plan is being made.
                if (here().page !== "plan") leave("plan");
                decide();
              }}
            >
              Answer now
            </button>
          )}
          <button type="button" className="ui-secondary" onClick={onClose}>
            {asked ? "Cancel" : "OK"}
          </button>
        </>
      }
    >
      <p className="ui-panel-text">
        {doubt === "account"
          ? "The training here belongs to another account. Close Formline’s other windows to open your own, then build your split."
          : `This device had training on it before you signed in. ${asked ? "Say whether it’s yours" : "Connect to the internet and say whether it’s yours"} before you build a split.`}
      </p>
    </Sheet>
  );
}

type Step = "count" | "over" | "delete" | "doubt";

function useStart(state: State | null) {
  const found = useOwner();
  const { owner } = found;
  // Without a log there is nothing to take. Saving checks whose place it is.
  const doubt = state && found.doubt;
  const shelf = useShelf(owner, state);
  const [opened, setOpened] = useState<{ step: Step; owner: string } | null>(
    null,
  );
  // What was opened for one person closes when the device goes to another.
  const step =
    opened &&
    opened.owner === owner &&
    (opened.step === "delete" || (opened.step === "doubt") === (doubt !== null))
      ? opened.step
      : null;
  const open = (step: Step) =>
    owner !== null &&
    // Deleting takes nothing from the log, whoever it belongs to.
    setOpened({ step: doubt && step !== "delete" ? "doubt" : step, owner });
  const close = () => setOpened(null);
  return {
    shelf,
    ready: owner !== null,
    /** Nothing that is there is ever replaced without asking. */
    begin: () => open(shelf.kind === "empty" ? "count" : "over"),
    remove: () => open("delete"),
    resume: () => {
      if (doubt) return open("doubt");
      openBuilder();
    },
    sheet:
      owner === null || step === null ? null : step === "doubt" ? (
        <DoubtSheet doubt={doubt!} onClose={close} />
      ) : step === "count" ? (
        <StartSheet
          owner={owner}
          state={state}
          replaces={shelf.kind !== "empty"}
          onClose={close}
        />
      ) : step === "over" ? (
        <OldDraft
          state={state}
          onReplace={() => open("count")}
          onClose={close}
        />
      ) : shelf.kind === "draft" ? (
        <DeleteDraft
          draft={shelf.draft}
          state={state}
          owner={owner}
          onClose={close}
        />
      ) : null,
  };
}

const resumeLabel = (shelf: Shelf & { kind: "draft" }) =>
  `Resume split · ${progress(shelf.draft)}`;

const UNFINISHED = "Your unfinished draft, saved on this device.";

/** An answer to how to start, beside the way to a suggested plan. */
export function OwnWay() {
  const state = useContext(Context)?.state ?? null;
  const { shelf, ready, begin, remove, resume, sheet } = useStart(state);
  return (
    <>
      {shelf.kind === "draft" ? (
        <div className="fs-way-more">
          <Way
            glyph={<SplitGlyph />}
            title={resumeLabel(shelf)}
            text={UNFINISHED}
            onClick={resume}
          />
          <button type="button" className="ui-quiet" onClick={remove}>
            Delete draft
          </button>
        </div>
      ) : (
        <Way
          glyph={<SplitGlyph />}
          title="Build my own split"
          text="From scratch: your days, your lifts."
          disabled={!ready}
          onClick={begin}
        />
      )}
      {sheet}
    </>
  );
}

/** On Plan: a split that is not the plan yet, and the way back to it. */
export function WaitingDraft() {
  const state = useContext(Context)?.state ?? null;
  const { shelf, resume, sheet } = useStart(state);
  const id = useId();
  return (
    <>
      {shelf.kind === "draft" && (
        <button
          type="button"
          className="be-waiting"
          aria-labelledby={`${id}title`}
          aria-describedby={`${id}text`}
          disabled={!!state?.active}
          onClick={resume}
        >
          <span className="ui-row-text">
            <b id={`${id}title`}>{resumeLabel(shelf)}</b>{" "}
            <small id={`${id}text`}>{UNFINISHED}</small>
          </span>
          <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
        </button>
      )}
      {sheet}
    </>
  );
}
