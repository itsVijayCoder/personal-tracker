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

/** The entries that a list of changes is about. */
export const entrySteps = (changes: readonly Change<MoneyRows>[]): readonly EntryStep[] =>
  changes.flatMap((change) =>
    change.table === "transactions" && change.op !== "repoint" ? [stepOf(change)] : [],
  )

/** What a list of changes says of the dates of items. */
export const settlementSteps = (changes: readonly Change<MoneyRows>[]) =>
  changes.flatMap((change) =>
    change.table === "settlements" && change.op !== "repoint" ? [stepOf(change)] : [],
  )

/** What it says of the looks at accounts, and of the statements of cards. */
export const checkSteps = (changes: readonly Change<MoneyRows>[]) =>
  changes.flatMap((change) =>
    change.table === "balanceChecks" && change.op !== "repoint" ? [stepOf(change)] : [],
  )
export const statementSteps = (changes: readonly Change<MoneyRows>[]) =>
  changes.flatMap((change) =>
    change.table === "cardStatements" && change.op !== "repoint" ? [stepOf(change)] : [],
  )

/** What it says of what is planned. */
const itemSteps = (changes: readonly Change<MoneyRows>[]) =>
  changes.flatMap((change) =>
    change.table === "items" && change.op !== "repoint" ? [stepOf(change)] : [],
  )

/** What it says of goals, and of what they hold beside their entries. */
const goalSteps = (changes: readonly Change<MoneyRows>[]) =>
  changes.flatMap((change) =>
    change.table === "goals" && change.op !== "repoint" ? [stepOf(change)] : [],
  )
/** Below zero for what is taken away. */
export const goalAmounts = (changes: readonly Change<MoneyRows>[]) =>
  changes.flatMap((change) => {
    if (change.table !== "goalCorrections" || change.op === "repoint") return []
    const { before, after } = stepOf(change)
    return [
      ...(before === null ? [] : [{ ...before, amount: 0 - before.amount }]),
      ...(after === null ? [] : [after]),
    ]
  })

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
    // One that comes to these rows with its change was not among them before.
    ...steps.flatMap(({ after }) => (after === null || known.has(after.id) ? [] : [after])),
  ]
}

const sidesOf = ({ accountId, toAccountId }: Pick<StoredEntry, "accountId" | "toAccountId">) =>
  toAccountId === null ? [accountId] : [accountId, toAccountId]

/** What came after the last check of each account, with some entries added or taken away. */
function sumsAfter(
  sums: readonly EntrySum[],
  entries: readonly { entry: StoredEntry; sign: 1 | -1; of: readonly string[] }[],
  { checks }: Pick<StoredLists, "checks">,
): EntrySum[] {
  const all = new Map<string, EntrySum>()
  const add = ({ countedFor, kind, accountId, toAccountId, amount }: EntrySum) => {
    const key = `${countedFor} ${kind} ${accountId} ${toAccountId ?? ""}`
    const before = all.get(key)?.amount ?? 0
    all.set(key, { countedFor, kind, accountId, toAccountId, amount: before + amount })
  }
  sums.forEach(add)
  for (const { entry, sign, of } of entries) {
    for (const countedFor of of) {
      const check = checks.find(({ accountId }) => accountId === countedFor)
      if (check === undefined || !countsAfter(check, entry)) continue
      add({ ...entry, countedFor, amount: sign * entry.amount })
    }
  }
  // Something is to be taken away that is not there any more, as when Undo comes too late.
  if ([...all.values()].some(({ amount }) => amount < 0)) throw movedVersion()
  return [...all.values()].filter(({ amount }) => amount !== 0)
}

/** What the entries of goals come to, with some of them added or taken away. */
function goalSumsAfter(
  sums: readonly GoalSum[],
  entries: readonly { entry: StoredEntry; sign: 1 | -1 }[],
): GoalSum[] {
  const own = entries.flatMap(({ entry: { goalId, ...entry }, sign }) =>
    goalId === null ? [] : [{ ...entry, goalId, amount: sign * entry.amount }],
  )
  if (own.length === 0) return [...sums]
  const all = new Map<string, GoalSum>()
  for (const { goalId, kind, accountId, toAccountId, amount } of [...sums, ...own]) {
    const key = `${goalId} ${kind} ${accountId} ${toAccountId ?? ""}`
    const before = all.get(key)?.amount ?? 0
    all.set(key, { goalId, kind, accountId, toAccountId, amount: before + amount })
  }
  if ([...all.values()].some(({ amount }) => amount < 0)) throw movedVersion()
  return [...all.values()].filter(({ amount }) => amount !== 0)
}

/** All accounts are at hand, so one that is not there, or whose type is not, is gone by now. */
function accountsAfter(
  { accounts, types }: Pick<StoredLists, "accounts" | "types">,
  changes: readonly Change<MoneyRows>[],
): StoredAccount[] {
  const steps = changes.flatMap((change) =>
    change.table === "accounts" && change.op !== "repoint" ? [stepOf(change)] : [],
  )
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
  const items = rowsAfter(stored.items, itemSteps(changes))
  const plans = new Set(items.flatMap(({ id, paysBack }) => (paysBack === null ? [] : [id])))

  const known = new Map([...stored.checks, ...stored.cardChecks].map((one) => [one.id, one]))
  const allChecks = rowsAfter([...known.values()], looks)
  /** Whether an account still counts from the same look, as it was an older one that changed. */
  const isAsBefore = (id: string) => {
    const [last, now] = [stored.checks, allChecks].map((some) =>
      latestCheck(some.filter(({ accountId }) => accountId === id)),
    )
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
    ...[...looked].flatMap((id) => {
      const own = allChecks.filter(({ accountId }) => accountId === id)
      const last = latestCheck(own)
      return own.filter((one) => one === last)
    }),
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
    statements: rowsAfter(stored.statements, statementSteps(changes)),
    items,
    parts: rowsAfter(stored.parts, past).filter(({ itemId }) => plans.has(itemId ?? "")),
    settlements: rowsAfter(stored.settlements, settlementSteps(changes)),
    goals: rowsAfter(stored.goals, goalSteps(changes)),
    goalSums: goalSumsAfter(stored.goalSums, moved),
    goalsCorrected: [...stored.goalsCorrected, ...goalAmounts(changes)],
    cardChecks: allChecks.filter(({ accountId }) => cards.has(accountId)),
    loanEntries: touching(loans, stored.loanEntries),
  }
}
