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

export function useAccounts(): AccountContext & { view: AccountsView } {
  const context = useContext(AccountsContext);
  if (!context) throw new Error("Missing accounts context");
  const { accounts } = context;
  const view = useSyncExternalStore(accounts.subscribe, accounts.getView);
  return { ...context, view };
}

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
      setFailure({
        error: message(cause),
        code: cause instanceof AccountError ? cause.code : "",
      });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, ...failure, run };
}

/** Something only the server knows. `reload` fetches it again. */
export function useFetched<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null);
  const { busy, error, code, run } = useTask();
  const reload = useCallback(
    () => run(async () => setData(await load())),
    // `load` is a new function on every render. `key` says when it differs.
    [key, run],
  );
  useEffect(() => void reload(), [reload]);
  return { data, busy, error, code, reload };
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
