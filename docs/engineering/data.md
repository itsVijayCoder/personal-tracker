# Data

D1 is SQLite. Drizzle defines the tables in `src/platform/database/schema/`, one file for each area, and drizzle-kit writes the SQL in `migrations/`. The list of tables and fields is in the spec, section 6, "Data".

## Rules

- Money is whole paise in an integer. Dates are `YYYY-MM-DD` text. Moments are integer milliseconds. Ids are UUIDs made by the caller.
- Balances are signed: what is owed is below zero.
- Constraints live in the database as well as in the code: foreign keys, `CHECK` for amounts above zero and for the shape of a transfer, partial unique indexes for names in use.
- Rows that can be edited have `version` and `updatedAt`. Every update names the version it read.
- History is never deleted: an account is closed, a category hidden.
- A rule that Undo could break is a constraint too, as Undo writes rows back without asking a use case. So an account points to its type together with what the type does.
- Calculated values are not stored. The spec lists them.

## Migrations

- One migration for each milestone that needs one, made with `pnpm db:generate` and read line by line before the commit. It is its own commit, or part of the commit that needs it.
- A column that points to another table is added in the same migration as that table or later. With foreign keys on, SQLite refuses inserts into a table whose parent does not exist, even for an empty value.
- Only add: a new table, a new column that is empty or has a default. The version already live must keep working while a new one is deployed.
- `0002` holds the only trigger, on `settings`. When drizzle-kit rebuilds that table the trigger is gone, and the migration must make it again. `unlock.test.ts` fails without it.
- A migration on `main` is never edited. Write another.
- `pnpm db:migrate:local` applies them locally. A remote database is the owner's step.

## Queries

- SQL is written with Drizzle in a module's `infrastructure`, or in `platform` for commit. Nowhere else.
- A read names its columns, uses an index, and is bounded: a page, a month, or everything after the last balance check.
- `EXPLAIN QUERY PLAN` runs in the tests for every read on `transactions`. A full scan fails. A database with ten years of entries holds each read to its rows as well, as an index can be the wrong one.
- A page of entries is 40, and one more to know whether others follow. Income and one account have two indexes to read, so a page of them takes 43 rows at most. Only a search looks at every entry, once, as a word can be anywhere. What is searched is always bound with `instr` and never a pattern, so `%` and `_` are ordinary characters.
- SQLite chooses the order of a join. Where a few accounts are to lead to their entries, `crossJoin` holds it to the order that is written.
- Rows of one table that a commit changes share statements, and only the columns that changed are sent. A new order of a hundred categories is three of them, and nineteen for the whole request.
- One screen is one request. A request is at most three batches: session and revision, the reads, the commit. A month has its start in the place of the commit. Only removing a category that has entries needs one more, for their ids.
- Home joins what it needs beyond the snapshot to the batch of the snapshot, so all of it is from one moment. What was typed today is found by `transactions_entered`, as it can be about any day.
- What belongs to a row and is short comes with it as one JSON value (`rowsOf`): the words of a category, the settlements of an item, the bills, checks and entries of a card.
- The settled past of an item is not read. A settlement that was stored with every date before it settled for good says so (`pastSettled`), and a read starts at the last of these. What was opened again is found by an index of its own.
- A month and the six-month charts come added up by SQL, by kind and accounts, and `addUpMonth` does the rest. A month holds its entries by day and category, and the days that it is compared with as one group. When a month starts has to be known first, so these two reads have a small batch before theirs.
- "Over time" goes back from the balances of today through the sum of each month. A month with checks also needs what came after its first and its last one. Loans go forward from a check, one entry after the other. What the app takes for paid and has not stored yet counts too, so the last point is always what Accounts shows.
- The page of one account goes back in the same way, but day by day, so its line ends every month where "Over time" does. The interest of a loan is worked out only on days on which something happened. Its entries are counted up to 1,000 and no further, as nobody reads a higher number.
- A category counts a salary in the month in which it was due, as the month does. Its list asks for those days too, so the count and the rows are about the same entries, and nothing dated after today is in either. What was lent for lunch is in that list and not in the figure, as it was not spent.
- `tests/months/plain-months.ts` works out the same day by day and shares no code with `src`. `months.test.ts` compares the two on random households, on D1 and in memory.
- Rows that must belong together come from one batch. Two batches can see two different states.
- A copy of everything is too large for one batch. Each page names the revision that its rows are of, the browser sends it along for the next, and a page of another revision is refused with `conflict`. The browser then starts again, three times at most. A new table goes into `ownTables`, a table before those that point to it.

## Limits to stay inside

| Limit | Allowed on the free plan | Our own ceiling |
|---|---|---|
| Processor time for one request | 10 ms | 5 ms |
| Statements in one request | 50 | 20 |
| Rows read for Home, with ten years of entries | none for one request | 3,000 |
| Bound values in one statement | 100 | 90 |

### Processor time

Cloudflare starts a new copy of the Worker as it likes, often for a single request. In a new copy, JavaScript compiles each function when it first runs, and Drizzle and Zod build what they need. In version 0.7.0 that was most of the time of a request: `access/state` took 22 to 33 ms in a new copy and 5 to 6 ms in a warm one. The start of the Worker is counted apart, and has a limit of its own of one second. So what does not depend on a request belongs there:

- `makeStores` writes every read as a prepared statement with placeholders, once. `prepareBatch` sends several of them together. A read that has a different shape each time, such as a page of entries, is still written in the request.
- `runAhead` runs once what is slow the first time and rests on nothing: the check of each input, a commit that reaches no database, a container with made-up settings, a made-up bill that is paid in every way, the scheduled jobs with nothing to do, and the passkey library with an answer that nobody can have signed.
- `makeContainer` is made for each request. Whatever comes from a secret, from the address or from the clock belongs there and never into the start, as Cloudflare can change a secret while a copy goes on running.

Cloudflare checks a new version without its bindings, and allows no random values and no requests while a Worker starts. A version that needs one of them is refused. Loading a large package only when it is needed makes it worse, as that moves its start into the request.

A scheduled run has the same 10 ms, and nearly always meets a new copy. Reading all the money is most of its time, so a job that found nothing remembers the day and the revision and waits for another. Measured on a Mac in a new copy, without the time of the database, with ten years of entries: 4 ms for a run that waits, as nearly all of them do, and 16 to 28 ms for one that reads the money. When Cloudflare stops one in the middle, what it saved is whole, and the next goes on with the rest. The test Worker has not run this yet.

Three things look at this, and none replaces another:

| What | Says | Does not say |
|---|---|---|
| `check-first-run`, in `pnpm build` | How much code a request runs for the first time, against a budget for each route. A count, so it is the same on a busy computer. Fails also when the start needs a binding or a random value | Anything in milliseconds |
| `pnpm check:limits` | How long sign-in and unlocking take in a warm copy, on this computer. By the clock, so only when it has nothing else to do | Anything about a new copy, or about Cloudflare |
| `pnpm proof:times`, with the test Worker | The processor time on Cloudflare, for new copies apart | Anything before a deployment |

## Ports and their twins

Each port has a D1 version and an in-memory version in `tests/memory`. One contract test file runs against both, with random data where the port adds something up. Use case tests then run on the fast one. What only the scheduled job uses, such as `ExpiredStore`, has no version in memory: its tests run on the database.
