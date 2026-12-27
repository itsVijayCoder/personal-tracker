import type { AnyRows, Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Context } from "@/shared/use-case"
import {
  type BillInput,
  billOfDay,
  cardBills,
  type CardFacts,
  type EntrySaved,
  letGoBy,
  type StoredEntry,
} from "../domain"
import { entryChange, entrySteps, storedAfter } from "./after"
import { isInTimeOf, oldBillOf } from "./answers"
import { cardsIn, guessSteps, rowOfBill, upToDate } from "./cards"
import { reopenLeftOver } from "./close-account"
import { accountStates } from "./listed"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { entryOf } from "./rows"

type Changes = readonly Change<MoneyRows>[]

/** The accounts whose figures some changes can move. */
const accountsIn = (changes: Changes): ReadonlySet<string> =>
  new Set([
    ...entrySteps(changes)
      .flatMap(({ before, after }) => [before, after])
      .flatMap((entry) =>
        entry === null ? [] : [entry.accountId, entry.toAccountId ?? []].flat(),
      ),
    ...changes.flatMap((change) => {
      if (change.op === "repoint") return []
      const row = change.op === "insert" ? change.row : change.before
      return change.table === "balanceChecks" && "accountId" in row ? [row.accountId] : []
    }),
  ])

const balancesOf = (
  stored: StoredLists,
  ids: ReadonlySet<string>,
  today: DateKey,
): EntrySaved["balances"] =>
  accountStates(stored, today)
    .filter(({ account }) => ids.has(account.id))
    .map(({ account, balance }) => ({ accountId: account.id, balance }))

/**
 * The days of each bill that is taken as paid, where they are not stored. Whoever pays it once it is
 * not among the last ones any more is refused by them.
 */
const daysOf = (stored: StoredLists, cards: readonly CardFacts[], today: DateKey): Changes =>
  cards
    .flatMap((facts) => cardBills(facts, today))
    .filter(({ taken }) => taken > 0)
    .filter(
      (bill) =>
        !stored.statements.some(
          (row) => row.accountId === bill.accountId && row.statementDate === bill.statementDate,
        ),
    )
    .flatMap(({ accountId: cardId, statementDate }) => {
      const row = rowOfBill(stored, { cardId, statementDate }, today)
      return row === undefined ? [] : [{ op: "insert", table: "cardStatements", row } as const]
    })

/**
 * What follows from some changes: the assumed payments of cards go where the facts are then, and the
 * days of their bills are kept. With what the accounts hold that any of it touches.
 */
export function followersOf(stored: StoredLists, changes: Changes, today: DateKey) {
  const after = storedAfter(stored, changes, today)
  const cards = cardsIn(after, today)
  const guesses = guessSteps(after, today, cards)
    .map((step) =>
      step.before === null && step.after !== null
        ? { before: null, after: { ...step.after, id: newId() } }
        : step,
    )
    .map(entryChange)
  const ids = accountsIn([...changes, ...guesses])
  const balances = balancesOf(storedAfter(after, guesses, today), ids, today)
  return { after, following: [...guesses, ...daysOf(after, cards, today)], guesses, balances }
}

/** What an entry is called in the list of what was done last. */
function labelOf({ accounts, categories }: StoredLists, entry: StoredEntry): string {
  const nameOf = (rows: readonly { id: string; name: string }[], id: string | null) =>
    rows.find((row) => row.id === id)?.name
  return nameOf(categories, entry.categoryId) ?? nameOf(accounts, entry.toAccountId) ?? "Entry"
}

/** The bills of which somebody says that they have not gone out yet, in words or by what is done. */
function reopenedBy(
  stored: StoredLists,
  changes: Changes,
  said: readonly BillInput[],
  today: DateKey,
): Changes {
  const steps = entrySteps(changes)
  const cards = steps.some(({ before }) => before?.assumed) ? cardsIn(stored, today) : []
  const done = steps.flatMap(({ before, after }) =>
    cards.flatMap((facts) => {
      const bill = letGoBy(facts, {
        ...(before && { before: entryOf(before) }),
        ...(after && { after: entryOf(after) }),
      })
      return bill ? [{ cardId: facts.accountId, statementDate: bill.statementDate }] : []
    }),
  )
  const all = new Map(
    [...said, ...done].map((bill) => [`${bill.cardId} ${bill.statementDate}`, bill]),
  )
  return [...all.values()].flatMap((bill): Changes => {
    const row = rowOfBill(stored, bill, today)
    if (row === undefined || row.reopened) return []
    const after = { ...row, reopened: true }
    return [
      row.version === 0
        ? { op: "insert", table: "cardStatements", row: after }
        : { op: "update", table: "cardStatements", before: row, after },
    ]
  })
}

interface ToStore {
  changes: Changes
  /** The bills of which somebody says that they have not gone out yet. */
  reopens?: readonly BillInput[]
  /** What it is called, unless an entry says so. */
  label?: string
}

const takesEntry = ({ op, table }: Change<MoneyRows>) => op === "delete" && table === "transactions"

