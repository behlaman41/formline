import { createContext, useContext } from "react";
import type { State } from "../model";
import type { SaveStatus } from "./saver";

export interface Question {
  title: string;
  body: string;
  action: string;
  onConfirm: () => void;
}

export interface AppContext {
  state: State;
  status: SaveStatus;
  /**
   * Apply a domain change. The label is announced with an undo, which needs the
   * state to be untouched since. `undo` can take back just this change instead,
   * also during a workout. It returns null when that is no longer possible.
   */
  act: (
    done: string,
    change: (state: State) => State,
    undo?: (now: State, before: State, after: State) => State | null,
  ) => void;
  ask: (question: Question) => void;
  begin: () => void;
  backup: () => void;
  restore: () => void;
}

export const Context = createContext<AppContext | null>(null);

export function useApp(): AppContext {
  const app = useContext(Context);
  if (!app) throw new Error("Missing app context");
  return app;
}
