# Documentation

## Using and running Formline

| Document                        | For                                                             |
| ------------------------------- | --------------------------------------------------------------- |
| [Guide](GUIDE.md)               | Planning, training, backups, accounts, and how targets are made |
| [Deploying Formline](DEPLOY.md) | Your own copy: setup, sign-ups, backups, rollback, logs         |
| [Support](../SUPPORT.md)        | Where to ask                                                    |
| [Changelog](../CHANGELOG.md)    | What changed                                                    |

## Working on it

| Document                           | For                                                        |
| ---------------------------------- | ---------------------------------------------------------- |
| [Contributing](../CONTRIBUTING.md) | Setup, checks, commit style, what to discuss first         |
| [Architecture](ARCHITECTURE.md)    | The parts, how they fit and where they are                 |
| [Accounts and sync](ACCOUNTS.md)   | The contract between app and server, and the threat model  |
| [Notifications](NOTIFICATIONS.md)  | Who decides what to send, and what happens late or offline |
| [Releasing](RELEASING.md)          | Version numbers and how to make a release                  |
| [Security](../SECURITY.md)         | Reporting a problem, and what is in scope                  |
| [Roadmap](../ROADMAP.md)           | What is open, and how the versions came about              |

## Design and research

| Document                                               | For                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------------- |
| [Design](../design/README.md)                          | Mock-ups beside the screens as they ship, and every direction tried |
| [Direction](../design/v6/direction.md)                 | What each screen and control must be, with the scorecard            |
| [Building on the foundation](../design/v6/building.md) | Shared controls, for work on a screen                               |
| [Look and motion tools](../design/v6/tools/README.md)  | Stills, filmstrips and acceptance gates                             |
| [Research](../research/README.md)                      | Where the training rules come from                                  |

## Records

Formline began with a short brief and a written specification, and was built by AI agents working from them under the owner's direction. These files are how decisions passed from one session to the next. They are kept because they say why things are as they are.

| Document                                                                                                 | What it is                                            |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| [IDEA.md](../IDEA.md)                                                                                    | The first brief                                       |
| [AGENTS.md](../AGENTS.md)                                                                                | Instructions for AI agents working in this repository |
| [Specification](../.specs/mvp/spec.md)                                                                   | Requirements and acceptance criteria                  |
| [Decisions](../.specs/mvp/decisions.md)                                                                  | What was decided, and why                             |
| [Validation](../.specs/mvp/validation.md)                                                                | What was checked for each version, and what was not   |
| [Plan](../.specs/mvp/plan.md), [tasks](../.specs/mvp/tasks.md), [build contract](../.specs/mvp/build.md) | How the first version was built                       |
| [Initial proposal](../.specs/mvp/initial-proposal.md)                                                    | Superseded, kept for the examples in the research     |

`.specs/LICENSE.txt` belongs to the FactoryOS files that folder was started from. Formline's own licence is [LICENSE](../LICENSE).
