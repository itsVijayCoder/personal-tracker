import { settledBy, timePassed } from "@/modules/timeline/domain"
import { type AnyRows, type Change, stampAll } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Context } from "@/shared/use-case"
import {
  type BillAnswer,
  type BillInput,
  cardBills,
  type CardFacts,
  type EntrySaved,
  type FromGoal,
  letGoBy,
  personSince,
  type StoredEntry,
} from "../domain"
import { beforeEntry, changesOf, enteredIn } from "./acts"
import {
  checkSteps,
  entryChange,
  entrySteps,
  rowsAfter,
  settlementSteps,
  sidesOf,
  storedAfter,
} from "./after"
import { cardsIn, guessSteps, rowOfBill, upToDate } from "./cards"
import { reopenLeftOver } from "./close-account"
import { newOnClosed, refuseOnClosed } from "./closed"
import { factsOf } from "./facts"
import { askGoals, withItsGoal } from "./goals"
import { accountStates } from "./listed"
import { endPlan, plansOnClosed, plansOver } from "./plans"
import type { KnownEntry, MoneyPorts, MoneyRows, StoredLists } from "./ports"
import { isPersonIn } from "./rows"
import { letGo } from "./settlements"

type Changes = readonly Change<MoneyRows>[]

/** The accounts whose figures some changes can move. */
const accountsIn = (changes: Changes): ReadonlySet<string> =>
  new Set([
    ...entrySteps(changes)
      .flatMap(({ before, after }) => [before, after])
      .flatMap((entry) => (entry === null ? [] : sidesOf(entry))),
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

/** Which loans owe more once an entry or a look at them has corrected what was known before. */
function owingMore(
  stored: StoredLists,
  { changes, balances }: { changes: Changes; balances: EntrySaved["balances"] },
  today: DateKey,
): (loanId: string) => boolean {
  const corrected = new Set([
    ...entrySteps(changes).flatMap(({ before }) => (before === null ? [] : sidesOf(before))),
    ...checkSteps(changes).flatMap(({ after }) => after?.accountId ?? []),
  ])
  return (id) => {
    const now = balances.find(({ accountId }) => accountId === id)?.balance ?? 0
    if (now >= 0 || !corrected.has(id)) return false
    return balancesOf(stored, new Set([id]), today).some(({ balance }) => now < balance)
  }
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
 * days of their bills are kept. With what the accounts hold that any of it touches.
 */
function followersOf(stored: StoredLists, changes: Changes, today: DateKey) {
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
  const following = [...guesses, ...daysOf(after, cards, today)]
  return { after, following, guesses, balances }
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
        ...(before && { before }),
        ...(after && { after }),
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

/** All that is stored for one thing that somebody did, or that time did. */
export interface Stage {
  changes: Changes
  /** The accounts that were closed and are open again. */
  reopened: readonly string[]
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
  /** An entry that is changed, with what somebody says of the date that it had paid. */
  known?: KnownEntry | null
  bill?: BillAnswer | undefined
  /** Accounts about which more comes after this. Whether they open again is known only then. */
  goesOn?: readonly (string | null)[]
  /** The goals that it came from, once somebody was asked. */
  from?: readonly FromGoal[] | undefined
}

/**
 * What is stored of an entry that a date of an item makes, or that somebody typed: with the moment
 * from which it moves what is open with a person, and of no goal when it cannot have one.
 */
function asItIsStored(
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
      ? // One that is entered anew can keep its moment.
        { ...change, row: rowFor(change.row.personSince === null ? null : change.row, change.row) }
      : { ...change, after: rowFor(change.before, change.after) }
  })
}

/** So many at a time stay within the statements of one request. The next run takes the others. */
const atOnce = 15

/**
 * Opens closed accounts that are not at zero any more, unless a person has to do something first. A
 * loan whose payer is closed comes back without its payment, and says that nothing pays it.
 */
function openAgain(...given: Parameters<typeof reopenLeftOver>): Changes {
  const [stored, , today] = given
  try {
    const { changes } = reopenLeftOver(...given)
    const alone = changes.filter(({ table }) => table !== "items")
    const fits = (some: Changes) =>
      newOnClosed(stored, storedAfter(stored, some, today), today) === undefined
    return [changes, alone].find(fits) ?? []
  } catch (error) {
    if (error instanceof AppError) return []
    throw error
  }
}

/** What the job stores, as time has passed since it ran last. */
export function jobOn(stored: StoredLists, context: Context): Stage & { settled: number } {
  const { today, now } = context
  const { passed } = timePassed(factsOf(stored, today), now, atOnce)
  const acts = passed.map((one) => settledBy(one, newId))
  const paid = changesOf(stored, acts, context)
  // What is paid now can open something again that is to be paid back.
  const over = [
    ...new Set([...plansOnClosed(stored), ...plansOver(storedAfter(stored, paid, today), context)]),
  ].slice(0, atOnce - passed.length)
  const changes = asItIsStored(
    stored,
    [...paid, ...over.map((row) => endPlan(row, context))],
    context,
  )
  const { after, following, guesses, balances } = followersOf(stored, changes, today)
  const all = [...changes, ...openAgain(after, { changes, balances }, today), ...following]
  const settled = passed.length + over.length + guesses.length
  return { changes: all, reopened: [], settled }
}

/**
 * An entry that becomes what a loan gives is deleted and entered anew, by the same functions as if
 * somebody did it by hand. The job has run before each of both.
 */
function anew(
  stored: StoredLists,
  { changes, reopens = [], known = null, bill = "reopened" }: ToStore,
  context: Context,
): Stage[] {
  const stages: Stage[] = []
  let lists = stored
  const add = (more: readonly Stage[]) => {
    for (const stage of more) {
      stages.push(stage)
      lists = storedAfter(lists, stampAll(stage.changes, context) as Changes, context.today)
    }
  }
  const step = entrySteps(changes).find((one) => one.before !== null && one.after !== null)
  invariant(step?.after != null, "an entry that is changed")
  const { before, after } = step
  const said = settlementSteps(changes).find((one) => one.after?.transactionId === after.id)?.after
  // Without another date it goes on paying what it paid.
  const pays = said ?? (after.itemId === null ? null : (known?.settlement ?? null))
  const deletes = [...letGo(stored, known, bill, context), entryChange({ before, after: null })]
  add([jobOn(lists, context)])
  const goesOn = [after.accountId, after.toAccountId]
  add(stagesOf(lists, { changes: deletes, goesOn }, context))
  add([jobOn(lists, context)])
  const enters = enteredIn(lists, { after, pays, changes }, context)
  add(stagesOf(lists, { changes: enters, reopens }, context))
  return stages
}

/** What is stored once somebody did something to the money, with everything that follows from it. */
function stagesOf(stored: StoredLists, about: ToStore, context: Context): Stage[] {
  const { today } = context
  const { reopens = [], isSettled = false, goesOn = [] } = about
  // As stored, or the rule would know another moment.
  const changes = asItIsStored(stored, about.changes, context)
  const before = isSettled
    ? []
    : entrySteps(changes).map((step) => beforeEntry(stored, { step, changes }, context))
  if (before.some(({ isAnew }) => isAnew)) return anew(stored, { ...about, changes }, context)
  const first = before.flatMap((one) => one.changes)
  const given = [...asItIsStored(stored, first, context), ...changes]
  const own = [...given, ...reopenedBy(stored, given, reopens, today)]
  const { after, following, ...then } = followersOf(stored, own, today)
  const balances = then.balances.filter(({ accountId }) => !goesOn.includes(accountId))
  const owesMore = owingMore(stored, { changes: own, balances: then.balances }, today)
  const opened = reopenLeftOver(after, { changes: own, balances, owesMore }, today)
  return [{ changes: [...own, ...opened.changes, ...following], reopened: opened.reopened }]
}

/** The lists with the rows that are changed, however old they are. */
function withChanged(stored: StoredLists, changes: Changes): StoredLists {
  const known = <Row>({ before }: { before: Row }) => ({ before: null, after: before })
  const assumed = entrySteps(changes).filter(({ before }) => before?.assumed && before.itemId)
  return {
    ...stored,
    settlements: rowsAfter(stored.settlements, settlementSteps(changes).map(known)),
    assumed: rowsAfter(stored.assumed, assumed.map(known)),
  }
}

const takesEntry = ({ op, table }: Change<MoneyRows>) => op === "delete" && table === "transactions"

/** Stores what somebody did to the money, all at once. */
export async function storeMoney(
  { commit }: Pick<MoneyPorts, "commit">,
  lists: StoredLists,
  { first = [], label, from, ...asked }: ToStore,
  context: Context,
): Promise<EntrySaved> {
  const { today } = context
  const stored = withChanged(lists, asked.changes)
  const stages = stagesOf(stored, asked, context)
  const all = joined(stages.flatMap(({ changes }) => changes)) as Changes
  const after = storedAfter(stored, all, today)
  refuseOnClosed(stored, after, today)
  const kept = askGoals(stored, { changes: all, after }, { today, from })
  const last = entrySteps(asked.changes).at(-1)
  const entry = last?.after ?? last?.before
  const name = label ?? (entry ? labelOf(stored, entry) : "Entry")
  const { changeId } = await commit.commit(
    [
      ...first,
      ...all.filter((change) => !takesEntry(change)),
      // Nothing points to it any more by then.
      ...all.filter(takesEntry),
      ...kept.changes,
    ],
    { label: name, undo: true },
    context,
  )
  const balances = balancesOf(after, accountsIn(all), today)
  const reopened = stages.flatMap((stage) => stage.reopened)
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

/** Two changes of one row, the second made of what the first left. Nothing when both cancel out. */
function together(first: Change<AnyRows>, then: Change<AnyRows>): Change<AnyRows> | null {
  const { table } = first
  if (first.op === "insert" && then.op === "update") {
    return { ...first, row: { ...then.after, version: first.row.version } }
  }
  if (first.op === "insert" && then.op === "delete") return null
  if (first.op === "update" && then.op === "update") return { ...first, after: then.after }
  if (first.op === "delete" && then.op === "insert") {
    return { op: "update", table, before: first.before, after: then.row }
  }
  invariant(first.op === "update" && then.op === "delete", `a row of ${table} that changes twice`)
  return { op: "delete", table, before: first.before }
}

const keyOf = (change: Change<AnyRows>) =>
  change.op === "repoint"
    ? `${change.table} ${change.column} ${change.from} ${change.to}`
    : `${change.table} ${(change.op === "insert" ? change.row : change.before).id}`

/** Many changes after each other as one of each row, in the place of its last one. */
function joined(changes: readonly Change<AnyRows>[]): Change<AnyRows>[] {
  const all = new Map<string, Change<AnyRows>>()
  for (const change of changes) {
    const key = keyOf(change)
    const before = all.get(key)
    const both = before && change.op !== "repoint" ? together(before, change) : change
    all.delete(key)
    if (both !== null) all.set(key, both)
  }
  return [...all.values()]
}
