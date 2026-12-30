# Architecture

How Formline fits together and where each part is. For the rules of accounts and sync see [ACCOUNTS.md](ACCOUNTS.md), for notifications [NOTIFICATIONS.md](NOTIFICATIONS.md), for running it [DEPLOY.md](DEPLOY.md).

## In short

Formline is a web app that does all its work on the device. The plan, the log and every decision about training are in the browser. A server is optional: it hands out the files, and on a site with accounts it keeps a copy of each person's log for their other devices and sends notifications. It knows nothing about training.

```mermaid
flowchart TB
  subgraph device["The device"]
    screens["Screens<br/>src/app · src/setup · src/builder<br/>src/workout · src/account"]
    rules["Training rules, pure functions<br/>planner · builder review<br/>progression · session"]
    storage["src/storage.ts<br/>one state, checked on every read and write"]
    idb[("IndexedDB")]
    sync["src/sync · src/push"]
    worker["Service worker, pwa/sw.js<br/>offline files, updates, notifications"]
    screens <--> rules
    screens --> storage --> idb
    storage <--> sync
    worker -. "serves the app" .-> screens
  end
  subgraph server["server/, optional"]
    files["Static files"]
    api["/api: passkeys, sync, push"]
    db[("SQLite")]
    api --> db
  end
  files --> worker
  sync <--> api
  api -. "Web Push, through the browser's push service" .-> worker
```

Four choices shape the rest:

- **Local first.** No screen of a workout waits for the network. Sync is something that happens to the log afterwards.
- **One state.** The plan, the block, the open workout and the history are one immutable value, `State` in [src/model.ts](../src/model.ts). Rules take it and return a new one. It is saved, backed up and synced whole.
- **Rules, not a model.** Plans, targets and suggestions come from deterministic code. The same input gives the same answer, and the answer says why.
- **Few dependencies.** The app uses React, React DOM, Lucide's icons and a small passkey helper. The server uses one passkey library and Node itself, SQLite included. Styles are plain CSS. There is no state library, router, CSS framework or server framework.

## The parts

### Library

[src/library.ts](../src/library.ts) lists 76 exercises with their muscle, equipment, rep range and weight step. [src/movements.ts](../src/movements.ts) adds what the planner has to know about them: the movement, what else they train, what they need, and which should not come before which. These are coaching judgments and marked as such.

### Planner

`generatePlan` in [src/planner.ts](../src/planner.ts) turns a `Profile` (goal, priorities, days, minutes, equipment, volume) into a `Plan`. The work is in [src/planning/](../src/planning/):

| File                   | Does                                                                        |
| ---------------------- | --------------------------------------------------------------------------- |
| `dose.ts`, `levels.ts` | How many sets a muscle should get, how long they take, volume levels        |
| `search.ts`            | Flexible weeks: tries layouts and compares them by a fixed list of criteria |
| `focused.ts`           | Focused weeks: push, pull and legs first, then days for the priorities      |
| `solve.ts`             | Runs one of the two and never gives a higher volume level fewer sets        |
| `calendar.ts`          | Weekdays, and which workouts fall on days in a row                          |
| `fit.ts`               | Why something did not fit, and how many minutes would be enough             |
| `explain.ts`           | Names, reasons and warnings in words                                        |

It runs in a web worker during setup ([src/setup/planner.worker.ts](../src/setup/planner.worker.ts)), so the screen keeps answering.

### Builder and review

[src/builder/](../src/builder/) is for people who make their own split. `model.ts` holds the draft and every edit to it as pure functions. The draft is kept in local storage by `storage.ts`, one per owner, apart from the log, and it reaches the live plan only when it is saved.

Two things comment on a draft, and both only suggest. `observations.ts` names single facts, such as a repeated lift, as you go. `review.ts` looks at the whole week when asked, joins what is too much with what is too little, and offers edits that can be undone. `room.ts` searches for a way to fit more work for a muscle and shows its cost.

### Session and progression

[src/session.ts](../src/session.ts) is the life of a block: `fresh`, `start`, `finish`, `decide`, `nextBlock`. The next workout is the next unfinished one in the plan. The calendar never moves it, so nobody falls behind.

