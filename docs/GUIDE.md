# Using Formline

How to plan, train and look after your data. Weights are in kilograms. To run your own copy, see the [README](../README.md#run-it-locally) and [Deploying Formline](DEPLOY.md).

[First session](#first-session) · [Build your own split](#build-your-own-split) · [Training](#training) · [Install and protect your data](#install-and-protect-your-data) · [Accounts and sync](#accounts-and-sync) · [Notifications](#notifications) · [How plans and targets are made](#how-plans-and-targets-are-made)

## First session

Formline first asks how you want to start. **Suggest a plan** leads through the four steps below. **Build my own split** is described in the [next section](#build-your-own-split).

1. Pick balanced growth, specialization or maintenance. Edit the muscle priorities and optionally enter recent weekly set counts.
2. Pick a workout style and set your time budget. **Specialize** starts with **Focused**. Choose **Flexible** to mix muscle groups more freely. Turn on **Choose weekdays** for different limits on different days. Choose experience, equipment and exclusions. Review **Benches, racks and stations**. Machines plus cables start with an editable full-gym assumption.
3. Open **Plan notes** to review the proposed split. If a priority gets no direct sets, change your inputs or explicitly accept that gap. Tap a day to change exercises, sets, order or weight increments. Accept the plan when it fits.
4. Open Today and start the next workout. Enter your actual weight and reps. RIR means how many more reps you think you could have done. Use Not sure when uncertain. For bodyweight movements, enter only the added weight.
5. For single-sided exercises choose Both sides, Unequal or One side only. A completed pair counts as one set. The lower rep count guides progression.
6. Log sets, correct mistakes by tapping completed rows, and finish the session. An interrupted workout can resume. The current tab can also retain unlogged inputs during a reload when session storage is available. Only logged sets are included in the workout and backup. Finishing early marks unfinished sets as skipped.
7. Check History for past results and Plan for the schedule. Accept or decline set changes. A training week advances when you finish the planned sessions, regardless of the calendar.

## Build your own split

Choose **Build my own split** on the first screen, or after **Plan → New plan**, which asks the same question. Start with two to six blank days, use a template for day names and order, or choose **Copy current plan** to edit an independent copy of your workouts and training settings.

Tap lifts in workout order and switch days with the numbers at the bottom. Search by name or describe a movement, such as “face the pad and open my arms”. A name the library doesn’t recognize can stay in the draft until you replace it or remove it. **Copy from…** fills an empty day with its own copy of another. Tap **Review day** to adjust sets or compare workout times before moving a lift. When a day is right, **Finish and go to** leads to the next one that is not finished. A finished day opens again when you change its lifts.

Open **View week** to see time, direct sets and training settings.

**Review my week** compares your week with Formline’s rules when you ask for it. It names one finding at a time with the reason, how sure the evidence is, and, where there is one, a change you can apply with one tap. **Keep it as it is** puts a finding away and **Undo** takes a change back. Nothing changes unless you tap it.

Tap a muscle, then **Find room** to see how an extra lift or more sets would fit. Pick a day and a time limit. Choose **Every day** to check that limit across the week. These comparisons leave your settings alone. Review which lifts would move or lose sets before applying an option. **Undo** takes back the whole change.

**Save plan** puts the first day on Today. Replacing a block requires confirmation and keeps History. Until then the draft lives only in this browser profile on this device. The first screen, **Plan** and **Plan → New plan** say that it waits and resume it. **Delete draft**, beside it there and at the end of the week, removes it for good. Backups and account sync omit drafts. If a draft fails to save, keep the tab open and retry before leaving.

## Training

For specialization, tap the muscles to focus on, then use **Adjust all muscles** to fine-tune priorities. Review the week before saving it. During training, tap a number to type, or use the buttons below it. The highlighted row is a draft until you tap **Log set**. The check indicates a saved set, and the rows below it are still ahead.

If equipment is busy or your gym doesn’t have it, swap the exercise. Use the swap button beside it in **Plan**, open its row in Today, or choose **Set options → Swap exercise** during a workout. The sheet lists what trains the same muscle and fits your equipment, closest matches first.

- **This workout** changes only the workout that is open, or starts the next one with the swap when you choose it on Today. What you typed for the old exercise stays with it and comes back with **Undo** or when you swap back. It is never carried over to another exercise. You can restore the planned exercise from the same sheet before you log a set. History keeps the exercise performed and the next week still uses your plan.
- **Every workout** changes each workout of your plan with that exercise from now on and carries your block on. During a workout it changes the open one as well, and the sheet says so. The switch **Avoid … in future plans**, off at first, also keeps the old exercise out of new plans and swaps. Undo the swap from the message, or allow the exercise again later under **Plan → Exercises you avoid**.

### Leaving, ending and correcting a workout

A workout stays open until you finish or discard it. While it is open, a bar above the tabs of History, Plan and Settings says so and leads back to it. Back in the workout returns to the screen you came from. One that was left open for more than four hours waits on Today when you open the app, with **Resume workout** and **Discard workout**.

**Finish** with sets left asks first: keep training, save it for later, or finish and skip what is left. With nothing logged it offers to discard the workout, so it stays next, or to skip it and move on.

A workout belongs to the day you started it, in History as well as in your week. One that you finish on another day says when. Weekdays in a plan are a suggestion: a planned workout waits for you, and you can do it on any day.

To correct a past workout, open it in History and tap **Edit**. Each set can be changed or marked as skipped, and **Delete workout** removes the whole of it. Targets and trends are worked out again from what is left. A deleted workout of this week returns to the queue, and the question says after which one. A workout that is open keeps its targets.

## Install and protect your data

Open the app online once, use the browser's install or Add to Home Screen action, then open the installed app online to finish caching. Check Settings for “Offline mode is active” and test an offline reload before heading to the gym. Settings contains platform-specific instructions. Updates download by themselves. The app looks for one when it opens, when it comes back into view or online (at most every 3 minutes) and every 15 minutes while it stays on screen. It opens a new version by itself when you come back to it or leave it untouched for a minute, but only on Today, History, Plan and their detail screens, with nothing open, unsaved or syncing. Anywhere else, or while you are using the app, it shows “An update with fixes.” with **Update now** and **Later**. After Later it offers the update once more when you finish a workout, and otherwise when you come back to the app. A logged set and a workout in progress survive the update. Changes to a plan that you have not saved do not, and it asks first. While Formline is open in a second window or tab, both keep their version until one is closed.

Use **Settings → Export backup** regularly and before clearing browser data, changing site address or switching devices. Save the JSON somewhere private. It contains your workout history in plain text. Use **Restore a backup** during setup or **Settings → Restore backup** to load a file. Restoring replaces local data after confirmation, and downloads a backup of the log it replaces first. Installed apps can have separate storage from the browser. Without an account there is no cloud sync.

If storage temporarily fails to open, try again. If the log is damaged, use **Download damaged data** before replacing it. This private file is for manual recovery, not a backup you can restore. Settings keeps the most recent damaged copy available after recovery. If another window has saved a newer log, export any unsaved changes before reloading.

## Accounts and sync

Accounts only exist when the site is served by Formline's own server, and there everyone needs one. A static copy, such as the local preview, never mentions them. Nothing about a workout waits for the network. While the server cannot be reached, a device that holds training opens as usual.

- **Creating an account** is the first screen on a new device. Choose a name and create a passkey. There is no password and no email. If new accounts are closed or the site is full, you need an invite link from the admin. If you lose every passkey, the admin can make you a recovery link.
- **Another device:** choose **Sign in** on the first screen. Without a passkey there, ask the admin for a recovery link. Your training arrives if your passkey provider syncs passkeys, or if you use a phone or security key that has one.
- **Backing up** happens by itself, shortly after you save and right after a workout. Settings says when it last did.
- **One log, never merged.** If two devices changed before they could sync, or another person signs in, Formline asks which log to keep. It shows how they differ, such as the sets or the days of a plan, says how much more there is, and lets you look through each log before you choose. Any plan on the device counts, also one without a workout. Before it replaces the log on a device at your request, it downloads a backup and also keeps a copy on the device, under **Settings → Kept on this device**, where you can restore, download or remove it. It stays there until you do. If you keep the device's log instead, the account's one is kept there until a newer one takes its place. Earlier copies in your account are under **Settings → Manage account**. A log that was replaced stays there for up to 30 days, or less if logs are long or replaced often. Training from before you had an account is only backed up after you say so.
- **Signing out or deleting the account** leaves the training on the device. Only signing in to the same account opens it again. That goes for everything you did while signed in, also on top of a log that was there before. A log that was there before, and that you neither added to nor took into your account, stays open on the device. The question before you sign out says which it is. Before you have a plan, **Account** at the top of the screen leads to **Sign out**. Someone else who signs in starts with nothing, and your log waits for you. Deleting the account downloads a backup first, as the log cannot be opened here afterwards. Signing out another device, under **Settings → Manage account**, asks first: its log stays on it and can still be opened there, but it stops backing up.

The admin creates invites and recovery links under **Settings → Admin**, and decides there whether anyone can create an account. An invite link is made by **Create link** and shown once. Under **For** you can note whom it is for. Only you see that, on that device. Without it, the list gives the invite a short name of its own. The list on the device it was made on says whether it was copied, shared or not sent, and the server says when it is used. The first admin joins with the bootstrap link described in [Deploying Formline](DEPLOY.md). The person who runs the server can read what is backed up.

## Notifications

With an account, **Settings → Notifications** has two switches, both off at first. **Rest timer** tells you when rest is over and which set is next, if Formline isn’t on screen. **Workout reminder** names the next workout and its length around an hour you choose. It comes on your weekdays if the plan has them, otherwise a set number of days after your last workout, and it stops after three until you open the app again. On iPhone and iPad they only work in the installed app, from iOS 16.4. The server has to be [set up for them](DEPLOY.md#notifications). [How they work](NOTIFICATIONS.md) covers what happens late or offline.

## How plans and targets are made

**Focused weeks.** For a new specialization plan, choose **Specialize → choose priorities → Plan your time → Focused**. The planner builds around push, pull and legs when the available days and equipment support them. It distributes extra work across the week. A single day can have complementary presses and a fly. It allows at most one lateral raise, elbow curl and calf raise each per generated day. Above the lean volume level a day can have a second one, but only when six sets on every suitable day cannot hold the week. Arms and shoulders stay off leg days unless no other day has room, and the plan says so when that happens. An accessories day may have only isolation work. The [research notes](../research/programming-v3/02-rp-macrofactor.md) explain the evidence and the choices behind these rules.

Use **Plan notes** for constraints and reasons before saving. In **Plan**, expand **Why this plan?** to review notes and tap each workout to view its exercises. During a workout, tap the target for the reasons and previous sets. Discomfort guidance stays visible.

**Volume levels.** A new plan starts at one of three volume levels: lean, standard or high. Without a choice, beginners start lean and everyone else standard. High is always your choice. A higher level never gives a muscle fewer sets than a lower one. Recent weekly sets you enter for a muscle still win over the level. Extra sets stop at 8, 10 or 12 a day per muscle, and at the top of the weekly range for that muscle, which is higher for a focus. When a week is short, the notes say whether time, days or exercises are the reason. These are editable starting assumptions, not limits your body sets. Plans saved before volume levels keep their old numbers. The [volume notes](../research/volume/01-volume-levels.md) list every number and its source.

**Flexible weeks.** The [V2 planner](../research/programming-v2/10-design-decisions.md) compares several weekly layouts for the requested direct sets, equipment, available minutes and spacing. With weekdays it checks adjacent days including Sunday to Monday. Without weekdays the order is a queue and recovery spacing is unknown. A day with a compound lift opens with one. For example, a back day puts a pulldown before curls even when biceps are the priority. **Plan → Also trained** shows which other lifts involved a muscle. Those sets do not inflate its direct total.

**Existing plans keep their order.** To update one day, open **Plan → Edit plan and goals**, choose the day and tap **Use suggested order** if shown. Review and save. Goal, time, volume and equipment each open from the top of that screen. After changing them, **Update plan** either keeps your workouts or suggests new ones, and a new suggestion replaces your plan like any other. For a fresh split, use **Plan → New plan**. When a block is complete, **Make a new plan instead** asks the same. Your current plan stays until you save the new one and tap **Replace plan**. That starts a new block and keeps workout history. With history, **Choose myself** starts load suggestions from the new plan's logs. **Use past lifts** also considers earlier comparable lifts. Previously reported discomfort can still limit a target in either mode. Finish any active workout first. Export a backup before replacing a plan.

Progression considers comparable sessions, effort and recovery. The log stores exercises in the planned sequence, so the app uses that order and the sets actually logged to estimate earlier work. Reordering curls and pulldowns can restart their comparison without erasing either lift’s history. After two comparable successes the app can suggest another rep, then the smallest available weight step when you reach the top of the range. You can always change the target. A discomfort report interrupts progression across all days that use that exercise. Extra sets require confirmation. A cut disables extra-set offers by default. A lighter week can be moved or skipped. Starting volumes and session durations are estimates.

The [methodology](../research/hypertrophy/training-methodology-v1.md) and [implementation decisions](../.specs/mvp/decisions.md) explain the choices. Formline is independently developed and inspired by published RP Hypertrophy principles. It has no affiliation with RP. [Architecture](ARCHITECTURE.md) says where each part of this is in the code.
