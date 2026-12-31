# Changelog

What changed for people using Formline, newest first, in the manner of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). [Releasing](docs/RELEASING.md) explains the numbers.

Every push to `main` goes live once its checks pass, so a release here is a name for a state people could recognise, not the moment it reached them. Releases up to 0.8.0 were named afterwards, from the commit history. The first three are older than this repository and come from the [validation record](.specs/mvp/validation.md).

## [Unreleased]

### Added

- **Swipe between the tabs.** A swipe left or right moves between Today, History, Plan and Settings, and the screen follows your finger. A sheet or a question that is open stays where it is.
- **Edit a past workout.** Open it in History and tap **Edit** to correct a set, mark it as skipped or delete the workout. It says what that does to your next targets, and each change can be undone.
- The list of invites says how far each one got: not sent, copied, shared or opened in WhatsApp, used, or withdrawn. It remembers this on the device the invite was made on.
- **Restore** for a log under **Settings → Kept on this device**, which so far could only be downloaded and read in again.
- After **Later** in a workout, the update is offered once more when the workout is finished.
- **Block complete** leads to a new plan with **Make a new plan instead**, and Plan leads from a finished block to what comes next.
- **Plan says when a split is waiting** and resumes it there.
- **Delete draft** for a split in progress, on the first screen, after New plan and at the end of the week. It says what goes and what stays.
- **Three ways to start a plan.** The first screen and **Plan → New plan** offer **Get a personalized split**, **Start with a template** and **Build from scratch**. **Restore a backup** stays below them on the first screen.
- **A template filled around your priorities.** After **Start with a template**, choose a layout, then **Pick exercises myself** for its named, empty days, or **Fill around my priorities** to go through the setup steps with that layout. The template keeps its days and their number. **Use a different split** lets it go. If a day of it can’t be filled, Formline says so instead of using another layout.
- **Training experience without a test.** The first step of a personalized split asks **How long have you been lifting?**, then how often you train lately and how squats, presses and rows feel, each with **Not sure**. The answers suggest Beginner, Intermediate or Advanced. You can pick another level, and **Use my answers** goes back to theirs. **I’ve never lifted** skips the other two questions, and Formline starts you with fewer sets and builds from there. With balanced growth that path has three steps.
- **Volume is set for you.** A new plan takes the volume level that suits your experience, or Lean when Standard won’t fit your days and time. Nothing asks for weekly set counts. You can still choose Lean, Standard or High, and **Use automatic volume** goes back.
- **Compare splits on Review.** A new suggested plan shows two or three different weeks under **Choose a split**, the **Recommended** one first with one sentence on why. Each other week has its own sentence on how its days and sets differ from the recommended one, and **Weekly sets by muscle** lists the totals. The plan you save keeps its usual name, such as Balanced growth, and leaves the comparison on Review. **Workout style** has a new **Auto**, which compares Focused and Flexible weeks for you.
- **Adjust in builder** on Review opens the suggestion as a split of your own in the builder, and the suggestion stays as it was. If the builder counts some muscles’ sets differently, it says which before it opens.
- **A first weight for bench press and squat.** The first time you do Barbell Bench Press or Back Squat, with nothing earlier to go by, the target sheet has **Remember a recent set?**. Enter a controlled set from the last four weeks, up to 10 reps, and **Show estimate** suggests a lighter weight for your target reps. It is not saved, not logged and not a max test.
- **An extra set waits when your workouts run long.** When your last workouts of a day, done as planned, steadily took long enough that one more set would likely go past the day’s time limit, the extra set is held, and Formline says how long those workouts took. You can still add sets yourself.

### Changed