[src/progression.ts](../src/progression.ts) decides what comes next. `prescribe` gives the target for one exercise from comparable earlier sessions, with its reason. `reviewVolume` offers a set more or fewer, which only counts once the person accepts it. When a workout starts, its targets are copied into it, so what was planned and what was done stay apart.

`src/engine/` is older progression code from an earlier project. The app does not use it. It stays, with its tests, as a reference for the comparison in [research](../research/hypertrophy/05-existing-logic.md).

### Storage

[src/storage.ts](../src/storage.ts) is the only way to the log. It keeps one record in IndexedDB and checks everything against one set of rules, whether it comes from the disk, a backup file or the server. Each save has a revision, so a window with an older log cannot overwrite a newer one. A log that cannot be read is put aside and offered as a download, never thrown away. [src/app/saver.ts](../src/app/saver.ts) writes one change at a time and always ends on the newest.

A backup file, a synced document and the stored log hold the same data and pass the same checks.

### Screens

[src/App.tsx](../src/App.tsx) loads the state and shows a screen for the address after `#` ([src/app/route.ts](../src/app/route.ts)), which also works offline and after a reload. The folders follow the screens: `app` (Today, History, Plan, Settings), `setup`, `builder`, `workout`, `account`, `push`. Shared controls are in `src/ui/`, and [Building on the foundation](../design/v6/building.md) explains them.

### Service worker and updates

[pwa/plugin.ts](../pwa/plugin.ts) runs at the end of a build and writes the list of all files, each with its hash, into [pwa/sw.js](../pwa/sw.js). The worker downloads a version completely or not at all, so a half-finished deploy cannot be installed. Open windows keep the version they started with. [src/app/update.ts](../src/app/update.ts) decides when to look for a new version and when opening it cannot lose anything.

The worker does not handle requests to `/api` or `/healthz`.

### Sync

[src/sync/](../src/sync/) follows the contract in [ACCOUNTS.md](ACCOUNTS.md). `run.ts` decides each step and `link.ts` holds the rules for what may be written. Both are pure. `engine.ts` does what they say: requests, timers, and locks between windows. The rules are checked again inside the IndexedDB transaction that writes, so they hold whatever changed in between.

Logs are never merged. If two devices changed apart from each other, the app asks which log to keep, and keeps the other as a copy.

### Server

[server/](../server/) is a Node program without a build step: Node runs the TypeScript directly. `api.ts` lists every endpoint and who may use it. `app.ts` and `router.ts` handle requests, `static.ts` serves the built app, `db.ts` holds the schema and its migrations, `sync.ts` checks that an upload is valid JSON with a version number and stores it, without looking at the training in it, `push.ts` delivers notifications, and `ops.ts` is the operator's command line for backups and restores.

One process and one SQLite file on one volume, for a small number of people. There is no second machine to fall back on, and the [threat model](ACCOUNTS.md#threat-model) says what else is not covered.

A site without this server, such as any static file host, gives the same app without accounts.

## What happens when a set is logged

1. The workout screen makes a new `Session` with the set in it. The screen changes at once.
2. The saver writes the whole state to IndexedDB. If that fails, a notice stays until it works.
3. On a device with an account, the log now differs from the last uploaded revision. A run is scheduled for a quiet moment, or right after the workout.
4. If the rest timer's notification is on, the server is told when the rest ends.
5. When the workout is finished, the next one in the queue moves up, and its targets are worked out from the new history.

Steps 3 and 4 can fail or wait for days. The others do not depend on them.

## How it is tested

| Where                                    | What                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| `src/**/*.test.ts`                       | Rules, storage against a fake IndexedDB, and simulations of whole training blocks   |
| `src/sync/fuzz.test.ts`, `model.test.ts` | Random edits, failures, restores and account changes on several devices and windows |
| `research/*/check*.mjs`                  | Sweeps over thousands of synthetic profiles                                         |
| `server/**/*.test.ts`                    | The API, limits, separation of accounts, and memory use                             |
| `pwa/verify.mjs`                         | Installing, offline use and updates, with small stand-in releases                   |
| `tests/*.spec.ts`                        | The production build in Chrome and WebKit at phone size                             |
| `design/v6/tools/`                       | How screens look and move: stills, filmstrips and the acceptance gates              |

[Contributing](../CONTRIBUTING.md#the-checks) has the commands.
