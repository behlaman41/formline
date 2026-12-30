import { ChevronRight } from "lucide-react";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { unfold } from "../app/unfold";
import { focusQuietly } from "../ui/focus";
import { canFocus, InlineStatus } from "../ui/InlineStatus";
import { Sheet } from "../ui/Sheet";
import { coverTap } from "../ui/tap";
import { tellChange } from "./LiftStatus";
import { paneOf, putAt, viewOf } from "./in-pane";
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
import { useWholeLines } from "./top-edge";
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

/** What is to be where, once the list is another one. All are selectors. */
interface Hold {
  at: string;
  /** How far below the top edge. */
  view: number;
  /** What has to be in sight, whatever that takes. */
  see?: string;
  /** A row to hold instead, if it is still there right before the other. Its
      button is held if its top was out of sight, because the text can grow. */
  row?: { is: string; button: number };
}

const rowOf = (id: string) => `[data-finding="${CSS.escape(id)}"]`;
const SAID = "[data-status]";

const Chevron = () => (
  <ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" />
);

/**
 * Goes before everything else, because effects run in that order. InlineStatus
 * looks where its line is, and by then the list has to be in its place.
 */
function First({ run }: { run: () => void }) {
  useLayoutEffect(run);
  return null;
}

/** One finding. What can be done about it goes last. */
function Row({
  item,
  open,
  onWhy,
  children,
}: {
  item: Finding;
  open: boolean;
  onWhy: (event: MouseEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  return (
    <article className="rv-row" data-finding={item.id}>
      <h3 tabIndex={-1}>{item.place}</h3>
      <p className="rv-text">{item.text}</p>
      <details className="rv-why" open={open}>
        <summary onClick={onWhy}>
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
  waiting,
  onClose,
}: Pick<BuilderProps, "draft" | "update" | "saving" | "error" | "retry"> & {
  /** How many things Week itself still has to check. */
  waiting: number;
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
  /** Reasons that are open. A row that goes and comes back has the same one. */
  const [whys, setWhys] = useState<Record<string, boolean>>({});
  /** For a screen reader only. The rows show it to everyone else. */
  const [told, setTold] = useState({ text: "", turn: 0 });
  /** Two rows can have one name, and the same words twice are not read again. */
  const tell = (text: string) =>
    setTold(({ turn }) => ({ text, turn: turn + 1 }));

  const root = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLElement>(null);
  const showWholeLines = useWholeLines(root, cover);
  const latest = useRef({ draft, update, saving });
  latest.current = { draft, update, saving };
  /** What gets the focus if it goes away with its row. */
  const next = useRef<string | null>(null);
  const hold = useRef<Hold | null>(null);
  /** Where the button of the last change was, and where that left the list. It
      has no `top` until everything that moves the list for it has done so. */
  const made = useRef<{ view: number; top?: number } | null>(null);

  const find = (selector: string) =>
    root.current?.querySelector<HTMLElement>(selector);
  /** However long the list gets, the top edge and Close stay where they are. */
  const steady = () => {
    const panel = root.current?.closest<HTMLElement>(".ui-panel");
    if (panel) panel.style.height = `${panel.offsetHeight}px`;
  };
  const toggle = (event: MouseEvent<HTMLElement>) => {
    steady();
    return unfold(event);
  };
  /** The only way to the draft. A second answer can come before the next render,
      so it has to find this one. */
  const write = (draft: Draft, focus: string) => {
    next.current = focus;
    steady();
    latest.current.draft = draft;
    latest.current.update(draft);
  };
  /** Nobody has scrolled since the last change. */
  const untouched = () =>
    made.current?.top !== undefined &&
    Math.abs(paneOf(root.current)!.scrollTop - made.current.top) <= 1;
  /** The row that a status speaks of, if it has more to offer. */
  const before = (row: string, status: string) => {
    const node = find(row);
    return node && node.nextElementSibling === find(status) ? node : null;
  };
  const place = () => {
    const to = hold.current;
    hold.current = null;
    if (!to) return;
    const see = to.see ? find(to.see) : null;
    const row = to.row && before(to.row.is, to.at);
    const button = row?.querySelector<HTMLElement>(".rv-do");
    if (button && to.view < 0) return putAt(button, to.row!.button, see);
    const node = row || find(to.at);
    if (node?.offsetParent) putAt(node, to.view, see);
  };
  useLayoutEffect(() => {
    // Another row can be under the finger now.
    coverTap();
    const to = next.current;
    next.current = null;
    if (to === null) return;
    const dialog = root.current!.closest("dialog")!;
    const { activeElement } = document;
    // WebKit gives the focus to the dialog when a button in it is tapped.
    if (
      !activeElement ||
      activeElement === document.body ||
      activeElement === dialog
    ) {
      const wanted = to ? find(to) : null;
      const node =
        (canFocus(wanted) && wanted) || dialog.querySelector<HTMLElement>("h2");
      if (node) focusQuietly(node);
    }
    // Whoever uses the keys has to see what they are on.
    const on = document.activeElement as HTMLElement | null;
    if (on && root.current!.contains(on) && !on.hasAttribute("data-quiet"))
      putAt(on, undefined, on);
    // Last, because a row that has more to offer keeps the focus, and that can
    // have moved the list just now. From here on only a person does.
    if (made.current) made.current.top ??= paneOf(root.current)!.scrollTop;
    showWholeLines();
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
        // "Day 1" stays on one line.
        text: item.change.done.replace(/\b(day) (?=\d)/i, "$1\u00a0"),
        at: item.id,
        dayId: item.dayIds[0] ?? draft.dayId,
      }),
    );
    setSpot({ group, index, id: item.id });
    tell("");
    const row = rowOf(item.id);
    const button = viewOf(find(`${row} .rv-do`)!);
    made.current = { view: button };
    // What was done is said where the row began, or below a row that stays.
    hold.current = {
      at: SAID,
      row: { is: row, button },
      view: viewOf(find(row)!),
      see: SAID,
    };
    write(after, `${SAID} button`);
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
    tell(`${said}: ${item.place}`);
    const heading = beside ? `${rowOf(beside.id)} h3` : "";
    // The next one takes its place. The one before it stays where it is.
    const from = find(rowOf((list[at + 1] ? item : (beside ?? item)).id));
    if (beside && from?.offsetParent)
      hold.current = {
        at: rowOf(beside.id),
        view: viewOf(from),
        see: heading,
      };
    write(after, heading);
  };

  /** Opens the list that a row comes back to, as far down as the row is. */
  const reveal = (draft: Draft, id: string) => {
    const { findings, kept } = review(draft);
    const actions = findings.filter((x) => x.change);
    const lists: Record<Folded, Finding[]> = {
      more: actions.slice(FIRST),
      advice: findings.filter((x) => !x.change),
      kept,
    };
    for (const group of Object.keys(lists) as Folded[]) {
      const at = lists[group].findIndex((x) => x.id === id);
      if (at < 0) continue;
      setOpen((was) => ({ ...was, [group]: true }));
      setPages((was) => ({
        ...was,
        [group]: Math.max(
          was[group] ?? PAGE,
          Math.ceil((at + 1) / PAGE) * PAGE,
        ),
      }));
    }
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
              tell("");
              const row = rowOf(current.at);
              const button = `${row} .rv-do`;
              reveal(back, current.at);
              // All is as it was. Someone who scrolled gets the row where the
              // line is that they tapped.
              hold.current = untouched()
                ? { at: button, view: made.current!.view }
                : { at: row, view: viewOf(before(row, SAID) ?? find(SAID)!) };
              write(back, button);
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

  const whyOf = ({ id }: Finding) => ({
    open: !!whys[id],
    onWhy: (event: MouseEvent<HTMLElement>) => {
      const is = toggle(event);
      setWhys((was) => ({ ...was, [id]: is }));
    },
  });
  const suggestion =
    (group: Spot["group"], list: Finding[]) =>
    (item: Finding, index: number) => (
      <Row key={item.id} item={item} {...whyOf(item)}>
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
    <Row key={item.id} item={item} {...whyOf(item)}>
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
            const is = toggle(event);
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
            onClick={({ currentTarget }) => {
              const row = rowOf(items[shown].id);
              // The first new one starts where this was.
              hold.current = {
                at: row,
                view: viewOf(currentTarget),
                see: `${row} h3`,
              };
              next.current = hold.current.see!;
              steady();
              // With more to come it stays, further down than anyone is.
              currentTarget.blur();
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
        ? advice.length > 1
          ? "A few things to consider."
          : "One thing to consider."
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
        <First run={place} />
        <LongTitle>{TITLE}</LongTitle>
        {/* InlineStatus brings an Undo back that ends up above this. */}
        <i className="rv-edge" data-cover aria-hidden="true">
          <i ref={cover} />
        </i>
        <p className="fl-sr" role="status">
          <span key={told.turn}>{told.text}</span>
        </p>
        <p className="rv-headline">{summary}</p>
        {/* Week also says what no change here can solve. */}
        {!findings.length && waiting > 0 && (
          <p className="rv-note">
            Week still has {waiting} {waiting > 1 ? "things" : "thing"} to
            check.
          </p>
        )}
        {(actions.length > 0 || current) && (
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
