import { Check } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The check beside a choice. Its slot is always there, so a label never moves.
 * It follows the input before it, or the button around it (aria-pressed).
 * Circles are for one of several, squares for any number, bare for chips.
 */
export const Mark = ({
  shape = "bare",
}: {
  shape?: "circle" | "square" | "bare";
}) => (
  <i className={`ui-mark is-${shape}`} aria-hidden="true">
    <Check size={16} strokeWidth={2.5} />
  </i>
);

/** A setting that takes effect at once. The whole row is the control. */
export function SwitchRow({
  title,
  note,
  checked,
  busy,
  onChange,
}: {
  title: ReactNode;
  note?: ReactNode;
  checked: boolean;
  /** Waiting for a server. The switch keeps its confirmed position meanwhile. */
  busy?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="ui-switch-row" data-busy={busy || undefined}>
      <span className="ui-row-text">
        <b>{title}</b>
        {note && (
          <small>
            <span className="ui-switch-note">{note}</span>
            {busy && (
              <span className="ui-switch-busy">
                <i className="ui-spinner" aria-hidden="true" />
                Updating…
              </span>
            )}
          </small>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        aria-busy={busy || undefined}
        onChange={(event) => {
          // Not disabled meanwhile, which would lose the focus.
          if (!busy) onChange(event.target.checked);
        }}
      />
      <i className="ui-switch" aria-hidden="true" />
    </label>
  );
}
