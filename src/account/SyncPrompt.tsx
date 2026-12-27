import {
  ChevronRight,
  Cloud,
  Download,
  LogOut,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
} from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { downloadJson } from "../app/Backup";
import { plural } from "../app/data";
import { Sheet } from "../app/ui";
import { exportData } from "../storage";
import type { FetchAnswer } from "../sync/answers";
import { readDocument } from "../sync/document";
import type { Shown } from "../sync/engine";
import type { Account, Link, Pause, Remote } from "../sync/link";
import "./account.css";
import type { Accounts } from "./client";
import { useAccounts, useTask } from "./context";
import { AccountError } from "./errors";
import { Problem } from "./parts";
import { logSummary, moment } from "./words";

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

function Side({
  title,
  lines,
  kind,
  highlighted = false,
}: {
  title: string;
  lines: string[];
  kind: "device" | "account";
  highlighted?: boolean;
}) {
  const [summary, ...rest] = lines;
  return (
    <section
      className={`ac-side ${highlighted ? "is-highlighted" : ""}`}
      aria-label={title}
    >
      <div className="ac-side-head">
        {kind === "device" ? (
          <Smartphone size={15} strokeWidth={2.1} aria-hidden />
        ) : (
          <Cloud size={15} strokeWidth={2.1} aria-hidden />
        )}
        <h3>{title}</h3>
      </div>
      {summary && <p className="ac-side-summary">{summary}</p>}
      {rest.map((line) => (
        <p key={line} className="ac-side-time">
          {line}
        </p>
      ))}
    </section>
  );
}

function ChoiceCard({
  title,
  description,
  safety,
  recommended = false,
  disabled,
  icon,
  onClick,
}: {
  title: string;
  description?: string;
  safety?: string;
  recommended?: boolean;
  disabled?: boolean;
  icon?: "chevron" | "logout";
  onClick: () => void;
}) {
  const titleId = useId();
  const descId = useId();
  const hasDesc = Boolean(description || safety);
  return (
    <button
      className={`ac-choice ${recommended ? "is-recommended" : ""}`}
      disabled={disabled}
      aria-labelledby={titleId}
      aria-describedby={hasDesc ? descId : undefined}
      onClick={onClick}
    >
      <span className="ac-choice-head">
        <span id={titleId} className="ac-choice-title">
          {title}
        </span>
        {icon === "logout" ? (
          <LogOut size={16} strokeWidth={2} aria-hidden />
        ) : (
          <ChevronRight size={17} strokeWidth={2.2} aria-hidden />
        )}
      </span>
      {hasDesc && (
        <span id={descId} className="ac-choice-desc">
          {description}
          {safety && (
            <span className="ac-choice-safety">
              <Download size={14} strokeWidth={2.2} aria-hidden />
              <span>{safety}</span>
            </span>
          )}
        </span>
      )}
    </button>
  );
}

const deviceLines = ({ state, savedAt }: Shown) => [
  logSummary(state),
  ...(savedAt ? [`Last changed ${moment(savedAt)}`] : []),
];
const remoteLines = ({ data, updatedAt, deviceLabel }: Remote) => [
  logSummary(readDocument(data)),
  `Backed up ${moment(Date.parse(updatedAt))} from ${deviceLabel}`,
];

