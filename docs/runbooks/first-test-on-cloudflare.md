# First test on Cloudflare

This test answers four questions that a computer at home cannot, before the first real figure goes in:

1. Do the fingerprint and the MPIN work on your own phone?
2. How much processor time does a request take on Cloudflare's machines? The free plan stops it at 10 ms, and our target is 5 ms.
3. Does the scheduled job run by itself?
4. Is it all free?

It uses a Worker and a database of its own, `personal-tracker-proof`, and throwaway passkeys. The real app is not touched. Take an hour, most of it waiting for the scheduled job. Notifications are not part of it: they do not exist before milestone 15.

**It cannot send a bill** as long as the account is on the Workers Free plan. This needs one Worker, one database and one scheduled job, of the 100, 10 and 5 that are free. Past a daily limit, requests fail until midnight UTC, 5:30 am in India.

Run every command in the folder of this repository, on `main`, with Node 24 and after `pnpm install`. Enter no real figure during the test.

## 1. Sign in to Cloudflare

```sh
pnpm exec wrangler login
```

A page opens in the browser. Allow it. Then:

```sh
pnpm exec wrangler whoami
```

**You see** your account in a table. If there is more than one account, Wrangler asks which one to use in each step below. Take the same one each time.

In the [dashboard](https://dash.cloudflare.com/?to=/:account/workers-and-pages), open **Workers & Pages**. Opening it for the first time makes your free name. **You see** `<your account name>.workers.dev` next to **Your subdomain**. Do not change it if another Worker uses it. If the dashboard says that the account is on Workers Paid, stop here.

*Take back:* `pnpm exec wrangler logout`

## 2. Make the test database

```sh
pnpm exec wrangler d1 create personal-tracker-proof --location apac --update-config=false
```

**You see** "Successfully created DB 'personal-tracker-proof'" and a `database_id`.

*Take back:* `pnpm exec wrangler d1 delete personal-tracker-proof`

## 3. Fill in two lines

In `wrangler.jsonc`, under `env.proof`, and nowhere else:

- `database_id`: the id from step 2.
- `APP_ORIGIN`: `https://personal-tracker-proof.<your account name>.workers.dev`, without a slash at the end.

These two lines belong to the test only. **Do not commit them.**

*Take back:* `git restore wrangler.jsonc`

## 4. Prepare

```sh
pnpm proof:prepare
```

**You see** a set-up code of four groups, and at the end "The build is ready to ship." If a line of step 3 is missing, it says which one. The code and a random key are now in `.dev.vars.proof`, which Git ignores. A second run keeps them.

*Take back:* `rm .dev.vars.proof`

## 5. Make the tables

```sh
pnpm exec wrangler d1 migrations apply personal-tracker-proof --remote --env proof
```

It lists the migrations and asks whether to go on. Answer `y`. **You see** each of them with a tick.

*Take back:* step 2 deletes the tables with the database.

## 6. Deploy

```sh
pnpm exec wrangler deploy --env proof --secrets-file .dev.vars.proof
```

**You see** "Deployed personal-tracker-proof", your address, and `schedule: */30 * * * *`. If the address shows error 523 or no certificate, wait a minute.

*Take back:* `pnpm exec wrangler delete --env proof`

## 7. Watch the processor time

In a second terminal, and leave it running until the end:

```sh
pnpm proof:times
```

**You see** `Open http://127.0.0.1:…`. Open that address on this computer. The page starts empty, renews itself every three seconds and shows each route with its middle and highest time. It counts from when you started it, so start it before the next step.

Cloudflare starts new copies of the Worker as it likes, and the first request of a copy is slower. **After a start** counts those requests, and **Middle of these** is their time. Both are part of the other numbers too. A deployment can cut the connection without a word, and then the page goes on showing old numbers. So start it again after each deployment, open the app once, and see that the number of requests moves.

If a time says "not sent", read it in the dashboard instead: **Workers & Pages**, `personal-tracker-proof`, **Metrics**, **CPU time**, where P50 is the middle and P99 close to the highest. That page is some minutes behind and has no routes.

*Take back:* Ctrl+C

## 8. Use it on the phone

Open the address of step 6 on your phone, and go through the list. Write down what differs.

1. Enter the set-up code and create a passkey. Your phone asks for your fingerprint or face.
2. Choose an MPIN, twice. **Neither the phone nor a password manager offers to save it or to fill it in.**
3. Save the recovery codes and continue. Home opens, without data.
4. **More**, **Lock now**. Unlock with the fingerprint. Do this ten times.
5. Lock, then **Use MPIN**. Do this ten times. Enter a wrong one once: it says "4 tries left".
6. Switch to another app for two minutes and come back. It is locked, and nothing of the page shows. The first fingerprint opens the page you left.
7. Add the app to the Home Screen, open it from there, and unlock it.
8. On this computer, open the same address and sign in with the passkey: if the computer does not have it, choose the phone in the browser's window and scan the code. Then on the phone, **More**, **Settings**, **Privacy and lock**, **Signed-in devices**, sign the computer out, and load the page on the computer again. It asks for a passkey.

## 9. Wait for the scheduled job

It is the real one: it takes bills as paid whose day has passed, makes the bills of cards and throws away what is over. With no accounts in the test it finds next to nothing to do. It runs at every full and half hour. The first run can take up to 15 minutes longer after a deployment. **You see** the route `scheduled` on the page of step 7, with one request for each run. If none comes, first see that the page still counts a request of the app. Wait for two.

## 10. Write it down

| Question | Result | Wanted |
|---|---|---|
| Phone and browser, with version | | |
| Fingerprint, ten times | | 10 of 10 |
| MPIN, ten times | | 10 of 10 |
| A password manager offered to save or fill the MPIN | | no |
| Locked after two minutes in another app | | yes |
| Works from the Home Screen | | yes |
| Signing out the computer | | works |
| Time from the fingerprint to the page | | under a second |
| `POST /api/access/set-up/finish`, highest | ms | 5 or less |
| `POST /api/access/sign-in/finish`, highest | ms | 5 or less |
| `POST /api/access/unlock/finish`, middle and highest | ms | 5 or less |
| `POST /api/access/unlock-pin`, middle and highest | ms | 5 or less |
| `GET /api/access/state`, middle and highest | ms | 5 or less |
| `scheduled`, runs and highest | ms | 2 runs, 5 or less |
| Requests that Cloudflare stopped | | 0 |
| Billing, in the dashboard | | nothing to pay |

If the **middle** of a route is over 5 ms, or anything was stopped, keep the table: that route is made lighter before the real app is deployed. A few requests say little, as most of them can be the first of a new copy. `pnpm check:limits` cannot show this: it measures a warm Worker on a faster computer. What a new copy has to do is counted by `pnpm build`, see [Processor time](../engineering/data.md#processor-time).

Results may go into an issue or into the plan. Leave out the address and your account name.

## 11. Take everything back

In this order:

```sh
pnpm exec wrangler delete --env proof
pnpm exec wrangler d1 delete personal-tracker-proof
git restore wrangler.jsonc
rm .dev.vars.proof
```

Wrangler asks before it deletes. **Read the name each time: it ends in `-proof`.** Then remove the passkey for `personal-tracker-proof` from the phone, in its settings for passwords, and the app from the Home Screen.

**You see** no `personal-tracker-proof` in **Workers & Pages** and in **D1**, and nothing from `git status`.

## Try it without an account

Steps 5 to 8 also run on this computer, with the made-up lines of `wrangler.jsonc` and a set-up code of your own:

```sh
pnpm build
printf 'HMAC_KEY=%064d\nSET_UP_CODE=TEST TEST TEST TEST\n' 0 > .dev.vars.proof
pnpm exec wrangler d1 migrations apply personal-tracker-proof --local --env proof
pnpm exec wrangler dev --env proof --port 8787 --var APP_ORIGIN:http://localhost:8787
```

Open `http://localhost:8787`. The scheduled job runs when you ask for it, and prints a line for each thing it does:

```sh
curl "http://localhost:8787/cdn-cgi/local/scheduled"
```

Remove `.dev.vars.proof` afterwards, or `pnpm proof:prepare` would keep these made-up secrets.

## Where the facts are from

Checked on 26 December 2026: [limits of Workers](https://developers.cloudflare.com/workers/platform/limits/), [limits of D1](https://developers.cloudflare.com/d1/platform/limits/), [prices of D1](https://developers.cloudflare.com/d1/platform/pricing/), [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/), [scheduled jobs](https://developers.cloudflare.com/workers/configuration/cron-triggers/), [metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/), and `--help` of Wrangler 4.177.0.
