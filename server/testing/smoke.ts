/**
 * Drives a running production server the way browsers would, passkeys
 * included. Used on the container image, in CI and by hand:
 *
 *   node server/testing/smoke.ts <server URL> <APP_ORIGIN> <BOOTSTRAP_TOKEN>
 *
 * The server must have an empty database, and is left with three accounts. Never point it at the live site.
 */
import assert from "node:assert/strict";
import { codeIn, Device } from "./device.ts";

const [url, origin, token] = process.argv.slice(2);
assert(url && origin && token, "Give the server URL, APP_ORIGIN and token.");
const fly = { "Fly-Client-IP": "203.0.113.7" };

const owner = new Device(url, origin);
owner.headers = fly;
assert.equal((await owner.get("/api/session")).status, 401);
const joined = await owner.join(token, "Owner");
assert.equal(joined.status, 201, joined.text);
assert.equal(joined.body.account.isAdmin, true);
assert.match(owner.cookie, /^__Host-formline_session=/);

const stranger = new Device(url, origin);
stranger.headers = fly;
assert.equal((await stranger.join(token, "Second")).status, 404);

const guest = new Device(url, origin);
guest.headers = fly;
assert.equal((await guest.get("/healthz")).body.signUp, "open");
const signedUp = await guest.signUp("Guest");
assert.equal(signedUp.status, 201, signedUp.text);
assert.equal(signedUp.body.account.isAdmin, false);
assert.equal((await guest.get("/api/sign-up/settings")).status, 403);

const document = { format: "formline-backup", version: 1, state: { n: 1 } };
const first = await owner.put(document, null);
assert.equal(first.status, 200, first.text);

const invite = await owner.send("POST", "/api/invites", {});
assert.equal(invite.status, 201, invite.text);
const friend = new Device(url, origin);
friend.headers = fly;
assert.equal(
  (await friend.join(codeIn(invite.body.link), "Friend")).status,
  201,
);
assert.equal((await friend.get("/api/accounts")).status, 403);
assert.equal((await friend.get("/api/sync")).status, 204);

assert.equal((await owner.send("DELETE", "/api/session")).status, 204);
assert.equal((await owner.get("/api/sync")).status, 401);
const back = await owner.signIn();
assert.equal(back.status, 200, back.text);
const synced = await owner.get("/api/sync");
assert.deepEqual(synced.body.data, document);
assert.equal(synced.body.revision, first.body.revision);
assert.equal((await owner.put(document, null)).status, 412);

console.log(
  "Joined, signed up, synced, invited, signed out and signed in again.",
);
