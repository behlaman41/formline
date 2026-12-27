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
  /** Apply a domain change. A returned label is announced with an undo. */
  act: (done: string, change: (state: State) => State) => void;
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
