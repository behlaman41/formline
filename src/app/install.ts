import { useSyncExternalStore } from "react";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const set = (next: InstallEvent | null) => {
  offer = next;
  listeners.forEach((listener) => listener());
};

/** Browsers offer installation once, early, so listen before the first render. */
export function watchInstall() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    set(event as InstallEvent);
  });
  window.addEventListener("appinstalled", () => set(null));
}

export const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone === true;

export const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

export function useInstall(): (() => Promise<void>) | null {
  const event = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => offer,
  );
  return (
    event &&
    (async () => {
      await event.prompt();
      await event.userChoice;
      set(null);
    })
  );
}

/** Installation alone doesn't mean the offline worker has taken control. */
export function useOfflineWorker() {
  const workers = navigator.serviceWorker;
  return useSyncExternalStore(
    (listener) => {
      workers?.addEventListener("controllerchange", listener);
      return () => workers?.removeEventListener("controllerchange", listener);
    },
    () => !!workers?.controller,
  );
}
