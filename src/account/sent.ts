/**
 * How each invite left this device, for the list of invites. The server only
 * knows that one was made and whether it was used. Nothing here is secret: the
 * id finds an invite in the admin's own list, and the link is never kept.
 */
export type Sent = "no" | "copy" | "share" | "whatsapp";

const KEY = "formline-invites-sent";
/** Far more than can be open at once. */
const LIMIT = 50;

/** How it is said in the list. */
export const SENT: Record<Sent, string> = {
  no: "Not sent",
  copy: "Copied, not used yet",
  share: "Shared, not used yet",
  whatsapp: "Opened in WhatsApp, not used yet",
};

function read(): [id: string, how: Sent][] {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(found)
      ? found.filter((one) => Array.isArray(one) && Object.hasOwn(SENT, one[1]))
      : [];
  } catch {
    return [];
  }
}

/** Undefined for one that was made elsewhere, or before this was noted. */
export const sentOf = (id: string): Sent | undefined =>
  read().find(([other]) => other === id)?.[1];

export function noteSent(id: string, how: Sent) {
  try {
    const others = read().filter(([other]) => other !== id);
    localStorage.setItem(
      KEY,
      JSON.stringify([[id, how], ...others].slice(0, LIMIT)),
    );
  } catch {
    // Then the list only says that it is not used yet.
  }
}
