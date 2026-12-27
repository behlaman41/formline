import { ChevronRight } from "lucide-react";
import "./account.css";
import { useAccounts } from "./context";
import { NoticeBar } from "./parts";

/** Above Setup, for someone whose training is already in an account. */
export function SignInStrip() {
  const { view } = useAccounts();
  const { signedIn, endedByServer } = view.sync.link;
  // The notice about the ended session already offers to sign in.
  if (!view.available || signedIn || endedByServer || !view.passkeys)
    return null;
  return (
    <NoticeBar tone="info" text="Used Formline before?">
      <a href="#/signin">
        Sign in to get your training
        <ChevronRight size={15} aria-hidden />
      </a>
    </NoticeBar>
  );
}
