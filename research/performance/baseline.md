# Formline Performance Baseline (HEAD `bd89405`)

Measured with [`measure.mjs`](./measure.mjs) (`node research/performance/measure.mjs --runs 5 --json research/performance/baseline.json`).

- **Device profile:** Chrome mobile viewport `390×844` (`isMobile`, `hasTouch`, `3x` DPR), **4× CPU slowdown** via CDP.
- **Network profile (first visit):** Slow 4G (`1.6 Mbps` down, `750 Kbps` up, `150 ms` RTT), served through production `server/static.ts` (Brotli/gzip + security headers).
- **Repeat launch:** 100% offline from Service Worker cache (`serverHits = 0`), 4× CPU slowdown.
- **Synthetic states:** Generated with Formline's own `generatePlan` + `fresh`/`start`/`finish`/`nextBlock`/`decide` on a 4-day intermediate standard plan, mid-block (pass ≥ 2, `!blockComplete`):
  - **1 month (`1m`):** 14 workouts (48.3 KB JSON)
  - **1 year (`1y`):** 206 workouts (662.9 KB JSON)
  - **5 years (`5y`):** 1,006 workouts (3,233.1 KB JSON)
- All timings are **medians over 5 runs**.

## Build & Service Worker Precache

Total emitted files: **20** (19 precached by `sw.js`).
Precache total: **906.3 KB raw**, **376.9 KB Brotli** (394.4 KB gzip).

| Type  | Files | Raw (KB) | Brotli (KB) | Gzip (KB) | Notes                                                                                                                               |
| ----- | ----: | -------: | ----------: | --------: | ----------------------------------------------------------------------------------------------------------------------------------- |
| JS    |     1 |    590.3 |       172.4 |     187.3 | Single monolithic chunk (`index-*.js`, Vite >500 kB warning)                                                                        |
| Fonts |     9 |    149.3 |       149.3 |     149.3 | 5 Manrope subsets (incl. cyrillic/greek/vietnamese/latin-ext; cyrillic-ext inlined into CSS) + 2 Barlow `.woff2` + 2 unused `.woff` |
| CSS   |     1 |    110.8 |        19.8 |      22.0 | Single monolithic stylesheet (app + setup + workout + account + notes + inlined cyrillic-ext font)                                  |
| Icons |     5 |     31.8 |        31.5 |      31.6 | `icon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`                                         |
| HTML  |     1 |      1.1 |         0.4 |       0.5 | `index.html`                                                                                                                        |
| Other |     2 |     22.9 |         3.3 |       3.7 | `manifest.webmanifest`, `third-party-notices.txt`                                                                                   |

## First Visit (4× CPU, Slow 4G)

| Metric                                    |                                     Median |
| ----------------------------------------- | -----------------------------------------: |
| First Contentful Paint (FCP)              |                               **1,632 ms** |
| Setup screen usable                       |                             **1,672.5 ms** |
| SW precache complete                      |                             **1,674.9 ms** |
| Page requests (before SW precache)        | **7** (196.6 KB compressed / 727.2 KB raw) |
| Total server requests (incl. SW precache) |              **25** (573.0 KB transferred) |
| Long tasks (>50 ms)                       |                **1** (max 50 ms, TBT 0 ms) |

## Repeat Launch from Service Worker Cache (4× CPU, offline)

| Log size | Workouts | State JSON |    FCP | Today usable | Raw IDB `get` | Long tasks | Max long task |        TBT |
| -------- | -------: | ---------: | -----: | -----------: | ------------: | ---------: | ------------: | ---------: |
| 1 month  |       14 |    48.3 KB | 124 ms | **145.5 ms** |        1.5 ms |          0 |          0 ms |       0 ms |
| 1 year   |      206 |   662.9 KB | 192 ms | **228.6 ms** |        8.2 ms |          1 |         71 ms |      21 ms |
| 5 years  |    1,006 | 3,233.1 KB | 652 ms | **711.6 ms** |       35.5 ms |          2 |    **502 ms** | **452 ms** |

## Interactions (4× CPU)

