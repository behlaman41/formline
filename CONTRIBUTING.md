# Contributing to Formline

Bug reports, questions and pull requests are welcome. One person decides what goes in, so for anything larger than a fix please open an issue before you write code.

Formline was built by its owner directing AI agents, and the commit trailers say which. You may use such tools too. You are responsible for what you send: understand it, run the checks, and say what you did not verify.

By contributing you agree that your work is published under the [MIT licence](LICENSE), like the rest. The [code of conduct](CODE_OF_CONDUCT.md) applies everywhere in the project.

## Set up

You need Node.js 24 and npm. The browser tests also need Google Chrome.

```sh
git clone https://github.com/behlaman41/formline.git
cd formline
npm ci
npm ci --prefix server
npm run dev
```

The second install is for the server's own packages, which the type check and the server's tests need. `npm run dev` serves the app without accounts and without the service worker. For both, build it and [run the production server](docs/DEPLOY.md#run-the-production-server-locally).

[Architecture](docs/ARCHITECTURE.md) says where things are.

## The checks

GitHub runs these for every pull request, and `main` deploys only when all of them pass.

| Command                                | What it checks                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| `npm run check`                        | Types, in the app and the server                                              |
| `npx vitest run --project src`         | Planner, progression, storage, sync and the rest of the app without a browser |
| `npm run test:server`                  | The server, including its memory use                                          |
| `npm run test:pwa`                     | Install, offline start and updates, in Chrome                                 |
| `npx playwright test --project=chrome` | The production build in Chrome, at phone size                                 |

`npm test` runs all unit tests, the app's and the server's. The workflow also builds the Docker image and tries accounts and sync on it.

The full browser suite is long. While you work, run only what your change affects:

```sh
npx vitest run src/planner.test.ts                              # one unit test file
npx playwright test tests/today.spec.ts --project=chrome        # one browser spec
npx playwright test tests/swap.spec.ts -g "Undo"                # tests by name
```

| If you change                          | Run at least                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `src/planner.ts`, `src/planning/`      | `src/planner*.test.ts`, `src/volume.test.ts` and the sweeps below                                                              |
| `src/progression.ts`, `src/session.ts` | `src/progression*.test.ts`, `src/session.test.ts`, `src/simulation*.test.ts`                                                   |
| `src/builder/`                         | `npx vitest run src/builder`, `tests/builder-*.spec.ts`, `research/review/check.mjs`                                           |
| `src/storage.ts`, `src/sync/`          | `src/storage*.test.ts`, `npx vitest run src/sync`, `tests/backup.spec.ts`, `tests/conflict.spec.ts`, `tests/accounts*.spec.ts` |
| `pwa/`, `src/register.ts`              | `npm run test:pwa`, `tests/offline.spec.ts`, `tests/update.spec.ts`                                                            |
| `server/`                              | `npm run test:server`, `tests/accounts*.spec.ts`, `tests/push.spec.ts`                                                         |
| A screen or shared control             | Its specs in Chrome and WebKit, and look at it at 390 × 844 and 320 × 568                                                      |

Sweeps generate thousands of synthetic plans and check each against the rules:

```sh
node research/programming-v2/check-plans.mjs
node research/programming-v3/check.mjs
node research/volume/check.mjs
node research/review/check.mjs
node research/swaps/check.mjs
```

**WebKit** is not part of the workflow, and Safari is where many of the faults were. The tests use it when Playwright's WebKit is installed (`npx playwright install webkit`), or when `WEBKIT_EXECUTABLE` names one. Passkey tests need Chrome.

**Offline upgrades** from old releases are tested when `FORMLINE_V1_BUILD`, `FORMLINE_V2_BUILD` and `FORMLINE_V3_BUILD` name folders with those builds. They are not published, so these tests are normally skipped.

Never raise `retries` or loosen a test to make it pass. If a test is wrong, fix it and say why.

## What a change should look like

- **Small, with its reason.** One thing per pull request.
- **A fix starts with its cause** and a test that failed before it.
- **Plain words on screen**, short and in the voice the app has.
- **Every screen** works at 320 px wide, with text at 200%, by keyboard, with a screen reader's names, and with reduced motion. Touch targets are at least 44 px. [Design](design/README.md) has the direction and [Building on the foundation](design/v6/building.md) the shared controls to use.
- **Synthetic data only** in tests, screenshots and issues.
- **Old phones count.** `src/compat.test.ts` refuses some newer JavaScript methods.
- **Formatting** follows Prettier's defaults. Format the files you change (`npx prettier --write <file>`) and leave others alone. Some older files are not formatted yet.

### Commits

Say what changes for a person using the app, as an instruction, without a prefix or a full stop. From the history:

> Store a finished workout before its summary shows
>
> Keep Undo clear of the time bar in the plan editor

Use the body for the cause and for what you chose not to do. If an AI tool wrote part of it, keep its `Co-Authored-By` line.

## What needs a discussion first

- A new dependency. The app has four and the server one, on purpose.
- The format of saved logs and backups, the [sync contract](docs/ACCOUNTS.md) or the database. Existing training must keep opening, and an older app may still be in use on another device.
- Training rules and their numbers. They come from [research](research/README.md), so a change needs a source or a stated judgment.
- Anything that sends data somewhere new, or needs a connection to train.
- The look or the arrangement of a screen.

A language model inside the app is not going to be added: every plan, target and suggestion comes from rules that can be read and tested.

## How decisions are recorded

| What                               | Where                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| Product and training decisions     | [.specs/mvp/decisions.md](.specs/mvp/decisions.md)                                   |
| Why a training rule is what it is  | [research/](research/README.md)                                                      |
| Design direction and scorecard     | [design/v6/direction.md](design/v6/direction.md)                                     |
| Accounts, sync, notifications      | [docs/ACCOUNTS.md](docs/ACCOUNTS.md), [docs/NOTIFICATIONS.md](docs/NOTIFICATIONS.md) |
| What was checked, and what was not | [.specs/mvp/validation.md](.specs/mvp/validation.md)                                 |
| What changed for people            | [CHANGELOG.md](CHANGELOG.md), under _Unreleased_                                     |

A change to one of these belongs in the same pull request as the code. Records of finished work, such as the design rounds and the research reports, are not rewritten afterwards.
