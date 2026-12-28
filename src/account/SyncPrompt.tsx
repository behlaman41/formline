import { ArrowRight, ChevronRight, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { downloadJson } from "../app/Backup";
import { at, dateText, plural } from "../app/data";
import { Sheet } from "../app/ui";
import type { State } from "../model";
import { exportData } from "../storage";
import type { FetchAnswer } from "../sync/answers";
import { readDocument } from "../sync/document";
import type { Shown } from "../sync/engine";
import type { Account, Link, Pause, Remote } from "../sync/link";
import "./account.css";
import type { Accounts } from "./client";
import { useAccounts, useTask } from "./context";
import { AccountError } from "./errors";
import { Problem, TaskButton } from "./parts";
import { moment } from "./words";

/** Saves the log as a file before anything takes its place. */
export function downloadFirst({ state }: Shown) {
  if (state) downloadJson(exportData(state), "formline-before-replacing");
}

/** Reads this device's side, and again after an answer that came too late. */
export function useShown(accounts: Accounts, saveKey: string) {
  const [shown, setShown] = useState<Shown | null>(null);
  const look = useCallback(
    async () => setShown(await accounts.engine.shown()),
    [accounts],
  );
  useEffect(() => void look().catch(() => {}), [look, saveKey]);
  return { shown, look };
}

const LATE = new AccountError(
  "changed",
  "Something changed on this device meanwhile, or it’s in use in another window. Nothing was replaced. Check again and choose.",
);

/** The one place that asks which log to keep. */
export function SyncPrompt({ onClose }: { onClose: () => void }) {
  const { view } = useAccounts();
  const { link } = view.sync;
  const { paused } = link;
  if (paused?.kind === "ask")
    return (
      <WhichLog
        key={paused.remote.revision}
        paused={paused}
        link={link}
        onClose={onClose}
      />
    );
  if (paused?.kind === "account")
    return (
      <WhoseLog
        key={paused.account.id}
        account={paused.account}
        onClose={onClose}
      />
    );
  if (paused?.kind === "claim")
    return (
      <Unclaimed
        key={paused.account.id}
        account={paused.account}
        onClose={onClose}
      />
    );
  return null;
}

/** One of the logs to choose between: how much, how recent, and from where. */
function Side({
  title,
  log,
  empty = "Empty",
  facts,
}: {
  title: string;
  log: State | null;
  /** What to say when there is no log. */
  empty?: string;
  facts: string[];
}) {
  const last = log?.history.at(-1);
  return (
    <section className="ac-side" aria-label={title}>
      <h3>{title}</h3>
      <p className="ac-side-count">
        {!log
          ? empty
          : last
            ? plural(log.history.length, "workout")
            : "No workouts yet"}
      </p>
      {last && <p>Latest {dateText(at(last))}</p>}
      {log?.active && <p>One in progress</p>}
      {facts.map((fact) => (
        <p key={fact}>{fact}</p>
      ))}
    </section>
  );
}

const DeviceSide = ({ shown: { state, savedAt } }: { shown: Shown }) => (
  <Side
    title="This device"
    log={state}
    facts={savedAt ? [`Changed ${whole(savedAt)}`] : []}
  />
);

const AccountSide = ({
  title = "Your account",
  remote,
}: {
  title?: string;
  remote: Remote | null;
}) => (
  <Side
    title={title}
    log={remote && readDocument(remote.data)}
    empty={remote ? "Can’t be read here" : "Nothing backed up yet"}
    facts={
      remote
        ? [
            `Backed up ${whole(Date.parse(remote.updatedAt))}`,
            remote.deviceLabel,
          ]
        : []
    }
  />
);

/** "14 workouts, latest 26 Dec. Changed 28 Dec, 13:48." */
function inside(log: State | null, ...facts: string[]): string {
  const last = log?.history.at(-1);
  const amount = last
    ? `${plural(log!.history.length, "workout")}, latest ${dateText(at(last))}`
    : "No workouts yet";
  return [amount, ...(log?.active ? ["One in progress"] : []), ...facts]
    .map((fact) => `${fact}.`)
    .join(" ");
}
const onDevice = ({ state, savedAt }: Shown) =>
  inside(state, ...(savedAt ? [`Changed ${whole(savedAt)}`] : []));

/** An answer: which log goes where, what is in it, and what that replaces. */
function Direction({
  from,
  to,
  title,
  log,
  disabled,
  onClick,
  children,
}: {
  from: string;
  to: string;
  title: string;
  log: string;
  disabled: boolean;
  onClick: () => void;
  children: string;
}) {
  const id = useId();
  return (
    <button
      className="ac-choice is-direction"
      disabled={disabled}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClick={onClick}
    >
      <b id={`${id}-title`}>{title}</b>
      <span id={`${id}-text`}>
        <span className="ac-route">
          {from}
          <ArrowRight size={14} strokeWidth={2} role="img" aria-label="to" />
          {to}
        </span>
        <span className="ac-log">{log}</span>
        <small>{children}</small>
      </span>
    </button>
  );
}

/** An answer, with everything it does under it. */
function Choice({
  title,
  children,
  disabled,
  onClick,
}: {
  title: string;
  children?: ReactNode;
  disabled: boolean;
  onClick: () => void;
}) {
  const id = useId();
  return (
    <button
      className="ac-choice"
      disabled={disabled}
      aria-labelledby={`${id}-title`}
      aria-describedby={children ? `${id}-text` : undefined}
      onClick={onClick}
    >
      <span className="ac-row-text">
        <b id={`${id}-title`}>{title}</b>
        {children && <small id={`${id}-text`}>{children}</small>}
      </span>
      <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
    </button>
  );
}

const Later = ({
  onClose,
  children,
}: {
  onClose: () => void;
  children: string;
}) => (
  <button className="ui-secondary" onClick={onClose}>
    {children}
  </button>
);

const FINISH = "Finish the workout in progress on this device first.";
/** A time that never breaks over two lines. */
const whole = (ms: number) => moment(ms).replaceAll(" ", "\u00a0");

const SAVED_FIRST =
  "We download a backup of it first, and keep a copy in Settings.";

const REASONS = {
  both: "This device and another were both used before they could sync.",
  first: "This device has a training log, and so does your account.",
  restored:
    "Your account was restored from an older copy. Recent workouts may be missing.",
  unknown:
    "This device hasn’t backed up for a long time, and your account has changed since.",
};

function WhichLog({
  paused: { reason, remote },
  link,
  onClose,
}: {
  paused: Pause & { kind: "ask" };
  link: Link;
  onClose: () => void;
}) {
  const { accounts, view } = useAccounts();
  const { shown, look } = useShown(accounts, String(view.sync.dirty));
  const { busy, error, run } = useTask();
  const newerHere =
    reason === "restored" &&
    link.baseUpdatedAt !== null &&
    Date.parse(link.baseUpdatedAt) > Date.parse(remote.updatedAt);
  const training = !!shown?.state?.active && shown.dirty;
  const settle = (work: () => Promise<boolean>) =>
    run(async () => {
      if (await work()) return onClose();
      await look();
      throw LATE;
    });
  return (
    <Sheet
      title="Choose what to keep"
      onClose={onClose}
      footer={<Later onClose={onClose}>Decide later</Later>}
    >
      <div className="ac-prompt-body">
        <p className="ui-panel-text">
          {REASONS[reason]}
          {newerHere && " This device’s log looks newer."}
        </p>
        <div className="ac-choices">
          <Direction
            from="This device"
            to="Your account"
            title="Keep this device’s log"
            log={shown ? onDevice(shown) : ""}
            disabled={busy || !shown}
            onClick={() =>
              settle(() => accounts.engine.keepDevice(remote, shown!))
            }
          >
            Replaces your account’s log, on other devices too. That log stays in
            Earlier copies for 30 days, and in Settings here.
          </Direction>
          <Direction
            from="Your account"
            to="This device"
            title="Use the account’s log"
            log={inside(
              readDocument(remote.data),
              `Backed up ${whole(Date.parse(remote.updatedAt))} from ${remote.deviceLabel}`,
            )}
            disabled={busy || !shown || training}
            onClick={() =>
              settle(() => {
                downloadFirst(shown!);
                return accounts.engine.useAccount(remote, shown!);
              })
            }
          >
            {training
              ? FINISH
              : `Replaces the log on this device. ${SAVED_FIRST}`}
          </Direction>
        </div>
        <Problem text={error} />
      </div>
    </Sheet>
  );
}

function WhoseLog({
  account,
  onClose,
}: {
  account: Account;
  onClose: () => void;
}) {
  const { accounts, view } = useAccounts();
  const { shown, look } = useShown(accounts, String(view.sync.dirty));
  const { busy, error, run } = useTask();
  /** What the account has, once the person asked for it. */
  const [theirs, setTheirs] = useState<
    (FetchAnswer & { kind: "document" | "nothing" }) | null
  >(null);
  const name = account.displayName;
  const training = !!shown?.state?.active && shown.dirty;
  const settle = (work: () => Promise<boolean>) =>
    run(async () => {
      if (await work()) return onClose();
      await look();
      throw LATE;
    });

  if (theirs && shown) {
    const remote = theirs.kind === "document" ? theirs.remote : null;
    return (
      <Sheet
        title="Replace this device’s log?"
        view="replace"
        onClose={onClose}
        onBack={() => setTheirs(null)}
        footer={
          <>
            <TaskButton
              className="ui-danger"
              busy={busy}
              doing="Replacing…"
              onClick={() =>
                settle(() => {
                  downloadFirst(shown);
                  return accounts.engine.switchAccount(account, remote, shown);
                })
              }
            >
              Replace this device’s log
            </TaskButton>
            <button
              className="ui-secondary"
              disabled={busy}
              onClick={() => setTheirs(null)}
            >
              Cancel
            </button>
          </>
        }
      >
        <div className="ac-prompt-body">
          <div className="ac-compare">
            <DeviceSide shown={shown} />
            <AccountSide title={`${name}’s account`} remote={remote} />
          </div>
          {shown.dirty && (
            <p className="ac-warning">
              <TriangleAlert size={16} strokeWidth={1.8} aria-hidden />
              <span>
                Some changes on this device were never backed up to the account
                they belong to.
              </span>
            </p>
          )}
          <p className="ui-panel-text">
            We download a backup of this device’s log first, and keep a copy in
            Settings.
            {!remote && " Then this device starts empty."}
          </p>
          <Problem text={error} />
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet
      title="Whose log is this?"
      view="whose"
      onClose={onClose}
      footer={<Later onClose={onClose}>Decide later</Later>}
    >
      <div className="ac-prompt-body">
        <p className="ui-panel-text">
          {name} signed in, but the training log on this device belongs to
          another account. Nothing is backed up until you choose.
        </p>
        {shown && <p className="ac-holding">{onDevice(shown)}</p>}
        <div className="ac-choices">
          <Choice
            title={`Keep it and back it up to ${name}’s account`}
            disabled={busy || !shown}
            onClick={() =>
              settle(() => accounts.engine.moveToAccount(account, shown!))
            }
          />
          <Choice
            title={`Use ${name}’s log instead`}
            disabled={busy || !shown || training}
            onClick={() =>
              run(async () => {
                const answer = await accounts.engine.peek(account);
                if (answer.kind === "nothing") setTheirs(answer);
                else if (answer.kind !== "document")
                  throw new AccountError(
                    "unreachable",
                    `We couldn’t fetch ${name}’s log. Try again in a moment.`,
                  );
                else if (!readDocument(answer.remote.data))
                  throw new AccountError(
                    "unreadable",
                    `${name}’s log was made by a newer version of Formline. Update Formline first.`,
                  );
                else setTheirs(answer);
              })
            }
          >
            {training && FINISH}
          </Choice>
          <Choice
            title="Cancel and sign out"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await accounts.signOut();
                onClose();
              })
            }
          />
        </div>
        <Problem text={error} />
      </div>
    </Sheet>
  );
}

