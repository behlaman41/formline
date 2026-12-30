// Splits in the builder, made with the builder's own functions. A draft lives
// beside the log, so each can be opened with any of the training fixtures.

const three = (...ids) => ids.map((id) => [id, 3]);
const parse = (day) => day.split(", ").filter(Boolean).map((lift) => { const [id, sets = "3"] = lift.split(" "); return [id, Number(sets)]; });
const ARMS = ["db-lateral-raise", "cable-curl", "triceps-pushdown"];
const PULLS = ["seated-cable-row", "lat-pulldown"];
const UPPER = three("barbell-bench-press", ...PULLS, ...ARMS);
const LOWER = three("back-squat", "romanian-deadlift", "leg-extension", "seated-leg-curl", "standing-calf-raise");
const UPPER_B = three("incline-dumbbell-press", ...PULLS, ...ARMS);
const LOWER_B = [["romanian-deadlift", 4], ...three("back-squat", "leg-extension", "lying-leg-curl", "standing-calf-raise")];
/** The weeks of tests/builder-suggestions.spec.ts. There is a lot to say about the first. */
const UNEVEN = [
  ["Push A", "incline-barbell-press, push-up, machine-chest-press, db-lateral-raise, triceps-pushdown"],
  ["Posterior", "deadlift, pull-up, cable-pullover, seated-leg-curl, lat-pulldown, seated-cable-row, cable-fly"],
  ["Arms", "barbell-curl, hammer-curl, overhead-triceps-ext, triceps-pushdown, machine-lateral-raise, upright-row"],
  ["Squats", "back-squat, bulgarian-split-squat, goblet-squat, seated-calf-raise, leg-press-calf-raise"],
  ["Push B", "incline-barbell-press, push-up, machine-chest-press, cable-fly, db-lateral-raise, overhead-triceps-ext"],
  ["Pull", "pull-up, lat-pulldown, seated-cable-row, cable-pullover, machine-shrug, preacher-curl"],
].map(([name, lifts]) => [name, parse(lifts)]);
/** As much as anyone would put into six days. */
const LONG = "barbell-bench-press, incline-dumbbell-press, cable-fly, seated-cable-row, lat-pulldown, pull-up, db-lateral-raise, cable-curl, hammer-curl, triceps-pushdown, overhead-triceps-ext, standing-calf-raise";