/** Stores what somebody did to the money, with everything that follows from it. */
export async function storeMoney(
  { commit }: Pick<MoneyPorts, "commit">,
  stored: StoredLists,
  { changes: given, reopens = [], label }: ToStore,
  context: Context,
): Promise<EntrySaved> {
  const { today } = context
  const own = [...given, ...reopenedBy(stored, given, reopens, today)]
  const { after, following, balances } = followersOf(stored, own, today)
  const leftOver = reopenLeftOver(after, { changes: own, balances }, today)
  const last = entrySteps(given).at(-1)
  const entry = last?.after ?? last?.before
  const { changeId } = await commit.commit(
    [
      ...own.filter((change) => !takesEntry(change)),
      // Nothing points to it any more by then.
      ...own.filter(takesEntry),
      ...leftOver.changes,
    ],
    {
      label: label ?? (entry ? labelOf(stored, entry) : "Entry"),
      undo: true,
      following,
    },
    context,
  )
  return { changeId, balances, reopened: leftOver.reopened }
}

/** The answer when everything was there already. */
export const nothingStored = (
  stored: StoredLists,
  accountIds: readonly (string | null | undefined)[],
  today: DateKey,
): EntrySaved => ({
  changeId: null,
  balances: balancesOf(
    upToDate(stored, today),
    new Set(accountIds.filter((id) => typeof id === "string")),
    today,
  ),
  reopened: [],
})

const money: ReadonlySet<string> = new Set<keyof MoneyRows>([
  ...(["accounts", "balanceChecks", "cardStatements", "transactions", "settlements"] as const),
])
const rowIn = (change: Exclude<Change<AnyRows>, { op: "repoint" }>): { id: string } =>
  change.op === "insert" ? change.row : change.before
const isOfMoney = (change: Change<AnyRows>): change is Change<MoneyRows> => money.has(change.table)

/** Two changes of one row, the second made of what the first left. Nothing when both cancel out. */
function together(first: Change<AnyRows>, then: Change<AnyRows>): Change<AnyRows> | null {
  const { table } = first
  if (first.op === "insert" && then.op === "update") return { ...first, row: then.after }
  if (first.op === "insert" && then.op === "delete") return null
  if (first.op === "update" && then.op === "update") return { ...first, after: then.after }
  invariant(first.op === "update" && then.op === "delete", `a row of ${table} that changes twice`)
  return { op: "delete", table, before: first.before }
}

type FollowReader = Pick<MoneyReader, "lists" | "listsAndEntry" | "billPaidBy">

/**
 * What the app assumed for bills before the last two, where Undo gives the real payment back. Those
 * are not worked out any more, so nothing else would take it away.
 */
async function replacedBy(
  money: FollowReader,
  stored: StoredLists,
  own: Changes,
  today: DateKey,
): Promise<Changes> {
  const cards = cardsIn(stored, today)
  const known = new Set(own.flatMap((one) => (one.op === "repoint" ? [] : [rowIn(one).id])))
  const replaced = new Map<string, StoredEntry>()
  for (const { after } of entrySteps(own)) {
    const facts = cards.find(({ accountId }) => accountId === after?.toAccountId)
    if (after?.kind !== "move" || facts === undefined || after.notForBill) continue
    if (billOfDay(facts.bills, entryOf(after), facts) !== undefined) continue
    if (after.assumed && after.itemId === null) {
      const bill = await money.billPaidBy(after)
      if (bill === null) continue
      const isIn = isInTimeOf(bill.statement, bill.checks)
      const isPaid = bill.transfers.some(
        (row) => !known.has(row.id) && !row.notForBill && isIn(row),
      )
      if (!isPaid) continue
      throw new AppError(
        "rule",
        "A payment of this bill was recorded since, so it cannot be undone.",
      )
    }
    const near = await money.listsAndEntry(today, after.id, after)
    const payment = oldBillOf(near, after)?.payment
    if (payment !== undefined) replaced.set(payment.id, payment)
  }
  return [...replaced.values()].map((before) => entryChange({ before, after: null }))
}

/**
 * Changes that somebody else makes, as Undo does, with everything that follows from them. The same
 * list when they have nothing to do with money.
 */
export const makeFollow =
  ({ money }: { money: FollowReader }) =>
  async (
    changes: readonly Change<AnyRows>[],
    { today }: Pick<Context, "today">,
  ): Promise<readonly Change<AnyRows>[]> => {
    const own = changes.filter(isOfMoney)
    if (own.length === 0) return changes
    const stored = await money.lists(today)
    const replaced = await replacedBy(money, stored, own, today)
    const { after, following, balances } = followersOf(stored, [...own, ...replaced], today)
    const leftOver = reopenLeftOver(after, { changes: own, balances }, today)
    const all = new Map<string, Change<AnyRows>>()
    const then = [...replaced, ...leftOver.changes, ...following] as Change<AnyRows>[]
    for (const change of [...changes, ...then]) {
      if (change.op === "repoint") {
        all.set(`${change.table} ${change.column} ${change.from} ${change.to}`, change)
        continue
      }
      const key = `${change.table} ${rowIn(change).id}`
      const before = all.get(key)
      const both = before === undefined ? change : together(before, change)
      if (both === null) all.delete(key)
      else all.set(key, both)
    }
    return [...all.values()]
  }