/** Someone trained here without an account, and then one signed in. */
function Unclaimed({
  account,
  onClose,
}: {
  account: Account;
  onClose: () => void;
}) {
  const { accounts, view } = useAccounts();
  const { shown, look } = useShown(accounts, String(view.sync.dirty));
  const { busy, error, run } = useTask();
  const training = !!shown?.state?.active;
  const count = shown?.state?.history.length ?? 0;
  const settle = (work: () => Promise<boolean>) =>
    run(async () => {
      if (await work()) return onClose();
      await look();
      throw LATE;
    });
  return (
    <Sheet
      title="Is this training yours?"
      onClose={onClose}
      footer={<Later onClose={onClose}>Not now</Later>}
    >
      <div className="ac-prompt-body">
        <p className="ui-panel-text">
          {count > 1
            ? `The ${plural(count, "workout")} on this device will be backed up to your account, ${account.displayName}.`
            : `The ${count ? "workout" : "plan"} on this device will be backed up to your account, ${account.displayName}.`}{" "}
          Nothing is backed up until you choose.
        </p>
        {shown && <p className="ac-holding">{onDevice(shown)}</p>}
        <div className="ac-choices">
          <Choice
            title="Yes, back it up"
            disabled={busy || !shown}
            onClick={() => settle(() => accounts.engine.claim(account, shown!))}
          >
            It’s yours, from before you had an account.
          </Choice>
          <Choice
            title="Start fresh on this device instead"
            disabled={busy || !shown || training}
            onClick={() =>
              settle(() => {
                downloadFirst(shown!);
                return accounts.engine.startFresh(account, shown!);
              })
            }
          >
            {training
              ? FINISH
              : `It’s someone else’s, or you don’t want it. ${SAVED_FIRST}`}
          </Choice>
        </div>
        <Problem text={error} />
      </div>
    </Sheet>
  );
}
