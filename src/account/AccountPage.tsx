import { Check, ChevronRight } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { downloadJson, Replacing } from "../app/Backup";
import { planText } from "../app/compare";
import { Context, useApp } from "../app/context";
import type { Question } from "../app/context";
import { dateText } from "../app/data";
import { go, goBack, here } from "../app/route";
import { Page, Section } from "../app/ui";
import { exportData } from "../storage";
import "./account.css";
import type { Passkey, Revision } from "./client";
import { useAccounts, useFetched, useTask } from "./context";
import { AccountError } from "./errors";
import {
  isSettled,
  Item,
  Loaded,
  NameSheet,
  Problem,
  ShortList,
  TaskButton,
  inOrder,
} from "./parts";
import { downloadFirst } from "./SyncPrompt";
import { deviceName, eventText, logSummary, moment } from "./words";

const day = (iso: string) => dateText(Date.parse(iso));
type Fetch<T> = ReturnType<typeof useFetched<T>>;

/** Settings → Account. Everything here needs the server. */
export function AccountPage() {
  const { view } = useAccounts();
  const { signedIn } = view.sync.link;
  const id = signedIn?.id;
  useEffect(() => {
    // Signed out here or in another window: there is nothing left to manage.
    if (view.ready && !id) go("settings", undefined, true);
  }, [id, view.ready]);
  return signedIn ? <Manage key={id} /> : null;
}

function Manage() {
  const { accounts, view } = useAccounts();
  const { link } = view.sync;
  const blocked = link.paused !== null;
  const passkeys = useFetched(() => accounts.passkeys(), "passkeys");
  const devices = useFetched(() => accounts.devices(), "devices");
  const copies = useFetched(
    () => (blocked ? Promise.resolve([]) : accounts.revisions()),
    `${blocked}-${link.baseRevision}`,
  );
  const events = useFetched(async () => {
    await accounts.refresh();
    return true;
  }, "events");
  const shown = inOrder([passkeys, devices, copies, events].map(isSettled));
  const out = useTask();
  const gone = useTask();
  /** Without a plan there is no Settings to go back to, only the way on. */
  const started = useContext(Context) !== null;
  /** From its first question, which is at the address of Today. */
  const fromStart = !started && here().from === "today";
  return (
    <Page
      title="Account"
      back={
        started
          ? { page: "settings", label: "Settings" }
          : fromStart
            ? { go: () => goBack("today"), label: "Start" }
            : undefined
      }
      footer={
        !started &&
        !fromStart && (
          <button
            className="ui-primary"
            onClick={() => go("today", undefined, true)}
          >
            Continue to Formline
          </button>
        )
      }
    >
      {here().id === "recovered" && (
        <p className="ac-back-in" role="status">
          <Check size={16} strokeWidth={2.25} aria-hidden />
          <span>
            You’re back in, with a new passkey. Remove any passkey you don’t
            have any more, and sign out any device that isn’t yours.
          </span>
        </p>
      )}
      <Who />
      {/* Up here it never waits for a list, and none can push it around. */}
      <SignOut task={out} disabled={gone.busy} />
      <Passkeys from={passkeys} show={shown > 0} />
      {shown > 0 && <Devices from={devices} show={shown > 1} />}
      {shown > 1 && <Copies from={copies} show={shown > 2} blocked={blocked} />}
      {shown > 2 && <Events from={events} show={shown > 3} />}
      {shown > 3 && <DeleteAccount task={gone} disabled={out.busy} />}
    </Page>
  );
}

function Who() {
  const { accounts, view } = useAccounts();
  const [renaming, setRenaming] = useState(false);
  const { displayName, createdAt } = view.sync.link.signedIn!;
  return (
    <div className="fl-card ac-who">
      <div className="ac-item">
        <div className="ac-item-text">
          <p className="ac-who-name">{displayName}</p>
          {createdAt && (
            <p className="ac-item-detail">Joined {day(createdAt)}</p>
          )}
        </div>
        <button className="ui-quiet" onClick={() => setRenaming(true)}>
          Change name
        </button>
      </div>
      {renaming && (
        <NameSheet
          title="Change name"
          label="Your name"
          name={displayName}
          onSave={(next) => accounts.rename(next)}
          onClose={() => setRenaming(false)}
        />
      )}
    </div>
  );
}

