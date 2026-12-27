/**
 * Everything comes from this origin. The one exception is a small font that
 * the build inlines into the stylesheet as a data: URL.
 *
 * Inline styles stay blocked: React applies `style` props through the DOM API,
 * which the policy does not restrict.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Sent with every response. */
export const SECURITY_HEADERS = new Map([
  ["Content-Security-Policy", CONTENT_SECURITY_POLICY],
  // Fly redirects HTTP to HTTPS. This makes browsers skip that first request.
  // Browsers ignore it over plain HTTP, so local use is unaffected.
  ["Strict-Transport-Security", "max-age=31536000"],
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "same-origin"],
  ["Cross-Origin-Opener-Policy", "same-origin"],
  // Device features the app does not use.
  [
    "Permissions-Policy",
    "accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), usb=()",
  ],
]);
