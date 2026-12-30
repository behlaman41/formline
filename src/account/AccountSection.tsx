import {
  Check,
  ChevronRight,
  Clock,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { useId, useState } from "react";
import { go } from "../app/route";
import { Section } from "../app/ui";
import { markAccountArrived } from "../ui/motion";
import "./account.css";
import { useAccounts, useNow, useOnline, useTask } from "./context";
import { Problem, TaskButton } from "./parts";
import { syncStatus } from "./words";

/** The Account part of Settings. Nothing at all where there are no accounts. */
export function AccountSection() {
  const { view } = useAccounts();
  if (!view.available) return null;
  const { signedIn, accountId } = view.sync.link;
  if (signedIn)
    return (
      <Section title="Account">
        <div className="fl-card">
          <Way
            to="account"
            title={signedIn.displayName}
            detail="Manage account"
            named="detail"
          />
        </div>
      </Section>
    );
  return (
    <Section title="Account">
      <div className="fl-card ac-pad">
        {view.passkeys ? (
          <>
            <p className="ac-hint">
              {accountId
                ? "Your training isn’t being backed up while you’re signed out."
                : "Sign in to back up your training."}
            </p>
            <SignInButton />
            {!accountId && (
              <button className="ui-quiet" onClick={() => go("create")}>
                Create account
              </button>
            )}
          </>
        ) : (
          <p className="ac-warning">
            <TriangleAlert size={16} strokeWidth={1.8} aria-hidden />
            <span>
              This browser can’t use passkeys, which accounts need. Open this
              page in Safari or Chrome, not inside another app.
            </span>
          </p>
        )}
      </div>
    </Section>
  );
}

/**
 * The way to the admin's own screen. It goes by what the server says in this
 * visit, never by what this device remembers, and the server checks again.
 */
export function AdminEntry() {
  const { me } = useAccounts().view;
  if (!me?.account.isAdmin) return null;
  return (
    <div className="fl-card ad-entry">
      <Way to="people" title="Admin" detail="Invite people, see who is here" />
    </div>
  );
}

/** A row that leads to a screen of its own. */
function Way({
  to,
  title,
  detail,
  named = "title",
}: {
  to: string;
  title: string;
  detail?: string;
  /** Which of the two lines says where it leads. */
  named?: "title" | "detail";
}) {
  const id = useId();
  return (
    <button
      className="ac-row"
      onClick={() => go(to)}
      aria-labelledby={`${id}-${named}`}
      aria-describedby={named === "detail" ? `${id}-title` : undefined}
    >
      <span className="ac-row-text">
        <b id={`${id}-title`}>{title}</b>
        {detail && <small id={`${id}-detail`}>{detail}</small>}
      </span>
      <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
    </button>
  );
}

/** Where the backup stands, for the list of facts about someone's data. */
export function SyncFact() {
  const { accounts, view } = useAccounts();
  const now = useNow();
  const online = useOnline();
  const { sync } = view;
  const { signedIn, paused } = sync.link;
  const status = syncStatus(sync, online, now);
  const Icon =
    status.tone === "good"
      ? Check
      : status.tone === "attention"
        ? TriangleAlert
        : sync.running
          ? RefreshCw
          : Clock;
  return (
    <li className="ac-fact" data-tone={status.tone}>
      <Icon
        size={16}
        strokeWidth={status.tone === "good" ? 2.25 : 1.8}
        className={sync.running && Icon === RefreshCw ? "ac-spin" : undefined}
        aria-hidden
      />
      <span role="status" data-testid="sync-status" data-tone={status.tone}>
        {status.text}
      </span>
      {signedIn && !paused && (
        <button
          className="ui-quiet"
          disabled={sync.running || sync.outcome?.kind === "broken"}
          onClick={() => accounts.engine.ask("now")}
        >
          Back up now
        </button>
      )}
    </li>
  );
}

/** What stands in the way of a backup that waiting does not solve. */
export function SyncHelp() {
  const { paused } = useAccounts().view.sync.link;
  if (paused?.kind === "update_needed")
    return (
      <p className="ac-hint">
        Your account has a log this version can’t read. Close all Formline
        windows and open it again to update. Nothing on this device has changed.
      </p>
    );
  if (paused?.kind === "too_large")
    return (
      <p className="ac-hint">
        Your training is safe on this device. Export a backup to keep a copy
        somewhere else.
      </p>
    );
  return null;
}

/** Signing in, with the words for its button while it lasts. */
export function useSignIn(onDone?: () => Promise<void>) {
  const { accounts } = useAccounts();
  const [opening, setOpening] = useState(false);
  const { busy, error, code, run } = useTask();
  const start = () =>
    void run(() =>
      onDone
        ? // The screens in front of the app stay until this is over.
          accounts.hold(async () => {
            try {
              await accounts.signIn();
              markAccountArrived();
              setOpening(true);
              await onDone();
            } finally {
              setOpening(false);
            }
          })
        : accounts.signIn(),
    );
  return {
    busy,
    opening,
    error,
    start,
    doing: opening ? "Opening your log…" : "Signing in…",
    /** It may have failed because this device has no passkey for the site. */
    noPasskey: !!error && code !== "unreachable",
  };
}

/** A phone without a passkey offers a QR code for "another device". */
export const CreateInstead = ({ link }: { link: boolean }) => (
  <p className="ac-hint">
    No passkey for Formline on this device?{" "}
    {link ? (
      <button className="ac-inline" onClick={() => go("create")}>
        Create an account instead.
      </button>
    ) : (
      "Create an account instead."
    )}
  </p>
);

function SignInButton() {
  const { busy, doing, error, noPasskey, start } = useSignIn();
  return (
    <>
      <TaskButton
        className="ui-secondary"
        busy={busy}
        doing={doing}
        onClick={start}
      >
        Sign in with a passkey
      </TaskButton>
      <Problem text={error} />
      {noPasskey && <CreateInstead link />}
    </>
  );
}
