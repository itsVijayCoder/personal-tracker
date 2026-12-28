# Release

How the owner puts a version on Cloudflare, takes it back, and gets in again after losing everything. Do [the first test](first-test-on-cloudflare.md) before the first release: it proves the phone, the processor time and the free plan with a Worker that can be thrown away.

Run every command in the folder of this repository, with Node 24. `--env=""` means the real app. Without it Wrangler warns, as the test Worker is in the same file.

**Never switch the Cloudflare account to Workers Paid for this app.** On the free plan nothing can send a bill. Past a daily limit, requests fail until midnight UTC, 5:30 am in India.

**Whoever controls the Cloudflare account controls the app.** Turn on two-factor sign-in for it first: in the dashboard, your profile, **Authentication**.

## The first release

### 1. Choose the address, for good

Passkeys belong to the address. **After the first real passkey neither the domain nor the names in it can change** without losing every passkey. Choose one:

| | Address | What to know |
|---|---|---|
| A name on a domain you have on Cloudflare | `https://<name>.<your domain>` | No extra cost. It stays yours if you leave Cloudflare. |
| Cloudflare's free name | `https://personal-tracker.<your account name>.workers.dev` | Your account name must then never change either. |

Certificates are public, so the full name can be found by anybody. It should say nothing about you or about money. What is behind it stays locked.

### 2. Make the database

```sh
pnpm exec wrangler login
pnpm exec wrangler d1 create personal-tracker --location apac --update-config=false
```

**You see** "Successfully created DB 'personal-tracker'" and a `database_id`.

*Take back:* `pnpm exec wrangler d1 delete personal-tracker`. Only as long as nothing is in it.

### 3. Fill in `wrangler.jsonc`

At the top level, not under `env`:

- `database_id`: the id from step 2.
- `APP_ORIGIN`: the address of step 1, with `https://` and without a slash at the end.
- For a name on your own domain, add this below `"main"`:

  ```jsonc
  "routes": [{ "pattern": "<name>.<your domain>", "custom_domain": true }],
  "workers_dev": false,
  ```

The address belongs in this file and nowhere else. **This repository is public.** If you commit these lines, everybody can read your address and the id. The id opens nothing without your account. To keep the address to yourself, leave the change uncommitted, and keep a copy of these lines with your recovery codes.

*Take back:* `git restore wrangler.jsonc`

### 4. Make the secrets

```sh
(umask 077; printf 'HMAC_KEY=%s\nSET_UP_CODE=%s\n' "$(openssl rand -hex 32)" "$(LC_ALL=C tr -dc '2-9A-HJ-NP-Z' </dev/urandom | head -c 16)" > .dev.vars.release)
cat .dev.vars.release
```

**You see** `HMAC_KEY` with 64 characters and `SET_UP_CODE` with 16. Git ignores this file.

- `SET_UP_CODE` is typed once, by whoever becomes the owner.
- `HMAC_KEY` protects the MPIN. Nobody types it. If it changes, the MPIN stops working until a new one is chosen, and passkeys go on working.

### 5. Build, make the tables, deploy

```sh
git status
pnpm gate --verify "$(git rev-parse HEAD)"
pnpm build
pnpm exec wrangler d1 migrations apply personal-tracker --remote --env=""
pnpm exec wrangler deploy --env="" --secrets-file .dev.vars.release
```

**You see**, in this order: no change but the one in `wrangler.jsonc`; `READY` and the commit; "The build is ready to ship."; a tick for each migration, after you answered `y`; "Deployed personal-tracker" and your address. On your own domain Cloudflare also makes the DNS record. A new address can need some minutes.

*Take back:* `pnpm exec wrangler delete --env=""`. The database stays.

### 6. Become the owner, at once

1. Open the address on your phone, enter the set-up code, and create the passkey.
2. Choose an MPIN, and save the recovery codes on paper or in a password manager. Not only on the phone.
3. Sign in on a second device, or add a second passkey under **Settings**, **Privacy and lock**. Then one lost phone is no trouble.
4. Remove the file with the secrets: `rm .dev.vars.release`. The code is worth nothing now, as there is an owner, and Cloudflare keeps the key.

### 7. Enter real balances

Set-up goes on with your accounts, cushion, payday and bills. [Getting started](../guides/getting-started.md) goes through it, and through the first week. Have your bank app and your last card bill beside you.

