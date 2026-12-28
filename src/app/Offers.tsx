import { useMemo } from "react";
import { Notes } from "../notes";
import { reviewVolume } from "../progression";
import { decide } from "../session";
import { useApp } from "./context";
import { muscleName } from "./data";
import { Turn } from "./Targets";
import { Section } from "./ui";
import { unfold } from "./unfold";

/** Set changes never happen without an answer here. */
export function Offers() {
  const { state, act } = useApp();
  const active = !!state.active || state.blockComplete;
  const { offers, holds } = useMemo(
    () => (active ? { offers: [], holds: [] } : reviewVolume(state)),
    [active, state],
  );
  if (active || (!offers.length && !holds.length)) return null;
  return (
    <>
      {offers.length > 0 && (
        <Section title="Your call">
          <div className="fl-card">
            {offers.map((offer) => {
              const muscle = muscleName(offer.muscle);
              // Every offer returned by reviewVolume(state) applies to `state`
              // by definition of canApply(state, offer).
              return (
                <div
                  className="td-offer"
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
                  <div className="td-pair">
                    <button
                      className="ui-secondary"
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
                      className="ui-secondary"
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
        <details className="td-fold">
          <summary onClick={unfold}>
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
