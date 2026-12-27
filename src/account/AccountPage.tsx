import { Check, KeyRound, LogOut, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { downloadJson } from "../app/Backup";
import type { Question } from "../app/context";
import { dateText } from "../app/data";
import { go } from "../app/route";
import { Page, Section } from "../app/ui";
import { exportData } from "../storage";
import "./account.css";
import type { Passkey, Revision } from "./client";
import { useAccounts, useFetched, useTask } from "./context";
import { AccountError } from "./errors";
import { Item, NameSheet, Problem } from "./parts";
import { downloadFirst } from "./SyncPrompt";
import { eventText, logSummary, moment } from "./words";

const day = (iso: string) => dateText(Date.parse(iso));

/** Settings → Account. Everything here needs the server. */
export function AccountPage() {
  const { accounts, view } = useAccounts();
  const { signedIn } = view.sync.link;
  const id = signedIn?.id;
  useEffect(() => {
    // Signed out here or in another window: there is nothing left to manage.
    if (!view.ready) return;
    if (!id) go("settings", undefined, true);
    else void accounts.refresh().catch(() => {});
  }, [accounts, id, view.ready]);
  if (!signedIn) return null;
  return (
    <Page title="Account" back={{ page: "settings", label: "Settings" }}>
      <Who key={`who-${id}`} name={signedIn.displayName} />
      <Passkeys key={`passkeys-${id}`} />
      <Devices key={`devices-${id}`} />
      <Copies key={`copies-${id}`} />
      <Events />
      <Leave />
    </Page>
  );
}

function Who({ name }: { name: string }) {
  const { accounts, view } = useAccounts();
  const [renaming, setRenaming] = useState(false);
  const created = view.sync.link.signedIn?.createdAt;
  return (
    <Section title="You">
      <div className="fl-card ac-profile-row">
        <div className="ac-profile-info">
          <p className="ac-profile-name">{name}</p>
          {created && <p className="ac-item-detail">Joined {day(created)}</p>}
        </div>
        <button
          className="fl-link"
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setRenaming(true);
          }}
        >
          Change name
        </button>
      </div>
      {renaming && (
        <NameSheet
          title="Change name"
          label="Your name"
          name={name}
          onSave={(next) => accounts.rename(next)}
          onClose={() => setRenaming(false)}
        />
      )}
    </Section>
  );
}

function Passkeys() {
  const { accounts, ask } = useAccounts();
  const { data, error, reload } = useFetched(
    () => accounts.passkeys(),
    "passkeys",
  );
  const task = useTask();
  const [renaming, setRenaming] = useState<Passkey | null>(null);
  const change = (work: () => Promise<void>) =>
    task.run(async () => {
      try {
        await work();
      } finally {
        await reload();
      }
    });
  return (
    <Section title="Passkeys">
      <div className="fl-card">
        {data && (
          <ul className="fl-list" aria-label="Passkeys">
            {data.map((passkey) => (
              <Item
                key={passkey.id}
                title={passkey.name}
                detail={`Added ${day(passkey.createdAt)}${passkey.lastUsedAt ? `, last used ${day(passkey.lastUsedAt)}` : ""}.`}
                meta={
                  passkey.backedUp
                    ? "Synced by your passkey provider."
                    : "Only on one device."
                }
              >
                <button
                  className="fl-link"
                  aria-label={`Rename ${passkey.name}`}
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    setRenaming(passkey);
                  }}
                >
                  Rename
                </button>
                {data.length > 1 && (
                  <button
                    className="fl-link ac-link-danger"
                    aria-label={`Remove ${passkey.name}`}
                    disabled={task.busy}
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      ask({
                        title: `Remove “${passkey.name}”?`,
                        body: "It can’t be used to sign in any more. Devices that are signed in stay signed in. For a lost phone, sign it out below too.",
                        action: "Remove passkey",
                        onConfirm: () =>
                          void change(() => accounts.removePasskey(passkey.id)),
                      });
                    }}
                  >
                    Remove
                  </button>
                )}
              </Item>
            ))}
          </ul>
        )}
        <div className="ac-card-foot">
          <Problem text={task.error || error} />
          {data?.length === 1 && (
            <p className="fl-hint">
              With a second passkey, on another device or a security key, you
              can’t get locked out.
            </p>
          )}
          <button
            className="fl-secondary"
            disabled={task.busy || !data}
            onClick={() => change(() => accounts.addPasskey())}
          >
            <KeyRound size={16} strokeWidth={2} aria-hidden />
            Add a passkey
          </button>
        </div>
      </div>
      {renaming && (
        <NameSheet
          title="Rename passkey"
          label="Passkey name"
          name={renaming.name}
          onSave={async (name) => {
            await accounts.renamePasskey(renaming.id, name);
            await reload();
          }}
          onClose={() => setRenaming(null)}
        />
      )}
    </Section>
  );
}

