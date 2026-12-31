# Accounts and sync

The contract between the browser app and the server. On a site that has accounts, people need one to use the app. It adds a copy of one person's data on the server, which their other devices can fetch. Training itself never waits for the server. A site without accounts, such as a plain file server, serves the same app and never mentions them.

Every endpoint is listed in `server/api.ts`. The tests in `server/*.test.ts` exercise all of this.

## Rules for every request

- Use the same origin and relative URLs: `/api/...`. There are no CORS headers. The session is an `HttpOnly` cookie that the browser sends by itself, so JavaScript never sees a token.
- Every `POST`, `PUT`, `PATCH` and `DELETE` must have `Content-Type: application/json`, **including those without a body**. The browser adds `Origin`. A request without both is refused.
- Answers are JSON, except `204` and `304`, which have no body. Failures look like `{ "error": "code" }`, sometimes with more fields. Decide on `status` and `error`.
- Times are ISO 8601 strings in UTC. IDs and revisions are opaque strings.
- Nothing under `/api` may be cached, by the service worker either.
- No answer at all, or a `5xx` without this JSON shape, means the server is unreachable or waking up. The first request after a quiet period can take some seconds. Never treat that as signed out.

### Errors any endpoint can give

| Status | `error`                 | Meaning                                                                     |
| ------ | ----------------------- | --------------------------------------------------------------------------- |
| 400    | `malformed_json`        | Not valid JSON in UTF-8                                                     |
| 400    | `json_object_required`  | JSON, but not an object                                                     |
| 401    | `signed_out`            | No session, or it expired or was ended. Keep local data and carry on        |
| 403    | `origin_not_allowed`    | A changing request from another origin                                      |
| 403    | `admin_only`            | The account is not an admin                                                 |
| 403    | `verification_required` | See [Asking for a passkey again](#asking-for-a-passkey-again)               |
| 404    | `not_found`             | No such endpoint or item, or it belongs to someone else                     |
| 405    | `method_not_allowed`    | See `Allow`                                                                 |
| 409    | `account_mismatch`      | Someone else is signed in. See [The account header](#the-account-header)    |
| 413    | `body_too_large`        | With `maxBytes`: 16 KB, except for uploads                                  |
| 415    | `json_required`         | The content type is missing or different                                    |
| 429    | `rate_limited`          | `Retry-After` has the number of seconds                                     |
| 500    | `internal_error`        | A bug. Nothing was saved                                                    |
| 503    | `busy`                  | Try again after `Retry-After` seconds. Nothing was saved                    |
| 503    | `storage_unavailable`   | The server has no usable database at the moment. Not the same as signed out |
| 507    | `storage_full`          | The server's disk is full. Nothing was saved                                |

## Passkeys

Each ceremony takes two requests: one for options, one with the browser's answer. The shapes are those of `@simplewebauthn/browser` 14.

```ts
import {
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";

const { options } = await post("/api/join/options", { code, displayName });
const response = await startRegistration({ optionsJSON: options });
const { account } = await post("/api/join", { response });
```

| Ceremony                                                     | `options` is                             | Call                  | `response` is                |
| ------------------------------------------------------------ | ---------------------------------------- | --------------------- | ---------------------------- |
| `/api/sign-up`, `/api/join`, `/api/recover`, `/api/passkeys` | `PublicKeyCredentialCreationOptionsJSON` | `startRegistration`   | `RegistrationResponseJSON`   |
| `/api/sign-in`, `/api/session/verify`                        | `PublicKeyCredentialRequestOptionsJSON`  | `startAuthentication` | `AuthenticationResponseJSON` |

Browsers with `PublicKeyCredential.parseCreationOptionsFromJSON`, `parseRequestOptionsFromJSON` and `credential.toJSON()` produce the same shapes without a library.

Options work once and for five minutes. **Any** attempt spends them, so always start again from `/options` after a failure.

| Status | `error`                     | Meaning                                                                         |
| ------ | --------------------------- | ------------------------------------------------------------------------------- |
| 400    | `passkey_response_required` | `response` is missing or not a passkey response                                 |
| 400    | `challenge_expired`         | The options are too old, already used, or were for another ceremony or session  |
| 400    | `passkey_rejected`          | A new passkey did not verify                                                    |
| 401    | `passkey_rejected`          | Sign-in or check failed. Deliberately does not say whether the passkey is known |
| 409    | `passkey_exists`            | This passkey is already registered                                              |
| 409    | `too_many_passkeys`         | An account can have 20                                                          |

Example of `options` for a new passkey:

```json
{
  "challenge": "hD3v…",
  "rp": { "name": "Formline", "id": "formline.fly.dev" },
  "user": { "id": "Qm9i…", "name": "Asha", "displayName": "Asha" },
  "pubKeyCredParams": [
    { "alg": -7, "type": "public-key" },
    { "alg": -8, "type": "public-key" },
    { "alg": -257, "type": "public-key" }
  ],
  "timeout": 300000,
  "attestation": "none",
  "excludeCredentials": [],
  "authenticatorSelection": {
    "residentKey": "required",
    "userVerification": "required",
    "requireResidentKey": true
  },
  "extensions": { "credProps": true },
  "hints": []
}
```

And for signing in, where the empty list lets the browser offer every passkey it has for the site:

```json
{
  "rpId": "formline.fly.dev",
  "challenge": "x9Kf…",
  "allowCredentials": [],
  "timeout": 300000,
  "userVerification": "required"
}
```

## Signing up, joining, signing in and recovering

These need no session. All succeed by setting the cookie and returning an `Account`:

```ts
interface Account {
  id: string;
  displayName: string;
  isAdmin: boolean;
  createdAt: string;
}
```

| Request                     | Body                    | Success             |
| --------------------------- | ----------------------- | ------------------- |
| `POST /api/sign-up/options` | `{ displayName }`       | `200 { options }`   |
| `POST /api/sign-up`         | `{ response }`          | `201 { account }`   |
| `POST /api/join/invite`     | `{ code }`              | `200 { invitedBy }` |
| `POST /api/join/options`    | `{ code, displayName }` | `200 { options }`   |
| `POST /api/join`            | `{ response }`          | `201 { account }`   |
| `POST /api/sign-in/options` | `{}`                    | `200 { options }`   |
| `POST /api/sign-in`         | `{ response }`          | `200 { account }`   |
| `POST /api/recover/options` | `{ code }`              | `200 { options }`   |
| `POST /api/recover`         | `{ response }`          | `200 { account }`   |

The app must handle two routes, whose codes come from links: `#/join/<code>` and `#/recover/<code>`. The part after `#` never reaches the server or its logs. Remove the code from the address bar once it is used.

- `/api/join/invite` says who sent an invite, by the name they have now, before anyone types theirs. It is null for the bootstrap token. It uses nothing up, sets no cookie, and counts against the same limits as `/api/join/options`. If it gives anything but `code_invalid`, go on without a name. For a recovery link the options of `/api/recover/options` have the name in `user.displayName`, so the app asks for them when the link is opened. That uses nothing up either.
- `404 code_invalid`: the code is wrong, expired, used, revoked or replaced. It can come from the second request too, when someone else was faster. The passkey just made on the device is then useless, and the person can delete it.
- `400 invalid_name`: names have 1 to 60 characters, on one line, with something to see in them. Characters that show nothing are refused, because `Owner` and `Owner` with a zero-width space look the same to an admin who makes a recovery link. That is everything in Unicode's `Cc`, `Cf` and default-ignorable sets and the blank braille pattern, except where they hold an emoji together. Spaces at the ends are cut off, every other run of spaces becomes one, and the name is brought into Unicode's NFC form before it is measured. Names that differ in something visible, such as `Owner (admin)`, are allowed.
- `409 name_taken`: someone here has this name. Signing up, joining and `PATCH /api/account` refuse it, because an admin who makes a recovery link goes by the name. Names are the same if they only differ in spaces, capitals, Unicode form (NFKC) or how an emoji is drawn. Look-alikes from another alphabet are not. It is checked before the passkey is made and again when the account is. Accounts that shared a name before this rule keep it. An account can change its name 20 times an hour.
- The first admin joins in exactly the same way. The code is then the bootstrap token.
- If the answer to `POST /api/sign-up` or `POST /api/join` is lost, the account may exist. Offer to sign in before trying again.
- Signing in, signing up, joining or recovering while signed in replaces this device's session.
- A new session counts as [fresh](#asking-for-a-passkey-again) for five minutes.
- Recovery adds a passkey. The old ones and other devices stay signed in, so show the passkey and device lists afterwards.

### Open sign-up

Anyone can make an ordinary account with `/api/sign-up`, without a code, while all of this holds. Both requests check it, because it can change while someone looks at the passkey prompt. The passkey just made is then useless, as after `code_invalid`.

| Status | `error`          | Meaning                                                                                    |
| ------ | ---------------- | ------------------------------------------------------------------------------------------ |
| 403    | `no_admin_yet`   | There is no admin. The first account only ever comes from the bootstrap token              |
| 403    | `sign_up_closed` | An admin or the operator switched sign-ups off                                             |
| 403    | `sign_up_full`   | There are `MAX_ACCOUNTS` accounts or more, however they were made. 50 by default           |
| 429    | `sign_up_limit`  | Too many accounts were made today, from this address or in all. `Retry-After` has the wait |

The limits, next to the [errors any endpoint can give](#errors-any-endpoint-can-give):

| What                            | From one address | In all                               |
| ------------------------------- | ---------------- | ------------------------------------ |
| Starting a sign-up (`/options`) | 20 an hour       | 200 an hour, else `429 rate_limited` |
| Accounts made by signing up     | 5 a day          | 10 a day, else `429 sign_up_limit`   |

The 10 a day are counted in the database over the last 24 hours, so neither a restart nor deleting accounts resets them. **Only that one is a protection.** The other three are kept in memory, like all other limits, and start again at every restart. The machine stops whenever it is quiet, so someone patient is not held up by them. They keep one busy script from using up everyone's turns. An address is an IPv4 address or an IPv6 `/64`. A sign-up that is never finished is forgotten after five minutes, so at most 400 can be pending.

**Invites are the admin's exception.** They, and the bootstrap token, work when sign-ups are off, when the site is full and past the daily limits. An invited person is let in even if that makes more than `MAX_ACCOUNTS`, and counts towards it: nobody can sign up until there are fewer again.

## Whether this site has accounts

A signed-out device asks `GET /healthz`, not `/api/session`, whose `401` browsers report as an error on every launch. It needs no session:

```json
{ "status": "ok", "commit": "3f2a…", "degraded": [], "signUp": "open" }
```

- `200` with `status: "ok"` and a `degraded` list, whatever is in it: this server has accounts. **The list has to stay in the answer**, even when it is empty, because the app goes by it.
- `200` or `4xx` without that list, or something that is not JSON: no accounts. The app hides the feature. An older build of the server and a plain file server answer like this.
- No answer, or `5xx`: not known. The app shows nothing about accounts and asks again when it is online or launched.

A yes is remembered for good and a no for a day, in `localStorage`. A device that is signed in does not ask, and an invite link asks in any case. A device that is signed out also asks after a remembered yes, for `signUp` and to know whether the server can be reached.

`signUp` says what [open sign-up](#open-sign-up) would answer, apart from the limits:

| Value    | Meaning                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------- |
| `open`   | Anyone can create an account                                                                    |
| `closed` | Sign-ups are off, or there is no admin yet                                                      |
| `full`   | There are as many accounts as `MAX_ACCOUNTS` allows                                             |
| `null`   | The database cannot be read, so nobody can sign in either. An older server leaves the field out |

`degraded` says what is wrong on the server, for people and for the deploy workflow. The app does not look inside:

| Value                  | Meaning                                                  |
| ---------------------- | -------------------------------------------------------- |
| `low_space`            | Little room left. Uploads will stop with `507` soon      |
| `database_unavailable` | It could not be opened. Everything under `/api` is `503` |
| `database_unreadable`  | It was opened, but cannot be read now                    |
| `database_damaged`     | A check of the whole file found damage                   |

`/healthz` is `200` in all of these, because everyone who is signed in can go on training. What to do is in [DEPLOY.md](DEPLOY.md#logs-and-status).

## The session

`GET /api/session` tells the app where it stands.

- `200`: signed in, with the body below.
- `401 signed_out`: this server has accounts, and nobody is signed in here.
- `404`, or something that is not JSON: this server has no accounts. Hide the feature.
- `503`: accounts exist, but cannot be used now. Keep everything and try later.

```json
{
  "storeId": "9f86d081884c7d659a2feaa0c55ad015",
  "account": {
    "id": "8ec8…",
    "displayName": "Asha",
    "isAdmin": false,
    "createdAt": "2027-01-10T12:00:00.000Z"
  },
  "session": {
    "id": "0989…",
    "deviceLabel": "Safari on iPhone",
    "createdAt": "2027-01-10T12:00:00.000Z",
    "expiresAt": "2028-01-10T12:00:00.000Z",
    "verifiedUntil": "2027-01-10T12:05:00.000Z"
  },
  "passkeyCount": 1,
  "lastSync": {
    "revision": "57.4JnzpwNsW09z",
    "updatedAt": "2027-01-12T07:30:00.000Z",
    "deviceLabel": "Chrome on Mac"
  },
  "security": [
    {
      "type": "recovery_link_created",
      "at": "2027-01-11T09:00:00.000Z",
      "by": "admin",
      "passkeyName": null
    }
  ]
}
```

`lastSync` is null before the first upload. `storeId` is explained under [Sync](#sync). `verifiedUntil` can be null or in the past. A session lasts 365 days from its last use, extended at most once a day.

### Security events

`security` lists what happened to the ways into the account in the last 90 days, newest first, at most 50. Show the ones that are newer than what this device last showed, prominently, because they are how someone notices an intruder or a recovery link they did not ask for.

```ts
interface SecurityEvent {
  type:
    | "recovery_link_created"
    | "recovery_link_used"
    | "passkey_added"
    | "passkey_removed"
    | "admin_granted";
  at: string;
  /** Someone signed in to this account, another admin, or the server's operator. */
  by: "account" | "admin" | "operator";
  /** Null unless it is about a passkey that still exists. */
  passkeyName: string | null;
}
```

Compare `at` only with other times from the server, because a device's clock can be wrong by days. The app starts from the `createdAt` of the first session on the device, and then remembers the `at` of the newest event it has shown.

The passkey made when joining is not listed. Recovering gives `recovery_link_used` and `passkey_added`. Ignore types you do not know.

### Asking for a passkey again

A session cookie can be stolen. So these requests need a session that proved a passkey in the last five minutes, and otherwise answer `403 verification_required`:

| Request                                               | Why                              |
| ----------------------------------------------------- | -------------------------------- |
| `POST /api/passkeys/options` and `POST /api/passkeys` | A thief could add their own      |
| `DELETE /api/passkeys/:id`                            | A thief could lock the owner out |
| `DELETE /api/account`                                 | It cannot be undone              |
| `POST /api/invites`                                   | Lets someone in                  |
| `POST /api/accounts/:id/recovery`                     | Opens someone else's account     |
| `PUT /api/sign-up/settings`                           | Lets everyone in, or nobody      |

Signing in, signing up, joining and recovering count from that moment, so new people are not asked twice. Nothing else needs it: not syncing, renaming, signing devices out or withdrawing invites.

On a `403`, run `/api/session/verify` and repeat the request. The `403` does not use anything up: if it was the second half of adding a passkey, send the same `response` again. To avoid that case, look at `verifiedUntil` and verify first if less than two minutes are left.

### Requests

| Request                            | Success                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------- |
| `DELETE /api/session`              | `204`. Signs this device out. Also `204` when already signed out          |
| `GET /api/sessions`                | `200 { sessions: [{ id, deviceLabel, createdAt, lastUsedAt, current }] }` |
| `DELETE /api/sessions/:id`         | `204`. Signs one device out                                               |
| `DELETE /api/sessions`             | `204`. Signs out everywhere, this device included                         |
| `POST /api/session/verify/options` | `200 { options }`                                                         |
| `POST /api/session/verify`         | Body `{ response }`. `200 { verifiedUntil }`                              |

`lastUsedAt` is accurate to a day. An account can have 50 sessions. The next sign-in ends the one that was used longest ago, and that device then gets `401 signed_out` like any other that was signed out: it keeps its log and asks to sign in. Signing out does not touch local data. Whether to keep it is a question for the app to ask.

## The account and its passkeys

| Request                      | Body                  | Success                                                                       |
| ---------------------------- | --------------------- | ----------------------------------------------------------------------------- |
| `PATCH /api/account`         | `{ displayName }`     | `200 { account }`                                                             |
| `DELETE /api/account`        |                       | `204`, or `409 last_admin`                                                    |
| `GET /api/passkeys`          |                       | `200 { passkeys: Passkey[] }`                                                 |
| `POST /api/passkeys/options` | `{}`                  | `200 { options }`                                                             |
| `POST /api/passkeys`         | `{ response, name? }` | `201 { passkey }`. The name defaults to the device, such as "Edge on Windows" |
| `PATCH /api/passkeys/:id`    | `{ name }`            | `200 { passkey }`                                                             |
| `DELETE /api/passkeys/:id`   |                       | `204`, or `409 last_passkey`                                                  |

```ts
interface Passkey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** Synced by the passkey provider, so losing one device does not lose it. */
  backedUp: boolean;
}
```

`DELETE /api/account` removes the account, its passkeys, its sessions on every device, the invites it made and all synced data. Local data on the devices stays. The last admin gets `409 last_admin` while there are other accounts, and has to ask the operator to make someone else an admin first.

Adding and removing passkeys and deleting the account need a [fresh passkey check](#asking-for-a-passkey-again).

An account can add 20 passkeys in any 24 hours, counted in the database. After that both requests get `429 rate_limited`.

Removing a passkey does not sign out devices. For a lost phone, also end its session.

## Admins

The app has one screen for this, **Settings → Admin**. It is there for whoever `GET /api/session` calls an admin in this visit. What the device remembers does not count, so it is also missing without a connection. Every request below answers `403 admin_only` to anyone else.

| Request                           | Body                 | Success                                                                               |
| --------------------------------- | -------------------- | ------------------------------------------------------------------------------------- |
| `POST /api/invites`               | `{ expiresInDays? }` | `201 { id, expiresAt, link }`. 1 to 30 days, 14 by default, else `400 invalid_expiry` |
| `GET /api/invites`                |                      | `200 { invites: [{ id, status, createdAt, expiresAt, usedBy }] }`                     |
| `DELETE /api/invites/:id`         |                      | `204`, or `409 invite_used`                                                           |
| `GET /api/accounts`               |                      | `200 { accounts: [{ id, displayName, isAdmin, joinedBy, createdAt, lastSeenAt }] }`   |
| `POST /api/accounts/:id/recovery` | `{}`                 | `201 { link, expiresAt }`                                                             |
| `GET /api/sign-up/settings`       |                      | `200 { enabled, accounts, maxAccounts }`                                              |
| `PUT /api/sign-up/settings`       | `{ enabled }`        | The same. `400 invalid_setting` unless it is `true` or `false`                        |

`joinedBy` is `sign_up`, `invite`, or null if that is not known, as for the first account. `enabled` is the switch alone. New sites and sites from before the switch have it on. `accounts` counts everyone, invited people included.

`status` is `open`, `used`, `expired` or `revoked`. `usedBy` is `{ id, displayName }` or null. Links are shown **once**, because only a hash is stored. A recovery link works once and for 24 hours, and a new one replaces the last.

Making an invite or a recovery link and changing the sign-up setting need a [fresh passkey check](#asking-for-a-passkey-again). A recovery link shows up in the `security` list of the account it is for.

The app puts the link at the end of a message, which the admin can change and send on through WhatsApp's own address (`https://wa.me/?text=…`), the system's share sheet or the clipboard. The words are kept on the device for the next invite, in `localStorage`, without the link. The server sends nothing.

No admin endpoint returns training data.

## Notifications

The requests under `/api/push` are described in [NOTIFICATIONS.md](NOTIFICATIONS.md#requests). A device's subscription belongs to its session and goes with it.

## Sync

The server stores one document per account: the app's backup, with the content that `exportData` produces. Send it without indentation, to stay far below the limit. The server checks that it is a JSON object and small enough, and otherwise does not look inside. It returns the same text it was given. The top-level `version`, if it is a whole number, is reported as `formatVersion`.

- A **revision** names one upload, such as `57.4JnzpwNsW09z`. Compare revisions only for equality. They are never reused.
- The uploads of one account form a single line, because each upload names the one before it. The server remembers the names of the last 5000, long after the documents themselves are gone. So it can tell whether what it has now **descends** from what a device has.
- The **store ID** names this copy of the server's data. It changes when the operator restores a backup. The server may then be older than the devices.

### The account header

Every request under `/api/sync` must carry `Formline-Account: <account id>`, with the account the **local data** is linked to. Take it from the device's stored state, never from the latest `GET /api/session`. The cookie belongs to the whole browser, so a tab that was opened by one person would otherwise read or write another's data after they sign in.

If the header is missing or is not the signed-in account, the answer is `409 { error: "account_mismatch", accountId }` with the account that is signed in. Nothing was stored or returned.

Send the header on every other signed-in request too, except `GET /api/session`. It is optional there and checked in the same way. It stops an old tab from, for example, deleting the wrong account.

Every other answer under `/api/sync` to a matching request has the headers `Formline-Account` and `Formline-Store`, also with `204`, `304` and errors. Where there is a body, `200` and `412` repeat them as `accountId` and `storeId`.

### `GET /api/sync`

Send `If-None-Match: "<baseRevision>"` if the device has one. The quotes are part of it.

- `200 { accountId, storeId, revision, updatedAt, deviceLabel, formatVersion, baseStatus, baseReplaced, data }`. `data` is the document as JSON, not a string. `formatVersion` may be null.
- `204`: nothing is stored.
- `304`: the device's base is the latest.

`baseStatus` compares the stored document with the revision in `If-None-Match`:

| `baseStatus` | Meaning                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `ancestor`   | The stored document was made from the device's base, with every step known. Only then may it replace unchanged local data without asking |
| `unknown`    | The server has never seen that revision, or no longer knows it. **The device may be the newer one**, for example after a restore         |
| `none`       | No `If-None-Match` was sent                                                                                                              |

`baseReplaced` is true if, since that revision, someone replaced a version **without carrying on from it**: they kept one side of a conflict, went back to an earlier copy or restored a file. The stored document may then lack something that the device's base has. It is false for `unknown` and `none`.

### `PUT /api/sync`

The body is the document itself. One of these headers is required:

- `If-Match: "<revision>"` with the revision this device last saw.
- `If-None-Match: *` when nothing is stored, as far as the device knows.

With `If-Match`, add `Formline-Replaces: "<the same revision>"` if a person decided that this document takes the place of that one, although it was not made from it. The server then keeps the replaced revision longer, and tells the other devices with `baseReplaced`.

| Status | Body                                                                                   | Meaning                                                                                              |
| ------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 200    | `{ accountId, storeId, revision, updatedAt }`                                          | Stored and on disk                                                                                   |
| 400    | `invalid_precondition`                                                                 | `If-Match: *`, a weak or unquoted tag, both headers, or `Formline-Replaces` with another revision    |
| 409    | `{ error: "account_mismatch", accountId }`                                             | See above                                                                                            |
| 412    | `{ error: "revision_mismatch", accountId, storeId, revision, updatedAt, deviceLabel }` | Another version is stored. **Nothing was changed**. The last three fields are null if nothing is     |
| 413    | `{ error: "body_too_large", maxBytes }`                                                | More than 6 MB, or more than 2 MB once compressed. Then `maxBytes` is just below what was sent       |
| 428    | `precondition_required`                                                                | Neither header                                                                                       |
| 429    | `rate_limited`                                                                         | More than 60 uploads of this account in an hour. Wait for `Retry-After`                              |
| 503    | `busy`                                                                                 | Another transfer of this account has not ended, or the operator is restoring. Wait for `Retry-After` |
| 507    | `storage_full`                                                                         | The server has no room. Reading still works                                                          |

`malformed_json` is also the answer to nesting deeper than 1000 levels.

### Taking turns

Each account has **one upload and one download at a time**. Whoever has to wait for another device of the same account longer than five seconds gets `503 busy`. Accounts never wait for each other's connections, because a slow transfer takes next to no memory, however many there are:

- **An upload** goes into a temporary file while it arrives (`spool` in `server/http.ts`). Only once all of it is there does it take one of two places, one per address, to be read back, checked and stored. That takes the server a moment and does not depend on the sender, so everyone's turn comes.
- **A download** is read from the database in pieces of 128 kB, each when the one before is on its way.
- **Being slow is allowed.** A transfer has two minutes, and there is no minimum speed, because a phone in a basement is as slow as someone who stalls on purpose. Nobody is ever cut off to make room for someone else.

A request that is refused before all of it was sent, for example with a `413`, is answered at once. Its connection is closed five seconds later unless the rest has come by then, and no more than 8 MB of it is read meanwhile.

**How much can be fetched:** 300 MB an hour for one account and 600 MB for one address, counted as sent, then `429 rate_limited`. That is 54 times the heaviest log after five years. A `304` counts as 1 kB. The files of the app have a limit of their own, 200 MB an hour for one address, which is about 75 first visits with the copy for offline use. Then they too answer `429` with `{ "error": "rate_limited" }` and `Retry-After`. An installed app does not notice, as it opens from its own copy. `/healthz` has no limit.

### `GET /api/sync/revisions` and `GET /api/sync/revisions/:revision`

The first returns `200 { accountId, storeId, revisions: [{ revision, updatedAt, deviceLabel, formatVersion, bytes, current }] }`, newest first. The second returns one in the same shape as `GET /api/sync`, without `baseStatus`, or `404`.

The server keeps the latest 20, the first and last of each hour for 24 hours, and the last of each UTC day for 30 days. Revisions that were replaced with `Formline-Replaces` stay for 30 days after that, however busy the account is. There can be 20 of those, and then the oldest gives way. If everything together takes more than 11 MB compressed, the server gives up the least useful ones first, but always keeps the latest 5, and next to those as many of the replaced ones as fit. To go back, fetch the old document and `PUT` it with the **current** revision. That makes it a new revision, so going back can itself be undone.

### How large a log gets

Measured with plans from the app's own generator, with every workout logged through its own code: 5 workouts a week, with varied reps, effort and feedback.

| Log                                                          | 1 year        | 2 years        | 5 years        |
| ------------------------------------------------------------ | ------------- | -------------- | -------------- |
| Typical: 60 minutes, 19 sets a workout                       | 0.8 MB, 56 kB | 1.7 MB, 109 kB | 4.1 MB, 259 kB |
| Heavy: 90 minutes at high volume, 30 sets                    | 1.1 MB, 77 kB | 2.2 MB, 149 kB | 5.5 MB, 354 kB |
| Extreme: 120 minutes, 40 sets, a reason for ending every set | 1.5 MB, 93 kB | 3.0 MB, 180 kB | 7.6 MB, 411 kB |

The first number is the document as it is sent, the second is what the server stores of it. The ceilings follow from that:

| Ceiling                              | Value | Where                                    |
| ------------------------------------ | ----- | ---------------------------------------- |
| A document, as sent                  | 6 MB  | `MAX_SYNC_BYTES`                         |
| A document, compressed               | 2 MB  | `MAX_DOCUMENT_BYTES` in `server/sync.ts` |
| All kept revisions of one account    | 11 MB | `MAX_ACCOUNT_BYTES` in `server/sync.ts`  |
| All of one account, with its lineage | 12 MB | 50 accounts then take 600 MB of 1 GB     |

- **A real log can outgrow the first one:** after about 7 years of typical training at 5 workouts a week, 5½ of heavy and 4 of extreme training. Backing up then stops, the app says so, and the log on the device is not affected. The limit is the memory of the 256 MB machine, not the volume. Raising it needs a larger machine, or devices that compress what they send.
- **A real log does not reach the others**, but the third decides how far back earlier copies go. 11 MB hold about 30 copies of a heavy five-year log, and every copy the rules above ask for during the first year or two. The latest 5 and the 20 replaced ones always fit.

## What the device does

This section is the specification of the browser side. Following it exactly must never lose a logged workout, whatever fails and in whatever order.

### Persisted state

One record per browser, in the same IndexedDB database as the training data:

| Field           | Meaning                                                                                                                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accountId`     | The account the local data is linked to, or null if it never was                                                                                                                                     |
| `unclaimed`     | The data was here before anyone signed in, and nobody has said yet that it belongs in this account. Nothing is uploaded until then                                                                   |
| `before`        | The `saveId` that was here at the sign-in, until someone decides about it. While the log still has it, the log keeps the owner it had, which is the device. Any save under the account ends that     |
| `storeId`       | The store that `baseRevision` came from, or null                                                                                                                                                     |
| `baseRevision`  | The revision the local data was made from, or null                                                                                                                                                   |
| `baseUpdatedAt` | Its `updatedAt`, or null                                                                                                                                                                             |
| `dirty`         | Whether local data differs from that revision                                                                                                                                                        |
| `sent`          | Optional. The document of the last upload that got no answer. Recognizes it if it did arrive, and so avoids needless questions on a poor connection                                                  |
| `replacing`     | The revision a person decided to replace, or null. An upload over that very revision sends `Formline-Replaces`                                                                                       |
| `paused`        | Null, or why sync waits for the person: `ask`, `claim`, `update_needed` or `too_large`. Survives a restart. Earlier versions also had `account`: the next run then does an [account change](#events) |
| `endedByServer` | The session ended and nobody here asked for it. Set with the `401`, cleared by signing in                                                                                                            |

`dirty` must change in **the same transaction** as the training data. The simplest way that cannot be forgotten is to derive it: `storage.ts` gives every save a new `saveId`, so store the `saveId` that matches the base as `cleanSaveId`, and define `dirty` as "the stored `saveId` is another one". Below, _clear `dirty`_ then means "set `cleanSaveId` to the `saveId` that was uploaded or written".

A device whose data was never synced has `accountId: null` and `dirty: true`, unless it only holds a plan straight from Setup, without a workout. That is not uploaded before it is used, and nobody is asked whose it is. But it is not nothing: whatever plan a device holds, another log only takes its place after a question. Nothing in a plan proves that nobody changed it. A plan that came from an account is data, also without a workout. [Whose log it is](#whose-log-it-is) has every case.

### The welcome screen

On a site with accounts, a device where nobody is signed in shows a welcome screen instead of the app. It has no way around it. Creating an account comes first, signing in second. It must never keep someone from training in a gym, so it only appears when all of this holds:

1. It is known that this site has accounts, and nobody is signed in here.
2. `endedByServer` is not set. A session that the server ended leaves the app open, with a notice that offers to sign in.
3. The device holds no log, **or** the server answered during this visit with a `signUp` that is not null. So a device with a log opens as before while the server cannot be reached.
4. The device holds no log, **or** a new person could get an account here. If `signUp` is `closed` or `full`, or the browser has no passkeys, a device with a log opens, with a notice on every launch that says why nothing is backed up and what helps: an invite link, or Safari or Chrome.
5. No workout is in progress, no plan editor was already open, and the person is not at the summary of a workout they have. It waits for that. An address typed by hand is not enough: `#/edit` leads to the welcome screen unless the editor was on screen before.

**A log that belongs to an account is the exception.** With an `accountId` stored and nobody signed in, points 3 to 5 do not apply: the screen shows at once, also without a connection, whatever the address and in the middle of a workout. The same goes for the rest of a visit in which someone signed out. Only signing in opens the log. The screen offers no download and does not say whose log it is, because whoever holds the device may be someone else. What was typed but not logged, in a workout or in Setup, is cleared.

The answer does not last, so a device where nobody is signed in asks again whenever it comes online or back to the front. A sign-up or sign-in that gets no answer counts as one that says the server is gone. The screen comes and goes with that.

If the sync record cannot be read, the device does not know whether someone is signed in. It then never shows the screen, and does not ask.

A device without a log does not show Setup before the first answer, because Setup would make way for the welcome screen a moment later. After ten seconds it says that Formline didn’t answer, with **Try again** and **Open Formline**. Without a connection it says that at once. A device with a log never waits longer than three seconds.

Signing out leads to the sign-in screen at once, and so does every launch while a log here waits for its account. Deleting the account leads to the welcome screen, which says that the account is deleted. The log stays on the device for when the same account signs in. After deleting the account nobody can, so the app downloads a backup right before. If the log was never in an account, the welcome screen offers to download it, and each [safety copy](#safety-copies), because Settings is out of reach there.

After creating an account the usual questions follow: [whose training this is](#first-sign-in-with-existing-local-data). [Another account's log](#events) is put away without a question.

A failed sign-in points to creating an account, because a phone without a passkey for the site offers a QR code for "another device", which reads like the way in. It also says that the admin can send a recovery link. `#/create` and `#/signin` lead straight to the two screens. **Not now** and signing in return to the screen that led there.

Whoever goes from an invite or a recovery link to signing in finds a button back to it. The code is only held in memory for that, so Back never leads to one.

### From an invite to the Home Screen

1. `#/join/<code>` says who sent the invite and asks for a name and a passkey. A code that does not work says so at once. For someone who is signed in already, such as after a second tap in the chat, it leads into the app.
2. Inside another app's own browser, as far as its name gives that away, the screen first offers to copy the link for Safari or Chrome. A sheet of Safari or Chrome inside an app cannot be told from the browser itself.
3. On a phone, `#/install` takes the place of the link. Android gets one tap where the browser offers it, and otherwise the way through its menu. Its installed app shares the browser's storage, so the person is signed in there.
4. An iPhone cannot be asked to install anything, so it gets the steps. **An installed iPhone app has storage of its own and opens at the manifest's start address.** The invite therefore has to be used in the browser, and the installed app starts with **Sign in** instead of creating an account, for the passkey that was just made.

An installed app never shows the guide, and neither does a computer.

### Safety copies

Beside the log, the device keeps copies of logs that were replaced. Each has the `accountId` it was made under, and Settings lists only those of the account that the log belongs to. Copies from before they had one count as that account's, and get its ID at the next account change. The [welcome screen](#the-welcome-screen) lists them only if the log was never in an account. Nothing uploads them.

| Copy                                                                                                              | How long it stays                             |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| It may have something the account does not: a person replaced it, or the log that took its place lacks part of it | Until the person removes it, whatever happens |
| It is not known to have been in the account (`uploaded` is not set), such as every copy an older version made     | Until the person removes it, whatever happens |
| The account had this very log: the one before a routine update, or the account’s own that a person replaced       | Until the next copy of this kind is made      |

There is no limit on the number or age of the first two kinds, because a limit would drop the only copy of a workout without anyone knowing. Two identical copies are kept once. If the device has no room for a copy, the whole transaction fails and nothing is replaced.

### Definitions

- **Equal** means the same parsed JSON value: the same keys whatever their order, and the same values. Never compare text, because whitespace and key order can differ.
- **To upload** is: read the document and its `saveId` in one transaction, `PUT` it, and on `200` store `storeId`, `baseRevision`, `baseUpdatedAt` and `accountId` from the answer. In that same transaction clear `dirty` only if the stored `saveId` is still the one that was read. Otherwise it stays set, and another upload follows.
- **To adopt** a fetched document is, in this order:
  1. Check `formatVersion` and validate with `importData`. If that fails, stop as described under [events](#events).
  2. If a workout is active, wait until it is finished, and then start again with a new `GET`.
  3. In **one** read-write transaction: read the current record again. If its `saveId` is not the one the decision was based on, or `dirty` is set now although it was not then, or `accountId` changed, abort and start again. Otherwise set the current data aside as a safety copy, write the new data, set the base fields and clear `dirty`. The copy stays until the person removes it if `baseReplaced` is true, or if the local data has a finished workout that the document lacks.
  4. Tell the other tabs.
- **To ask** is: set `paused`, stop syncing, change nothing, and show both sides with date, device and number of workouts, and how they differ (see [below](#telling-two-logs-apart)). The question before an earlier copy, a kept copy or a file takes the place of a log shows the same. The choices are to keep this device's data, to keep the account's data or, where the app can do it without dropping a logged workout, to combine them. Not answering is fine and keeps everything as it is. Then:
  - keep this device's data: in one transaction set the account's version aside as a safety copy, set the base fields and `replacing` to the version **that was shown**, set `dirty` and clear `paused`. Then run, which uploads with `If-Match` and `Formline-Replaces`. That survives a restart, and the other version stays in `/revisions` [for up to 30 days](#get-apisyncrevisions-and-get-apisyncrevisionsrevision);
  - keep the account's data: adopt the version that was shown. As the person decided it, this may replace `dirty` data, but only the data that was shown to them. The safety copy stays until the person removes it;
  - combine: save the combined data, and in the same transaction set the base fields to the fetched version, set `dirty` and clear `paused`. Then run.

  Every answer names the `saveId` and the revision that were shown. If either is another one now, nothing changes and the person looks again. If something else arrived on the server meanwhile, the run finds it and asks again. What this window already knows is checked on the tap, before the backup is downloaded, so the file is the log that goes (`src/account/seen.ts`). The transaction then checks the rest, such as a change in another window.

- **To restore** a backup file or a kept copy is one transaction too. If the `saveId`, the `accountId` and whether it reaches the account are still what the question showed, it sets the log aside as a safety copy that stays, writes the other one and sets `replacing` to `baseRevision`. If not, nothing changes and the question comes again with the new comparison. An earlier copy works the same way. Say before that it also replaces the account's log. A log that cannot be read has nothing to compare. It is replaced after the question, and its damaged data is kept aside.

#### Telling two logs apart

`src/app/compare.ts` first goes through both logs and names **every** difference, and then puts the few that fit into words.

- **The same** is only said of equal documents. **All its workouts are in the other log too** is only said if each of them is there, equal in every field.
- **What counts:** workouts, their sets with effort and the reason for stopping, exercises and their order, when a workout was begun and finished or that it is still open, days with their name and place, the length of the block and whether it has a deload, the goal, and the place in the block. Differences that have no words, such as feedback, equipment or priorities, are counted.
- **At most** two workouts that both have, two that only one has, or one beside a pair, and two lines about the plan. The rest is a number: “And 3 more differences”.
- Two workouts are only taken for the same one if their ID is. One that only one log has comes with a set to know it by. If two would read the same, the line says more, down to the millisecond a workout was begun. No line stands on both sides.
- Under the comparison both logs can be opened and read, with every day and every set (`src/app/LogContents.tsx`).

### Who syncs

- Only one tab at a time, with `navigator.locks.request("formline-sync", …)`. The lock covers a whole run, from reading the state to storing the result, and the writing of an answer. Give up waiting after 20 seconds for a run, and try again a minute later. After 8 seconds for an answer, say that another window is busy. Never go on without the lock and never steal it, because the window that holds it may only be slow.
- A browser without that API takes turns only within one tab, so two tabs can sync at once. That can cost a request or a needless question, but no data: every write checks in its transaction that `saveId`, `accountId`, `paused` and `baseRevision` are still what it was decided on, and the server refuses an upload that does not name its latest revision.
- Each run starts with `GET /api/session`. Go on only if `account.id` equals the stored `accountId`.
- Announce sign-in, sign-out, an account change and adopted data on a `BroadcastChannel`. A tab that hears one, or that sees another account or a `409 account_mismatch`, stops its run and its timers and reads the stored state again. The account header protects the data even if a message is lost.
- A tab with older data in memory must not save over newer data. `saveState` already refuses that with `conflict`, by comparing `saveId`. Adopting must go through the same check, and give the data a new `saveId`.

### One run

A run is started by every launch, by coming back online or into view, a while after a local save, after a sign-in and when a wait is over. Nothing happens while `paused` is set or without an `accountId`.

1. `GET /api/session`, and handle the answer as listed under [events](#events).
2. `GET /api/sync` with `If-None-Match` if there is a `baseRevision`.
3. Act on the answer. The first line that fits counts:

| Answer | Condition                                                                                                                   | Action                                                                                                   |
| ------ | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `304`  | `dirty`                                                                                                                     | Store the new `storeId` if it changed. Upload with `If-Match: "<baseRevision>"`                          |
| `304`  | not `dirty`                                                                                                                 | Store the new `storeId` if it changed. Done                                                              |
| `204`  | `unclaimed`, and the device has data                                                                                        | `paused: "claim"`. See [below](#first-sign-in-with-existing-local-data)                                  |
| `204`  | The device has data, whatever `baseRevision` and `dirty` say                                                                | Upload with `If-None-Match: *`. The server lost it, or never had it                                      |
| `204`  | The device has no data                                                                                                      | Done                                                                                                     |
| `200`  | The document is newer than this app, or invalid                                                                             | `paused: "update_needed"`                                                                                |
| `200`  | The document equals the local data                                                                                          | Set the base fields from the answer and clear `dirty`, if the `saveId` is unchanged. Done                |
| `200`  | The device has no data of its own, or only what may give way (above)                                                        | Adopt                                                                                                    |
| `200`  | The document equals `sent`, and nothing was adopted since                                                                   | It is this device's own upload. Set the base fields, keep `dirty`, forget `sent`, upload with `If-Match` |
| `200`  | **All** of: not `dirty`, `storeId` is the stored one, `baseStatus` is `ancestor`, `updatedAt` is not before `baseUpdatedAt` | Adopt                                                                                                    |
| `200`  | Anything else                                                                                                               | Both sides may have something the other lacks. Combine without loss, or **ask**                          |

The last line covers two devices that were changed offline, and every way in which the server can have gone back in time. After a restore, `storeId` differs, and for a device that was ahead `baseStatus` is `unknown`. Say so in the question ("The server was restored from an older copy"), and suggest this device if `baseUpdatedAt` is later than `updatedAt`. With the same `storeId`, `unknown` only means that the server no longer remembers a revision that old. Then do not speak of a restore.

### Events

| Event                                 | Action                                                                                                                                                                                                                                             |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Launch, online, visible again         | Run. This is what makes sure that `dirty` data gets out in the end                                                                                                                                                                                 |
| Local save                            | `dirty` is set with it. Run once nothing was saved for 30 seconds, and at least 2 minutes after the last upload. Run right away when a workout is finished                                                                                         |
| Page hidden or closed                 | An upload may be tried, but nothing may depend on it. A browser cancels it, or refuses more than 64 KB with `keepalive`. `dirty` stays set until a `200` was stored                                                                                |
| Sign-in, sign-up, join or recovery    | Compare `account.id` with the stored `accountId`. Equal: run. Stored null, or `unclaimed`: link, set `unclaimed` if there is data, and run, as in [the first example](#first-sign-in-with-existing-local-data). Different: account change          |
| Account change                        | Put the log away and start with nothing, or with the log this account put away here before. See below                                                                                                                                              |
| Sign-out                              | Stop. Keep the local data and all fields, so the same person can carry on later. The app may offer to remove the data from this device, after warning if it is `dirty`. If the data is `unclaimed`, it is nobody's again: `accountId` back to null |
| `storeId` differs from the stored one | Every remembered revision counts as unknown. Go through the table: only `304`, equal data, an upload after a `204` or an answer from the person may move the base. Never adopt without asking. Clear `sent`                                        |
| `200` to an upload                    | See _to upload_. Forget `sent`                                                                                                                                                                                                                     |
| No answer to an upload                | Unknown whether it arrived. Store the document as `sent`, keep `dirty` and the base, and run again later                                                                                                                                           |
| `401 signed_out`                      | Stop, keep everything and set `endedByServer`. Say on every launch that nothing is backed up, until the person signs in. The app stays open: see [the welcome screen](#the-welcome-screen)                                                         |
| `404` from `/api/session`, or no JSON | This server has no accounts. Hide the feature. Keep everything                                                                                                                                                                                     |
| `409 account_mismatch`                | Stop this tab's run and read the stored state again. If `accountId` still differs from the one signed in: account change, unless a workout or an editor is open in some window. Then after that                                                    |
| `412`                                 | Go to step 2 of the run. **Never** repeat the upload with the revision from the `412`                                                                                                                                                              |
| `413`                                 | `paused: "too_large"`. Suggest an export. Try again after the data got smaller                                                                                                                                                                     |
| `400`, `428`                          | A bug in the app. Stop until the next launch. Keep `dirty`                                                                                                                                                                                         |
| `429`, `503`                          | Wait for `Retry-After`, plus a few random seconds. Keep `dirty`                                                                                                                                                                                    |
| Other `5xx`, `507`, no connection     | Wait 1 minute, doubling up to 1 hour. Launch and online start again at once. Keep `dirty`. Never treat it as signed out                                                                                                                            |
| `paused: "update_needed"`             | Keep local data and do not upload over the document. Ask the person to update the app. Clear it when a newer version of the app starts                                                                                                             |

**Account change.** The device holds data of account A, and B signed in. Nobody is asked, B is told nothing about it, and nothing of A's is shown to B, uploaded as B or lost. In one transaction:

1. Move A's log into the copies, marked `away`, with everything needed to go on from there: the base fields, `sent`, `replacing`, `paused` and whether it is `dirty`.
2. If B's log was put away here before, take it out again with its fields. Otherwise the device is empty, and all fields are as for a new device.
3. Set `accountId` to B.

Every window then lets go of A's log, also one with a workout open, and of changes of it that could not be saved. A log that is `away` is listed nowhere, never counts as a safety copy and is never removed. It comes back when A signs in, with what was never backed up. Someone with two accounts moves a log by exporting a backup in one and restoring it in the other.

If the account is gone from the server, for example after an old copy of the database was restored, its log cannot be opened by signing in again. The device still shows it until someone signs in, as `endedByServer` is set. Export a backup **before** signing up again, and restore it afterwards.

### First sign-in with existing local data

The state is `accountId: null`, `baseRevision: null`, `dirty: true`.

The person who signs in may not be the one who trained here, so nothing is uploaded before they were asked. If the account already has a log, the question which one to keep is enough. If it has none, the run stops with `paused: "claim"` and the app says what it would back up, with these answers:

1. **Back it up.** Clear `unclaimed` and `paused`, and run.
2. **Start fresh.** Download the log as a file, set it aside as a safety copy and leave the device empty.
3. **Decide later.** Nothing changes, and nothing is uploaded. Signing out makes the data nobody's again.

#### Whose log it is

Three rules decide every case, and `src/sync/first-sign-in.test.ts` tests each row below with nine kinds of log, from an untouched suggestion to a plan with an open workout:

1. If the device holds a plan and the account's log is not the very same, ask. No plan is taken for one that nobody cares about.
2. What was made or trained while signed in belongs to that account, with whatever it was added to. Only a log that was here before, and that nothing was saved over since, stays the device's.
3. A request that failed decides nothing.

What a sign-in does:

| On the device before                  | Account has no log                          | Account has another log | Account has the very same log |
| ------------------------------------- | ------------------------------------------- | ----------------------- | ----------------------------- |
| Nothing                               | Nothing happens                             | It comes                |                               |
| A plan, saved once, no workouts       | It stays. It goes up with its first workout | Which log?              | Nothing to ask                |
| A plan that was saved again           | Whose training?                             | Which log?              | Nothing to ask                |
| A plan with a workout, or an open one | Whose training?                             | Which log?              | Nothing to ask                |

What the answer does:

| Answer to “Which log?”   | On the device                         | In the account | Kept                                                                                     |
| ------------------------ | ------------------------------------- | -------------- | ---------------------------------------------------------------------------------------- |
| Keep this device's log   | It stays                              | Replaced by it | The account's: here until a newer copy of that kind, and in Earlier copies up to 30 days |
| Use the account's log    | Replaced. Not while a workout is open | As it was      | The device's: as a file, and here until someone removes it. No later update takes it     |
| Decide later, or nothing | As it was                             | As it was      | Nothing goes                                                                             |

Whose the log is after signing out, and so who can open it:

| Before the sign-in | While signed in                                                                  | After signing out                                                                        |
| ------------------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A log              | Nothing was saved: put off, no answer, or no plan needed a question              | The device's, as before. Opens without a passkey. The next person is asked anew          |
| A log              | Every request failed, or the session ended by itself                             | The same                                                                                 |
| A log              | They said it is theirs, kept it, or it was the very same                         | The account's. Opens with its passkey only                                               |
| A log              | A workout, an open workout, an edit or a restored file, question answered or not | The account's, all of it. An open question waits with it, and nothing goes up until then |
| Nothing            | A plan or workouts, also with an open question about another device's log        | The account's, all of it. The question waits with it                                     |

The question before signing out says which of these it is. When someone else signs in, a log that is the account's is [put away](#events) with everything about it, and one that is the device's is asked about again.

A record that an older version wrote has no `before`. If `unclaimed` is set there, the save that is there when this version first reads it counts as the one from before.

```mermaid
sequenceDiagram
  participant D as Device
  participant S as Server
  D->>S: POST /api/sign-in
  S-->>D: 200, account X
  D->>D: accountId = X, unclaimed, saved
  D->>S: GET /api/sync, Formline-Account: X
  alt Nothing stored
    S-->>D: 204
    D->>D: Ask whether to back it up
    D->>S: PUT, If-None-Match: *
    S-->>D: 200, revision A
    D->>D: base = A, not dirty
  else Something stored
    S-->>D: 200, revision A, baseStatus none
    alt Equal, or the device has no data of its own
      D->>D: Adopt, base = A
    else Both have data
      D->>D: Ask the person
      alt Keep the account's data
        D->>D: Local data to the safety copy, adopt A
      else Keep this device's data
        D->>D: The account's log to a safety copy
        D->>S: PUT, If-Match: "A", Formline-Replaces: "A"
        S-->>D: 200, revision B
        Note over S: A can be fetched from /revisions for up to 30 days
      end
    end
  end
```

### Two devices editing offline

```mermaid
sequenceDiagram
  participant P as Phone
  participant S as Server
  participant L as Laptop
  Note over P,L: Both have base A and are not dirty
  P->>P: Logs a workout offline: dirty
  L->>L: Edits the plan offline: dirty
  P->>S: GET, If-None-Match: "A"
  S-->>P: 304
  P->>S: PUT, If-Match: "A"
  S-->>P: 200, revision B
  L->>S: GET, If-None-Match: "A"
  S-->>L: 200, revision B, baseStatus ancestor
  Note over L: ancestor, but dirty: not adopted
  L->>L: Combine without loss, or ask
  L->>S: PUT, If-Match: "B"
  S-->>L: 200, revision C
  P->>S: GET, If-None-Match: "B"
  S-->>P: 200, revision C, baseStatus ancestor
  P->>P: Not dirty: adopts C, after checking again in the transaction
```

If the phone had uploaded between the laptop's `GET` and `PUT`, the laptop would get a `412` and start again with a `GET`.

### Recovering after a server restore

The server had A and then B. Both devices have base B and are not `dirty`. The operator restores a backup from the time of A.

```mermaid
sequenceDiagram
  participant P as Phone
  participant S as Server
  participant L as Laptop
  Note over S: Restored: has A, a new store ID and no sessions
  P->>S: GET /api/session
  S-->>P: 401. The person signs in again: same account
  P->>S: GET /api/sync, If-None-Match: "B"
  S-->>P: 200, revision A, new storeId, baseStatus unknown
  Note over P: Not dirty, but not adopted: B would be lost
  P->>P: Ask, and suggest this device's newer data
  P->>S: PUT, If-Match: "A"
  S-->>P: 200, revision C, with the content of B
  L->>S: Signs in, GET, If-None-Match: "B"
  S-->>L: 200, revision C, baseStatus unknown
  L->>L: Equal to local data: base = C, nothing to ask
```

If the backup is from before the first upload, the answer is `204`. The device uploads with `If-None-Match: *` although it is not `dirty`. If the account itself is younger than the backup, it is gone, and signing in fails. The person signs up again, or joins with a new invite, which is an account change on the device: the device starts empty. They export a backup before that, and restore it afterwards.

### Never do

- Never replace local data because it is not `dirty`. All the conditions in the table have to hold.
- Never replace it outside a transaction that checked `saveId` and `dirty` again.
- Never upload to an account other than the stored `accountId` without asking, not even to an empty one.
- Never upload data from before the first sign-in without asking.
- Never show, upload or remove another account's log or copies, and never offer to.
- Never take the account for the header from the session.
- Never retry a `412` with the revision it names.
- Never clear `dirty` before a `200` is stored, or if something was saved during the upload.
- Never rely on an upload while the page is closing.
- Never upload over a document that this app cannot read.
- Never decide by comparing clocks. `updatedAt` can only add a reason to ask.
- Never delete a safety copy that may have something the account lacks. Only the person does that.
- Never compare the server's times with the device's clock.
- Never treat a missing or failed answer as signed out, or as an empty account.

## Threat model

What this is meant to withstand:

| Threat                                     | Defence                                                                                                                                                                                                                                               |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Losing data through sync                   | Preconditions on every write, old revisions, one transaction per write that reaches the disk before the answer                                                                                                                                        |
| Losing newer data after a restore          | The server knows each account's line of revisions and says when a device is not on it. The store ID changes with every restore                                                                                                                        |
| Mixing up two people's data in one browser | Every sync request names its account, and nothing is stored or returned if another one is signed in. A log only opens for the account it belongs to, and is put away for anyone else. Data from before the first sign-in is only uploaded after a yes |
| A stolen session cookie                    | Good for reading and syncing until it is signed out, but not for changing passkeys, deleting, inviting or recovering, which need a passkey. The owner sees such changes under `security`                                                              |
| Access coming back with a restored backup  | A restore ends all sessions, recovery links and open invites, and lists which deletions to repeat                                                                                                                                                     |
| A lost database file                       | The server does not start an empty one in its place, and the bootstrap token never works twice                                                                                                                                                        |
| Losing data through a bad deploy           | No start without the volume, or on a newer schema. The workflow checks for the volume first                                                                                                                                                           |
| Phishing and stolen passwords              | There are no passwords. A passkey only answers for this host name, and origin and RP ID are checked                                                                                                                                                   |
| A replayed or swapped passkey response     | Challenges work once, for five minutes, for one ceremony, and for the invite, link or session that asked                                                                                                                                              |
| Another website acting as the person       | Exact `Origin`, a JSON content type, no CORS, `SameSite=Lax`                                                                                                                                                                                          |
| Script injection stealing the session      | `HttpOnly` cookie and a strict Content-Security-Policy                                                                                                                                                                                                |
| A stolen copy of the database              | Session tokens and codes are stored as SHA-256 hashes, and passkeys as public keys. **Training data is readable**                                                                                                                                     |
| Guessing codes                             | 160 random bits. Ten wrong codes lock an address out for 15 minutes                                                                                                                                                                                   |
| Strangers signing up                       | A cap on accounts, 10 a day in all, and a switch. They are never admins, see nobody else, and cannot sign up before there is an admin                                                                                                                 |
| Finding out who has an account             | Signing in asks for no name, and failures look alike. Signing up does say that a name is taken, at most 20 times an hour from one address                                                                                                             |
| One person reaching another's data         | Every query is limited to the session's account. Tests try with other people's IDs                                                                                                                                                                    |
| An admin reading training data in the app  | No endpoint returns it. The operator of the server still can                                                                                                                                                                                          |
| Large or slow requests                     | Strangers can send 16 KB, after the rate limit. One upload and one download per account, which wait on the disk and not in memory. Documents are checked without building them in memory. 200 connections, with time limits                           |
| Filling the disk without uploads           | 50 sessions, 20 passkeys and 500 entries about passkeys per account. [DEPLOY.md](DEPLOY.md#what-bounds-the-volume) has the sum                                                                                                                        |
| Faulty or hostile uploads                  | 60 an hour and 12 MB per account, old copies from each hour and day, replaced ones for up to 30 days, and a reserve of free space                                                                                                                     |
| Secrets in logs                            | Only method, path, status and time are logged. Codes travel in bodies and after `#`, never in paths                                                                                                                                                   |
| A flaw in the server process               | It runs without root and cannot change its own code                                                                                                                                                                                                   |

A cloned security key is noticed by its counter. Synced passkeys are copies by design and mostly report 0, so their counter is recorded but never locks anyone out.

Not covered:

- **The operator.** Data is not end-to-end encrypted. Whoever controls the Fly account can read it, and anyone with a recovery link can enter an account. The person sees that a link was made and used, but only afterwards and only in the app.
- **Other people on a shared device who look into the browser itself.** The app shows nobody else's log, but logs that were put away stay in its storage, readable with developer tools. A session that the server ended leaves the log open until someone signs in or out.
- **An unlocked device, or malware on it.** Someone who can also pass the device's own check can do everything its owner can.
- **A flood of requests from many addresses.** Each address can still fetch 200 MB of files an hour. Limits are kept in memory per machine and start again when it restarts.
- **Strangers who use up the places.** 50 full accounts fit on the volume, so they cannot stop uploads for everyone. But they can take all 50 places within five days, or a day's 10 sign-ups every day. Invites still work, also past the cap. [DEPLOY.md](DEPLOY.md#when-strangers-sign-up) says what to do.
- **Faulty apps.** One can push out copies from within the last hour, but not older ones while there is room for them.
- **Someone who takes a name that looks like another person's.** Equal names are refused, look-alike letters are not. The list of people shows who signed up without an invite, when, and when they were last seen.
- **Uploads on their way.** They are in a file on the machine's own disk, not on the volume. It has no name and goes when it is closed, but what it held is not overwritten there.
- **Deleted data in copies.** Deleting overwrites it in the database and its write-ahead log at once, or within ten minutes if the file is in use. Volume snapshots, backups and the file a restore sets aside still have it.
- **Being always available.** There is one machine and one volume.

## Adding email later

`accounts.email` (unique, optional) and `accounts.email_verified_at` exist and are unused. Sign-in codes need a new table, two endpoints next to `/api/sign-in`, and `startSession` for the rest.
