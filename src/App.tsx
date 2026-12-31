import {
  Component,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ChangeEvent, ReactNode } from "react";
import {
  CalendarDays,
  Dumbbell,
  History as HistoryIcon,
  Settings as Gear,
} from "lucide-react";
import {
  AccountLayer,
  AccountNotices,
  WhoseAccount,
} from "./account/AccountLayer";
import { Accounts } from "./account/client";
import type { EnterPage } from "./account/Enter";
import { EARLIER, look } from "./account/seen";
import "./app.css";
import { DamageDownload, downloadJson, replacing } from "./app/Backup";
import { Context, StatusContext, useApp } from "./app/context";
import type { AppContext, Question } from "./app/context";
import { message, wasLeftOpen } from "./app/data";
import { Deck } from "./app/Deck";
import type { Card } from "./app/Deck";
import { isIOS, isStandalone } from "./app/install";
import { loadable } from "./app/loadable";
import {
  go,
  goBack,
  here,
  leave,
  overlayOpen,
  useRoute,
  watchOverlays,
} from "./app/route";
import type { Route } from "./app/route";
import { createSaver } from "./app/saver";
import type { SaveStatus } from "./app/saver";
import type { Activate } from "./builder/Entry";
import { refusalOf } from "./builder/owner";
import { draftsAtRisk, tieToFirstPlan } from "./builder/storage";
import { OpenWorkout } from "./app/OpenWorkout";
import { UpdateNotice } from "./app/UpdateNotice";
import { hasExercise } from "./model";
import type { Plan, Session, State } from "./model";
import {
  StorageError,
  acceptVersion,
  changeRecords,
  exportData,
  holdsVersion,
  importData,
  loadState,
  nextRevision,
  peekState,
  readLink,
  replaceState,
  saveState,
} from "./storage";
import type { SaveVersion, StoredLog } from "./storage";
import { dropOtherDrafts, forgetSetup } from "./setup/draft";
import { PushKeeper } from "./push/PushKeeper";
import { Dialog } from "./ui/Dialog";
import { markFirstPlanArrival } from "./ui/motion";
import { Shell } from "./ui/Shell";
import { Toast } from "./ui/Toast";
import { carryDrafts, forgetWorkout } from "./workout/drafts";

const Setup = loadable(() => import("./Setup"));
const SplitBuilder = loadable(() => import("./builder/Entry"));
const ActiveWorkout = loadable(() => import("./workout/ActiveWorkout"));
const Today = loadable(() =>
  import("./app/Today").then((m) => ({ default: m.Today })),
);
const History = loadable(() =>
  import("./app/History").then((m) => ({ default: m.History })),
);
const ExerciseTrend = loadable(() =>
  import("./app/ExerciseTrend").then((m) => ({ default: m.ExerciseTrend })),
);
const PlanView = loadable(() =>
  import("./app/Plan").then((m) => ({ default: m.PlanView })),
);
const Settings = loadable(() =>
  import("./app/Settings").then((m) => ({ default: m.Settings })),
);
const SessionLog = loadable(() =>
  import("./app/SessionLog").then((m) => ({ default: m.SessionLog })),
);
const Summary = loadable(() =>
  import("./app/SessionLog").then((m) => ({ default: m.Summary })),
);
const Enter = loadable(() =>
  import("./account/Enter").then((m) => ({ default: m.Enter })),
);
const AccountPage = loadable(() =>
  import("./account/AccountPage").then((m) => ({ default: m.AccountPage })),
);
const PeoplePage = loadable(() =>
  import("./account/PeoplePage").then((m) => ({ default: m.PeoplePage })),
);

const ENTER_PAGES: readonly EnterPage[] = [
  "create",
  "signin",
  "join",
  "recover",
  "install",
];

type Load =
  { kind: "loading" } | { kind: "ready" } | { kind: "failed"; error: unknown };
const isCorrupt = (error: unknown) =>
  error instanceof StorageError && error.code === "corrupt";

interface Notice {
  text: string;
  afterSave?: boolean;
  undo?: () => void;
  /** Its undo is safe while a workout goes on. */
  inWorkout?: boolean;
  /** The screen it was about. */
  on?: string;
  /** Where on that screen. */
  at?: string;
  /** Whether its undo would still do something. */
  valid?: (now: State) => boolean;
}

/** Where taking the log away would interrupt someone. */
const EDITING = ["workout", "new", "edit", "build"];
/** Reached by a link or from Settings, with or without a training log. */
const ACCOUNT_PAGES: readonly string[] = [...ENTER_PAGES, "account"];
const isEnterPage = (page: string): page is EnterPage =>
  (ENTER_PAGES as readonly string[]).includes(page);

