import { ChevronRight } from "lucide-react";
import { useContext, useId, useState } from "react";
import { useAccounts } from "../account/context";
import { Context } from "../app/context";
import { go, here, leave } from "../app/route";
import type { Plan, State } from "../model";
import { MAX_DAYS } from "../setup/edit";
import { plural } from "../planning/dose";
import { MIN_DAYS } from "../setup/schedule";
import { Dialog } from "../ui/Dialog";
import { Sheet } from "../ui/Sheet";
import { createDraft, type Draft } from "./model";
import { progress, useOwner, useShelf, type Doubt } from "./owner";
import {
  copyOf,
  copyPlan,
  copyProblem,
  countChanges,
  countText,
  lossOf,
  templateDays,
  templateDraft,
  templates,
  type CountChange,
  type Template,
} from "./starts";
import {
  blockMark,
  checkDraft,
  clearDraft,
  putDraft,
  replaceDraft,
  shelfOf,
  type Shelf,
} from "./storage";
import "./entry.css";

/* The ways into the builder, from the first question of Setup and its review. */

/** On top of where it was asked for, so leaving it leads back there. */
const openBuilder = () => go("build");

const counts = Array.from(
  { length: MAX_DAYS - MIN_DAYS + 1 },
  (_, i) => MIN_DAYS + i,
);

/** What the sheet shows: a number of days, the templates, or one of them. */
type View = "count" | "templates" | Template;

