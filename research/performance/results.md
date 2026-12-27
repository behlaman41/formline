# Formline performance: before and after

Measured with [`measure.mjs`](./measure.mjs) (`node research/performance/measure.mjs --runs 5`). Before is commit `bd89405` ([`baseline.json`](./baseline.json)); after is the build that shipped ([`after.json`](./after.json)).

- Chrome, phone viewport 390×844, **4× CPU slowdown**. First visit on Slow 4G (1.6 Mbps, 150 ms round trip). Repeat launches offline, from the service worker's cache.
- Every timing is the median of 5 runs. "Long task" is the longest single stretch the page could not respond.
- Not measured on a real phone.

## What shipped, and what did not

The gains below come from doing less work: checking saved data without copying it, single passes over the log instead of repeated ones, and a quicker plan search. Every plan, prescription and volume offer is unchanged; an old-against-new comparison over tens of thousands of generated profiles and logs found no difference.

Splitting the script into several files was tried and dropped. It made the first visit about 0.3 s quicker (1,370 ms against 1,708 ms) and nothing else measurably faster, and it added a failure the single file cannot have: a part that fails to download leaves a screen that cannot open, and Safari does not recover without a reload. So the first visit is no faster than before.

## Size

|                       |              Before |               After |
| --------------------- | ------------------: | ------------------: |
| Script (raw / Brotli) | 598.1 KB / 175.5 KB | 628.6 KB / 184.0 KB |
| Styles (raw / Brotli) |  110.8 KB / 19.8 KB |  107.3 KB / 17.2 KB |
| Fonts (files / bytes) |        9 / 149.3 KB |        8 / 115.3 KB |
| Everything, Brotli    |            380.0 KB |            351.7 KB |

## First visit (Slow 4G)

|                                          |     Before |      After |
| ---------------------------------------- | ---------: | ---------: |
| First paint                              |   1,632 ms |   1,688 ms |
| Setup screen usable                      | 1,672.5 ms | 1,769.9 ms |
| Downloaded for the page                  |   196.6 KB |   201.4 KB |
| Downloaded in all, with the offline copy |   573.0 KB |   550.2 KB |

## Opening the app again (offline)

| Log                     |   Before |    After | Faster by | Longest task before | after |
| ----------------------- | -------: | -------: | --------: | ------------------: | ----: |
| 1 month, 14 workouts    | 145.5 ms | 131.3 ms |     1.11× |                0 ms |  0 ms |
| 1 year, 206 workouts    | 228.6 ms | 147.8 ms |     1.55× |               71 ms |  0 ms |
| 5 years, 1,006 workouts | 711.6 ms | 202.9 ms |     3.51× |              502 ms |  0 ms |

## Moving around, 1 year, 206 workouts

|                          |   Before |    After | Faster by | Longest task before | after |
| ------------------------ | -------: | -------: | --------: | ------------------: | ----: |
| Today → History          | 184.2 ms | 151.7 ms |     1.21× |               64 ms |  0 ms |
| History → Exercises      | 149.2 ms |  98.3 ms |     1.52× |               70 ms |  0 ms |
| Exercises → one exercise | 115.3 ms |    99 ms |     1.16× |                0 ms |  0 ms |
| → Plan                   | 214.5 ms |   149 ms |     1.44× |              121 ms | 64 ms |
| Plan → editor            |  98.9 ms |  99.6 ms |     0.99× |                0 ms |  0 ms |
| → Settings               | 105.4 ms |  93.5 ms |     1.13× |                0 ms |  0 ms |
| → Today                  | 149.9 ms |  98.9 ms |     1.52× |               71 ms |  0 ms |
| Open the swap sheet      | 330.4 ms | 311.8 ms |     1.06× |                0 ms |  0 ms |
| Start workout            | 160.6 ms | 127.8 ms |     1.26× |               70 ms |  0 ms |
| Log a set, until shown   | 115.7 ms |  80.2 ms |     1.44× |                0 ms |  0 ms |
| Log a set, until saved   |   119 ms |  82.5 ms |     1.44× |                0 ms |  0 ms |

