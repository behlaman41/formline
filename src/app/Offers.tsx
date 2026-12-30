import { Check } from "lucide-react";
import { useMemo, useRef, type Ref } from "react";
import { Notes } from "../notes";
import { reviewVolume } from "../progression";
import type { Muscle, Offer } from "../model";
import { decide } from "../session";
import { StatusAt, useStatusPlace } from "../ui/InlineStatus";
import { useApp } from "./context";
import { muscleName, plural } from "./data";
import { offerParts } from "./lineup";
import { Turn } from "./Targets";
import { unfoldSoon } from "./unfold";

/** They wait while a workout is open. */
export function useReview() {
  const { state } = useApp();
  const closed = !!state.active || state.blockComplete;
  return useMemo(
    () => (closed ? { offers: [], holds: [] } : reviewVolume(state)),
    [closed, state],
  );
}

export const Offers = () => <OfferList review={useReview()} />;

/** Set changes never happen without an answer here. */
export function OfferList({
  review: { offers, holds },
  heading,
}: {
  review: ReturnType<typeof useReview>;
  /** For a screen that leads here from further up. */
  heading?: Ref<HTMLHeadingElement>;
}) {
  const { state, act } = useApp();
  const said = useStatusPlace();
  /** Every offer seen on this visit, in the order it was made. */
  const seen = useRef(new Map<Muscle, Offer>());
  const answers = useRef(new Map<Muscle, string>());
  const open = new Set(offers.map((offer) => offer.id));
  for (const offer of offers) seen.current.set(offer.muscle, offer);
  // An answered one keeps its place until the next visit, so the next pair of
  // buttons never moves under the thumb that just used this one.
  const shown = [...seen.current.values()].filter(
    ({ id }) => open.has(id) || state.resolved.includes(id),
  );
  if (state.active || state.blockComplete) return null;
  if (!shown.length && !holds.length) return null;

  const answer = (offer: Offer, from: number | undefined, accept: boolean) => {
    const { muscle, delta } = offer;
    const label = muscleName(muscle).toLowerCase();
    // Short enough for one line beside Undo. The lift is named right above.
    const text = from
      ? accept
        ? `Now ${plural(from + delta, "set")}`
        : `Kept ${plural(from, "set")}`
      : accept
        ? `${delta > 0 ? "Added" : "Removed"} one ${label} set`
        : `Kept ${label} sets as they are`;
    answers.current.set(muscle, text);
    act(text, (s) => decide(s, offer, accept), undefined, `offer:${muscle}`);
  };
  return (
    <>
      {shown.length > 0 && (
        <section className="fl-section" aria-label="Suggested set changes">
          <div className="fl-section-head">
            <h2 ref={heading} tabIndex={-1}>
              Suggested set changes
            </h2>
          </div>
          <div className="fl-card">
            {shown.map((offer) => {
              const muscle = muscleName(offer.muscle);
              const parts = offerParts(offer.reason);
              const at = `offer:${offer.muscle}`;
              const waiting = open.has(offer.id);
              // Every offer returned by reviewVolume(state) applies to `state`
              // by definition of canApply(state, offer).
              return (
                <div
                  className="td-offer"
                  key={offer.muscle}
                  data-offer={offer.muscle}
                  role="group"
                  aria-label={muscle}
                >
                  <h3>
                    {parts?.change ??
                      `${muscle}: ${offer.delta > 0 ? "one more set available" : "try one fewer set"}`}
                  </h3>
                  <p>{parts?.why ?? offer.reason}</p>
                  <div className="td-answer">
                    {waiting ? (
                      <div className="td-pair">
                        <button
                          className="ui-secondary"
                          onClick={() => answer(offer, parts?.from, true)}
                        >
                          {offer.delta > 0 ? "Add one set" : "Remove one set"}
                        </button>
                        <button
                          className="ui-secondary"
                          onClick={() => answer(offer, parts?.from, false)}
                        >
                          {parts
                            ? `Keep ${plural(parts.from, "set")}`
                            : "Keep current plan"}
                        </button>
                      </div>
                    ) : (
                      said !== at && (
                        <p className="td-answered">
                          <Check size={16} strokeWidth={2.5} aria-hidden />
                          {answers.current.get(offer.muscle) ?? "Answered"}
                        </p>
                      )
                    )}
                    {/* With the buttons back, "Undone" is only worth hearing. */}
                    <StatusAt
                      at={at}
                      vacated
                      className={waiting ? "fl-sr" : ""}
                      returnTo={`[data-offer="${offer.muscle}"] button`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {holds.length > 0 && (
        <details className="td-fold">
          <summary onClick={unfoldSoon}>
            <span className="ui-row-text">
              <b>Why some sets stayed the same</b>
              <small>
                {holds.map((h) => muscleName(h.muscle)).join(" · ")}
              </small>
            </span>
            <Turn />
          </summary>
          <div className="nt-body">
            <Notes items={holds.map((h) => h.reason)} />
          </div>
        </details>
      )}
    </>
  );
}