const QUESTIONS = {
  both: {
    title: "Both logs have changed",
    text: "This device and another one were both used before they could sync. Choose which log to keep.",
  },
  first: {
    title: "Which log do you want to keep?",
    text: "There is a training log on this device, and another in your account.",
  },
  restored: {
    title: "Your account has an older copy",
    text: "The server was restored from an older copy, so your account may be missing recent workouts. Choose which log to keep.",
  },
  unknown: {
    title: "Which log do you want to keep?",
    text: "This device hasn’t backed up for a long time, and your account has changed since.",
  },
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
  const { title, text } = QUESTIONS[reason];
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
      title={title}
      onClose={onClose}
      footer={
        <div className="ac-prompt-foot">
          <button className="ac-later" onClick={onClose}>
            Decide later
          </button>
        </div>
      }
    >
      <div className="ac-prompt-body">
        <p className="fl-sheet-note">{text}</p>
        <div className="ac-compare">
          {shown && (
            <Side
              title="This device"
              kind="device"
              highlighted={newerHere}
              lines={deviceLines(shown)}
            />
          )}
          <Side
            title="Your account"
            kind="account"
            lines={remoteLines(remote)}
          />
        </div>
        {newerHere && (
          <p className="ac-callout is-safe">
            <ShieldCheck size={16} strokeWidth={2.1} aria-hidden />
            <span>The log on this device looks newer.</span>
          </p>
        )}
        <div className="ac-choices">
          <ChoiceCard
            title="Keep this device’s log"
            description="It replaces the one in your account, on your other devices too. The account’s log stays under Earlier copies for 30 days, and we keep a copy in Settings on this device."
            recommended={newerHere}
            disabled={busy || !shown}
            onClick={() =>
              settle(() => accounts.engine.keepDevice(remote, shown!))
            }
          />
          <ChoiceCard
            title="Use the account’s log"
            description={
              training
                ? "Finish the workout in progress on this device first."
                : "It replaces the log on this device."
            }
            safety={
              training
                ? undefined
                : "We download a backup of this device’s log first, and keep a copy in Settings."
            }
            disabled={busy || !shown || training}
            onClick={() =>
              settle(() => {
                downloadFirst(shown!);
                return accounts.engine.useAccount(remote, shown!);
              })
            }
          />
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
        onClose={onClose}
        footer={
          <div className="ac-prompt-foot">
            <button
              className="fl-primary"
              disabled={busy}
              onClick={() =>
                settle(() => {
                  downloadFirst(shown);
                  return accounts.engine.switchAccount(account, remote, shown);
                })
              }
            >
              Replace this device’s log
            </button>
            <button
              className="fl-secondary"
              disabled={busy}
              onClick={() => setTheirs(null)}
            >
              Back
            </button>
          </div>
        }
      >
        <div className="ac-prompt-body">
          <div className="ac-compare">
            <Side
              title="This device"
              kind="device"
              lines={deviceLines(shown)}
            />
            <Side
              title={`${name}’s account`}
              kind="account"
              lines={remote ? remoteLines(remote) : ["Nothing backed up yet"]}
            />
          </div>
          {shown.dirty && (
            <p className="ac-callout is-attention">
              <TriangleAlert size={16} strokeWidth={2.1} aria-hidden />
              <span>
                Some changes on this device were never backed up to the account
                they belong to.
              </span>
            </p>
          )}
          <p className="ac-callout is-safe">
            <Download size={16} strokeWidth={2.1} aria-hidden />
            <span>
              We download a backup of this device’s log first, and keep a copy
              in Settings.
              {!remote && " Then this device starts empty."}
            </span>
          </p>
          <Problem text={error} />
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet
      title="Whose log is this?"
      onClose={onClose}
      footer={
        <div className="ac-prompt-foot">
          <button className="ac-later" onClick={onClose}>
            Decide later
          </button>
        </div>
      }
    >
      <div className="ac-prompt-body">
        <p className="fl-sheet-note">
          {name} signed in, but the training log on this device belongs to
          another account. Nothing is backed up until you choose.
        </p>
        {shown && (
          <Side title="This device" kind="device" lines={deviceLines(shown)} />
        )}
        <div className="ac-choices">
          <ChoiceCard
            title={`Keep it and back it up to ${name}’s account`}
            disabled={busy || !shown}
            onClick={() =>
              settle(() => accounts.engine.moveToAccount(account, shown!))
            }
          />
          <ChoiceCard
            title={`Use ${name}’s log instead`}
            description={
              training
                ? "Finish the workout in progress on this device first."
                : undefined
            }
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
          />
          <ChoiceCard
            title="Cancel and sign out"
            icon="logout"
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
      footer={
        <div className="ac-prompt-foot">
          <button className="ac-later" onClick={onClose}>
            Not now
          </button>
        </div>
      }
    >
      <div className="ac-prompt-body">
        <p className="fl-sheet-note">
          {count > 1
            ? `The ${plural(count, "workout")} on this device will be backed up to your account, ${account.displayName}.`
            : `The ${count ? "workout" : "plan"} on this device will be backed up to your account, ${account.displayName}.`}{" "}
          Nothing is backed up until you choose.
        </p>
        {shown && (
          <Side title="This device" kind="device" lines={deviceLines(shown)} />
        )}
        <div className="ac-choices">
          <ChoiceCard
            title="Yes, back it up"
            description="It’s yours, from before you had an account."
            disabled={busy || !shown}
            onClick={() => settle(() => accounts.engine.claim(account, shown!))}
          />
          <ChoiceCard
            title="Start fresh on this device instead"
            description={
              training
                ? "Finish the workout in progress on this device first."
                : "It’s someone else’s, or you don’t want it."
            }
            safety={
              training
                ? undefined
                : "We download a backup of this device’s log first, and keep a copy in Settings."
            }
            disabled={busy || !shown || training}
            onClick={() =>
              settle(() => {
                downloadFirst(shown!);
                return accounts.engine.startFresh(account, shown!);
              })
            }
          />
        </div>
        <Problem text={error} />
      </div>
    </Sheet>
  );
}