export default function App() {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [state, setState] = useState<State | null>(null);
  const [status, setStatus] = useState<SaveStatus>({ kind: "saved" });
  const [question, setQuestion] = useState<Question | null>(null);
  const [notice, setMessage] = useState<Notice | null>(null);
  const setNotice = useCallback(
    (next: Notice | null) => setMessage(next && { ...next, on: here().key }),
    [],
  );
  const [overAgreed, setStartingOver] = useState(false);
  const route = useRoute();
  // A place of its own, so Back returns to what is said about the data. A split
  // of one's own is another way to the new plan.
  const startingOver =
    overAgreed &&
    load.kind === "failed" &&
    ["new", "build"].includes(route.page);
  // What follows a workout is drawn between frames, while the workout stays on
  // screen as it was. Everything is saved before that.
  const wasWorkout = useDeferredValue(route.page === "workout");
  const lingering = wasWorkout && ["today", "summary"].includes(route.page);
  const file = useRef<HTMLInputElement>(null);
  /** The newest state, so callbacks never build on an earlier render. */
  const latest = useRef<State | null>(null);
  /** A workout was finished, which is backed up as soon as it is saved. */
  const finished = useRef(false);
  /** A split is becoming the plan. Until it is stored, nothing else may be. */
  const activating = useRef(false);
  const [saver] = useState(() =>
    createSaver(
      (next, replace) =>
        replace
          ? replaceState(next, { immutable: true })
          : saveState(next, { immutable: true }),
      (next) => {
        setStatus(next);
        if (next.kind !== "saved") return;
        accounts.engine.saved(finished.current);
        finished.current = false;
      },
    ),
  );
  const [accounts] = useState(
    () =>
      new Accounts(
        {
          busy: () =>
            !saver.idle() ||
            activating.current ||
            (latest.current !== null && EDITING.includes(here().page)),
          refresh: () => refresh.current(),
        },
        import.meta.url,
      ),
  );

  const commit = useCallback(
    (next: State, replace = false) => {
      carryDrafts(latest.current?.active ?? null, next.active);
      latest.current = next;
      setState(next);
      return saver.save(next, replace);
    },
    [saver],
  );

  /**
   * Shows the log that sync stored, here or in another window. If this window
   * has changes of its own, it keeps them: saving them is then a conflict,
   * which says so, instead of either side being lost.
   */
  const refresh = useRef(async () => {});
  /** The account whose log is on screen. Undefined until that is known. */
  const shownOf = useRef<string | null | undefined>(undefined);
  /** Goes up when the log changes hands, so nothing on screen lives on. */
  const [hands, setHands] = useState(0);
  refresh.current = async () => {
    const before = latest.current;
    const { accountId } = accounts.engine.view.link;
    if (shownOf.current && accountId && accountId !== shownOf.current) {
      // It is someone else's now, whatever this window was doing. What was not
      // saved belongs to the log that was put away.
      const theirs = await peekState().catch(() => null);
      if (accounts.engine.view.link.accountId !== accountId) return;
      shownOf.current = accountId;
      saver.drop();
      finished.current = false;
      forgetWorkout();
      forgetSetup();
      acceptVersion(theirs?.version ?? null);
      latest.current = theirs?.state ?? null;
      setState(latest.current);
      setStatus({ kind: "saved" });
      setQuestion(null);
      setNotice(null);
      setHands((n) => n + 1);
      if (EDITING.includes(here().page)) go("today", undefined, true);
      return;
    }
    const stored = await peekState().catch(() => undefined);
    if (stored === undefined || load.kind !== "ready") return;
    const version = stored?.version ?? null;
    if (holdsVersion(version) || latest.current !== before || !saver.idle())
      return;
    if (activating.current) return;
    if (before && EDITING.includes(here().page)) return;
    acceptVersion(version);
    latest.current = stored?.state ?? null;
    setState(latest.current);
    setNotice(null);
  };

  const open = useCallback(async () => {
    setLoad({ kind: "loading" });
    try {
      const saved = await loadState();
      const { page } = here();
      // One that was left open hours ago is offered on Today, beside the way to
      // discard it. A reload of the workout itself stays there.
      const resumes =
        !!saved?.active &&
        (page === "workout" || !wasLeftOpen(saved.active, Date.now()));
      // Preload the exact landing screen chunk before revealing the UI so the
      // first rendered frame is complete with zero blank flash.
      const landing = isEnterPage(page)
        ? Enter.preload()
        : page === "account"
          ? AccountPage.preload()
          : !saved && page !== "build"
            ? Setup.preload()
            : resumes
              ? ActiveWorkout.preload()
              : page === "history" || page === "exercises"
                ? History.preload()
                : page === "exercise"
                  ? ExerciseTrend.preload()
                  : page === "session"
                    ? SessionLog.preload()
                    : page === "summary"
                      ? Summary.preload()
                      : page === "plan"
                        ? PlanView.preload()
                        : page === "settings"
                          ? Settings.preload()
                          : page === "people"
                            ? PeoplePage.preload()
                            : page === "new" || page === "edit"
                              ? Setup.preload()
                              : page === "build"
                                ? SplitBuilder.preload()
                                : Today.preload();
      await landing.catch(() => {});
      latest.current = saved;
      setState(saved);
      setLoad({ kind: "ready" });
      if (ACCOUNT_PAGES.includes(page)) return;
      if (resumes) go("workout", undefined, true);
      else if ((!saved && page !== "build") || page === "workout")
        go("today", undefined, true);
    } catch (error) {
      setLoad({ kind: "failed", error });
      if (["new", "build"].includes(here().page)) leave("today");
    }
  }, []);
  useEffect(() => void open(), [open]);

  // Accounts come after the log, and nothing here waits for them.
  useEffect(() => {
    if (load.kind !== "ready") return;
    // Someone else can only have signed in after this.
    const know = () => {
      if (accounts.view.ready)
        shownOf.current ??= accounts.engine.view.link.accountId;
    };
    const forget = accounts.subscribe(know);
    void accounts.start();
    return forget;
  }, [load.kind, accounts]);

  // Warm-preload all remaining lazy chunks once the first screen is usable,
  // page load has settled, and the browser is idle so tab switches and
  // workouts never wait on the network without competing with first paint.
  useEffect(() => {
    if (load.kind !== "ready") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let idleId: number | undefined;
    const w = window as Window & {
      requestIdleCallback?: (
        cb: () => void,
        opts?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const warm = () => {
      if (cancelled) return;
      for (const item of [
        Today,
        History,
        ExerciseTrend,
        SessionLog,
        Summary,
        PlanView,
        ActiveWorkout,
        Settings,
        AccountPage,
        PeoplePage,
        Enter,
        Setup,
        SplitBuilder,
      ]) {
        void item.preload().catch(() => {});
      }
      void import("./planner").catch(() => {});
      void import("./app/SwapSheet").catch(() => {});
      void import("./setup/PlanEditor").catch(() => {});
      void import("./setup/VolumePicker").catch(() => {});
      void import("./setup/OtherVolume").catch(() => {});
    };
    const schedule = () => {
      if (cancelled) return;
      timer = setTimeout(() => {
        if (cancelled) return;
        if (w.requestIdleCallback) {
          idleId = w.requestIdleCallback(warm, { timeout: 2000 });
        } else {
          warm();
        }
      }, 1500);
    };
    if (document.readyState === "complete") {
      schedule();
      return () => {
        cancelled = true;
        if (timer !== undefined) clearTimeout(timer);
        if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
      };
    }
    addEventListener("load", schedule, { once: true });
    return () => {
      cancelled = true;
      removeEventListener("load", schedule);
      if (timer !== undefined) clearTimeout(timer);
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
    };
  }, [load.kind]);

  useEffect(() => {
    if (status.kind === "saved") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [status.kind]);

  // A confirmation shows, and its time starts, only once IndexedDB has committed
  // the snapshot.
  const visible = notice?.afterSave && status.kind !== "saved" ? null : notice;
  const overlaid = useSyncExternalStore(watchOverlays, overlayOpen);

  // Never claim success beside a failed save, or offer undo beneath an editor.
  const editing = EDITING.includes(route.page);
  useEffect(
    () => accounts.engine.setBusy(editing && state !== null),
    [accounts, editing, state !== null],
  );
  useEffect(() => {
    if (status.kind === "failed") setNotice(null);
    else if (editing)
      setMessage((current) =>
        current?.undo && !(current.inWorkout && route.page === "workout")
          ? null
          : current,
      );
  }, [status.kind, editing, route.page]);
  // Good news about one screen is old news on the next. An undo still counts.
  useEffect(
    () =>
      setMessage((current) =>
        current && !current.undo && current.on !== route.key ? null : current,
      ),
    [route.key],
  );

  // A question belongs to the screen that asked it.
  useEffect(() => setQuestion(null), [route.key]);

  // An undo goes with its change, not at the moment someone taps it.
  useEffect(() => {
    if (!notice?.valid) return;
    // Not on the way of what was just tapped, such as logging a set.
    const timer = setTimeout(() => {
      const { current } = latest;
      if (!current || !notice.valid!(current))
        setMessage((now) => (now === notice ? null : now));
    }, 200);
    return () => clearTimeout(timer);
  }, [notice, state]);

  // Where a site has accounts, the app is for people who have one. That never
  // comes between someone and a workout, their log while the server is away, or
  // their log when they cannot get an account. It does once they signed out: a
  // log that belongs to an account only opens for whoever signs in to it.
  const gate = useSyncExternalStore(accounts.subscribe, accounts.getGate);
  const known = useSyncExternalStore(
    accounts.subscribe,
    () => accounts.view.ready,
  );
  const left = useSyncExternalStore(
    accounts.subscribe,
    () => accounts.view.left,
  );
  const locked = load.kind === "ready" && gate === "locked";
  /** Someone new went on although the server had not answered. */
  const [unanswered, setUnanswered] = useState(false);
  useEffect(() => {
    if (!locked) return;
    // By now the screens that write these are gone.
    forgetWorkout();
    forgetSetup();
    setQuestion(null);
    setNotice(null);
  }, [locked]);
  /** The editor or workout that was on screen before the gate shut. */
  const held = useRef<string | null>(null);
  const training =
    state !== null &&
    (!!state.active ||
      held.current === route.page ||
      (route.page === "summary" &&
        state.history.some(({ id }) => id === route.id)));
  const undecided =
    load.kind === "ready" &&
    gate === "wait" &&
    // Whose log it is takes a moment to read, and comes before anything else.
    (!known ||
      (!training && (state === null || accounts.view.available === true)));
  const gated =
    load.kind === "ready" &&
    (locked ||
      (gate === "shut" && !training) ||
      ((gate === "unreached" || gate === "barred") && !state) ||
      // Setup would only be there until the answer comes.
      (gate === "unknown" && !state && !unanswered));
  // An iPhone gives an installed app storage of its own, so whoever put it on
  // the Home Screen made their account in Safari, and signs in here.
  const entering = isEnterPage(route.page)
    ? route.page
    : gated &&
      // Signed out, or a log that waits for the account it belongs to.
      ((locked && left !== "deleted") || (isIOS() && isStandalone())
        ? "signin"
        : "create");
  useEffect(() => {
    // An address that someone typed is not enough. A workout stays held once
    // it is finished, until its summary opens.
    const shown =
      load.kind === "ready" &&
      state !== null &&
      !entering &&
      !undecided &&
      EDITING.includes(route.page) &&
      (route.page === "workout") === !!state.active;
    if (shown) held.current = route.page;
    else if (held.current !== route.page) held.current = null;
  });
  // Such as a typed address. Today is what is shown then.
  const nothing =
    load.kind === "ready" &&
    state !== null &&
    !entering &&
    !undecided &&
    EDITING.includes(route.page) &&
    (route.page === "workout") !== !!state.active;
  useEffect(() => {
    if (nothing) leave("today");
  }, [nothing]);

  /** Domain functions throw readable errors. Nothing is saved when they do. */
  const attempt = useCallback((work: () => void) => {
    try {
      work();
    } catch (error) {
      setNotice({ text: message(error) });
    }
  }, []);

  const act = useCallback<AppContext["act"]>(
    (done, change, undo, at, draw = (show) => show()) =>
      attempt(() => {
        const before = latest.current;
        if (!before) return;
        const after = change(before);
        if (after === before) {
          setNotice({ text: "Your plan has moved on, so nothing changed." });
          return;
        }
        carryDrafts(before.active, after.active);
        latest.current = after;
        void saver.save(after);
        const said: Omit<Notice, "on"> = {
          text: done,
          at,
          inWorkout: !!undo,
          valid: (now) =>
            now === after || (!!undo && undo(now, before, after) !== null),
          undo: () => {
            const now = latest.current;
            const back =
              now === after
                ? before
                : now && undo
                  ? undo(now, before, after)
                  : null;
            if (back) {
              commit(back);
              setNotice({ text: "Undone", at });
            } else
              setNotice({
                text: "You’ve made changes since, so this can’t be undone here.",
              });
          },
        };
        draw(() => {
          // Something newer can have come in between.
          setState(latest.current);
          setNotice(said);
        });
      }),
    [attempt, commit, saver],
  );

  const backup = useCallback(
    () =>
      attempt(() => {
        // What went wrong with another file is over.
        setNotice(null);
        if (latest.current) downloadJson(exportData(latest.current));
      }),
    [attempt],
  );
  const restore = useCallback(() => file.current?.click(), []);

  const readBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    if (!chosen) return;
    try {
      await replaceLog(importData(await chosen.text()), "Backup file");
    } catch (error) {
      notReplaced(error);
    } finally {
      input.value = "";
    }
  };

  /**
   * The one way to put another log in place of the one that is here. The answer
   * counts for what was asked: `late` asks again, after something had changed.
   */
  const replaceLog = async (backup: State, name: string, late = false) => {
    const said = () => {
      setLoad({ kind: "ready" });
      setStartingOver(false);
      go(backup.active ? "workout" : "today", undefined, true);
      setNotice({ text: "Backup restored", afterSave: true });
    };
    if (load.kind !== "ready") {
      setQuestion({
        title: "Replace this device’s log?",
        detail: replacing({ current: null, backup, name }),
        body: "The backup replaces the data that couldn’t be opened.",
        action: "Replace log",
        danger: true,
        onConfirm: () => {
          // A temporary read failure doesn't tell us whether the log is damaged.
          commit(backup, load.kind === "failed" && isCorrupt(load.error));
          said();
        },
      });
      return;
    }
    if (!latest.current) {
      commit(backup);
      said();
      return;
    }
    await refresh.current();
    const current = latest.current;
    if (!current) return replaceLog(backup, name);
    const seen = await look(accounts);
    if (!saver.idle() || !holdsVersion(seen.version))
      throw new Error("Your last change isn’t saved yet. Try again.");
    const replace = async () => {
      const again = () => replaceLog(backup, name, true);
      if (!seen.fresh() || latest.current !== current || !saver.idle())
        return again();
      downloadJson(exportData(current), "formline-before-replacing");
      activating.current = true;
      let version: SaveVersion | null;
      try {
        version = await accounts.engine.restore(backup, seen);
        if (version) {
          carryDrafts(current.active, backup.active);
          acceptVersion(version);
          latest.current = backup;
          setState(backup);
        }
      } finally {
        activating.current = false;
      }
      if (!version) return again();
      said();
      accounts.engine.saved(false);
    };
    setQuestion({
      title: "Replace this device’s log?",
      detail: replacing({ current, backup, name, late }),
      body: `${current.active ? "The workout in progress is replaced too. " : ""}We download a backup of your current log first, and keep a copy in Settings.${seen.uploads ? ` This also replaces the log in your account, on your other devices too. The account’s log stays under ${EARLIER}.` : ""}`,
      action: "Replace log",
      danger: true,
      onConfirm: () => void replace().catch(notReplaced),
    });
  };
  const notReplaced = (error: unknown) =>
    setNotice({ text: `${message(error)} Nothing was changed.` });
  const replacer = useRef(replaceLog);
  replacer.current = replaceLog;

  const updateWorkout = (session: Session) => {
    const current = latest.current;
    // A late timer must not bring back a workout that was finished or replaced.
    if (current?.active?.id !== session.id) return;
    commit({ ...current, active: session });
  };

  const finishWorkout = (session: Session) =>
    void import("./session").then(({ finish }) =>
      attempt(() => {
        const current = latest.current;
        if (current?.active?.id !== session.id) return;
        finished.current = true;
        const next = finish({ ...current, active: session }, Date.now());
        carryDrafts(current.active, next.active);
        latest.current = next;
        let shown = false;
        // Stored first, then shown. The workout waits under its sheet.
        const show = () => {
          const log = latest.current;
          if (shown || !log?.history.some(({ id }) => id === session.id))
            return;
          shown = true;
          setState(log);
          go("summary", session.id, true);
        };
        // A failed save resolves too. The summary comes with what is said then,
        // and so it does if the device takes long.
        void saver.save(next).then(show);
        setTimeout(show, 500);
      }),
    );

  /** Session actions live in the planner chunk (already loaded on Today and PlanEditor). */
  const withSession = useCallback(
    (run: (mod: typeof import("./session")) => void) =>
      void import("./session").then(run, () =>
        setNotice({
          text: "Couldn’t complete that action. Check your connection and try again.",
        }),
      ),
    [],
  );

  const context = useMemo<AppContext | null>(
    () =>
      state && {
        state,
        act,
        ask: setQuestion,
        begin: (change = (started) => started) =>
          withSession(({ start }) =>
            attempt(() => {
              const current = latest.current;
              if (!current) return;
              commit(change(start(current, Date.now())));
              setNotice(null);
              go("workout");
            }),
          ),
        backup,
        restore,
        replaceLog: (log, name) =>
          void replacer.current(log, name).catch(notReplaced),
      },
    [state, act, attempt, backup, restore, commit, withSession],
  );

  const startPlan = (plan: Plan, reuseWeights = false) =>
    withSession(({ fresh }) =>
      attempt(() => {
        commit(
          fresh(plan, Date.now(), latest.current ?? undefined, reuseWeights),
        );
        // Today shows the new plan by itself, as after a split of one's own.
        leave("today");
      }),
    );

  /**
   * Stores the plan before showing it, so a failed save leaves the current
   * block and the draft as they were.
   */
  const startSplit: Activate = async (plan, reuseWeights, draft) => {
    /** Shows what is stored now. */
    const show = (state: State | null, version: SaveVersion | null) => {
      acceptVersion(version);
      latest.current = state;
      setState(state);
    };
    activating.current = true;
    try {
      if (!saver.idle())
        throw new Error("An earlier change hasn’t saved yet. Try again.");
      const { fresh } = await import("./session");
      if (startingOver) {
        // What could not be opened is about to be replaced, not read. Nobody can
        // sign in beside it either, so this still holds when it is saved.
        const refusal = refusalOf(draft.owner, await readLink(), true);
        if (refusal) throw new Error(refusal);
        if (!draft.same()) return "changed";
        const next = fresh(plan, Date.now(), undefined, reuseWeights);
        await replaceState(next, { immutable: true });
        draft.stored();
        latest.current = next;
        setState(next);
      } else {
        const result = await changeRecords<
          | { kind: "refused"; why: string }
          | { kind: "other"; log: StoredLog | null }
          | { kind: "changed" }
          | { kind: "stored"; next: State; version: SaveVersion }
        >(({ log, link, nextSaveId }) => {
          // All of this is checked in the transaction that writes, because
          // another window can sign someone in or save until then.
          const why = refusalOf(draft.owner, link);
          if (why) return { value: { kind: "refused", why } };
          if (!holdsVersion(log?.version ?? null) || log?.state.active)
            return { value: { kind: "other", log } };
          if (!draft.same()) return { value: { kind: "changed" } };
          const next = fresh(plan, Date.now(), log?.state, reuseWeights);
          const version = { revision: nextRevision(log), saveId: nextSaveId };
          return {
            changes: { state: next },
            value: { kind: "stored", next, version },
          };
        }).catch((error: unknown) => {
          if (!(error instanceof StorageError) || error.code !== "unavailable")
            throw error;
          const full =
            (error.cause as DOMException)?.name === "QuotaExceededError";
          throw new Error(
            `Your plan wasn’t saved.${full ? " This device is out of storage." : ""}`,
          );
        });
        if (result.kind === "refused") throw new Error(result.why);
        if (result.kind === "changed") return "changed";
        if (result.kind === "other") {
          // Another window or sync stored it since this one opened.
          const { log } = result;
          show(log?.state ?? null, log?.version ?? null);
          if (!log) return "cleared";
          if (!log.state.active) return "newer";
          go("today", undefined, true);
          setNotice({
            text: "Finish your workout first. Your split is kept as a draft.",
          });
          return "workout";
        }
        draft.stored();
        show(result.next, result.version);
        // As any other save does: this may be the only copy.
        void navigator.storage?.persist?.().catch(() => {});
      }
      setLoad({ kind: "ready" });
      setStartingOver(false);
      // Today shows the new plan by itself. A message would cover its lifts.
      leave("today");
    } finally {
      activating.current = false;
    }
    accounts.engine.saved(false);
    return "stored";
  };

  const making = useSyncExternalStore(
    accounts.subscribe,
    () => accounts.view.entering,
  );
  /** Setup keeps its answers on screen only. */
  const planning =
    load.kind === "ready"
      ? !entering &&
        !undecided &&
        // A split in progress is stored as it is built.
        route.page !== "build" &&
        (!state || (!state.active && ["new", "edit"].includes(route.page)))
      : startingOver;
  const update = (reload: () => Promise<void>) => {
    const once = async () => {
      // A set that was just logged is stored within moments.
      for (let i = 0; i < 100 && !saver.idle(); i++)
        await new Promise((resolve) => setTimeout(resolve, 50));
      if (saver.idle()) await reload();
    };
    if (planning || draftsAtRisk())
      setQuestion({
        title: "Update now?",
        body: draftsAtRisk()
          ? "Your split couldn’t be saved, and updating clears its latest changes. You can finish first and update later."
          : "Your answers are kept. Changes to a plan that you haven’t saved are lost. You can finish first and update later.",
        action: "Update now",
        danger: true,
        onConfirm: () => void once(),
      });
    else void once();
  };

  // Also after a backup or an account brought the plan, not only after Setup.
  const hasPlan = !!state;
  useEffect(() => {
    if (load.kind === "ready") dropOtherDrafts(hasPlan);
  }, [load.kind, hasPlan]);

  /** A workout takes precedence, whatever the address says. */
  const building = route.page === "build" && !state?.active;

  let view: ReactNode;
  /** Tells apart the kinds of screen that share an address. */
  const screen =
    load.kind === "loading" || (undecided && !entering)
      ? "opening"
      : load.kind === "failed" && !startingOver
        ? "failed"
        : entering
          ? "enter"
          : building
            ? "build"
            : context
              ? "app"
              : "setup";
  if (load.kind === "loading") view = <Loading />;
  else if (load.kind === "failed" && !startingOver)
    view = (
      <LoadFailed
        error={load.error}
        onRetry={open}
        onRestore={restore}
        onStartOver={() =>
          setQuestion({
            title: "Start with a new plan?",
            body: "Saving the plan replaces the data that couldn’t be opened. If you have a backup, restore it instead.",
            action: "Start a new plan",
            onConfirm: () => {
              setStartingOver(true);
              go("new");
            },
          })
        }
      />
    );
  else if (entering) {
    const linked = accounts.engine.view.link.accountId !== null;
    const leave = () =>
      go(latest.current?.active ? "workout" : "today", undefined, true);
    /** To the screen that led here. A link leaves its code behind instead. */
    const back = () => {
      const { from } = here();
      if (!from || route.id || isEnterPage(from)) leave();
      else goBack("today");
    };
    view = (
      <Enter
        key={`${entering}/${route.id}`}
        page={entering}
        chosen={isEnterPage(route.page)}
        code={route.id}
        onDone={() => {
          if (gate === "unknown") setUnanswered(true);
          // Settings says what came of it.
          if (!gated && here().from === "settings") back();
          else leave();
        }}
        onSkip={gated || undecided ? undefined : back}
        onBackup={state && !linked ? backup : undefined}
        own={
          state && !linked
            ? state.active || state.history.length
              ? "training"
              : "plan"
            : undefined
        }
      />
    );
  } else if (undecided) view = <Loading />;
  else if (route.page === "account" && !context) view = <AccountPage />;
  // In one place with and without a log, so it goes on as it is when another
  // window's plan comes or goes.
  else if (building)
    view = (
      <Context.Provider value={context}>
        <StatusContext.Provider value={status}>
          <SplitBuilder key="build" state={state} onActivate={startSplit} />
        </StatusContext.Provider>
      </Context.Provider>
    );
  else if (!context)
    view = (
      <Setup
        key={`first ${hands}`}
        onRestore={restore}
        onCancel={startingOver ? () => goBack("today") : undefined}
        onSave={(plan) =>
          withSession(({ fresh }) =>
            attempt(() => {
              const next = fresh(plan, Date.now());
              const saved = commit(next, startingOver);
              // What could not be opened may have been someone else's log.
              if (!startingOver) void saved.then(() => tieToFirstPlan(next));
              setLoad({ kind: "ready" });
              setStartingOver(false);
              markFirstPlanArrival();
              leave("today");
            }),
          )
        }
      />
    );
  else
    view = (
      <Context.Provider value={context}>
        <StatusContext.Provider value={status}>
          <Routed
            // What was drawn from the log of one person is not for the next.
            key={hands}
            route={route}
            held={lingering}
            state={context.state}
            onChange={updateWorkout}
            onFinish={finishWorkout}
            onNew={startPlan}
            onEdit={(plan) =>
              withSession(({ revise }) =>
                attempt(() => {
                  const current = latest.current;
                  if (!current) return;
                  const replacing = plan.days.every(
                    (day) =>
                      !current.plan.days.some((old) => old.id === day.id),
                  );
                  // They have said yes to a new plan, which begins its own block.
                  if (replacing) return startPlan(plan, true);
                  const revised = revise(current, plan);
                  const ended = revised.blockComplete && !current.blockComplete;
                  commit(revised);
                  // “Edit the plan first” leads back to the next block.
                  const between =
                    revised.blockComplete && here().from === "today";
                  leave(ended || between ? "today" : "plan");
                  setNotice({
                    text: ended ? "Plan saved. Block complete." : "Plan saved",
                    afterSave: true,
                  });
                }),
              )
            }
          />
        </StatusContext.Provider>
      </Context.Provider>
    );

  const quiet =
    load.kind !== "ready" ||
    status.kind === "failed" ||
    question !== null ||
    (editing && state !== null) ||
    // The end of a workout is not the time to ask about the account either.
    route.page === "summary" ||
    !!entering;

  return (
    <AccountLayer accounts={accounts} ask={setQuestion} quiet={quiet}>
      <PushKeeper state={state} />
      <Shell
        held={lingering}
        screen={screen}
        notices={
          <>
            {status.kind === "failed" && !locked && (
              <SaveFailed
                error={status.error}
                onRetry={saver.retry}
                onExport={backup}
              />
            )}
            <AccountNotices quiet={quiet} />
            <UpdateNotice
              look={() => {
                const { running, link } = accounts.engine.view;
                const field = document.activeElement;
                return {
                  // The address can be ahead of the last render.
                  page: here().page,
                  ready:
                    load.kind === "ready" && !!state && !entering && !undecided,
                  workout: !!latest.current?.active,
                  occupied:
                    notice !== null ||
                    overlayOpen() ||
                    !!field?.matches(
                      "input, textarea, select, [contenteditable]",
                    ),
                  account:
                    accounts.view.entering ||
                    ["ask", "account", "claim"].includes(
                      link.paused?.kind ?? "",
                    ),
                  writing:
                    running ||
                    !saver.idle() ||
                    activating.current ||
                    draftsAtRisk(),
                };
              }}
              hidden={
                status.kind === "failed" || load.kind === "loading" || making
              }
              onUpdate={update}
            />
            {screen === "setup" && !startingOver && <WhoseAccount />}
          </>
        }
      >
        <Guard
          resetKey={`${route.page}/${route.id}`}
          onExport={state && !locked ? backup : undefined}
        >
          {view}
        </Guard>
      </Shell>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        aria-label="Backup file"
        onChange={readBackup}
      />
      {question && (
        <Dialog
          title={question.title}
          body={question.body}
          detail={question.detail}
          onClose={() => setQuestion(null)}
          actions={
            <>
              <button
                className={question.danger ? "ui-danger" : "ui-primary"}
                onClick={() => {
                  setQuestion(null);
                  question.onConfirm();
                }}
              >
                {question.action}
              </button>
              <button
                className="ui-secondary"
                onClick={() => setQuestion(null)}
              >
                Cancel
              </button>
            </>
          }
        />
      )}
      <Toast
        message={visible}
        screen={`${screen}/${route.key}/${state?.active?.entries.map((e) => e.slot.exerciseId).join() ?? ""}`}
        held={question !== null || overlaid}
        onDone={() => setNotice(null)}
      />
    </AccountLayer>
  );
}

function Routed({
  route: { page, id, key },
  held,
  state,
  onChange,
  onFinish,
  onNew,
  onEdit,
}: {
  route: Route & { key: string };
  held: boolean;
  state: State;
  onChange: (session: Session) => void;
  onFinish: (session: Session) => void;
  onNew: (plan: State["plan"], reuseWeights?: boolean) => void;
  onEdit: (plan: State["plan"]) => void;
}) {
  const workout = useRef<ReactNode>(null);
  // The very same element, so nothing in it is drawn again.
  if (held && workout.current) return workout.current;
  if (page === "workout" && state.active)
    return (workout.current = (
      <ActiveWorkout
        state={state}
        onChange={onChange}
        onFinish={onFinish}
        onExit={() => goBack("today")}
      />
    ));
  if (page === "new" && !state.active)
    return (
      <Setup
        key="new"
        hasHistory={state.history.length > 0}
        onSave={onNew}
        onCancel={() => goBack("plan")}
      />
    );
  if (page === "edit" && !state.active)
    return (
      <Setup
        key="edit"
        initial={state.plan}
        equipment={id === "equipment"}
        onSave={onEdit}
        onCancel={() => goBack(state.blockComplete ? "today" : "plan")}
      />
    );

  return <Tabbed page={page} id={id} visit={key} />;
}

/** One of the four tabs, as it is with this log. */
function dealTab(page: string, { state }: AppContext): Card {
  // A tab comes back as it was left, unless its content has moved on since.
  switch (page) {
    case "history":
    case "exercises":
      return {
        key: "history",
        node: page === "history" ? SESSIONS : EXERCISES,
        pane: { id: page, scope: state.history.at(-1)?.id ?? "" },
      };
    case "plan":
      return {
        key: "plan",
        node: PLAN,
        pane: {
          id: page,
          scope: `${state.blockId}/${state.plan.days.map((day) => day.id).join()}`,
        },
      };
    case "settings":
      return { key: "settings", node: SETTINGS, pane: { id: page, scope: "" } };
    default:
      return {
        key: `today-${state.nextDayId}-${state.pass}`,
        node: TODAY,
        pane: {
          id: "today",
          scope: `${state.blockId}/${state.pass}/${state.nextDayId}/${state.active?.id ?? ""}`,
        },
      };
  }
}
// The very same elements every time, so what was drawn ahead is not drawn again.
const TODAY = <Today />;
const SESSIONS = <History tab="sessions" />;
const EXERCISES = <History tab="exercises" />;
const PLAN = <PlanView />;
const SETTINGS = <Settings />;

/** A screen that was opened from a tab, and which tab stays marked for it. */
function dealPushed(
  { page, id }: Route,
  visit: string,
  app: AppContext,
): { tab: string; card: Card } | null {
  const { history } = app.state;
  const session = history.find((s) => s.id === id);
  /** Its place is good for as long as that of the tab it belongs to. */
  const place = (tab: string) => dealTab(tab, app).pane.scope;
  const card = (key: string, node: ReactNode, scope = ""): Card => ({
    key: `${page}/${key}`,
    node,
    pane: { id: visit, scope },
  });
  if (page === "account")
    return { tab: "settings", card: card("", <AccountPage />) };
  if (page === "people")
    return { tab: "settings", card: card("", <PeoplePage />) };
  if (page === "exercise" && hasExercise(id))
    return {
      tab: "history",
      card: card(id, <ExerciseTrend id={id} />, place("history")),
    };
  if (page === "session" && session)
    return {
      tab: "history",
      card: card(id, <SessionLog session={session} />, place("history")),
    };
  if (page === "summary" && session)
    return {
      tab: "today",
      card: card(id, <Summary session={session} />, place("today")),
    };
  return null;
}

function Tabbed({ page, id, visit }: Route & { visit: string }) {
  const app = useApp();
  const mark = useRef<HTMLElement>(null);
  const pushed = dealPushed({ page, id }, visit, app);
  const own = page === "exercises" ? "history" : page;
  // Whatever has nothing to show leads to Today.
  const shown = pushed ? null : TAB_NAMES.includes(own) ? own : "today";
  const tab = shown ?? pushed!.tab;
  return (
    <div className="fl-app">
      <nav className="fl-tabs" aria-label="Main">
        <i
          className="fl-tabs-mark"
          ref={mark}
          style={{
            transform: `translateX(${TAB_NAMES.indexOf(tab) * 100}%)`,
          }}
          aria-hidden
        />
        <div className="fl-tabs-row">
          {TABS.map(({ page: to, label, Icon }) => (
            <a
              key={to}
              href={`#/${to}`}
              aria-current={tab === to ? "page" : undefined}
            >
              <Icon
                size={20}
                strokeWidth={tab === to ? 2.25 : 1.8}
                aria-hidden
              />
              {label}
            </a>
          ))}
        </div>
      </nav>
      {/* Beside the content. Above the tabs it comes with each screen, in Deck. */}
      {app.state.active && shown !== "today" && (
        <OpenWorkout session={app.state.active} />
      )}
      <Deck
        tabs={TAB_NAMES}
        shown={shown}
        page={page}
        app={app}
        mark={mark}
        deal={dealTab}
        pushed={pushed?.card ?? null}
      />
    </div>
  );
}

const TABS = [
  { page: "today", label: "Today", Icon: Dumbbell },
  { page: "history", label: "History", Icon: HistoryIcon },
  { page: "plan", label: "Plan", Icon: CalendarDays },
  { page: "settings", label: "Settings", Icon: Gear },
];
const TAB_NAMES = TABS.map(({ page }) => page);

/** The same as `index.html` shows before the app is there. */
function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <main className="ui-opening" aria-busy>
      <p className="ui-wordmark">Formline</p>
      <p role="status">{slow && "Opening your log…"}</p>
    </main>
  );
}