export function buildDrafts(app) {
  if (!app.builder_model) return { drafts: {}, draftHow: {}, draftText: () => { throw new Error("No drafts: this copy of the app has no split builder"); } };
  const { createDraft, nameDay, startWeekdays, openDay, removeLift } = app.builder_model;
  const { finishDay, dayState } = app.builder_days_done;
  const { review, applyFinding, keepFinding } = app.builder_review;

  /** The same names in every run. */
  const start = (count) => {
    const d = createDraft(count, null);
    const days = d.plan.days.map((day, i) => ({ ...day, id: `day-${i + 1}` }));
    return { ...d, dayId: "day-1", plan: { ...d.plan, days } };
  };
  /** Days with lifts and a supplied name (Upper) or a typed one. Null is empty. */
  const make = (days, { done = [], dayId = 1, view = "day", supplied = true } = {}) => {
    let d = start(days.length);
    d = { ...d, plan: { ...d.plan, days: d.plan.days.map((day, i) => ({ ...day, slots: (days[i]?.[1] ?? []).map(([exerciseId, sets], j) => ({ id: `${day.id}-lift-${j + 1}`, exerciseId, sets })) })) } };
    days.forEach((day, i) => { if (day) d = nameDay(d, d.plan.days[i].id, day[0], supplied); });
    for (const n of done) d = finishDay(d, d.plan.days[n - 1].id);
    return { ...openDay(d, d.plan.days[dayId - 1].id), view, filter: "browse", query: "", scroll: 0, shortlist: undefined };
  };
  const six = [["Upper", UPPER], ["Lower", LOWER], ["Upper", UPPER_B], ["Lower", LOWER_B], ["Upper", UPPER], ["Lower", LOWER]];
  const without = (...empty) => six.map((day, i) => (empty.includes(i + 1) ? null : day));
  const four = six.slice(0, 4);
  const all = [1, 2, 3, 4, 5, 6];
  const every = { done: all, view: "week" };

  const states = (() => {
    const d = make(without(2, 5, 6), { done: [1, 3], view: "week" });
    // The second Upper loses its last lift after it was finished.
    return removeLift(d, d.plan.days[2].slots.at(-1).id);
  })();
  const uneven = make(UNEVEN, { ...every, supplied: false });
  const quiet = (() => {
    let d = make(six, every);
    for (let i = 0; i < 40; i++) {
      const { findings } = review(d);
      if (!findings.length) return d;
      const change = findings.find((x) => x.change);
      d = change ? applyFinding(d, change) : keepFinding(d, findings[0].id);
    }
    throw new Error("The review never runs out of suggestions");
  })();
  const dated = (d) => ({ ...d, plan: startWeekdays(d.plan) });
  const drafts = {
    blank: start(6),
    day: make(without(2, 3, 4, 5, 6)),
    dayDone: make(without(2, 3, 4, 5, 6), { done: [1] }),
    states,
    skipped: make(without(2), { done: [1, 3, 4, 5], dayId: 6 }),
    lastDay: make(six, { done: [1, 2, 3, 4, 5], dayId: 6 }),
    allDone: make(six, { done: all, dayId: 6 }),
    week: make(six, every),
    undone: make(four, { view: "week" }),
    uneven,
    quiet,
    long: make(six.map(([name], i) => (i === 5 ? [name, parse(LONG).slice(0, 5)] : [name, parse(LONG)])), { done: [1, 2, 3, 4], dayId: 5 }),
    longLifts: make(six.map(([name]) => [name, parse(LONG)]), { view: "lifts" }),
    copying: make([six[0], six[1], null, null], { done: [1], dayId: 3 }),
    copyingDated: dated(make([six[0], six[1], null, null], { done: [1], dayId: 3 })),
    moving: make(four, { done: [1, 2], view: "week" }),
    movingDated: dated(make(four, { done: [1, 2], view: "week" })),
  };
  const by = "the builder’s own functions";
  const draftHow = {
    blank: `an empty split of six days (${by})`,
    day: `six days, six lifts on Day 1, nothing finished (${by})`,
    dayDone: `the same, Day 1 finished (${by})`,
    states: `six days: finished, empty, changed after it was finished, started, empty, empty (${by})`,
    skipped: `six days, Day 2 empty, the rest finished but for the open Day 6 (${by})`,
    lastDay: `six full days, all but the open Day 6 finished (${by})`,
    allDone: `six full days, all finished (${by})`,
    week: `six full and finished days, in Week (${by})`,
    undone: `four full days, none finished, in Week (${by})`,
    uneven: `six days with too much here and too little there, in Week (${by})`,
    quiet: `a week whose every suggestion was taken or kept (${by})`,
    long: `six days, five of them with twelve lifts, Day 5 open (${by})`,
    longLifts: `six days with twelve lifts each, the list open (${by})`,
    copying: `four days, Upper finished, Lower started, Day 3 open and empty (${by})`,
    copyingDated: `the same on weekdays (${by})`,
    moving: `four full days, two finished, in Week (${by})`,
    movingDated: `the same on weekdays (${by})`,
  };
  const is = drafts.states.plan.days.map((day) => dayState(drafts.states, day)).join();
  if (is !== "done,empty,changed,open,empty,empty") throw new Error(`The week with every state has ${is}`);
  return {
    drafts,
    draftHow,
    /** What the app stores for that draft beside that log. */
    draftText: (name, state) => {
      if (!drafts[name]) throw new Error(`No draft "${name}"`);
      return JSON.stringify({ version: 1, base: app.builder_storage.blockMark(state ?? null), draft: drafts[name] });
    },
  };
}
