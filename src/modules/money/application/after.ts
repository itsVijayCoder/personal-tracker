import { isSameRule, type StoredItem } from "@/modules/timeline/domain"
import { BrokenConstraint, type Change, movedVersion, type Stored } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import {
  behaviourOf,
  countsAfter,
  type EntrySum,
  type GoalSum,
  latestCheck,
  type StoredAccount,
  type StoredEntry,
} from "../domain"
import type { MoneyRows, StoredLists } from "./ports"

interface Step<Row> {
  before: Row | null
  after: Row | null
}
/** An entry before and after a change. Null where there is none. */
export type EntryStep = Step<StoredEntry>

/** What is stored for it. */
export function entryChange({ before, after }: EntryStep): Change<MoneyRows> {
  if (before === null) {
    invariant(after !== null, "a change of an entry that is nowhere")
    return { op: "insert", table: "transactions", row: after }
  }
  return after === null
    ? { op: "delete", table: "transactions", before }
    : { op: "update", table: "transactions", before, after }
}

type StepOf<Row> =
  | { op: "insert"; row: Row }
  | { op: "update"; before: Row; after: Row }
  | { op: "delete"; before: Row }
const stepOf = <Row>(change: StepOf<Row>): Step<Row> => ({
  before: change.op === "insert" ? null : change.before,
  after: change.op === "delete" ? null : change.op === "insert" ? change.row : change.after,
})

const isAbout = <Table extends keyof MoneyRows>(
  change: Change<MoneyRows>,
  table: Table,
): change is Change<MoneyRows> & StepOf<MoneyRows[Table]> =>
  change.table === table && change.op !== "repoint"

/** What a list of changes says of the rows of one table. */
const stepsIn =
  <Table extends keyof MoneyRows>(table: Table) =>
  (changes: readonly Change<MoneyRows>[]): readonly Step<MoneyRows[Table]>[] =>
    changes.flatMap((change) => (isAbout(change, table) ? [stepOf<MoneyRows[Table]>(change)] : []))
export const entrySteps = stepsIn("transactions")
export const settlementSteps = stepsIn("settlements")
export const checkSteps = stepsIn("balanceChecks")
export const statementSteps = stepsIn("cardStatements")
const itemSteps = stepsIn("items")
/** Those that are new, or are on other days now: also one that had ended before its first day. */
export const itemsOnNewDays = (changes: readonly Change<MoneyRows>[]): readonly StoredItem[] =>
  itemSteps(changes).flatMap(({ before, after }) =>
    after === null ||
    (before?.startsOn === after.startsOn &&
      isSameRule(before.rule, after.rule) &&
      (before.endsOn === after.endsOn ||
        before.endsOn === null ||
        before.endsOn >= before.startsOn))
      ? []
      : [after],
  )
const goalSteps = stepsIn("goals")

/** Below zero for what is taken away. */
export const goalAmounts = (changes: readonly Change<MoneyRows>[]) =>
  stepsIn("goalCorrections")(changes).flatMap(({ before, after }) => [
    ...(before === null ? [] : [{ ...before, amount: 0 - before.amount }]),
    ...(after === null ? [] : [after]),
  ])

/** The rows once some of them are changed, in the order that they had. */
export function rowsAfter<Row extends Stored>(
  rows: readonly Row[],
  steps: readonly Step<Row>[],
): Row[] {
  if (steps.length === 0) return [...rows]
  const changed = new Map(
    steps.flatMap(({ before, after }) => (before ? [[before.id, after]] : [])),
  )
  const known = new Set(rows.map(({ id }) => id))
  return [
    ...rows.flatMap((row) => (changed.has(row.id) ? (changed.get(row.id) ?? []) : [row])),
    // One that comes with its change was not among them before.
    ...steps.flatMap(({ after }) => (after === null || known.has(after.id) ? [] : [after])),
  ]
}

export const sidesOf = ({
  accountId,
  toAccountId,
}: Pick<StoredEntry, "accountId" | "toAccountId">) =>
  toAccountId === null ? [accountId] : [accountId, toAccountId]

/** Entries of one kind between the same accounts as one row. */
function addedUp<Sum extends Omit<EntrySum, "countedFor">>(
  sums: readonly Sum[],
  of: (sum: Sum) => string,
): Sum[] {
  const all = new Map<string, Sum>()
  for (const sum of sums) {
    const key = `${of(sum)} ${sum.kind} ${sum.accountId} ${sum.toAccountId ?? ""}`
    all.set(key, { ...sum, amount: (all.get(key)?.amount ?? 0) + sum.amount })
  }
  // Something is to be taken away that is not there any more.
  if ([...all.values()].some(({ amount }) => amount < 0)) throw movedVersion()
  return [...all.values()].filter(({ amount }) => amount !== 0)
}

/** What came after the last check of each account, with some entries added or taken away. */
function sumsAfter(
  sums: readonly EntrySum[],
  entries: readonly { entry: StoredEntry; sign: 1 | -1; of: readonly string[] }[],
  { checks }: Pick<StoredLists, "checks">,
): EntrySum[] {
  const own = entries.flatMap(({ entry, sign, of }) => {
    const { kind, accountId, toAccountId, amount } = entry
    return of.flatMap((countedFor) => {
      const check = checks.find((one) => one.accountId === countedFor)
      return check && countsAfter(check, entry)
        ? [{ countedFor, kind, accountId, toAccountId, amount: sign * amount }]
        : []
    })
  })
  return addedUp([...sums, ...own], ({ countedFor }) => countedFor)
}

