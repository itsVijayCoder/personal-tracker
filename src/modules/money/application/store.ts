import type { AnyRows, Change } from "@/shared/commit"
import type { StoredSettlement } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Context } from "@/shared/use-case"
import {
  type BillInput,
  cardBills,
  type CardFacts,
  type EntrySaved,
  type FromGoal,
  letGoBy,
  personSince,
  type StoredEntry,
} from "../domain"
import { beforeEntry } from "./acts"
import { checkSteps, entryChange, entrySteps, storedAfter } from "./after"
import { cardsIn, guessSteps, rowOfBill, upToDate } from "./cards"
import { reopenLeftOver } from "./close-account"
import { askGoals, withItsGoal } from "./goals"
import { accountStates } from "./listed"
import { type OldBillReader, replacedBy } from "./old-bills"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { isPersonIn } from "./rows"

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
): EntrySaved["balances"] => {
  const accounts = stored.accounts.filter(({ id }) => ids.has(id))
  return accountStates({ ...stored, accounts }, today).map(({ account, balance }) => ({
    ...{ accountId: account.id, balance },
  }))
}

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
 * days of their bills are kept. With what the accounts hold that any of it touches. `whole` is what
 * is stored then, with these payments.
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
  const whole = storedAfter(after, guesses, today)
  const balances = balancesOf(whole, ids, today)
  const following = [...guesses, ...daysOf(after, cards, today)]
  return { after, whole, following, guesses, balances }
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
        ...(before && { before: before }),
        ...(after && { after: after }),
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

/** What is stored for one thing that somebody did, or that time did. */
export interface Stage {
  own: Changes
  /** What the rules make of it, which Undo leaves out. */
  following: Changes
}

export interface ToStore {
  changes: Changes
  /** What has to be there before them, such as a new account. `stored` has it already. */
  first?: Changes
  /** The bills of which somebody says that they have not gone out yet. */
  reopens?: readonly BillInput[]
  /** What it is called, unless an entry says so. */
  label?: string
  /** What a loan has given is among the changes with all that comes before it, as after a check. */
  isSettled?: boolean
  /** The date that an entry goes on paying. The lists have none that was settled long ago. */
  paid?: StoredSettlement | null
  /** The goals that it came from, once somebody was asked. */
  from?: readonly FromGoal[] | undefined
}

/**
 * What is stored of an entry that a date of an item makes, or that somebody typed: with the moment
 * from which it moves what is open with a person, and of no goal when it cannot have one.
 */
export function asItIsStored(
  stored: StoredLists,
  changes: Changes,
  { now }: Pick<Context, "now">,
): Changes {
  const isPerson = isPersonIn(stored)
  const rowFor = (before: StoredEntry | null, after: StoredEntry): StoredEntry => ({
    ...withItsGoal(stored, after),
    personSince: personSince(before, after, { isPerson, now }),
  })
  return changes.map((change): Change<MoneyRows> => {
    if (change.table !== "transactions" || change.op === "repoint" || change.op === "delete") {
      return change
    }
    return change.op === "insert"
      ? { ...change, row: rowFor(null, change.row) }
      : { ...change, after: rowFor(change.before, change.after) }
  })
}

const takesEntry = ({ op, table }: Change<MoneyRows>) => op === "delete" && table === "transactions"

/** The stored settlement that a change is about. */
const settlementOf = (change: Change<MoneyRows>) =>
  change.op === "update" && change.table === "settlements" ? change.before.id : null

/** What is stored once somebody did something to the money, with everything that follows from it. */
function stageOf(
  stored: StoredLists,
  { changes: asked, reopens = [], isSettled = false, paid = null }: ToStore,
  context: Context,
) {
  const { today } = context
  const before = isSettled
    ? []
    : entrySteps(asked).flatMap((step) =>
        beforeEntry(stored, { step, changes: asked, paid }, context),
      )
  // A date that the old entry paid is open again by this, and closed at once when nothing is owed.
  const closed = new Set(before.flatMap((change) => settlementOf(change) ?? []))
  const others = asked.filter((change) => !closed.has(settlementOf(change) ?? ""))
  const given = asItIsStored(stored, [...before, ...others], context)
  const own = [...given, ...reopenedBy(stored, given, reopens, today)]
  const { after, whole, following, balances } = followersOf(stored, own, today)
  const { changes, reopened } = reopenLeftOver(after, { changes: own, balances }, today)
  return { own: [...own, ...changes], following, whole, balances, reopened }
}