- The first screen for someone without a plan asks **How do you want to start?** and shows both ways as equals: **Suggest a plan**, which leads through the four steps, and **Build my own split**. Building your own used to be a small link below the goals. A split in progress waits there with **Resume split** and **Delete draft**.
- **Plan → New plan** asks the same question, so a split of your own from scratch is one of two clear choices. It says that your current plan stays until you confirm the new one, and both ways end in the same **Replace your plan?**.
- **Swap says what it changes.** **This workout** or **Every workout**, with the same words on Today, in a workout and on Plan. On Today a swap for one workout starts it with the swap, and your plan stays the same. Keeping the old exercise out of future plans is now a switch that is off until you want it.
- **An open workout is in sight everywhere.** A bar above the tabs of History, Plan and Settings shows how far it is and leads back into it, and Back returns to the screen you came from. One that was left open hours ago waits on Today, where it can be resumed or discarded.
- **Finish with nothing logged** asks what you mean: discard the workout, so it stays next, or skip it and move on. A skipped workout is called that on Today and in History.
- Today shows a workout you did today and leads to its log.
- **One way to end a new plan.** A suggested plan is saved with **Save plan**, like a split of your own. A new suggestion made in **Edit plan** now also asks **Replace your plan?** and starts its own block, instead of swapping the whole plan at once.
- **Edit plan** goes back to where you opened it at the top left. Goal, time, volume and equipment each have a line that opens them.
- **Back agrees with itself.** In setup the top left names the step or screen you came from, and the phone’s Back leads there too. In the split builder, Back closes the week or the search before it leaves, and leaving leads to where you opened the split.
- Weights carry on when you replace your plan from **Edit plan**, and the question says so.
- Each goal has one name wherever it shows: Balanced growth, Specialize or Maintain.
- Plan calls the lighter week what Today calls it, a deload, and says what that is.
- **An update is easier to notice.** Its line at the top has the app’s green and a solid **Update now**, and a soft light crosses it once when it arrives.
- Rows and screens open with fewer late frames in Safari.
- **The update line says why and that it is safe:** “An update with fixes.”, and in a workout “Fixes ready. Sets kept.”.
- **Signing out another device asks first.** It names the device and says that its log stays on it and can still be opened there, but is not backed up any more.
- **An invite has two steps.** You see and change the message first, and **Create link** makes the link. Closing a link that nobody has yet asks whether to withdraw it. A recovery link asks the same way.
- After signing out, the first screen is **Sign in**, which says that your training is still on this device. After deleting the account it says that the account is deleted.
- From an invite or a recovery link you can go to **Sign in** and back again.
- A recovery link says whose account it opens and what it changes if somebody is signed in here, and a used one says so as soon as it is opened.
- **Sign in** in Settings opens the same screen as everywhere else, and **Not now** and signing in lead back to where you were. **Create account** is not offered there while new accounts are closed.
- Restoring a backup downloads your current log first, as every other way of replacing it does.
- Only one line at a time stands at the top: a change to your account comes before an update, and an update before a reminder.
- **Today says which weekday the next workout was planned for**, and in the first week of a plan that planned days wait and any day will do.
- **A workout belongs to the day you started it.** One finished on another day says “Finished” with that day in History and in its summary.
- Skipping the last workout of a block says how many workouts were finished and how many skipped.
- Deleting a workout of this week says where it returns in the queue.
- Back in a workout that you opened from a past one says **Past workout**.
- Today, the workout and History say exercise, workout and deload throughout, and each explains a deload once as “deload (lighter week)”.
- **How do you want to start?** and **How do you want to start your new plan?** now offer three starts in place of **Suggest a plan** and **Build my own split**. **Build from scratch** asks **How many days?** and still offers **Copy current plan**. Templates have their own start.
- A split in progress no longer takes the place of a start. Starting a new one over it asks **Replace your draft?** and names what would go. **Keep draft** goes back to where you were.
- An offer of an extra set gives the minutes from your logged workout time, when that time is steady.

### Fixed

- **Tabs answer a tap on an iPhone again.** Since swiping came, a tap on History or Plan could do nothing: the screen was got ready while the finger was still down, and Safari then drops the tap.
- On a new phone, the first question of the setup no longer shows for a moment while a slow server wakes up, and then makes way for creating an account.
- **Update now?** says what really happens: your answers in the setup are kept, and unsaved changes to a plan are lost.
- Closing the phone’s question about notifications without an answer says that they are still off, instead of nothing.
- In Chrome, a tap right after a swipe between the tabs is no longer ignored.
- Going back to a workout that was deleted shows Today with one way to resume an open workout, not two.

### Fixed

- Goals changed in Edit plan or before a new plan is saved are no longer left out in silence. The plan says that it does not follow them yet, with **Update plan** and **Undo choices**.
- Leaving a new plan halfway asks first if you had chosen or built something.
- Choosing weekdays in Edit plan says how to change them.
- With very large text on a small phone, the two buttons at the top of a setup step no longer overlap.
- A deload you trained in and then ended counts as a week of the block on Plan as it does on Today, and both say that it ended early.
- **A swap keeps what you typed.** Weight and reps you had typed but not logged come back with **Undo**, or when you swap back. The sheet says when a swap changes both the open exercise and your plan.
- **Undo** for the last set you logged is still there after a look at another screen.
- Back from an open workout to a past one you were editing leads to the same set, still in **Edit**.
- With very large text, names of exercises and workouts no longer break inside a word on Today, in the list of workouts and in the swap sheet.

## [0.9.0] - 2026-12-30

Invite people from the app, and a first open that feels made.

### Added

- **Admin** in Settings, for the person who runs a Formline: everyone with an account, and invites as links with your own words. A link can be copied or shared straight to WhatsApp or any other app, and its message says how to put Formline on the home screen.
- An invited person sees who invited them before making an account, and a link opened inside another app's browser says how to open it in Safari or Chrome, where a passkey works.
- The logo draws itself when Formline opens for someone new, the setup steps move in the direction you go, and a built plan and the first Today fade in as a whole.
- The MIT licence, and documents for people who find the project: a new README, a guide, an architecture overview, a design gallery and how to contribute.

### Changed

- In a split you built yourself, offers of extra sets follow the plan's own count of sets.
- Signing in to an account that has a plan goes straight to Today.
- Finished lifts keep their mark through a swap, and the review of a week puts leg isolation before calves.

