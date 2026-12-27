import { useEffect, useMemo, useRef, useState } from "react";
import type { Profile } from "../model";
import { SwitchRow } from "../ui/marks";
import { muscleNames } from "./edit";
import {
  peekVolumeCost,
  volumeCost,
  volumeCostCacheKey,
  type VolumeCost,
} from "./volume-cost";
import { requestVolumeCost } from "./worker-client";

export { volumeCost, type VolumeCost };

const signed = (n: number) => (n > 0 ? `+${n}` : n ? `−${-n}` : "0");

interface CostState {
  key: string;
  cost: VolumeCost | null;
  failed: boolean;
}

export default function OtherVolume({
  profile,
  onChange,
}: {
  profile: Profile;
  onChange: (on: boolean) => void;
}) {
  const costKey = useMemo(() => volumeCostCacheKey(profile), [profile]);
  const cached = peekVolumeCost(profile);
  const [asyncCost, setAsyncCost] = useState<CostState | null>(null);
  const reqIdRef = useRef(0);
  const latestKeyRef = useRef(costKey);
  latestKeyRef.current = costKey;

  useEffect(() => {
    if (cached) return;
    const reqId = ++reqIdRef.current;
    const key = costKey;
    let active = true;
    requestVolumeCost(profile).then(
      (result) => {
        if (
          !active ||
          reqId !== reqIdRef.current ||
          key !== latestKeyRef.current
        )
          return;
        setAsyncCost({ key, cost: result, failed: false });
      },
      () => {
        if (
          !active ||
          reqId !== reqIdRef.current ||
          key !== latestKeyRef.current
        )
          return;
        setAsyncCost({ key, cost: null, failed: true });
      },
    );
    return () => {
      active = false;
    };
  }, [profile, costKey, cached]);

  const cost = cached ?? (asyncCost?.key === costKey ? asyncCost.cost : null);
  const failed = !cached && asyncCost?.key === costKey && asyncCost.failed;
  const pending = !cost && !failed;

  return (
    <div className="fs-surface">
      <SwitchRow
        title="Keep other muscles at full volume"
        note="Off by default. Your focus plan gives other growing muscles fewer sets to make room."
        checked={!!profile.keepOtherVolume}
        onChange={onChange}
      />
      <p
        className="fs-cost"
        aria-live="polite"
        aria-busy={pending || undefined}
      >
        {pending ? (
          "Calculating…"
        ) : failed || !cost ? (
          "The cost can’t be estimated with these choices."
        ) : cost.changes.length ? (
          <>
            <b>
              Full volume: {signed(cost.sets)}{" "}
              {Math.abs(cost.sets) === 1 ? "set" : "sets"} and about{" "}
              {signed(cost.minutes)} min a week
            </b>
            {cost.changes
              .map((c) => `${muscleNames[c.muscle]} ${signed(c.delta)}`)
              .join(", ")}
          </>
        ) : (
          "Full volume adds nothing with your current time and equipment."
        )}
      </p>
    </div>
  );
}
