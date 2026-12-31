import { ChevronDown } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import "./notes.css";

/* How the app shows explanations that open on a tap. The text itself comes from
   the planner and progression. Nothing here changes a word of it. */

// A name such as "Dr. Arms" is not the end of a sentence.
const ABBREVIATION = /(?:^|\s)(?:[A-Za-z]|Dr|Mr|Mrs|Ms|St|vs|Alt|No)\.$/;
/** Shorter sentences, such as "First time here.", belong with a neighbour. */
const FRAGMENT = 20;

/** Sentences in order. Joined with spaces they give the text back. */
export function sentences(text: string): string[] {
  const found: string[] = [];
  let from = 0;
  for (const end of text.matchAll(/[.!?](?=\s+[A-Z\d“])/g)) {
    const at = end.index + 1;
    const sentence = text.slice(from, at);
    if (ABBREVIATION.test(sentence)) continue;
    found.push(sentence.trim());
    from = at;
  }
  const rest = text.slice(from).trim();
  return rest ? [...found, rest] : found;
}

/** One point per sentence, with fragments kept beside what they refer to. */
export function points(text: string): string[] {
  const found: string[] = [];
  let opening = "";
  for (const sentence of sentences(text)) {
    if (sentence.length >= FRAGMENT) {
      found.push(opening + sentence);
      opening = "";
    } else if (found.length) found[found.length - 1] += ` ${sentence}`;
    else opening += `${sentence} `;
  }
  return opening ? [...found, opening.trim()] : found;
}

/** Discomfort is the one reason for a target that asks for care. */
export const isCaution = (reason: string) => /discomfort/i.test(reason);

// Dates are left alone.
const AMOUNT =
  /(\b\d+(?:[.,]\d+)?(?:–\d+)?(?:%|\s(?:kg|min|minutes?|sets?|reps?)\b)?(?:\s×\s\d+)?(?![\w-]|\s(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)))/;

/** Figures stand out and never break away from their unit. */
function Figures({ text }: { text: string }) {
  return text
    .split(AMOUNT)
    .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));
}

/** Text with its figures picked out. A "Mon · Tue" run wraps between entries. */
export function Prose({ text }: { text: string }) {
  const runs = text.split(" · ");
  if (runs.length === 1) return <Figures text={text} />;
  return runs.map((run, i) => (
    <Fragment key={i}>
      {i > 0 && " "}
      <span className="nt-run">
        <Figures text={run} />
        {i < runs.length - 1 && " ·"}
      </span>
    </Fragment>
  ));
}

/** Each item is one point. What follows its first sentence reads as detail. */
export function Notes({
  items,
  caution = false,
}: {
  items: string[];
  caution?: boolean;
}) {
  return (
    // Safari drops the list role when the bullets are drawn in CSS.
    <ul role="list" className={`nt-list ${caution ? "is-caution" : ""}`}>
      {items.map((item, i) => {
        const [lead, ...detail] = sentences(item);
        return (
          <li key={i}>
            <Prose text={lead} />
            {detail.length > 0 && (
              <>
                {" "}
                <span className="nt-detail">
                  <Prose text={detail.join(" ")} />
                </span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Everywhere else it is called a deload. A reason is stored with its workout and
 * is read back for its limit, also by an older app that shares the log, so only
 * what shows of it changes.
 */
export const inWords = (reason: string) =>
  reason.replace(/^Lighter week\./, "Deload week.");

/** The reason for a target, one point per sentence. */
export const Reason = ({ text }: { text: string }) =>
  text ? (
    <Notes items={points(inWords(text))} caution={isCaution(text)} />
  ) : null;

/** Names on the left, amounts in a column on the right. */
export function Rows({
  label,
  rows,
}: {
  label?: string;
  rows: { key: string | number; name: ReactNode; value: ReactNode }[];
}) {
  return (
    <ul role="list" className="nt-rows" aria-label={label}>
      {rows.map(({ key, name, value }) => (
        <li key={key}>
          <span>{name}</span>
          <span>{value}</span>
        </li>
      ))}
    </ul>
  );
}

/** A second level inside notes or a sheet. */
export const More = ({
  title,
  children,
}: {
  title: ReactNode;
  children: ReactNode;
}) => (
  <details className="nt-more">
    <summary>
      <span>{title}</span>
      <ChevronDown className="nt-chevron" size={17} aria-hidden />
    </summary>
    <div className="nt-body">{children}</div>
  </details>
);
