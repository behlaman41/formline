import { ChevronRight } from "lucide-react";
import type { Session } from "../model";
import { plural, sessionStats } from "./data";
import { go } from "./route";
import "./open-workout.css";

/**
 * Above the tabs, wherever someone looks while a workout is open: it is still
 * there, and this leads back into it. Today says the same in its own words.
 */
export function OpenWorkout({ session }: { session: Session }) {
  const { logged, planned } = sessionStats(session);
  return (
    <button type="button" className="fl-open" onClick={() => go("workout")}>
      <span className="fl-open-text">
        <strong>{session.name}</strong>{" "}
        <small>
          In progress · {logged} of {plural(planned, "set")}
        </small>
      </span>{" "}
      <span className="fl-open-go">
        Resume
        <ChevronRight size={18} strokeWidth={2} aria-hidden />
      </span>
    </button>
  );
}
