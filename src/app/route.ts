import { useSyncExternalStore } from "react";

/** Hash routes keep the back button and reloads working offline. */
export function parseRoute(hash: string): { page: string; id: string } {
  const [page = "", ...rest] = hash.replace(/^#\/?/, "").split("/");
  let id = rest.join("/");
  try {
    id = decodeURIComponent(id);
  } catch {
    id = "";
  }
  return { page: page || "today", id };
}

export function go(page: string, id?: string, replace = false) {
  const hash = `#/${page}${id ? `/${encodeURIComponent(id)}` : ""}`;
  if (hash === location.hash) return;
  if (replace) location.replace(hash);
  else location.hash = hash;
}

export function useRoute() {
  const hash = useSyncExternalStore(
    (listener) => {
      addEventListener("hashchange", listener);
      return () => removeEventListener("hashchange", listener);
    },
    () => location.hash,
  );
  return parseRoute(hash);
}