function Passkeys({ from, show }: { from: Fetch<Passkey[]>; show: boolean }) {
  const { accounts, ask } = useAccounts();
  const { data, reload } = from;
  const task = useTask();
  const [open, setOpen] = useState<Passkey | null>(null);
  const change = (work: () => Promise<void>) =>
    void task.run(async () => {
      try {
        await work();
      } finally {
        await reload();
      }
    });
  return (
    <Section title="Passkeys">
      <div className="fl-card">
        <Loaded from={from} show={show}>
          {(keys) => (
            <>
              <ul className="fl-list" aria-label="Passkeys">
                {keys.map((passkey) => (
                  <li key={passkey.id}>
                    <button className="ac-row" onClick={() => setOpen(passkey)}>
                      <span className="ac-row-text">
                        <b>{passkey.name}</b>
                        <small>
                          {passkey.lastUsedAt
                            ? `Last used ${day(passkey.lastUsedAt)}`
                            : `Added ${day(passkey.createdAt)}`}
                          {!passkey.backedUp && ". Only on one device"}
                        </small>
                      </span>
                      <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
              <TaskButton
                className="ac-row is-action"
                busy={task.busy}
                doing="One moment…"
                onClick={() => change(() => accounts.addPasskey())}
              >
                Add a passkey
              </TaskButton>
            </>
          )}
        </Loaded>
        <Problem text={task.error} />
      </div>
      {data?.length === 1 && show && (
        <p className="ac-under">
          With a second one, on another device or a security key, you can’t get
          locked out.
        </p>
      )}
      {open && (
        <NameSheet
          title="Passkey"
          label="Passkey name"
          name={open.name}
          onSave={async (name) => {
            await accounts.renamePasskey(open.id, name);
            await reload();
          }}
          onClose={() => setOpen(null)}
        >
          <p className="ac-hint">
            Added {day(open.createdAt)}.{" "}
            {open.backedUp
              ? "Synced by your passkey provider."
              : "Only on one device."}
            {data?.length === 1 &&
              " It’s your only passkey. Add another before you remove it."}
          </p>
          {data && data.length > 1 && (
            <button
              type="button"
              className="ui-quiet ac-danger"
              disabled={task.busy}
              onClick={() => {
                setOpen(null);
                ask({
                  title: `Remove “${open.name}”?`,
                  body: "It can’t be used to sign in any more. Devices that are signed in stay signed in. For a lost phone, sign it out too.",
                  action: "Remove passkey",
                  danger: true,
                  onConfirm: () =>
                    change(() => accounts.removePasskey(open.id)),
                });
              }}
            >
              Remove passkey
            </button>
          )}
        </NameSheet>
      )}
    </Section>
  );
}

function Devices({
  from,
  show,
}: {
  from: Fetch<Awaited<ReturnType<Client["devices"]>>>;
  show: boolean;
}) {
  const { accounts, ask } = useAccounts();
  const one = useTask();
  const all = useTask();
  const [leaving, setLeaving] = useState("");
  return (
    <Section title="Signed-in devices">
      <div className="fl-card">
        <Loaded from={from} show={show}>
          {(devices) => (
            <ul className="fl-list" aria-label="Signed-in devices">
              {devices.map((device) => (
                <Item
                  key={device.id}
                  title={deviceName(device.deviceLabel)}
                  detail={
                    device.current
                      ? "This device"
                      : `Last used ${day(device.lastUsedAt)}`
                  }
                >
                  {!device.current && (
                    <TaskButton
                      className="ui-quiet"
                      label={`Sign out ${device.deviceLabel}`}
                      busy={one.busy && leaving === device.id}
                      doing="Signing out…"
                      disabled={one.busy || all.busy}
                      onClick={() =>
                        ask({
                          title: `Sign out ${deviceName(device.deviceLabel)}?`,
                          body: `Signed in ${day(device.createdAt)}, last used ${day(device.lastUsedAt)}. Its log stays on it and can still be opened there. It stops backing up, and gets nothing new, until someone signs in on it again.`,
                          action: "Sign out device",
                          danger: true,
                          onConfirm: () => {
                            setLeaving(device.id);
                            void one.run(async () => {
                              try {
                                await accounts.signOutDevice(device.id);
                              } finally {
                                await from.reload();
                              }
                            });
                          },
                        })
                      }
                    >
                      Sign out
                    </TaskButton>
                  )}
                </Item>
              ))}
            </ul>
          )}
        </Loaded>
        {show && (
          <TaskButton
            className="ac-row is-action"
            busy={all.busy}
            doing="Signing out…"
            disabled={one.busy}
            onClick={() =>
              ask({
                title: "Sign out everywhere?",
                body: "Every device is signed out, this one too. Logs stay on the devices. Here yours opens again once you sign in. On the others it can still be opened. Changes that weren’t backed up wait there until you sign in again.",
                action: "Sign out everywhere",
                danger: true,
                onConfirm: () =>
                  void all.run(() => accounts.signOutEverywhere()),
              })
            }
          >
            Sign out everywhere
          </TaskButton>
        )}
        <Problem text={one.error || all.error} />
      </div>
    </Section>
  );
}
type Client = ReturnType<typeof useAccounts>["accounts"];

function Copies({
  from,
  show,
  blocked,
}: {
  from: Fetch<Revision[]>;
  show: boolean;
  /** Which log to keep is still an open question. */
  blocked: boolean;
}) {
  const { accounts, ask } = useAccounts();
  const task = useTask();
  const [done, setDone] = useState(false);
  const [busyWith, setBusyWith] = useState("");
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
    setBusyWith(copy.revision);
    void task.run(async () => {
      setDone(false);
      const { accountId } = accounts.engine.view.link;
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
        title: "Restore this copy?",
        detail: (
          <Replacing
            current={shown.state}
            missing="Empty"
            backup={state}
            name={`Copy of ${moment(Date.parse(copy.updatedAt))}`}
          />
        ),
        body: "The copy replaces the log on this device and then the one in your account. We download a backup of this device’s log first.",
        action: "Restore this copy",
        danger: true,
        onConfirm: () =>
          void task.run(async () => {
            downloadFirst(shown);
            if (!(await accounts.engine.goBack(accountId, state, shown)))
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
          <p className="ac-empty">
            Choose which log to keep first, in Settings.
          </p>
        ) : (
          <Loaded from={from} show={show}>
            {(copies) => (
              <ShortList
                label="Earlier copies"
                many="copies"
                all={copies}
                empty="Nothing is backed up yet."
              >
                {(copy) => {
                  const when = moment(Date.parse(copy.updatedAt));
                  return (
                    <Item
                      key={copy.revision}
                      title={when}
                      detail={`${copy.current ? "Latest, from" : "From"} ${deviceName(copy.deviceLabel)}`}
                    >
                      {!copy.current && (
                        <TaskButton
                          className="ui-quiet"
                          label={`Restore this copy, ${when}`}
                          busy={task.busy && busyWith === copy.revision}
                          doing="Opening…"
                          disabled={task.busy}
                          onClick={(trigger) => choose(copy, trigger)}
                        >
                          Restore this copy
                        </TaskButton>
                      )}
                    </Item>
                  );
                }}
              </ShortList>
            )}
          </Loaded>
        )}
        {done && (
          <p className="ac-done" role="status">
            <Check size={16} strokeWidth={2.25} aria-hidden />
            Restored. This is your log now.
          </p>
        )}
        <Problem text={task.error} />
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
  const { replaceLog } = useApp();
  const { accountId, cleanSaveId, baseRevision, signedIn } = view.sync.link;
  const { data, reload } = useFetched(
    () => accounts.kept(),
    `${accountId} ${cleanSaveId} ${baseRevision}`,
  );
  const failed = useTask();
  if (!data?.length) return null;
  return (
    <Section title="Kept on this device">
      <p className="ac-over">
        Logs that were replaced on this device.
        {signedIn && " Other accounts that sign in here don’t see yours."}
      </p>
      <div className="fl-card">
        <ul className="fl-list" aria-label="Kept on this device">
          {[...data].reverse().map((copy) => (
            <li key={copy.keptAt} className="ac-item is-tall">
              <div className="ac-item-text">
                <p className="ac-item-title">{moment(copy.keptAt)}</p>
                <p className="ac-item-detail">
                  {copy.from === "account" && "From your account: "}
                  {logSummary(copy.state)}
                </p>
                <p className="ac-item-detail">{planText(copy.state.plan)}</p>
              </div>
              <div className="ac-item-actions">
                <button
                  className="ui-quiet"
                  onClick={() => replaceLog(copy.state, "Kept copy")}
                >
                  Restore
                </button>
                <button
                  className="ui-quiet"
                  onClick={() =>
                    downloadJson(exportData(copy.state), "formline-kept")
                  }
                >
                  Download
                </button>
                <button
                  className="ui-quiet ac-danger"
                  onClick={() =>
                    ask({
                      title: "Remove this copy?",
                      body: "It’s deleted from this device. If you never downloaded it, it can’t be brought back.",
                      action: "Remove copy",
                      danger: true,
                      onConfirm: () =>
                        void failed.run(async () => {
                          await accounts.engine.removeKept(copy.keptAt);
                          await reload();
                        }),
                    })
                  }
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
        <Problem text={failed.error} />
      </div>
    </Section>
  );
}

function Events({ from, show }: { from: Fetch<boolean>; show: boolean }) {
  const { view } = useAccounts();
  const events = (view.me?.security ?? []).flatMap((event) => {
    const text = eventText(event);
    return text ? [{ at: event.at, text }] : [];
  });
  return (
    <Section title="Security">
      <div className="fl-card">
        <Loaded from={from} show={show}>
          {() => (
            <ShortList
              label="Security events"
              many="events"
              all={events}
              empty="No new passkeys or recovery links in the last 90 days."
            >
              {({ at, text }) => (
                <Item
                  key={at + text}
                  title={text}
                  detail={moment(Date.parse(at))}
                />
              )}
            </ShortList>
          )}
        </Loaded>
      </div>
    </Section>
  );
}

interface Leaving {
  task: ReturnType<typeof useTask>;
  disabled: boolean;
}

function SignOut({ task, disabled }: Leaving) {
  const { accounts, view, ask } = useAccounts();
  const { dirty, empty } = view.sync;
  const log = useContext(Context)?.state;
  const training = !!log?.active;
  return (
    <section className="ac-out" aria-label="Sign out">
      <div className="fl-card">
        <TaskButton
          className="ac-row is-action"
          busy={task.busy}
          doing="Signing out…"
          disabled={disabled}
          onClick={() =>
            ask({
              title: "Sign out?",
              body: !log
                ? "There is no training on this device yet. You’ll need a connection and your passkey to sign in again."
                : `Your training stays on this device${training ? ", with the workout in progress" : ""}, and you’ll need a connection and your passkey to open it again.${dirty && !empty ? " Your latest changes aren’t backed up yet. They will be when you sign in here again." : ""}`,
              action: "Sign out",
              danger: true,
              onConfirm: () => void task.run(() => accounts.signOut()),
            })
          }
        >
          Sign out
        </TaskButton>
        <Problem text={task.error} />
      </div>
    </section>
  );
}

function DeleteAccount({ task, disabled }: Leaving) {
  const { accounts, ask } = useAccounts();
  return (
    <section className="ac-leave ac-loaded" aria-label="Delete account">
      <div className="fl-card">
        <TaskButton
          className="ac-row is-action ac-danger"
          busy={task.busy}
          doing="Deleting account…"
          disabled={disabled}
          onClick={() =>
            ask({
              title: "Delete your account?",
              body: "This deletes your account, its passkeys and every backed-up copy, and signs out all your devices. It can’t be undone. We download a backup of this device’s log first, because the log can’t be opened here afterwards. You’ll confirm with your passkey.",
              action: "Delete account",
              danger: true,
              onConfirm: () =>
                void task.run(async () => {
                  const shown = await accounts.engine.shown();
                  if (shown.state) downloadFirst(shown);
                  await accounts.deleteAccount();
                }),
            })
          }
        >
          Delete account
        </TaskButton>
        <Problem text={task.error} />
      </div>
    </section>
  );
}
