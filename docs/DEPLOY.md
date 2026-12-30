# Deploying Formline

Formline runs on Fly.io in Singapore as one small machine. It serves the built app over HTTPS and keeps accounts and synced data in a SQLite file on a Fly volume. [ACCOUNTS.md](ACCOUNTS.md) describes that part. Every push to `main` deploys after its checks pass. The site address is `https://<app>.fly.dev`, where `<app>` is the name in [fly.toml](../fly.toml).

Choose the app name before anyone uses the site. Training data lives in each browser under this address, and passkeys only work for it. See [Moving to another address](#moving-to-another-address).

> **For your own copy:** the commands use the owner's names. Replace `formline` with your app name and `behlaman41` with your GitHub account, and change `app` and `APP_ORIGIN` in [fly.toml](../fly.toml). In a fork, pushes to `main` run the same workflow, and its last job fails until you have set up Fly.io and the `FLY_API_TOKEN` secret below. The checks do not need them.

> **Before pushing the first commit with accounts:** the volume must exist. Do [Turning on accounts](#turning-on-accounts) first. Without the volume the workflow stops before deploying, and the site keeps running the previous version.

## First-time setup

You need the [Fly CLI](https://fly.io/docs/flyctl/install/), the [GitHub CLI](https://cli.github.com/), a Fly account with billing set up, and this repository on GitHub. Run these from the project directory.

1. Sign in to both.

   ```sh
   fly auth login
   gh auth login
   ```

   If `gh` is signed in to more than one GitHub account, name the one that owns this repository in every command, as below. That leaves the active account alone, which other work may rely on. `gh auth status` lists the accounts.

2. Create the app. Names are shared by all of Fly. If `formline` is taken, choose another, change `app` in `fly.toml` and use the new name in every command below.

   ```sh
   fly apps create formline
   ```

3. Create a deploy token and store it as a GitHub secret. The token only works for this app. This passes it straight to GitHub without showing it.

   ```sh
   fly tokens create deploy --app formline --expiry 8760h | GH_TOKEN=$(gh auth token --user behlaman41) gh secret set FLY_API_TOKEN
   ```

   It expires after a year. Run the same command again to replace it.

4. Create the volume and the bootstrap secret: steps 1 to 3 of [Turning on accounts](#turning-on-accounts).

5. Deploy by pushing to `main`, then follow the run.

   ```sh
   git push origin main
   GH_TOKEN=$(gh auth token --user behlaman41) gh run list --branch main --limit 1
   GH_TOKEN=$(gh auth token --user behlaman41) gh run watch <run id> --exit-status
   ```

6. Check the result. `commit` should match `git rev-parse HEAD`.

   ```sh
   curl https://formline.fly.dev/healthz
   fly machine list --app formline
   ```

   There should be exactly one machine. If there are two, someone deployed without `--ha=false`. Find the one with the volume in `fly volumes list --app formline` and destroy the other with `fly machine destroy <machine id>`. Do not use `fly scale count 1`, which may remove the wrong one.

## Turning on accounts

Do this once, in this order. Steps 1 to 3 come **before** the push. They do not change the running site.

1. Create the volume, in the same region as the app. Create exactly one. It is encrypted, holds 1 GB and keeps daily snapshots for 30 days. `--yes` accepts the warning that one volume means one copy, which is what the backups below are for.

   ```sh
   fly volumes create formline_data --app formline --region sin --size 1 --snapshot-retention 30 --yes
   fly volumes list --app formline
   ```

2. Make the bootstrap token. It lets one person create the first account, which becomes the admin. Keep this terminal open, because step 5 needs the token.

   ```sh
   BOOTSTRAP_TOKEN=$(openssl rand -hex 32)
   ```

3. Store it for the next deploy. `--stage` leaves the running machine alone. The only other secrets are those for [notifications](#notifications), which can wait.

   ```sh
   printf %s "$BOOTSTRAP_TOKEN" | fly secrets set --app formline --stage BOOTSTRAP_TOKEN=-
   fly secrets list --app formline
   ```

4. Note the image that is running now, for a [rollback](#roll-back). Then push to `main` and wait for the deploy.

   ```sh
   fly releases --app formline --image
   git push origin main
   GH_TOKEN=$(gh auth token --user behlaman41) gh run list --branch main --limit 1
   GH_TOKEN=$(gh auth token --user behlaman41) gh run watch <run id> --exit-status
   curl -i https://formline.fly.dev/api/session
   ```

   The last command should answer `401` with `{"error":"signed_out"}`.

   A volume cannot be attached to an existing machine. So this one deploy first **destroys the old machine and then launches a new one** with the volume. The site is unreachable in between. Installed apps keep working. If the launch fails, there is no machine at all, and the site stays down until a deploy succeeds: read the error, fix it and deploy again, or deploy the image you noted as described under [Roll back](#roll-back). Later deploys update the machine in place.

5. Open the bootstrap link on your own phone or computer, choose a name and save the passkey. This needs a version of the app that has the join screen. If the browser part has not been released yet, stop here and continue when it has.

   ```sh
   echo "https://formline.fly.dev/#/join/$BOOTSTRAP_TOKEN"
   ```

   Treat the link as a password until you have used it. It stops working for good as soon as the first account exists.

6. Remove the token. This restarts the machine.

   ```sh
   fly secrets unset --app formline BOOTSTRAP_TOKEN
   unset BOOTSTRAP_TOKEN
   ```

   A token left behind no longer works, not even if every account is deleted, but it has no business being there.

7. Add a second passkey from another device or password manager, so that losing one does not lock you out. Then take a [backup](#backups) and check that it downloads.

## Who can sign up

Anyone who opens the site can create an account, up to 50 accounts. They are ordinary accounts: only an admin sees the list of people, and nobody sees anyone else's training in the app. Nobody can sign up before the first admin has joined.

- **Switch it off or on** under **Settings → Invites and people → Anyone can create an account**, which asks for your passkey, or with `ops.ts sign-ups off`. It applies at once. Everyone who has an account keeps it.
- **The cap** is `MAX_ACCOUNTS` under `[env]` in `fly.toml`. Change it there and deploy. Lowering it removes nobody.
- **Invite links always work**, also when sign-ups are off or the cap is reached. An invited person can take the site past the cap, and counts towards it.
- **Limits:** 10 accounts can be made in any 24 hours, all together. That is counted in the database (`server/sign-ups.ts`). One address can also make only 5 a day and start 20 an hour, and everyone together can start 200 an hour (`server/limits.ts`), but **do not rely on those**: they are kept in memory and start again at every restart, and the machine stops whenever it is quiet. Invites are not held up by any of them.

**The volume is large enough for all of them.** An account can store at most 12 MB, with its earlier copies, so 50 full accounts take 600 MB of the 1 GB. [What bounds the volume](#what-bounds-the-volume) has the whole sum. If you raise `MAX_ACCOUNTS`, or invite many people past it, keep `MAX_ACCOUNTS` × 12 MB below 600 MB or make the volume larger. [How large a log gets](ACCOUNTS.md#how-large-a-log-gets) has the measurements behind this.

### When strangers sign up

They cannot see anyone's training, and what they can store is bounded: see [What bounds the volume](#what-bounds-the-volume). What they can do is take the places, at most 10 a day, until the site is full. Invites still work then.

1. Switch sign-ups off:

   ```sh
   fly ssh console --app formline -C "node /app/server/ops.ts sign-ups off"
   ```

2. Look at who is there. `audit` shows `account_signed_up` for everyone who came without an invite, and so does **Settings → Invites and people**.

   ```sh
   fly ssh console --app formline -C "node /app/server/ops.ts accounts"
   fly ssh console --app formline -C "node /app/server/ops.ts audit"
   ```

3. Delete the accounts you do not want with `ops.ts delete <account id>`. That removes their data and signs them out, and cannot be undone. Go by the ID, not the name: anyone can choose any name. The training on their own devices stays. The room they took is used again at once.
4. Invite people by link from then on, or switch sign-ups on again later. Deleting accounts does not reset the 10 a day.

While sign-ups are off or the site is full, a device that already holds training opens without an account and says that nothing is backed up.

A restore brings the switch back as it was in the backup, and a backup from before the switch existed has it on. `restore` tells you if you had turned it off since.

## Notifications

The end of a rest and workout reminders, both off until someone turns them on. [NOTIFICATIONS.md](NOTIFICATIONS.md) says how they work. Without the first secret below the app does not mention them.

> **Take a [backup](#backups) before the first deploy that has them.** It changes the database from schema 3 to 4 by adding three tables. That is quick and touches nothing that is there, but an older build refuses to open the database afterwards. So you [cannot roll back](#roll-back) past it without that backup.

### Turn them on

1. Make the signing key and store it on Fly. `--stage` waits for the next deploy. Keep a copy in your password manager: with a new key, every device has to open the app once before it gets anything again.

   ```sh
   VAPID_PRIVATE_KEY=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')
   printf %s "$VAPID_PRIVATE_KEY" | fly secrets set --app formline --stage VAPID_PRIVATE_KEY=-
   ```

   There is no public key to set. The server works it out and hands it to the browsers.

2. Make the token for the hourly visit and store the **same** value on Fly and on GitHub.

   ```sh
   PUSH_TICK_TOKEN=$(openssl rand -hex 32)
   printf %s "$PUSH_TICK_TOKEN" | fly secrets set --app formline --stage PUSH_TICK_TOKEN=-
   printf %s "$PUSH_TICK_TOKEN" | GH_TOKEN=$(gh auth token --user behlaman41) gh secret set PUSH_TICK_TOKEN
   unset VAPID_PRIVATE_KEY PUSH_TICK_TOKEN
   ```

3. Push to `main`. If this version is running already, `fly secrets deploy --app formline` is enough.

4. Start the visit by hand once. It should print `The visit was answered with 200.` The number of reminders is left out, because the log of a public repository is public. The server's own log has a line for each one. GitHub only runs the schedule from `main`.

   ```sh
   GH_TOKEN=$(gh auth token --user behlaman41) gh workflow run reminders.yml
   GH_TOKEN=$(gh auth token --user behlaman41) gh run list --workflow reminders.yml --limit 1
   ```

If one of the two is malformed, the log says `*** NO NOTIFICATIONS` or `*** NO WORKOUT REMINDERS`, and everything else works.

### Check them on the live machine

Tests cannot show that Fly leaves the machine running. Do this once, with `fly logs --app formline` open:

1. Turn on **Rest timer** on your phone, log a set, extend the rest to at least 6 minutes with **+15** and lock the phone. Close every other window with the app.
2. The log should show `GET /api/push/awake 204` about every 20 seconds, then `Notification (rest) to …: sent 201`, and the phone should ring within a few seconds. A machine that stops before that means that Fly does not count these visits.
3. There should be no line with `*** The machine may stop before a notification is due`. If there is, the machine cannot reach its own public address, and the line says why.
4. Skip the next rest and close the app. There should be no more `/api/push/awake`, and the machine should stop after a few minutes, as it did before.
5. Turn on **Workout reminder** for the next hour that is at least 30 minutes away, on a day that gets one, and leave the app closed. The machine should stop meanwhile. Around the hour the log should show the start of the machine, `Notification (reminder) to …: sent 201` and `GET /api/push/tick 200`.
6. **The server should stop by itself.** About 3 seconds after that last line comes `Nobody here after the hourly visit: finishing open requests`, and `fly machine status <machine id> --app formline` lists an exit with `exit_code=0`. Then check that it stays `stopped` for some minutes in `fly machine list --app formline`, and that opening the site starts it.
7. **Measure what only this machine can show.** In the log of a visit that started the machine:
   - the time from the start of the machine to `listening on`, and to `GET /api/push/tick 200`;
   - how long the check of the database takes on the volume. It starts 5 seconds after the server does and logs `Checked the database in …s`. If a visit is answered later than about 2 seconds after the start, the check is under way when the server would stop, so it stays and Fly's proxy stops it minutes later. That is safe but costs more.
   - what a visitor gets in the moment when the server has ended and the proxy has not noticed. Reload `https://formline.fly.dev/healthz` every second from `Nobody here…` on: `while :; do curl -s -o /dev/null -m 30 -w '%{http_code} %{time_total}\n' https://formline.fly.dev/healthz; sleep 1; done`. One slow answer is the machine starting. A `502` or two is that moment, and the app tries again by itself. Errors for longer than that are the second sign below.
8. After a few days, compare the times of the runs with the schedule: `gh run list --workflow reminders.yml`. If they are often more than 18 minutes late, move the minute in `reminders.yml` forward.

**If stopping by itself goes wrong,** these are the signs:

| Sign                                                                                      | Meaning                                                                                                  |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `Nobody here…`, and `listening on` within seconds, without anyone visiting                | Fly starts it again. Look for `"policy": "always"` in `fly machine status <machine id> --display-config` |
| `Nobody here…`, and then the site does not answer while `fly machine list` says `stopped` | The proxy does not start it. `fly machine start <machine id> --app formline` brings it back              |
| An exit code other than 0 after `Nobody here…`                                            | It did not end cleanly, so Fly starts it again                                                           |
| The workflow fails with a timeout or a `502`                                              | The visit did not get through, or its answer did not get out                                             |

**To turn it off at once,** without a deploy: `gh workflow disable reminders.yml`. Without visits it never stops itself. Then set `SLEEP_AFTER_TICK = "0"` in `fly.toml`, deploy and enable the workflow again. Reminders then work as before, at the higher cost below.

A visit in the seconds when a new release starts could stop the machine while the deploy waits for it. The deploy then fails, and running it again is enough. To be safe, do not deploy at minute 22.

### What it costs

- **GitHub:** 24 visits a day are 720 to 744 runs a month. If each is billed as one minute, that is a bit more than a third of the 2,000 free minutes, which the checks before each deploy share.
- **Fly, visits:** a start, the answer and 3 seconds of waiting, about 6 to 10 seconds. That is 3 to 4 minutes a day. With `SLEEP_AFTER_TICK = "0"` it is 3 to 7 minutes for each visit, or 1.2 to 2.8 hours a day.
- **Fly, rests:** the machine stays up through a workout. Four workouts of an hour a week come to about 0.6 hours a day.
- **Together** about 0.6 to 0.7 hours a day, nearly all of it while someone trains. Fly bills by the second and lists this machine at $2.19 for a whole month in its cheapest regions, which makes about 6 cents a month there. These are estimates until you have timed a visit.

To stop both, disable the workflow with `gh workflow disable reminders.yml`. The end of a rest still works then. To switch notifications off altogether, also run `fly secrets unset --app formline VAPID_PRIVATE_KEY`.

## How automatic deploys work

[The workflow](../.github/workflows/deploy.yml) checks every pull request and every push to `main`. Five groups of checks run in parallel:

- **Types, tests and build:** runs `tsc` on the app and server, the app's unit tests and `npm run build`.
- **Server tests:** runs the server's tests, then `server/testing/load.test.ts` on its own so nothing else skews its memory check. Both Vitest jobs run one file at a time on the runner. Running files side by side was tried and made the tests that wait on real processes fail.
- **PWA offline and update tests:** runs `npm run test:pwa` in Chrome to verify installability, offline launch, and service-worker updates.
- **Browser tests (5 shards):** splits the Chrome Playwright suite across five parallel weighted shards (`PWTEST_SHARD_WEIGHTS`), so the heavier accounts tests do not hold up the rest. Any failing shard uploads its traces and screenshots as its own artifact (`playwright-results-shard-<n>`). WebKit is not tested there, so run `npx playwright test` locally with WebKit before risky interface changes.
- **Production image:** builds the container image, confirms it refuses to start without a mounted volume, then starts it on an empty volume where a script joins, signs up, syncs, signs out and signs in with software passkeys, runs the operator checks, and confirms a second container finds the same data.

On `main`, **Deploy to Fly.io** follows only after every job and shard passes and the volume exists. Fly builds the image on its own builder (reusing cached `npm` and frontend build layers when those inputs have not changed) and must see `/healthz` answer before the release succeeds. The workflow then polls the public site every 2 seconds until it reports the new commit and confirms `/api/session` answers `401` with no database degradation. Runs on `main` wait for each other, so two deploys never overlap.

Installed apps look for a deploy when they come back into view and every 15 minutes while on screen. `src/register.ts` finds the update, and `src/app/update.ts` holds the rule for opening it without asking. An open workout is never interrupted.

To deploy by hand, use the same command as the workflow. It deploys the files in your working directory, so commit first.

```sh
fly deploy --remote-only --ha=false --build-arg COMMIT_SHA="$(git rev-parse HEAD)"
```

## Roll back

Deploy the image of the last good release again, with the `fly.toml` you have now. Nothing is rebuilt. Note the image before a risky release, or find it in the list.

```sh
fly releases --app formline --image
fly deploy --app formline --ha=false --image <old image>
```

Run it from an up-to-date checkout of `main`, because the command takes everything but the image from the `fly.toml` there. This also works for an image from before accounts: that version ignores the volume, which stays attached with its data. People then have the app without accounts, with the training that is on their devices, until a newer version is back.

Then fix `main`, or the next push deploys the bad version again. If you revert the commit, **keep the current `fly.toml`**:

```sh
git revert --no-commit <bad commit>
git checkout HEAD -- fly.toml
git commit
```

Three things to know:

- Database changes only go forward. A build refuses to start on a database that a newer build has changed. If a release changed the schema (`MIGRATIONS` in `server/db.ts`), fix it with a new release instead of rolling back, or restore a backup from before it. Take a backup before pushing such a release.
- Keep `[mounts]` in `fly.toml`. The machine has a volume, and without the section flyctl (0.5.25, as in the workflow) refuses to deploy: it wants to replace the machine by one without the volume, and asks first. The workflow cannot answer, so it fails there and the site keeps running as it was.
- Never add `--yes` to get past that question. Then flyctl does replace the machine, and the volume is left unattached. The data stays on the volume and is back once a deploy has the section again.

## Logs and status

```sh
fly logs --app formline
fly status --app formline
fly checks list --app formline
```

`/healthz` answers `200` as long as the app itself can be served. That is on purpose: Fly sends nobody to a machine whose check fails, and everyone who is signed in can train without it. `signUp` says whether people can [sign up](#who-can-sign-up). Look at `degraded`, which is an empty list when all is well:

| `degraded`             | Meaning                                              | What to do                                                            |
| ---------------------- | ---------------------------------------------------- | --------------------------------------------------------------------- |
| `low_space`            | Less than 192 MB left, with the room inside the file | [Make room](#when-the-volume-fills-up)                                |
| `database_unavailable` | It could not be opened. The API answers `503`        | [When the database is unavailable](#when-the-database-is-unavailable) |
| `database_unreadable`  | It was opened, but cannot be read now                | The same                                                              |
| `database_damaged`     | The check at every start and once a day found damage | [Restore your own copy](#restore-your-own-copy), or a snapshot        |

The workflow fails after a deploy if one of the `database_` problems is there, and warns about `low_space`.

The server logs one line per request with the method, path, status and duration. It leaves out query strings, visitor addresses, names, cookies and codes. If it cannot start, the last line says why.

The machine stops when nobody is using the site and starts on the next request, so `stopped` is normal and the first visit after a quiet period is slower. Installed apps open from their offline copy and do not wait for it.

## The operator's commands

`server/ops.ts` does what the app cannot. It works while the server is running. The machine must be awake, so open the site first.

```sh
curl https://formline.fly.dev/healthz
fly ssh console --app formline -C "node /app/server/ops.ts accounts"
```

| Command                   | What it does                                                       |
| ------------------------- | ------------------------------------------------------------------ |
| `accounts`                | Lists accounts with their IDs                                      |
| `export <account id>`     | Prints everything stored about one account as JSON                 |
| `delete <account id>`     | Deletes an account and all its data, without asking                |
| `recovery <account id>`   | Prints a link that adds a passkey, once, for 24 hours              |
| `remove-passkey <id>`     | Removes one passkey, whoever has it. `audit` shows the IDs         |
| `make-admin <account id>` | Makes someone an admin                                             |
| `sign-ups`                | Shows whether anyone can create an account, and how many there are |
| `sign-ups on` or `off`    | Changes it. Invites work either way                                |
| `audit`                   | Prints who signed up, joined, invited, recovered and deleted       |
| `backup <new file>`       | Writes a consistent copy of the database                           |
| `restore <file>`          | Replaces the database with a copy                                  |
| `compare <file>`          | Lists what a restore undid and has to be repeated                  |
| `after-snapshot`          | Has to run once after going back to a volume snapshot              |
| `check`                   | Looks for damage and prints the free space, also inside the file   |
| `start-empty`             | Makes a new database after the old one was lost for good           |
| `allow-bootstrap`         | Lets a bootstrap token work once more, when no accounts are left   |

**If the only admin loses every passkey,** `recovery` is the way back in.

### One person's data

To give someone a copy of their data:

```sh
fly ssh console --app formline --quiet -C "node /app/server/ops.ts export <account id>" > person.json
jq '.revisions[-1].data' person.json > formline-backup.json
```

The second file is an ordinary Formline backup, which the app can restore. People can also export from the app, and delete their account there themselves. To delete it for them, use `delete`. The only admin cannot be deleted while others are there: use `make-admin` for someone else first. Deleted data is overwritten in the database and its write-ahead log, but stays in volume snapshots for up to 30 days, in any backup you have downloaded and in the `.before-restore-…` files of earlier restores. Say so when someone asks.

## Backups

Every signed-in device holds its own full copy, so the server is not the only place the data exists. Back it up all the same.

**Snapshots.** Fly copies the volume every day and keeps each copy for 30 days. To take one now, for example before a risky release:

```sh
fly volumes list --app formline
fly volumes snapshots create <volume id>
fly volumes snapshots list <volume id>
```

**Your own copy.** Do this now and then, because it does not depend on Fly. Never copy `/data/formline.sqlite` itself, since recent writes may still be in the file next to it.

```sh
fly ssh console --app formline -C "node /app/server/ops.ts backup /data/backup.sqlite"
fly ssh sftp get --app formline /data/backup.sqlite "formline-$(date +%F).sqlite"
fly ssh console --app formline -C "rm /data/backup.sqlite"
```

The file contains everyone's training data and names. It holds no usable sessions or codes, and only the public half of passkeys. Store it encrypted.

### Restore your own copy

Choose a quiet time. The server keeps running, but cannot save anything for the seconds the restore takes. Devices are told to try again, so nothing that was confirmed is lost.

```sh
fly ssh sftp put --app formline formline-2027-01-31.sqlite /data/restore.sqlite
fly ssh console --app formline -C "node /app/server/ops.ts restore /data/restore.sqlite"
fly ssh console --app formline -C "rm /data/restore.sqlite"
```

It checks the file, saves the current database next to it, and only then replaces it, all or nothing. If it fails, nothing was replaced. It needs free space of about three times the size of the database. On a 1 GB volume that works up to about 250 MB, which `ls -la /data` shows. Above that, restore into a new volume, or extend this one first.

What a restore does besides:

- **Everyone is signed out**, and open invites and recovery links stop working. Otherwise the copy would bring back access that has been withdrawn since.
- **Deletions made after the backup are undone.** Accounts, passkeys and admins are back as they were. The command lists what to repeat, with the commands for it. Do that right away. To see the list again:

  ```sh
  fly ssh console --app formline -C "node /app/server/ops.ts compare /data/formline.sqlite.before-restore-<number>"
  ```

- Accounts and passkeys made after the backup are gone. The list names them too. Invite those people again, or send a recovery link.
- **Devices do not lose what they have.** The server gets a new store ID and knows which uploads it has never seen, so a device that is ahead asks its owner instead of taking the older copy. This relies on the browser app following [the contract](ACCOUNTS.md#what-the-device-does). Tell people to sign in again and to choose the newer version when asked.

To undo a restore, restore the `.before-restore-…` file it names. Delete that file when you are done: it takes up space, and it contains everything that was deleted since.

```sh
fly ssh console --app formline -C "rm /data/formline.sqlite.before-restore-<number>"
```

If it says **RESTART THE MACHINE NOW**, the old database was damaged or missing, and the running server does not have the new one yet:

```sh
fly machine list --app formline
fly machine restart <machine id> --app formline
```

There is no list of what to repeat after restoring over a damaged database, unless `compare` can still read the saved file.

### Restore a snapshot

For when the volume or its host is lost. The restored volume gets **another name**, so the old one cannot be picked by mistake and stays untouched until the new one has proven itself.

1. Find the old volume and a snapshot from before the trouble. Take the machine away; that leaves its volume alone.

   ```sh
   fly volumes list --app formline --all
   fly volumes snapshots list <old volume id>
   fly machine list --app formline
   fly machine destroy <machine id> --force
   ```

2. Make the new volume, with a name you have not used before.

   ```sh
   fly volumes create formline_data_2 --app formline --region sin --size 1 --snapshot-id <snapshot id> --snapshot-retention 30 --yes
   ```

3. Put that name under `[mounts]` as `source` in `fly.toml`, commit it and push. The workflow deploys and checks it.

4. **Before telling anyone,** do what `restore` does by itself: sign everyone out and give the server a new store ID.

   ```sh
   fly ssh console --app formline -C "node /app/server/ops.ts after-snapshot"
   fly ssh console --app formline -C "node /app/server/ops.ts check"
   fly ssh console --app formline -C "node /app/server/ops.ts accounts"
   ```

   A device that syncs before that still notices that it is ahead, because the server does not know its last upload. But old sessions and invites work until then.

5. Repeat the deletions made since the snapshot. If the old volume can still be read, `backup` its database first, copy it over and use `compare`. If not, go by memory: accounts deleted, passkeys removed, admins added.

6. Sign in, look at your own data and let a few days pass. Only then destroy the old volume. Its snapshots stay until they expire.

   ```sh
   fly volumes destroy <old volume id>
   ```

## When the database is unavailable

The app is served, `/api` answers `503`, and the machine keeps running so that you can get in. Everyone's own copy is on their devices. The log says which of these it is:

```sh
fly logs --app formline
fly ssh console --app formline -C "ls -la /data"
```

- **The disk is full:** [make room](#when-the-volume-fills-up), then restart the machine.
- **It is not a database, or damaged:** restore your own copy or a snapshot.
- **"There was a database …, and it is gone or empty":** the volume is there, but the file is not. The server does not put an empty one in its place, because that would look like a working site without anyone's data. Find out why, for example whether the right volume is mounted. Then restore. Only if there is nothing to restore and you want to begin again:

  ```sh
  fly ssh console --app formline -C "node /app/server/ops.ts start-empty"
  fly machine restart <machine id> --app formline
  ```

  Then set a new `BOOTSTRAP_TOKEN` as in [Turning on accounts](#turning-on-accounts). Devices keep their data, and upload it after joining again.

The file `/data/formline.sqlite.created` is how the server knows. Leave it there. A new database is always announced in the log with `*** CREATED A NEW, EMPTY DATABASE`. On any start but the very first, that is an alarm.

A missing volume or a database from a newer version still stops the server from starting at all, because then the deploy itself is wrong.

## When the volume fills up

Uploads stop when less than 64 MB are left, so that signing in and deleting still work. Accounts alone do not get there: see [What bounds the volume](#what-bounds-the-volume). So something else is in the way, most likely a file that a restore or backup left behind.

```sh
fly ssh console --app formline -C "ls -la /data"
fly ssh console --app formline -C "node /app/server/ops.ts check"
```

1. Download what you want to keep, then remove old `backup.sqlite`, `restore.sqlite` and `formline.sqlite.before-restore-…` files. Never remove `formline.sqlite`, `formline.sqlite-wal`, `formline.sqlite-shm` or `formline.sqlite.created`.
2. If it is the accounts after all, for example because many were invited past the cap, delete those that nobody uses.

Deleting accounts does not make `formline.sqlite` smaller. The room stays inside the file and is used for the next uploads, and the server counts it as free. `check` prints both numbers. Uploads also need 16 MB on the volume itself, so when almost nothing is left there, start with the files.

### What bounds the volume

Everything that somebody without your help can make the server store, and what stops it:

| What                                       | At most                                                                                 | Takes                       |
| ------------------------------------------ | --------------------------------------------------------------------------------------- | --------------------------- |
| Accounts made by signing up                | 50 (`MAX_ACCOUNTS`), and 10 in any 24 hours                                             |                             |
| One account: training data, all copies     | 11 MB compressed                                                                        | 11 MB                       |
| One account: names of its uploads          | 5,000                                                                                   | 0.4 MB                      |
| One account: signed-in devices             | 50. The one used longest ago is signed out for the next                                 | 15 kB                       |
| One account: passkeys                      | 20, and 20 added in any 24 hours                                                        | 0.3 MB if they are huge     |
| One account: notifications                 | 10 devices, 1 rest for each and 10 reminders                                            | 0.1 MB                      |
| One account: passkeys added and removed    | The latest 500 entries in the audit log, none older than a year                         | 0.1 MB                      |
| **One account in all**                     |                                                                                         | **12 MB, so 600 MB for 50** |
| The same entries of accounts that are gone | Gone after a year. 2,000 a day: 50 accounts with 40 each, replaced by 10 new ones a day | 150 MB                      |
| Other entries in the audit log             | Kept for good. 20 a day, for 10 accounts made and deleted                               | 1.5 MB a year               |
| Passkey prompts that nobody answered       | 5 minutes, then cleared. 120 in 10 minutes from one address                             | Next to nothing             |

That is about 750 MB, plus 1.5 MB a year, if strangers do all they can. Expired sessions, prompts and old entries are cleared when the server starts and every ten minutes after that.

**What it does not cover:**

- **Accounts that you invite** past `MAX_ACCOUNTS`, at 12 MB each.
- **Files** next to the database, from `backup` and `restore`.
- **Uploads that are still arriving.** They wait in `/var/tmp` on the machine's own disk, not on the volume: 6 MB for each account at most, and 1.2 GB with all 200 connections.
- **The limits per address and per hour.** They are kept in memory, so they start again whenever the machine has slept, and many addresses get many times as much. No size above relies on them, except the last line: someone with many thousands of addresses could pile up prompts for a few minutes.

A larger volume is only needed if you raise `MAX_ACCOUNTS`. It can be extended while the site runs (`fly volumes extend`), but never made smaller again.

## Moving to another address

`APP_ORIGIN` in `fly.toml` is the only setting that says where the app lives. Its host name is what passkeys are bound to, so after a change:

- every existing passkey stops working, and sessions do not carry over, because cookies belong to the old address;
- everyone needs a recovery link for the new address, starting with yourself: `ops.ts recovery <account id>`;
- browsers keep local data per address, so each person should sync or export at the old address first, then sign in or restore at the new one.

Choose a domain early, while there are few people to move.

## Run the production server locally

The server has its own packages, which `npm run check`, `npm test` and `npm start` all need.

```sh
npm ci
npm ci --prefix server
npm run build
npm start
```

This serves `dist` on port 8080 and keeps a database in `server/.data`. Open it as `http://localhost:8080`, not `127.0.0.1`, because passkeys need a host name.

| Variable               | Meaning                                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------------------- |
| `PORT`, `HOST`         | Where it listens. `HOST=127.0.0.1` keeps it off your network.                                       |
| `APP_ORIGIN`           | The address in the browser. Defaults to `http://localhost:<PORT>`. Required in production.          |
| `BOOTSTRAP_TOKEN`      | 32 or more letters, digits, `-` or `_`. Needed to create the first account.                         |
| `DEV_INSECURE_COOKIES` | `1` lets Safari sign in over `http://localhost`. The server refuses to start with it in production. |
| `DATABASE_PATH`        | The SQLite file. `/data/formline.sqlite` in production.                                             |
| `TRUST_FLY_PROXY`      | `1` only behind Fly's proxy: takes visitor addresses for rate limits from `Fly-Client-IP`.          |
| `MAX_ACCOUNTS`         | Nobody can sign up beyond this many accounts. 50 by default. Invites still work.                    |
| `MAX_SYNC_BYTES`       | The largest synced document. 6291456 by default. A larger one needs more memory.                    |
| `VAPID_PRIVATE_KEY`    | Signs [notifications](#notifications). 32 bytes as base64url. Without it there are none.            |
| `PUSH_TICK_TOKEN`      | 32 to 200 letters, digits, `-` or `_`. Lets the hourly workflow wake the server for reminders.      |
| `SLEEP_AFTER_TICK`     | `1` ends the server after the hourly visit if nobody is there. Only on Fly, which starts it again.  |

To use it from the Vite development server, proxy `/api` to it and set `APP_ORIGIN=http://localhost:5173`.

## Not there yet

- **Backups away from Fly.** Snapshots and the volume are both at Fly, and copies elsewhere are made by hand. See [Backups](#backups).
- **Email.** There are no sign-in codes by mail. Someone who loses every passkey needs a recovery link from an admin.
- **A second machine.** If the machine's host fails, the site is down until it recovers or a snapshot is restored. Everyone's app keeps working offline meanwhile.
