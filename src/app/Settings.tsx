import { Check, Clock, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { KeptCopies } from "../account/AccountPage";
import {
  AccountSection,
  AdminEntry,
  SyncFact,
  SyncHelp,
} from "../account/AccountSection";
import { useAccounts } from "../account/context";
import { Notifications } from "../push/Notifications";
import { DamageDownload } from "./Backup";
import { useApp, useSaveStatus } from "./context";
import { plural } from "./data";
import { isIOS, isStandalone, useInstall, useOfflineWorker } from "./install";
import { Page, Section } from "./ui";

export function Settings() {
  return (
    <Page title="Settings">
      <YourData />
      <AccountSection />
      <AdminEntry />
      <Notifications />
      <KeptCopies />
      {!isStandalone() && <Install />}
    </Page>
  );
}

const ICONS = {
  good: Check,
  waiting: Clock,
  attention: TriangleAlert,
  plain: Info,
};

const Fact = ({
  tone,
  children,
}: {
  tone: keyof typeof ICONS;
  children: ReactNode;
}) => {
  const Icon = ICONS[tone];
  return (
    <li className="ac-fact" data-tone={tone}>
      <Icon size={16} strokeWidth={tone === "good" ? 2.25 : 1.8} aria-hidden />
      <span role="status">{children}</span>
    </li>
  );
};

function YourData() {
  const { state, backup, restore } = useApp();
  const status = useSaveStatus();
  const offline = useOfflineWorker();
  const { view, decide } = useAccounts();
  const { link } = view.sync;
  const { signedIn } = link;
  const undecided = ["ask", "account", "claim"].includes(
    link.paused?.kind ?? "",
  );
  // An account that this device was signed in to may still have a copy.
  const local = !signedIn && !link.accountId;
  return (
    <Section title="Your data">
      <div className="fl-card ac-pad">
        <p className="ac-count">{plural(state.history.length, "workout")}</p>
        <ul className="ac-facts">
          {status.kind === "saving" ? (
            <Fact tone="waiting">Saving…</Fact>
          ) : status.kind === "failed" ? (
            <Fact tone="attention">Latest changes not saved</Fact>
          ) : local ? (
            <Fact tone="plain">
              Only on this device. Clearing data deletes this log.
            </Fact>
          ) : (
            <Fact tone="good">Saved on this device</Fact>
          )}
          {view.available && !local && <SyncFact />}
          {offline ? (
            <Fact tone="good">Offline ready</Fact>
          ) : (
            isStandalone() && (
              <Fact tone="waiting">Stay online to finish offline setup.</Fact>
            )
          )}
        </ul>
        <SyncHelp />
        {undecided && (
          <button className="ui-primary" onClick={decide}>
            {link.paused?.kind === "claim"
              ? "Is this training yours?"
              : "Choose what to keep"}
          </button>
        )}
        <div className="ac-pair">
          <button
            className={undecided ? "ui-secondary" : "ui-primary"}
            onClick={backup}
          >
            Export backup
          </button>
          <button className="ui-secondary" onClick={restore}>
            Restore backup
          </button>
        </div>
        <DamageDownload />
      </div>
    </Section>
  );
}

function Install() {
  const install = useInstall();
  const { link } = useAccounts().view.sync;
  return (
    <Section title="Install">
      <div className="fl-card ac-pad ac-install">
        {install ? (
          <>
            <p>Opens full screen, and works without a signal.</p>
            <button className="ui-secondary" onClick={install}>
              Install Formline
            </button>
          </>
        ) : isIOS() ? (
          <>
            <p>
              The installed app keeps its own data.{" "}
              {link.signedIn
                ? "Sign in there to get your log."
                : "Export a backup here first, then restore it there."}
            </p>
            <ol>
              <li>Open this page in Safari and tap Share.</li>
              <li>Choose Add to Home Screen, then Add.</li>
              <li>Open Formline from the new icon once while online.</li>
            </ol>
          </>
        ) : (
          <p>
            In your browser menu, choose Install app or Add to Home screen. If
            you don’t see it, try Chrome, Edge or Safari.
          </p>
        )}
      </div>
    </Section>
  );
}
