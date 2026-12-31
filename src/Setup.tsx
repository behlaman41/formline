import { TriangleAlert } from "lucide-react";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Context } from "./app/context";
import { loadable } from "./app/loadable";
import {
  backName,
  guardBack,
  here,
  overlayOpen,
  watchOverlays,
} from "./app/route";
import { ReplacePlan } from "./app/ReplacePlan";
import { AdjustInBuilder, StartWays } from "./builder/Start";
import { templates, type Template } from "./builder/starts";
import type { Muscle, Plan, Profile, SetupProps, VolumeLevel } from "./model";
import { Notes } from "./notes";
import {
  countFor,
  defaultProfile,
  optionsBy,
  targetSets,
} from "./planning/dose";
import { defaultVolume } from "./planning/levels";
import { recentFromHistory } from "./planning/recent";
import "./setup.css";
import {
  EDITED_REASON,
  muscleNames,
  musclesProblem,
  newId,
  reconcileGoal,
  same,
} from "./setup/edit";
import {
  dropDraft,
  readDraft,
  writeDraft,
  type DraftId,
  type SetupDraft,
} from "./setup/draft";
import {
  applySetup,
  confirmedFrom,
  missingFocus,
  restores,
  type Confirmed,
} from "./setup/equipment";
import Goals, { stepName, type NavAction } from "./setup/Goals";
import {
  emptyAnswers,
  isFirstTimer,
  overrideExperience,
  personalize,
  type ExperienceAnswers,
} from "./setup/experience";
import SplitChoices, { asPlan } from "./setup/SplitChoices";
import { Sheet } from "./setup/parts";
import { withoutSchedule } from "./setup/schedule";
import { Dialog } from "./ui/Dialog";
import { afterFrame } from "./ui/frame";
import { Whole } from "./ui/Whole";
import {
  backTrail,
  currentStop,
  dropForward,
  forwardTrail,
  initTrail,
  pushStop,
  reviewTrail,
  START,
  stepTrail,
  type SetupStop,
  type SetupTrail,
} from "./setup/trail";
import {
  cleanedProfile,
  hasActiveRecent,
  planShortfall,
  type PlanShortfall,
} from "./setup/volume-meta";
import {
  requestGeneratePlan,
  requestKeepWorkouts,
  requestSplitOptions,
} from "./setup/worker-client";

const PlanEditor = loadable(() => import("./setup/PlanEditor"));

const isReview = (stop: SetupStop) => stop.kind === "review";