## Moving around, 5 years, 1,006 workouts

|                          |   Before |    After | Faster by | Longest task before |  after |
| ------------------------ | -------: | -------: | --------: | ------------------: | -----: |
| Today → History          | 389.6 ms | 258.4 ms |     1.51× |              253 ms | 126 ms |
| History → Exercises      |   398 ms | 132.8 ms |     3.00× |              299 ms |   0 ms |
| Exercises → one exercise | 198.4 ms | 132.3 ms |     1.50× |               97 ms |   0 ms |
| → Plan                   | 282.1 ms | 213.9 ms |     1.32× |              124 ms |  70 ms |
| Plan → editor            | 115.5 ms |  98.7 ms |     1.17× |                0 ms |   0 ms |
| → Settings               | 169.2 ms | 141.9 ms |     1.19× |               79 ms |  52 ms |
| → Today                  |   548 ms | 115.7 ms |     4.74× |              459 ms |   0 ms |
| Open the swap sheet      | 443.9 ms | 302.8 ms |     1.47× |              154 ms |   0 ms |
| Start workout            | 386.6 ms | 183.6 ms |     2.11× |              220 ms |  67 ms |
| Log a set, until shown   | 263.4 ms | 131.4 ms |     2.00× |              117 ms |  67 ms |
| Log a set, until saved   | 266.7 ms | 133.4 ms |     2.00× |              117 ms |  67 ms |

## Setup

|                    |   Before |    After | Faster by | Longest task before | after |
| ------------------ | -------: | -------: | --------: | ------------------: | ----: |
| Open the last step | 252.1 ms | 154.7 ms |     1.63× |              175 ms | 90 ms |
| Build my plan      | 130.8 ms | 114.7 ms |     1.14× |               63 ms |  0 ms |

## The work itself (Node, no slowdown)

|                                        |       Before |    After | Faster by |
| -------------------------------------- | -----------: | -------: | --------: |
| `generatePlan_balanced4_cold`          |      29.3 ms |  12.5 ms |     2.34× |
| `generatePlan_spec6SchedFlex_cold`     |      72.2 ms |    29 ms |     2.49× |
| `volumeOptions_balanced4_cold`         |      49.5 ms |  18.9 ms |     2.61× |
| `volumeOptions_balanced4Sched_cold`    |     101.6 ms |  48.4 ms |     2.10× |
| `volumeOptions_spec6SchedFocused_cold` |     225.6 ms | 130.8 ms |     1.73× |
| `volumeOptions_spec6SchedFlex_cold`    |     515.1 ms | 164.2 ms |     3.14× |
| 5 years: `loadStateMs`                 |        31 ms |  23.9 ms |     1.30× |
| 5 years: `saveStateMs`                 |      79.1 ms |  66.6 ms |     1.19× |
| 5 years: `structuredCloneMs`           |      19.1 ms |  19.2 ms |     1.00× |
| 5 years: `exportDataMs`                |      16.4 ms |  10.8 ms |     1.52× |
| 5 years: `importDataMs`                |      35.1 ms |  24.1 ms |     1.46× |
| 5 years: `syncDocumentOfMs`            |      26.2 ms |  15.3 ms |     1.71× |
| 5 years: `syncSameJsonMs`              |       8.5 ms |   6.6 ms |     1.30× |
| 5 years: `syncUploadBytesMs`           |       9.9 ms |   9.3 ms |     1.06× |
| 5 years: `prescribeDayMs`              |      12.1 ms |   1.6 ms |     7.73× |
| 5 years: `reviewVolumeMs`              |      52.2 ms |   0.1 ms | over 100× |
| 5 years: `reviewVolumeQualifyingMs`    | not measured |   7.4 ms |           |
| 5 years: `allExercisesTrendMs`         |      65.5 ms |   2.2 ms |    30.17× |

`reviewVolumeMs` uses a log whose answers never qualify a muscle for a change, so it measures only the early way out. `reviewVolumeQualifyingMs` is the same log with answers that do qualify; an independent run of that case, on a busy machine, measured about 105 ms before and 19 ms after.
