import { Modal, type ModalProps } from "./Modal";

/**
 * A panel from the bottom for a side task. Render it to open it and stop
 * rendering it to close it: it plays both ways by itself. A sheet that replaces
 * another one in the same commit takes over its panel.
 */
export const Sheet = (props: ModalProps) => <Modal kind="sheet" {...props} />;
