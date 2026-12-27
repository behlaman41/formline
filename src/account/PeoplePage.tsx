import { Check, Copy, Share2, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dateText } from "../app/data";
import { go } from "../app/route";
import { Page, Section, Sheet } from "../app/ui";
import "./account.css";
import type { SecretLink } from "./client";
import { useAccounts, useFetched, useTask } from "./context";
import { Item, Problem } from "./parts";
import { moment } from "./words";

const day = (iso: string) => dateText(Date.parse(iso));

interface Shared extends SecretLink {
  title: string;
  text: string;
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
  const invites = useFetched(() => accounts.invites(), "invites");
  const people = useFetched(() => accounts.people(), "people");
  const inviting = useTask();
  const recovering = useTask();
  const [link, setLink] = useState<Shared | null>(null);
  const [pendingLink, setPendingLink] = useState<Shared | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const open = invites.data?.filter(({ status }) => status === "open") ?? [];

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
      <Section title="Invites">
        <div className="fl-card">
          <div className="ac-card-foot is-top">
            <button
              className="fl-primary"
              disabled={inviting.busy}
              onClick={(event) => {
                openerRef.current = event.currentTarget;
                void inviting.run(async () => {
                  setPendingLink({
                    ...(await accounts.invite()),
                    title: "Invite link",
                    text: "It lets one person make an account.",
                  });
                  await invites.reload();
                });
              }}
            >
              <UserPlus size={17} strokeWidth={2} aria-hidden />
              Create invite link
            </button>
            <Problem text={inviting.error || invites.error} />
          </div>
          <ul className="fl-list" aria-label="Open invites">
            {open.map((invite) => (
              <Item
                key={invite.id}
                title={`Made ${moment(Date.parse(invite.createdAt))}`}
                detail={`Not used yet. Works until ${day(invite.expiresAt)}`}
              >
                <button
                  className="fl-link ac-link-danger"
                  disabled={inviting.busy}
                  onClick={() =>
                    inviting.run(async () => {
                      try {
                        await accounts.revokeInvite(invite.id);
                      } finally {
                        await invites.reload();
                      }
                    })
                  }
                >
                  Withdraw
                </button>
              </Item>
            ))}
            {invites.data && !open.length && (
              <li className="ac-empty-item">No open invites.</li>
            )}
          </ul>
        </div>
      </Section>
      <Section title="People">
        <div className="fl-card">
          <ul className="fl-list" aria-label="People">
            {people.data?.map((person) => (
              <Item
                key={person.id}
                title={
                  <>
                    {person.displayName}
                    {person.isAdmin && (
                      <span className="ac-role-tag"> (admin)</span>
                    )}
                  </>
                }
                detail={`Joined ${day(person.createdAt)}, last seen ${day(person.lastSeenAt)}`}
              >
                <button
                  className="fl-link"
                  aria-label={`Create recovery link for ${person.displayName}`}
                  disabled={recovering.busy}
                  onClick={(event) => {
                    const trigger = event.currentTarget;
                    trigger.focus({ preventScroll: true });
                    openerRef.current = trigger;
                    ask({
                      title: `Let ${person.displayName} back in?`,
                      body: `The link lets whoever opens it into ${person.displayName}’s account, with their training. Send it only to them. They’ll see that you made it. It replaces any earlier link.`,
                      action: "Create recovery link",
                      onConfirm: () =>
                        void recovering.run(async () =>
                          setPendingLink({
                            ...(await accounts.recoveryLink(person.id)),
                            title: `Recovery link for ${person.displayName}`,
                            text: "It lets them make a new passkey for their account.",
                          }),
                        ),
                    });
                  }}
                >
                  Create recovery link
                </button>
              </Item>
            ))}
          </ul>
          {(recovering.error || people.error) && (
            <div className="ac-card-foot">
              <Problem text={recovering.error || people.error} />
            </div>
          )}
        </div>
      </Section>
      {link && <LinkSheet {...link} onClose={() => setLink(null)} />}
    </Page>
  );
}

/** Links are shown once: the server only keeps a hash. */
function LinkSheet({
  title,
  text,
  link,
  expiresAt,
  onClose,
}: Shared & { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const { error, run } = useTask();
  const canShare = "share" in navigator;
  return (
    <Sheet title={title} onClose={onClose}>
      <p className="fl-sheet-note">
        {text} It works once, until {moment(Date.parse(expiresAt))}. Copy it
        now: it can’t be shown again.
      </p>
      <div className="fl-stack">
        <div className="ac-link-box">
          <p className="ac-link" data-testid="secret-link">
            {link}
          </p>
        </div>
        {canShare && (
          <button
            className="fl-primary"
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
            <Share2 size={17} strokeWidth={2} aria-hidden />
            Share link
          </button>
        )}
        <button
          className={canShare ? "fl-secondary" : "fl-primary"}
          onClick={() =>
            run(async () => {
              try {
                await navigator.clipboard.writeText(link);
              } catch {
                throw new Error(
                  "Copying didn’t work. Select the link and copy it.",
                );
              }
              setCopied(true);
            })
          }
        >
          {copied ? (
            <Check size={17} strokeWidth={2.4} aria-hidden />
          ) : (
            <Copy size={17} strokeWidth={2} aria-hidden />
          )}
          {copied ? "Copied" : "Copy link"}
        </button>
        <Problem text={error} />
      </div>
    </Sheet>
  );
}
