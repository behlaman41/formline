import type { State } from "../model";
import { exportCompactData, validateBackup } from "../storage";

/** What is uploaded: the value of a backup file. Throws if it is invalid. */
export const documentOf = (state: State): unknown =>
  JSON.parse(exportCompactData(state));

/** The training data in a document, or null if this app cannot read it. */
export function readDocument(document: unknown): State | null {
  try {
    return structuredClone(validateBackup(document));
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
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameJson(a[i], b[i])) return false;
    return true;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  let leftCount = 0;
  for (const key in left) {
    if (!Object.hasOwn(left, key)) continue;
    const lv = left[key];
    if (lv === undefined) continue;
    leftCount++;
    if (!Object.hasOwn(right, key) || !sameJson(lv, right[key])) return false;
  }
  let rightCount = 0;
  for (const key in right) {
    if (!Object.hasOwn(right, key)) continue;
    if (right[key] !== undefined) rightCount++;
  }
  return leftCount === rightCount;
}
