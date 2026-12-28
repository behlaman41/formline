import type { ReactNode } from "react";
import { Modal } from "./Modal";

/** More than this does not fit a small box comfortably on a phone. */
const LONG = 170;

/**
 * A short decision with a consequence. Its actions are the ones to choose
 * from, so there is no Close button, and dismissing it always means cancel.
 */
export const Dialog = ({
  title,
  body,
  detail,
  actions,
  onClose,
}: {
  title: string;
  body: string;
  /** Facts to weigh, above the body. They need the room of a sheet. */
  detail?: ReactNode;
  /** The buttons, the most likely one first. */
  actions: ReactNode;
  onClose: () => void;
}) => (
  <Modal
    kind={detail || body.length > LONG ? "sheet" : "dialog"}
    title={title}
    onClose={onClose}
    footer={actions}
  >
    {detail}
    <p className="ui-panel-text">{body}</p>
  </Modal>
);