function StartSheet({
  view,
  state,
  onView,
  onStart,
  onFill,
  onClose,
}: {
  view: View;
  state: State | null;
  onView: (view: View) => void;
  onStart: (draft: Draft) => void;
  onFill?: (template: Template) => void;
  onClose: () => void;
}) {
  if (view === "templates")
    return (
      <Sheet title="Choose a template" view="templates" onClose={onClose}>
        <p className="ui-panel-text be-note">
          Choose a layout, then pick exercises yourself or let Formline fill it.
        </p>
        <div className="be-templates">
          {templates.map((template) => (
            <button
              type="button"
              key={template.name}
              onClick={() => onView(template)}
            >
              <span className="ui-row-text">
                <b>
                  {template.name}&nbsp;· {template.days.length}&nbsp;days
                </b>{" "}
                <small>{templateDays(template).join(", ")}</small>
              </span>
              <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
            </button>
          ))}
        </div>
      </Sheet>
    );
  if (view !== "count")
    return (
      <Sheet
        title={`${view.name} · ${view.days.length} days`}
        view="template"
        onBack={() => onView("templates")}
        onClose={onClose}
      >
        <p className="ui-panel-text be-note">
          {templateDays(view).join(" · ")}
        </p>
        <div className="be-shortcuts be-fills">
          <button
            type="button"
            className="ui-primary"
            onClick={() => onStart(templateDraft(view, state))}
          >
            Pick exercises myself
          </button>
          {onFill && (
            <button
              type="button"
              className="ui-secondary"
              onClick={() => {
                onClose();
                onFill(view);
              }}
            >
              Fill around my priorities
            </button>
          )}
        </div>
      </Sheet>
    );
  // The plan belongs to a workout until that is finished.
  const live = state && !state.active ? state : null;
  const problem = live && copyProblem(live.plan);
  return (
    <Sheet title="How many days?" view="count" onClose={onClose}>
      <p className="ui-panel-text be-note">
        Choose 2 to 6 days. You’ll add the exercises.
      </p>
      <div className="be-counts" role="group" aria-label="Days per week">
        {counts.map((n) => (
          <button
            type="button"
            key={n}
            aria-label={`${n} days`}
            onClick={() => onStart(createDraft(n, state))}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="ui-panel-text be-note">
        Your draft stays on this device as you go.{" "}
        {state
          ? "Your current plan stays until you save this one."
          : "Only Save plan makes it active."}
      </p>
      {live && !problem && (
        <div className="be-shortcuts">
          <button
            type="button"
            className="ui-secondary"
            onClick={() => onStart(copyPlan(live))}
          >
            Copy current plan
          </button>
        </div>
      )}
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

/**
 * Before a new split takes the place of what is there. Keeping it goes back to
 * the choice that was being made.
 */
function ReplaceDraft({
  shelf,
  state,
  failed,
  onReplace,
  onKeep,
}: {
  shelf: Shelf;
  state: State | null;
  failed: boolean;
  onReplace: () => void;
  onKeep: () => void;
}) {
  const stay = state ? " Your plan and History stay." : "";
  return (
    <Dialog
      title="Replace your draft?"
      body={
        failed
          ? "It couldn’t be replaced on this device, so your draft is kept. Try again."
          : shelf.kind === "draft"
            ? `This removes ${lossOf(shelf.draft)} from this device.${stay}`
            : `There is a split here that can’t be opened in this version of Formline. A new one replaces it.${stay}`
      }
      onClose={onKeep}
      actions={
        <>
          <button type="button" className="ui-danger" onClick={onReplace}>
            Replace draft
          </button>
          <button type="button" className="ui-secondary" onClick={onKeep}>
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

type Step =
  | { kind: "sheet"; view: View }
  /** `back`: the sheet that the choice was made on, if any. */
  | {
      kind: "replace";
      draft: Draft;
      shelf: Shelf;
      back: View | null;
      failed: boolean;
    }
  | { kind: "delete" }
  | { kind: "doubt" };

function useStart(state: State | null, onFill?: (template: Template) => void) {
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
    (opened.step.kind === "delete" ||
      (opened.step.kind === "doubt") === (doubt !== null))
      ? opened.step
      : null;
  const open = (step: Step) =>
    owner !== null &&
    // Deleting takes nothing from the log, whoever it belongs to.
    setOpened({
      step: doubt && step.kind !== "delete" ? { kind: "doubt" } : step,
      owner,
    });
  const close = () => setOpened(null);
  /**
   * Stores a new split and opens it. Whatever is there is replaced only once
   * someone said so about that very one, which another window can change.
   */
  const write = (draft: Draft, back: View | null, confirmed?: Shelf) => {
    if (owner === null) return;
    if (doubt) return void open({ kind: "doubt" });
    const there = checkDraft(owner);
    const ask = (failed: boolean) =>
      open({ kind: "replace", draft, shelf: shelfOf(owner), back, failed });
    if (there.kind !== "empty" && there !== confirmed) return void ask(false);
    // Over another draft, a new one that cannot be stored leaves the old one
    // stored and on screen.
    if (there.kind === "draft") {
      if (!replaceDraft(owner, draft, blockMark(state))) return void ask(true);
    } else putDraft(owner, draft, blockMark(state));
    // A first draft that could not be stored opens all the same, and says so.
    close();
    openBuilder();
  };
  return {
    shelf,
    ready: owner !== null,
    choose: (view: View) => open({ kind: "sheet", view }),
    write,
    remove: () => open({ kind: "delete" }),
    resume: () => {
      if (doubt) return void open({ kind: "doubt" });
      openBuilder();
    },
    sheet:
      owner === null || step === null ? null : step.kind === "doubt" ? (
        <DoubtSheet doubt={doubt!} onClose={close} />
      ) : step.kind === "sheet" ? (
        <StartSheet
          view={step.view}
          state={state}
          onView={(view) => open({ kind: "sheet", view })}
          onStart={(draft) => write(draft, step.view)}
          onFill={onFill}
          onClose={close}
        />
      ) : step.kind === "replace" ? (
        <ReplaceDraft
          shelf={step.shelf}
          state={state}
          failed={step.failed}
          onReplace={() => write(step.draft, step.back, step.shelf)}
          onKeep={() =>
            step.back ? open({ kind: "sheet", view: step.back }) : close()
          }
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

/** Never "saved" when it is only in this window. */
const draftNote = (shelf: Shelf & { kind: "draft" }) =>
  shelf.saved
    ? "Your unfinished draft, on this device."
    : "Not saved on this device yet. Keep this window open.";

/** One whole-row button of a list. */
function Row({
  title,
  text,
  disabled,
  onClick,
}: {
  title: string;
  text: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      className="be-way"
      aria-labelledby={`${id}title`}
      aria-describedby={`${id}text`}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="ui-row-text">
        <b id={`${id}title`}>{title}</b> <small id={`${id}text`}>{text}</small>
      </span>
      <ChevronRight size={20} strokeWidth={1.8} aria-hidden />
    </button>
  );
}

/**
 * The three ways to start a plan, for inside `.fs-ways`, with a draft that is
 * waiting above them. None of them hides another.
 */
export function StartWays({
  onPersonalize,
  onFill,
}: {
  onPersonalize: () => void;
  /** A template, to fill with Setup's answers. Its days stay as they are. */
  onFill: (template: Template) => void;
}) {
  const state = useContext(Context)?.state ?? null;
  const { shelf, ready, choose, remove, resume, sheet } = useStart(
    state,
    onFill,
  );
  return (
    <>
      {shelf.kind === "draft" && (
        <div className="be-list">
          <Row
            title={resumeLabel(shelf)}
            text={draftNote(shelf)}
            onClick={resume}
          />
          <button type="button" className="ui-quiet be-remove" onClick={remove}>
            Delete draft
          </button>
        </div>
      )}
      <div className="be-list be-starts">
        <Row
          title="Get a personalized split"
          text="Answer a few questions. Formline picks exercises and sets."
          onClick={onPersonalize}
        />
        <Row
          title="Start with a template"
          text="Pick a layout. Fill it yourself or get suggestions."
          disabled={!ready}
          onClick={() => choose("templates")}
        />
        <Row
          title="Build from scratch"
          text="Choose how many empty days to fill."
          disabled={!ready}
          onClick={() => choose("count")}
        />
      </div>
      {sheet}
    </>
  );
}

/**
 * A suggestion as a split of its own, open in Week. The suggestion stays as it
 * is, so Back finds it unchanged.
 */
export function AdjustInBuilder({
  plan,
  reuseWeights,
}: {
  plan: Plan;
  reuseWeights: boolean;
}) {
  const state = useContext(Context)?.state ?? null;
  const { ready, write, sheet } = useStart(state);
  const [changes, setChanges] = useState<CountChange[] | null>(null);
  const id = useId();
  const problem = copyProblem(plan);
  const adjust = () => {
    setChanges(null);
    write(copyOf(plan, reuseWeights), null);
  };
  return (
    <>
      <button
        type="button"
        className="ui-secondary"
        disabled={!ready || problem !== null}
        aria-describedby={problem ? id : undefined}
        onClick={() => {
          const found = countChanges(plan);
          if (found.length) setChanges(found);
          else adjust();
        }}
      >
        Adjust in builder
      </button>
      {problem && (
        <p id={id} className="ui-panel-text be-note">
          It can’t be opened in the builder. {problem}
        </p>
      )}
      {changes && (
        <Dialog
          title="Adjust in builder?"
          body={`The exercises stay the same. The builder counts what each one trains directly, so some totals change: ${countText(changes)}.`}
          onClose={() => setChanges(null)}
          actions={
            <>
              <button type="button" className="ui-primary" onClick={adjust}>
                Adjust in builder
              </button>
              <button
                type="button"
                className="ui-secondary"
                onClick={() => setChanges(null)}
              >
                Cancel
              </button>
            </>
          }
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
            <small id={`${id}text`}>{draftNote(shelf)}</small>
          </span>
          <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
        </button>
      )}
      {sheet}
    </>
  );
}