| Interaction                         |     1y ms | 1y max LT | 1y TBT |     5y ms | 5y max LT | 5y TBT |
| ----------------------------------- | --------: | --------: | -----: | --------: | --------: | -----: |
| Tab: Today → History (Workouts)     |     184.2 |        64 |     14 | **389.6** |   **253** |    203 |
| History: Workouts → Exercises       |     149.2 |        70 |     20 | **398.0** |   **299** |    249 |
| History: Exercises → Exercise Trend |     115.3 |         0 |      0 | **198.4** |    **97** |     47 |
| Tab: → Plan                         | **214.5** |   **121** |     71 | **282.1** |   **124** |     74 |
| Plan → Open Plan Editor             |      98.9 |         0 |      0 |     115.5 |         0 |      0 |
| Tab: → Settings                     |     105.4 |         0 |      0 |     169.2 |        79 |     29 |
| Tab: → Today                        |     149.9 |        71 |     21 | **548.0** |   **459** |    409 |
| Today → Open Swap Sheet             | **330.4** |         0 |      0 | **443.9** |   **154** |    104 |
| Today → Start Workout               |     160.6 |        70 |     20 | **386.6** |   **220** |    214 |
| Workout: Log Set (tap → UI painted) |     115.7 |         0 |      0 | **263.4** |   **117** |    116 |
| Workout: Log Set (tap → IDB saved)  |     119.0 |         0 |      0 | **266.7** |   **117** |    116 |

## Setup UI (4× CPU)

| Step                                               |       Median | Max long task |    TBT |
| -------------------------------------------------- | -----------: | ------------: | -----: |
| Open final step (`VolumePicker` / `volumeOptions`) | **252.1 ms** |    **175 ms** | 125 ms |
| Build my plan (`generatePlan` → `PlanEditor`)      | **130.8 ms** |     **63 ms** |  13 ms |

## Micro-Benchmarks (Node, unthrottled)

### Cold Planner (`generatePlan` & `volumeOptions`, uncached)

| Scenario                                                        | Median (ms) |
| --------------------------------------------------------------- | ----------: |
| `generatePlan` (balanced, 4d, 60m)                              |       29.32 |
| `generatePlan` (specialize, 6d uneven schedule, flexible, adv)  |       72.22 |
| `volumeOptions` (balanced, 4d, 60m)                             |       49.47 |
| `volumeOptions` (balanced, 4d uneven schedule)                  |      101.63 |
| `volumeOptions` (specialize, 6d uneven schedule, focused, adv)  |      225.64 |
| `volumeOptions` (specialize, 6d uneven schedule, flexible, adv) |  **515.07** |

### Storage, Sync & Derived State

| Operation                                              | 1m (14) | 1y (206) |   5y (1,006) |
| ------------------------------------------------------ | ------: | -------: | -----------: |
| `loadState` (`fake-indexeddb`)                         | 0.74 ms |  6.67 ms | **30.99 ms** |
| `saveState` (`fake-indexeddb`, overwrite)              | 1.52 ms | 15.90 ms | **79.14 ms** |
| `structuredClone(state)`                               | 0.31 ms |  3.81 ms |     19.09 ms |
| `exportData(state)`                                    | 0.44 ms |  4.34 ms |     16.44 ms |
| `importData(json)`                                     | 0.73 ms |  7.45 ms |     35.08 ms |
| `sync.documentOf(state)`                               | 0.52 ms |  5.56 ms |     26.23 ms |
| `sync.sameJson(doc, copy)`                             | 0.20 ms |  1.69 ms |      8.53 ms |
| `sync.uploadBytes(doc)`                                | 0.15 ms |  2.09 ms |      9.88 ms |
| `prescribe` (all slots of 1 day)                       | 0.25 ms |  2.00 ms |     12.14 ms |
| `reviewVolume(state)`                                  | 1.20 ms |  9.22 ms | **52.21 ms** |
| `History` Exercises (`trend` + `comparisonRuns` × all) | 0.96 ms | 14.20 ms | **65.46 ms** |
| `trend` (single exercise)                              | 0.00 ms |  0.04 ms |      0.10 ms |
| `comparisonRuns` (single exercise)                     | 0.01 ms |  0.06 ms |      0.27 ms |
| `usualMinutes` (all 4 days)                            | 0.03 ms |  0.02 ms |      0.02 ms |

