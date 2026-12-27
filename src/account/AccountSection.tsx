import {
  Check,
  ChevronRight,
  Clock,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  UserPlus,
} from "lucide-react";
import { go } from "../app/route";
import { Section } from "../app/ui";
import "./account.css";
import { useAccounts, useNow, useOnline, useTask } from "./context";
import { Problem } from "./parts";
import { syncStatus } from "./words";

/** The Account part of Settings. Nothing at all where there are no accounts. */
export function AccountSection() {
  const { accounts, view, decide } = useAccounts();
  const now = useNow();
  const online = useOnline();
  if (!view.available) return null;
  const { sync } = view;
  const { link } = sync;

  if (!link.signedIn)
    return (
      <Section title="Account">
        <div className="fl-card ac-account-top">
          <p>
            {link.accountId
              ? "You’re signed out. Your training stays on this device, but it isn’t being backed up."
              : "Your training is only on this device. Sign in or create an account to back it up."}
          </p>
          {view.passkeys ? (
            <div className="ac-account-action">
              <SignInButton />
            </div>
          ) : (
            <p className="ac-callout is-attention">
              <TriangleAlert size={16} strokeWidth={2.1} aria-hidden />
              <span>
                This browser can’t use passkeys, which accounts need. Open this
                page in Safari or Chrome, not inside another app.
              </span>
            </p>
          )}
          {!link.accountId && view.passkeys && (
            <button className="fl-link" onClick={() => go("create")}>
              Create an account
            </button>
          )}
        </div>
      </Section>
    );

  const status = syncStatus(sync, online, now);
  const { paused } = link;
  return (
    <Section title="Account">
      <div className="fl-card">
        <div className="ac-account-top">
          <div className="ac-account-head">
            <p className="ac-identity">
              Signed in as <b>{link.signedIn.displayName}</b>
            </p>
            <div className="ac-status" data-tone={status.tone}>
              {status.tone === "good" ? (
                <Check size={16} strokeWidth={2.5} aria-hidden />
              ) : status.tone === "attention" ? (
                <TriangleAlert size={16} strokeWidth={2.2} aria-hidden />
              ) : sync.running ? (
                <RefreshCw
                  size={15}
                  strokeWidth={2.2}
                  className="ac-spin"
                  aria-hidden
                />
              ) : (
                <Clock size={15} strokeWidth={2.1} aria-hidden />
              )}
              <span
                role="status"
                data-testid="sync-status"
                data-tone={status.tone}
              >
                {status.text}
              </span>
            </div>
          </div>

          <div className="ac-account-action">
            {paused?.kind === "ask" ||
            paused?.kind === "account" ||
            paused?.kind === "claim" ? (
              <button
                className="fl-primary"
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  decide();
                }}
              >
                Choose what to keep
              </button>
            ) : paused?.kind === "update_needed" ? (
              <p className="ac-callout is-attention">
                <TriangleAlert size={16} strokeWidth={2.1} aria-hidden />
                <span>
                  Your account has a log this version can’t read. Close all
                  Formline windows and open it again to update. Nothing on this
                  device has changed.
                </span>
              </p>
            ) : paused?.kind === "too_large" ? (
              <p className="ac-callout is-attention">
                <TriangleAlert size={16} strokeWidth={2.1} aria-hidden />
                <span>
                  Your training is safe on this device. Export a backup below to
                  keep a copy somewhere else.
                </span>
              </p>
            ) : (
              <button
                className="fl-secondary"
                disabled={sync.running || sync.outcome?.kind === "broken"}
                onClick={() => accounts.engine.ask("now")}
              >
                <RefreshCw
                  size={16}
                  strokeWidth={2}
                  className={sync.running ? "ac-spin" : undefined}
                  aria-hidden
                />
                Back up now
              </button>
            )}
          </div>
        </div>

        <div className="ac-nav-list">
          <button className="fl-row ac-nav-row" onClick={() => go("account")}>
            <span className="ac-nav-row-label">
              <ShieldCheck size={17} strokeWidth={1.9} aria-hidden />
              <span>Manage account</span>
            </span>
            <ChevronRight size={17} aria-hidden />
          </button>
          {link.signedIn.isAdmin && (
            <button className="fl-row ac-nav-row" onClick={() => go("people")}>
              <span className="ac-nav-row-label">
                <UserPlus size={17} strokeWidth={1.9} aria-hidden />
                <span>Invites and people</span>
              </span>
              <ChevronRight size={17} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </Section>
  );
}

export function SignInButton({
  primary = false,
  hint = true,
  onDone,
}: {
  primary?: boolean;
  /** Whether a failure points to creating an account. */
  hint?: boolean;
  /** For the screens in front of the app, which stay until this is over. */
  onDone?: () => Promise<void>;
}) {
  const { accounts } = useAccounts();
  const { busy, error, code, run } = useTask();
  return (
    <>
      <button
        className={primary ? "fl-primary" : "fl-secondary"}
        disabled={busy}
        onClick={() =>
          run(() =>
            onDone
              ? accounts.hold(async () => {
                  await accounts.signIn();
                  await onDone();
                })
              : accounts.signIn(),
          )
        }
      >
        <KeyRound size={17} strokeWidth={2} aria-hidden />
        {busy ? "Signing in…" : "Sign in with a passkey"}
      </button>
      <Problem text={error} />
      {/* A phone without a passkey offers a QR code for "another device". */}
      {hint && error && code !== "unreachable" && (
        <p className="fl-hint">
          No passkey for Formline on this device?{" "}
          <button className="fl-link" onClick={() => go("create")}>
            Create an account instead.
          </button>
        </p>
      )}
    </>
  );
}