1. For each account enter what is in it **now**, as the bank shows it. For a card enter all that you owe on it today.
2. On Home press **How?**. Every line of the sum should be a figure that you know.
3. After two or three days open **Money**, **Accounts**, and compare each account with the bank. If one differs, look for the entry before you save the bank's figure.
4. Then open **Settings**, **Your data**, and keep the first copy.

*Take back:* a wrong first figure is changed with **Adjust** on the page of the account. The records of the app never touch your bank.

## Every later release

Take a commit of `main` that has a tag and a passed gate.

```sh
git fetch --tags
git switch --detach v0.<milestone>.0
pnpm install --frozen-lockfile
pnpm gate --verify "$(git rev-parse HEAD)"
pnpm build
pnpm exec wrangler d1 time-travel info personal-tracker --env=""
pnpm exec wrangler d1 migrations apply personal-tracker --remote --env=""
pnpm exec wrangler deploy --env=""
```

If your address is not committed, `git switch` carries the change in `wrangler.jsonc` along, or refuses when both changed. Then put the lines of step 3 in again.

Write down the bookmark that `time-travel info` shows. Migrations run first and fit the version that is live already, so nobody is locked out in between. Secrets stay as they are.

**You see** "Deployed personal-tracker". Open the app, unlock it, and look at Home.

## Take a release back

```sh
pnpm exec wrangler rollback --env=""
```

It shows the recent versions. Choose the one from before, and write a reason. The tables stay as the newer version made them, which the older one can read. A version holds its secrets as well, so do not go back to one from before a secret was changed.

Only if the **data** is damaged, take the database back too. The free plan keeps seven days. **Everything entered since then is lost.**

```sh
pnpm exec wrangler d1 time-travel restore personal-tracker --env="" --bookmark <the one you wrote down>
```

It warns that all data is overwritten. Answer `y`. **You see** a second bookmark, for the state before the restore. Write it down: with it, the restore itself can be taken back.

Sessions and used challenges go back as well. Afterwards look at **Settings**, **Privacy and lock**, **Signed-in devices**, and sign out what should not be there.

## Every passkey and every recovery code is lost

With one recovery code left, use that instead: **Use a recovery code** on the first page.

These steps open set-up again. **Your records stay.** Passkeys, the MPIN, recovery codes and signed-in devices are gone. In this order, so that the old set-up code never opens anything:

1. Make a new set-up code, and copy it.

   ```sh
   LC_ALL=C tr -dc '2-9A-HJ-NP-Z' </dev/urandom | head -c 16; echo
   ```

2. Give it to the app. Wrangler asks for the value: paste the code.

   ```sh
   pnpm exec wrangler secret put SET_UP_CODE --env=""
   ```

   **You see** "Success! Uploaded secret SET_UP_CODE". It works from then on, without a deployment.

3. Empty the seven tables of access. [The file](../../scripts/lost-everything.sql) names them, and the tests use the same file.

   ```sh
   pnpm exec wrangler d1 execute personal-tracker --remote --env="" --file scripts/lost-everything.sql
   ```

   It says that the database cannot answer meanwhile. Answer `y`. **You see** that seven queries ran.

4. Open the app **at once**, enter the new code, and go through set-up as in step 6 above. Your figures are there.

*Take back:* `wrangler d1 time-travel restore`, as above. The old passkeys then work again.

If somebody else may have been in the account, change the password and the two-factor sign-in of Cloudflare first.

## A secret was seen by somebody

- **The set-up code**, before there is an owner: `wrangler secret put SET_UP_CODE --env=""` with a new one. Afterwards it opens nothing.
- **`HMAC_KEY`**: `openssl rand -hex 32`, then `wrangler secret put HMAC_KEY --env=""`. Unlock with the fingerprint, and choose an MPIN under **Settings**, **Privacy and lock**, **Change MPIN**.
- **A recovery code**: **Settings**, **Privacy and lock**, **New recovery codes**. The old ones stop working.

## Where the facts are from

Checked on 26 December 2026: [secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [own domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/), [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/), [rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/), [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/), [limits of Workers](https://developers.cloudflare.com/workers/platform/limits/) and [of D1](https://developers.cloudflare.com/d1/platform/limits/), and `--help` of Wrangler 4.177.0.
