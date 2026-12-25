# M3 Data and API core

**Vision:** the parts nobody sees and everybody relies on. Whatever a later milestone saves, it is stored completely or not at all, it can be undone, and it cannot arrive unchecked.

**Builds:** the database client and first tables, commit, undo, the full route wrapper, the typed caller with instant updates, and settings described once.
**Not here:** real sessions (M4). Until then the access check refuses everything that is not `open`, and tests pass in their own.
**Branch:** `feat/m03-data-and-api`
**Read:** [architecture](../engineering/architecture.md) "The contracts", [data](../engineering/data.md), [security](../engineering/security.md), ADR 0002 and 0005; spec 6 "Data", "Data flow", "Routes".
**Skills:** `workers-best-practices`, `zod`, `tanstack-query`, `superpowers:test-driven-development`

## Contracts

```ts
// platform/database: openDatabase(env), schema/*.ts, tables.ts, makeCommitter(database)
// tests/memory: memoryStore(rows) gives a Committer and readers over plain objects

// shared/commit.ts as in architecture.md, plus one-time things:
export type Once = { kind: "grant" | "challenge" | "recovery" | "owner"; key: string }
commit(changes, { label, undo, once?: readonly Once[] }, context)

// server/access.ts, filled in by M4
export interface AccessCheck { (request: Request, needed: Access, now: number): Promise<Context> } // one batch: session, revision, time zone

// modules/settings/domain
export interface SettingDefinition<K extends SettingKey> {
  key: K
  group: "look" | "home" | "money" | "adding" | "reminders" | "health" | "privacy" | "data"
  title: string
  note?: string
  schema: z.ZodType<Settings[K]>
  initial: Settings[K]
  control: { kind: "switch" } | { kind: "choice"; options: readonly { value: Settings[K]; label: string }[] }
}
// The first setting that needs them adds: control { kind: "amount" } | { kind: "page"; href: string }, show?: (value) => string
export const settingsContracts: { get; save; undo }

// client
call(contract, input), queryKeys, useChange(contract, { update, message })
// useChange: applies `update` to the cached data, sends, rolls back on refusal, shows Undo
```

## Tasks

### 1. `feat(platform): open the database with its first tables`

- `settings` (one row, id `settings`), `data_state` (one row: `generation`, `revision`), `changes`, `used_once` (kind and key, unique together), and `commit_guard`, which stays empty: a commit puts a 0 into `same_revision` or `same_versions` when something has moved, and the constraint that breaks has a name that says which. First migration, which also writes the rows of `settings` and `data_state`. `pnpm db:generate`, `pnpm db:migrate:local`. Workers tests apply migrations to a fresh database for each file.
- **Tests:** foreign keys are on; a second `settings` row is refused.

### 2. `feat(platform): store a list of changes completely or not at all`

- `makeCommitter`: guard statement first, then the changes, then the undo record, in one `batch`. Tables come from one map, so a new table is one line.
- **Contract tests, against both versions:** three changes of which the last breaks a constraint store nothing; a moved `version` gives `conflict` and stores nothing; a moved `revision` gives `busy` and stores nothing; two commits that read the same revision and change different rows: one is stored; a `once` key used twice, also by two commits at the same moment, succeeds once; `version` goes up by one and `updatedAt` is the context's time; more than 90 bound values are split without leaving the batch; an empty list is allowed and stores nothing.

### 3. `feat(settings): undo any change`

- `undoChange` turns the stored list round and commits it. Changes older than a day are removed by a later scheduled job, so undo says "Too late to undo".
- **Tests:** insert, update and delete are each undone to the same row; undoing twice does nothing and says so; if the row changed since, nothing is touched and the message says so; undo of a group of changes is again one commit.

### 4. `feat(server): check every request in one wrapper`

- `defineRoute` in full: origin on writes, access together with `data_state` in one batch, body limit (100 KB, more only by a field on the contract), Zod, use case, statuses, `no-store`, log. It runs a use case once.
- **Test with a made-up rule** "at least one row must remain": of two removals of different rows at the same moment one is stored and the other answers `busy`; sent again, it is refused by the rule. Against D1.
- **Test:** a commit that lands between the access check and the use case's own commit gives `busy`, so nothing is stored on a permission that has ended.
- **Table test over every contract** as described in security.md, and: every contract has one route and the reverse; the list of routes that are not `unlocked` equals a list in the test.
- A `GET` can never change data: a test spies on `commit` for every read contract.

### 5. `feat(client): update at once and roll back on refusal`

- `call` sends a request again on `busy`, three times in all with a short random wait, and on nothing else. Query client (refetch on return to the app, no retry on 4xx), `queryKeys`, `useChange`, `UndoToast` wired to `undo`. On `locked` the cache is cleared and the lock store is told.
- **Tests:** the new value shows before the answer; a refusal brings back the old one with the reason; two quick changes to the same row are sent in order; `busy` twice and then stored shows no message; `busy` three times brings the old value back and offers to try again; Undo after a later change explains itself.

### 6. `feat(settings): describe each setting once`

- `SettingDefinition`, the registry, `getSettings`, `saveSetting`, and `SettingsGroup`, which draws a page from the definitions with `SettingRow`.
- The registry starts with the Look group, which the device already knows. Each later milestone adds its group together with what the setting does. The page `/settings/look` itself is M10.
- `store` puts a setting into the column of its name if there is one, a Look setting into `look` and any other into `layout`, so only a setting that a rule uses needs a migration. `POST /api/settings/save` takes `{ key, value }` and no version: the last choice wins.
- Stored JSON (`look`, `layout`) is parsed on reading. An unknown or broken value becomes its initial value, never an error page.
- **Tests:** every definition's `initial` passes its own schema; a value outside the schema is 422; every key in the `settings` table has a definition and the reverse; the page changes a switch and a choice with the keyboard.

## Review focus

1. Two devices save the same row in the same second: one wins, the other is told (task 2).
2. The connection drops after the server saved and before the answer arrived: trying again does not store it twice. Every insert carries an id made by the browser (task 5).
3. An undo record holds rows, so it is personal data: it is removed after a day, is in no log, and only `undo` can read it (task 3).
4. A setting removed in a later version is still in the stored JSON (task 6).
5. A request without an `Origin` header, or with `null`, cannot write (task 4).

## Done when

- The contract tests pass for the D1 and the in-memory version.
- A sample feature in the tests, one table with save, list and undo, needs no code in `platform`, `defineRoute` or `client`, only its own files and one line in the table map and container.
