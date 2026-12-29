import { ChevronDown } from "lucide-react";
import type { Profile } from "../model";
import { Mark } from "../ui/marks";
import { MAX_DAYS } from "./edit";
import {
  MIN_DAYS,
  minuteOptions,
  setWeekdayMinutes,
  toggleWeekday,
  weekdays,
} from "./schedule";

const standardOptions = minuteOptions(60).map((n) => (
  <option key={n} value={n}>
    {n} min
  </option>
));

export const MinutesSelect = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (minutes: number) => void;
}) => (
  <span className="fs-minutes" data-press>
    <select
      value={value}
      aria-label={label}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {value >= 20 && value <= 120 && value % 5 === 0
        ? standardOptions
        : minuteOptions(value).map((n) => (
            <option key={n} value={n}>
              {n} min
            </option>
          ))}
    </select>
    <ChevronDown size={16} aria-hidden="true" />
  </span>
);

/** Real weekdays, each with its own time limit. */
export default function WeekFields({
  profile,
  onChange,
}: {
  profile: Profile;
  onChange: (profile: Profile) => void;
}) {
  const schedule = profile.schedule ?? [];
  return (
    <>
      <div className="ui-days fs-weekdays">
        <div
          className="ui-days-row"
          role="group"
          aria-label="Training weekdays"
        >
          {weekdays.map(([, short, name], i) => {
            const on = schedule.some((d) => d.weekday === i);
            const next = toggleWeekday(profile, i);
            return (
              <label className="ui-day" key={name}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!next}
                  aria-label={name}
                  onChange={() => next && onChange(next)}
                />
                <span className="ui-day-face" aria-hidden="true">
                  {short}
                  <Mark />
                </span>
              </label>
            );
          })}
        </div>
      </div>
      {(schedule.length === MIN_DAYS || schedule.length === MAX_DAYS) && (
        <p className="fs-note">
          {schedule.length === MIN_DAYS
            ? "Two days is the fewest. To move one, add the new day first."
            : "Six days is the most. To move one, remove a day first."}
        </p>
      )}
      <div className="fs-surface fs-week-times">
        {schedule.map((d) => {
          const name = weekdays[d.weekday][2];
          return (
            <div className="fs-tune-row" key={d.weekday}>
              <span>{name}</span>
              <MinutesSelect
                label={`${name} time limit`}
                value={d.minutes}
                onChange={(minutes) =>
                  onChange(setWeekdayMinutes(profile, d.weekday, minutes))
                }
              />
            </div>
          );
        })}
      </div>
    </>
  );
}
