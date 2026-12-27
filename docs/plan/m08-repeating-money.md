# M8 Repeating money

**Vision:** set a bill up once and never enter it again. The app assumes the ordinary, asks about the uncertain, and never invents income.

**Builds:** items, settlements and card statements in the database; repeat and dates ahead on the Add screen; matching; paying a card bill; subscriptions with their use; the scheduled job.
**Not here:** the horizon and the decision cards' screens (M9), the Plan tab (M11), notices (M15).
**Branch:** `feat/m08-repeating-money`
**Read:** spec 4.3 "A date ahead", "Repeat", "Matching"; 4.4; 5 "Items and occurrences", "Credit cards"; 6 "Scheduled job"; the prototype's repeat options and card page.
**Skills:** `workers-best-practices`, `superpowers:test-driven-development`

## Contracts

```ts
// use cases: saveItem, endItem, settle({ itemId, date, result, entry? }), logUse,
// confirmStatement({ accountId, statementDate, amount, nextBill }), payBill({ cardId, statementDate, entry }), reopenBill,
// and for the job, in this order: assumeBills, makeStatements
// server/jobs/index.ts
// Every job of M8 runs each time. M15 adds what says when a notice is due, together with its state.
export interface Job { name: string; run(use: Container, context: Context): Promise<boolean> } // whether it found something to do
export const runJobs: (jobs: readonly Job[], use: Container, readContext: () => Promise<Context>) => Promise<void> // a fresh one for each job
// moneySnapshot now carries items, bills and everydayToday, in at most two batches
```

## Tasks

### Part 1

#### 1. `feat(money): store items, settlements and card bills`

- `settlements` and `usage`, and the readers and twins for them, `items` and `card_statements`, whose tables exist since M6.
- **Contract tests:** one settlement for an item and date, also from two devices at once; a settled bill and its entry are stored together or not at all.

#### 2. `feat(money): create, change and end what repeats`

- `saveItem` ends the old and starts the new in one series; `endItem`; "Cancel it"; trials; the main income is one item at most.
- **Tests:** changing the rent from next month leaves past months; changing only the name does not start a new item; ending before the first date removes it; undo brings back both halves of a change.

#### 3. `feat(money): settle a bill as paid, skipped or not yet`

- **Tests:** paid makes the entry, dated the day it left; not yet reopens it and it is never assumed again; skipped never returns; deleting the entry of a bill asks "It has not gone out yet" or "Skip this one" and does it; changing the amount of a settled bill changes the entry and not the item; income is settled only by a person.

#### 4. `feat(money): make, confirm and pay a card bill`

- The statement at the end of its day; "It matches"; entering the real amount, which also checks the card; entries moved to the next bill; pay in full or in part.
- One function in `money/domain` works out from the facts what each bill of a card is, what is left on it and what is assumed for it. The server, the job and the preview on the screen use it.
- **Tests:** the spec's rows on card bills with their figures; paying ₹1,000 of ₹3,000 leaves ₹2,000 due and nothing is assumed beside it; an assumed payment is replaced by the real one, early or late, and is never counted twice; a card with no charges makes no bill; the bills are the same in whatever order the facts were typed, checked against a second version that shares no code with the first.

### Part 2

#### 5. `feat(entry): repeat an entry or date it ahead`

- Monthly, yearly and every N on the Add screen; subscription, bill, income or transfer from the kind and category; dates ahead for all four; a trial's end; a cancel link, which must be `https`.
- **Tests:** "Repeat monthly" on rent saves today's entry and an item from the next date; a date ahead changes no balance and shows on the horizon's data; the 31st works in every month.

#### 6. `feat(entry): recognise the bill an entry pays`

- "This is your rent" on the Add screen, switched on within 20%, off with both amounts shown otherwise. `everydayToday` leaves out what settled a bill.
- **Tests:** the cases of M5 task 9, through the real route; choosing it settles the item with the real amount and day; matching an assumed payment replaces it.

#### 7. `feat(money): manage bills, subscriptions and salary`

- One sheet for an item: amount, day, account, category; for a subscription "Used it today", Keep, Cancel, "Don't track use". Lists of each on a simple page that M11 moves into Plan.
- **Tests:** yearly prices count as a twelfth in the monthly total and in full on their day; use counts for the week it happened in, Monday to Sunday.

#### 8. `feat(server): look after bills every half hour`

- `runJobs` with: assume bills due before today, then make statements, then clear expired challenges, grants, devices and undo records. Cron `*/30 * * * *`. Each run does one small batch and leaves the rest for the next.
- **Tests, with a moved clock:** running twice changes nothing more; three missed days are caught up in order; a reopened bill is left alone; in India, a bill due on the 25th is assumed after midnight on the 26th there, not at UTC midnight; a job that fails does not stop the others and is logged by name; two jobs that both save in one run both succeed; a save by a person in the middle of a job makes it `busy`, and the next run does the work once; a hundred open bills stay under the limits.

#### 9. `test(money): walk through a month of bills`

- **Story,** moving the clock day by day: rent, a yearly insurance, a subscription on a card, salary five days late, a card bill confirmed with another amount, paid in two parts. Balances and settlements are checked at the end.

## Review focus

1. The job and a person settle the same bill at the same moment: one entry (task 1).
2. A bill changed to an earlier day in the same month: not charged twice, not lost (task 2).
3. The card's statement day is today and an entry is typed at 23:59 (task 4).
4. Closing a card or account that an item uses is stopped and names it, for every kind of item (task 2, the obstacles from M6).
5. The phone is in another time zone than the stored one: the stored one decides (task 8).

## Done when

- The month's story ends with the balances the test calculated by hand.
- A thirty-day `moneySnapshot` with ten years of entries reads under 3,000 rows in at most two batches.
