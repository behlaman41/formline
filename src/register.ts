const HOUR = 60 * 60 * 1000;

/**
 * Registers the offline worker in production builds.
 *
 * A new version downloads in full before it is used. The worker serves it at
 * the next launch or reload, once no other Formline window is open, and never
 * changes a page in use. `formline:update-ready` fires on window when a newer
 * version than this page has finished downloading.
 */
export function register(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

  const connect = async () => {
    const { serviceWorker } = navigator;
    const base = import.meta.env.BASE_URL;
    const registration = await serviceWorker.register(`${base}sw.js`, {
      scope: base,
      updateViaCache: "none",
    });

    const watch = () => {
      const worker = registration.installing;
      // The first install is this page's own version, not an update.
      if (!worker || !registration.active) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed")
          dispatchEvent(new Event("formline:update-ready"));
      });
    };
    registration.addEventListener("updatefound", watch);
    watch();

    // An installed app can stay open for days without navigating.
    let checked = Date.now();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - checked < HOUR) return;
      checked = Date.now();
      registration.update().catch(() => {});
    });
  };
  connect().catch((error) =>
    console.warn("Formline could not enable offline use.", error),
  );
}
