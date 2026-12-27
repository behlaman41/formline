import type {
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import { AccountError } from "./errors";

type CreationOptions = Parameters<typeof startRegistration>[0]["optionsJSON"];
type RequestOptions = Parameters<typeof startAuthentication>[0]["optionsJSON"];

/** False in old browsers, some in-app browsers, and over plain HTTP. */
export const canUsePasskeys = () =>
  globalThis?.PublicKeyCredential !== undefined &&
  typeof globalThis.PublicKeyCredential === "function";

/** Said before someone tries, and again if the device refuses. */
export const NO_SCREEN_LOCK =
  "This device can’t make a passkey. Turn on a screen lock, or try another device.";

/** Whether the device itself can check who is there. Unsure counts as yes. */
export const hasScreenLock = async () => {
  try {
    const { platformAuthenticatorIsAvailable } =
      await import("@simplewebauthn/browser");
    return await platformAuthenticatorIsAvailable();
  } catch {
    return true;
  }
};

/** The browser's name for what went wrong, whoever wrapped it. */
function nameOf(error: unknown): string {
  const { name, cause } = error as { name?: string; cause?: { name?: string } };
  return cause?.name ?? name ?? "";
}

function explain(error: unknown): AccountError {
  switch (nameOf(error)) {
    // Browsers do not say whether it was cancelled, timed out or impossible.
    case "NotAllowedError":
    case "AbortError":
      return new AccountError(
        "cancelled",
        "The passkey wasn’t confirmed, so nothing changed.",
      );
    case "InvalidStateError":
      return new AccountError(
        "exists",
        "This device already has a passkey for your account.",
      );
    case "NotSupportedError":
    case "ConstraintError":
      return new AccountError("unsupported", NO_SCREEN_LOCK);
    default:
      return new AccountError(
        "failed",
        "The passkey didn’t work. Try again, or try another browser.",
      );
  }
}

export async function createPasskey(options: unknown) {
  try {
    const { startRegistration } = await import("@simplewebauthn/browser");
    return await startRegistration({ optionsJSON: options as CreationOptions });
  } catch (error) {
    throw explain(error);
  }
}

export async function provePasskey(options: unknown) {
  try {
    const { startAuthentication } = await import("@simplewebauthn/browser");
    return await startAuthentication({
      optionsJSON: options as RequestOptions,
    });
  } catch (error) {
    throw explain(error);
  }
}
