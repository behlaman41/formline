import type { Page } from "@playwright/test";
import { SoftwareAuthenticator } from "../../server/testing/authenticator.ts";
import { codeIn, Device } from "../../server/testing/device.ts";
import type { AccountServer } from "./accounts";

/*
 * Passkeys made by the server's own test authenticator, for browsers without
 * one, such as Playwright's WebKit. The app and the server do all they do for
 * real. Only the system's prompt is replaced.
 */

/** Someone who uses the site without a browser. */
export const person = (site: AccountServer) =>
  new Device(site.origin, site.origin);

/** The first account, made with the bootstrap link. */
export async function admin(site: AccountServer, name = "Asha") {
  const asha = person(site);
  const { status, text } = await asha.join(codeIn(site.firstLink), name);
  if (status !== 201) throw new Error(text);
  return asha;
}

export async function inviteFrom(owner: Device): Promise<string> {
  const { status, body, text } = await owner.send("POST", "/api/invites", {});
  if (status !== 201) throw new Error(text);
  return body.link;
}

/** Answers every passkey prompt of this page. Call it before the page opens. */
export async function softPasskeys(
  page: Page,
  authenticator: SoftwareAuthenticator,
) {
  await page.exposeFunction("softCreate", (options: never) =>
    authenticator.create(options),
  );
  await page.exposeFunction("softGet", (options: never) =>
    authenticator.get(options),
  );
  await page.addInitScript(() => {
    const text = (data: BufferSource) =>
      btoa(
        String.fromCharCode(
          ...new Uint8Array(ArrayBuffer.isView(data) ? data.buffer : data),
        ),
      )
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
    const bytes = (value: string) =>
      Uint8Array.from(
        atob(value.replaceAll("-", "+").replaceAll("_", "/")),
        (c) => c.charCodeAt(0),
      ).buffer;
    const credential = (made: {
      id: string;
      response: Record<string, unknown>;
    }) => ({
      id: made.id,
      rawId: bytes(made.id),
      type: "public-key",
      getClientExtensionResults: () => ({}),
      response: Object.fromEntries(
        Object.entries(made.response).map(([key, value]) => [
          key,
          typeof value === "string" ? bytes(value) : value,
        ]),
      ),
    });
    const ask = (name: "softCreate" | "softGet", options: unknown) =>
      (window as unknown as Record<string, (o: unknown) => Promise<never>>)
        [name](options)
        .then(credential);
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable =
      async () => true;
    // WebKit forgets what is set on the object itself.
    CredentialsContainer.prototype.create = (({
      publicKey,
    }: CredentialCreationOptions) =>
      ask("softCreate", {
        rp: publicKey!.rp,
        challenge: text(publicKey!.challenge),
        user: { ...publicKey!.user, id: text(publicKey!.user.id) },
      })) as never;
    CredentialsContainer.prototype.get = (({
      publicKey,
    }: CredentialRequestOptions) =>
      ask("softGet", {
        rpId: publicKey!.rpId,
        challenge: text(publicKey!.challenge),
        allowCredentials: publicKey!.allowCredentials?.map(({ id }) => ({
          id: text(id),
        })),
      })) as never;
  });
}
