import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { downloadJson } from "../app/Backup";
import { compare, planText, type Comparison } from "../app/compare";
import { dateText, plural } from "../app/data";
import { LogContents } from "../app/LogContents";
import { Sheet } from "../app/ui";
import { exportData } from "../storage";
import type { Shown } from "../sync/engine";
import { afterFrame } from "../ui/frame";
import type { State } from "../model";
import type { Account, Link, Pause } from "../sync/link";
import "./account.css";
import type { Accounts } from "./client";
import { useAccounts, useTask } from "./context";
import { glance, stateAt, type Glance } from "./glance";
import { AccountError } from "./errors";
import { Problem, TaskButton } from "./parts";
import { EARLIER, look as lookAt, type Seen } from "./seen";
import { deviceName, moment } from "./words";

/** Saves the log as a file before anything takes its place. */
export function downloadFirst({ state }: Shown) {
  if (state) downloadJson(exportData(state), "formline-before-replacing");
}

/**
 * Reads this device's side, and again after an answer that came too late. It
 * is compared to `other` here and not while the sheet is drawn, because a long
 * log takes a moment.
 */
function useShown(accounts: Accounts, saveKey: string, other?: State | null) {
  const [asked, setAsked] = useState<{
    shown: Seen;
    apart: Comparison | null;
  } | null>(null);
  /** A sheet opens with all it has to say. */
  const [read, setRead] = useState(false);
  const look = useCallback(async () => {
    const shown = await lookAt(accounts);
    const { state } = shown;
    setAsked({ shown, apart: state && other ? compare(state, other) : null });
  }, [accounts, other]);
  useEffect(
    () =>
      void look()
        .catch(() => {})
        .then(() => setRead(true)),
    [look, saveKey],
  );
  const { busy, error, run } = useTask();
  /** Does nothing at all if the sheet no longer says how things are. */
  const settle = (work: (shown: Seen) => Promise<boolean>, done: () => void) =>
    run(async () => {
      const { shown } = asked!;
      if (shown.fresh() && (await work(shown))) return done();
      await look();
      throw LATE;
    });
  return {
    shown: asked?.shown ?? null,
    apart: asked?.apart ?? null,
    read,
    busy,
    error,
    settle,
  };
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

/** A log at a glance: how much and how recent, then where it is. */
function Facts({
  log,
  only,
  empty = "Empty",
  where,
}: {
  log: Glance | null;
  /** What the other one does not have. */
  only?: string[];
  /** What to say when there is no log. */
  empty?: string;
  where: string;
}) {
  return (
    <span className="ac-facts-log">
      <span className="ac-amount">
        <span>
          {!log
            ? empty
            : log.last !== null
              ? plural(log.workouts, "workout")
              : "No workouts yet"}
        </span>
        {log && log.last !== null && (
          <span>Latest {dateText(log.last).replaceAll(" ", "\u00a0")}</span>
        )}
      </span>
      <span className="ac-where">
        {where}
        {log?.active && ". One in progress"}
      </span>
      {only && only.length > 0 && (
        <span className="ac-only">
          {only.map((line, i) => (
            <span key={i}>{line}</span>
          ))}
        </span>
      )}
    </span>
  );
}
const changed = ({ savedAt }: Shown) =>
  `This device${savedAt ? `, changed ${whole(savedAt)}` : ""}`;

/** An answer: the log it keeps, and what that replaces. */
function Direction({
  title,
  log,
  only,
  empty,
  where,
  disabled,
  onClick,
  children,
}: {
  title: string;
  log: Glance | null;
  only?: string[];
  empty?: string;
  where: string;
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
      aria-describedby={`${id}-log ${id}-text`}
      onClick={onClick}
    >
      <span id={`${id}-log`}>
        <Facts log={log} only={only} empty={empty} where={where} />
      </span>
      <span className="ac-does">
        <b id={`${id}-title`}>{title}</b>
        <small id={`${id}-text`}>{children}</small>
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
  <button
    className="ui-secondary"
    onClick={() => void afterFrame(() => flushSync(onClose))}
  >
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
  plan: "This device has a plan of its own, and your account has a log.",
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
  const theirs = stateAt(remote);
  const { shown, apart, read, busy, error, settle } = useShown(
    accounts,
    String(view.sync.dirty),
    theirs,
  );
  const mine = shown?.state ?? null;
  const untrained = !!mine && !mine.history.length && !mine.active;
  const newerHere =
    reason === "restored" &&
    link.baseUpdatedAt !== null &&
    Date.parse(link.baseUpdatedAt) > Date.parse(remote.updatedAt);
  const training = !!shown?.state?.active && shown.dirty;
  if (!read) return null;
  return (
    <Sheet
      title="Choose what to keep"
      onClose={onClose}
      footer={<Later onClose={onClose}>Decide later</Later>}
    >
      <div className="ac-prompt-body">
        <p className="ui-panel-text">
          {REASONS[reason === "first" && untrained ? "plan" : reason]}
          {newerHere && " This device’s log looks newer."}
          {apart?.note && ` ${apart.note}`}
        </p>
        <div className="ac-choices">
          <Direction
            title="Keep this device’s log"
            log={glance(mine)}
            only={apart?.one}
            empty={shown ? "Empty" : "Can’t be read here"}
            where={shown ? changed(shown) : "This device"}
            disabled={busy || !shown}
            onClick={() =>
              settle(
                (seen) => accounts.engine.keepDevice(remote, seen),
                onClose,
              )
            }
          >
            {`Replaces your account’s log, on other devices too. That log stays in ${EARLIER}. A copy also stays in Settings here until a newer one takes its place.`}
          </Direction>
          <Direction
            title="Use the account’s log"
            log={glance(theirs)}
            only={apart?.other}
            empty="Can’t be read here"
            where={`Your account, backed up ${whole(Date.parse(remote.updatedAt))} from ${deviceName(remote.deviceLabel)}`}
            disabled={busy || !shown || training}
            onClick={() =>
              settle((seen) => {
                downloadFirst(seen);
                return accounts.engine.useAccount(remote, seen);
              }, onClose)
            }
          >
            {training
              ? FINISH
              : `Replaces the log on this device. ${SAVED_FIRST}`}
          </Direction>
        </div>
        <Problem text={error} />
        <div className="ac-inside">
          {mine && <LogContents label="Look at this device’s log" log={mine} />}
          {theirs && (
            <LogContents label="Look at the account’s log" log={theirs} />
          )}
        </div>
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
  const { shown, busy, error, settle } = useShown(
    accounts,
    String(view.sync.dirty),
  );
  const training = !!shown?.state?.active;
  const count = shown?.state?.history.length ?? 0;
  return (
    <Sheet
      title="Is this training yours?"
      onClose={onClose}
      footer={<Later onClose={onClose}>Decide later</Later>}
    >
      <div className="ac-prompt-body">
        <p className="ui-panel-text">
          {count > 1
            ? `The ${plural(count, "workout")} on this device will be backed up to your account, ${account.displayName}.`
            : `The ${count ? "workout" : "plan"} on this device will be backed up to your account, ${account.displayName}.`}{" "}
          Nothing is backed up until you choose.
        </p>
        {shown && (
          <p className="ac-holding">
            <Facts
              log={glance(shown.state)}
              // Without workouts the plan is all there is to know it by.
              only={
                shown.state && !count
                  ? [`Plan: ${planText(shown.state.plan)}`]
                  : undefined
              }
              where={changed(shown)}
            />
          </p>
        )}
        {shown?.state && (
          <LogContents label="Look at this log" log={shown.state} />
        )}
        <div className="ac-choices">
          <Choice
            title="Yes, back it up"
            disabled={busy || !shown}
            onClick={() =>
              settle((seen) => accounts.engine.claim(account, seen), onClose)
            }
          >
            It’s yours, from before you had an account.
          </Choice>
          <Choice
            title="Start fresh on this device instead"
            disabled={busy || !shown || training}
            onClick={() =>
              settle((seen) => {
                downloadFirst(seen);
                return accounts.engine.startFresh(account, seen);
              }, onClose)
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
