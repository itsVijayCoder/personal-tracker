# M5 Money rules

**Vision:** the figure is right. Everything the app promises rests on one number, so the rules are finished and proved before any screen shows them.

**Builds:** the `domain` of `money` and `timeline`, and the pure parts of `entry`. No table, route or component.
**Not here:** anything that needs a database or a screen.
**Branch:** `feat/m05-money-rules`
**Read:** spec section 5, every line; 4.1, 4.3 "Matching", 4.4, 4.5, 4.10; ADR 0004 and 0005. If a rule can be read in two ways, the worked example and the tests in spec section 7 decide.
**Skills:** `superpowers:test-driven-development`, `typescript-best-practices`

## Contracts

```ts
// modules/money/domain
export type EntryKind = "out" | "in" | "back" | "move"
export interface Entry { id; kind; accountId; toAccountId: string | null; amount: Paise; date: DateKey; enteredAt: number; note: string
  categoryId: string | null; goalId: string | null; itemId: string | null
  assumed: boolean; beforeCheck: boolean; toBeforeCheck: boolean; nextBill: boolean }
export const effect: (entry: Pick<Entry, "kind" | "accountId" | "toAccountId" | "amount">) => readonly { accountId: string; amount: Paise }[]

export type BehaviourId = "spend" | "aside" | "card" | "loan"
export interface Behaviour {
  id: BehaviourId
  owes: boolean                      // shown as "owed", without a minus
  mayCount: boolean                  // may be part of safe to spend
  fields: readonly AccountField[]    // what the form and the schema ask for
  canBecome(next: BehaviourId): boolean
  opening: "have" | "owe"
}
export const behaviourOf: (id: BehaviourId) => Behaviour
export const balanceOf: (account: Account, check: BalanceCheck, entries: readonly Entry[], today: DateKey) => Paise // signed
export const transferName: (from: Account, to: Account) => string

// modules/timeline/domain
export interface MoneySnapshot { today: DateKey; accounts: readonly AccountState[]; items: readonly ItemState[]; bills: readonly CardBill[]
  settings: MoneySettings; everydayToday: Readonly<Record<string, Paise>> // by account
  mainIncome: MainIncomeState | null }
export const occurrences: (item: Item, from: DateKey, to: DateKey) => readonly DateKey[]
export const project: (snapshot: MoneySnapshot, days?: number) => readonly DayProjection[] // today to day 30
export interface SafeToSpend { amount: Paise; raw: Paise; window: Window; lowest: { date: DateKey; amount: Paise }
  setAside: readonly { cardId: string; amount: Paise; note: "now" | "due" | "planned" | "not-counted" }[]
  cushion: Paise; perDay: Paise; leftToday: Paise; lines: readonly SumLine[]; short: Shortfall | null }
export const safeToSpend: (snapshot: MoneySnapshot) => SafeToSpend
export const withEntry: (snapshot: MoneySnapshot, change: { before?: Entry; after?: Entry; due?: DateKey }) => MoneySnapshot
```

`amount` is `max(0, raw)`. `lines` always add up to `amount`: when `raw` is below zero, the last line is "Short by" with the missing sum, so the figure on Home and its explanation agree.

## Tasks

### Part 1

#### 1. `feat(money): say what an entry does to each account`

- `effect`, the four `Behaviour` files and their list, `transferName`.
- **Tests:** each row of "Everything else is a use of these four" in the spec, by its effect on both sides; a transfer to the same account and an amount of zero are refused; every pair of behaviours and a person gives the name the spec shows: "Everyday card bill paid", "Cash withdrawn", "Lent to Ravi"; `canBecome` is true only within a behaviour and between spend and aside.
- **Property:** a transfer's effects add up to zero.

#### 2. `feat(money): work out balances from checks and entries`

- **Tests, account checked at ₹5,000 on 20 Dec, 10:00:** an expense of ₹200 dated the 21st gives ₹4,800; dated the 20th and typed at 11:00, ₹4,800; typed at 9:00, ₹5,000; dated the 19th and typed on the 22nd, ₹5,000; dated the 20th, typed at 11:00 with "before the check", ₹5,000. A transfer between two accounts checked on the same day follows each side's own flag. A card entry moved to the next bill counts after that statement's check, until a later one.
- **Property:** random entries, then edits, deletes and undos: every account still equals its last check plus its entries. Order of entries never matters.

