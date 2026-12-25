# M16 Offline and delete

**Vision:** the tunnel, the lift and the bad café network do not cost an entry. And everything the app knows can be taken out of it, completely, by the owner alone.

**Builds:** opening and adding offline; the waiting list; matching when entries arrive; "Delete everything"; signing out cleanly.
**Not here:** figures offline, which the lock does not allow; syncing two offline devices with each other.
**Branch:** `feat/m16-offline-and-delete`
**Read:** spec 6 "Offline", 4.2 "Possible match", 6 "Security" on delete and export; [security](../engineering/security.md).
**Skills:** `security`, `playwright`

## Contracts

```ts
// client/offline
export interface Waiting { clientId: string; generation: number; contract: string; input: unknown; enteredAt: number; refused: { code: ErrorCode; message: string } | null }
export const outbox: { add; list; send; retry; remove; count }
// generation: which life of the data it was typed in. It comes with the names and is sent with every waiting entry.
// `names`: accounts, categories, icons, colours and order, without any amount, budget or person
```

## Tasks

#### 1. `feat(client): open the app without a network`
- The service worker keeps pages, scripts and styles of one version; an update takes over at the next open, never while something is half-written. It stores no answer of `/api`.
- **Tests:** offline, the app opens on Add with the number of waiting entries; after a deployment the old version is gone and a waiting entry is still there; the cache holds nothing from `/api`, checked by reading it.

#### 2. `feat(entry): keep entries until they can be sent`
- Every Add form saves to the waiting list first. Sent in order when online and unlocked. `busy`, a lost connection and a locked app keep an entry waiting; only a refusal with a reason asks you. "Someone will pay me back" and the effect say that they need a connection.
- **Tests:** closing the browser, a restart of the phone and an update keep the list; the answer is lost after the server saved: one entry; two tabs send once; `enteredAt` is the time it was typed, so a balance check in between is respected.

#### 3. `feat(entry): settle doubts when entries arrive`
- A closed account or hidden category is refused with the reason, and the entry waits for another choice. A possible bill becomes the "Possible match" card, and the bill is not assumed until it is answered.
- **Tests:** both answers of the card; the job in between leaves the bill alone.

#### 4. `feat(access): leave nothing behind on a device`
- Signing out clears the list, names and preferences that say something, after a warning when entries wait. The lock screen shows only their number.
- **Tests:** after signing out, storage, caches and IndexedDB hold nothing personal, checked by listing them all.

#### 5. `feat(settings): delete everything`
- DELETE typed out, a fresh check, an offer to export first. Removes all records, undo records and imports, raises `data_state.generation`, and keeps owner, passkeys and devices.
- The server refuses a waiting entry from an older generation. The device that holds it says "Typed before everything was deleted", with "Throw away" first and "Add anyway" second. It is never sent by itself.
- **Tests:** every table with personal data is empty and the start lists are back; the test reads the table list from the schema, so a new table cannot be forgotten; set-up stays closed; other devices show the empty app; a second device with a waiting expense, idea and weight comes back online after the deletion, and all tables stay empty until its owner chooses.

#### 6. `test(entry): lose the network halfway`
- **Story:** add three entries offline, one that matches a bill and one into an account closed elsewhere, restart, come back, answer, and check every balance. Then delete everything.

## Review focus

1. Private windows and a full disk: storage fails, and the form says so before you type (task 2).
2. The session ended while entries were waiting: they survive signing in again (task 2).
3. A waiting entry from an older version of the app still fits the newer schema, or explains itself (task 2).
4. The browser removes stored data after weeks unused: the app says that waiting entries are only on this phone (task 1).
5. Deleting everything while another device has waiting entries (task 5).

## Done when

- Turning the network off at each step of the money story loses nothing and doubles nothing.
- Everything stored on a device is listed in the guide, in plain words.
