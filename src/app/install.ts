import { useSyncExternalStore } from "react";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let offer: InstallEvent | null = null;
/** It was installed during this visit. Android needs a moment to finish. */
let installed = false;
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
  window.addEventListener("appinstalled", () => {
    installed = true;
    set(null);
  });
}

export const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone === true;

export const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  // An iPad says it is a Mac. No browser on one calls itself plain Chrome.
  (/Macintosh(?!.* Chrome\/)/.test(navigator.userAgent) &&
    navigator.maxTouchPoints > 1);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useInstalled = () =>
  useSyncExternalStore(subscribe, () => installed);

export function useInstall(): (() => Promise<void>) | null {
  const event = useSyncExternalStore(subscribe, () => offer);
  return (
    event &&
    (async () => {
      await event.prompt();
      installed ||= (await event.userChoice).outcome === "accepted";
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