function Devices() {
  const { accounts, ask } = useAccounts();
  const { data, error, reload } = useFetched(
    () => accounts.devices(),
    "devices",
  );
  const task = useTask();
  return (
    <Section title="Signed-in devices">
      <div className="fl-card">
        {data && (
          <ul className="fl-list" aria-label="Signed-in devices">
            {data.map((device) => (
              <Item
                key={device.id}
                title={device.deviceLabel}
                badge={device.current ? "This device" : undefined}
                detail={
                  device.current
                    ? undefined
                    : `Signed in ${day(device.createdAt)}, last used ${day(device.lastUsedAt)}`
                }
              >
                {!device.current && (
                  <button
                    className="fl-link ac-link-danger"
                    aria-label={`Sign out ${device.deviceLabel}`}
                    disabled={task.busy}
                    onClick={() =>
                      task.run(async () => {
                        try {
                          await accounts.signOutDevice(device.id);
                        } finally {
                          await reload();
                        }
                      })
                    }
                  >
                    Sign out
                  </button>
                )}
              </Item>
            ))}
          </ul>
        )}
        <div className="ac-danger-foot">
          <Problem text={task.error || error} />
          <button
            className="ac-danger-btn"
            disabled={task.busy}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              ask({
                title: "Sign out everywhere?",
                body: "Every device is signed out, this one too. Training logs stay on the devices. Changes that weren’t backed up wait there until you sign in again.",
                action: "Sign out everywhere",
                onConfirm: () =>
                  void task.run(() => accounts.signOutEverywhere()),
              });
            }}
          >
            <LogOut size={16} strokeWidth={2} aria-hidden />
            Sign out everywhere
          </button>
        </div>
      </div>
    </Section>
  );
}

