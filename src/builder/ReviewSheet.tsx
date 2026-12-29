import { ChevronRight } from "lucide-react";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { unfold } from "../app/unfold";
import { focusQuietly } from "../ui/focus";
import { InlineStatus } from "../ui/InlineStatus";
import { Sheet } from "../ui/Sheet";
import { coverTap } from "../ui/tap";
import { tellChange } from "./LiftStatus";
import { LongTitle } from "./LongTitle";
import type { BuilderProps, Draft } from "./model";
import {
  applyFinding,
  keepFinding,
  review,
  unkeepFinding,
  type Finding,
} from "./review";
import { changeOf, undoChange, type Change } from "./slot-edits";
import "./review-sheet.css";

const TITLE = "Review my week";
/** Suggested changes in sight before anything is opened. */
const FIRST = 2;
/** Rows that an opened list starts with. */
const PAGE = 5;

/** What the reason rests on, in the words a person reads. */
const SURE: Record<Finding["sure"], string> = {
  strong: "Strong evidence",
  moderate: "Moderate evidence",
  "rule of thumb": "Rule of thumb",
  "your setting": "Your setting",
};

type Folded = "more" | "advice" | "kept";
const FOLDS: Record<Folded, string> = {
  more: "More suggestions",
  advice: "Worth knowing",
  kept: "Kept as it is",
};

/** Where a change was made: beside its finding, or in the place that left. */
interface Spot {
  group: "lead" | Folded;
  index: number;
  id: string;
}

const rowOf = (id: string) => `[data-finding="${CSS.escape(id)}"]`;

const Chevron = () => (
  <ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" />
);

/** One finding. What can be done about it goes last. */
function Row({ item, children }: { item: Finding; children: ReactNode }) {
  return (
    <article className="rv-row" data-finding={item.id}>
      <h3 tabIndex={-1}>{item.place}</h3>
      <p className="rv-text">{item.text}</p>
      <details className="rv-why">
        <summary onClick={unfold}>
          Why<span className="fl-sr">: {item.place}</span>
          <Chevron />
        </summary>
        <p>
          <b>{SURE[item.sure]}.</b> {item.why}
        </p>
      </details>
      <div className="rv-actions">{children}</div>
    </article>
  );
}

/**
 * A second opinion on the whole week, for when someone asks for one. Each change
 * is made by itself, and then the week is read again. It asks for no answer:
 * Close leads back to Week, whatever is still in the list.
 */
