import { Check, ChevronRight, TriangleAlert } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import type { Profile, VolumeLevel } from "../model";
import { Notes } from "../notes";
import { defaultVolume } from "../planning/levels";
import type { RecentTraining } from "../planning/recent";
import type { VolumeOption } from "../planning/volume";
import {
  bestFittingLevel,
  cachedVolumeOption,
  cachedVolumeOptions,
  cautionNotes,
  experienceNames,
  hasActiveRecent,
  loggedAriaLabel,
  minutesRange,
  raiseMinutesLabel,
  volumeAriaLabel,
  volumeMeta,
} from "./volume";

function OptionMetrics({ option }: { option: VolumeOption }) {
  return (
    <span className="fs-vol-metrics" aria-hidden="true">
      <span className="fs-vol-stat">
        <strong>{option.sets}</strong>
        <span>sets/wk</span>
      </span>
      <span className="fs-vol-stat">
        <strong>{minutesRange(option)}</strong>
        <span>min</span>
      </span>
      <span className={`fs-vol-fit ${option.fits ? "is-fits" : "is-short"}`}>
        {option.fits ? (
          <>
            <Check size={14} strokeWidth={2.6} />
            Fits
          </>
        ) : (
          <>
            <TriangleAlert size={14} strokeWidth={2.2} />
            {option.extraMinutes !== null
              ? `Needs +${option.extraMinutes} min`
              : "Needs more days"}
          </>
        )}
      </span>
    </span>
  );
}

