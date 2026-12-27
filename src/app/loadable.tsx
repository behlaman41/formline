import {
  useEffect,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react";

export type LoadableComponent<T extends ComponentType<any>> = ((
  props: ComponentProps<T>,
) => ReactNode) & {
  preload: () => Promise<T>;
};

export interface LoadableOptions {
  /** Render a compact inline retry block instead of a full-screen panel. */
  inline?: boolean;
}

/**
 * A component behind `import()`, without React 19's ~300–750 ms Suspense
 * fallback throttle. The build ships as one script file (see vite.config.ts),
 * so every load starts here and has finished before the first screen mounts,
 * and each component renders at once. The slow and failed states below are
 * what would show if the build were ever split into separate files again.
 */
export function loadable<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
  options?: LoadableOptions,
): LoadableComponent<T> {
  let loaded: T | null = null;
  let pending: Promise<T> | null = null;

  const preload = (): Promise<T> => {
    if (loaded) return Promise.resolve(loaded);
    if (!pending) {
      pending = loader().then(
        (mod) => {
          loaded = mod.default;
          return loaded;
        },
        (err) => {
          pending = null;
          throw err;
        },
      );
    }
    return pending;
  };

  function Loadable(props: ComponentProps<T>): ReactNode {
    const [Comp, setComp] = useState<T | null>(() => loaded);
    const [error, setError] = useState<unknown>(null);
    const [attempt, setAttempt] = useState(0);
    const [slow, setSlow] = useState(false);

    useEffect(() => {
      if (Comp) return;
      let active = true;
      setSlow(false);
      const timer = setTimeout(() => {
        if (active) setSlow(true);
      }, 300);
      void preload().then(
        (C) => {
          clearTimeout(timer);
          if (active) setComp(() => C);
        },
        (err) => {
          clearTimeout(timer);
          if (active) setError(err);
        },
      );
      return () => {
        active = false;
        clearTimeout(timer);
      };
    }, [Comp, attempt]);

    if (error) {
      const retry = () => {
        setError(null);
        setAttempt((n) => n + 1);
      };
      if (options?.inline) {
        return (
          <div className="fl-stack" role="alert">
            <p className="fl-lead">
              Couldn’t load this section. Check your connection and try again.
            </p>
            <button type="button" className="fl-secondary" onClick={retry}>
              Try again
            </button>
          </div>
        );
      }
      return (
        <main className="fl-alone">
          <h1 className="fl-title">This screen couldn’t open</h1>
          <p className="fl-lead" role="alert">
            Check your connection and try again. Your saved training is
            untouched.
          </p>
          <div className="fl-stack">
            <button type="button" className="fl-primary" onClick={retry}>
              Try again
            </button>
          </div>
        </main>
      );
    }

    const Resolved = Comp as ComponentType<ComponentProps<T>> | null;
    if (Resolved) return <Resolved {...props} />;
    if (!slow) return null;
    return options?.inline ? (
      <p className="fl-lead" role="status">
        Loading…
      </p>
    ) : (
      <main className="fl-alone" aria-busy>
        <p role="status">Opening…</p>
      </main>
    );
  }

  Loadable.preload = preload;
  void preload().catch(() => {});
  return Loadable;
}
