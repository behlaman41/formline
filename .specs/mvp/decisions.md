# Decisions: formline

## Implementation decisions · 26 December 2026

Aman authorized autonomous implementation and delegated methodology choices. The following decisions supersede conflicting entries in the original brief. See the [contract](build.md) and [research synthesis](../../research/hypertrophy/training-methodology-v1.md).

- Keep the approved Neon direction for the working mobile app. Complete the remaining screens in that style.
- Use the existing library, with new production rules. Retain Mezo’s engine as an isolated reference to preserve the original checks.
- Progress reps before weight. Allow uncertain effort, hold incomplete evidence, and require confirmation for set changes. Suggest lighter weeks with user control. Count unilateral pairs once. Default to kilograms.
- Generate a time-aware, editable split. Priorities and training during a cut are separate choices. Decide once per muscle per pass, independent of how many sessions train the muscle.
- Use local React and TypeScript with IndexedDB, a versioned backup format and precached application assets. No account, analytics or runtime AI. Release stays local.

## Original brief (2026-12-24)

| Decision | Reason and effect |
|---|---|
| Neon C selected | Aman chose the [round 2 direction](../../design/round-2/neon.html) and requested further polish. [Round 4](../../design/round-4/neon.html) keeps the spruce accent, set history and bottom editor. |
| Mockups before production UI | This iteration covers plan editing and a sample exercise. The design choice does not imply release approval. |
| Mobile, offline PWA for personal use | Fits gym use. No account or server in the MVP. |
| Original interface | Reuse logic, not another product's screens or branding. |
| Suggested but fully editable plan | Goals give a starting point. The user has the final say. |
| Mezo for load/reps, volume feedback, RIR and scheduled deload | It is extracted and tested. This rules out workout-app's alternative double progression and optional deload offer. Mezo's own rep-first fallback for coarse load steps stays. |
| workout-app's completed-session queue | From ADR-0005 at `4b9e6f5`: missed sessions wait and never become a backlog. |
| Describe the rules as RP-inspired approximations | They are Mezo policy, not proprietary RP formulas. |

## Original alternatives, retained for context

| Proposal | Reason | Alternative |
|---|---|---|
| Goal-to-split table and time check in the spec | Simple enough to explain on screen | Ask the user to choose a split |
| One block week = one pass through the plan | Connects Mezo's weekly rules to the queue | Calendar weeks, which would penalise missed days |
| Store the next day by ID | workout-app's `completed count % day count` can jump when days are edited | Recalculate by count |
| Base volume on planned sets, and hold it when work is skipped | Missing work is not evidence of poor recovery | Mezo's logged-set baseline |
| Count unilateral sets once | A set means both sides in the plan and log | Mezo's double count |
| Keep the extracted engine unchanged and add a small adapter | Keeps upstream tests useful and formline policy visible | Edit the engine |

Mezo's source marks its volume landmarks as estimates to verify. Treat them as adjustable starting values.

### Plan edits and the next block

A manual exercise swap, removal or day change becomes part of the next starting plan. Approved set recommendations only affect the current block. If an exercise starts at four sets and receives a fifth through progression, copying the block starts it at four. A subsequent manual set edit replaces the starting count with the exact number selected. This keeps intentional edits while preventing automatic accumulation from carrying into a fresh block.

### Recovery, volume and backups

Routine rep and load targets may ease back after repeated shortfalls. A change to set count always requires confirmation. During a cut, offers to add sets are off unless explicitly enabled. A maintenance goal or a muscle marked for maintenance does not receive additions. Repeated poor recovery with another supporting signal can still prompt a reduction. An exercise with unresolved discomfort may be skipped or changed, and a lighter week cannot use that report as a reason to increase loading.

One completed left and right pair counts as one set. Store unequal counts separately and use the smaller value for progression. Mark a single side as partial. After discomfort, keep the lightest reported load as a ceiling across days, lighter weeks and block changes until there is new performance evidence. When no load was recorded, leave it blank.

Normal restores use the same revision check as logging to prevent a stale tab from overwriting a newer session. Only explicit recovery from unreadable data bypasses that check.

Older backups missing the optional setting retain the default. Restore rejects duplicate workouts for the same block, week and day, invalid dates, and implausible array sizes. A block cannot be extended past 52 building weeks.

