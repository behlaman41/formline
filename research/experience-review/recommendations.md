# Formline · Experience recommendations

27 December 2026 · Design review only. The app, plan generator and saved workouts are unchanged.

[Open the annotated walkthrough](review.html) · [Current workout](screens/10-rest.png) · [Plan preview](screens/06-preview.png) · [Summary](screens/14-summary.png)

## What I would protect

Keep the pearl background, moss green, clean type, anchored logging sheet, reach of Undo and the ability to train without an account. Keep one solid action on each screen. Use green for the action in progress, checks for completion, and a word alongside any timing warning. The experience should feel calm even when the gym is busy.

The next design test should answer three questions in a glance. Which set am I doing? What am I about to log? What comes next?

## Independent reviews

Each reviewer considered the earlier V3 QA captures and relevant source independently. Their comments about setup were based on code. I subsequently exercised the creation flow, logged 20 sets across six exercises, inspected a return visit, and checked the route back to Goals.

- **Gemini 4 Neon** identified the difference between the live numbers available to accessibility tools and the visible “First time” label, the cramped weight field, and the loss of position on returning to Goals. Give weight more space than reps. Keep the distinction between Hold and Off visible.
- **Claude Fable 5.2** recommended consistent day typography, a more visible timing warning, clearer separation of “Not sure” from 4+, and easier identification of the rest controls.
- **Claude Opus 5.6** found the conflict between day editing and reordering, too many decisions on the equipment step and a risk that missing effort data affects later recommendations without explanation. Keep effort optional and never infer an answer.
- **My call** is to keep the rest shortcuts immediately accessible on a normal phone. The measured controls were already 46–49 × 44 CSS pixels. Subtle separators make them easier to see. Use a compact variant on short phones. Drop unexplained decorative marks wherever the meaning can be conveyed by a short label. A separate legend adds another thing to learn.

## Recommended sequence

### 1. Make the current session easy to read

- The first row should say “Enter weight · 8 reps” until a load exists. A draft should read “25 kg × 8 · Editing”. A tick means saved. Show the previous performance beneath only when it helps a decision. Retain immediate discomfort guidance. If effort is missing, offer a one-time explanation after logging, without adding a required tap.
- Use distinct labels for the target, the editable draft and previous work. Keep numbers aligned with tabular figures, let weight take the wider input, and reserve enough width for “102.5 kg × 12”. Long exercise names can wrap onto a second line. Consider 16 px exercise names, 14 px secondary labels and 24–26 px editable values as an initial design test.
- Keep the primary action in a stable location when rest starts. Show upcoming sets as a count when circles would be cut off. Allow a distinct rest preset for each exercise, with an override for this session. Restore the timer from its deadline when returning to the app.
- Test at 320 × 568 and 390 × 844, with a software keyboard, larger text, VoiceOver, an unanswered effort rating, unilateral work and an edited earlier set. No saved checkmark should appear before logging.

### 2. Make the plan easier to inspect and change

- Use a quick focus picker and an explicit “Adjust all muscles” option. Keep the two named priorities in view. Never reset a manual choice when switching views.
- Use one duration by default, then allow exceptions for individual days. Make gym assumptions editable alongside the profile name. Summarize effort and block length before building. A link from a generated plan should return to the setting that needs revision and preserve changes until confirmed.
- Keep the same hierarchy on Preview and Plan. A row opens the exercises. An explicit Reorder mode changes position. Keep keyboard and button alternatives to drag. Warn when a small delay would exceed the available time. Keep a missing priority visible even when general notes are folded.
- Give “This week” actual training days. Give “Week 1 of 5” the block timeline. Let the finished screen summarize one verified change and keep detailed reasoning available under each lift. On a first session, say that it establishes a baseline.

### 3. Solve real gym interruptions

| Feature | Concrete behavior | Guardrail | Effort |
|---|---|---|---|
| Do later | Move an occupied station to a short return list and open the next lift. | Do not mark the lift skipped. Remind once before finishing. | Small |
| Swap today | Offer compatible substitutions for an unstarted exercise. Show the replacement’s own last load if available. | Preserve the original plan and separate performance histories. Do not silently move logged sets across exercises. | Medium |
| Remember setup | Keep a per-gym note such as “Seat 4 · neutral handles” beside the lift. | Store locally and include in backups. Keep notes off the lock screen. | Small |
| Gym profiles | Save equipment and increments for home, regular gym and travel. | Preview any affected lifts before changing a plan. | Medium |
| Keep screen awake | Offer it only during an active workout and release on exit. | Respect battery and browser restrictions. See [Screen Wake Lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API). | Small |
| Warm-up and plates | Show optional warm-up entries and per-side plate math using the selected bar and available plates. | Keep warm-up work separate from working sets, progression and records. Distinguish load per hand from total weight. | Medium |
| Short on time | Let someone choose a shorter session and review what to defer. | A later project. It touches exercise selection and progression. Leave it out of the cosmetic pass. | Larger |

