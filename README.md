# Formline

Formline is a personal, local-first hypertrophy workout app. Build an editable plan, train offline and see how your logs affect your next session. It uses kilograms and stores data in this browser on this device. It needs no external training service. Run from static files, it has no accounts at all. Served by its own server, it asks for an account, which adds a backup and sync between your devices.

## Run the app

On this Mac, double-click **Open Formline.command** to start the local app and open it in the browser. Keep the terminal open while training. Press Control-C there to stop the server. The launcher reuses the existing build, so run `npm run build` after source changes.

For manual setup use Node.js 24 and npm. In the project directory run these commands.

```sh
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Open [Formline on this computer](http://127.0.0.1:4173/). Keep the same browser profile and address for subsequent visits. A different port, hostname or device gets separate storage. If the command reports a port conflict, check what is already running before changing the port.

For development, `npm run dev` provides live reload. Production builds enable the offline worker. Opening the HTML file directly from disk bypasses the server and does not install the app.

For a phone test on a trusted Wi-Fi network, preview the built app with `npm run preview -- --host 0.0.0.0 --port 4174 --strictPort` and open the Mac’s network URL on the phone. This exposes the static build to that network. A plain HTTP network address is for online testing only. Offline installation needs HTTPS or localhost.

## First session

1. Pick balanced growth, specialization or maintenance. Edit the muscle priorities and optionally enter recent weekly set counts.
2. Pick a workout style and set your time budget. **Specialize** starts with **Focused**. Choose **Flexible** to mix muscle groups more freely. Turn on **Choose weekdays** for different limits on different days. Choose experience, equipment and exclusions. Review **Benches, racks and stations**. Machines plus cables start with an editable full-gym assumption.
3. Open **Plan notes** to review the proposed split. If a priority gets no direct sets, change your inputs or explicitly accept that gap. Tap a day to change exercises, sets, order or weight increments. Accept the plan when it fits.
4. Open Today and start the next workout. Enter your actual weight and reps. RIR means how many more reps you think you could have done. Use Not sure when uncertain. For bodyweight movements, enter only the added weight.
5. For single-sided exercises choose Both sides, Unequal or One side only. A completed pair counts as one set. The lower rep count guides progression.
6. Log sets, correct mistakes by tapping completed rows, and finish the session. An interrupted workout can resume. The current tab can also retain unlogged inputs during a reload when session storage is available. Only logged sets are included in the workout and backup. Finishing early marks unfinished sets as skipped.
7. Check History for past results and Plan for the schedule. Accept or decline set changes. A training week advances when you finish the planned sessions, regardless of the calendar.

## Build your own split

Choose **Build my own** during setup or under **Plan → New plan**. Start with two to six blank days, use a template for day names and order, or choose **Copy current plan** to edit an independent copy of your workouts and training settings.

Tap lifts in workout order and switch days with the numbers at the bottom. Search by name or describe a movement, such as “face the pad and open my arms”. A name the library doesn’t recognize can stay in the draft until you replace it or remove it. **Copy day** fills an empty day with its own copy. Open **See day** to adjust sets or compare workout times before moving a lift.

Open **Week** to review time, direct sets and training settings. Tap a muscle, then **Find room** to see how an extra lift or more sets would fit. Pick a day and a time limit. Choose **Every day** to check that limit across the week. These comparisons leave your settings alone. Review which lifts would move or lose sets before applying an option. **Undo** takes back the whole change.

**Save plan** puts the first day on Today. Replacing a block requires confirmation and keeps History. Until then the draft lives only in this browser profile on this device. Return through **Build my own** to resume it. Backups and account sync omit drafts. If a draft fails to save, keep the tab open and retry before leaving.

## Training with V4

For specialization, tap the muscles to focus on, then use **Adjust all muscles** to fine-tune priorities. Review the week before accepting it. During training, tap a number to type, or use the buttons below it. The highlighted row is a draft until you tap **Log set**. The check indicates a saved set, and dashed rows are still ahead.

If equipment is busy or your gym doesn’t have it, swap the exercise. Use the swap button beside it in **Plan**, open its row in Today, or choose **Set options → Swap exercise** during a workout. The sheet lists what trains the same muscle and fits your equipment, closest matches first.

- **Just today** changes the open workout only. Choosing one clears this exercise’s unlogged inputs. You can restore the planned exercise from the same sheet before you log a set. History keeps the exercise performed and the next week still uses your plan.
- **From now on** changes every workout with that exercise and carries your block on. **My gym doesn’t have…** also keeps it out of new plans and swaps. Undo it from the message, or later under **Plan → Exercises you avoid**.

## Install and protect your data

For phone use, serve the **contents of dist** together from one stable HTTPS location. The local release archive `releases/formline-web.zip` contains these files with index.html at its root. Keep the files unchanged so that offline integrity checks pass. The local preview above only serves this computer. Open the app online once, use the browser's install or Add to Home Screen action, then open the installed app online to finish caching. Check Settings for “Offline mode is active” and test an offline reload before heading to the gym. Settings contains platform-specific instructions. Updates download by themselves. The app looks for one when it opens, when it comes back into view or online (at most every 3 minutes) and every 15 minutes while it stays on screen. It opens a new version by itself when you come back to it or leave it untouched for a minute, but only on Today, History, Plan and their detail screens, with nothing open, unsaved or syncing. Anywhere else, or while you are using the app, it shows “An update is ready.” with **Update now** and **Later**. A logged set and a workout in progress survive the update. While Formline is open in a second window or tab, both keep their version until one is closed.

Use **Settings → Export backup** regularly and before clearing browser data, changing site address or switching devices. Save the JSON somewhere private. It contains your workout history in plain text. Use **Restore a backup** during setup or **Settings → Restore backup** to load a file. Restoring replaces local data after confirmation. Keep the old backup in case you need it. Installed apps can have separate storage from the browser. Without an account there is no cloud sync.

If storage temporarily fails to open, try again. If the log is damaged, use **Download damaged data** before replacing it. This private file is for manual recovery, not a backup you can restore. Settings keeps the most recent damaged copy available after recovery. If another window has saved a newer log, export any unsaved changes before reloading.

## Accounts and sync

Accounts only exist when the site is served by Formline's own server, and there everyone needs one. A static copy, such as the local preview or the release archive, never mentions them. Nothing about a workout waits for the network. While the server cannot be reached, a device that holds training opens as usual.

- **Creating an account** is the first screen on a new device. Choose a name and create a passkey. There is no password and no email. If new accounts are closed or the site is full, you need an invite link from the admin. If you lose every passkey, the admin can make you a recovery link.
- **Another device:** choose **I already have an account** on the first screen. Your training arrives if your passkey provider syncs passkeys, or if you use a phone or security key that has one.
- **Backing up** happens by itself, shortly after you save and right after a workout. Settings says when it last did.
- **One log, never merged.** If two devices changed before they could sync, or another person signs in, Formline asks which log to keep. Before it replaces the log on a device at your request, it downloads a backup and also keeps a copy on the device, under **Settings → Kept on this device**. If you keep the device's log instead, the account's one is kept there too. Earlier copies in your account are under **Settings → Manage account**. Training from before you had an account is only backed up after you say so.
- **Signing out or deleting the account** leaves the training on the device. Only signing in to the same account opens it again, also without a connection. Someone else who signs in starts with nothing, and your log waits for you. Deleting the account downloads a backup first, as the log cannot be opened here afterwards.

The admin creates invites and recovery links under **Settings → Invites and people**, and decides there whether anyone can create an account. The first admin joins with the bootstrap link described in [Deploying Formline](docs/DEPLOY.md). The person who runs the server can read what is backed up. The code is in `src/sync` (rules and storage) and `src/account` (requests and screens).

## Notifications

With an account, **Settings → Notifications** has two switches, both off at first. **Rest timer** tells you when rest is over and which set is next, if Formline isn’t on screen. **Workout reminder** names the next workout and its length around an hour you choose. It comes on your weekdays if the plan has them, otherwise a set number of days after your last workout, and it stops after three until you open the app again. On iPhone and iPad they only work in the installed app, from iOS 16.4. The server has to be [set up for them](docs/DEPLOY.md#notifications). [How they work](docs/NOTIFICATIONS.md) covers what happens late or offline.

## Hosting

`npm start` serves the built app from `dist` with the production server in `server/`, on port 8080. It is a small Node server that adds caching, compression and security headers, and offers accounts and sync ([the contract](docs/ACCOUNTS.md)). It has its own packages, which `npm ci --prefix server` installs. The same server runs on Fly.io, and pushes to `main` on GitHub deploy it once the checks pass. See [Deploying Formline](docs/DEPLOY.md) for setup, rollback and logs.

## Training logic

**Focused weeks.** For a new specialization plan, choose **Specialize → choose priorities → Plan your time → Focused**. The planner builds around push, pull and legs when the available days and equipment support them. It distributes extra work across the week. A single day can have complementary presses and a fly. It allows at most one lateral raise, elbow curl and calf raise each per generated day. Above the lean volume level a day can have a second one, but only when six sets on every suitable day cannot hold the week. Arms and shoulders stay off leg days unless no other day has room, and the plan says so when that happens. An accessories day may have only isolation work. The [research notes](research/programming-v3/02-rp-macrofactor.md) explain the evidence and the choices behind these rules.

Use **Plan notes** for constraints and reasons before accepting. In **Plan**, expand **Why this split?** to review notes and tap each workout to view its exercises. During a workout, tap the target for the reasons and previous sets. Discomfort guidance stays visible.

**Volume levels.** A new plan starts at one of three volume levels: lean, standard or high. Without a choice, beginners start lean and everyone else standard. High is always your choice. A higher level never gives a muscle fewer sets than a lower one. Recent weekly sets you enter for a muscle still win over the level. Extra sets stop at 8, 10 or 12 a day per muscle, and at the top of the weekly range for that muscle, which is higher for a focus. When a week is short, the notes say whether time, days or exercises are the reason. These are editable starting assumptions, not limits your body sets. Plans saved before volume levels keep their old numbers. The [volume notes](research/volume/01-volume-levels.md) list every number and its source.

**Flexible weeks.** The [V2 planner](research/programming-v2/10-design-decisions.md) compares several weekly layouts for the requested direct sets, equipment, available minutes and spacing. With weekdays it checks adjacent days including Sunday to Monday. Without weekdays the order is a queue and recovery spacing is unknown. A day with a compound lift opens with one. For example, a back day puts a pulldown before curls even when biceps are the priority. **Plan → Also trained** shows which other lifts involved a muscle. Those sets do not inflate its direct total.

**Existing plans keep their order.** To update one day, open **Plan → Edit plan and goals**, choose the day and tap **Use suggested order** if shown. Review and save. For a fresh split, **Plan → New plan** starts a new block on acceptance and keeps workout history. With history, **Choose myself** starts load suggestions from the new plan's logs. **Use past lifts** also considers earlier comparable lifts. Previously reported discomfort can still limit a target in either mode. Finish any active workout first. Export a backup before replacing a plan.

Progression considers comparable sessions, effort and recovery. The log stores exercises in the planned sequence, so the app uses that order and the sets actually logged to estimate earlier work. Reordering curls and pulldowns can restart their comparison without erasing either lift’s history. After two comparable successes the app can suggest another rep, then the smallest available weight step when you reach the top of the range. You can always change the target. A discomfort report interrupts progression across all days that use that exercise. Extra sets require confirmation. A cut disables extra-set offers by default. A lighter week can be moved or skipped. Starting volumes and session durations are estimates.

The [methodology](research/hypertrophy/training-methodology-v1.md) and [implementation decisions](.specs/mvp/decisions.md) explain the choices. Formline is independently developed and inspired by published RP Hypertrophy principles. It has no affiliation with RP. The earlier Mezo functions in `src/engine` and the [design prototype](design/round-4/neon.html) are references. The app uses `src/planner.ts`, `src/progression.ts` and `src/session.ts` for its decisions.

## Checks

```sh
npm run check
npm test
npm run build
npm run test:pwa
npx playwright test
node research/programming-v2/check-plans.mjs
node research/programming-v2/check-plans.mjs --scheduled
node research/programming-v2/check-plans.mjs --matrix
node research/programming-v3/check.mjs
node research/volume/check.mjs
```

The test suite includes multi-block simulations and IndexedDB tests. `src/sync/fuzz.test.ts` plays random edits, failures, restores and account changes on several devices, and `src/sync/model.test.ts` does the same with whole windows that run at once. The passkey flows in `tests/accounts.spec.ts` need Chrome. It also covers the production server, which `npm run test:server` checks alone. The PWA check uses controlled release fixtures in installed Chrome for offline startup and upgrades. The Playwright tests exercise the actual production app using installed Chrome and, when available, WebKit. Set WEBKIT_EXECUTABLE to the local WebKit launcher if it lives outside Playwright's default path.

To exercise offline upgrades, extract the previous release archives to separate temporary directories. Set `FORMLINE_V1_BUILD`, `FORMLINE_V2_BUILD` and `FORMLINE_V3_BUILD` to the corresponding directories containing index.html when running Playwright. Each extra test loads two synthetic completed sessions and a workout in progress, upgrades the app, stops the server and compares the full exported state.

Third-party license notices are included in [the web build](public/third-party-notices.txt).

See the [roadmap](ROADMAP.md), [spec](.specs/mvp/spec.md), [build contract](.specs/mvp/build.md) and [validation record](.specs/mvp/validation.md).