#### 3. `feat(timeline): find when an item happens`

- Rules `once`, weekly, monthly, yearly, every N. Settled, skipped, reopened, open, overdue. An item changed ahead is ended and a new one starts in the same series.
- **Tests:** monthly from 31 January is 28 February, then 31 March; yearly from 29 February is 28 February in other years; every 3 months; a skipped date never returns; an overdue bill is dated today; a trial's first charge; income is never settled by time.

#### 4. `feat(money): follow card bills from statement to payment`

- Statement and due days, `openBills`, `leftToPay`, `nextBill`, moving entries to the next bill.
- **Tests:** statement day 20 with due day 8 is due on 8 January; statement day 5 with due day 25 is due the same month; ₹3,000 billed with ₹1,000 paid leaves ₹2,000; a refund that brings the card below what is billed lowers what is left; a card in credit has nothing left to pay; a payment before the statement belongs to the bill before; two cards with different days do not touch each other; the bill follows a correction of an old entry until it is confirmed.

#### 5. `feat(money): work out loans and when they end`

- **Tests:** ₹1,00,000 at 12% has ₹1,000.00 interest in a month; after ₹5,000 it is ₹96,000.00; the first ten days cost ₹328.77; the last payment is what is owed and not more; ₹1,000 a month on ₹1,00,000 at 12% never clears, and the smallest that would is ₹1,000.01; no rate is zero interest and is said; extra goes to the highest rate first, and a cleared loan's payment moves to the next only in the slider's sum.

### Part 2

#### 6. `feat(money): add up a money month`

- `moneyMonth`, spending, everyday spending, usual day, income and where it goes, saved, lent, paid to loans, by category, account and day; budgets and "of it for bills"; the budget suggestion rounded up to ₹500.
- **Tests:** a month from the 1st, the 10th and payday, for every payday from 1 to 31: each calendar month's name appears once; 30 November to 30 December is December; a salary confirmed five days late stays in the month it was due; days, categories and accounts each add up to the month's total, with refunds and write-offs; money between two savings accounts is not saving; a loan to a friend that is written off is spending once; a new loan is not income; a usual day appears after seven days.

#### 7. `feat(timeline): project the next 30 days`

- `project`, the window, main income late, skipped or missing, income as a lighter line, card bills on their due days, `horizonSky`.
- **Tests:** income due today and not confirmed is left out; income due in three days is in; a friend's repayment behaves the same; no payday gives 30 days and says so; a late salary gives seven days. Sky at rest with a cushion of ₹10,000: ₹7,433 is 0, ₹2,500 is 0.5, ₹0 is 1. On a chosen day: ₹32,500 is 0, ₹25,000 is 0.5, ₹17,500 is 1. Cushion zero uses a tenth of monthly bills.

#### 8. `feat(timeline): work out what is safe to spend`

- `safeToSpend`, `leftToday`, `short`, the sentence for a shortfall, one account short while another covers it.
- **Tests, the spec's worked example:**

| Card | Mode | Lowest | Set aside | Safe | A day |
|---|---|---|---|---|---|
| Nothing owed | both | ₹17,433 | ₹0 | ₹7,433 | ₹1,238 |
| ₹3,000 owed, due after payday, ₹649 on the card this week | now | ₹17,433 | ₹3,649 | ₹3,784 | ₹630 |
| The same, due before payday | now | ₹17,433 | ₹3,649 | ₹3,784 | ₹630 |
| Due after payday | next | ₹17,433 | ₹0 | ₹7,433 | ₹1,238 |
| Due before payday | next | ₹17,433 | ₹3,000 | ₹4,433 | ₹738 |

