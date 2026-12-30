import { expect, it } from "vitest";
import { inAppBrowser } from "./browser";
import { FIRST_WORDS, messageOf, whatsApp } from "./invite";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 9";

it.each([
  [`${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`, null],
  [`${IPHONE} CriOS/143.0 Mobile/15E148 Safari/604.1`, null],
  [`${IPHONE} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`, null],
  [
    `${ANDROID}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36`,
    null,
  ],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
    null,
  ],
  [`${IPHONE} Mobile/15E148 WhatsApp/25.1`, "WhatsApp"],
  [`${IPHONE} Mobile/15E148 [FBAN/FBIOS;FBAV/500.0]`, "Facebook"],
  [`${IPHONE} Mobile/15E148 Instagram 400.0`, "Instagram"],
  [`${IPHONE} GSA/390.0 Mobile/15E148 Safari/604.1`, "the Google app"],
  [`${IPHONE} Mobile/15E148`, "another app"],
  [
    `${ANDROID}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36`,
    "another app",
  ],
])("%s is inside %s", (userAgent, app) => {
  expect(inAppBrowser(userAgent)).toBe(app);
});

it("puts the link last, and the whole message in the WhatsApp address", () => {
  const link = "https://formline.test/#/join/abc_-123";
  expect(messageOf(" Hi & bye?\n ", link)).toBe(`Hi & bye?\n\n${link}`);
  expect(messageOf("  ", link)).toBe(link);
  const message = messageOf(`${FIRST_WORDS} 100% \u{1f4aa}\nnew line`, link);
  const { origin, pathname, searchParams, hash } = new URL(whatsApp(message));
  expect(origin + pathname).toBe("https://wa.me/");
  expect(searchParams.get("text")).toBe(message);
  expect(hash).toBe("");
  // Half an emoji does not stop anyone.
  expect(whatsApp("a\ud83d b")).toBe("https://wa.me/?text=a%20b");
});
