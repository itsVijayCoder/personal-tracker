# Architecture

How the code is organised, where a new thing goes, and the few contracts everything is built on. What the app does is in the [design spec](../superpowers/specs/2026-12-25-personal-tracker-design.md). Why the big choices were made is in [docs/adr](../adr/README.md).

## The system

```mermaid
flowchart LR
  subgraph Browser
    P[Fixed pages<br/>Next.js export] --> U[Module screens]
    U --> Q[TanStack Query]
    U --> Z[Zustand<br/>interface state]
    U --> D1x[domain<br/>same rules as the server]
    Q --> C[client/api]
    O[(IndexedDB<br/>waiting entries)] --> C
  end
  subgraph Cloudflare Worker
    C -->|/api/*| R[server: defineRoute]
    CR[Cron, every 30 min] --> A
    R --> A[application<br/>use cases]
    A --> D2[domain<br/>rules]
    A -->|ports| I[infrastructure]
    I --> PL[platform: D1, commit, clock]
  end
  PL --> DB[(D1)]
```

One Worker serves everything. Pages are fixed files that hold no data, so they are free to serve and can leak nothing. Only `/api/*` and the scheduled job run code.

## Folders

```
src/
  app/              Pages and layouts. Arranges screens. No data, no rules.
  modules/<name>/   money, timeline, decisions, entry, review, health, ideas, documents, settings, access
    domain/         Rules, types, input schemas, route contracts. Pure functions. Runs anywhere.
    application/    Use cases, and the ports they need. Server only.
    infrastructure/ D1 readers and other real versions of the ports.
    ui/             This module's screens, components and query hooks.
  components/
    ui/             shadcn, as its CLI writes it.
    patterns/       Our shared components, built from ui/ and tokens.
  client/           API caller, query client and keys, Zustand stores, offline queue, service worker.
  platform/         Database client, tables, commit, clock, crypto. The only place that knows D1 details.
  server/           Hono app, defineRoute, container, scheduled job, and what runs ahead of a request.
  shared/           Money and date types, errors, contracts, commit types. No rules of any one area.
worker/index.ts     Hands /api to server/ and starts the scheduled job.
migrations/         SQL written by drizzle-kit, reviewed like code.
tests/              e2e, fixtures, helpers shared by tests.
```

Folders appear with their first file. A unit test sits beside its file as `name.test.ts`. Each folder inside a module has one `index.ts`; code outside that folder imports only that file. There are no other barrels. `package.json` says that importing a file does nothing by itself (`sideEffects`), so an `index.ts` brings only what is used of it into the first load of a page. A file that has to run on its own is imported for something it exports.

### Who may import what

| Folder | May import |
|---|---|
| `shared` | Nothing of ours |
| `modules/*/domain` | `shared`, other modules' `domain` |
| `modules/*/application` | `shared`, any `domain`, other modules' `application` without cycles |
| `modules/*/infrastructure` | `shared`, any `domain`, its own `application` (ports only), `platform` |
| `modules/*/ui` | `shared`, any `domain`, `components`, `client`, other modules' `ui` |
| `components` | `shared` |
| `client` | `shared`, any `domain` |
| `platform` | `shared`, any `domain` (types only) |
| `server` | `shared`, `platform`, any `domain`, `application`. Only `container.ts` also `infrastructure` |
| `app` | `shared`, `components`, `client`, any `ui` |
| `worker` | `server` |

A lint rule enforces the table and a test proves that the rule itself works. Both are in `lint/` and `tests/architecture/`. The rule covers packages too: `shared`, `domain` and `application` may use Zod and nothing else, so Hono, Drizzle, React and Next.js never appear there. Cycles between files fail in `pnpm cycles`.

### Where does it go?

1. Does it decide something about money, dates, health or access? `domain`.
2. Does it fetch, call a rule and save? `application`, one file for one use case.
3. Does it run SQL or call something outside the code? `infrastructure`, behind a port.
4. Is it seen on screen by one module? That module's `ui`.
5. Is it seen by two modules, or named in [ui.md](ui.md)? `components/patterns`.
6. Is it a type or helper with no opinion about any one area? `shared`.

## The contracts

These names are fixed. A milestone may add to them. Changing one needs an ADR, because later milestones are written against them.

### One contract for each route

A route is declared once, in the `domain` of its module, and used by both sides: the server to check the request, the browser to call it with types.

