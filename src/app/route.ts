import { useSyncExternalStore } from "react";

/**
 * Hash routes keep the back button and reloads working offline.
 *
 * What is on screen changes at once, in the same commit as the tap. The
 * browser's history follows, because going back in it takes a moment. Read the
 * route from here, not from `location.hash`.
 */
export interface Route {
  page: string;
  id: string;
}

/** How a screen relates to the one before it. */
export type Move =
  /** Opened, or the browser went there by itself and animates it. */
  | "none"
  /** Between tabs. */
  | "peer"
  /** The same, dragged there by a finger, which has shown the way already. */
  | "swipe"
  | "push"
  | "back"
  /** Into something that takes the whole screen, and out of it again. */
  | "task"
  | "return";

interface Visit extends Route {
  key: string;
  /** How many screens of this app come before it. */
  index: number;
  /** The page before it, never its id. Null when it was opened from outside. */
  from: string | null;
}
export interface Nav extends Visit {
  move: Move;
  turn: number;
}
/** All that is kept in the browser's history. Nothing in it is personal. */
interface Mark {
  key: string;
  index: number;
  from: string | null;
  /** How many layers of a sheet are open above the screen. */
  layer: number;
}

const TABS = ["today", "history", "exercises", "plan", "settings"];
const TASKS = ["workout", "new", "edit", "build", "summary"];
const ENTRY = ["create", "signin", "join", "recover", "install"];
/** Screens that a detail can go back to, as its Back button names them. */
const NAMES: Record<string, string> = {
  today: "Today",
  history: "History",
  exercises: "Exercises",
  exercise: "Trend",
  session: "Workout",
  summary: "Summary",
  plan: "Plan",
  new: "New plan",
  settings: "Settings",
  account: "Account",
  people: "Admin",
};