### Fixed

- Coming back to the week in the builder, and to any screen, leaves the list where it was.
- On phones without container queries (iOS 15), the chosen answer of a switch shows again, and large text keeps its room in a workout, in Plan and on Block complete.
- A weight and its reps stay on one line in large text, Log stays above the keyboard, and Cancel in the plan editor reads as the way out.
- Searching for a lift in the builder with large text and the keyboard open shows whole results you can pick.
- Setup keeps the weekdays and time limits you chose for each number of days.
- Undo in the builder returns the list to where it was, and a slow double tap on "Finish & review week" no longer saves the plan.
- The split builder lays out on phones without container queries.

### Security

- Requests that are refused no longer hold a connection open, uploads are written to disk as they arrive, and each address and account has a limit on what it can send and fetch in an hour.
- An account keeps its 50 most recently used sessions and a bounded record of passkey use.

## [0.8.0] - 2026-12-30

The builder leads you through your week and reviews it.

### Added

- **Review my week** in the split builder: what does not fit together, why, and how sure the evidence is, with a change to apply in one tap, Undo, or Keep it as it is.
- A way through a split day by day: review a day, finish it, go on to the next one that is open. A finished day opens again when its lifts change.
- Undo for a day moved in the week.

### Changed

- A saved split counts sets the way the builder did, also in the plan's notes and when extra sets are offered.
- The builder says what its shortcuts, a copy and a draft do before they do it.

### Fixed

- A finished workout is stored before its summary shows.
- Large text stays inside its row, and numbers stay with their units.
- A swap appears in one step instead of two.

## [0.7.0] - 2026-12-29

Build your own split.

### Added

- **Build my own**: two to six empty days, named templates, or a copy of the current plan. Lifts are found by name or by what they look like.
- Time and direct sets while you pick, a comparison of every other day before a lift moves, and a hint when three lifts do the same job.
- **Find room** for a muscle, which shows what an extra lift or more sets would cost before anything changes.
- A draft that survives closing the app and stays with its owner on a shared device.

### Changed

- Every screen again, after a second design review: clearer choices in Swap, the current week marked in Plan, a proper end to a block.

### Fixed

- The next person to sign in on a shared device could reach the previous person's log. A log is now put away under its owner and opens only for them.
- Names that differ only in case, spacing or Unicode form are refused, so two people cannot appear to be the same.
- Typing over a number replaces it in Safari as well.

## [0.6.0] - 2026-12-28

Faster, calmer screens, and notifications.

### Added

- Notifications, off until you turn them on: when a rest is over, and a reminder of the next workout.
- The app finds updates by itself, and opens one when nothing can be lost.

### Changed

- Every screen, control and movement between screens, following a new [design direction](design/v6/direction.md).
- Text of every kind follows the phone's text size.
- Long logs open and save faster. Reopening the app with five years of training went from 712 ms to 203 ms in Chrome slowed four times ([measurements](research/performance/results.md)).

### Fixed

- Twelve faults with Back and the browser's history around new plans, questions and reloads.
- An update could wait for days in an installed app, and Safari kept the old version after a reload.

## [0.5.0] - 2026-12-27

Accounts, on a site that has them.

### Added

- Accounts with a passkey: no password, no e-mail. A welcome screen, open sign-up with limits, invite links and recovery links.
- Backup and sync between your devices. When two devices changed apart from each other, Formline asks which log to keep and never merges them.
- Swapping an exercise for today only or from now on, and a list of exercises you avoid.

## [0.4.0] - 2026-12-27

The first commit of this repository, and the first version made to be hosted.

### Added

- Lean, standard and high weekly volume, with what fits your time at each level.
- A production server, a container image and automatic deploys to Fly.io.
- Swapping an exercise during a workout.

### Changed

- Workout screens for reading at arm's length: saved, current and coming sets look different, and numbers are typed directly.

## [0.3.0] - 2026-12-27

### Added

- **Focused** plans for specialization, built around push, pull and legs.
- A new plan can start from past lifts or from scratch.

## [0.2.0] - 2026-12-26

### Added

- Weekdays with a time limit each, and the benches, racks and stations of your gym.
- What else trained a muscle, shown beside its direct sets.

### Changed

- Workouts open with a compound lift where there is one, instead of with the priority muscle's isolation work.

## [0.1.0] - 2026-12-26

### Added

- A plan from your goal, time, equipment and priorities, with reasons, and every part of it editable.
- Logging offline: sets with weight, reps and reps in reserve, a rest timer, and workouts that resume after a reload.
- Targets that change with what you logged and say why, set changes that ask first, and a lighter week at the end of a block.
- History, backup to a file and restore.

[unreleased]: https://github.com/behlaman41/formline/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/behlaman41/formline/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/behlaman41/formline/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/behlaman41/formline/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/behlaman41/formline/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/behlaman41/formline/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/behlaman41/formline/tree/v0.4.0
