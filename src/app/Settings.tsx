import { KeptCopies } from "../account/AccountPage";
import { AccountSection } from "../account/AccountSection";
import { useAccounts } from "../account/context";
import { DamageDownload } from "./Backup";
import { useApp, useSaveStatus } from "./context";
import { plural } from "./data";
import { isIOS, isStandalone, useInstall, useOfflineWorker } from "./install";
import { Page, Section } from "./ui";

export function Settings() {
  const { state, backup, restore } = useApp();
  const status = useSaveStatus();
  const install = useInstall();
  const offline = useOfflineWorker();
  const { sync } = useAccounts().view;
  const backedUp =
    sync.link.signedIn !== null && sync.link.baseRevision !== null;
  return (
    <Page title="Settings">
      <AccountSection />
      <Section title="Install">
        <div className="fl-card fl-panel">
          {isStandalone() ? (
            <p>Formline is installed.</p>
          ) : (
            <>
              <p>
                Add Formline to your home screen to open it full screen and
                train without a signal.
              </p>
              {install ? (
                <button className="fl-secondary" onClick={install}>
                  Install Formline
                </button>
              ) : isIOS() ? (
                <ol>
                  <li>Open this page in Safari and tap Share.</li>
                  <li>Choose Add to Home Screen, then Add.</li>
                  <li>Open Formline from the new icon once while online.</li>
                </ol>
              ) : (
                <p>
                  In your browser menu, choose Install app or Add to Home
                  screen. If you don’t see it, try Chrome, Edge or Safari.
                </p>
              )}
              {isIOS() && (
                <p>
                  The installed app keeps its own data. Export a backup here
                  first, then restore it there.
                </p>
              )}
            </>
          )}
          <p className="fl-hint" role="status">
            {offline
              ? "Offline mode is active. Try reopening without a signal before your first workout."
              : "Offline mode isn’t ready. Stay online for setup. If this persists, reopen the app in a supported browser over HTTPS."}
          </p>
        </div>
      </Section>
      <Section title="Your data">
        <div className="fl-card fl-panel">
          {backedUp ? (
            <p>
              Your plan and {plural(state.history.length, "workout")} are on
              this device, and your account keeps a copy. You can still save a
              backup file of your own.
            </p>
          ) : (
            <p>
              Your plan and {plural(state.history.length, "workout")} live only
              on this device. Clearing browser data deletes them, so keep a
              backup somewhere safe.
            </p>
          )}
          <p className="fl-hint" role="status">
            {status.kind === "saved"
              ? "All changes saved."
              : status.kind === "saving"
                ? "Saving…"
                : "Latest changes not saved."}
          </p>
          <div className="fl-pair">
            <button className="fl-secondary" onClick={backup}>
              Export backup
            </button>
            <button className="fl-secondary" onClick={restore}>
              Restore backup
            </button>
          </div>
          <DamageDownload />
        </div>
      </Section>
      <KeptCopies />
    </Page>
  );
}
