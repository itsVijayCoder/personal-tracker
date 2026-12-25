# M4 Sign-in and lock

**Vision:** a lock that is real, and that takes less than a second. The server gives nothing to a locked or unknown device, whatever the page does.

**Builds:** set-up with a one-time code, passkeys, sessions, fingerprint and MPIN unlock, lock timing, recovery codes, devices, fresh checks for sensitive actions, the lock and sign-in screens, the Privacy settings, and the kit for the first test on Cloudflare.
**Not here:** first-run steps about money (M9), notifications (M15), clearing offline data (M16).
**Branch:** `feat/m04-access`
**Read:** spec 4.8 steps 1 to 3, 4.9, 6 "Sign-in and lock", "Security", 7 (access tests); [security](../engineering/security.md); ADR 0003; [lock screens](../design/lock-screens.html), option A, and the prototype's lock.
**Skills:** `security`, `workers-best-practices`, `better-accessibility`, `superpowers:test-driven-development`

## Contracts

```ts
// modules/access/domain
export const LIMITS = {
  sessionDays: 90, challengeMinutes: 5, freshMinutes: 5, recoveryMinutes: 10, setUpMinutes: 10,
  idleMinutes: 5, reportSeconds: 30, pinTries: 5, pinLength: 6, recoveryCodes: 8, codeBits: 80,
} as const
export const isLocked: (device: DeviceTimes, lockAfterMinutes: 0 | 1 | 2 | 5, now: number) => boolean
export const pinProblem: (pin: string) => "length" | "repeat" | "run" | null

// modules/access/application/ports.ts
export interface AccessStore {                                              // single conditional updates, outside `commit`
  countTry(deviceId: string): Promise<{ allowed: boolean; left: number }>
  unlockWithPin(deviceId: string, pinHash: string, now: number): Promise<boolean> // only while the stored MPIN still has this hash
  lock(deviceId: string): Promise<void>
  reportTouch(deviceId: string, at: { touch: number; report: number }, stillUnlockedSince: number): Promise<boolean>
}
export interface PasskeyChecker { startAdd; finishAdd; startUse; finishUse }  // SimpleWebAuthn behind it
export interface Secrets { hmac(purpose: "pin" | "challenge", data: Uint8Array): Promise<Uint8Array> }
```

The device of a request is not read through `AccessStore`: `makeAccessCheck` reads it in one batch with the revision, so that `commit` notices when either has changed since.

Times count as `now - then >= limit`. A longer `lockAfter` never opens a device whose time was over: a trigger writes its lock down first. A `lockAfter` of 0 is one minute on the server, because the phone may not manage to say goodbye.

Routes, all under `/api/access`: `state` (open: signed out, locked or unlocked, whether set-up is open, on a locked device how many MPIN tries are left, and on an unlocked one which step of set-up is missing), `set-up/start`, `set-up/finish`, `sign-in/start`, `sign-in/finish`, `recover/start`, `recover/finish` (open); `unlock/start`, `unlock/finish`, `unlock-pin`, `lock`, `sign-out` (device); `touch`, `devices`, `sign-out-device`, `passkeys`, `add-passkey/start`, `fresh/start`, `fresh/finish`, `codes-saved` (unlocked); `set-pin`, `add-passkey`, `remove-passkey`, `new-codes` (fresh).

## Tasks

### Part 1

#### 1. `feat(access): store owner, passkeys, devices and grants`

- Tables `owner`, `passkeys`, `devices`, `grants`, `pins`, `recovery_codes`, with their migration, and `AccessStore` with its twin. What was used once, a challenge among them, is in `used_once` from M3.
- **Contract tests:** six `countTry` calls at the same moment allow five; `reportTouch` changes nothing on a device that is already locked, even when it arrives late; a negative or future touch is refused.

#### 2. `feat(access): decide when a device is locked`

- **Tests, table:** unlocked just now: open. Last touch 4:59 ago with a report 10 s ago: open; 5:00 ago: locked, whatever `lockAfter` is. Last report 59 s ago with `lockAfter` 1: open; 60 s: locked. `lockAfter` 5 with a report 4:59 ago: open. Never unlocked: locked. A phone clock two hours wrong changes nothing, because only durations are sent.
- MPIN: `111111`, `123456`, `987654` and `012345` are refused, `112233` is allowed.

#### 3. `feat(access): become the owner with a set-up code`

- Challenge: 32 random bytes, purpose, device and expiry, signed. Set-up and recovery codes: 16 characters without look-alikes, shown in fours, compared as hashes.
- One commit writes the owner, passkey, device, spent challenge and the phone's time zone in `settings`, with `once: owner`. From here `Context.today` is a day in that zone.
- **Tests:** a wrong code writes no row; set-up is refused once there is an owner, also when two people finish at the same moment; giving up halfway leaves set-up open; a passkey answer without user verification, from a wrong origin or for a wrong host is refused.

#### 4. `feat(access): sign in with a passkey`