```ts
// shared/contract.ts
export type Access = "open" | "device" | "unlocked" | "fresh"
export interface Contract<I extends z.ZodType, O> {
  method: "GET" | "POST"
  path: `/api/${string}`
  access: Access
  input: I
  maxBytes?: number // the largest body, 100 KB without it
  readonly _output?: O // a type only, never set
}
export const contract: <O>() => <I extends z.ZodType>(c: Omit<Contract<I, O>, "_output">) => Contract<I, O>

// modules/money/domain/contracts.ts
export const moneyContracts = {
  saveEntry: contract<SaveEntryResult>()({ method: "POST", path: "/api/money/save-entry", access: "unlocked", input: saveEntryInput }),
}

// server/routes/money.ts
defineRoute(moneyContracts.saveEntry, (use) => use.money.saveEntry)

// modules/money/ui/use-save-entry.ts
call(moneyContracts.saveEntry, input) // input and result are typed
```

- Reads are `GET /api/<module>/<view>`, with the input in the query. Writes are `POST /api/<module>/<use-case>`, with a JSON body. Paths hold no ids.
- `defineRoute` does, in this order: origin (writes), session and revision in one read, lock, fresh grant, body size, Zod, use case, response. Every answer has `cache-control: no-store`.
- `unlocked` is the normal access. A test lists every route that is anything else, so opening one is a visible change.
- A second test checks that every contract has exactly one route and every route a contract. It finds the contracts in each module's `domain/index.ts`, and sends every route what [security.md](security.md) says it must refuse. A read that cannot be asked with an empty input gets an example there.
- `server/access.ts` holds the access check. `defineRoute` gets it with the container, so a test brings its own. What each access needs is one function, `refusal` in `modules/access/domain`.
- An `open` route knows the device too, if there is one, and never refuses because of it.
- A session and a grant travel in cookies that no script can read. A use case that hands one out gives it beside its answer, as `WithTokens`, and its route is made with `defineTokenRoute`. So no token can end up in an answer.
- `context.grant` is a permission that the request brought and that still counts. A use case that rests on it puts it into `once`.

### A use case is a function

```ts
// shared/use-case.ts
export interface Context { now: number; today: DateKey; timeZone: string; deviceId: string | null; grant: Permission | null; revision: number; generation: number }
export type UseCase<I, O> = (input: I, context: Context) => Promise<O>

// modules/money/application/save-entry.ts
export const makeSaveEntry = (ports: {
  entries: EntryReader
  accounts: AccountReader
  commit: Committer<MoneyRows>
}): UseCase<SaveEntryInput, SaveEntryResult> => async (input, context) => { ... }
```

