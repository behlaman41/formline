import type { Day } from "../model";
import { muscleName, setsPerMuscle } from "./data";
import { Section } from "./ui";

/** Sets a week for every muscle that has any, and what changed since the start. */
export function DirectSets({
  days,
  start,
  chosen,
}: {
  days: Day[];
  start: Day[];
  /** Someone built this week. It counts as the builder does. */
  chosen: boolean;
}) {
  const sets = [...setsPerMuscle(days, chosen)].sort((a, b) => b[1] - a[1]);
  const first = setsPerMuscle(start, chosen);
  const most = Math.max(...sets.map(([, n]) => n));
  return (
    <Section title="Direct sets per week">
      {sets.length ? (
        <ul className="fl-card pl-muscles">
          {sets.map(([muscle, count]) => {
            const delta = count - (first.get(muscle) ?? 0);
            return (
              <li key={muscle}>
                <span>{muscleName(muscle)}</span>
                <span className="pl-meter" aria-hidden>
                  <span style={{ width: `${(count / most) * 100}%` }} />
                </span>
                <span className="fl-num">
                  {count}
                  {delta !== 0 && (
                    <small>
                      {" "}
                      {delta > 0 ? "up" : "down"} {Math.abs(delta)}
                    </small>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="fl-hint">No muscle gets direct sets this week.</p>
      )}
    </Section>
  );
}
