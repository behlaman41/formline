# Notifications

Formline can send two, each with its own switch under **Settings → Notifications**. Both are off until someone turns them on, on each device.

| Switch               | Says                                   | When                                                                                |
| -------------------- | -------------------------------------- | ----------------------------------------------------------------------------------- |
| **Rest timer**       | "Rest over", "Bench press · 60 kg × 8" | A rest ends while the app is not on screen. Only on the phone the workout is on     |
| **Workout reminder** | "Upper · 59 min", "Next in your plan"  | At the chosen time on a training day, on every device of the account that has it on |

They need an account, because the server sends them. Setup is in [Deploying Formline](DEPLOY.md#notifications).

## Who does what

**The app decides, the server delivers.** The app knows the plan, so it works out the words and the times and sends the server a short list. The server keeps the list in SQLite and sends each item when it is due. It knows nothing about training.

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

Times are worked out where the phone is. After travelling they are right again once the app has been opened.

## Late, offline, gone

| What happens                                | Then                                                                                                             |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| No connection when a rest starts            | There is no notification for that rest                                                                           |
| No connection when a rest is cut short      | The server does not hear of it, so "Rest over" can still come                                                    |
| The phone is off or offline when one is due | The push service keeps it: a rest for 1 minute, a reminder for 1 hour. After that it is dropped                  |
| The push service does not answer            | Tried again after 5 and 15 seconds, then 1, 5 and 15 minutes, as long as it is worth having                      |
| The push service says 404 or 410            | The device is removed. If the app is still in use there, it signs up again at its next launch                    |
| The server was stopped when one was due     | It is sent at the next start if it is less than 1 minute (rest) or 1 hour (reminder) late, and dropped otherwise |
| Signed out, here or from another device     | That device gets nothing more. The same after a restore, which signs everyone out                                |

## Waking up and staying awake

Fly stops the machine when nobody uses the site, and a timer inside a stopped machine never fires. Two things make up for that.

**Waking.** [`reminders.yml`](../.github/workflows/reminders.yml) visits `/api/push/tick` every hour. Any visit starts the machine, which reads from the database what is due. GitHub can be late or drop a run, so the visit does not send anything itself. It is only an alarm clock that has to ring some time in the hours before.

**Staying awake.** While something is due within 150 minutes, the server keeps one request to its own public address under way (`/api/push/awake`). Each takes 25 seconds and a new one starts every 20, so there always is one. 150 minutes covers two ticks that are an hour apart, one dropped tick in between, and half an hour of delay. A rest needs no tick: the phone's own request has just woken the machine.

What this relies on, from [Fly's page on autostop](https://docs.fly.io/reference/fly-proxy-autostop-autostart): the proxy looks every few minutes, and stops a single machine if it "has no traffic (a load of 0)". The [guide on long tasks](https://docs.fly.io/blueprints/long-running-tasks) says that an app cannot tell the proxy that it is busy, and that only traffic the proxy can see counts. The pages do **not** say outright that a request from the machine to itself counts. It goes out and comes back in through the proxy like any other, but [check it on the live machine](DEPLOY.md#notifications).

If it does not work, the log says `*** The machine may stop before a notification is due`. A rest would then still mostly arrive, because the proxy takes minutes to stop a machine. Reminders would arrive only if a tick or a visit happened to come shortly before.

`auto_stop_machines` and `min_machines_running` stay as they are. With nothing due, the machine sleeps as before.

## Safety

- **Where the server sends.** Browsers hand over the address, so a stranger could point the server at anything. It only accepts `https` on the usual port at `fcm.googleapis.com` (Chrome and most others), `*.push.apple.com` (Safari and iPhone apps), `*.push.services.mozilla.com` (Firefox) and `*.notify.windows.com` (Edge on Windows). Only their makers can create names there. It follows no redirect, gives up after 10 seconds and never reads the body of an answer. Another browser needs another line in `server/push-send.ts`.
- **What the push services see.** The text is encrypted for one browser (RFC 8291), so Google, Apple, Mozilla and Microsoft see that a message was sent, when and how long it is, but not what it says.
- **Limits per account:** 10 devices, 1 rest per device, 10 reminders, 80 characters for a title and 160 for the text, 400 changes an hour. A tap can only lead to a screen of the app.
- **The tick** needs its own token, compared in constant time. It says how many items are waiting and nothing else.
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
| `GET /api/push/tick`        | `Authorization: Bearer <PUSH_TICK_TOKEN>`                 | `200 { waiting }`                                                        |
| `GET /api/push/awake`       | Only from the server to itself                            | `204` after 25 seconds                                                   |

`:kind` is `rest` or `reminder`. `reminderAt` is minutes after midnight and shared by all devices of the account. `now` is the device's clock: if it is off by more than 30 seconds, the server moves the times by the difference.