function Copies() {
  const { accounts, view, ask } = useAccounts();
  const { link } = view.sync;
  const blocked = link.paused !== null;
  const { data, error, reload } = useFetched(
    () => (blocked ? Promise.resolve([]) : accounts.revisions()),
    `${blocked}-${link.baseRevision}`,
  );
  const task = useTask();
  const [done, setDone] = useState(false);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const [pending, setPending] = useState<Question | null>(null);

  useEffect(() => {
    if (!pending || task.busy) return;
    // Focus after the button is re-enabled so Sheet returns focus here on close.
    openerRef.current?.focus({ preventScroll: true });
    setPending(null);
    ask(pending);
  }, [pending, task.busy, ask]);

  const choose = (copy: Revision, trigger: HTMLButtonElement) => {
    openerRef.current = trigger;
    void task.run(async () => {
      setDone(false);
      const [state, shown] = [
        await accounts.revision(copy.revision),
        await accounts.engine.shown(),
      ];
      if (shown.state?.active)
        throw new AccountError(
          "active",
          "Finish the workout in progress on this device first.",
        );
      setPending({
        title: "Go back to this copy?",
        body: `It has ${logSummary(state)}. It replaces the log on this device (${logSummary(shown.state)}) and then the one in your account. We download a backup of this device’s log first.`,
        action: "Go back to this copy",
        onConfirm: () =>
          void task.run(async () => {
            downloadFirst(shown);
            if (!(await accounts.engine.goBack(state, shown)))
              throw new AccountError(
                "changed",
                "Your log changed meanwhile, or it’s in use in another window. Nothing was replaced. Try again.",
              );
            setDone(true);
          }),
      });
    });
  };

  return (
    <Section title="Earlier copies">
      <div className="fl-card">
        {blocked ? (
          <p className="fl-panel">
            Choose which log to keep first. Go to Settings.
          </p>
        ) : (
          data && (
            <ul className="fl-list" aria-label="Earlier copies">
              {data.map((copy) => (
                <Item
                  key={copy.revision}
                  title={moment(Date.parse(copy.updatedAt))}
                  numericTitle
                  detail={`From ${copy.deviceLabel}${copy.current ? ". The latest" : ""}`}
                >
                  {!copy.current && (
                    <button
                      className="fl-link"
                      aria-label={`Go back to ${moment(Date.parse(copy.updatedAt))}`}
                      disabled={task.busy}
                      onClick={(event) => choose(copy, event.currentTarget)}
                    >
                      Go back to this
                    </button>
                  )}
                </Item>
              ))}
              {!data.length && (
                <li className="ac-empty-item">Nothing is backed up yet.</li>
              )}
            </ul>
          )
        )}
        {(done || task.error || error) && (
          <div className="ac-card-foot">
            {done && (
              <p className="ac-callout is-safe" role="status">
                <Check size={16} strokeWidth={2.4} aria-hidden />
                <span>Your log is back to that copy.</span>
              </p>
            )}
            <Problem text={task.error || error} />
            {error && (
              <button className="fl-text" onClick={reload}>
                Try again
              </button>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}

/**
 * What was set aside on this device before a log was replaced. It is shown in
 * Settings, because it has to be within reach of someone who is signed out.
 */
export function KeptCopies() {
  const { accounts, view, ask } = useAccounts();
  const { accountId, cleanSaveId, baseRevision } = view.sync.link;
  const { data, reload } = useFetched(
    () => accounts.kept(),
    `${accountId} ${cleanSaveId} ${baseRevision}`,
  );
  if (!data?.length) return null;
  return (
    <Section title="Kept on this device">
      <div className="fl-card">
        <p className="ac-card-intro">
          Logs that were replaced. They’re only on this device, and anyone who
          uses it can open them. To go back to one, download it and restore it
          as a backup.
        </p>
        <ul className="fl-list" aria-label="Kept on this device">
          {[...data].reverse().map((copy) => (
            <Item
              key={copy.keptAt}
              title={moment(copy.keptAt)}
              numericTitle
              detail={`${copy.from === "account" ? "From your account: " : ""}${logSummary(copy.state)}`}
            >
              <button
                className="fl-link"
                onClick={() =>
                  downloadJson(exportData(copy.state), "formline-kept")
                }
              >
                Download
              </button>
              <button
                className="fl-link ac-link-danger"
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  ask({
                    title: "Remove this copy?",
                    body: "It’s deleted from this device. If you never downloaded it, it can’t be brought back.",
                    action: "Remove copy",
                    onConfirm: () =>
                      void accounts.engine
                        .removeKept(copy.keptAt)
                        .then(reload)
                        .catch(() => {}),
                  });
                }}
              >
                Remove
              </button>
            </Item>
          ))}
        </ul>
      </div>
    </Section>
  );
}

function Events() {
  const { view } = useAccounts();
  const events = (view.me?.security ?? []).flatMap((event) => {
    const text = eventText(event);
    return text ? [{ at: event.at, text }] : [];
  });
  if (!view.me) return null;
  return (
    <Section title="Security">
      <div className="fl-card">
        <ul className="fl-list" aria-label="Security events">
          {events.map(({ at, text }) => (
            <Item
              key={at + text}
              title={text}
              detail={moment(Date.parse(at))}
            />
          ))}
          {!events.length && (
            <li className="ac-empty-item">
              Nothing in the last 90 days. New passkeys and recovery links show
              up here.
            </li>
          )}
        </ul>
      </div>
    </Section>
  );
}

function Leave() {
  const { accounts, view, ask } = useAccounts();
  const { busy, error, run } = useTask();
  const { dirty, empty } = view.sync;
  return (
    <Section title="Leave">
      <div className="fl-card ac-leave-card">
        <p>
          Signing out keeps your training on this device. To open Formline
          again, you sign in.
        </p>
        <button
          className="fl-secondary"
          disabled={busy}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            ask({
              title: "Sign out?",
              body: `Your training stays on this device, and you’ll need to sign in to open it.${dirty && !empty ? " Your latest changes aren’t backed up yet. They will be when you sign in here again." : ""}`,
              action: "Sign out",
              onConfirm: () => void run(() => accounts.signOut()),
            });
          }}
        >
          <LogOut size={16} strokeWidth={2} aria-hidden />
          Sign out
        </button>
      </div>
      <div className="fl-card ac-danger-zone">
        <button
          className="ac-danger-btn"
          disabled={busy}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            ask({
              title: "Delete your account?",
              body: "This deletes your account, its passkeys and every backed-up copy, and signs out all your devices. It can’t be undone. The training on your devices stays, but you’ll need an account to open Formline here. You’ll confirm with your passkey.",
              action: "Delete account",
              onConfirm: () => void run(() => accounts.deleteAccount()),
            });
          }}
        >
          <Trash2 size={16} strokeWidth={2} aria-hidden />
          Delete account
        </button>
        <Problem text={error} />
      </div>
    </Section>
  );
}
