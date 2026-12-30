/** A link that was opened here and not used yet. */
export interface HeldLink {
  page: "join" | "recover";
  code: string;
}

let link: HeldLink | null = null;

/**
 * Its code never stays in the address, so whoever went on to Sign in from it
 * could not go back. This is that way back, for as long as the app is open.
 */
export const holdLink = (next: HeldLink | null) => void (link = next);
export const heldLink = () => link;
