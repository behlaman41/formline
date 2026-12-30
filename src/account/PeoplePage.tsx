import { Check, Clock, Share2, UserPlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dateText } from "../app/data";
import { go } from "../app/route";
import { Page, Section, Sheet } from "../app/ui";
import { SwitchRow } from "../ui/marks";
import "./account.css";
import type {
  Invite,
  NewInvite,
  Person,
  SecretLink,
  SignUpSettings,
} from "./client";
import { useAccounts, useFetched, useOnline, useTask } from "./context";
import { AccountError } from "./errors";
import { InviteSheet } from "./InviteSheet";
import {
  CopyButton,
  inOrder,
  isSettled,
  Item,
  Loaded,
  Problem,
  ShortList,
  TaskButton,
} from "./parts";
import { moment } from "./words";

/** Never broken over two lines. */
const day = (iso: string) =>
  dateText(Date.parse(iso)).replaceAll(" ", "\u00a0");

/** What an admin can tell people by. Anyone can choose any name. */
const joined = ({ joinedBy, createdAt }: Person) =>
  `${
    joinedBy === "sign_up"
      ? "Signed up without an invite"
      : joinedBy === "invite"
        ? "Joined by invite"
        : "Joined"
  } ${day(createdAt)}`;
const seen = ({ lastSeenAt }: Person) => `last seen ${day(lastSeenAt)}`;

/** Refusals of a withdrawal that say more than this screen knew. */
const OUTDATED = ["invite_used", "not_found", "admin_only"];

interface Shared extends SecretLink {
  title: string;
}

/**
 * For the admin: letting people in, and back in. Never their training. Whether
 * this is one is for the server to say, in this visit. Anyone else who types
 * the address ends up in Settings, without having seen a thing.
 */
export function PeoplePage() {
  const { accounts, view } = useAccounts();
  const { signedIn } = view.sync.link;
  const { me } = view;
  const isAdmin = me ? me.account.isAdmin : null;
  const nobody = view.ready && !signedIn;
  const asking = useFetched(() => accounts.refresh(), signedIn?.id ?? "");
  const online = useOnline();
  useEffect(() => {
    if (nobody || isAdmin === false) go("settings", undefined, true);
  }, [nobody, isAdmin]);
  if (isAdmin) return <People />;
  if (nobody || isAdmin === false) return null;
  return (
    <Page
      title={
        !asking.error
          ? "One moment"
          : online
            ? "Formline didn’t answer"
            : "You’re offline"
      }
      back={{ page: "settings", label: "Settings" }}
    >
      <Problem
        quiet
        text={asking.error && "Couldn’t load. Check your connection."}
        onRetry={() => void asking.reload()}
      />
    </Page>
  );
}

