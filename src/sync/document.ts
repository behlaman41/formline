import type { State } from "../model";
import { exportData, importData } from "../storage";

/** What is uploaded: the value of a backup file. Throws if it is invalid. */
export const documentOf = (state: State): unknown =>
  JSON.parse(exportData(state));

/** The training data in a document, or null if this app cannot read it. */
export function readDocument(document: unknown): State | null {
  try {
    return importData(JSON.stringify(document));
  } catch {
    return null;
  }
}

/** Without indentation, which counts towards the size limit. */
export const uploadText = (document: unknown) => JSON.stringify(document);

export const uploadBytes = (document: unknown) =>
  new TextEncoder().encode(uploadText(document)).length;

/**
 * The same JSON value, whatever the order of keys. A key holding undefined
 * counts as absent, because JSON has no such thing.
 */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const present = (object: Record<string, unknown>) =>
    Object.keys(object).filter((key) => object[key] !== undefined);
  const keys = present(left);
  return (
    keys.length === present(right).length &&
    keys.every(
      (key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]),
    )
  );
}
