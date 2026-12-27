# Deploying Formline

Formline runs on Fly.io in Singapore as one small machine that serves the built app over HTTPS. Every push to `main` deploys after its checks pass. The site address is `https://<app>.fly.dev`, where `<app>` is the name in [fly.toml](../fly.toml).

Choose the app name before anyone uses the site. Training data lives in each browser under this address, so a later rename means exporting and restoring backups.

## First-time setup

You need the [Fly CLI](https://fly.io/docs/flyctl/install/), the [GitHub CLI](https://cli.github.com/), a Fly account with billing set up, and this repository on GitHub. Run these from the project directory.

1. Sign in to both.

   ```sh
   fly auth login
   gh auth login
   ```

2. Create the app. Names are shared by all of Fly. If `formline` is taken, choose another, change `app` in `fly.toml` and use the new name in every command below.

   ```sh
   fly apps create formline
   ```

3. Create a deploy token and store it as a GitHub secret. The token only works for this app. This passes it straight to GitHub without showing it.

   ```sh
   fly tokens create deploy --app formline --expiry 8760h | gh secret set FLY_API_TOKEN
   ```

   It expires after a year. Run the same command again to replace it.

4. Deploy by pushing to `main`, then follow the run.

   ```sh
   git push origin main
   gh run watch
   ```

5. Check the result. `commit` should match `git rev-parse HEAD`.

   ```sh
   curl https://formline.fly.dev/healthz
   fly machine list --app formline
   ```

   There should be exactly one machine. If there are two, someone deployed without `--ha=false`. Remove one with `fly scale count 1 --app formline`.

## How automatic deploys work

[The workflow](../.github/workflows/deploy.yml) checks every pull request and every push to `main`. It runs the type checks, unit and server tests, browser tests in Chrome, and builds and starts the production image. WebKit is not tested there, so run `npx playwright test` locally with WebKit before risky interface changes.

On `main`, a deploy follows if everything passes. Fly builds the image on its own builder and must see `/healthz` answer before the release succeeds. The workflow then checks that the public site reports the new commit. Runs on `main` wait for each other, so two deploys never overlap.

People with the app installed get the new version the next time they open it after it has downloaded. An open workout is never interrupted.

To deploy by hand, use the same command as the workflow. It deploys the files in your working directory, so commit first.

```sh
fly deploy --remote-only --ha=false --build-arg COMMIT_SHA="$(git rev-parse HEAD)"
```

## Roll back

Find the image of the last good release and deploy it again. Nothing is rebuilt.

```sh
fly releases --app formline --image
fly deploy --app formline --ha=false --image <image from the list>
```

Then revert the bad commit on `main`. Otherwise the next push deploys it again.

## Logs and status

```sh
fly logs --app formline
fly status --app formline
fly checks list --app formline
```

The server logs one line per request with the method, path, status and duration. It leaves out query strings and visitor addresses.

The machine stops when nobody is using the site and starts on the next request, so `stopped` is normal and the first visit after a quiet period is slower. Installed apps open from their offline copy and do not wait for it.

## Run the production server locally

```sh
npm run build
npm start
```

This serves `dist` on port 8080. Set `PORT` to change it, and `HOST=127.0.0.1` to keep it off your network.

## Not there yet

- **Accounts.** Every path under `/api` answers 404. Data stays in the browser, and backups are manual.
- **Database.** There is no volume. When SQLite arrives, the app needs exactly one machine that stays on. The comments in `fly.toml` say what to change.
- **Custom domain.** Moving to one later changes the site address, so the same backup and restore applies.