export default function ReviewSheet({
  draft,
  update,
  saving,
  error,
  retry,
  onClose,
}: Pick<BuilderProps, "draft" | "update" | "saving" | "error" | "retry"> & {
  onClose: () => void;
}) {
  const found = useMemo(() => review(draft), [draft]);
  const { headline, findings, kept } = found;
  const actions = findings.filter((x) => x.change);
  const advice = findings.filter((x) => !x.change);

  /** The last change, and the only one with an Undo. It ends with the sheet. */
  const [change, setChange] = useState<Change | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [open, setOpen] = useState<Partial<Record<Folded, boolean>>>({
    // Without a change to offer, this is what someone came for.
    advice: !actions.length,
  });
  const [pages, setPages] = useState<Partial<Record<Folded, number>>>({});
  /** For a screen reader only. The rows show it to everyone else. */
  const [told, setTold] = useState("");

  const root = useRef<HTMLDivElement>(null);
  const latest = useRef({ draft, update, saving });
  latest.current = { draft, update, saving };
  /** What gets the focus if it goes away with its row. */
  const next = useRef<string | null>(null);

  /** The only way to the draft. A second answer can come before the next render,
      so it has to find this one. */
  const write = (draft: Draft, focus: string) => {
    next.current = focus;
    // As the list gets shorter, the top edge and Close stay where they are.
    const panel = root.current?.closest<HTMLElement>(".ui-panel");
    if (panel) panel.style.height = `${panel.offsetHeight}px`;
    latest.current.draft = draft;
    latest.current.update(draft);
  };
  useLayoutEffect(() => {
    // Another row can be under the finger now.
    coverTap();
    const to = next.current;
    next.current = null;
    const { activeElement } = document;
    if (to === null || (activeElement && activeElement !== document.body))
      return;
    const node =
      (to && root.current?.querySelector<HTMLElement>(to)) ||
      root.current?.closest("dialog")?.querySelector<HTMLElement>("h2");
    if (node) focusQuietly(node);
  }, [found, pages, error]);

  const apply = (item: Finding, group: Spot["group"], index: number) => {
    const { draft, saving } = latest.current;
    const after = saving ? draft : applyFinding(draft, item);
    // The week is not the one it was about any more.
    if (after === draft || !item.change) return;
    // What was said of an earlier change to a lift is history by now.
    tellChange(null);
    setChange(
      changeOf(draft, after, {
        text: item.change.done,
        at: item.id,
        dayId: item.dayIds[0] ?? draft.dayId,
      }),
    );
    setSpot({ group, index, id: item.id });
    setTold("");
    write(after, "");
  };
  /** `list` is what the row is in, so the focus can go to the one beside it. */
  const answer = (
    item: Finding,
    list: Finding[],
    edit: typeof keepFinding,
    said: string,
  ) => {
    const { draft, saving } = latest.current;
    const after = saving ? draft : edit(draft, item.id);
    if (after === draft) return;
    const at = list.indexOf(item);
    const beside = list[at + 1] ?? list[at - 1];
    setTold(`${said}: ${item.place}`);
    write(after, beside ? `${rowOf(beside.id)} h3` : "");
  };

  // Nothing is said of a change that is not there any more.
  const current = change && undoChange(draft, change) ? change : null;
  // The same object for as long as it says the same, or its time starts over.
  const message = useMemo(
    () =>
      current && {
        text: current.text,
        undo: saving
          ? undefined
          : () => {
              const { draft, saving } = latest.current;
              // Only the lifts go back. What someone kept since stays kept.
              const back = saving ? null : undoChange(draft, current);
              if (!back) return;
              setChange(null);
              setTold("");
              write(back, `${rowOf(current.at)} .rv-do`);
            },
      },
    [current, saving],
  );
  const status = (
    <InlineStatus
      key={`status-${spot?.id}`}
      message={message}
      onDone={() => setChange(null)}
      vacated
      returnTo={spot ? `${rowOf(spot.id)} .rv-do` : undefined}
      className="rv-said"
    />
  );
  /** With the last change in its place, also once its row is back. */
  const withStatus = (
    group: Spot["group"],
    items: Finding[],
    row: (item: Finding, index: number) => ReactNode,
  ) => {
    const rows = items.map(row);
    if (spot?.group === group) {
      const at = items.findIndex((x) => x.id === spot.id);
      rows.splice(at < 0 ? spot.index : at + 1, 0, status);
    }
    return rows;
  };

  const suggestion =
    (group: Spot["group"], list: Finding[]) =>
    (item: Finding, index: number) => (
      <Row key={item.id} item={item}>
        {item.change && (
          <button
            type="button"
            // One of them leads: the first that the review would act on.
            className={`rv-do ${item === actions[0] ? "ui-primary" : "ui-secondary"}`}
            aria-label={`${item.change.action}: ${item.place}`}
            aria-disabled={saving || undefined}
            onClick={() => apply(item, group, index)}
          >
            {item.change.action}
          </button>
        )}
        <button
          type="button"
          className="ui-quiet"
          aria-label={`Keep it as it is: ${item.place}`}
          aria-disabled={saving || undefined}
          onClick={() => answer(item, list, keepFinding, "Kept as it is")}
        >
          Keep it as it is
        </button>
      </Row>
    );
  const keptRow = (item: Finding) => (
    <Row key={item.id} item={item}>
      <button
        type="button"
        className="ui-quiet"
        aria-label={`Suggest again: ${item.place}`}
        aria-disabled={saving || undefined}
        onClick={() => answer(item, kept, unkeepFinding, "Suggested again")}
      >
        Suggest again
      </button>
    </Row>
  );

  const fold = (
    group: Folded,
    items: Finding[],
    row: (item: Finding, index: number) => ReactNode,
  ) => {
    // The last one can go while its Undo is still there.
    if (!items.length)
      return spot?.group === group ? <div key={group}>{status}</div> : null;
    const shown = pages[group] ?? PAGE;
    const rest = items.length - shown;
    return (
      <details className="rv-fold" key={group} open={!!open[group]}>
        <summary
          onClick={(event) => {
            const is = unfold(event);
            setOpen((was) => ({ ...was, [group]: is }));
          }}
        >
          <span>{FOLDS[group]}</span>
          <b>{items.length}</b>
          <Chevron />
        </summary>
        <div className="rv-rows">
          {withStatus(group, items.slice(0, shown), row)}
        </div>
        {rest > 0 && (
          <button
            type="button"
            className="ui-quiet rv-next"
            onClick={() => {
              next.current = `${rowOf(items[shown].id)} h3`;
              setPages((was) => ({ ...was, [group]: shown + PAGE }));
            }}
          >
            Show {Math.min(rest, PAGE)} more
          </button>
        )}
      </details>
    );
  };

  const lead = actions.slice(0, FIRST);
  const summary =
    headline ??
    (actions.length
      ? actions.length > 1
        ? "Some things you could change."
        : "One thing you could change."
      : advice.length
        ? "No changes to suggest."
        : spot || kept.length
          ? "Nothing else to suggest."
          : "Nothing to suggest for this week.");

  return (
    <Sheet
      title={TITLE}
      view="review-week"
      onClose={onClose}
      footer={
        (error || !actions.length) && (
          <>
            {error && (
              <div className="sb-error rv-error" role="alert">
                <span>{error}</span>
                <button
                  type="button"
                  className="ui-quiet"
                  onClick={() => {
                    next.current = "";
                    retry();
                  }}
                >
                  Try again
                </button>
              </div>
            )}
            {!actions.length && (
              <button type="button" className="ui-primary" onClick={onClose}>
                Back to my week
              </button>
            )}
          </>
        )
      }
    >
      <div className="rv" ref={root}>
        <LongTitle>{TITLE}</LongTitle>
        {/* InlineStatus brings an Undo back that ends up above this. */}
        <i className="rv-edge" data-cover aria-hidden="true" />
        <p className="fl-sr" role="status">
          {told}
        </p>
        <p className="rv-headline">{summary}</p>
        {(actions.length > 0 || spot) && (
          <p className="rv-note">
            Changes go into your draft. You can undo each one right after.
          </p>
        )}
        {(lead.length > 0 || spot?.group === "lead") && (
          <div className="rv-rows">
            {withStatus("lead", lead, suggestion("lead", actions))}
          </div>
        )}
        {fold("more", actions.slice(FIRST), suggestion("more", actions))}
        {fold("advice", advice, suggestion("advice", advice))}
        {fold("kept", kept, keptRow)}
      </div>
    </Sheet>
  );
}