### 4. Make the next visit more useful

- **Block review.** Pair completed sessions with comparable exercise changes, time spent and pending feedback. A first observation is a baseline. Indicate changed movements or order instead of calling every higher load a record.
- **Return after time away.** Show the next unfinished day, offer rescheduling or a pause, and preserve the existing no-backlog rule. Never imply that missed training has to be repaid.
- **Next block.** Let the user carry forward preferred movements, note equipment issues and compare a proposed plan before confirming. Keep history and weight reuse independent.
- **Protect the log.** Show the date of the last completed export when known. Offer a backup at block end. A downloaded file is not proof of a working restore.
- **Personalization.** After several completed sessions, compare typical duration with the planned time. The app already calculates typical duration in Plan. Bring it to Today when there is enough comparable history. Explain why a target changed in one line.

## Notification design

Offer a small, dismissible “Remind me on training days” option after plan acceptance. Let the lifter choose days, time, time zone, quiet hours and whether workout details may appear on a lock screen. Ask for system permission only after the user selects Enable. Provide a test notification, pause, and a single off switch. If no days are chosen, offer a calendar choice or stay silent.

| Moment | Channel | Proposed one-liner |
|---|---|---|
| Plan accepted | In app | “Your week is set. Start when you’re ready.” |
| Planned session | Opt-in push | “Push today. Start with the first set.” |
| Planned session, private mode | Opt-in push | “A little time for yourself today.” |
| Interrupted session | One opt-in reminder | “Your place is saved. Pick up when it suits you.” |
| Rest ends | Local cue | “Rest is up. Take more time if you need it.” |
| First session complete | In app | “First session logged. You’ve got a starting point.” |
| Lighter week | In app | “A lighter week is part of the plan.” |
| Back after a break | In app | “Welcome back. Nothing to catch up on.” |
| Block complete | In app | “Block complete. See what changed.” |

**Frequency.** Start with one optional planned reminder and no more than one push per day. An interrupted-session reminder is a separate preference and uses the same daily allowance. Suppress planned prompts on rest days, pauses, after starting or completing a session, and while a relevant discomfort concern is unresolved. Never send overdue prompts. An ignored notification alone is weak evidence of intent.

**Agent role.** An agent can draft short alternatives from approved scenarios. Start with a small reviewed library and a deterministic selector on the device. Pick the message using journey stage, preferences and recent message IDs. Rotate copy. Do not send raw logs to a model, fabricate progress, change the training prescription or invite people to push through discomfort.

**Delivery.** Formline currently stores workouts on-device. Calendar export offers a low-complexity first release, with the trade-off that an exported calendar cannot see a completed workout offline. A closed-app reminder service needs HTTPS, a push subscription, a sending service and a scheduler. On iPhone, use an installed Home Screen app and a user-initiated permission request. See [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [MDN Notifications](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API) and [Web Push delivery](https://web.dev/articles/push-notifications-overview).

Minimize the server record to subscription details, approved delivery windows, expiry and cancellation state. Use short-lived scheduled reminders and deduplication. Cancel pending sends when possible. If device changes have not synced, prefer a privacy-safe neutral line over an incorrect workout claim. Web Push is user-visible and timing can vary. Keep the rest timer local. Do not rely on background page timers for delivery. Test revoked permission, daylight saving, offline completions, old plan replacement and duplicate devices before release.

## How to decide whether the design is better

1. Can someone tell which weight will be recorded without moving their eyes between the row and the editor?
2. Can they change equipment from Preview and get back without stepping through unrelated questions?
3. Can they substitute an occupied machine without changing next week’s plan or losing previous sets?
4. Can they tell what matters next after finishing without reading six paragraphs?
5. Can they silence reminders immediately and continue using every workout feature?

Use the first three questions in a real gym trial before investing in more automation. This review used synthetic data in WebKit. It does not establish physical reach, large-text support, screen-reader usability, installed-device behavior or notification delivery.