function LoadFailed({
  error,
  onRetry,
  onRestore,
  onStartOver,
}: {
  error: unknown;
  onRetry: () => void;
  onRestore: () => void;
  onStartOver: () => void;
}) {
  // Newer data is intact, so replacing it is never offered as a fix.
  const newer = error instanceof StorageError && error.code === "unsupported";
  return (
    <main className="fl-alone">
      <h1 className="fl-title">Your data didn’t open</h1>
      <p className="fl-lead" role="alert">
        {message(error)}
      </p>
      <div className="fl-stack">
        <button
          className="fl-primary"
          onClick={newer ? () => location.reload() : onRetry}
        >
          {newer ? "Reload Formline" : "Try again"}
        </button>
        {isCorrupt(error) && (
          <>
            <button className="fl-secondary" onClick={onRestore}>
              Restore a backup
            </button>
            <DamageDownload recovery />
            <button className="fl-text" onClick={onStartOver}>
              Start with a new plan
            </button>
          </>
        )}
      </div>
    </main>
  );
}

function SaveFailed({
  error,
  onRetry,
  onExport,
}: {
  error: unknown;
  onRetry: () => void;
  onExport: () => void;
}) {
  const reload =
    error instanceof StorageError &&
    (error.code === "conflict" || error.code === "unsupported");
  return (
    <div className="fl-unsaved" role="alert">
      <p>
        <strong>Not saved.</strong> {message(error)}
        {!reload && " Your changes are still here while this page stays open."}
      </p>
      <div>
        <button onClick={reload ? () => location.reload() : onRetry}>
          {reload ? "Reload" : "Try again"}
        </button>
        <button onClick={onExport}>Export copy</button>
      </div>
    </div>
  );
}

/** A display fault must never cost the user their log. */
class Guard extends Component<
  { children: ReactNode; resetKey?: string; onExport?: () => void },
  { error: unknown }
> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey)
      this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="fl-alone">
        <h1 className="fl-title">This screen couldn’t open</h1>
        <p className="fl-lead" role="alert">
          {message(this.state.error)} Your saved training is untouched.
        </p>
        <div className="fl-stack">
          <button
            className="fl-primary"
            onClick={() => {
              go("today", undefined, true);
              location.reload();
            }}
          >
            Reload Formline
          </button>
          {this.props.onExport && (
            <button className="fl-secondary" onClick={this.props.onExport}>
              Export backup
            </button>
          )}
        </div>
      </main>
    );
  }
}
