import { isIOS, isStandalone } from "../app/install";

/** Apps that open links in a browser of their own, by what they add to its name. */
const APPS: [RegExp, string][] = [
  [/WhatsApp/i, "WhatsApp"],
  [/Instagram/, "Instagram"],
  [/MessengerForiOS|Orca-Android|FB_IAB\/MESSENGER/, "Messenger"],
  [/FBAN|FBAV|FB_IAB/, "Facebook"],
  [/Telegram/, "Telegram"],
  [/Snapchat/, "Snapchat"],
  [/BytedanceWebview|musical_ly|TikTok/, "TikTok"],
  [/LinkedInApp/, "LinkedIn"],
  [/\bLine\//, "LINE"],
  [/\bGSA\//, "the Google app"],
];

/**
 * The app whose own browser this is, "another app" if it does not say which,
 * or null for a browser that can do everything. Links can also open in a sheet
 * of Safari or Chrome inside an app. That looks like the browser itself from
 * here, and passkeys work there.
 */
export function inAppBrowser(userAgent: string): string | null {
  const app = APPS.find(([mark]) => mark.test(userAgent));
  if (app) return app[1];
  // Android marks its web views. Every real browser on an iPhone says Safari.
  const view = /Android/.test(userAgent)
    ? /; wv\)/.test(userAgent)
    : /iPhone|iPad|iPod/.test(userAgent) && !/Safari\//.test(userAgent);
  return view ? "another app" : null;
}

/** The same for this window. An installed app is not a browser at all. */
export const hostApp = () =>
  isStandalone() ? null : inAppBrowser(navigator.userAgent);

/** Which steps put Formline on this device's Home Screen, if it is a phone. */
export const phone = (): "ios" | "android" | null =>
  isIOS() ? "ios" : /Android/.test(navigator.userAgent) ? "android" : null;

/** The browser that can do all of it here. */
export const goodBrowser = () => (phone() === "ios" ? "Safari" : "Chrome");
