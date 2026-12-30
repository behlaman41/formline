# Security

## Supported version

Only the newest commit on `main`, which is what [formline.fly.dev](https://formline.fly.dev) runs. There are no maintained older releases. If you run your own copy, update it to `main` first and see whether the problem is still there.

## Reporting a problem

Use GitHub's private form: [Report a vulnerability](https://github.com/behlaman41/formline/security/advisories/new). Please do not open a public issue or pull request for it.

Say what someone could do with it, the steps, and the commit or date you tested. `https://formline.fly.dev/healthz` reports the commit that is running.

One person maintains Formline, so there is no promised response time. You will get an answer in the report, and credit in the advisory if you want it. There is no bounty.

## In scope

- The server in `server/`: accounts, passkeys, sessions, invites and recovery links, sync, notifications
- The app in `src/` and the service worker in `pwa/`, above all anything that shows, changes or loses another person's training
- The image and the deploy: `Dockerfile`, `fly.toml` and `.github/workflows/`

[Accounts and sync](docs/ACCOUNTS.md#threat-model) lists what the design is meant to withstand, and what it knowingly does not cover. The second list matters here: for example, backed-up training is not end-to-end encrypted, so whoever runs a server can read it. A way around something in the first list is a security problem. Something in the second list is a known limit, and an idea for it is welcome as an ordinary issue.

## Please do not

- Test on the public site with other people's accounts, with many requests, or by filling its places. It is one small machine. [Run the server locally](docs/DEPLOY.md#run-the-production-server-locally) instead. It needs no cloud account.
- Report missing headers or outdated packages from a scanner without a way they can be used against Formline.
