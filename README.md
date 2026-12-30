# Formline

[![Check and deploy](https://github.com/behlaman41/formline/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/behlaman41/formline/actions/workflows/deploy.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-3a5a49)](LICENSE)

**A workout planner and log that works without a connection.** Formline is for people who train to build muscle. It makes a weekly plan from your goal, time and equipment, or helps you build your own, and turns what you log into the next targets, with the reason for each one.

It is a web app that you install on your phone. Your training is stored on the device. An account is only there to back it up and bring it to your other devices.

<p>
  <img src="docs/images/app/today.webp" width="24%" alt="Today: the next workout, Upper, with five exercises, their sets and weights, and a Start button.">
  <img src="docs/images/app/workout.webp" width="24%" alt="A workout: the first of four bench press sets is logged, a rest timer runs, and weight and reps are set with large controls.">
  <img src="docs/images/app/builder-week.webp" width="24%" alt="The split builder: a week of four days with their minutes and the direct sets for each muscle.">
  <img src="docs/images/app/history-trend.webp" width="24%" alt="History: the total work of one exercise over three workouts, as a line, with every set below.">
</p>

<sub>The current app with made-up training data. The app has a light theme only. More screens, beside the mock-ups they came from, are in [Design](design/README.md).</sub>

## What it does

- **Plans from your goal.** Balanced growth, specialization or maintenance, for 2 to 6 days and the minutes you have, on fixed weekdays or in any order. It says what did not fit and why.
- **Lets you build your own split.** Pick lifts with time and weekly sets in view. A review looks over your week when you ask, names one thing at a time with its reason, and offers a change you can undo.
- **Logs quickly.** Weight, reps and reps in reserve with one hand, a rest timer, uneven sides, and swapping an exercise for today or for good.
- **Moves you forward carefully.** Reps before weight, a hold when the evidence is thin, and extra sets only when you accept them. After the building weeks comes a lighter one. A missed day is not a debt: the next workout simply waits.
- **Shows your history** by workout and by exercise.
- **Works offline**, also when you open it, and updates itself when nothing can be lost.
- **Syncs between devices** if the site has accounts. You sign in with a passkey: no password, no e-mail. If two devices disagree, it asks which log to keep.
- **Reminds you**, if you turn it on, when a rest is over or a workout is due.

Weights are in kilograms and the app is in English. Formline is not medical advice. It is independent, takes ideas from published RP Hypertrophy principles, and has no affiliation with RP.

## Try it

**[formline.fly.dev](https://formline.fly.dev)** is the owner's own copy. It asks for an account, which is a name and a passkey, and has room for a limited number of people. Open it on your phone and add it to the home screen.

To look around without an account, run it on your computer.

## Run it locally

You need [Node.js](https://nodejs.org) 24.

```sh
git clone https://github.com/behlaman41/formline.git
cd formline
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Open <http://127.0.0.1:4173>. This copy has no accounts, and your training stays in that browser at that address. Another port or browser starts empty. On a Mac, double-clicking `Open Formline.command` does the same.

For work on the code, `npm run dev` reloads as you edit. For accounts and sync, start the production server instead, as [Deploying Formline](docs/DEPLOY.md#run-the-production-server-locally) describes.

The [guide](docs/GUIDE.md) goes through the first session, building a split, backups and accounts.

## Test it

```sh
npm ci --prefix server
npm run check
npm test
npm run test:pwa
npx playwright test --project=chrome
```

These are types, unit tests, offline and update tests, and the browser suite, which is long. The last two use your installed Google Chrome. [Contributing](CONTRIBUTING.md#the-checks) shows how to run only what a change affects.

## Deploy your own

Formline without accounts is a folder of static files: serve the contents of `dist` over HTTPS from any host.

With accounts it is one small Node server and a SQLite file. The repository has a [Dockerfile](Dockerfile), a [Fly.io configuration](fly.toml) and a workflow that deploys `main` once its checks pass. [Deploying Formline](docs/DEPLOY.md) covers setup, sign-ups, backups and rollback. Choose your own app name in `fly.toml` first. Whoever runs a server can read the training that is backed up to it.

## How it is built

- **Local first.** The plan, the log and all decisions are on the device, in IndexedDB. No step of a workout waits for the network.
- **Rules you can read.** There is no language model in the app. Plans, targets and suggestions come from deterministic code, with sources and judgments in [research](research/README.md). The same log always gives the same answer.
- **Little to depend on.** React, TypeScript and plain CSS, a service worker written by hand, and a server on Node's own HTTP and SQLite. Four runtime packages in the app, one on the server.
- **Tested where it matters.** Thousands of synthetic plans are checked against the rules, sync is tested with random failures on several devices, and the browser tests run the real production build.

[Architecture](docs/ARCHITECTURE.md) explains the parts and where they are. Formline was made by one person directing AI agents, which the commit history shows. The [records](docs/README.md#records) say how.

## Documentation

|                                                                               |                                                      |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| [Guide](docs/GUIDE.md)                                                        | Using the app                                        |
| [Deploying](docs/DEPLOY.md)                                                   | Running your own copy                                |
| [Architecture](docs/ARCHITECTURE.md)                                          | How it works inside                                  |
| [Accounts and sync](docs/ACCOUNTS.md), [notifications](docs/NOTIFICATIONS.md) | The contracts between app and server                 |
| [Design](design/README.md)                                                    | Mock-ups, final screens and how one became the other |
| [Research](research/README.md)                                                | Where the training rules come from                   |
| [Changelog](CHANGELOG.md), [roadmap](ROADMAP.md)                              | What changed, and what is open                       |

[All documents](docs/README.md)

## Contributing

Bug reports, questions and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) has the setup, the checks and what to discuss first. Report security problems [privately](SECURITY.md). [Support](SUPPORT.md) says where to ask for help.

## Licence

[MIT](LICENSE). The packages and fonts in the built app keep their own licences, listed in [third-party notices](public/third-party-notices.txt).
