/**
 * How each invite left this device and whom it is for, for the list of invites.
 * The server only knows that one was made and whether it was used. Nothing here
 * is secret: the id finds an invite in the admin's own list, and the link is
 * never kept. Whom it is for is for the admin's eyes, so it stays here too.
 */
export type Sent = "no" | "copy" | "share" | "whatsapp";
type Note = [id: string, how: Sent, whose?: string];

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

function read(): Note[] {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(found)
      ? found.filter((one) => Array.isArray(one) && Object.hasOwn(SENT, one[1]))
      : [];
  } catch {
    return [];
  }
}
const noteOf = (id: string) => read().find(([other]) => other === id);

/** Undefined for one that was made elsewhere, or before this was noted. */
export const sentOf = (id: string): Sent | undefined => noteOf(id)?.[1];

/** Whom the admin made it for, in their own words. Empty if they did not say. */
export const whoseOf = (id: string): string => {
  const whose = noteOf(id)?.[2];
  return typeof whose === "string" ? whose : "";
};

export function noteSent(id: string, how: Sent, whose = whoseOf(id)) {
  try {
    const others = read().filter(([other]) => other !== id);
    const note: Note = whose ? [id, how, whose] : [id, how];
    localStorage.setItem(
      KEY,
      JSON.stringify([note, ...others].slice(0, LIMIT)),
    );
  } catch {
    // Then the list only says that it is not used yet.
  }
}

const SHORT = 4;
/**
 * What to call an invite that nobody named: the start of its id, as long as it
 * takes for no other one to begin the same way.
 */
export function referenceOf(id: string, all: string[]): string {
  let length = SHORT;
  while (
    length < id.length &&
    all.some(
      (other) => other !== id && other.slice(0, length) === id.slice(0, length),
    )
  )
    length++;
  return id.slice(0, length).toUpperCase();
}

/** "For Sam", or "Invite 3F9A". With both if somebody else is called the same. */
export function inviteName(id: string, all: string[]): string {
  const whose = whoseOf(id);
  const reference = referenceOf(id, all);
  if (!whose) return `Invite ${reference}`;
  const twice = all.some((other) => other !== id && whoseOf(other) === whose);
  return `For ${whose}${twice ? ` (${reference})` : ""}`;
}
