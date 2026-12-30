import { useContext, useState } from "react";
import { useAccounts } from "../account/context";
import { Context } from "../app/context";
import { go, here } from "../app/route";
import type { State } from "../model";
import { MAX_DAYS } from "../setup/edit";
import { SplitGlyph, Way } from "../setup/parts";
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

/* The ways into the builder: the first setup screen, and Plan → New plan. */

/** The builder takes the place of Setup, so leaving it leads to Plan. */
const openBuilder = () => go("build", "", here().page === "new");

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
  /** A draft is still there. It goes when a start is chosen, not before. */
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
          {replaces && " Choosing one replaces your draft."}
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
          Choosing a number{copies && " or copying your plan"} replaces your
          draft.
        </p>
      )}
      <p className="ui-panel-text be-note">
        Tap lifts to fill each day. Your draft saves on this device as you go.
        Only Save plan makes it active.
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

function OverDialog({
  owner,
  shelf,
  onReplace,
  onClose,
}: {
  owner: string;
  shelf: Shelf;
  onReplace: () => void;
  onClose: () => void;
}) {
  const [stuck, setStuck] = useState(false);
  return (
    <Dialog
      title="Start over?"
      body={
        stuck
          ? "The draft couldn’t be removed from this device. Try again."
          : shelf.kind === "draft"
            ? `Your draft has lifts on ${progress(shelf.draft)}. Your plan and History stay as they are.`
            : "Your draft can’t be opened in this version of Formline. Your plan and History stay as they are."
      }
      onClose={onClose}
      actions={
        <>
          <button type="button" className="ui-danger" onClick={onReplace}>
            Replace draft
          </button>
          <button
            type="button"
            className="ui-danger be-discard"
            onClick={() => (clearDraft(owner) ? onClose() : setStuck(true))}
          >
            Discard draft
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

type Step = "count" | "over" | "doubt";

function useStart(state: State | null, onClose?: () => void) {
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
    (opened.step === "doubt") === (doubt !== null)
      ? opened.step
      : null;
  const open = (step: Step) =>
    owner !== null && setOpened({ step: doubt ? "doubt" : step, owner });
  const close = () => {
    setOpened(null);
    onClose?.();
  };
  return {
    shelf,
    step,
    ready: owner !== null,
    /** Nothing that is there is ever replaced without asking. */
    begin: () => open(shelf.kind === "empty" ? "count" : "over"),
    resume: () => {
      if (doubt) return open("doubt");
      onClose?.();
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
      ) : (
        <OverDialog
          owner={owner}
          shelf={shelf}
          onReplace={() => open("count")}
          onClose={close}
        />
      ),
  };
}

const resumeLabel = (shelf: Shelf & { kind: "draft" }) =>
  `Resume split · ${progress(shelf.draft)}`;

/** An answer to how to start, beside the way to a suggested plan. */
export function OwnWay() {
  const state = useContext(Context)?.state ?? null;
  const { shelf, ready, begin, resume, sheet } = useStart(state);
  return (
    <>
      {shelf.kind === "draft" ? (
        <div className="fs-way-more">
          <Way
            glyph={<SplitGlyph />}
            title={resumeLabel(shelf)}
            text="Your draft is saved on this device."
            onClick={resume}
          />
          <button type="button" className="ui-quiet" onClick={begin}>
            Start over
          </button>
        </div>
      ) : (
        <Way
          glyph={<SplitGlyph />}
          title="Build my own split"
          text="Choose your days and lifts yourself."
          disabled={!ready}
          onClick={begin}
        />
      )}
      {sheet}
    </>
  );
}

/** Below the goals of another plan, after New plan has offered it as well. */
export function BuildOwn() {
  const state = useContext(Context)?.state ?? null;
  const { shelf, ready, begin, resume, sheet } = useStart(state);
  return (
    <>
      {shelf.kind === "draft" ? (
        <>
          <button
            type="button"
            className="ui-secondary be-resume"
            onClick={resume}
          >
            {resumeLabel(shelf)}
          </button>
          <button type="button" className="ui-quiet" onClick={begin}>
            Start over
          </button>
        </>
      ) : (
        <button
          type="button"
          className="ui-quiet"
          disabled={!ready}
          onClick={begin}
        >
          Build my own
        </button>
      )}
      {sheet}
    </>
  );
}

/** Asked under Plan → New plan. Neither way changes anything yet. */
export function NewPlan({
  state,
  body,
  onClose,
}: {
  state: State;
  body: string;
  onClose: () => void;
}) {
  const { shelf, step, ready, begin, resume, sheet } = useStart(state, onClose);
  if (step) return sheet;
  return (
    <Dialog
      title="Build a new plan?"
      body={body}
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className="ui-primary"
            onClick={() => {
              onClose();
              go("new");
            }}
          >
            Build a new plan
          </button>
          <button
            type="button"
            className="ui-secondary"
            disabled={!ready}
            onClick={shelf.kind === "draft" ? resume : begin}
          >
            {shelf.kind === "draft" ? resumeLabel(shelf) : "Build my own"}
          </button>
          {shelf.kind === "draft" && (
            <button type="button" className="ui-quiet" onClick={begin}>
              Start over
            </button>
          )}
          <button type="button" className="ui-secondary" onClick={onClose}>
            Cancel
          </button>
        </>
      }
    />
  );
}