function People() {
  const { accounts, ask } = useAccounts();
  const signUps = useFetched(() => accounts.signUpSettings(), "sign-ups");
  const invites = useFetched(() => accounts.invites(), "invites");
  const people = useFetched(() => accounts.people(), "people");
  const shown = inOrder([signUps, invites, people].map(isSettled));
  // Not an admin any more, since this screen opened.
  const refused = [signUps, invites, people].some(
    ({ code }) => code === "admin_only",
  );
  useEffect(() => {
    if (refused) void accounts.refresh().catch(() => {});
  }, [accounts, refused]);
  const switching = useTask();
  const inviting = useTask();
  const withdrawing = useTask();
  const recovering = useTask();
  /** The invite that is being withdrawn. */
  const [leaving, setLeaving] = useState("");
  /** The person that a recovery link is for. */
  const [about, setAbout] = useState("");
  const [link, setLink] = useState<Shared | NewInvite | null>(null);
  const [pendingLink, setPendingLink] = useState<Shared | NewInvite | null>(
    null,
  );
  const openerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!pendingLink || inviting.busy || recovering.busy) return;
    // Focus the trigger once re-enabled so Sheet returns focus here on close.
    openerRef.current?.focus({ preventScroll: true });
    setPendingLink(null);
    setLink(pendingLink);
  }, [pendingLink, inviting.busy, recovering.busy]);

  /** An invite that was used means one more person, and one place less. */
  const reload = () =>
    Promise.all([signUps, invites, people].map((from) => from.reload()));
  const withdraw = async (id: string) => {
    try {
      await accounts.revokeInvite(id);
    } catch (cause) {
      // What is on screen is out of date. Without an answer nobody knows.
      if (cause instanceof AccountError && OUTDATED.includes(cause.code))
        await reload();
      throw cause;
    }
    await reload();
  };

  return (
    <Page title="Admin" back={{ page: "settings", label: "Settings" }}>
      <div className="ad-invite">
        <TaskButton
          className="ui-primary"
          busy={inviting.busy}
          doing="Creating invite…"
          onClick={(trigger) => {
            openerRef.current = trigger;
            void inviting.run(async () => {
              setPendingLink(await accounts.invite());
              await reload();
            });
          }}
        >
          <UserPlus size={18} strokeWidth={1.8} aria-hidden />
          Create invite
        </TaskButton>
        <p>Each link lets in one person, for 14 days.</p>
        <Problem text={inviting.error} />
      </div>
      <Section title="New accounts">
        <div className="fl-card">
          <Loaded from={signUps} show={shown > 0} meanwhile={<SwitchToCome />}>
            {(settings) => (
              <>
                <Places {...settings} />
                <SwitchRow
                  title="Anyone can create an account"
                  note={
                    !settings.enabled
                      ? "Invite only."
                      : settings.accounts >= settings.maxAccounts
                        ? "Full, so invite only."
                        : "No invite needed."
                  }
                  checked={settings.enabled}
                  busy={switching.busy}
                  onChange={(on) =>
                    void switching.run(async () =>
                      signUps.set(await accounts.allowSignUps(on)),
                    )
                  }
                />
              </>
            )}
          </Loaded>
          <Problem text={switching.error} />
        </div>
      </Section>
      {shown > 0 && (
        <Section title="Invites">
          <div className="fl-card">
            <Loaded from={invites} show={shown > 1}>
              {(all) => {
                const open = all.filter(({ status }) => status === "open");
                const past = all.filter(({ status }) => status !== "open");
                return (
                  <>
                    <ul className="fl-list" aria-label="Open invites">
                      {open.map((invite) => {
                        const made = `Made ${moment(Date.parse(invite.createdAt))}`;
                        return (
                          <Item
                            key={invite.id}
                            icon={<Clock {...ICON} />}
                            title="Waiting"
                            detail={
                              <>
                                {made},{" "}
                                <span>until {day(invite.expiresAt)}</span>
                              </>
                            }
                          >
                            <TaskButton
                              className="ui-quiet ac-danger"
                              label={`Withdraw the invite. ${made}`}
                              busy={withdrawing.busy && leaving === invite.id}
                              doing="Withdrawing…"
                              disabled={inviting.busy || withdrawing.busy}
                              onClick={() =>
                                ask({
                                  title: "Withdraw this invite?",
                                  body: `${made}. Its link stops working for good.`,
                                  action: "Withdraw invite",
                                  danger: true,
                                  onConfirm: () => {
                                    setLeaving(invite.id);
                                    void withdrawing.run(() =>
                                      withdraw(invite.id),
                                    );
                                  },
                                })
                              }
                            >
                              Withdraw
                            </TaskButton>
                          </Item>
                        );
                      })}
                      {!open.length && (
                        <li className="ac-empty">No invites waiting.</li>
                      )}
                    </ul>
                    {past.length > 0 && (
                      <div className="ac-ruled">
                        <ShortList
                          label="Past invites"
                          many="past invites"
                          all={past}
                          empty=""
                        >
                          {(invite) => <Past key={invite.id} {...invite} />}
                        </ShortList>
                      </div>
                    )}
                  </>
                );
              }}
            </Loaded>
            <Problem text={withdrawing.error} />
          </div>
        </Section>
      )}
      {shown > 1 && (
        <Section title="People">
          <div className="fl-card">
            <Loaded from={people} show={shown > 2}>
              {(all) => (
                <ul className="fl-list" aria-label="People">
                  {all.map((person) => (
                    <Item
                      key={person.id}
                      title={
                        person.isAdmin
                          ? `${person.displayName} (admin)`
                          : person.displayName
                      }
                      detail={
                        <>
                          {joined(person)}, <span>{seen(person)}</span>
                        </>
                      }
                    >
                      <TaskButton
                        className="ui-quiet"
                        label={`Recovery link for ${person.displayName}`}
                        busy={recovering.busy && about === person.id}
                        doing="Creating…"
                        disabled={recovering.busy}
                        onClick={(trigger) => {
                          openerRef.current = trigger;
                          setAbout(person.id);
                          ask({
                            title: `Let ${person.displayName} back in?`,
                            body: `${joined(person)}, ${seen(person)}. Anyone can choose any name, so check that this is the right person. The link lets whoever opens it into ${person.displayName}’s account, with their training. Send it only to them. They’ll see that you made it. It replaces any earlier link.`,
                            action: "Create recovery link",
                            onConfirm: () =>
                              void recovering.run(async () =>
                                setPendingLink({
                                  ...(await accounts.recoveryLink(person.id)),
                                  title: `Recovery link for ${person.displayName}`,
                                }),
                              ),
                          });
                        }}
                      >
                        Recovery link
                      </TaskButton>
                    </Item>
                  ))}
                </ul>
              )}
            </Loaded>
            <Problem text={recovering.error} />
          </div>
        </Section>
      )}
      {link &&
        ("title" in link ? (
          <LinkSheet {...link} onClose={() => setLink(null)} />
        ) : (
          <InviteSheet invite={link} onClose={() => setLink(null)} />
        ))}
    </Page>
  );
}

