# M6 Lists you own

**Vision:** the app fits the person, not the other way round. Any number of cards, accounts, types and categories, named and ordered as you like, without a single special case in the code.

**Builds:** tables and use cases for account types, accounts, categories and balance checks; one list editor for all of them; their pages in Settings.
**Not here:** entries and people (M7), screens for bills and subscriptions (M8), budgets (M11).
**Branch:** `feat/m06-your-lists`
**Read:** spec 4.10 "Accounts are yours to define" and "Categories", 4.11 "Lists share one design", 6 "Data"; the prototype's Settings: Accounts and cards, Account types, Categories.
**Skills:** `shadcn`, `vercel-composition-patterns`, `zod`

## Contracts

```ts
// modules/money/domain
export const accountInput: z.ZodType<AccountInput>       // the fields come from the behaviour's `fields`
export const typeInput, categoryInput, reorderInput
export type Obstacle = { kind: "not-zero"; amount: Paise } | { kind: "usual-account" } | { kind: "income-account" } | { kind: "last-spendable" }
  | { kind: "pays"; accountId: string; accountName: string } | { kind: "open-item"; name: string }
export const whatStopsClosing: (account: Account, uses: AccountUses) => readonly Obstacle[]
export const startLists: () => { types: AccountType[]; categories: Category[] }  // seven and seventeen

// GET /api/money/lists -> { accounts, types, categories, people, payAccountId, incomeAccountId }
// one request, shared by every screen. The last two are the usual account and where income goes.
// modules/money/ui: useLists()

// components/patterns
<ListEditor items={…} row={(item) => …} onAdd onEdit onReorder addLabel empty />
<IconGrid value onChange icons /> <ColourRow value onChange />
```

## Tasks

### 1. `feat(money): store accounts, types and categories`

- Tables `account_types`, `accounts`, `categories`, `balance_checks`, `items` and `card_statements`, with the partial unique indexes of the spec. The last two are here because a new card can have a bill already issued, and a loan's payment, day and payer live in its item. M8 builds everything else on them.
- A column that points to a table arrives with that table, because SQLite refuses every insert into a table that points to one that does not exist. `items.goalId` comes in M11, `card_statements.transactionId` in M7. `settings` gets `payAccountId` and `incomeAccountId` here, as closing an account has to know them; M12 lets them be chosen in Settings. The start lists are written in the commit that makes the owner.
- `GET /api/money/lists` in one batch.
- **Tests:** two open accounts cannot share a name, and an open and a closed one can; a main category and a smaller one can share a name, two smaller ones of the same parent cannot; a person and an account can; a card without a payer is refused; days are 1 to 28.

### 2. `feat(money): create, change, order and close accounts`

- The lists say for each account what stops closing it (`stops`) and whether it was `used`, so the page shows what is in the way before anybody asks. `closeAccount` takes `insteadId`, the account that takes over as the usual one and for income. The first account that can be spent from becomes the usual one, the first that is not cash the one for income.
- `saveAccount` (with its opening check, signed by the behaviour), `reorder`, `closeAccount`, `reopenAccount`, `saveType`, `removeType`.
- **Tests:** each `Obstacle` with its sentence; an account that was never used is deleted, a used one is closed; a type in use refuses a new behaviour; an account changes between spend and aside but never to or from a card or loan; the name of a closed account offers to bring it back; a new card with ₹5,000 owed of which ₹3,000 is billed has both; a new loan has its payment as an item, and changing the payment ends that item and starts the next; two reorders at once do not lose an account.

### 3. `feat(money): create, change, order and hide categories`

- `saveCategory` stores a main category with the smaller ones inside it, in their order, as the form does. `removeCategory` deletes or hides a main one, `showCategory` brings it back.
- **Tests:** a smaller category cannot have its own; the parent's kind must be the same; "Other" and "Other income" cannot be removed or hidden; an unused one is deleted and a used one hidden; a removed smaller one leaves its entries in the main one and says how many.

### 4. `feat(ui): edit any list the same way`

- `ListEditor` with New at the top right and Reorder by up and down buttons, `IconGrid`, `ColourRow`.
- **Tests:** a row moves with the keyboard and focus stays on it; the first cannot move up; reordering is one save, not one for each step; the editor works for a list of 60.

### 5. `feat(settings): manage accounts, cards and types`

- `/settings/accounts`, `/settings/types`. The form shows the fields of the chosen type's behaviour. A type's behaviour is a choice that shows its result in the button, as in the prototype.
- **Tests:** changing the type while adding keeps what was typed; an obstacle is a sentence with a link to what is in the way; hidden amounts are hidden here too.

### 6. `feat(settings): manage categories`

- `/settings/categories`: expense and income, smaller ones inside, icon, order.
- **Story:** add a second credit card and a meal card of your own type, rename and reorder them, close one, undo it; add a category with two smaller ones, hide one, bring it back.

## Review focus

1. Names with spaces at the ends, different capitals, or an emoji count as the same or a different name in a way a person expects (task 1).
2. Closing the usual account offers to choose another one instead of only refusing (task 2).
3. Undo of "add account" after an entry was made in it is refused with a reason (task 2, repeated in M7).
4. Forty accounts and a hundred categories stay usable at 360 (task 4).
5. Two devices: one closes an account while the other edits it (task 2).

## Done when

- Accounts, types and categories use `ListEditor` and share one form frame. `pnpm dup` finds nothing between their pages.
- Nothing outside `behaviours/` names a behaviour.
- All seven starting types and one of your own can be created, used and closed in the story.
