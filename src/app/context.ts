import { createContext, useContext, type ReactNode } from "react";
import type { State } from "../model";
import type { SaveStatus } from "./saver";

export interface Question {
  title: string;
  body: string;
  /** Facts to weigh, above the body. */
  detail?: ReactNode;
  action: string;
  /** It destroys or replaces something, so its button is red. */
  danger?: boolean;
  onConfirm: () => void;
}

export interface AppContext {
  state: State;
  /**
   * Apply a domain change. The label is announced with an undo, which needs the
   * state to be untouched since. `undo` can take back just this change instead,
   * also during a workout. It returns null when that is no longer possible.
   * `at` names where it happened. A screen with a `StatusAt` of that name says
   * it there, with Undo beside it. The change is stored at once. `draw` can
   * choose the moment at which it is shown.
   */
  act: (
    done: string,
    change: (state: State) => State,
    undo?: (now: State, before: State, after: State) => State | null,
    at?: string,
    draw?: (show: () => void) => void,
  ) => void;
  ask: (question: Question) => void;
  /** Starts the next workout. `change` is made to it before it is shown. */
  begin: (change?: (started: State) => State) => void;
  backup: () => void;
  restore: () => void;
  /** Asks, and then puts this log in place of the one on this device. */
  replaceLog: (log: State, name: string) => void;
}

export const Context = createContext<AppContext | null>(null);
export const StatusContext = createContext<SaveStatus>({ kind: "saved" });

export function useApp(): AppContext {
  const app = useContext(Context);
  if (!app) throw new Error("Missing app context");
  return app;
}

export function useSaveStatus(): SaveStatus {
  return useContext(StatusContext);
}
