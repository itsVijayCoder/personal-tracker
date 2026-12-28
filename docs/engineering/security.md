# Security

The full design is in the spec, section 6, "Sign-in and lock", "Offline" and "Security". This page is what to check while writing code.

## What is protected, from whom

| Threat | Answer |
|---|---|
| A stranger finds the address | Pages hold no data. Every route needs a signed-in device except the few named ones. A stranger cannot write a row. |
| A stranger claims the app before the owner | Set-up needs a one-time code of at least 80 random bits, kept as a secret, and works only while there is no owner. |
| Someone picks up the unlocked phone | It locks by time away and by time untouched, decided by the server's clock. |
| Someone has the phone and guesses the MPIN | Five tries, counted before comparing, on the server. Then a fingerprint. |
| A copy of the database leaks | Tokens and codes are stored hashed, the MPIN as an HMAC with a key that is not in the database. |
| Another site sends requests | `SameSite=Lax`, an exact origin check on every write, no CORS. |
| A script gets into the page | A content security policy with hashes, no outside scripts, no HTML from data. |
| A CSV carries a trap | Read on the phone, limits on size and rows, shown as text, cells made safe on export. |
| Someone picks up the unlocked phone and copies everything | A copy needs the fingerprint. The permission is for one device and ten minutes, and is not a fresh check for anything else. |
| This repository is public | No secret, real name, bank, figure, address or email in code, tests, commits or pull requests. |

## Rules

- **The server decides.** A hidden button is not a check. Limits and rules from the form are checked again in the use case.
- **One wrapper.** Access is a field on the contract, read by `defineRoute`. No route checks a session by hand.
- **Secrets** are in `.dev.vars` locally, which Git ignores, and in Cloudflare's secrets. `.dev.vars.example` holds names and made-up values.
- **Compare secrets** with `crypto.subtle.timingSafeEqual` on equal-length hashes. Random values come from `crypto.getRandomValues`.
- **One use only** (challenge, grant, recovery code, becoming the owner) is a guard in the same batch as what it allows, never a read followed by a write.
- **A copy of the data** needs a grant of its own kind, `export`, which a fresh check is spent for. It is read again in the batch of every page, so signing a device out ends it at once. `ownTables` names what a copy has. A test wants every other table of the database in its list of those left out: sign-in, undo records and push addresses.
- **Tokens** are 256 random bits in a `__Host-` cookie: HttpOnly, Secure, `SameSite=Lax`. The database holds their SHA-256.
- **A library's error is not passed on.** SimpleWebAuthn names the challenge in its messages, so `passkey-checker.ts` answers with one sentence of ours and no `cause`.
- **Logs** hold the route name, a status, a reference id, an error's class and a time. Never a body, a row, a query value, a message of an error, a cookie or an address of a person. Cloudflare's own request logs hold addresses and search words, so they are off (`invocation_logs: false`, `redact_query_string: true`, no traces, no issues).
- **Errors** to the browser never contain SQL, a stack or another record's data.
- **Every page has its own policy** in `_headers`, written by the build, and no two rules match one address. The page for unknown addresses carries its policy inside, in a `<meta>` tag, because its address cannot be named.
- **Nothing personal is cached:** `no-store` on every answer, and the service worker keeps only pages, scripts and styles.
- **Dependencies** are few, exact versions, with install scripts off unless listed. `pnpm audit` runs in the gate.

## Tests every route gets for free

A table test reads the contracts and checks each one: signed out gives 401, locked gives 423, a wrong origin gives 403, a broken body gives 422 and a body that is too large 413. A new route is covered the moment it is declared.