/** Stores what somebody did to the money. */
export async function storeMoney(
  { commit }: Pick<MoneyPorts, "commit">,
  stored: StoredLists,
  { first = [], label, from, ...asked }: ToStore,
  context: Context,
): Promise<EntrySaved> {
  const { today } = context
  const { own, following, whole, balances, reopened } = stageOf(stored, asked, context)
  const kept = askGoals(stored, { changes: own, after: whole }, { today, from })
  const last = entrySteps(own).at(-1)
  const entry = last?.after ?? last?.before
  const { changeId } = await commit.commit(
    [
      ...first,
      ...own.filter((change) => !takesEntry(change)),
      // Nothing points to it any more by then.
      ...own.filter(takesEntry),
      ...kept.changes,
    ],
    {
      label: label ?? (entry ? labelOf(stored, entry) : "Entry"),
      undo: true,
      following,
    },
    context,
  )
  return { changeId, balances, reopened, emptied: kept.emptied }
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
  emptied: [],
})

const money: ReadonlySet<string> = new Set<keyof MoneyRows>([
  ...(["accounts", "balanceChecks", "cardStatements", "transactions", "settlements"] as const),
  ...(["goals", "goalCorrections"] as const),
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

/**
 * What is stored, as it was before somebody looked at an account, where some changes take that look
 * away. The lists have only the last one of each account. Those of cards go back far enough.
 */
async function withOlderLooks(
  money: Pick<MoneyReader, "lookBefore">,
  stored: StoredLists,
  changes: Changes,
  today: DateKey,
): Promise<StoredLists> {
  let known = stored
  for (const { before: gone, after } of checkSteps(changes)) {
    const isLast = gone !== null && after === null && stored.checks.some(({ id }) => id === gone.id)
    const account = stored.accounts.find(({ id }) => id === gone?.accountId)
    if (!isLast || account === undefined || account.statementDay !== null) continue
    const older = await money.lookBefore(gone, today)
    if (older === null) continue
    const isOther = ({ accountId }: { accountId: string }) => accountId !== account.id
    known = {
      ...known,
      checks: [...known.checks.filter(isOther), older.check],
      sums: [...known.sums.filter((one) => one.countedFor !== account.id), ...older.sums],
      loanEntries: [
        ...new Map(
          [...known.loanEntries, ...older.loanEntries].map((one) => [one.id, one]),
        ).values(),
      ],
    }
  }
  return known
}

/**
 * Changes that somebody else makes, as Undo does, with everything that follows from them. The same
 * list when they have nothing to do with money.
 */
export const makeFollow =
  ({ money }: { money: OldBillReader & Pick<MoneyReader, "lookBefore"> }) =>
  async (
    changes: readonly Change<AnyRows>[],
    { today }: Pick<Context, "today">,
    from?: readonly FromGoal[],
  ): Promise<{ changes: readonly Change<AnyRows>[]; emptied: readonly string[] }> => {
    const own = changes.filter(isOfMoney)
    if (own.length === 0) return { changes, emptied: [] }
    const now = await money.lists(today)
    const stored = await withOlderLooks(money, now, own, today)
    const replaced = await replacedBy(money, stored, own, today)
    const { after, whole, following, balances } = followersOf(stored, [...own, ...replaced], today)
    const leftOver = reopenLeftOver(after, { changes: own, balances }, today)
    const kept = askGoals(now, { changes: own, after: whole }, { today, from })
    const all = new Map<string, Change<AnyRows>>()
    const then = [
      ...replaced,
      ...leftOver.changes,
      ...following,
      ...kept.changes,
    ] as Change<AnyRows>[]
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
    return { changes: [...all.values()], emptied: kept.emptied }
  }