## Root Causes Identified

1. **Monolithic bundle & over-bundled fonts/CSS:**
   - One 590 KB JS chunk (172 KB br) and one 111 KB CSS chunk (20 KB br) load on first visit even though Setup step 0 only needs Goals.
   - `Today.tsx`, `progression.ts`, `SessionLog.tsx`, and `session.ts` import tiny helpers (`dayMinutes`, `planWarnings`) through `planner.ts`, pulling the entire 60 KB solver into the main shell.
   - `@simplewebauthn/browser` and all account/sync pages are eagerly loaded.
   - 9 font files (149 KB) include 4 unused non-Latin scripts (`cyrillic`, `greek`, `vietnamese`, `latin-ext`), an inlined `cyrillic-ext` data URL in CSS, and 2 legacy `.woff` files (36 KB) never used by modern browsers.
2. **State validation & saving (`src/storage.ts`, `src/model.ts`):**
   - `exercise(id)` and `storage.ts`'s `exerciseId()` do linear `.find()`/`.some()` scans over the full library on every slot and entry.
   - On **every single save** (every logged set!), `saveState()` synchronously runs `structuredClone(state)` AND validates all 1,006 historical sessions (`checkState`), then inside the IDB transaction reads the entire previous 3.2 MB snapshot and runs `checkState` **a second time** on all 1,006 sessions — blocking the main thread for ~200 ms on 4× CPU _before_ the browser even paints the logged set!
   - `App.tsx` passes `status` (`saving`/`saved`) inside the main `Context`, triggering extra full-tree re-renders on every save transition.
3. **Expensive derived state recomputed on every render (`src/progression.ts`, `src/app/data.ts`, `src/app/History.tsx`, `src/app/Today.tsx`, `src/app/Plan.tsx`):**
   - `Today` (`tabToToday`: **548 ms**, 459 ms long task on 5y) calls `reviewVolume(state)` (52 ms unthrottled → ~210 ms on 4× CPU), `prescribe(slot, state)` for every slot (12 ms → ~50 ms), and `trend(state.history, id).at(-1)` scanning all 1,006 sessions forward per exercise. Inside `progression.ts`, `assess()` calls `state.history.indexOf(session)` in inner loops (`O(N²)`!) and `workFor()` / `matchesPlan()` scan the entire 5-year history for every muscle even though they only care about the current block!
   - `History` Workouts (`tabTodayToHistory`: **390 ms**, 253 ms long task) filters the full history per block (`O(B × N)`) and renders all 1,006 `<li>` rows with fresh `new Intl.DateTimeFormat(...)` calls on every row.
   - `History` Exercises (`historyToExercises`: **398 ms**, 299 ms long task) calls `trend(history, id)` once per exercise (`O(E × N)`), scanning 1,006 sessions ~20+ times, and calls `sameWorkContext` / `comparablePlaces` repeatedly.
   - `Plan` (`tabToPlan`: **214–282 ms**, 124 ms long task even on 1y!) calls `planWarnings(plan)` on every render, which invokes `fitOf(profile)` + `anotherDayHelps(profile)` + `fitOf(lower)` — running the full planner solver multiple times just to display the Plan tab!
   - `Intl.NumberFormat` and `Intl.DateTimeFormat` are re-instantiated on every single `number()` and `dateText()` call!
4. **Planner worst case (`src/planning/search.ts`, `src/planning/fit.ts`, `src/planning/explain.ts`):**
   - `volumeOptions` on a 6-day uneven schedule flexible specialization profile takes **515 ms** on a laptop (~2 seconds on a 4× throttled phone!).
   - `planWarnings` → `shortNote` calls `fitOf({ ...profile, volume: down })` (including `extraFor` + `causesOf`) when it only checks `.solved.short.length`.
   - `search.ts` allocates millions of short-lived arrays/objects (`flatMap`, `filter`, `map`, `Object.fromEntries`, `JSON.stringify`) inside `rate()`, `place()`, `improve()`, and `spreads()`.
