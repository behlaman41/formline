# Split builder checks

Run `npx playwright test tests/builder-journey.spec.ts tests/builder-draft.spec.ts tests/builder-edit.spec.ts --workers=3` with Chromium and WebKit installed. Run `npx vitest run src/builder` for local rules and progression. See the [build log](build-log.md) for revisions, regressions and review notes.

- **Pass** — Build the proposed four days within 36 taps. 36 taps at both widths. 22 lift entries, 67 sets and about 207 minutes. The fourth Romanian deadlift set takes hamstrings to 13.
- **Pass** — Edit a copy without changing its source. The second pair keeps its own prescriptions and order. Undo restores the earlier draft.
- **Pass** — Interrupt the draft or lose storage. Offline reopen restores the draft. Failed activation retains the previous block. Cancel keeps both. Retry is covered separately.
- **Pass** — Keep unresolved lifts out of training. They add no time or sets and prevent activation until replaced or removed.
- **Pass** — Activate an ordinary plan. The first targets and following week agree with the equivalent edited plan. Swap and backup restore work. Replacing a block keeps History.
- **Pass in Chromium** — Restore a different log before claiming an account. The old draft stays on the device. The regression failed before df130c5 and passed after it in Chromium. WebKit passkey tests were skipped.
- **Untested** — Train one-handed, relaunch in airplane mode and use the native keyboard on installed iOS and Android. No physical phones available.

## Phase 1 regression at 56a1978

- `npm run check` passed. `npx vitest run` passed 2,085 tests in 68 files.
- `node research/programming-v3/check.mjs` covered 421 plans and 1,889 workouts. `node research/volume/check.mjs` covered 2,016 plans. `node research/swaps/check.mjs` passed with the existing library gaps of 20 without a close match and 10 without any alternative.
- `npm run build` produced one 810.29 kB script (263.16 kB gzip) and an 80.13 kB planner worker. The app crossed the 500 kB warning threshold. The build ignored two lucide-react client directives. `npm run test:pwa` passed 8 of 8.
- `npx playwright test --workers=3` with WEBKIT_EXECUTABLE and FORMLINE_V1_BUILD through FORMLINE_V3_BUILD set passed 389 in Chrome and 333 in WebKit, with no failures or retries. The 66 skips cover 54 WebKit passkey cases (12 for builder profiles), two Chrome-only interactions and ten optional screenshots. The 454 passes and 54 skips outside builder specs match the base. The earlier WebKit storage Retry failure also passed ten focused repetitions. Its cause remains unknown.
- The four-day journey used 36 taps, zero keystrokes and zero drags in each browser at each size. Scrolling preceded one tap at 390 and seven at 320.
- `npx prettier --check` passed for changed code and tests. It reported pre-existing formatting in ROADMAP.md and the MVP plan, spec and tasks at this revision.