const named = (list: Muscle[]) => {
  const names = list.map((m, i) =>
    i ? muscleNames[m].toLowerCase() : muscleNames[m],
  );
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

const shortfallDetail = (gap: PlanShortfall) => {
  const [first, ...rest] = gap.short;
  return (
    <>
      {first.focus && "Focus · "}
      <span className="fs-review-gap-part">
        <Whole>{`${muscleNames[first.muscle]} ${first.planned} of ${first.target}`}</Whole>
      </span>
      {rest.length > 0 && <Whole>{` + ${rest.length} more`}</Whole>}
    </>
  );
};

export default function Setup({
  initial,
  equipment,
  hasHistory,
  onSave,
  onCancel,
  onRestore,
}: SetupProps) {
  const app = useContext(Context);
  const logged = useMemo(
    () => (app ? recentFromHistory(app.state) : null),
    [app],
  );
  const [draftId] = useState<DraftId>(() => ({
    kind: initial ? "edit" : app ? "new" : onCancel ? "over" : "first",
    visit: here().key,
    initial: initial ?? null,
  }));
  const visitKey = draftId.visit;
  const { kind } = draftId;
  /** Every new plan begins with the same question, wherever it was asked for. */
  const question =
    kind === "edit"
      ? undefined
      : kind === "new"
        ? {
            title: "How do you want to start your new plan?",
            text: `Your current plan stays until you confirm the new one.${hasHistory ? " Logged workouts stay in History." : ""}`,
          }
        : {
            title: "How do you want to start?",
            text:
              kind === "over"
                ? "Saving a plan replaces the data that couldn’t be opened."
                : undefined,
          };
  const [restored] = useState<SetupDraft | null>(() => readDraft(draftId));
  /** Saved or cancelled, unless Setup is still there and goes on. */
  const finished = useRef(false);
  const [reuseWeights, setReuseWeights] = useState(
    () => restored?.reuseWeights ?? false,
  );
  const [confirmed, setConfirmed] = useState<Confirmed>(
    () => restored?.confirmed ?? confirmedFrom(initial?.profile),
  );
  /** What a new plan starts from, which is nothing to lose. */
  const [blank] = useState<Profile>(() =>
    applySetup(
      {
        ...defaultProfile(),
        // What a gym lacks stays true for the next plan.
        excluded: [...(app?.state.plan.profile.excluded ?? [])],
      },
      {},
    ),
  );
  // Plans saved before these questions existed keep working without answers.
  const [profile, setProfile] = useState<Profile>(
    () => restored?.profile ?? initial?.profile ?? blank,
  );
  // Lives in setup draft only: distinguishes a deliberate pick from an untouched default.
  const [volumeChosen, setVolumeChosen] = useState(
    () =>
      restored?.volumeChosen ??
      (!!initial?.profile.volume &&
        initial.profile.volume !== defaultVolume(initial.profile.experience)),
  );
  const [usingLogged, setUsingLogged] = useState(
    () =>
      restored?.usingLogged ??
      (!!initial &&
        !!logged &&
        hasActiveRecent(initial.profile, logged.sets) &&
        same(
          cleanedProfile(initial.profile).recent,
          cleanedProfile({ ...initial.profile, recent: logged.sets }).recent,
        )),
  );
  const [manualRecent, setManualRecent] = useState<Profile["recent"]>(
    () =>
      restored?.manualRecent ??
      (usingLogged ? {} : { ...(initial?.profile.recent ?? {}) }),
  );
  const [plan, setPlan] = useState<Plan | null>(
    () => restored?.plan ?? initial ?? null,
  );
  const [origin, setOrigin] = useState<Plan | null>(
    () => restored?.origin ?? initial ?? null,
  );
  // Personalization belongs to this visit. Only the resulting training
  // settings go into the saved plan, never the intake or alternate weeks.
  const [answers, setAnswers] = useState(restored?.answers ?? emptyAnswers);
  const [styleChosen, setStyleChosen] = useState(
    restored?.styleChosen ?? false,
  );
  const [template, setTemplate] = useState(() =>
    templates.find((t) => t.name === restored?.templateName),
  );
  const [options, setOptions] = useState<Plan[]>(restored?.options ?? []);
  const [reviewedChoices, setReviewedChoices] = useState(
    restored?.reviewedChoices,
  );
  const simple =
    !initial && isFirstTimer(answers) && profile.goal === "balanced";
  const [trail, setTrail] = useState<SetupTrail>(
    () =>
      restored?.trail ??
      initTrail(!!initial && !equipment, question ? START : equipment ? 3 : 0),
  );
  const [choosing, setChoosing] = useState(false);
  const [building, setBuilding] = useState(false);
  /** How this stop was reached, which its entrance shows. It is said anew for
      every change, so going through the browser's history shows it at once. */
  const [arrival, setArrival] = useState<
    "history" | "step" | "built" | "forward" | "review"
  >("history");
  const [error, setError] = useState<string | null>(null);
  const buildReqRef = useRef(0);
  /** A suggestion or a save that leaves out a focus muscle waits for a yes. */
  const [gap, setGap] = useState<{
    plan: Plan;
    saving: boolean;
    options?: Plan[];
  } | null>(null);
  /** A plan that waits for a yes, because it ends the one in use. */
  const [replacing, setReplacing] = useState<Plan | null>(null);
  /** Leaving waits for a yes, because it loses what was chosen or built. */
  const [leaving, setLeaving] = useState(false);
  const [agreed, setAgreed] = useState<Muscle[]>(
    () => restored?.agreed ?? (initial ? missingFocus(initial) : []),
  );

  const stop = currentStop(trail);
  const editing = stop.kind === "review" && !!plan;
  const step = stop.kind === "goals" ? stop.step : 0;
  const section = stop.kind === "goals" ? stop.section : undefined;

  const edited = !!plan && !same(plan, origin);
  const pending =
    !!plan &&
    (template?.name !== reviewedChoices?.templateName ||
      (!initial && styleChosen !== !!reviewedChoices?.styleChosen) ||
      !same(cleanedProfile(profile), cleanedProfile(plan.profile)));
  const unsaved = !!plan && !same(plan, initial ?? null);
  /** Nothing is left of the plan in use, so saving this ends its block. */
  const replaces =
    kind === "new" ||
    (kind === "edit" &&
      !!plan &&
      plan.days.every((day) => !initial!.days.some(({ id }) => id === day.id)));
  /** What leaving Setup would lose. */
  const atRisk = plan
    ? unsaved || pending
    : reuseWeights ||
      !!template ||
      !same(answers, emptyAnswers) ||
      !same(cleanedProfile(profile), cleanedProfile(blank));

  const trailRef = useRef(trail);
  trailRef.current = trail;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const planRef = useRef(plan);
  planRef.current = plan;
  const atRiskRef = useRef(atRisk);
  atRiskRef.current = atRisk;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const guardsRef = useRef<(() => void)[]>([]);
  const onSystemBackRef = useRef<() => void>(() => {});
  /** Only at the first stop does Back leave Setup, so only there it asks. */
  const asksAt = ({ cursor }: SetupTrail) =>
    cursor === 0 && atRiskRef.current && !!onCancelRef.current;

  const syncGuards = (count: number, instead = false) => {
    while (guardsRef.current.length < count) {
      guardsRef.current.push(
        guardBack(() => onSystemBackRef.current(), instead),
      );
    }
    while (guardsRef.current.length > count) {
      guardsRef.current.pop()?.();
    }
  };

  /** Whatever is being built no longer fits what was just done. */
  const stopBuilding = () => {
    buildReqRef.current += 1;
    setBuilding(false);
    setError(null);
  };

  const commitTrail = (next: SetupTrail, how: typeof arrival = "history") => {
    // The guard of the first stop goes as the first step from there comes.
    const instead = asksAt(trailRef.current);
    trailRef.current = next;
    syncGuards(next.cursor, instead);
    setArrival(how);
    setTrail(next);
  };

  const stepBack = (to?: number, how?: typeof arrival) => {
    const cur = trailRef.current;
    if (cur.cursor <= 0) return;
    stopBuilding();
    const next = backTrail(cur, to);
    // The guard of the first stop takes the place of whatever came after it.
    commitTrail(asksAt(next) ? dropForward(next) : next, how);
  };
  onSystemBackRef.current = () => {
    const mark = (history.state as { formline?: { layer?: number } } | null)
      ?.formline;
    stepBack(mark?.layer);
  };
  const asks = trail.cursor === 0 && atRisk && !!onCancel;
  useEffect(
    () => (asks ? guardBack(() => setLeaving(true)) : undefined),
    [asks],
  );

  useEffect(() => {
    syncGuards(trailRef.current.cursor);
    const unwatch = watchOverlays(() => {
      if (!overlayOpen()) return;
      const trimmed = dropForward(trailRef.current);
      if (trimmed !== trailRef.current) {
        trailRef.current = trimmed;
        setTrail(trimmed);
      }
    });
    const onPopState = () => {
      const mark = (
        history.state as {
          formline?: { key?: string; layer?: number };
        } | null
      )?.formline;
      if (!mark || mark.key !== visitKey || typeof mark.layer !== "number")
        return;
      if (overlayOpen()) return;
      const cur = trailRef.current;
      const stopNow = currentStop(cur);
      const expectedLayer = cur.cursor + (asksAt(cur) ? 1 : 0);
      if (mark.layer <= expectedLayer) return;
      const next = forwardTrail(cur, mark.layer - expectedLayer);
      if (!next) return;
      const target = currentStop(next);
      if (target.kind === "review" && !planRef.current) return;
      if (
        stopNow.kind === "goals" &&
        stopNow.step === 1 &&
        (target.kind === "review" || target.step > 1)
      ) {
        if (musclesProblem(profileRef.current)) return;
        const reconciled = reconcileGoal(profileRef.current);
        if (!same(reconciled, profileRef.current)) {
          profileRef.current = reconciled;
          setProfile(reconciled);
        }
      }
      if (
        stopNow.kind === "goals" &&
        stopNow.step === 3 &&
        target.kind === "review" &&
        !profileRef.current.equipment.length
      ) {
        return;
      }
      stopBuilding();
      commitTrail(next);
    };
    addEventListener("popstate", onPopState);
    return () => {
      removeEventListener("popstate", onPopState);
      unwatch();
      syncGuards(0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitKey]);

  useEffect(() => {
    // The plan it began with has just been replaced by the one that was saved.
    if (!same(initial ?? null, draftId.initial)) return;
    finished.current = false;
    writeDraft(draftId, {
      profile,
      answers,
      templateName: template?.name,
      styleChosen,
      options,
      reviewedChoices,
      confirmed,
      volumeChosen,
      usingLogged,
      manualRecent,
      reuseWeights,
      plan,
      origin,
      agreed,
      trail,
    });
    // Not `initial`: only what someone chooses here is written.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draftId,
    profile,
    answers,
    template,
    styleChosen,
    options,
    reviewedChoices,
    confirmed,
    volumeChosen,
    usingLogged,
    manualRecent,
    reuseWeights,
    plan,
    origin,
    agreed,
    trail,
  ]);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // Only once it is gone: a save that fails or asks something leaves it here.
  useEffect(
    () => () => {
      if (finished.current) dropDraft(visitKey);
    },
    [visitKey],
  );

  const finishSave = (saved: Plan, reuse: boolean) => {
    finished.current = true;
    onSave(saved, reuse);
  };

  const confirmSave = (next: Plan) =>
    replaces ? setReplacing(next) : finishSave(next, reuseWeights);

  const finishCancel = onCancel
    ? () => {
        finished.current = true;
        onCancel();
      }
    : undefined;
  const leave =
    finishCancel && (() => (atRisk ? setLeaving(true) : finishCancel()));

  const toReview = (
    clearForward: boolean,
    entrance: "built" | "forward" = "forward",
  ) => {
    const next = reviewTrail(trailRef.current, clearForward);
    commitTrail(asksAt(next) ? dropForward(next) : next, entrance);
  };

  const change = (next: Plan, _exact = false) => {
    if (!plan) return;
    setPlan(next);
    setProfile(next.profile);
    // A hand-edited layout no longer promises the original template.
    if (template && !same(next.days, plan.days)) {
      setTemplate(undefined);
      setReviewedChoices(
        (previous) => previous && { ...previous, templateName: undefined },
      );
    }
  };

  const unmet = (next: Plan) =>
    missingFocus(next).filter((m) => !agreed.includes(m));

  const show = (option: Plan, alternatives: Plan[] = []) => {
    const next = asPlan(option);
    planRef.current = next;
    setPlan(next);
    setOrigin(next);
    setProfile(next.profile);
    setOptions(alternatives);
    setReviewedChoices({
      answers,
      templateName: template?.name,
      styleChosen,
      manualRecent,
      usingLogged,
      volumeChosen,
    });
    setError(null);
    toReview(true, "built");
  };

  const preview = (next: Plan, alternatives: Plan[]) => {
    if (unmet(next).length)
      setGap({ plan: next, saving: false, options: alternatives });
    else show(next, alternatives);
  };

  const suggest = async () => {
    if (building) return;
    setError(null);
    setBuilding(true);
    const reqId = ++buildReqRef.current;
    try {
      await PlanEditor.preload();
    } catch {
      if (reqId !== buildReqRef.current) return;
      setBuilding(false);
      setError(
        "Couldn’t load the plan builder. Check your connection and try again.",
      );
      return;
    }
    try {
      const input = cleanedProfile(profile);
      // Editing an existing block keeps its original style and save semantics.
      const alternatives = initial
        ? []
        : await requestSplitOptions(
            styleChosen ? input : { ...input, splitStyle: undefined },
            template?.days,
          );
      const next = initial ? await requestGeneratePlan(input) : alternatives[0];
      if (reqId !== buildReqRef.current) return;
      if (!next?.days.length || next.days.some((d) => !d.slots.length))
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
      // It comes at any moment of a frame, and its screen takes most of one.
      afterFrame(() => {
        if (reqId !== buildReqRef.current) return;
        flushSync(() => {
          setChoosing(false);
          setBuilding(false);
          preview(next, alternatives);
        });
      });
    } catch {
      if (reqId !== buildReqRef.current) return;
      setChoosing(false);
      setBuilding(false);
      setError(
        template
          ? `Not every day of ${template.name} can be filled. Change your priorities or equipment, or use a different split.`
          : "These choices don’t make a full plan. Try fewer days, more time or more equipment.",
      );
    }
  };

  const finishGoals = () => {
    if (building) return;
    if (template && template.days.length !== profile.days) {
      commitTrail(stepTrail(trailRef.current, 2), "step");
      return;
    }
    // From the review, a step can be left before it is complete.
    const problem =
      musclesProblem(profile) ??
      (profile.equipment.length
        ? null
        : "Choose at least one type of equipment.");
    setError(problem);
    if (problem) return;
    if (plan && !pending) toReview(false);
    else if (plan && (initial || edited)) setChoosing(true);
    else void suggest();
  };

  const newDays = !!plan && profile.days !== plan.profile.days;
  const keep = async () => {
    if (!plan || building) return;
    setError(null);
    setBuilding(true);
    const reqId = ++buildReqRef.current;
    // The plan's own days win. The other goals are updated around them.
    const next = { ...cleanedProfile(profile), days: plan.profile.days };
    const { schedule } = newDays ? plan.profile : profile;
    try {
      const [updated] = await Promise.all([
        requestKeepWorkouts(
          plan,
          schedule ? { ...next, schedule } : withoutSchedule(next),
        ),
        PlanEditor.preload(),
      ]);
      if (reqId !== buildReqRef.current) return;
      change(updated, true);
      setOptions([]);
      setTemplate(undefined);
      setReviewedChoices({
        answers,
        styleChosen,
        manualRecent,
        usingLogged,
        volumeChosen,
      });
      setChoosing(false);
      setBuilding(false);
      toReview(true);
    } catch {
      if (reqId !== buildReqRef.current) return;
      setBuilding(false);
      setError(
        "Couldn’t load the plan builder. Check your connection and try again.",
      );
    }
  };

  const save = () => {
    if (!plan) return;
    if (unmet(plan).length) setGap({ plan, saving: true });
    else confirmSave(plan);
  };

  const undoGoals = () => {
    if (!plan) return;
    stopBuilding();
    setProfile(plan.profile);
    setConfirmed(confirmedFrom(plan.profile));
    if (reviewedChoices && !initial) {
      setAnswers(reviewedChoices.answers ?? emptyAnswers);
      setTemplate(
        templates.find((t) => t.name === reviewedChoices.templateName),
      );
      setStyleChosen(!!reviewedChoices.styleChosen);
      setVolumeChosen(reviewedChoices.volumeChosen);
      setUsingLogged(reviewedChoices.usingLogged);
      setManualRecent(reviewedChoices.manualRecent);
      return;
    }
    const fromLog =
      !!logged && hasActiveRecent(plan.profile, logged.sets) && usingLogged;
    setUsingLogged(fromLog);
    if (!fromLog) setManualRecent({ ...plan.profile.recent });
  };

  /* The ways out. Each says where it leads, and Back agrees with the phone's. */
  const reviewName = kind === "edit" ? "Edit plan" : "Review";
  /** The plan has been open here, so there is something to go back to. */
  const reviewed = kind !== "edit" || trail.stops.some(isReview);
  const before: SetupStop | undefined = trail.stops[trail.cursor - 1];
  const back: NavAction | undefined = before
    ? {
        label: before.kind === "review" ? reviewName : stepName(before.step),
        onClick: () =>
          stepBack(undefined, stop.kind === "review" ? "review" : "step"),
      }
    : kind === "edit" && leave
      ? {
          label: backName(app?.state.blockComplete ? "today" : "plan"),
          onClick: leave,
        }
      : undefined;
  const backLabel = `Back to ${kind === "edit" ? "editing" : "review"}`;
  /** Looked at and left as it was, without the plan ever being open. */
  const looked = !reviewed && !pending;
  const aside: NavAction | undefined = !plan
    ? leave && { label: "Cancel", onClick: leave }
    : reviewed && before?.kind !== "review"
      ? {
          label: reviewName,
          onClick: () => {
            stopBuilding();
            toReview(false);
          },
        }
      : undefined;
  const stays = app ? " Your current plan stays as it is." : "";
  const loss = !plan
    ? {
        what: "your choices",
        text: `You haven’t built a plan from them yet.${stays}`,
        go: "Discard choices",
        stay: "Keep going",
      }
    : kind === "edit" && !replaces
      ? {
          what: "your changes",
          text: "Your edits to this plan have not been saved.",
          go: "Discard changes",
          stay: "Keep editing",
        }
      : {
          what: "this new plan",
          text: `It hasn’t been saved.${stays}`,
          go: "Discard new plan",
          stay: "Keep reviewing",
        };
  const lost = gap ? unmet(gap.plan) : [];
  const accept = () => {
    if (!gap) return;
    setAgreed([...agreed, ...lost]);
    setGap(null);
    if (gap.saving) confirmSave(gap.plan);
    else show(gap.plan, gap.options);
  };

  // Retain the actual entries separately from a first-timer's generated
  // zeroes. Revisiting the question must not turn those into reported work.
  const personalizeWith = (
    next: Profile,
    intake: ExperienceAnswers,
    recent = manualRecent,
    chosen = volumeChosen,
  ) => (initial ? next : personalize({ ...next, recent }, intake, chosen));

  const changeAnswers = (next: ExperienceAnswers) => {
    stopBuilding();
    setAnswers(next);
    const useLog = usingLogged && !isFirstTimer(next);
    setUsingLogged(useLog);
    setProfile(
      personalizeWith(
        {
          ...profile,
          experience: blank.experience,
          volume: volumeChosen ? profile.volume : blank.volume,
        },
        next,
        useLog ? profile.recent : manualRecent,
      ),
    );
    commitTrail(dropForward(trailRef.current));
  };

  const startSuggestion = (layout?: Template) => {
    stopBuilding();
    setTemplate(layout);
    if (layout && layout.days.length !== profile.days) {
      setProfile(
        personalizeWith(
          { ...withoutSchedule(profile), days: layout.days.length },
          answers,
          usingLogged ? profile.recent : manualRecent,
        ),
      );
    }
    commitTrail(stepTrail(trailRef.current, 0), "step");
  };

  const pickVolume = (level: VolumeLevel) => {
    stopBuilding();
    setVolumeChosen(true);
    setUsingLogged(false);
    const next = { ...profile, volume: level, recent: { ...manualRecent } };
    setProfile(personalizeWith(next, answers, manualRecent, true));
  };

  const pickLogged = () => {
    if (!logged) return;
    stopBuilding();
    if (!usingLogged && !isFirstTimer(answers))
      setManualRecent({ ...profile.recent });
    setUsingLogged(true);
    setProfile({ ...profile, recent: { ...logged.sets } });
  };

  const reviewShortfall = useMemo(
    () => (plan ? planShortfall(plan) : null),
    [plan],
  );

  return (
    <main className="fs">
      {editing && plan ? (
        <PlanEditor
          plan={plan}
          splitChoices={
            !initial && !pending ? (
              <>
                {!edited && options.length > 0 && (
                  <SplitChoices
                    plan={plan}
                    options={options}
                    onSelect={(next) => preview(next, options)}
                  />
                )}
                <AdjustInBuilder plan={plan} reuseWeights={reuseWeights} />
              </>
            ) : undefined
          }
          title={kind === "edit" && !replaces ? "Edit plan" : "Review"}
          back={back}
          saveLabel={
            pending
              ? "Update plan"
              : kind === "edit" && !replaces
                ? "Save changes"
                : "Save plan"
          }
          pending={pending}
          busy={building}
          entrance={
            arrival === "built" || arrival === "forward" ? arrival : "none"
          }
          footerNotice={
            pending ? (
              <div
                className="fs-review-gap"
                role={error ? "alert" : "status"}
                data-pending
              >
                <span>
                  {error ?? "This plan doesn’t follow your new choices yet."}
                </span>
                <button
                  type="button"
                  className="fs-review-gap-fix"
                  onClick={undoGoals}
                >
                  Undo choices
                </button>
              </div>
            ) : reviewShortfall ? (
              <div className="fs-review-gap" role="status">
                <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" />
                <span>
                  <b>
                    {reviewShortfall.planned} of {reviewShortfall.requested}{" "}
                    sets fit
                  </b>{" "}
                  · {shortfallDetail(reviewShortfall)}
                </span>
                <button
                  type="button"
                  className="fs-review-gap-fix"
                  onClick={() => {
                    commitTrail(
                      pushStop(trailRef.current, {
                        kind: "goals",
                        step: 3,
                        section: "volume",
                      }),
                      "review",
                    );
                  }}
                >
                  Adjust
                </button>
              </div>
            ) : undefined
          }
          onChange={change}
          onSave={pending ? finishGoals : save}
          onGoals={(nextStep = 0, nextSection) => {
            commitTrail(
              pushStop(
                trailRef.current,
                nextSection
                  ? { kind: "goals", step: nextStep, section: nextSection }
                  : { kind: "goals", step: nextStep },
              ),
              "review",
            );
          }}
          onCancel={before ? leave : undefined}
        />
      ) : (
        <Goals
          step={step}
          answers={initial ? undefined : answers}
          onAnswers={initial ? undefined : changeAnswers}
          autoStyle={!initial && !styleChosen}
          onStyle={
            initial
              ? undefined
              : (style) => {
                  stopBuilding();
                  setStyleChosen(style !== undefined);
                  setProfile({
                    ...profile,
                    splitStyle:
                      style ??
                      (profile.goal === "specialize" ? "focused" : "flexible"),
                  });
                }
          }
          volumeChosen={volumeChosen}
          onAutoVolume={
            initial
              ? undefined
              : () => {
                  stopBuilding();
                  setVolumeChosen(false);
                  setUsingLogged(false);
                  setProfile(
                    personalizeWith(
                      { ...profile, volume: undefined },
                      answers,
                      manualRecent,
                      false,
                    ),
                  );
                }
          }
          simple={simple}
          templateName={template?.name}
          onReleaseTemplate={() => {
            stopBuilding();
            setTemplate(undefined);
          }}
          fromReview={arrival === "review"}
          animateStep={arrival !== "history"}
          onStep={(nextStep) => {
            stopBuilding();
            commitTrail(stepTrail(trailRef.current, nextStep), "step");
          }}
          startSection={section}
          profile={profile}
          confirmed={confirmed}
          logged={logged}
          usingLogged={usingLogged}
          manualRecent={manualRecent}
          onPickVolume={pickVolume}
          onPickLogged={pickLogged}
          reuseWeights={hasHistory ? reuseWeights : undefined}
          onReuseWeights={setReuseWeights}
          onChange={(next) => {
            stopBuilding();
            const intake =
              !initial && next.experience !== profile.experience
                ? overrideExperience(answers, next.experience)
                : answers;
            if (intake !== answers) setAnswers(intake);
            if (next.splitStyle !== profile.splitStyle) setStyleChosen(true);
            // New specialization plans default to grouping related muscles.
            // An explicit choice, including flexible, survives further edits.
            if (
              !next.splitStyle &&
              next.goal === "specialize" &&
              profile.goal !== "specialize"
            )
              next = { ...next, splitStyle: "focused" };
            // An untouched default follows experience; a deliberate choice stays.
            if (
              next.experience !== profile.experience &&
              !volumeChosen &&
              next.volume !== undefined
            )
              next = { ...next, volume: defaultVolume(next.experience) };
            // Manual recent-set edits leave logged-training mode.
            let recent = usingLogged ? profile.recent : manualRecent;
            if (!same(next.recent, profile.recent)) {
              recent = { ...next.recent };
              if (isFirstTimer(intake) && !usingLogged) {
                for (const m of Object.keys(recent) as Muscle[]) {
                  if (
                    recent[m] === 0 &&
                    profile.recent[m] === 0 &&
                    manualRecent[m] === undefined
                  )
                    delete recent[m];
                }
              }
              setUsingLogged(false);
              setManualRecent(recent);
            }
            // Assumptions follow the equipment until someone answers for themselves.
            if (next.accessories && !same(next.equipment, profile.equipment))
              next = applySetup(next, confirmed);
            setProfile(personalizeWith(next, intake, recent));
          }}
          onConfirm={(choices) => {
            const next = { ...confirmed, ...choices };
            stopBuilding();
            setConfirmed(next);
            setProfile(applySetup(profile, next));
          }}
          finishLabel={
            !plan
              ? "Build my plan"
              : pending
                ? "Update plan"
                : looked
                  ? "Done"
                  : backLabel
          }
          busy={building}
          error={error}
          onFinish={looked && leave ? leave : finishGoals}
          back={back}
          aside={aside}
          note={
            kind === "edit"
              ? "Your plan changes only when you save it."
              : undefined
          }
          onRestore={plan ? undefined : onRestore}
          question={question}
          own={
            question && (
              <StartWays
                onPersonalize={() => startSuggestion()}
                onFill={startSuggestion}
              />
            )
          }
        />
      )}
      {choosing && plan && (
        <Sheet
          title="Update your plan"
          view="choose"
          onClose={() => {
            buildReqRef.current += 1;
            setBuilding(false);
            setError(null);
            setChoosing(false);
          }}
          footer={
            <>
              <button
                type="button"
                className="fs-primary"
                disabled={building}
                aria-busy={building || undefined}
                onClick={() => void keep()}
              >
                {building ? "Updating plan…" : "Keep my workouts"}
              </button>
              <button
                type="button"
                className="fs-secondary"
                disabled={building}
                onClick={() => void suggest()}
              >
                Replace with a new suggestion
              </button>
            </>
          }
        >
          {error && (
            <p className="fs-alert" role="alert">
              {error}
            </p>
          )}
          {(edited || plan.reasons.includes(EDITED_REASON)) && (
            <p className="fs-alert fs-choice-alert">
              This plan has your own changes. A new suggestion replaces your
              exercise order, swaps, sets and day names.
            </p>
          )}
          <p className="fs-note">
            Keeping your workouts leaves every day, exercise and set as it is,
            and applies your new goals around them. A new suggestion replaces
            all of them. {initial && "Nothing changes until you save."}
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
      {replacing && app && (
        <ReplacePlan
          first={replacing.days[0].name}
          state={app.state}
          // Only a new plan asks where its weights come from.
          keepsWeights={kind === "edit"}
          onReplace={() => {
            setReplacing(null);
            finishSave(replacing, reuseWeights);
          }}
          onClose={() => setReplacing(null)}
        />
      )}
      {leaving && finishCancel && (
        <Dialog
          title={`Discard ${loss.what}?`}
          body={loss.text}
          onClose={() => setLeaving(false)}
          actions={
            <>
              <button
                type="button"
                className="fs-primary"
                onClick={() => setLeaving(false)}
              >
                {editing ? loss.stay : "Keep going"}
              </button>
              <button
                type="button"
                className="fs-quiet is-danger"
                onClick={finishCancel}
              >
                {loss.go}
              </button>
            </>
          }
        />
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
                className="fs-primary"
                onClick={() => {
                  const fromReview = gap.saving;
                  setGap(null);
                  if (fromReview) {
                    commitTrail(
                      pushStop(trailRef.current, { kind: "goals", step: 0 }),
                    );
                  }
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
                const fix = restores(
                  gap.plan.profile,
                  m,
                  optionsBy(countFor(gap.plan)),
                );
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
