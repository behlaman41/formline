import { useEffect, useState } from "react";
import type { Muscle, Plan, Profile, SetupProps } from "./model";
import { Notes } from "./notes";
import {
  defaultProfile,
  generatePlan,
  keepWorkouts,
  targetSets,
  withExperience,
} from "./planner";
import "./setup.css";
import {
  clearOtherVolume,
  EDITED_REASON,
  muscleNames,
  newId,
  same,
} from "./setup/edit";
import {
  applySetup,
  confirmedFrom,
  missingFocus,
  restores,
  type Confirmed,
} from "./setup/equipment";
import Goals from "./setup/Goals";
import { Sheet } from "./setup/parts";
import PlanEditor, { refresh } from "./setup/PlanEditor";
import { withoutSchedule } from "./setup/schedule";

/** Recent sets only count for muscles that are still being trained. */
const cleaned = (profile: Profile): Profile => ({
  ...clearOtherVolume(profile),
  recent: Object.fromEntries(
    Object.entries(profile.recent).filter(
      ([m]) => profile.priorities[m as keyof Profile["priorities"]] !== "off",
    ),
  ),
});

const named = (list: Muscle[]) => {
  const names = list.map((m, i) =>
    i ? muscleNames[m].toLowerCase() : muscleNames[m],
  );
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

export default function Setup({
  initial,
  hasHistory,
  onSave,
  onCancel,
  onRestore,
}: SetupProps) {
  const [reuseWeights, setReuseWeights] = useState(false);
  const [confirmed, setConfirmed] = useState<Confirmed>(() =>
    confirmedFrom(initial?.profile),
  );
  // Plans saved before these questions existed keep working without answers.
  const [profile, setProfile] = useState<Profile>(
    () => initial?.profile ?? applySetup(defaultProfile(), {}),
  );
  const [plan, setPlan] = useState<Plan | null>(initial ?? null);
  const [origin, setOrigin] = useState<Plan | null>(initial ?? null);
  const [editing, setEditing] = useState(!!initial);
  /** The question to open first when someone returns to their goals. */
  const [entry, setEntry] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A suggestion or a save that leaves out a focus muscle waits for a yes. */
  const [gap, setGap] = useState<{ plan: Plan; saving: boolean } | null>(null);
  const [agreed, setAgreed] = useState<Muscle[]>(() =>
    initial ? missingFocus(initial) : [],
  );

  const edited = !!plan && !same(plan, origin);
  const pending = !!plan && !same(cleaned(profile), cleaned(plan.profile));
  const unsaved = !!plan && !same(plan, initial ?? null);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const change = (next: Plan, exact = false) => {
    if (!plan) return;
    const fresh = exact ? next : refresh(plan, next);
    setPlan(fresh);
    setProfile(fresh.profile);
  };

  const unmet = (next: Plan) =>
    missingFocus(next).filter((m) => !agreed.includes(m));

  const show = (next: Plan) => {
    setPlan(next);
    setOrigin(next);
    setProfile(next.profile);
    setError(null);
    setEditing(true);
  };

  const suggest = () => {
    setChoosing(false);
    try {
      const next = generatePlan(cleaned(profile));
      if (!next.days.length || next.days.some((d) => !d.slots.length))
        throw new Error("Incomplete plan");
      // Generated IDs are positional. Replacing the split inside a block must
      // not inherit completed days or slot baselines from the old suggestion.
      if (initial) {
        const split = newId("split", []);
        next.days = next.days.map((day) => ({
          ...day,
          id: `${split}-${day.id}`,
          slots: day.slots.map((slot) => ({
            ...slot,
            id: `${split}-${slot.id}`,
          })),
        }));
      }
      if (unmet(next).length) setGap({ plan: next, saving: false });
      else show(next);
    } catch {
      setError(
        "These choices don’t make a full plan. Try fewer days, more time or more equipment.",
      );
    }
  };

  const finishGoals = () => {
    setError(null);
    if (plan && !pending) setEditing(true);
    else if (plan && (initial || edited)) setChoosing(true);
    else suggest();
  };

  const newDays = !!plan && profile.days !== plan.profile.days;
  const keep = () => {
    if (!plan) return;
    // The plan's own days win. The other goals are updated around them.
    const next = { ...cleaned(profile), days: plan.profile.days };
    const { schedule } = newDays ? plan.profile : profile;
    change(
      keepWorkouts(
        plan,
        schedule ? { ...next, schedule } : withoutSchedule(next),
      ),
    );
    setChoosing(false);
    setEditing(true);
  };

  const save = () => {
    if (!plan) return;
    if (unmet(plan).length) setGap({ plan, saving: true });
    else onSave(plan, reuseWeights);
  };

  const lost = gap ? unmet(gap.plan) : [];
  const accept = () => {
    if (!gap) return;
    setAgreed([...agreed, ...lost]);
    setGap(null);
    if (gap.saving) onSave(gap.plan, reuseWeights);
    else show(gap.plan);
  };

  return (
    <main className="fs">
      {editing && plan ? (
        <PlanEditor
          plan={plan}
          dirty={unsaved}
          saveLabel={initial ? "Save changes" : "Accept plan"}
          onChange={change}
          onSave={save}
          onGoals={(step = 0) => {
            setEntry(step);
            setEditing(false);
          }}
          onCancel={onCancel}
        />
      ) : (
        <Goals
          startStep={entry}
          profile={profile}
          confirmed={confirmed}
          reuseWeights={hasHistory ? reuseWeights : undefined}
          onReuseWeights={setReuseWeights}
          onChange={(next) => {
            setError(null);
            // New specialization plans default to grouping related muscles.
            // An explicit choice, including flexible, survives further edits.
            if (
              !next.splitStyle &&
              next.goal === "specialize" &&
              profile.goal !== "specialize"
            )
              next = { ...next, splitStyle: "focused" };
            // A volume level nobody changed follows the experience it came from.
            if (
              next.experience !== profile.experience &&
              next.volume === profile.volume
            )
              next = {
                ...next,
                volume: withExperience(profile, next.experience).volume,
              };
            // Assumptions follow the equipment until someone answers for themselves.
            setProfile(
              next.accessories && !same(next.equipment, profile.equipment)
                ? applySetup(next, confirmed)
                : next,
            );
          }}
          onConfirm={(choices) => {
            const next = { ...confirmed, ...choices };
            setError(null);
            setConfirmed(next);
            setProfile(applySetup(profile, next));
          }}
          finishLabel={
            !plan ? "Build my plan" : pending ? "Update plan" : "Back to plan"
          }
          error={error}
          onFinish={finishGoals}
          onLeave={plan ? () => setEditing(true) : onCancel}
          leaveLabel={plan ? "Back to plan" : "Cancel"}
          onRestore={plan ? undefined : onRestore}
        />
      )}
      {choosing && plan && (
        <Sheet
          title="Update your plan"
          view="choose"
          onClose={() => setChoosing(false)}
          footer={
            <>
              <button type="button" className="fs-primary" onClick={keep}>
                Keep my workouts
              </button>
              <button type="button" className="fs-secondary" onClick={suggest}>
                Replace with a new suggestion
              </button>
            </>
          }
        >
          {(edited || plan.reasons.includes(EDITED_REASON)) && (
            <p className="fs-alert fs-choice-alert">
              This plan has your own changes. A new suggestion replaces your
              exercise order, swaps, sets and day names.
            </p>
          )}
          <p className="fs-note">
            Keeping your workouts leaves every day, exercise and set as it is,
            and applies your new goals around them. A new suggestion replaces
            all of them.{" "}
            {initial &&
              "The new schedule starts at its first workout. Your past logs stay in History."}
          </p>
          {newDays && (
            <p className="fs-note fs-choice-days">
              Keeping them also keeps your {plan.profile.days} training days
              {plan.profile.schedule || profile.schedule
                ? " and their current weekdays"
                : ""}
              . Only a new suggestion changes to {profile.days}.
            </p>
          )}
        </Sheet>
      )}
      {gap && (
        <Sheet
          title={`No direct work for ${named(lost).toLowerCase()}`}
          view="gap"
          onClose={() => setGap(null)}
          footer={
            <>
              <button
                type="button"
                className="fs-secondary"
                onClick={() => {
                  setGap(null);
                  setEntry(0);
                  setEditing(false);
                }}
              >
                Change my choices
              </button>
              <button type="button" className="fs-secondary" onClick={accept}>
                Continue without {named(lost).toLowerCase()}
              </button>
            </>
          }
        >
          <p className="fs-note">
            Your focus includes {named(lost).toLowerCase()}. This plan includes
            0 direct sets for that focus.
          </p>
          <div className="fs-gap-list">
            <Notes
              caution
              items={lost.map((m) => {
                const fix = restores(gap.plan.profile, m);
                return `${muscleNames[m]}: 0 of ${targetSets(gap.plan.profile, m)} sets. ${
                  fix
                    ? `Add ${fix} to train ${muscleNames[m].toLowerCase()}.`
                    : "Your choices allow an exercise, but this plan has none."
                }`;
              })}
            />
          </div>
        </Sheet>
      )}
    </main>
  );
}
