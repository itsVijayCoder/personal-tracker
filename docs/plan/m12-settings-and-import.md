# M12 Settings and your history

**Vision:** it works well without ever opening Settings, and becomes yours when you do. And you do not start from zero: the history of another app can come along.

**Builds:** the Home, Money and Adding groups; learned words; bringing in a CSV file.
**Not here:** Health and Reminders groups (M13, M15), delete everything (M16).
**Branch:** `feat/m12-settings-and-import`
**Read:** spec 4.11, 4.10 "Bringing in your history", 6 "A CSV brought in is treated as untrusted text"; the prototype's Settings, all of it.
**Skills:** `security`, `vercel-composition-patterns`

## Contracts

```ts
// modules/settings/domain/import, pure and used on the phone
export const readCsv: (text: string) => { header: string[]; rows: string[][]; problems: Problem[] }
export const guessColumns: (header, sample) => ColumnMap
export const toEntries: (rows, map, lists) => { entries: ImportEntry[]; problems: Problem[]; byMonth: MonthSummary[] }
export const clientIdOf: (entry: ImportEntry, nth: number) => string
// table: imports, with rows done, and rows done today (UTC day). New column: transactions.importId
// use cases: startImport, addImportBatch (100 at a time), removeImportBatch, importState
export const IMPORT_ROWS_A_DAY = 5000
```

## Tasks

#### 1. `feat(settings): arrange Home and the menu`
- Main figure, cards on or off, order and visibility of sections, three places for the bar.
- **Tests:** a place that leaves the bar is in the More menu; Home and Add cannot leave; each main figure has its own sentence.

#### 2. `feat(settings): change how money is counted`
- Cushion, monthly budget, budgets on or off, start of the month, card bills paid from, payday and salary, with a line that shows the effect before you choose.
- **Tests:** switching "now" to "next" shows both figures; changing the month start changes no balance and not safe to spend.

#### 3. `feat(settings): make adding fit your habits`
- What + opens, usual account, income account, category order, "Add again", areas shown, learned words with Forget.
- **Tests:** Money cannot be hidden from Add; a forgotten word no longer picks a category; "most used first" does not reorder while the screen is open.

#### 4. `feat(settings): read a file from another app on the phone`
- Commas, semicolons and tabs; quotes and line breaks inside them; a byte-order mark; dates as day first, month first or year first, with a question when a file fits two; amounts with grouping, brackets for minus, or two columns.
- **Tests:** a list of 20 made-up files in `tests/fixtures/csv`, good and broken; 5 MB and 20,000 rows are the limits and are said; nothing is sent before you agree.

#### 5. `feat(settings): bring in entries and take them out again`
- Matching accounts and categories, creating missing ones, the summary by month, batches of 100 with progress, removing a whole import.
- Each row costs about seven of the 100,000 rows that D1's free plan lets the whole account write in a day, because every index counts. So the server takes at most 5,000 rows a day, adding and removing together. A larger file says before it starts how many days it needs, keeps its place, and goes on when the app is open on a later day. The file stays on the phone that started it. The summary and charts say "3 of 4 parts brought in" until it is complete.
- **Tests:** the same file twice adds nothing; two equal rows in one file are two entries; rows before the first check change no balance; rows after it are listed and you choose; a lost connection halfway goes on where it stopped; 12,000 rows take three days, with a moved clock, and the rows written each day, as D1 reports them, stay under 50,000; the limit follows the UTC day; removing takes out exactly its entries, also after some were edited, and says so.

#### 6. `test(settings): move in from another app`
- **Story:** change six settings and see each at work, then bring in a year, look at the charts, remove it, and be exactly where you were.

## Built ahead: Install app

Asked for by the owner and built before M8 (`feat/install-app`, v0.7.2). It is here because it is a row of Settings and needs nothing of M16: no browser asks for a service worker before it installs an app.

- `installState` in `modules/settings/ui/install-state.ts` is the whole decision, one state for each sentence of the row. Its test is the table of browsers.
- `client/stores/install.ts` keeps the browser's offer, which comes once and early. `app/install-offer.tsx` listens on every page.
- On iOS 17.2 and later, and on a Mac, the browser copies its cookies into the new app. After that the two share nothing. They start with the same session, and a fingerprint unlock in one gives it a new token, so the other has to sign in again. The sheet says it.
- The guide of M10 and the notifications of M15 can point to this row. An iPhone allows notifications only in the installed app.
- Names in menus were checked in December 2026: Safari of iOS 26 and 27, iPadOS and macOS, Chrome, Firefox. They are in `install-sheet.tsx` and `install-row.tsx`.

## Review focus

1. A file with formulas, HTML or 5,000 characters in a note is shown as text and cannot break the page (task 4).
2. Dates such as 03/04/2026 are never guessed silently (task 4).
3. An import touches a closed account or a hidden category (task 5).
4. Settings changed on two devices at once (task 1).
5. A learned word that is also an account's name (task 3).

## Done when

- Every setting in the spec's table for these groups exists, is drawn from its definition, and has a test that it does something.
- Settings pages contain no drawing code of their own: `SettingsGroup`, `ListEditor` and the forms do it.
