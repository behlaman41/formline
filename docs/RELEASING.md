# Releasing

Every push to `main` that passes its checks is live a few minutes later. A release does not deploy anything. It gives a state of `main` a number, a date and notes that a person can read.

## Numbers

`0.MINOR.PATCH`, following [Semantic Versioning](https://semver.org/) as far as it fits an app that nobody imports:

- **MINOR** when people can do something they could not before, or a screen works differently.
- **PATCH** for fixes only.
- **1.0.0** once the checks still open on real phones are done: see [the roadmap](../ROADMAP.md#open).
- From 1.0.0 on, **MAJOR** is for a change that an older app or an older backup cannot follow. That should not happen. Older backups are expected to open.

The app itself does not show the number. `/healthz` reports the commit, which is exact.

## The first tags

0.1.0 to 0.3.0 are older than the repository and cannot be tagged.

| Tag      | Commit    | State                                          |
| -------- | --------- | ---------------------------------------------- |
| `v0.4.0` | `de277d3` | Hosting and volume levels                      |
| `v0.5.0` | `1440738` | Accounts, sync, swapping an exercise           |
| `v0.6.0` | `6227ef3` | Reworked screens, notifications, updates       |
| `v0.7.0` | `26bf445` | The split builder                              |
| `v0.8.0` | `15c7ff4` | The day-by-day flow and the review of the week |

## Making one

1. In [CHANGELOG.md](../CHANGELOG.md), move what is under _Unreleased_ to a new heading with the number and the date, and update the links at the end.
2. Merge that to `main` and wait until the site reports the commit (`curl https://formline.fly.dev/healthz`).
3. Tag that commit and push the tag. An annotated tag keeps its own date and message.

   ```sh
   git tag -a v0.9.0 -m "Formline 0.9.0" <commit>
   git push origin v0.9.0
   ```

4. Create the release on GitHub from the tag, with the changelog section as its text.
