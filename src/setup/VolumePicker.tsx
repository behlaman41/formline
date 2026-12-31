import { ChevronRight, TriangleAlert } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { volumeLevels, type Profile, type VolumeLevel } from "../model";
import { Notes } from "../notes";
import { defaultVolume } from "../planning/levels";
import type { RecentTraining } from "../planning/recent";
import type { VolumeOption } from "../planning/volume";
import { Mark } from "../ui/marks";
import { muscleNames } from "./edit";
import {
  bestFittingLevel,
  cautionNotes,
  experienceNames,
  hasActiveRecent,
  loggedAriaLabel,
  minutesRange,
  noExtraSetsLabel,
  orderedShort,
  peekVolumeOption,
  peekVolumeOptions,
  raiseMinutesLabel,
  volumeAriaLabel,
  volumeCacheKey,
  volumeMeta,
} from "./volume";
import { requestVolumeOption, requestVolumeOptions } from "./worker-client";

function shortSummary(option: VolumeOption, profile: Profile): string {
  const list = orderedShort(option, profile);
  if (list.length === 1) {
    const [s] = list;
    return `${s.focus ? "Focus · " : ""}${muscleNames[s.muscle]} · ${s.planned} of ${s.target} sets`;
  }
  if (list.length === 2) {
    const [a, b] = list;
    const prefix = a.focus ? "Focus · " : "";
    return `${prefix}${muscleNames[a.muscle]} ${a.planned}/${a.target}, ${muscleNames[b.muscle]} ${b.planned}/${b.target}`;
  }
  if (list.length > 2) {
    const [a] = list;
    const prefix = a.focus ? "Focus · " : "";
    return `${prefix}${muscleNames[a.muscle]} · ${a.planned} of ${a.target} and ${list.length - 1} more`;
  }
  return option.extraMinutes !== null
    ? `Add ${option.extraMinutes} min per workout`
    : "Needs more training days";
}