/** What the entries of goals come to, with some of them added or taken away. */
function goalSumsAfter(
  sums: readonly GoalSum[],
  entries: readonly { entry: StoredEntry; sign: 1 | -1 }[],
): GoalSum[] {
  const own = entries.flatMap(({ entry, sign }) => {
    const { goalId, kind, accountId, toAccountId, amount } = entry
    return goalId === null ? [] : [{ goalId, kind, accountId, toAccountId, amount: sign * amount }]
  })
  return own.length === 0 ? [...sums] : addedUp([...sums, ...own], ({ goalId }) => goalId)
}

/** All accounts are at hand, so one that is not there, or whose type is not, is gone by now. */
function accountsAfter(
  { accounts, types }: Pick<StoredLists, "accounts" | "types">,
  changes: readonly Change<MoneyRows>[],
): StoredAccount[] {
  const steps = stepsIn("accounts")(changes)
  for (const { before, after } of steps) {
    if (before !== null && !accounts.some(({ id }) => id === before.id)) throw movedVersion()
    const typeId = after?.typeId ?? null
    if (typeId !== null && !types.some(({ id }) => id === typeId)) {
      throw new BrokenConstraint("An account of a type that is gone")
    }
  }
  return rowsAfter(accounts, steps)
}

/**
 * What the figures of accounts rest on, as it will be once some changes are stored. Everything that
 * the app works out for a change is worked out from this, whatever the change is.
 */
export function storedAfter(
  stored: StoredLists,
  changes: readonly Change<MoneyRows>[],
  today: DateKey,
): StoredLists {
  if (changes.length === 0) return stored
  const isNew = new Set(itemsOnNewDays(changes).map(({ id }) => id))
  const entries = entrySteps(changes)
  const accounts = accountsAfter(stored, changes)
  const looks = checkSteps(changes)

  const cards = new Set(accounts.flatMap((one) => (one.statementDay === null ? [] : [one.id])))
  const loans = new Set(
    accounts.flatMap(({ id, behaviour }) =>
      behaviour !== null && behaviourOf(behaviour).addsInterest ? [id] : [],
    ),
  )
  const past = entries.map(({ before, after }) => ({
    before,
    after: after !== null && after.date > today ? null : after,
  }))
  const touching = (ids: ReadonlySet<string>, rows: readonly StoredEntry[]) =>
    rowsAfter(rows, past).filter((entry) => sidesOf(entry).some((id) => ids.has(id)))
  const cardEntries = touching(cards, stored.cardEntries)

  const known = new Map([...stored.checks, ...stored.cardChecks].map((one) => [one.id, one]))
  const allChecks = rowsAfter([...known.values()], looks)
  const lastOf = (id: string, some = allChecks) =>
    latestCheck(some.filter(({ accountId }) => accountId === id))
  /** Whether an account still counts from the same look, as it was an older one that changed. */
  const isAsBefore = (id: string) => {
    const [last, now] = [lastOf(id, stored.checks), lastOf(id)]
    return now != null && now.id === last?.id && !looks.some(({ after }) => after?.id === now.id)
  }
  // An account that is looked at again counts from there. The entries since then are at hand for a
  // card. Another account has none yet, as nobody looks at it about a day before today.
  const looked = new Set(
    looks
      .flatMap(({ before, after }) => [before, after].flatMap((one) => one?.accountId ?? []))
      .filter((id) => cards.has(id) || !isAsBefore(id)),
  )
  const checks = [
    ...stored.checks.filter(({ accountId }) => !looked.has(accountId)),
    ...[...looked].flatMap((id) => lastOf(id) ?? []),
  ]
  const counts = (id: string) => !loans.has(id) && !looked.has(id)
  const moved = past.flatMap(({ before, after }) => [
    ...(before === null || before.date > today ? [] : [{ entry: before, sign: -1 as const }]),
    ...(after === null ? [] : [{ entry: after, sign: 1 as const }]),
  ])
  const sums = sumsAfter(
    stored.sums.filter(({ countedFor }) => !looked.has(countedFor)),
    [
      ...moved.map((one) => ({ ...one, of: sidesOf(one.entry).filter(counts) })),
      ...(looked.size === 0 ? [] : cardEntries).map((entry) => ({
        ...{ entry, sign: 1 as const, of: sidesOf(entry).filter((id) => looked.has(id)) },
      })),
    ],
    { checks },
  )
  return {
    ...stored,
    ...{ accounts, checks, sums, cardEntries },
    assumed: rowsAfter(stored.assumed, past).filter((one) => one.assumed && one.itemId !== null),
    statements: rowsAfter(stored.statements, statementSteps(changes)),
    // The payment of a loan that holds now comes first.
    items: rowsAfter(stored.items, itemSteps(changes)).toSorted((a, b) =>
      b.startsOn.localeCompare(a.startsOn),
    ),
    payments: rowsAfter(stored.payments, past),
    // What came before a date that was settled for good is still not among the lists. An item that is
    // on other days now has nothing before them.
    settlements: rowsAfter(
      stored.settlements,
      settlementSteps(changes).map(({ before, after }) => ({
        before,
        after: after && {
          ...after,
          pastSettled: after.pastSettled || (!!before?.pastSettled && !isNew.has(after.itemId)),
        },
      })),
    ),
    goals: rowsAfter(stored.goals, goalSteps(changes)),
    goalSums: goalSumsAfter(stored.goalSums, moved),
    goalsCorrected: [...stored.goalsCorrected, ...goalAmounts(changes)],
    cardChecks: allChecks.filter(({ accountId }) => cards.has(accountId)),
    loanEntries: touching(loans, stored.loanEntries),
  }
}
