import { Check, ChevronRight, TriangleAlert } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { volumeLevels, type Profile, type VolumeLevel } from "../model";
import { Notes } from "../notes";
import { defaultVolume } from "../planning/levels";
import type { RecentTraining } from "../planning/recent";
import type { VolumeOption } from "../planning/volume";
import { Mark } from "../ui/marks";
import {
  bestFittingLevel,
  cautionNotes,
  experienceNames,
  hasActiveRecent,
  loggedAriaLabel,
  minutesRange,
  peekVolumeOption,
  peekVolumeOptions,
  raiseMinutesLabel,
  volumeAriaLabel,
  volumeCacheKey,
  volumeMeta,
} from "./volume";
import { requestVolumeOption, requestVolumeOptions } from "./worker-client";

function OptionMetrics({ option }: { option: VolumeOption | null }) {
  if (!option) {
    return (
      <span className="fs-vol-metrics is-pending" aria-hidden="true">
        <span className="fs-vol-stat">
          <strong>—</strong>
          <span>sets/wk</span>
        </span>
        <span className="fs-vol-stat">
          <strong>—</strong>
          <span>min</span>
        </span>
      </span>
    );
  }
  return (
    <span className="fs-vol-metrics" aria-hidden="true">
      <span className="fs-vol-stat">
        {option.fits ? (
          <>
            <strong>{option.sets}</strong>
            <span>sets/wk</span>
          </>
        ) : (
          <>
            <strong>{option.planned}</strong>
            <span>of {option.sets} sets fit</span>
          </>
        )}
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

interface OptionsState {
  key: string;
  options: VolumeOption[] | null;
  failed: boolean;
}

interface LoggedState {
  key: string;
  option: VolumeOption | null;
  failed: boolean;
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
  const [announcement, setAnnouncement] = useState("");

  const activeLevel = profile.volume ?? defaultVolume(profile.experience);
  const defaultLevel = defaultVolume(profile.experience);
  const showLogged = !!logged && hasActiveRecent(profile, logged.sets);

  // Compute the 3 standard levels without logged overrides polluting them.
  const baseProfile = useMemo(
    () => (usingLogged ? { ...profile, recent: manualRecent } : profile),
    [profile, usingLogged, manualRecent],
  );
  const optionsKey = useMemo(() => volumeCacheKey(baseProfile), [baseProfile]);

  const loggedProfile = useMemo(
    () =>
      showLogged && logged
        ? { ...baseProfile, recent: { ...logged.sets } }
        : null,
    [showLogged, logged, baseProfile],
  );
  const loggedKey = useMemo(
    () =>
      loggedProfile ? `${activeLevel}:${volumeCacheKey(loggedProfile)}` : null,
    [loggedProfile, activeLevel],
  );

  // Instant cache hit avoids any calculating flash or main-thread work.
  const cachedOptions = peekVolumeOptions(baseProfile);
  const cachedLogged = loggedProfile
    ? peekVolumeOption(loggedProfile, activeLevel)
    : undefined;

  const [asyncOptions, setAsyncOptions] = useState<OptionsState | null>(null);
  const [asyncLogged, setAsyncLogged] = useState<LoggedState | null>(null);
  const optionsReqId = useRef(0);
  const loggedReqId = useRef(0);
  const latestOptionsKey = useRef(optionsKey);
  latestOptionsKey.current = optionsKey;
  const latestLoggedKey = useRef(loggedKey);
  latestLoggedKey.current = loggedKey;

  useEffect(() => {
    if (cachedOptions) return;
    const reqId = ++optionsReqId.current;
    const key = optionsKey;
    let active = true;
    requestVolumeOptions(baseProfile).then(
      (result) => {
        if (
          !active ||
          reqId !== optionsReqId.current ||
          key !== latestOptionsKey.current
        )
          return;
        setAsyncOptions({ key, options: result, failed: false });
      },
      () => {
        if (
          !active ||
          reqId !== optionsReqId.current ||
          key !== latestOptionsKey.current
        )
          return;
        setAsyncOptions({ key, options: null, failed: true });
      },
    );
    return () => {
      active = false;
    };
  }, [baseProfile, optionsKey, cachedOptions]);

  useEffect(() => {
    if (!loggedProfile || !loggedKey || cachedLogged) return;
    const reqId = ++loggedReqId.current;
    const key = loggedKey;
    let active = true;
    requestVolumeOption(loggedProfile, activeLevel).then(
      (result) => {
        if (
          !active ||
          reqId !== loggedReqId.current ||
          key !== latestLoggedKey.current
        )
          return;
        setAsyncLogged({ key, option: result, failed: false });
      },
      () => {
        if (
          !active ||
          reqId !== loggedReqId.current ||
          key !== latestLoggedKey.current
        )
          return;
        setAsyncLogged({ key, option: null, failed: true });
      },
    );
    return () => {
      active = false;
    };
  }, [loggedProfile, loggedKey, activeLevel, cachedLogged]);

  // Never display stale numbers from a previous input key.
  const options =
    cachedOptions ??
    (asyncOptions?.key === optionsKey ? asyncOptions.options : null);
  const optionsFailed =
    !cachedOptions && asyncOptions?.key === optionsKey && asyncOptions.failed;

  const loggedOption =
    cachedLogged ??
    (loggedKey && asyncLogged?.key === loggedKey ? asyncLogged.option : null);
  const loggedPending =
    !!loggedKey &&
    !cachedLogged &&
    !(
      asyncLogged?.key === loggedKey &&
      (asyncLogged.option || asyncLogged.failed)
    );

  const calculating = (!options && !optionsFailed) || loggedPending;

  if (optionsFailed) {
    return (
      <p className="fs-note">
        Volume options can’t be estimated with these choices.
      </p>
    );
  }

  const selectedOption =
    usingLogged && loggedOption
      ? loggedOption
      : options
        ? (options.find((o) => o.level === activeLevel) ?? options[1])
        : null;
  const selectedLabel =
    usingLogged && loggedOption
      ? "Your logged training"
      : `${volumeMeta[activeLevel].name} volume`;
  const bestFit = options ? bestFittingLevel(options) : null;
  const showBestFit =
    !!bestFit &&
    !!selectedOption &&
    (usingLogged || bestFit.level !== selectedOption.level);

  const focusCheckedRadio = () => {
    requestAnimationFrame(() => {
      groupRef.current
        ?.querySelector<HTMLInputElement>('input[type="radio"]:checked')
        ?.focus({ preventScroll: true });
    });
  };

  return (
    <div className="fs-volume" aria-busy={calculating || undefined}>
      {calculating && (
        <p className="fs-vol-status" role="status" aria-live="polite">
          Calculating sets…
        </p>
      )}
      <div
        ref={groupRef}
        className="fs-surface fs-volume-list"
        role="radiogroup"
        aria-label="Training volume"
      >
        {volumeLevels.map((level) => {
          const option = options?.find((o) => o.level === level) ?? null;
          const checked = !usingLogged && activeLevel === level;
          const isDefault = option ? option.isDefault : level === defaultLevel;
          const meta = volumeMeta[level];
          const ariaLabel = option
            ? volumeAriaLabel(option, profile.experience)
            : `${meta.name}${
                isDefault
                  ? `, suggested for ${experienceNames[profile.experience]}`
                  : ""
              }. Calculating sets. ${meta.summary}`;
          return (
            <label className="ui-option fs-vol-option" key={level}>
              <input
                type="radio"
                name={groupName}
                value={level}
                checked={checked}
                aria-label={ariaLabel}
                onChange={() => {
                  setAnnouncement("");
                  onSelectLevel(level);
                }}
                onClick={() => {
                  // Clicking an already-checked default records a deliberate choice.
                  if (checked) onSelectLevel(level);
                }}
              />
              <span className="fs-vol-body">
                <span className="fs-vol-top">
                  <span className="fs-vol-head">
                    <b>{meta.name}</b>
                    {isDefault && (
                      <span className="fs-vol-tag" aria-hidden="true">
                        Suggested for {experienceNames[profile.experience]}
                      </span>
                    )}
                  </span>
                  <Mark shape="circle" />
                </span>
                <OptionMetrics option={option} />
                <small className="fs-vol-desc" aria-hidden="true">
                  {meta.summary}
                </small>
              </span>
            </label>
          );
        })}

        {showLogged && logged && (
          <label className="ui-option fs-vol-option is-logged">
            <input
              type="radio"
              name={groupName}
              value="logged"
              checked={usingLogged}
              aria-label={
                loggedOption
                  ? loggedAriaLabel(loggedOption, logged.weeks)
                  : `Start from my logged training, based on ${logged.weeks} weeks. Calculating sets.`
              }
              onChange={() => {
                setAnnouncement("");
                onSelectLogged();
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
                <Mark shape="circle" />
              </span>
              <OptionMetrics option={loggedOption} />
              <small className="fs-vol-desc" aria-hidden="true">
                Starts each muscle from the weekly sets you’ve been logging.
              </small>
            </span>
          </label>
        )}
      </div>

      {selectedOption && !selectedOption.fits && (
        <div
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