export default function VolumePicker({
  profile,
  manualRecent,
  logged,
  usingLogged,
  onSelectLevel,
  onSelectLogged,
  onApplyMinutes,
  onEditTime,
}: {
  profile: Profile;
  manualRecent: Profile["recent"];
  logged: RecentTraining | null;
  usingLogged: boolean;
  onSelectLevel: (level: VolumeLevel) => void;
  onSelectLogged: () => void;
  onApplyMinutes: (extraMinutes: number) => void;
  onEditTime: () => void;
}) {
  const groupName = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const cautionRef = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState("");

  const activeLevel = profile.volume ?? defaultVolume(profile.experience);
  const showLogged = !!logged && hasActiveRecent(profile, logged.sets);

  // Compute the 3 standard levels without logged overrides polluting them.
  const baseProfile = useMemo(
    () => (usingLogged ? { ...profile, recent: manualRecent } : profile),
    [profile, usingLogged, manualRecent],
  );

  const options = useMemo(() => {
    try {
      return cachedVolumeOptions(baseProfile);
    } catch {
      return null;
    }
  }, [baseProfile]);

  const loggedOption = useMemo(() => {
    if (!showLogged || !logged) return null;
    try {
      return cachedVolumeOption(
        { ...baseProfile, recent: { ...logged.sets } },
        activeLevel,
      );
    } catch {
      return null;
    }
  }, [showLogged, logged, baseProfile, activeLevel]);

  if (!options) {
    return (
      <p className="fs-note">
        Volume options can’t be estimated with these choices.
      </p>
    );
  }

  const selectedOption =
    usingLogged && loggedOption
      ? loggedOption
      : (options.find((o) => o.level === activeLevel) ?? options[1]);
  const selectedLabel =
    usingLogged && loggedOption
      ? "Your logged training"
      : `${volumeMeta[selectedOption.level].name} volume`;
  const bestFit = bestFittingLevel(options);
  const showBestFit =
    !!bestFit && (usingLogged || bestFit.level !== selectedOption.level);

  const focusCheckedRadio = () => {
    requestAnimationFrame(() => {
      groupRef.current
        ?.querySelector<HTMLInputElement>('input[type="radio"]:checked')
        ?.focus({ preventScroll: true });
    });
  };

  const revealCaution = () => {
    requestAnimationFrame(() => {
      cautionRef.current?.scrollIntoView({
        block: "nearest",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    });
  };

  return (
    <div className="fs-volume">
      <div
        ref={groupRef}
        className="fs-surface fs-volume-list"
        role="radiogroup"
        aria-label="Training volume"
      >
        {options.map((option) => {
          const checked = !usingLogged && activeLevel === option.level;
          const meta = volumeMeta[option.level];
          return (
            <label className="fs-vol-option" key={option.level}>
              <input
                type="radio"
                name={groupName}
                value={option.level}
                checked={checked}
                aria-label={volumeAriaLabel(option, profile.experience)}
                onChange={() => {
                  setAnnouncement("");
                  onSelectLevel(option.level);
                  if (!option.fits) revealCaution();
                }}
                onClick={() => {
                  // Clicking an already-checked default records a deliberate choice.
                  if (checked) onSelectLevel(option.level);
                }}
              />
              <span className="fs-vol-body">
                <span className="fs-vol-top">
                  <span className="fs-vol-head">
                    <b>{meta.name}</b>
                    {option.isDefault && (
                      <span className="fs-vol-tag" aria-hidden="true">
                        Suggested for {experienceNames[profile.experience]}
                      </span>
                    )}
                  </span>
                  <i className="fs-vol-check" aria-hidden="true">
                    <Check size={13} strokeWidth={3} />
                  </i>
                </span>
                <OptionMetrics option={option} />
                <small className="fs-vol-desc" aria-hidden="true">
                  {meta.summary}
                </small>
              </span>
            </label>
          );
        })}

        {showLogged && logged && loggedOption && (
          <label className="fs-vol-option is-logged">
            <input
              type="radio"
              name={groupName}
              value="logged"
              checked={usingLogged}
              aria-label={loggedAriaLabel(loggedOption, logged.weeks)}
              onChange={() => {
                setAnnouncement("");
                onSelectLogged();
                if (!loggedOption.fits) revealCaution();
              }}
            />
            <span className="fs-vol-body">
              <span className="fs-vol-top">
                <span className="fs-vol-head">
                  <b>Start from my logged training</b>
                  <span className="fs-vol-tag" aria-hidden="true">
                    Based on {logged.weeks} weeks
                  </span>
                </span>
                <i className="fs-vol-check" aria-hidden="true">
                  <Check size={13} strokeWidth={3} />
                </i>
              </span>
              <OptionMetrics option={loggedOption} />
              <small className="fs-vol-desc" aria-hidden="true">
                Starts each muscle from the weekly sets you’ve been logging.
              </small>
            </span>
          </label>
        )}
      </div>

      {!selectedOption.fits && (
        <div
          ref={cautionRef}
          className="fs-vol-caution"
          role="region"
          aria-label="Volume time warning"
        >
          <Notes caution items={cautionNotes(selectedOption, selectedLabel)} />
          <div className="fs-vol-fixes">
            {selectedOption.extraMinutes !== null && (
              <button
                type="button"
                className="fs-vol-fix"
                onClick={() => {
                  const extra = selectedOption.extraMinutes!;
                  const label = raiseMinutesLabel(profile, extra);
                  onApplyMinutes(extra);
                  setAnnouncement(`${label}.`);
                  focusCheckedRadio();
                }}
              >
                <span>
                  {raiseMinutesLabel(profile, selectedOption.extraMinutes)}
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}
            {showBestFit && bestFit && (
              <button
                type="button"
                className="fs-vol-fix"
                onClick={() => {
                  onSelectLevel(bestFit.level);
                  setAnnouncement(
                    `Switched to ${volumeMeta[bestFit.level].name} volume.`,
                  );
                  focusCheckedRadio();
                }}
              >
                <span>
                  Use {volumeMeta[bestFit.level].name} ({bestFit.sets} sets/wk)
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}
            {selectedOption.extraMinutes === null && (
              <button type="button" className="fs-vol-fix" onClick={onEditTime}>
                <span>Change days and time</span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {announcement && (
        <p className="fs-sr" role="status" aria-live="polite">
          {announcement}
        </p>
      )}
    </div>
  );
}
