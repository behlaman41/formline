import { MessageCircle, Share2 } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Sheet } from "../app/ui";
import type { NewInvite } from "./client";
import { useTask } from "./context";
import {
  FIRST_WORDS,
  keepWords,
  lastWords,
  messageOf,
  whatsApp,
} from "./invite";
import { CopyButton, LinkState, Problem, TaskButton } from "./parts";
import { noteSent, referenceOf, type Sent } from "./sent";
import { moment } from "./words";

/**
 * One invite, from its words to its way out. Opening this makes nothing. The
 * link is made by a button that says so, and one that nobody was given is not
 * left behind without a word.
 */
export function InviteSheet({
  create,
  withdraw,
  onClose,
}: {
  create: () => Promise<NewInvite>;
  /** Also shows it in the list. */
  withdraw: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const [words, setWords] = useState(lastWords);
  /** Whom it is for. Only the admin sees it, and only here. */
  const [whose, setWhose] = useState("");
  const [invite, setInvite] = useState<NewInvite | null>(null);
  const [sent, setSent] = useState<Sent>("no");
  /** The question about a link that nobody was given. */
  const [leaving, setLeaving] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const shown = useRef<HTMLParagraphElement>(null);
  const making = useTask();
  const sending = useTask();
  const taking = useTask();
  const canShare = "share" in navigator;
  const forId = useId();

  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);

  // As high as its words, so the message reads as one, down to the link.
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    const fit = () => {
      node.style.height = "0";
      node.style.height = `${node.scrollHeight}px`;
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [words, leaving]);

  const write = (next: string) => {
    setWords(next);
    keepWords(next);
  };
  const make = () =>
    void making.run(async () => {
      // What is shown from the tap on. The field waits for the answer.
      const made = await create();
      noteSent(made.id, "no", whose.trim());
      if (open.current) return setInvite(made);
      // Closed meanwhile, so nobody will ever see this link.
      await withdraw(made.id).catch(() => {});
    });
  const went = (how: Sent) => {
    noteSent(invite!.id, how);
    setSent(how);
  };

  if (invite && leaving)
    return (
      <Sheet
        view="leave"
        title="Close without sending?"
        // Dismissing a question changes nothing: the link is still there.
        onClose={() => setLeaving(false)}
        footer={
          <div className="ad-send">
            <TaskButton
              className="ui-danger"
              busy={taking.busy}
              doing="Withdrawing…"
              onClick={() =>
                void taking.run(async () => {
                  await withdraw(invite.id);
                  onClose();
                })
              }
            >
              Withdraw invite
            </TaskButton>
            <button
              type="button"
              className="ui-secondary"
              disabled={taking.busy}
              onClick={() => setLeaving(false)}
            >
              Back to the invite
            </button>
          </div>
        }
      >
        <Problem text={taking.error} />
        <p className="ui-panel-text">
          Nobody has this link yet, and it can’t be shown again after this.
          Withdraw it, and create a new one when you need it.
          {taking.error &&
            " If you leave it active, you can withdraw it later in the list."}
        </p>
        {/* Without a connection it is the only way out. It scrolls, because
            with large text three buttons are taller than a small screen. */}
        {taking.error && (
          <button type="button" className="ui-quiet ad-reset" onClick={onClose}>
            Close and leave it active
          </button>
        )}
      </Sheet>
    );

  const message = invite ? messageOf(words, invite.link) : "";
  return (
    <Sheet
      view={invite ? "send" : "write"}
      title={invite ? "Send invite" : "Create invite"}
      onClose={() => (invite && sent === "no" ? setLeaving(true) : onClose())}
      footer={
        !invite ? (
          <div className="ad-send">
            <Problem text={making.error} />
            <TaskButton
              className="ui-primary"
              busy={making.busy}
              doing="Creating link…"
              onClick={make}
            >
              Create link
            </TaskButton>
          </div>
        ) : (
          <div className="ad-send">
            <Problem text={sending.error} />
            <a
              className="ui-primary"
              href={whatsApp(message)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => went("whatsapp")}
            >
              <MessageCircle size={18} strokeWidth={1.8} aria-hidden />
              Send on WhatsApp
            </a>
            <div className={canShare ? "ad-pair" : undefined}>
              {canShare && (
                <button
                  type="button"
                  className="ui-secondary"
                  onClick={() =>
                    void sending.run(async () => {
                      try {
                        // Only text: some apps add an address of its own twice.
                        await navigator.share({ text: message });
                      } catch (cause) {
                        // Closing the share sheet is not a failure.
                        if ((cause as Error).name === "AbortError") return;
                        throw new Error(
                          "Sharing didn’t work. Copy the message.",
                        );
                      }
                      went("share");
                    })
                  }
                >
                  <Share2 size={18} strokeWidth={1.8} aria-hidden />
                  Share
                </button>
              )}
              <CopyButton
                className="ui-secondary"
                text={message}
                shown={shown}
                run={sending.run}
                onCopied={() => went("copy")}
              >
                Copy
              </CopyButton>
            </div>
          </div>
        )
      }
    >
      {invite ? (
        <>
          <LinkState sent={sent} />
          <p className="ad-note">
            {whose.trim()
              ? `For ${whose.trim()}`
              : `Invite ${referenceOf(invite.id, [])}. For one person`}
            , until {moment(Date.parse(invite.expiresAt))}. The link can’t be
            shown again later.
          </p>
        </>
      ) : (
        <>
          <p className="ad-note">
            The link lets in one person, for 14 days. There is none until you
            create it, and you send it yourself.
          </p>
          <label className="ac-field ad-for">
            For (optional)
            <input
              value={whose}
              readOnly={making.busy}
              maxLength={60}
              autoComplete="off"
              placeholder="Name"
              aria-describedby={forId}
              onChange={(event) => setWhose(event.target.value)}
            />
            <small id={forId}>
              Only you see this, in the list of invites on this device.
            </small>
          </label>
        </>
      )}
      <div className="ad-message">
        <textarea
          ref={field}
          aria-label="Message"
          value={words}
          rows={1}
          maxLength={2000}
          onChange={(event) => write(event.target.value)}
        />
        {invite ? (
          <p ref={shown} data-testid="secret-link" onCopy={() => went("copy")}>
            {invite.link}
          </p>
        ) : (
          <p className="is-to-come">The link goes here.</p>
        )}
      </div>
      {words !== FIRST_WORDS && (
        <button
          type="button"
          className="ui-quiet ad-reset"
          onClick={() => write(FIRST_WORDS)}
        >
          Use Formline’s wording
        </button>
      )}
    </Sheet>
  );
}
