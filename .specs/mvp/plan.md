# MVP plan: formline

## Approach

Personalized splits: ship the three starts and experience intake through the existing setup trail (PS1, PS3), compare plans inside the existing worker and carry the selected result through the existing editor and save gate (PS2, PS3), then offer opt-in first-weight guidance inside the workout (PS4). Keep intake, alternate weeks and weight calculations out of the synced schema. Exercise the journeys on both phone sizes, including Back, unavailable equipment, draft collision, and replacement cancellation.

Build the [shared interfaces](build.md) in parallel, then exercise setup, editing, offline sessions, progression, deload, restore and restart as a single journey. Preserve regression coverage for the earlier rollover issues.

## Structure

| Part | Responsibility | State |
|---|---|---|
| `src/engine` | Historical Mezo reference | Excluded from production decisions |
| `src/library.ts` | Exercises and volume landmarks | Extracted |
| Split planner | Goals to a suggested plan with reasons | Implemented |
| Queue | Completed sessions to next day ID | Implemented |
| Session and progression modules | Map history to decisions and immutable snapshots | Implemented |
| Storage | IndexedDB, versioned export and restore | Implemented |
| UI and service worker | Approved design, install and offline shell | Implemented, pending phone verification |

Planner, queue and progression are pure functions. The caller supplies timestamps. Use React, TypeScript, Vite and Vitest.

## Data

- **Plan:** ordered days with stable IDs, each containing exercise slots with stable IDs.
- **Block:** plan version, week number and phase.
- **Session:** day ID, status, and a frozen copy of planned targets.
- **Set result:** slot ID, actual weight, reps and RIR, or skipped.
- **Muscle feedback:** one per session and muscle, with soreness added later.
- **Target change:** old value, new value and reason.

Confirmed sets save immediately. Finishing a session and moving the queue happen in one transaction, so a double tap cannot advance twice.

## Rollover pitfalls to test first

The first three and the last two were confirmed by running the extracted code on 2026-12-24. The upstream tests pass because most of this is intended Mezo behaviour.

| Pitfall | Observed or possible | Required formline test |
|---|---|---|
| Unilateral sets double | 5 unilateral + 4 bilateral side-delt sets with +1 feedback become 12 planned sets, not 10 | Baseline is 9, next plan is 10 |
| Skipped work cuts volume | 6 + 6 chest sets planned, second exercise skipped: next week totals 10 | Hold 12, keep the skipped target, signal neutral |
| Empty log reads as regression | Calling the load function directly with no sets returns `regressed`. `computeNextWeek` guards this, but its caller supplies feedback signals | Skips never create a regression signal |
| Feedback counted twice | The fold applies every exposure it receives, so one per exercise would repeat the adjustment | One record per session and muscle, even after a retry |
| Soreness arrives late | The last session's soreness is unknown when the week ends | Finalise that muscle's volume once, when soreness is answered before its next session |
| Actuals replace the plan | Overwriting targets hides what was prescribed | Planned snapshot is identical before and after logging |
| Deload feeds progression | Completing week 5 through `computeNextWeek` returns a week 6 deload | Start a new week 1 from the last building week |
| Set cap hides lost volume | Two exercises hold at most 12 sets, so a target of 13 silently becomes 12 | Report the lost set and suggest another exercise |

Implement the revised progression policy independently of the original engine. Never substitute the old weekly rollover for the new decisions.

## Risks

- **Browser may clear local data:** request persistent storage, provide backup reminders and test restore.
- **Volume may not fit:** all 14 muscles at MEV total 100 weekly sets, so the planner must check time.
- **Suggestions may sound authoritative:** show the rule and label estimates.

## Planning changes after the phone trial

See the [V2 interface agreement](../../research/programming-v2/10-design-decisions.md#shared-interfaces). Keep the completion queue independent of weekday preferences. A schedule belongs to the ordered positions in a plan. Earlier backups can omit the new fields. Validate those fields on import and save when present. Present the original planning rationale separately from the editable future workouts and recompute current warnings. Use logged work and the existing session order as a proxy when interpreting related lifts.

Run `node research/programming-v2/check-plans.mjs` for A–H and add `--matrix` for the broader grid. These evaluate the current generator. The scripts in reports 08 and 09 describe control experiments on the original planner.

## V3

1. Check the user's example against the [training evidence](../../research/programming-v3/01-focused-sessions.md) and [product research](../../research/programming-v3/02-rp-macrofactor.md).
2. Select the focused generator via an optional profile setting. Keep the existing format readable and reuse the exercise library, duration estimates and dose rules. Exercise the same ordering code on an explicit reset.
3. Separate starting-load evidence from permanent history. Validate the history boundary during save and restore.
4. Shorten the plan preview and workout. Test disclosures, logging, recovery and offline upgrades in Chrome and WebKit.

## V4

Use the combined V4 flow for the shell, setup, workout controls and summary, with the standalone Neon log and Fable typography. Bundle fonts locally. Exercise the full journey on Chromium and WebKit, including a small phone, same-day replacement, and upgrades from the three saved releases.
