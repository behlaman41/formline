/**
 * One place that starts motion from script. CSS owns simple reversible states;
 * this is for screens, sheets and messages, which come and go.
 *
 * Nothing in the app may wait for these. `then` only tidies up, and runs on
 * finish, on cancel, when the app is hidden and when motion is turned off.
 */
type Curve =
  | "--e-out"
  | "--e-move"
  | "--e-enter"
  | "--e-exit"
  | "--e-sheet-out"
  | "linear";
export type Time =
  | "--t-enter"
  | "--t-exit"
  | "--t-sheet-in"
  | "--t-sheet-out"
  | "--t-peer"
  | "--t-move"
  | "--t-select"
  | number;

const quiet =
  typeof matchMedia === "function"
    ? matchMedia("(prefers-reduced-motion: reduce)")
    : null;
export const still = () => quiet?.matches ?? true;

/** Runs once when reduced motion is switched on while an animation is running. */
export function watchQuietChange(onQuiet: () => void): () => void {
  if (!quiet) return () => {};
  const handler = () => {
    if (quiet.matches) onQuiet();
  };
  quiet.addEventListener("change", handler);
  return () => quiet.removeEventListener("change", handler);
}

/** One-shot motion handoffs across screen mounts within a single launch. */
let openingClaimed = false;
let accountShellArrived = false;
let accountSetupArrived = false;
let firstPlanArrived = false;

/** Claims the cold-open entry choreography once per fresh launch. */
export function claimOpening(): boolean {
  if (openingClaimed) return false;
  openingClaimed = true;
  return true;
}

/** Marks the launch past its initial open so later returns stay quiet. */
export function skipOpening(): void {
  openingClaimed = true;
}

/** Notes that an account was just created or signed in, for continuous arrival. */
export function markAccountArrived(): void {
  accountShellArrived = true;
  accountSetupArrived = true;
}

/** Consumes the Shell arrival handoff right after an account is made or signed in. */
export function consumeAccountShellArrival(): boolean {
  if (!accountShellArrived) return false;
  accountShellArrived = false;
  return true;
}

/** Consumes the Setup step-1 arrival handoff unconditionally on first render. */
export function consumeAccountArrived(): boolean {
  if (!accountSetupArrived) return false;
  accountSetupArrived = false;
  return true;
}

/** Clears any unconsumed account arrival flags when leaving entry for elsewhere. */
export function clearAccountArrived(): void {
  accountShellArrived = false;
  accountSetupArrived = false;
}

/** Notes that a new person's first plan was just accepted, for Today's arrival. */
export function markFirstPlanArrival(): void {
  firstPlanArrived = true;
}

export function consumeFirstPlanArrival(): boolean {
  if (!firstPlanArrived) return false;
  firstPlanArrived = false;
  return true;
}

const tokens = new Map<string, string>();
/** Read once. The tokens never change while the app is open. */
function token(name: string): string {
  let value = tokens.get(name);
  if (value === undefined) {
    value = getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim();
    tokens.set(name, value);
  }
  return value;
}
const ms = (time: Time) => {
  if (typeof time === "number") return time;
  const text = token(time);
  return parseFloat(text) * (text.endsWith("ms") ? 1 : 1000) || 0;
};

const running = new Set<Animation>();
function settleAll() {
  for (const animation of [...running]) animation.finish();
}
if (quiet) {
  quiet.addEventListener("change", () => still() && settleAll());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") settleAll();
  });
}

/** Transform and opacity, and the clip of one line. Nothing when motion is off. */
export function play(
  node: Element | null | undefined,
  frames: Keyframe[],
  time: Time,
  curve: Curve,
  { hold = false, then }: { hold?: boolean; then?: () => void } = {},
): Animation | undefined {
  if (!node || still() || document.visibilityState === "hidden") {
    then?.();
    return;
  }
  const animation = node.animate(frames, {
    duration: ms(time),
    easing: curve === "linear" ? curve : token(curve) || "ease-out",
    // Something about to be removed must not flash back for a frame.
    fill: hold ? "forwards" : "none",
  });
  running.add(animation);
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    running.delete(animation);
    then?.();
  };
  animation.onfinish = end;
  animation.oncancel = end;
  return animation;
}

/** Where a moving element is right now, so that a reversal starts there. */
export function presentY(node: Element): number {
  const { transform } = getComputedStyle(node);
  return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
}

/** The time for what is left of a move, never too short to be seen. */
export const remaining = (time: Time, part: number) =>
  Math.max(70, ms(time) * Math.min(1, Math.max(0, part)));
