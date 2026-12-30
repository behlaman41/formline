/** The words that go with an invite. The link is never part of what is kept. */
export const FIRST_WORDS = `I’d like you to have Formline, the app I plan and log my workouts with. The link below is yours and works once.

iPhone: open it in Safari and create your account. Then tap Share and “Add to Home Screen”.
Android: open it in Chrome and create your account. Then tap “Install”.`;

const KEY = "formline-invite-words";

/** What was written for the last invite on this device. */
export function lastWords(): string {
  try {
    return localStorage.getItem(KEY) || FIRST_WORDS;
  } catch {
    return FIRST_WORDS;
  }
}

/** Without words of one's own, a later version's own words apply again. */
export function keepWords(words: string) {
  try {
    if (!words.trim() || words === FIRST_WORDS) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, words);
  } catch {
    // They are only typed again next time.
  }
}

export const messageOf = (words: string, link: string) =>
  words.trim() ? `${words.trim()}\n\n${link}` : link;

/** Opens WhatsApp, which asks whom to send it to. Nothing of ours is involved. */
export const whatsApp = (message: string) =>
  // Half an emoji, as cutting text can leave behind, cannot be encoded.
  `https://wa.me/?text=${encodeURIComponent(message.replace(/\p{Cs}/gu, ""))}`;
