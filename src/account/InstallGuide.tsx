import { Download, EllipsisVertical, Share, SquarePlus } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { isStandalone, useInstall, useInstalled } from "../app/install";
import { phone } from "./browser";
import { useAccounts, useTask } from "./context";
import { Alone, CopyButton, Opening, Problem } from "./parts";

const ICON = { size: 18, strokeWidth: 1.8, "aria-hidden": true } as const;

/**
 * After someone joined by an invite, on a phone: how to put Formline on the
 * Home Screen. Only Android can offer that with one tap. An installed iPhone
 * app has storage of its own, so its steps end with signing in there.
 */
export function InstallGuide({ onDone }: { onDone: () => void }) {
  const { view } = useAccounts();
  const { signedIn } = view.sync.link;
  const install = useInstall();
  const installed = useInstalled();
  const kind = phone();
  // Who is here takes a moment to read, and only then does the rest count.
  const pointless =
    !kind ||
    isStandalone() ||
    (view.ready && (!signedIn || view.available === false));
  useEffect(() => {
    if (pointless) onDone();
  }, [pointless]);
  if (pointless) return null;
  if (!view.ready) return <Opening />;

  const later = (
    <button className="ui-quiet" onClick={onDone}>
      {kind === "ios" ? "Continue in the browser" : "Not now"}
    </button>
  );
  if (kind === "ios") return <Steps>{later}</Steps>;
  if (installed)
    return (
      <Alone
        key="installed"
        announce
        title="Formline is on your phone"
        text="Open it from its icon on your Home Screen. It can take a moment to appear. You’re signed in there too."
      >
        <div className="ac-actions">
          <button className="ui-secondary" onClick={onDone}>
            Continue here
          </button>
        </div>
      </Alone>
    );
  return (
    <Alone
      title="Put Formline on your Home Screen"
      text="It opens full screen, and works without a signal."
    >
      {!install && (
        <ol className="ac-steps">
          <li>
            Open the browser menu <EllipsisVertical {...ICON} />
          </li>
          <li>
            Choose <b>Add to Home screen</b> or <b>Install app</b>, then{" "}
            <b>Install</b>
          </li>
          <li>Open Formline from its new icon</li>
        </ol>
      )}
      <div className="ac-actions">
        {install && (
          <button className="ui-primary" onClick={() => void install()}>
            <Download {...ICON} />
            Install Formline
          </button>
        )}
        {later}
      </div>
    </Alone>
  );
}

function Steps({ children }: { children: ReactNode }) {
  const { error, run } = useTask();
  return (
    <Alone
      // As much room for the steps as there is.
      form
      title="Put Formline on your Home Screen"
      text="Your account is ready. Three steps to go."
    >
      <ol className="ac-steps">
        <li>
          Tap <b>Share</b> <Share {...ICON} />
          <small>Not there? Tap ••• first.</small>
        </li>
        <li>
          Choose <b>Add to Home Screen</b> <SquarePlus {...ICON} />, then{" "}
          <b>Add</b>
          <small>It’s further down the list.</small>
        </li>
        <li>
          Open Formline from its new icon and tap <b>Sign in with a passkey</b>
          <small>Your phone offers the passkey you just made.</small>
        </li>
      </ol>
      <div className="ac-actions">{children}</div>
      <div className="ac-messages">
        <p className="ac-hint">
          No Add to Home Screen? Then this page opened inside another app. Open
          Formline in Safari and sign in there.
        </p>
        <CopyButton className="ui-quiet" text={`${location.origin}/`} run={run}>
          Copy Formline’s address
        </CopyButton>
        <Problem text={error} />
      </div>
    </Alone>
  );
}
