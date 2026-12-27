import { Notes } from "../notes";
import { canApply, reviewVolume } from "../progression";
import { decide } from "../session";
import { useApp } from "./context";
import { muscleName } from "./data";
import { Chevron } from "./Screen";
import { Section } from "./ui";

/** Set changes never happen without an answer here. */
export function Offers() {
  const { state, act } = useApp();
  if (state.active || state.blockComplete) return null;
  const { offers, holds } = reviewVolume(state);
  if (!offers.length && !holds.length) return null;
  return (
    <>
      {offers.length > 0 && (
        <Section title="Your call" hint="Nothing changes until you choose">
          <div className="fl-card">
            {offers.map((offer) => {
              const muscle = muscleName(offer.muscle);
              const fits = canApply(state, offer);
              return (
                <div
                  className="fl-offer"
                  key={offer.id}
                  role="group"
                  aria-label={muscle}
                >
                  <h3>
                    {muscle}:{" "}
                    {offer.delta > 0
                      ? "one more set available"
                      : "try one fewer set"}
                  </h3>
                  <p>{offer.reason}</p>
                  {!fits && (
                    <p>
                      This no longer fits your plan, so it can’t be applied.
                    </p>
                  )}
                  <div className="fl-pair">
                    <button
                      className="fl-primary"
                      disabled={!fits}
                      onClick={() =>
                        act(
                          offer.delta > 0
                            ? `Added one ${muscle.toLowerCase()} set`
                            : `Removed one ${muscle.toLowerCase()} set`,
                          (s) => decide(s, offer, true),
                        )
                      }
                    >
                      {offer.delta > 0 ? "Add one set" : "Remove one set"}
                    </button>
                    <button
                      className="fl-secondary"
                      onClick={() =>
                        act(
                          `Kept ${muscle.toLowerCase()} sets as they are`,
                          (s) => decide(s, offer, false),
                        )
                      }
                    >
                      Keep current plan
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      )}
      {holds.length > 0 && (
        <details className="fl-card fl-target">
          <summary>
            <span className="fl-row-text">
              <strong>Why some sets stayed the same</strong>
              <span>{holds.map((h) => muscleName(h.muscle)).join(" · ")}</span>
            </span>
            <Chevron />
          </summary>
          <div className="nt-body">
            <Notes items={holds.map((h) => h.reason)} />
          </div>
        </details>
      )}
    </>
  );
}