### Programming V2 · 26 December 2026

Use [the V2 planning decisions](../../research/programming-v2/10-design-decisions.md). These are independent, deterministic Formline rules. The actual generator compares a limited number of layouts. A main lift leads when one is available in the workout. Direct focus work goes early when it does not interfere with a protected main lift. A day consisting entirely of smaller exercises is explained. Preserve intentional order and old workouts.

New setup offers 2–6 days. When fewer workouts fit the goals, the accepted schedule can be shorter, including a single weekday with the original limit. A schedule is optional. It informs assignments and spacing without creating missed sessions. After a manual change, show the current dates, estimates, limits and spacing separately from the original proposal.

A reorder before a week begins sets the new first workout. Midweek, keep the next unfinished workout by ID if possible. At rollover avoid automatically opening with the workout just finished when another is available. Explicitly moving a workout to the front still wins. During a deload, removed workouts count toward its limit. The limit is the larger of the current plan length and the preceding week's logged workout count. Replacing every day after a lighter workout requires confirmation to start a fresh block and retain history.

Count direct sets separately from work done as a contributing muscle. The log captures the planned sequence, which is the best available proxy for performed order. Changing preceding related lifts starts a new comparison. When earlier work regularly differs from the plan by more than one set, two consistent eligible logs can establish a new comparison for reps and load. Skipping the earlier lift entirely does not establish that pattern. Extra set offers continue to use prescribed work and the available time for that day.

## V3 · 27 December 2026

The two named focus muscles were side delts and calves. Do not guess a third or infer priority from tap order. The example uses the existing intermediate and full-gym defaults with four 60-minute days. These are test inputs, not stored claims about the user.

Focused sessions start with themes, then fit weekly work by priority and available time, then select complementary exercises. The search evaluates a shortlist and may miss a better arrangement. It can leave some lower-priority sets out to keep a three-day split coherent. When dates are specified, visiting isolation work can move off consecutive days if the remaining dates can absorb all those sets under the same caps. The two-day minimum for a focus applies to this redistribution when there are already at least two dates. A short week or sparse equipment may still leave fewer exposures.

Existing plans keep their approved exercises. A new specialization defaults to Focused. A manual selection overrides it. A new plan with **Choose myself** stores the number of earlier history entries. Future ordinary recommendations exclude those entries, including after a backup restore or block rollover. **Use past lifts** includes them. History and discomfort checks retain the whole record. The app makes no network requests to a training provider.

The editor keeps the note count and puts explanations in **Why this plan**. The saved plan opens the next session, with one control per day to expand the others. Target details return focus to their trigger. Discomfort limits remain visible while logging.

## V4

Use Manrope for text and Barlow Condensed for figures. Keep the saved, editing and pending set states visibly distinct without relying on color alone. Swaps retain the slot identity and set count, are limited to the same primary muscle, and do not reuse the replaced movement's increment or weight. Respect unavailable equipment and exclusions. Restoring the plan's own exercise restores its prescription. Saved work locks the movement. Substitution never mutates the plan.

## Personalized split · 31 December 2026

Aman agreed these product decisions. They add to the earlier ones and keep their constraints: no AI or paid service in the app, deterministic code in the browser, and nothing leaves the device unless the person signs in to sync.

- Offer three starts, on the first screen and under **Plan → New plan**: **Get a personalized split**, **Start with a template** and **Build from scratch**. **Restore a backup** stays reachable on the first screen.
- A template can be left empty to fill by hand, or filled automatically around the person’s priorities. A template’s layout is never silently replaced by another.
- Assign training volume automatically from experience, priorities, days and time. Nobody is asked for weekly set counts. Experience comes from three short answers (how long, recent consistency, familiarity with common lifts) with an override, and a shorter path for someone who has never trained.
- Offer two or three different weeks, one recommended, each with a one-sentence reason. The chosen one can be opened in the builder to adjust.
- Optional lift numbers, for Barbell Bench Press and Back Squat only, suggest a first weight for that exact lift in the workout’s target sheet. They are never stored or synced, and never used for experience or volume.
- Hold back an extra set when steady logged workout time says the day would go past its time limit.
- Strength numbers were deliberately not used to set training level or volume, because strength relative to body weight does not tell how much volume a person needs. They are only used for a first weight on the same lift.