export function parseRoute(hash: string): Route {
  const [page = "", ...rest] = hash.replace(/^#\/?/, "").split("/");
  let id = rest.join("/");
  try {
    id = decodeURIComponent(id);
  } catch {
    id = "";
  }
  return { page: page || "today", id };
}
const hashOf = ({ page, id }: Route) =>
  `#/${page}${id ? `/${encodeURIComponent(id)}` : ""}`;
const same = (a: Route, b: Route) => a.page === b.page && a.id === b.id;

/** What a change of screen means, for the motion that explains it. */
export function moveBetween(from: string, to: string): Move {
  if (TASKS.includes(to)) return "task";
  if (TABS.includes(to))
    return TASKS.includes(from) || ENTRY.includes(from) ? "return" : "peer";
  if (from === "signin" && to === "create") return "back";
  return "push";
}

let count = 0;
const newKey = () =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${count++}`;

let nav: Nav | null = null;
/** The screens of this launch, by index. */
const visits: Visit[] = [];
const listeners = new Set<() => void>();
const leaving = new Set<() => void>();

const readMark = (): Mark | null => {
  const mark = (history.state as { formline?: Mark } | null)?.formline;
  return mark && typeof mark.key === "string" ? mark : null;
};

/** Runs while the old screen is still there, to remember where it was. */
export function onLeave(remember: () => void) {
  leaving.add(remember);
  return () => void leaving.delete(remember);
}

function show(visit: Visit, move: Move) {
  for (const remember of leaving) remember();
  visits[visit.index] = visit;
  nav = { ...visit, move, turn: (nav?.turn ?? 0) + 1 };
  for (const listener of listeners) listener();
}

/* The browser's history. Going back in it is asynchronous, so writes wait
   for a step that is under way. */

type Step =
  | { kind: "push" | "replace"; visit: Visit; layer: number }
  /** It leads to this place, or to any layer of that screen. */
  | { kind: "travel"; by: number; index: number; layer: number };
const steps: Step[] = [];
/** A step that takes longer than this was dropped by the browser, and is taken
    again. Too soon on a slow phone, and one Back would become two. */
const LOST = 2000;
let travelling: ReturnType<typeof setTimeout> | undefined;
/** Where the step under way leads, and whether an address came in between. */
let bound = { index: 0, layer: 0, typed: false };
/** Layers that the browser's history has, once every step is done. */
let layered = 0;

function write({ kind, visit, layer }: Step & { kind: "push" | "replace" }) {
  const { key, index, from } = visit;
  const mark: Mark = { key, index, from, layer };
  // Only an address has no mark. If the browser dropped our step for it, we are
  // still there, and it is the place of this very screen.
  const adds = kind === "push" && readMark();
  try {
    history[adds ? "pushState" : "replaceState"](
      { formline: mark },
      "",
      hashOf(visit),
    );
  } catch {
    // Safari limits how often this may be called. The screen is right anyway.
  }
}

function run() {
  while (travelling === undefined && steps.length) {
    const step = steps.shift()!;
    if (step.kind !== "travel") write(step);
    else {
      travelling = setTimeout(arrived, LOST);
      bound = { index: step.index, layer: step.layer, typed: false };
      history.go(step.by);
    }
  }
}

function arrived() {
  clearTimeout(travelling);
  travelling = undefined;
  run();
  if (travelling === undefined) follow();
}

const travel = (by: number, index: number, layer: number) => {
  if (by) steps.push({ kind: "travel", by, index, layer });
};

/** The browser went somewhere. That need not be the step under way. */
function moved() {
  if (travelling === undefined) return follow();
  const mark = readMark();
  if (!mark) return between();
  const { index, layer, typed } = bound;
  const short =
    mark.index > index || (mark.index === index && mark.layer > layer);
  if (!short) arrived();
  else if (typed) {
    // The browser counted from the address, which is one step further on.
    steps.unshift({ kind: "travel", by: -1, index, layer });
    arrived();
  }
  // Otherwise the system's Back got here first, and ours is yet to come.
}

/** An address that was opened while a step was under way. It comes after it. */
function between() {
  const now = start();
  const route = parseRoute(location.hash);
  bound.typed = true;
  if (same(route, now)) return;
  // Still on the way back to a screen from before a reload.
  const back = expected !== "none";
  expected = "none";
  const visit: Visit = {
    ...route,
    key: newKey(),
    index: back ? now.index : now.index + 1,
    from: back ? now.from : now.page,
  };
  layered = 0;
  visits.length = visit.index;
  steps.push({ kind: "push", visit, layer: 0 });
  show(visit, moveBetween(visit.from ?? now.page, route.page));
}

/** Brings the screen in line with wherever the browser went by itself. */
function follow() {
  const now = start();
  const mark = readMark();
  const route = parseRoute(location.hash);
  if (!mark) {
    // A link, a typed address or a hash that was set directly.
    layered = 0;
    if (same(route, now)) {
      write({ kind: "replace", visit: now, layer: 0 });
      return;
    }
    const visit = {
      ...route,
      key: newKey(),
      index: now.index + 1,
      from: now.page,
    };
    visits.length = visit.index;
    write({ kind: "replace", visit, layer: 0 });
    show(visit, moveBetween(now.page, route.page));
  } else if (mark.key !== now.key) {
    layered = mark.layer;
    const known = visits[mark.index];
    show(
      known?.key === mark.key
        ? known
        : { ...route, key: mark.key, index: mark.index, from: mark.from },
      expected,
    );
  } else {
    const before = layered;
    layered = mark.layer;
    // The system's Back closes what is on top, and nothing below it.
    if (layered < before && layered < wanted()) overlays.at(-1)?.dismiss();
  }
  expected = "none";
  balance();
}
/** A Back of ours to a screen from before a reload. */
let expected: Move = "none";

/** The current screen. Sets up history on first use. */
function start(): Nav {
  if (nav) return nav;
  const route = parseRoute(location.hash);
  const mark = readMark();
  const visit: Visit = {
    ...route,
    key: mark?.key ?? newKey(),
    index: mark?.index ?? 0,
    from: mark?.from ?? null,
  };
  nav = { ...visit, move: "none", turn: 0 };
  visits[visit.index] = visit;
  layered = mark?.layer ?? 0;
  if (!mark) write({ kind: "replace", visit, layer: 0 });
  addEventListener("popstate", moved);
  // For browsers that report a link only this way. Otherwise it changes nothing.
  addEventListener("hashchange", () => {
    if (travelling === undefined) follow();
  });
  // A sheet that was open before a reload is gone, and so is its place.
  balance();
  return nav;
}

/** The screen that is shown, or about to be. */
export const here = (): Nav => start();

export const go = (page: string, id = "", replace = false) =>
  open(page, id, replace);

/** To a tab beside this one, by hand. Like a tap on it in every other way. */
export const swipeTo = (page: string) => open(page, "", false, "swipe");

function open(page: string, id: string, replace: boolean, move?: Move) {
  const now = start();
  const route = { page, id };
  if (same(route, now)) {
    // Opening without an address still leaves a complete one behind.
    if (replace && location.hash !== hashOf(now) && !steps.length && !layered)
      write({ kind: "replace", visit: now, layer: 0 });
    return;
  }
  const visit: Visit = {
    ...route,
    key: newKey(),
    index: replace ? now.index : now.index + 1,
    from: replace ? now.from : now.page,
  };
  if (replace) travel(-layered, now.index, 0);
  // The place of an open sheet is taken over instead of being left behind.
  else travel(-Math.max(0, layered - 1), now.index, 1);
  steps.push({
    kind: replace || layered ? "replace" : "push",
    visit,
    layer: 0,
  });
  layered = 0;
  visits.length = visit.index;
  show(visit, move ?? moveBetween(now.page, page));
  run();
}

/** The name of the screen that `goBack` leads to. */
export const backName = (parent: string) => {
  const { from } = here();
  return NAMES[from ?? parent] ?? NAMES[parent];
};

/**
 * Returns to the screen this one was opened from, where it was left. One that
 * was opened from outside the app leads to its logical parent instead.
 */
export function goBack(parent: string) {
  const now = start();
  // Still on the way there. A second one would leave that screen as well.
  if (expected !== "none") return;
  if (now.from === null || !now.index || !NAMES[now.from]) {
    // The browser has nothing of ours to go back to.
    open(parent, "", true, "back");
    return;
  }
  const by = -1 - layered;
  const known = visits[now.index - 1];
  layered = 0;
  if (known) show(known, TASKS.includes(now.page) ? "return" : "back");
  else expected = "back";
  travel(by, now.index - 1, Infinity);
  run();
}

/** Leaves a task for a tab, without a second copy of it in the history. */
export function leave(page: string) {
  const now = start();
  // Still on the way out. What the screen says until then comes too late.
  if (expected !== "none") return;
  if (now.from === "new" && now.index) return leaveBoth(page);
  const before = visits[now.index - 1];
  // After a reload only its name is known.
  if (now.from === page && (before?.page ?? page) === page) goBack(page);
  else go(page, "", true);
}

/** A split was opened from the question about a new plan, which goes with it. */
function leaveBoth(page: string) {
  const now = start();
  const index = now.index - 1;
  const from = visits[index]?.from ?? null;
  const before = visits[index - 1];
  if (from === page && before?.page === page) {
    travel(-2 - layered, index - 1, Infinity);
    layered = 0;
    show(before, "return");
  } else {
    const visit: Visit = { page, id: "", key: newKey(), index, from };
    travel(-1 - layered, index, 0);
    steps.push({ kind: "replace", visit, layer: 0 });
    layered = 0;
    visits.length = index;
    show(visit, moveBetween(now.page, page));
  }
  run();
}

/* Sheets. Each layer has a place in the history, so Back closes it first. */

interface Overlay {
  /** One, or two for a view inside a sheet that leads back to the first. */
  layers: number;
  /** Closes the top layer. */
  dismiss: () => void;
  /** Only catches Back. Nothing is on top of the screen. */
  guard?: boolean;
}
const overlays: Overlay[] = [];
const wanted = () => overlays.reduce((sum, { layers }) => sum + layers, 0);
let balancing: ReturnType<typeof setTimeout> | undefined;

/**
 * Steps for what opens are added at once, before it is drawn: iOS keeps a
 * picture of the screen at that moment and shows it during a swipe back.
 */
function deepen() {
  if (travelling !== undefined || steps.length) return;
  while (layered < wanted())
    write({ kind: "push", visit: start(), layer: ++layered });
}

/** Soon, so a sheet that takes over from another changes nothing. */
function balance() {
  if (balancing !== undefined) return;
  balancing = setTimeout(() => {
    balancing = undefined;
    if (travelling !== undefined || steps.length) return;
    const target = wanted();
    if (target < layered) {
      travel(target - layered, start().index, target);
      layered = target;
      run();
    } else deepen();
  });
}

/** Puts a sheet on top. Returns how to change its layers and take it away. */
export function openOverlay(dismiss: () => void, layers = 1) {
  start();
  const overlay: Overlay = { layers, dismiss };
  overlays.push(overlay);
  deepen();
  balance();
  watchers.forEach((watcher) => watcher());
  return {
    setLayers(next: number) {
      overlay.layers = next;
      deepen();
      balance();
    },
    close() {
      const at = overlays.indexOf(overlay);
      if (at >= 0) overlays.splice(at, 1);
      balance();
      watchers.forEach((watcher) => watcher());
    },
  };
}

/**
 * Asks before the system's Back leaves a screen with unsaved work. It sits
 * below every sheet, so Back still closes those first. One that takes the
 * place of another adds no step. Returns how to stop.
 */
export function guardBack(ask: () => void, instead = false) {
  start();
  const overlay: Overlay = { layers: 1, dismiss: ask, guard: true };
  overlays.unshift(overlay);
  if (!instead) deepen();
  balance();
  return () => {
    const at = overlays.indexOf(overlay);
    if (at >= 0) overlays.splice(at, 1);
    balance();
  };
}

/**
 * The sheet on top was answered with something that leaves this screen. It
 * stays in sight until the next one is drawn, but Back has nothing to close.
 */
export function answerOverlay() {
  overlays.pop();
  watchers.forEach((watcher) => watcher());
}

/** Whether a sheet or a dialog waits for an answer. One that leaves does not. */
export const overlayOpen = () => overlays.some(({ guard }) => !guard);
const watchers = new Set<() => void>();
export const watchOverlays = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useRoute = (): Nav => useSyncExternalStore(subscribe, here);

/**
 * Lets a plain tap on any link to a screen change it at once. Everything else
 * about links stays with the browser, such as opening one in a new tab.
 */
export function followLink(event: {
  target: EventTarget;
  defaultPrevented: boolean;
  preventDefault: () => void;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}) {
  const { button, metaKey, ctrlKey, shiftKey, altKey } = event;
  if (event.defaultPrevented || button) return;
  if (metaKey || ctrlKey || shiftKey || altKey) return;
  const link = (event.target as Element).closest('a[href^="#/"]');
  if (!link || link.hasAttribute("target")) return;
  event.preventDefault();
  const { page, id } = parseRoute(link.getAttribute("href")!);
  go(page, id);
}
