# M10 Spending and accounts

**Vision:** "where did it go?" answered by looking, not by reading. And a balance you can trust, because checking it takes ten seconds. After this milestone the app is ready for real money.

**Builds:** the Spending and Accounts tabs; a page for one account and for one category; balance checks; the money charts; the Look settings; export.
**Not here:** Income and Plan (M11), bringing in history (M12).
**Branch:** `feat/m10-spending-and-accounts`
**Read:** spec 4.10 "Spending", "Accounts"; 5 "Balances", "Spending", "The money month"; 4.11 Look and Your data; 6 "Export"; design system "Money and charts"; the prototype's Money pages.
**Skills:** `data-visualization`, `dataviz`, `better-accessibility`, `performance`

## Contracts

```ts
// GET /api/money/month?start= -> totals by day, category, account, last month up to the same day, the largest expenses
// GET /api/money/entries?on= -> the entries of the chosen day, by the route of All entries
// GET /api/money/history?months=6 -> income, spending, paid to loans; balances by account at the end of each month and before the first
// GET /api/money/account?id= , GET /api/money/category?id=
// POST /api/money/check-balance { id, accountId, date, amount, expected, rows: [{ key, change, otherId, was, happened, beforeOther }],
//   missedWithdrawal } -> what the app thought, every row that the screen showed, what it said there and what was answered
<ChartFrame title table> <Skyline> <PairedBars> <TrendLine> <WalletStack>   // every chart has a text version from ChartFrame
```

## Tasks

### Part 1

#### 1. `feat(money): read months and history in one grouped query`

- **Contract tests:** totals equal the domain's on random histories; days, categories and accounts add up to the same month; "Over time" shows the checked figure in a month that has a check; loans include interest; ten years of entries stay under the row and time limits.

#### 2. `feat(ui): draw money charts anybody can read`

- `ChartFrame`, `Skyline`, `PairedBars`, `TrendLine`, `WalletStack`. SVG drawn by us, with one scale helper.
- **Tests:** the skyline is a slider with a day and an amount; tap, drag and keys pick the same day; an empty month, one day, a day a hundred times larger than the others; a table is there for a screen reader; a stack of twelve accounts is reachable by keyboard.

#### 3. `feat(money): show where the month went`

- `/money`: header, months, skyline, today, where it went, how you paid, against last month, the three buttons. Parts not built yet are not shown.
- **Tests:** picking a day changes the figure and the list; "Against last month" compares the same day and is hidden until last month was complete; a category that is mostly one bill is not amber; the parts of "How you paid" and the lines below it add up to the total.

#### 4. `feat(money): show every account and what is in it`

- `/money/accounts`: the stack, actions by behaviour, savings, investments, loans, Over time as have, owe and difference.
- **Tests:** a card shows its bill, closing day, payer and limit used; people are part of the sum; a closed account is not shown but counts in its past months.

### Part 2

#### 5. `feat(money): open one account or one category`

- `/money/account?id=`, `/money/category?id=`. An unknown id says so and offers the list.

#### 6. `feat(money): check a balance against the real one`

- "Adjust" with "Has this gone out?" and "Is this already in?", by the rule in spec section 5, "What a check asks about"; cash below zero and the missed withdrawal; checking a card or its payer with an open bill. One pure function in `timeline/domain` gives the rows and what a check stores, for the sheet, its preview and the server.
- The server works out the rows again. It refuses with `conflict`, and stores nothing, when something about a row has changed, when the app thinks by now that the account holds something else than the screen said, or when a row that has to be answered was not sent.
- **Tests:** the spec's situations by name, on D1 and in memory: a bill that has not gone out is open again and never assumed again; income that is already in is not counted twice; a gap taken as the missing withdrawal is dated the day before; counting cash is not spending; after any check the account equals the figure entered; undo restores everything. A second, plain version in `tests/check-balance` that shares no code with `src` agrees for random households, and the random cards of M8 know the check as one more thing that can happen.

#### 7. `feat(settings): choose how the app looks`

- The Look group: theme, sky, buttons, currency sign, numbers, movement, hide amounts, with the small live preview. Stored, kept on the device, used by the lock screen. Hide amounts is also in the More menu.
- **Tests:** a change on one device shows on the other after it is opened; hidden amounts are hidden on every page so far, found by looking for digits next to a currency sign.

#### 8. `feat(settings): take all your data with you`

- JSON with every record, or CSV of entries. Cells that begin with `=`, `+`, `-`, `@`, a tab or a return are made safe. The file is made in the browser from pages of data, so no request is large.
- `POST /api/settings/start-export` (fresh) spends the fresh grant and gives an `export` grant for this device and ten minutes, good for any number of pages. `GET /api/settings/export-page` (unlocked) needs that grant.
- **A file never mixes two states.** One batch reads the grant, the revision and the page's rows. The first page's answer names its revision, and the browser sends it along for every later page. If the batch finds another revision, its rows are thrown away and the answer is `conflict`. The browser then drops the file and starts at the first page with the same grant, three times in all, and after that says that something is still changing the data.
- **Tests:** the JSON holds every table that belongs to the owner, and nothing from `modules/access`, no undo record and no push address, with both lists read from the schema so that a new table must be put into one of them; an entry saved between two pages restarts the file, and so does one saved after the request for the last page was let in and before its rows are read; the restarted file needs no second fingerprint and equals the new state; after three restarts no file is offered; a page without the grant, from another device or after ten minutes is refused; it can be read back into an empty in-memory store with equal balances; commas, quotes, line breaks and emoji survive.

#### 9. `test(money): live a month in ten minutes`

- **Story:** the navigation check of spec section 8, step 3, as a test: every task done from Home by looking for words on screen. Then a balance check that finds a mistake.
- `tests/worker/ten-years.ts`, as it writes to a real database, and the limits test over every route so far.
- `docs/guides/getting-started.md`: from installing on a phone to the first week, in plain words.

## Review focus

1. A month with a refund larger than its spending, or only refunds (task 3).
2. Changing the start of the month redraws history and changes no balance (task 1).
3. Bars, bars' names and totals agree to the paisa after rounding (task 2).
4. An account whose first check is in the middle of the six months: earlier months are empty, not zero (task 1).
5. Hidden amounts are also absent from chart labels, screen-reader text, page titles and toasts (task 7).

## Done when

- Every task of the navigation check passes in the story without knowing an address.
- The figures of Home, Spending, Accounts, one account and one category agree for 200 random histories.
- The release runbook is complete up to "enter real balances". The rest is the owner's step, and M11 goes on without it.
