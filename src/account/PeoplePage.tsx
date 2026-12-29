import { Check, Copy, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dateText } from "../app/data";
import { go } from "../app/route";
import { Page, Section, Sheet } from "../app/ui";
import { SwitchRow } from "../ui/marks";
import "./account.css";
import type { Person, SecretLink } from "./client";
import { useAccounts, useFetched, useTask } from "./context";
import { isSettled, Item, Loaded, Problem, TaskButton, inOrder } from "./parts";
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

interface Shared extends SecretLink {
  title: string;
}

/** For the admin: letting people in, and back in. Never their training. */
export function PeoplePage() {
  const { view } = useAccounts();
  const isAdmin = view.sync.link.signedIn?.isAdmin ?? false;
  useEffect(() => {
    if (view.ready && !isAdmin) go("settings", undefined, true);
  }, [isAdmin, view.ready]);
  return isAdmin ? <People /> : null;
}

function People() {
  const { accounts, ask } = useAccounts();
  const signUps = useFetched(() => accounts.signUpSettings(), "sign-ups");
  const invites = useFetched(() => accounts.invites(), "invites");
  const people = useFetched(() => accounts.people(), "people");
  const shown = inOrder([signUps, invites, people].map(isSettled));
  const switching = useTask();
  const inviting = useTask();
  const withdrawing = useTask();
  const recovering = useTask();
  /** The invite or the person that a request is about. */
  const [about, setAbout] = useState("");
  const [link, setLink] = useState<Shared | null>(null);
  const [pendingLink, setPendingLink] = useState<Shared | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!pendingLink || inviting.busy || recovering.busy) return;
    // Focus the trigger once re-enabled so Sheet returns focus here on close.
    openerRef.current?.focus({ preventScroll: true });
    setPendingLink(null);
    setLink(pendingLink);
  }, [pendingLink, inviting.busy, recovering.busy]);

  return (
    <Page
      title="Invites and people"
      back={{ page: "settings", label: "Settings" }}
    >
      <Section title="New accounts">
        <div className="fl-card">
          <Loaded from={signUps} show={shown > 0} meanwhile={<SwitchToCome />}>
            {({ enabled, accounts: count, maxAccounts }) => (
              <SwitchRow
                title="Anyone can create an account"
                note={`${count} of ${maxAccounts} ${maxAccounts === 1 ? "account" : "accounts"}. ${
                  !enabled
                    ? "Invite only."
                    : count >= maxAccounts
                      ? "Full, so invite only."
                      : "No invite needed."
                }`}
                checked={enabled}
                busy={switching.busy}
                onChange={(on) =>
                  void switching.run(async () => {
                    await accounts.allowSignUps(on);
                    await signUps.reload();
                  })
                }
              />
            )}
          </Loaded>
          <Problem text={switching.error} />
        </div>
      </Section>
      {shown > 0 && (
        <Section title="Invites">
          <p className="ac-over">
            Each link works once, until its date or until you withdraw it.
            Invites also work when sign-ups are off or Formline is full.
          </p>
          <div className="fl-card">
            <TaskButton
              className="ac-row is-action"
              busy={inviting.busy}
              doing="Creating invite…"
              onClick={(trigger) => {
                openerRef.current = trigger;
                void inviting.run(async () => {
                  setPendingLink({
                    ...(await accounts.invite()),
                    title: "Invite link",
                  });
                  await invites.reload();
                });
              }}
            >
              Create invite
            </TaskButton>
            <Problem text={inviting.error || withdrawing.error} />
            <Loaded from={invites} show={shown > 1}>
              {(all) => {
                const open = all.filter(({ status }) => status === "open");
                return (
                  <ul className="fl-list ac-ruled" aria-label="Open invites">
                    {open.map((invite) => {
                      const made = `Made ${moment(Date.parse(invite.createdAt))}`;
                      return (
                        <Item
                          key={invite.id}
                          title={made}
                          detail={`Not used yet. Works until ${day(invite.expiresAt)}`}
                        >
                          <TaskButton
                            className="ui-quiet ac-danger"
                            label={`Withdraw the invite. ${made}`}
                            busy={withdrawing.busy && about === invite.id}
                            doing="Withdrawing…"
                            disabled={inviting.busy || withdrawing.busy}
                            onClick={() => {
                              setAbout(invite.id);
                              void withdrawing.run(async () => {
                                try {
                                  await accounts.revokeInvite(invite.id);
                                } finally {
                                  await invites.reload();
                                }
                              });
                            }}
                          >
                            Withdraw
                          </TaskButton>
                        </Item>
                      );
                    })}
                    {!open.length && (
                      <li className="ac-empty">No open invites.</li>
                    )}
                  </ul>
                );
              }}
            </Loaded>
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
                            // It opens someone's account, so it is no plain next step.
                            danger: true,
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
      {link && <LinkSheet {...link} onClose={() => setLink(null)} />}
    </Page>
  );
}

/** As high as the switch with its note, so nothing below it moves later. */
const SwitchToCome = () => (
  <div className="ui-switch-row" data-busy>
    <span className="ui-row-text">
      <b>Anyone can create an account</b>
      <small>
        <span className="ui-switch-note" aria-hidden>
          10 of 50 accounts. No invite needed.
        </span>
        <span className="ui-switch-busy ac-late" role="status">
          Loading…
        </span>
      </small>
    </span>
  </div>
);

/** Links are shown once: the server only keeps a hash. */
function LinkSheet({
  title,
  link,
  expiresAt,
  onClose,
}: Shared & { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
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
        <button
          className={canShare ? "ui-secondary" : "ui-primary"}
          onClick={() =>
            run(async () => {
              try {
                await navigator.clipboard.writeText(link);
              } catch {
                // Ready for the system's own Copy.
                getSelection()?.selectAllChildren(text.current!);
                throw new Error(
                  "Copying didn’t work. The link is selected, so copy it from there.",
                );
              }
              setCopied(true);
            })
          }
        >
          {copied ? (
            <Check size={18} strokeWidth={2.25} aria-hidden />
          ) : (
            <Copy size={18} strokeWidth={1.8} aria-hidden />
          )}
          {copied ? "Copied" : "Copy link"}
        </button>
        <Problem text={error} />
      </div>
    </Sheet>
  );
}
