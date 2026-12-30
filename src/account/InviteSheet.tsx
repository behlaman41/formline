import { MessageCircle, Share2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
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
import { CopyButton, Problem } from "./parts";
import { moment } from "./words";

/** One invite as a message, with three ways to send it. */
export function InviteSheet({
  invite: { link, expiresAt },
  onClose,
}: {
  invite: NewInvite;
  onClose: () => void;
}) {
  const [words, setWords] = useState(lastWords);
  const field = useRef<HTMLTextAreaElement>(null);
  const shown = useRef<HTMLParagraphElement>(null);
  const { error, run } = useTask();
  const message = messageOf(words, link);
  const canShare = "share" in navigator;

  // As high as its words, so the message reads as one, down to the link.
  useLayoutEffect(() => {
    const node = field.current!;
    const fit = () => {
      node.style.height = "0";
      node.style.height = `${node.scrollHeight}px`;
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [words]);

  const write = (next: string) => {
    setWords(next);
    keepWords(next);
  };

  return (
    <Sheet
      title="Send invite"
      onClose={onClose}
      footer={
        <div className="ad-send">
          <Problem text={error} />
          <a
            className="ui-primary"
            href={whatsApp(message)}
            target="_blank"
            rel="noopener noreferrer"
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
                  void run(async () => {
                    try {
                      // Only text: some apps add an address of its own twice.
                      await navigator.share({ text: message });
                    } catch (cause) {
                      // Closing the share sheet is not a failure.
                      if ((cause as Error).name !== "AbortError")
                        throw new Error(
                          "Sharing didn’t work. Copy the message.",
                        );
                    }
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
              run={run}
            >
              Copy
            </CopyButton>
          </div>
        </div>
      }
    >
      <p className="ad-note">
        For one person, until {moment(Date.parse(expiresAt))}. Send it now: the
        link can’t be shown again later.
      </p>
      <div className="ad-message">
        <textarea
          ref={field}
          aria-label="Message"
          value={words}
          rows={1}
          maxLength={2000}
          onChange={(event) => write(event.target.value)}
        />
        <p ref={shown} data-testid="secret-link">
          {link}
        </p>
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
