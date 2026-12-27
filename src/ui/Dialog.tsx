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
  actions,
  onClose,
}: {
  title: string;
  body: string;
  /** The buttons, the most likely one first. */
  actions: ReactNode;
  onClose: () => void;
}) => (
  <Modal
    kind={body.length > LONG ? "sheet" : "dialog"}
    title={title}
    onClose={onClose}
    footer={actions}
  >
    <p className="ui-panel-text">{body}</p>
  </Modal>
);
