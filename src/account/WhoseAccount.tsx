import { go } from "../app/route";
import "./account.css";
import { useAccounts } from "./context";

/**
 * Before there is a plan there is no Settings. So the frame says whose account
 * the plan will be in, and leads to where someone can sign out of it.
 */
export function WhoseAccount() {
  const { signedIn } = useAccounts().view.sync.link;
  if (!signedIn) return null;
  return (
    <aside className="ac-whose" aria-label="Account">
      <p>
        Signed in as <b>{signedIn.displayName}</b>
      </p>
      <button
        type="button"
        aria-label="Manage account"
        onClick={() => go("account")}
      >
        Account
      </button>
    </aside>
  );
}