- The spec's third test: ₹20,000 in the bank, ₹5,000 rent today, ₹20,000 coming on day 3, ₹8,000 on the card, cushion ₹10,000: ₹0 whichever day the bill is due, with `raw` at −₹3,000 and a last line "Short by ₹3,000".
- Left today, six days, ₹7,433 safe: the share is ₹1,238. After ₹240 of everyday spending the share is still ₹1,238 and ₹998 is left. After ₹1,500 the share is still ₹1,238 and `leftToday` is −₹262. Paying a bill that was set aside changes neither.
- **Planned payments to a card, "now".** ₹1,000 owed and ₹1,000 planned from the bank: ₹200 from savings changes nothing, ₹200 more from the bank lowers `raw` by ₹200. ₹1,000 owed and ₹1,500 planned: ₹1,500 is set aside. A card whose usual payer does not count, with ₹500 planned from a counted account: ₹500 is set aside, and nothing once that plan comes from the usual payer.
- **Properties, 2,000 cases each in the normal run and 60,000 in the gate, in both modes unless named.** They are about `raw`, because `amount` stops at ₹0. The generator picks a card's usual payer, the account that really pays and the account a payment is planned from separately, each counted or not. "Counted card" is one whose usual payer counts. "Need" is what is set aside for a card before planned payments are looked at. A payment is planned in time when it pays something that is owed on its day. One that is not comes on top, and the rows about planned payments speak of cards where all of them are in time. No payment is larger than what is owed.

| `raw` | When | Only if |
|---|---|---|
| Stays | A transfer between counted accounts; the same money split over two banks; a write-off; the day the month starts; planning a card payment from an account that does not count | |
| Stays | The due day moves ("now") | No payment is planned for after the first bill is over |
| Stays | A counted account pays any part of a counted card ("now"), or part of a bill due before payday ("next") | What is planned is not above the need that remains |
| Stays | The same debt over two cards with one payer ("now") | The same, for both cards, and no payment is planned for after the first bill is over |
| Stays | An account that does not count pays a card that is not counted | |
| Stays | Planning a payment from a counted account | It fits into the need with everything planned already, and the first bill is still open on its day |
| Rises by the amount | An account that does not count pays part of a counted card ("now") | What is planned is not above the need that remains |
| Falls by the amount | Spending from a counted account; lending; a counted account pays a card that is not counted | |
| Falls by the amount | Buying by a counted card with nothing in credit ("now") | What is planned is not above the need |
| Falls by the amount | A counted account pays a bill early, when no bill of that card is due before payday ("next") | |
| Falls by the amount | Planning a payment from a counted account | What is planned already is at or above the need |
| Falls by the amount | A counted account pays any card | What is planned is at or above the need |
| Stays | An account that does not count pays any card | What is planned is at or above the need |

#### 9. `feat(entry): sum on the keypad and find the matching bill`

- `pressKey(state, key)`, `amountOf(state)`, `matchItems(draft, open)`, `withEntry`, words to categories.
- **Tests:** `450+120` is ₹570; `100÷3` is ₹33.33; `100+50×2` is ₹200; two signs in a row keep the last; `0.1+0.2` is ₹0.30; dividing by zero and a sum below zero cannot be saved; three decimals cannot be typed; above ₹1,00,00,000 it says so. A ₹300 bike rent is offered the ₹22,000 house rent switched off; ₹21,500 is offered switched on; a bill eight days away is not offered; an overdue one always is; the main income is matched up to half a period away.

## Review focus

1. A bill due today, paid today: counted once in the projection, the balance and "left today" (tasks 7 and 8).
2. The day of the salary: before and after it is confirmed, the figure jumps once and in the right direction (task 7).
3. Rounding: halves of a paisa in interest and in a divided amount never add up to a different total (tasks 5 and 9).
4. An entry with yesterday's date after a check made this morning (task 2).
5. Someone with no payday, no items, no cards and one account gets a sensible figure and not `NaN` (task 8).

## Done when

- Every situation that spec section 7 names for `domain` has a test with that name.
- Branch coverage of the three `domain` folders is 100%, and a changed sign or `<` in `effect`, `balanceOf` or `safeToSpend` breaks a test (tried by hand on ten places, listed in the pull request).
- `safeToSpend` with 30 accounts and 200 items takes under 2 ms.