Always the same five steps: read what is needed, check that it is allowed, decide with `domain`, build the list of changes, commit once. `server/container.ts` is the only place that joins use cases to real ports. Its `makeStores` makes what rests on the database alone, once, when the Worker starts. Its `makeContainer` does the rest for each request ([why](data.md#processor-time)). No dependency injection library, no classes with state.

### One way to change data

D1 has no open transactions, so a use case works out its whole list of changes and hands it over once.

```ts
// shared/commit.ts
export interface Stored { id: string; version: number; updatedAt: number }
export type Change<R> = { [T in keyof R & string]:
  | { op: "insert"; table: T; row: R[T] }
  | { op: "update"; table: T; before: R[T]; after: R[T] }
  | { op: "delete"; table: T; before: R[T] }
  | { op: "repoint"; table: T; column: keyof R[T] & string; ids: readonly string[]; from: string; to: string } }[keyof R & string]
export interface Once { kind: "grant" | "challenge" | "recovery" | "owner"; key: string } // the key is a hash or an id
export type Committer<R> = {
  commit: (changes: readonly Change<R>[], about: { label: string; undo: boolean; once?: readonly Once[]; isUndo?: boolean }, context: Context) => Promise<{ changeId: string | null }>
}
```

- The D1 version turns the list into one `batch`: a guard, then the changes, then the undo record. All of it is stored, or none.
- **Commits happen one after the other.** `data_state` is one row with a `revision`, which every commit raises by one, and a `generation`, which only "Delete everything" raises. `defineRoute` reads it in the same batch as the session, **before** the use case reads anything, and puts it into the `Context`. The guard fails if it has moved since. So whatever was decided from what was read, such as "this device is signed in", "another passkey remains" or "the goals still fit into the savings", is still true when it is stored. Nobody has to remember which decisions need protection.
- When the revision has moved, the answer is `busy`, and it promises that the request changed nothing. The server does not try again. The browser's `call` sends the same request again after a short random wait, three times in all, so each try passes sign-in, lock and grant afresh and has a request's full limits. After the third the screen says "Could not save just now" and offers to try again.
- **To keep that promise, a use case either commits or makes single conditional updates, never both.** The second kind is for the few things that must count at once or may not be repeated: an MPIN try, unlocking with the MPIN, a touch report, locking, the record that a notice is about to be sent, and throwing away what nobody can use any more. They have their own small ports, such as `AccessStore` and `ExpiredStore`, do not raise the revision and never answer `busy`.
- Each scheduled job gets its own fresh `Context`. One that is `busy` leaves its work to the next run, because jobs look at what is still open. One that fails stops no other. Each writes one line into the log, as a request does, with its name in place of the route.
- A job that found nothing to do is not run again until something is saved or the day is another (`quiet_jobs`). So its answer may rest on the stored rows and on `today`, and on nothing else. One that goes by the clock always says that it found something.
- `version` on a row answers a different question: did somebody change this row since the person opened the screen?
- `once` names things that may be used a single time, such as a grant or a recovery code. They are kept in `used_once`, whose key is unique, so the second use breaks the batch.
- A use case makes a new row with version 0. `commit` stores every row with the next version and the time of the context, so an old version never fits again. Undo raises the version too, and keeps the time that the row had, except for the settings, whose time is the clock of the lock. `stamp` gives a use case the row as it will be stored.
- `repoint` is for rows by the thousand that point to one row and are to point to another, such as the entries of a category that goes. It is one statement, and names the rows by id only ([0007](../adr/0007-many-rows-that-point-elsewhere.md)).
- One commit changes a row at most once. The order of the list is the order in which it is stored.
- `BrokenConstraint` means that the database refused a row. A use case checks first, so it is a bug there and answers `unexpected`.
- A new table is one line in `platform/database/tables.ts`.
- Undo is the same list turned round: insert becomes delete, `before` and `after` swap. The record of a commit keeps the `revision` that it left, and Undo is refused once that is another one. So it gives back a state that was right, asks no rule and works out nothing anew. What time has brought since is the job's. No use case writes its own undo.
- `AppError("goals")` is a question, not a failure: the change would leave the goals with more than there is. Its detail says how much and which goals. `use-change.ts` asks, and sends the same change again with `fromGoals`. So no form has a check or a question of its own.
- A moved version is `AppError("conflict")`. The screen says what happened and shows the current values.
- Readers never write.

### Errors

```ts
// shared/errors.ts
export const STATUS = {
  invalid: 422, signed_out: 401, locked: 423, needs_fresh: 403, wrong_origin: 403, not_found: 404,
  conflict: 409, busy: 409, goals: 409, rule: 422, too_large: 413, too_many: 429, unavailable: 503, unexpected: 500,
} as const
export type ErrorCode = keyof typeof STATUS
export class AppError extends Error { constructor(readonly code: ErrorCode, message: string, readonly detail?: Record<string, string>) }
```

| Kind | Example | What the code does |
|---|---|---|
| Expected | A closed account, a changed row, a wrong MPIN | Throws `AppError`. The route turns it into `{ code, message, detail }` with its status. The screen says what to do next. |
| Unexpected | The database is down | Not caught. The wrapper logs the route name, a reference id, the error's class and, for D1, its `SQLITE_…` code, and answers `unexpected` with that id. It never logs a message or a stack, because Drizzle and SQLite put values into them. |
| Impossible | A fraction of a paisa inside `domain` | `invariant()` throws. It is a bug, so it is loud. |

A `catch` handles the error or throws it again. Never return zero or an empty list because something failed: a wrong confident number is the worst thing this app can do.

### New behaviour is a new file

| To add | Write | List it in |
|---|---|---|
| A decision card | one `DecisionRule` | `modules/decisions/domain/rules/index.ts` |
| A setting | its key in `Settings`, one `SettingDefinition` | `modules/settings/domain/definitions/index.ts` |
| An account behaviour | one `Behaviour` | `modules/money/domain/behaviours/index.ts` |
| A form on the Add screen | one `EntryForm` | `modules/entry/ui/forms/index.ts` |
| An area on Home | one `GlanceTile` | `modules/timeline/ui/tiles/index.ts` |
| A typing rule | one `EntryRule` | `modules/entry/domain/rules/index.ts` |
| A scheduled task | one `Job` | `server/jobs/index.ts` |

Code outside `behaviours/` never compares a behaviour's name. If you want to write `if (type === "card")`, the behaviour is missing a field or a function. A lint rule looks for it.

### One rule for money

`effect(entry)` in `modules/money/domain/effect.ts` says what an entry does to each account. Balances, charts, previews, undo and the scheduled job all use it. SQL never repeats it: a reader groups rows by kind and accounts and sums the amounts, and because `effect` is linear, one call for each group gives the total.

The browser and the server run the same `domain` code on the same `MoneySnapshot`, so the figure cannot change when the server answers.

## Data in the browser

| What | Where |
|---|---|
| Anything from the server | TanStack Query, keys from `client/query-keys.ts` |
| Chosen day, draft entry, lock, open sheet | Zustand, one small store for each concern in `client/stores` |
| A filter or a chosen tab | The address |
| A form being filled in | The form |
| Entries waiting to send, names for offline use | IndexedDB, from M16 |

- A write goes through `useChange(contract, { update, message })`. `update` shows it at once with the domain function, `message` says it when it is stored. A refusal puts the old value back and says why. A decision card, whose answer can be a write of any module, uses `useSend` with the contract that the card names.
- A form that must not lose what was typed waits for the answer: `mutate(input, { stored, refused })` hears it in place of the toast. It reads its lists with `useKept`, which keeps the last answer when reading again fails.
- Changes are sent one after the other, so two quick ones never make each other busy. After the last answer everything is read again, because a change can touch any figure.
- A refusal also takes back what waits behind it, and says so. Those changes were made on top of the refused one and carry the version it would have made, which may be another device's by now.
- A read is `useAnswer(contract, input)`. It gives `loading`, `failed` or `there`, and no old answer when reading again failed. It is repeated when the server could not be reached, never when somebody refused. A figure that is only right on its day reads with `useAnswerOfToday`: an answer from before midnight is `loading` again.
- `call` sends a request again only on `busy`, three times in all. "Try again" sends the very same input, so a new row cannot be stored twice.
- `client` may not use components. It puts a message into `stores/notice.ts`, and `app/notices.tsx` shows it as a toast.
- `locked` and `signed_out` clear the query cache and the message, and tell `stores/lock.ts`. The request on its way is stopped, what waits is not sent, and none of it stays in memory: `changes.test.ts` proves that with the garbage collector. Changes are not TanStack mutations, because those keep what was sent.
- **The lock takes the page away.** `AccessGate` in `modules/access/ui` stands around every page and draws it only while `state` says that the device is unlocked. On a lock the page and its sheets leave the document, so nothing can read or reach them, and what a page keeps in its own state is gone. A half-written entry belongs in a store. Only the server opens the gate: every lock and every return asks `state` again. A lock or a sign-out also tells the other tabs of the browser, which then ask too.
- **Two clocks.** While the page is open it locks itself after five idle minutes or too long away, also without a connection. The server decides the same from its own clock and is the one that counts. The page never sends a time, only how long ago the last touch was.
- Query hooks live in the module's `ui` and are named after what they give: `useHome`, `useEntries`, `useSendEntry`.

## Principles, as used here

| Principle | In this project |
|---|---|
| Single responsibility | A page arranges, a component shows, a domain function decides, a use case orders the steps, a reader fetches, one commit stores. |
| Open for extension | The registries above. |
| Substitution | Every port has an in-memory version. Both pass the same contract tests. |
| Small interfaces | A use case names the reads it needs. A component takes the values it shows, not a row. |
| Dependency inversion | Ports are declared by `application` and filled in by `container.ts`. Time is a port. |
| DRY | One home per fact: a Zod schema gives the form, route and type; a token gives every colour. `pnpm dup` fails on copied code. |
| YAGNI | Shared code appears at its second real use. No option, layer or package "for later". |
| KISS | A plain function before a class, a platform feature before a package. |

When two of these pull apart, choose the version that is easier to delete.

## TypeScript and React

- `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` are on. No `any`, no `!`, no cast that hides a wrong type.
- Let types be inferred. Write them for exported inputs, component props and shared data.
- Outside data is parsed with Zod once, at the edge. Inside, trust the type.
- States that exclude each other are a union, not two booleans.
- `null` means "not known". Zero is a real value.
- Named exports only, except where Next.js requires a default. File names are kebab-case.
- Components are compositions. Prefer `children` and small parts to a component with many boolean props.
- React Compiler is on, so no hand-written `memo`, `useMemo` or `useCallback` unless a measurement needs one.
- Effects are for things outside React. Calculated values are calculated.
- Comments say why, briefly. Prettier decides formatting.

## What makes it scale

It serves one person, so scale here means size of history and size of code, not traffic.

- **History:** every list is paged, every chart is one grouped query on an index, and balances start from the last check instead of the first entry. A test fills ten years of entries and holds each read to its row limit.
- **Code:** a new area is a new module folder and one line in four registries. Nothing existing is edited.
- **Platform:** everything outside `platform`, `server`, `infrastructure` and `worker` is free of Cloudflare, and `domain` is free of the browser too, so another host or a native app can reuse it.
