import type { State } from "../model";
import type { Shape } from "./lifts";
import { createDraft, nameDay, type Draft } from "./model";

/* What a split can start from, besides a number of empty days. */

/** Names for the days, in order. The lifts are always the lifter’s own. */
export interface Template {
  name: string;
  days: readonly Shape[];
}

export const templates: readonly Template[] = [
  { name: "Full body", days: ["Full body", "Full body"] },
  { name: "Push / Pull / Legs", days: ["Push", "Pull", "Legs"] },
  { name: "Upper / Lower", days: ["Upper", "Lower", "Upper", "Lower"] },
  {
    name: "Upper / Lower / Push / Pull / Legs",
    days: ["Upper", "Lower", "Push", "Pull", "Legs"],
  },
  {
    name: "Push / Pull / Legs twice",
    days: ["Push", "Pull", "Legs", "Push", "Pull", "Legs"],
  },
];

/** The same empty week as a number gives, with its days named. */
export function templateDraft({ days }: Template, state: State | null): Draft {
  const blank = createDraft(days.length, state);
  return {
    ...blank.plan.days.reduce(
      (d, { id }, i) => nameDay(d, id, days[i], true),
      blank,
    ),
    shortlist: days[0],
  };
}

/** The names it will give, read from the draft it makes. */
export const templateDays = (template: Template): string[] =>
  templateDraft(template, null).plan.days.map((day) => day.name);