function OptionMetrics({
  option,
  profile,
  noExtra,
}: {
  option: VolumeOption | null;
  profile: Profile;
  noExtra?: string | null;
}) {
  if (!option) {
    return (
      <span className="fs-vol-metrics is-pending" aria-hidden="true">
        <strong>—</strong> sets · <strong>—</strong> min
      </span>
    );
  }
  return (
    <>
      <span className="fs-vol-metrics" aria-hidden="true">
        {option.fits ? (
          <>
            <strong>{option.sets}</strong> sets ·{" "}
            <strong>{minutesRange(option)}</strong> min
          </>
        ) : (
          <>
            <strong>{option.planned}</strong> of <strong>{option.sets}</strong>{" "}
            sets fit · <strong>{minutesRange(option)}</strong> min
          </>
        )}
      </span>
      {!option.fits && (
        <span className="fs-vol-short" aria-hidden="true">
          <TriangleAlert size={14} strokeWidth={2.2} />
          <span>{noExtra ?? shortSummary(option, profile)}</span>
        </span>
      )}
    </>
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
  suggestedLevel,
  manualRecent,
  logged,
  usingLogged,
  scrollContainer,
  onShortfallChange,
  onCalculatingChange,
  onSelectLevel,
  onSelectLogged,
  onApplyMinutes,
  onEditTime,
}: {
  profile: Profile;
  suggestedLevel?: VolumeLevel;
  manualRecent: Profile["recent"];
  logged: RecentTraining | null;
  usingLogged: boolean;
  scrollContainer?: RefObject<HTMLDivElement | null>;
  onShortfallChange?: (summary: string | null) => void;
  onCalculatingChange?: (busy: boolean) => void;
  onSelectLevel: (level: VolumeLevel) => void;
  onSelectLogged: () => void;
  onApplyMinutes: (extraMinutes: number) => void;
  onEditTime: () => void;
}) {
  const groupName = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const selectedCardRef = useRef<HTMLLabelElement | null>(null);
  const cautionRef = useRef<HTMLDivElement | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const activeLevel = profile.volume ?? defaultVolume(profile.experience);
  const defaultLevel = suggestedLevel ?? defaultVolume(profile.experience);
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
  const cachedOptions = useMemo(
    () => peekVolumeOptions(baseProfile),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [optionsKey],
  );
  const cachedLogged = useMemo(
    () =>
      loggedProfile ? peekVolumeOption(loggedProfile, activeLevel) : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loggedKey],
  );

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

  useEffect(() => {
    onCalculatingChange?.(calculating);
    return () => onCalculatingChange?.(false);
  }, [calculating, onCalculatingChange]);

  const selectedOption =
    usingLogged && loggedOption
      ? loggedOption
      : options
        ? (options.find((o) => o.level === activeLevel) ?? options[1])
        : null;
  const selectedName =
    usingLogged && loggedOption
      ? "Logged training"
      : volumeMeta[activeLevel].name;
  const selectedLabel =
    usingLogged && loggedOption
      ? "Your logged training"
      : `${volumeMeta[activeLevel].name} volume`;

  const selectedShort = useMemo(
    () =>
      selectedOption && !selectedOption.fits
        ? orderedShort(selectedOption, profile)
        : [],
    [selectedOption, profile],
  );

  const shortfallSummary = useMemo(() => {
    if (!selectedOption || selectedOption.fits) return null;
    const first = selectedShort[0];
    if (first && (selectedShort.length === 1 || first.focus)) {
      const more =
        selectedShort.length > 1 ? ` + ${selectedShort.length - 1} more` : "";
      return `${selectedName} · ${selectedOption.planned} of ${selectedOption.sets} sets fit · ${muscleNames[first.muscle]} ${first.planned}/${first.target}${more}`;
    }
    return `${selectedName} · ${selectedOption.planned} of ${selectedOption.sets} sets fit`;
  }, [selectedOption, selectedName, selectedShort]);

  // Report compact shortfall for the footer only while the source card and
  // caution panel are scrolled offscreen. Never auto-scroll on selection.
  useEffect(() => {
    if (!onShortfallChange) return;
    if (!shortfallSummary || typeof IntersectionObserver === "undefined") {
      onShortfallChange(null);
      return;
    }
    const targets: HTMLElement[] = [];
    if (selectedCardRef.current) targets.push(selectedCardRef.current);
    if (cautionRef.current) targets.push(cautionRef.current);
    if (!targets.length) {
      onShortfallChange(null);
      return;
    }
    const visible = new Set<Element>(targets);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target);
          else visible.delete(entry.target);
        }
        onShortfallChange(visible.size === 0 ? shortfallSummary : null);
      },
      {
        root: scrollContainer?.current ?? null,
        threshold: 0.15,
      },
    );
    for (const target of targets) observer.observe(target);
    return () => {
      observer.disconnect();
      onShortfallChange(null);
    };
  }, [
    shortfallSummary,
    activeLevel,
    usingLogged,
    scrollContainer,
    onShortfallChange,
  ]);

  if (optionsFailed) {
    return (
      <p className="fs-note">
        Volume options can’t be estimated with these choices.
      </p>
    );
  }

  const bestFit = options ? bestFittingLevel(options) : null;
  const showBestFit =
    !!bestFit &&
    !!selectedOption &&
    (usingLogged || bestFit.level !== selectedOption.level);
  const notes =
    selectedOption && !selectedOption.fits
      ? cautionNotes(selectedOption, selectedLabel, profile)
      : [];

  const focusCheckedRadio = () => {
    requestAnimationFrame(() => {
      groupRef.current
        ?.querySelector<HTMLInputElement>('input[type="radio"]:checked')
        ?.focus({ preventScroll: true });
    });
  };

  return (
    <div className="fs-volume" aria-busy={calculating || undefined}>
      <div
        ref={groupRef}
        className="fs-surface fs-volume-list"
        role="radiogroup"
        aria-label="Training volume"
      >
        {volumeLevels.map((level) => {
          const option = options?.find((o) => o.level === level) ?? null;
          const checked = !usingLogged && activeLevel === level;
          const isDefault = level === defaultLevel;
          const meta = volumeMeta[level];
          const noExtra = noExtraSetsLabel(option, options, profile);
          const ariaLabel = option
            ? volumeAriaLabel(
                { ...option, isDefault },
                profile.experience,
                noExtra,
              )
            : `${meta.name}${
                isDefault
                  ? `, suggested for ${experienceNames[profile.experience]}`
                  : ""
              }. Calculating sets.`;
          return (
            <label
              className="ui-option fs-vol-option"
              key={level}
              ref={checked ? selectedCardRef : undefined}
            >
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
                        · Suggested
                      </span>
                    )}
                  </span>
                  <Mark shape="circle" />
                </span>
                <OptionMetrics
                  option={option}
                  profile={profile}
                  noExtra={noExtra}
                />
              </span>
            </label>
          );
        })}

        {showLogged && logged && (
          <label
            className="ui-option fs-vol-option is-logged"
            ref={usingLogged ? selectedCardRef : undefined}
          >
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
                    · {logged.weeks} weeks
                  </span>
                </span>
                <Mark shape="circle" />
              </span>
              <OptionMetrics option={loggedOption} profile={profile} />
            </span>
          </label>
        )}
      </div>

      {selectedOption && !selectedOption.fits && (
        <div
          ref={cautionRef}
          className="fs-vol-caution"
          role="region"
          aria-label="Volume time warning"
        >
          <h3 className="fs-vol-caution-head">
            To fit all {selectedOption.sets} sets
          </h3>
          {notes.length > 0 && <Notes caution items={notes} />}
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
            {selectedOption.extraMinutes === null && (
              <button type="button" className="fs-vol-fix" onClick={onEditTime}>
                <span>Change days and time</span>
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
                  Use {volumeMeta[bestFit.level].name} ({bestFit.sets} sets)
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}
          </div>
          {selectedShort.length > 2 && (
            <details className="fs-vol-detail">
              <summary>
                <span>See all {selectedShort.length} short muscles</span>
                <ChevronRight size={16} aria-hidden="true" />
              </summary>
              <ul className="fs-vol-short-list">
                {selectedShort.map((s) => (
                  <li key={s.muscle}>
                    <span>
                      {muscleNames[s.muscle]}
                      {s.focus && <em> · Focus</em>}
                    </span>
                    <b>
                      {s.planned} of {s.target} sets
                    </b>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <details className="fs-vol-how">
        <summary>
          <span>How volume works</span>
          <ChevronRight size={18} aria-hidden="true" />
        </summary>
        <dl className="fs-vol-guide">
          {volumeLevels.map((level) => (
            <div key={level}>
              <dt>{volumeMeta[level].name}</dt>
              <dd>{volumeMeta[level].summary}</dd>
            </div>
          ))}
          {showLogged && (
            <div>
              <dt>Logged training</dt>
              <dd>
                Starts each muscle from the weekly sets you’ve been logging.
              </dd>
            </div>
          )}
        </dl>
      </details>

      {announcement && (
        <p className="fs-sr" role="status" aria-live="polite">
          {announcement}
        </p>
      )}
    </div>
  );
}