const ICON = {
  className: "ad-icon",
  size: 16,
  strokeWidth: 1.8,
  "aria-hidden": true,
};

/** An invite that nobody can use any more, and why. */
function Past({ status, usedBy, createdAt, expiresAt }: Invite) {
  const made = `Made ${day(createdAt)}`;
  if (status === "used")
    return (
      <Item
        icon={<Check {...ICON} data-tone="good" />}
        title={
          usedBy ? `Used by ${usedBy.displayName}` : "Used, account deleted"
        }
        detail={made}
      />
    );
  return (
    <Item
      icon={<X {...ICON} />}
      title={status === "expired" ? "Expired" : "Withdrawn"}
      detail={
        status === "expired" ? (
          <>
            {made}, <span>ended {day(expiresAt)}</span>
          </>
        ) : (
          made
        )
      }
    />
  );
}

/** How full Formline is. Invited people count too, and can go past the end. */
const Places = ({
  accounts,
  maxAccounts,
}: Pick<SignUpSettings, "accounts" | "maxAccounts">) => (
  <div className="ad-places">
    <p>
      <b>{accounts}</b> of {maxAccounts} places used
    </p>
    <svg width="100%" height="4" aria-hidden>
      <rect width="100%" height="4" rx="2" />
      <rect
        width={`${Math.min(100, (accounts / maxAccounts) * 100)}%`}
        height="4"
        rx="2"
      />
    </svg>
  </div>
);

/** As high as what is to come, so nothing below it moves later. */
const SwitchToCome = () => (
  <>
    <div className="ad-places">
      <p role="status">
        <b aria-hidden>{"\u00a0"}</b>
        <span className="ac-late">Loading…</span>
      </p>
      <svg width="100%" height="4" aria-hidden>
        <rect width="100%" height="4" rx="2" />
      </svg>
    </div>
    <div className="ui-switch-row" data-busy>
      <span className="ui-row-text">
        <b>Anyone can create an account</b>
        <small>{"\u00a0"}</small>
      </span>
    </div>
  </>
);

/** Links are shown once: the server only keeps a hash. */
function LinkSheet({
  title,
  link,
  expiresAt,
  onClose,
}: Shared & { onClose: () => void }) {
  const text = useRef<HTMLParagraphElement>(null);
  const { error, run } = useTask();
  const canShare = "share" in navigator;
  return (
    <Sheet title={title} onClose={onClose}>
      <p className="ui-panel-text">
        Works once, until {moment(Date.parse(expiresAt))}. Copy it now. You
        won’t see it again.
      </p>
      <div className="ac-link-stack">
        <p className="ac-link" ref={text} data-testid="secret-link">
          {link}
        </p>
        {canShare && (
          <button
            className="ui-primary"
            onClick={() =>
              run(async () => {
                try {
                  await navigator.share({ title: "Formline", url: link });
                } catch (cause) {
                  // Closing the share sheet is not a failure.
                  if ((cause as Error).name !== "AbortError")
                    throw new Error("Sharing didn’t work. Copy the link.");
                }
              })
            }
          >
            <Share2 size={18} strokeWidth={1.8} aria-hidden />
            Share link
          </button>
        )}
        <CopyButton
          className={canShare ? "ui-secondary" : "ui-primary"}
          text={link}
          shown={text}
          run={run}
        >
          Copy link
        </CopyButton>
        <Problem text={error} />
      </div>
    </Sheet>
  );
}
