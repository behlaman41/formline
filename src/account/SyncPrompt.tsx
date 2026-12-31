import { ChevronRight } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { downloadJson } from "../app/Backup";
import { compare, onlyIn, planText } from "../app/compare";
import { dateText, plural } from "../app/data";
import { Sheet } from "../app/ui";
import { exportData } from "../storage";
import type { Shown } from "../sync/engine";
import { afterFrame } from "../ui/frame";
import type { Account, Link, Pause } from "../sync/link";
import "./account.css";
import type { Accounts } from "./client";
import { useAccounts, useTask } from "./context";
import { glance, stateAt, type Glance } from "./glance";
import { AccountError } from "./errors";
import { Problem, TaskButton } from "./parts";
import { deviceName, moment } from "./words";

/** Saves the log as a file before anything takes its place. */
export function downloadFirst({ state }: Shown) {
  if (state) downloadJson(exportData(state), "formline-before-replacing");
}

/** Reads this device's side, and again after an answer that came too late. */
export function useShown(accounts: Accounts, saveKey: string) {
  const [shown, setShown] = useState<Shown | null>(null);
  /** It takes a moment, and a sheet opens with all it has to say. */
  const [read, setRead] = useState(false);
  const look = useCallback(
    async () => setShown(await accounts.engine.shown()),
    [accounts],
  );
  useEffect(
    () =>
      void look()
        .catch(() => {})
        .then(() => setRead(true)),
    [look, saveKey],
  );
  return { shown, look, read };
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
  only: string[];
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
  const { shown, look, read } = useShown(accounts, String(view.sync.dirty));
  const { busy, error, run } = useTask();
  const mine = shown?.state ?? null;
  const theirs = stateAt(remote);
  const apart = useMemo(
    () => (mine && theirs ? compare(mine, theirs) : null),
    [mine, theirs],
  );
  const untrained = !!mine && !mine.history.length && !mine.active;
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
            only={onlyIn(apart?.one, apart?.other)}
            empty={shown ? "Empty" : "Can’t be read here"}
            where={shown ? changed(shown) : "This device"}
            disabled={busy || !shown}
            onClick={() =>
              settle(() => accounts.engine.keepDevice(remote, shown!))
            }
          >
            Replaces your account’s log, on other devices too. That log stays in
            Earlier copies for 30 days, and in Settings here.
          </Direction>
          <Direction
            title="Use the account’s log"
            log={glance(theirs)}
            only={onlyIn(apart?.other, apart?.one)}
            empty="Can’t be read here"
            where={`Your account, backed up ${whole(Date.parse(remote.updatedAt))} from ${deviceName(remote.deviceLabel)}`}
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
