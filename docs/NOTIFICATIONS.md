# Notifications

Formline can send two, each with its own switch under **Settings → Notifications**. Both are off until someone turns them on, on each device.

| Switch               | Says                                   | When                                                                                    |
| -------------------- | -------------------------------------- | --------------------------------------------------------------------------------------- |
| **Rest timer**       | "Rest over", "Bench press · 60 kg × 8" | A rest ends while the app is not on screen. Only on the phone the workout is on         |
| **Workout reminder** | "Upper · 59 min", "Next in your plan"  | Around the chosen hour on a training day, on every device of the account that has it on |

They need an account, because the server sends them. Setup is in [Deploying Formline](DEPLOY.md#notifications).

## Who does what

**The app decides, the server delivers.** The app knows the plan, so it works out the words and the times and sends the server a short list. The server keeps the list in SQLite and sends a rest when it ends and reminders once an hour. It knows nothing about training.

- `src/push/words.ts` has the wording and the days, `src/push/outbox.ts` keeps the server's list in line with the log, `src/push/client.ts` deals with the browser, and `PushKeeper.tsx` connects them to the app.
- `server/push.ts` stores and delivers, `server/push-send.ts` talks to the push services, and `server/push-crypto.ts` encrypts and signs.
- The end of `pwa/sw.js` shows a notification and follows a tap.

### The end of a rest

A phone that locks stops the app without warning. So the server is told as soon as a rest **starts**, and told to forget it when the next set is logged, the rest is skipped, or the app is still on screen 8 seconds before the end.

If one arrives while the app is on screen after all, the worker does not show it. On Apple devices it shows it silently and takes it away at once, because Apple can withdraw the permission after messages that show nothing.

### Which days get a reminder

- **With weekdays in the plan:** on those.
- **Without:** nobody knows which days are training days. The reminder counts from the last workout, or from the start of the plan: every 2 days for 3 or 4 workouts a week, every 4 days for 2. Settings says which.
- **Never** on a day with a finished workout, while a workout is open, or between two blocks.
- **Three at most** without the app being opened. The app hands over the next three each time it runs, so someone who stops opening it is left alone after the third.

A reminder that is less than ten minutes away is dropped when the app is opened: whoever has the app open needs none, and it may have been sent already.

Times are worked out where the phone is. After travelling they are right again once the app has been opened.

## Late, offline, gone

| What happens                                | Then                                                                                                                                                                                                                                                                               |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No connection when a rest starts            | There is no notification for that rest                                                                                                                                                                                                                                             |
| No connection when a rest is cut short      | The server does not hear of it, so "Rest over" can still come                                                                                                                                                                                                                      |
| The phone is off or offline when one is due | The push service keeps it: a rest for 1 minute, a reminder for 1½ hours. After that it is dropped                                                                                                                                                                                  |
| The push service does not answer            | Tried again after 5 and 15 seconds, then 1, 5 and 15 minutes, while it is worth having and the machine is up. A later tick tries a reminder again                                                                                                                                  |
| The push service says 404 or 410            | The device is removed. If the app is still in use there, it signs up again at its next launch                                                                                                                                                                                      |
| The server was stopped when one was due     | A rest is sent at the next start if it is less than 1 minute late, a reminder at the next tick if it is less than 1½ hours late. After that they are dropped                                                                                                                       |
| The app was updated and is still open       | The worker from before the update stays in charge until every window is closed, and one from before there were notifications would show nothing. The app asks the worker first. If it gives no answer, nothing is signed up, and Settings says to close Formline and open it again |
| The browser cannot subscribe for once       | The switches show off. What was chosen is kept, and the next launch tries again                                                                                                                                                                                                    |
| Signed out, here or from another device     | That device gets nothing more. The same after a restore, which signs everyone out                                                                                                                                                                                                  |

## Reminders: once an hour

Fly stops the machine when nobody uses the site, and a timer inside a stopped machine never fires. So [`reminders.yml`](../.github/workflows/reminders.yml) visits `/api/push/tick` every hour. The visit starts the machine, and the server sends **every reminder that is due in the next 10 minutes or was due in the last hour and a half** before it answers. Nothing else sends reminders, and the machine does not stay up for them.

- **When it runs:** at minute 22 in UTC. GitHub is busiest and latest at minute 0.
- **Clocks half an hour off from UTC,** as in India: 8 minutes before the chosen hour if GitHub is on time, 7 minutes after it if GitHub is 15 minutes late. If GitHub drops a run, the next one comes 52 minutes after the hour.
- **Clocks on whole hours from UTC:** 22 minutes after the hour, and 82 after it if GitHub drops a run. That second chance is why a reminder lasts an hour and a half. With `52 * * * *` these get the 8 minutes before instead, and India the 22 after. Two runs an hour would suit both and take twice the minutes from GitHub.

Because of this Settings only offers whole hours, and says "Around".

## Rests: staying awake

A rest has to end on time, and the phone's own request has just started the machine. While a rest is waiting, the server keeps one request to its own public address under way (`/api/push/awake`). Each takes 25 seconds and a new one starts every 20, so there always is one. It lets go as soon as the rest is sent, skipped or cut short.

**The longest it can stay up for one rest is a little over 16 minutes:** the server takes no rest that ends more than 15 minutes from now, and gives up on sending it 1 minute after its end. The app does not ask for rests that have more than 14 minutes left. An ordinary rest takes 2 minutes.

**The rests of one account keep it up for 4 hours a day at most** (`HOLD_A_DAY`). Only the time in which one is running counts. That is more than two workouts of two hours, of which most is rest. Past it the server still takes each rest and sends it if the machine is up, but it no longer stays up for it. The hours are counted in memory from the first rest on, and start again after a day or when the server starts, because a machine that stops has done what this is for.

What this relies on, from [Fly's page on autostop](https://docs.fly.io/reference/fly-proxy-autostop-autostart): the proxy looks every few minutes, and stops a single machine if it "has no traffic (a load of 0)". The [guide on long tasks](https://docs.fly.io/blueprints/long-running-tasks) says that an app cannot tell the proxy that it is busy, and that only traffic the proxy can see counts. The pages do **not** say outright that a request from the machine to itself counts. It goes out and comes back in through the proxy like any other, but [check it on the live machine](DEPLOY.md#notifications).

If it does not work, the log says `*** The machine may stop before a notification is due`. An ordinary rest would then still mostly arrive, because the proxy takes minutes to stop a machine.

`auto_stop_machines` and `min_machines_running` stay as they are.

## After a visit: stopping by itself

Fly's proxy would leave the machine running for minutes after each visit, 24 times a day. So the server ends by itself (`server/quiet.ts`) **3 seconds after a visit, if nobody else is there**. It stays, and leaves the machine to the proxy, if any of these is true:

- another request is under way, or came in after the visit;
- somebody made a request in the 5 minutes before. Everything counts except the visit itself and Fly's own health check, which does not come through the proxy;
- a rest is running, or a notification is being sent or waits for another try;
- the database is being checked, 5 seconds after a start and then once a day. The process could not end before the check does, and would refuse visitors meanwhile;
- the visit did not have the right token.

It uses the ordinary way out, the same as when Fly stops it: open requests are finished and the database is closed. Connections that are open but idle do not count, because the proxy may keep some for later.

**It cannot go round in circles.** Only a visit starts it, never a start of the machine. If Fly did start the machine again, it would run until the proxy stops it, as without this.

What this relies on:

- [Fly's page on restart policies](https://docs.fly.io/machines/guides-examples/machine-restart-policy): after `on-fail`, a machine is only started again if it ended with an error. It "allows your app Machines to effectively scale down by exiting cleanly", and is "recommended for most Machines with services configured, since Fly Proxy can wake them on request". It is the default for `fly deploy`. `fly.toml` says it all the same, because with `always` the machine would be started again each time.
- [Fly's page on autostop](https://docs.fly.io/reference/fly-proxy-autostop-autostart): for apps that end by themselves, the proxy "can still restart your app's Machines when there's traffic". That needs `auto_start_machines = true`, which is there.

It is only on where Fly's `FLY_APP_NAME` is set and `SLEEP_AFTER_TICK` is `1`, as in `fly.toml`. [What to look for, and how to turn it off](DEPLOY.md#check-them-on-the-live-machine).

## Safety

- **At most 8 messages** are being sent at any time, for all accounts together, and one rest per phone. Any others wait, reminders behind rests.
- **Where the server sends.** Browsers hand over the address, so a stranger could point the server at anything. It only accepts `https` on the usual port at `fcm.googleapis.com` (Chrome and most others), `*.push.apple.com` (Safari and iPhone apps), `*.push.services.mozilla.com` (Firefox) and `*.notify.windows.com` (Edge on Windows). Only their makers can create names there. It follows no redirect, gives up after 10 seconds and never reads the body of an answer. Another browser needs another line in `server/push-send.ts`.
- **What the push services see.** The text is encrypted for one browser (RFC 8291), so Google, Apple, Mozilla and Microsoft see that a message was sent, when and how long it is, but not what it says.
- **Limits per account:** 10 devices, 1 rest per device, 10 reminders, 80 characters for a title and 160 for the text, 400 changes an hour, and 4 hours a day of keeping the machine up. A tap can only lead to a screen of the app.
- **The tick** needs its own token, compared in constant time. It says how many notifications were due and nothing else.
- **The operator** can read the texts and times in the database. `ops.ts export` includes them, with only the host of each push address, because the whole address works like a password.
- **No package.** `web-push` would bring in several others for what Node can do by itself in about 60 lines, and its way of sending would have had to be replaced for the rules above. The code is checked against the example in RFC 8291.

## Requests

All need a session, except the last two. Without `VAPID_PRIVATE_KEY` the first answers `{ key: null }`, the app offers nothing, and the others answer `404`.

| Request                     | Body                                                      | Success                                                                  |
| --------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------ |
| `GET /api/push`             |                                                           | `200 { key, device: { rest, reminder } \| null, reminders, reminderAt }` |
| `PUT /api/push/device`      | `{ endpoint, p256dh, auth, rest, reminder, reminderAt? }` | The same. `400 push_service_unknown` for another host                    |
| `DELETE /api/push/device`   |                                                           | The same                                                                 |
| `PUT /api/push/items/:kind` | `{ now, items: [{ when, title, body, open }] }`           | `204`. Replaces the list. `404 not_subscribed` if nobody gets it         |
| `GET /api/push/tick`        | `Authorization: Bearer <PUSH_TICK_TOKEN>`                 | `200 { due }`                                                            |
| `GET /api/push/awake`       | Only from the server to itself                            | `204` after 25 seconds                                                   |

`:kind` is `rest` or `reminder`. `reminderAt` is a whole hour in minutes after midnight, and shared by all devices of the account. `now` is the device's clock: if it is off by more than 30 seconds, the server moves the times by the difference.
