# M7 Adding money

**Vision:** adding lunch takes three taps and no thought. Every choice is a visible button, the effect shows before you save, and nothing is ever guessed silently.

**Builds:** entries in the database; the one-screen money form for expense, income, refund and transfer; people; editing, deleting and undo; all entries with search and filters.
**Not here:** repeat, dates ahead, matching with a bill (M8), the Home figure (M9), typed line (M18), offline (M16).
**Branch:** `feat/m07-adding-money`
**Read:** spec 4.3 up to "Details", 4.10 "Entries", 5 "Four kinds of entry", "Entries typed after a check"; the design system page, "Adding"; the prototype's Add screen, every state of it.
**Skills:** `vercel-composition-patterns`, `zustand`, `emil-design-eng`, `better-accessibility`

## Contracts

```ts
// modules/entry/domain/draft.ts, pure
export interface Draft { id: string; mode: "out" | "in" | "back" | "move"; keypad: KeypadState; filled: boolean; note: string; noteChoseCategory: boolean
  categoryId; accountId; accountChosen: boolean; toAccountId; payer: { personId: string | null } | null; date: DateKey; beforeCheck: boolean; toBeforeCheck: boolean; repeat: null; editing: SeenEntry | null }
export type DraftAction = …
export const reduceDraft: (draft: Draft, action: DraftAction, lists: MoneyLists) => Draft
export const askedAbout: (draft: Draft, snapshot: MoneySnapshot) => readonly { side: "from" | "to"; account: Account }[]   // "Was this before you checked?"
export const missing: (draft: Draft, lists: MoneyLists) => "Enter an amount" | "Pick a category" | "Choose where it goes" | … | null
export const toEntry: (draft: Draft) => EntryInput
export const effectText: (snapshot: MoneySnapshot, draft: Draft, write: (amount: Paise) => string) => string     // "Safe to spend: ₹6,863."

// modules/entry/ui/forms/index.ts: the registry the Add screen is drawn from
export interface EntryForm { id: "money" | "health" | "idea" | "document" | "reminder"; label: string; icon: Icon; Form: ComponentType<{ onDone(): void }>; opensOn: readonly PlaceId[] }

// modules/entry/domain/shortcuts.ts, from what behaviours say and never from a name
export const shortcutsIn: (lists: MoneyLists) => readonly Shortcut[]

// contracts: entry (what became of one, after an answer was lost), saveEntry, removeEntry, savePerson, oftenBought (for "Add again"), entries (search, filter, the place after which to go on, and whether amounts may be searched); in modules/timeline: moneySnapshot (accounts and
// the usual settings now, items, bills and what was spent today from M8, chosen settings from M9)
```

## Tasks

### Part 1

#### 1. `feat(money): store entries and keep balances right`

- `transactions` with the fields and indexes of the spec, except `goalId` (M11), `importId` (M12) and `maybeItemId` with `maybeDate` (M16), which arrive with what they belong to; `card_statements.transactionId`; `entries` reader and its twin; balances in SQL as grouped sums finished by `effect`.
- **Contract tests:** the D1 balance equals the domain's for 500 random sets of accounts, checks and entries; a transfer without `toAccountId`, or to itself, is refused by the database too; every read uses an index.

#### 2. `feat(money): save, change and remove an entry`

- `saveEntry`, `removeEntry`; the limits of 4.3; the account must be open and the category visible, unless the entry already had them; changing an entry in a closed account so that it is no longer at zero opens it again.
- **Tests:** the same id twice is stored once; each kind; a date ahead is refused until M8; the reply holds the new balances of the accounts it touched.

#### 3. `feat(entry): follow a half-written entry`

- The reducer and `missing`, `toEntry`, `effectText`.
- **Tests:** changing the kind keeps amount, note and date, and drops a category of the wrong kind; a known word picks a category until you pick one yourself; the usual account is chosen, and for income the income account; save and next keeps kind, account and date; editing shows the effect of the change and not of adding it again; "Not new spending." for a card payment; "Ravi will owe you ₹1,370."

#### 4. `feat(ui): add the amount display, category grid and account picker`

- With the panel rule of the design: keypad, accounts, date and repeat share one space of 204, and opening one moves nothing.
- **Tests:** four across at 390 and at 360; "New" at the end; the smaller categories' row replaces "Add again" after a pick; long names shorten and stay readable to a screen reader.

#### 5. `feat(entry): add an expense or income on one screen`

- `EntryScreen` in a full `ResponsiveSheet`, opened by + and by the three buttons on Money. Creating a category, account or type halfway returns with it chosen.
- **Tests:** ₹570 for lunch paid by the usual card takes + , 5, 7, 0, Food, Save; the computer's keys do the same; Save shows "Save ₹570" and names what is missing before that; closing with an amount typed asks before it throws the entry away.

### Part 2

#### 6. `feat(entry): move money between accounts and people`

- From, To, swap, the shortcuts, the name of the result; a new person; "Someone will pay me back".
- **Tests:** each use of a transfer in spec 4.3 gives its name and entry; the shortcut "Pay card" fills in what is owed; people never appear under "Paid with"; the same account cannot be on both sides.

#### 7. `feat(entry): give money back to the right place`

- Refund with the first category and the usual card; "Add again"; words learned from corrections; the question for an entry typed after a check on the same day, for each side.
- **Tests:** a refund lowers that category and is not income; changing Lunch to Food for "tiffin" teaches it; "Was this before you checked?" appears only when it matters and starts at No.

#### 8. `feat(money): find, change and delete any entry`

- `/money/entries`: by day, 40 at a time, search in note, category, account and amount, filters in the address. Tap to edit on the same screen, with Delete.
- **Tests:** searching `570` finds the amount, `%` and `_` are ordinary characters; filters and search add up; Back restores the place in the list; delete and edit are undone; ten thousand entries scroll smoothly and read at most 41 rows each time from the index.

#### 9. `test(entry): walk through a day of money`

- **Story:** salary in, lunch by card, cash taken out, tea in cash, a refund, a friend's share, a card payment; correct one, delete one, undo both; every balance is checked at the end against a calculation in the test. Tried by keyboard only as well.

## Review focus

1. Two quick taps on Save store one entry (task 5).
2. The category or account was removed on another device while the screen was open: the entry is refused with a reason and nothing typed is lost (task 5).
3. Midnight passes while the screen is open: "today" stays the day the entry was started, and it is shown (task 3).
4. Editing an old entry whose category is hidden keeps it and still shows its name (task 2).
5. Large text, a small phone and the on-screen keyboard for the note: Save stays reachable (task 5).

## Done when

- A normal expense takes at most six taps and under ten seconds, measured in the story by counting actions.
- The screen matches the prototype in every state: at rest, filled in, transfer, refund, editing, a picker open, by day and night.
- No screen but `EntryScreen` creates or edits a money entry.