- Cookie `__Host-session`: HttpOnly, Secure, `SameSite=Lax`, 90 days, renewed with use. The database holds the SHA-256 of a 256-bit token.
- **Tests:** a challenge that was used, is 5:00 old, was issued for adding a passkey, or belongs to another device is refused; a sign counter that goes backwards is refused, and zero stays allowed for passkeys that have none; a request without a device writes no row, checked by counting rows around every open route; an expired device is signed out.

#### 5. `feat(access): lock and unlock with fingerprint or MPIN`

- Fingerprint unlock changes the token, sets the unlock time and clears the tries, in one commit with the spent challenge. The MPIN is an HMAC with a random salt. The try is counted before comparing. Unlocking with it and locking are `AccessStore` updates, so they never answer `busy` and one entry of the MPIN is one try.
- `AccessCheck` from M3 is filled in here: 401, 423, and 403 for a missing fresh grant.
- **Tests:** the fifth wrong MPIN switches it off until a fingerprint unlock, and a restart does not reset it; ten wrong tries sent together get five; a right one clears the count; a save from another device between counting and unlocking costs no second try and does not stop the unlock; an MPIN that was changed or removed in that moment does not unlock; a locked device can only unlock, lock or sign out; the old token stops working after a fingerprint unlock; **every route of the app** is refused when locked and when signed out (the table test from M3, now with real sessions).

### Part 2

#### 6. `feat(access): recover, and manage passkeys and devices`

- Eight codes, stored hashed. A valid one opens a ten-minute grant for one new passkey. Finishing it, in one commit, spends the code, removes old passkeys, the MPIN, other sessions and grants, and makes eight new codes.
- A fresh check gives a grant for five minutes and one action.
- **Tests:** cancelling keeps the code; a code works once, also twice at the same moment; the last passkey cannot be removed, also when two devices remove the last two different ones at the same moment; removing a passkey signs out nobody but is refused without a fresh grant; a device that is signed out from another one while it saves stores nothing; a grant for one device does not work on another; the set-up code does nothing after set-up.

#### 7. `feat(access): show the lock over any page`

- `AccessGate` around the app; the Quiet sky lock, always clear, with no figures or counts; the sign-in and recovery pages; set-up steps 1 to 3 on a `FirstRun` frame that M9 continues, with "I have saved these".
- The fingerprint is asked for at once where the browser allows it, and always has a button. Labels name what the device has.
- A locked page is taken out of the document, not covered. An address keeps the place, a store keeps a half-written entry.
- Reports every 30 s while visible, with the time since the last touch, move, scroll or key. A lock request on leaving when set to "at once". Leaving covers the screen. Locking clears the query cache and closes sheets, but keeps a half-written entry in memory only.
- **Tests:** a locked page has no figure anywhere in its text; after unlock you are on the page you left; without network the screen says that figures need a connection.

#### 8. `feat(settings): choose how the app locks`

- The Privacy group: lock after, fingerprint first, cover when switching apps, change MPIN, passkeys, devices with the last use and "Sign out", new recovery codes.
- `/settings` lists the groups that are built, and `/settings/privacy` is the first. `/settings/mpin` and `/settings/codes` open two steps of set-up again, without the navigation.
- `state` tells a locked page whether the fingerprint comes first. Off, the lock starts with the keys and asks for nothing by itself.
- A second passkey is suggested, and the only one cannot be removed. Removing one always asks for a passkey first, as it has no undo.

#### 9. `test(access): walk through the whole life of a lock`

- **Story,** with Chrome's virtual passkey device: set up, save codes, set an MPIN, lock, unlock with each, five wrong tries, recover with a code, sign out another device.
- `docs/runbooks/first-test-on-cloudflare.md` and `pnpm proof:prepare`: a separate test Worker and database in `wrangler.jsonc` under `env.proof`, the exact commands for the owner, a page that shows the processor time of each request, and a table to fill in. `docs/runbooks/release.md` for the real address, set-up code, secrets, and lost-everything recovery (spec, "Security"). Commands that create or deploy are written down, not run.
- `pnpm check:limits` measures sign-in and MPIN unlock locally. Target 5 ms.

## Review focus

1. The lock is on the server: with the page's JavaScript changed, a locked device still gets nothing (task 5).
2. A late touch report after a lock does not unlock (task 1).
3. Two tabs: locking one locks the other within its next request, and signing out one does not leave the other showing figures (task 7).
4. An iPhone keyboard or password manager does not offer to save or fill the MPIN (task 7).
5. A refresh during set-up, after the passkey and before the codes were saved, does not leave the owner without codes: set-up resumes, and new codes are made (task 7).

## Done when

- Every access situation in spec section 7 has a test, and all pass.
- The list of routes that are not `unlocked` is exactly the one above.
- A security review of `modules/access`, `server/define-route.ts` and `platform/crypto.ts` against [security.md](../engineering/security.md) has no open finding.
- The runbook has been followed on the local runtime as far as it goes without an account.
