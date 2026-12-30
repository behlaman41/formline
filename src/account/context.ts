import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Question } from "../app/context";
import { message } from "../app/data";
import type { Accounts, AccountsView } from "./client";
import { AccountError } from "./errors";

export interface AccountContext {
  accounts: Accounts;
  ask: (question: Question) => void;
  /** Opens the open question about which log to keep. */
  decide: () => void;
}

export const AccountsContext = createContext<AccountContext | null>(null);

/** Whether the question about which log to keep is on screen. */
export const DecidingContext = createContext(false);

export function useAccounts(): AccountContext & { view: AccountsView } {
  const context = useContext(AccountsContext);
  if (!context) throw new Error("Missing accounts context");
  const { accounts } = context;
  const view = useSyncExternalStore(accounts.subscribe, accounts.getView);
  return { ...context, view };
}

const reason = (cause: unknown) => ({
  error: message(cause),
  code: cause instanceof AccountError ? cause.code : "",
});

/** One request at a time, with what went wrong in words. */
export function useTask() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState({ error: "", code: "" });
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    // Two taps can arrive before a screen shows that it is busy.
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailure({ error: "", code: "" });
    try {
      await work();
    } catch (cause) {
      setFailure(reason(cause));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, ...failure, run };
}

/**
 * Something only the server knows. `reload` fetches it again, and may be called
 * at any time: only the newest request counts, because an answer that was under
 * way can be from before whatever just changed.
 */
export function useFetched<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [failure, setFailure] = useState({ error: "", code: "" });
  const [busy, setBusy] = useState(false);
  const newest = useRef(0);
  const reload = useCallback(
    async () => {
      const mine = ++newest.current;
      setBusy(true);
      setFailure({ error: "", code: "" });
      try {
        const found = await load();
        if (mine === newest.current) setData(found);
      } catch (cause) {
        if (mine === newest.current) setFailure(reason(cause));
      } finally {
        if (mine === newest.current) setBusy(false);
      }
    },
    // `load` is a new function on every render. `key` says when it differs.
    [key],
  );
  useEffect(() => void reload(), [reload]);
  /** For an answer that came with a change, instead of asking for it again. */
  const set = useCallback((found: T) => {
    newest.current++;
    setData(found);
    setFailure({ error: "", code: "" });
    setBusy(false);
  }, []);
  return { data, busy, ...failure, reload, set };
}

export function useOnline() {
  return useSyncExternalStore(
    (listener) => {
      addEventListener("online", listener);
      addEventListener("offline", listener);
      return () => {
        removeEventListener("online", listener);
        removeEventListener("offline", listener);
      };
    },
    () => navigator.onLine,
  );
}

/** The time, often enough for "2 min ago". */
export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
