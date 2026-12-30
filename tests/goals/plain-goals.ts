import type { StoredCheck, StoredEntry } from "../../src/modules/money/domain"
import type { DateKey } from "../../src/shared/date"
import type { Start } from "../memory/world"

/*
 * What goals hold and what is set aside, worked out slowly from every row there is: one day after
 * the other, and one entry after the other. It shares no code with `src`, only the shape of a row.
 */

const dayInMs = 86_400_000
const toDay = (key: string): number => Math.round(Date.parse(`${key}T00:00:00Z`) / dayInMs)

interface PlainGoal {
  /** Opening, entries and corrections, though it has ended or this is below nothing. */
  sum: number
  /** What a person is told. */
  holds: number
  short: number
}
export interface PlainGoals {
  goals: Record<string, PlainGoal>
  /** What the accounts hold that are set aside. */
  balances: Record<string, number>
  total: number
  /** What is in no goal. */
  free: number
  /** What goals hold and is not there. */
  over: number
}

/** The accounts of which somebody says that they are set aside. */
const asideIn = ({ accounts = [], accountTypes = [] }: Start): string[] =>
  accounts
    .filter(({ holder, typeId }) => {
      const type = accountTypes.find(({ id }) => id === typeId)
      return holder === "me" && type?.behaviour === "aside"
    })
    .map(({ id }) => id)

/** What an entry puts into one account, or takes out of it. */
function putInto(id: string, { kind, accountId, toAccountId, amount }: StoredEntry): number {
  let sum = 0
  if (accountId === id) sum += kind === "in" || kind === "back" ? amount : -amount
  if (toAccountId === id) sum += amount
  return sum
}

/** Goes through the days of an account, and starts again from each figure that was read. */
function balanceOf(id: string, rows: Start, today: number): number {
  const reads = (rows.balanceChecks ?? []).filter(({ accountId }) => accountId === id)
  const entries = (rows.transactions ?? []).filter((one) => putInto(id, one) !== 0)
  const days = [...reads, ...entries].map(({ date }) => toDay(date))
  let balance = 0
  for (let day = Math.min(...days); day <= today; day++) {
    const isToday = ({ date }: { date: string }) => toDay(date) === day
    const read = reads.filter(isToday).reduce<StoredCheck | null>((last, one) => {
      return last === null || one.checkedAt > last.checkedAt ? one : last
    }, null)
    if (read !== null) balance = read.amount
    for (const entry of entries.filter(isToday)) {
      const isHeld = entry.accountId === id ? entry.beforeCheck : entry.toBeforeCheck
      const isInIt = read !== null && (isHeld || entry.enteredAt <= read.checkedAt)
      if (!isInIt) balance += putInto(id, entry)
    }
  }
  return balance
}

export function plainGoals(rows: Start, day: DateKey): PlainGoals {
  const today = toDay(day)
  const aside = asideIn(rows)
  const { goals = [], goalCorrections = [], transactions = [] } = rows
  const past = transactions.filter(({ date }) => toDay(date) <= today)
  const sums = goals.map(({ id, opening, status }): [string, PlainGoal] => {
    let sum = opening
    for (const entry of past) {
      if (entry.goalId !== id) continue
      for (const account of aside) sum += putInto(account, entry)
    }
    for (const one of goalCorrections) if (one.goalId === id) sum += one.amount
    const isOpen = status === "active"
    return [id, { sum, holds: isOpen && sum > 0 ? sum : 0, short: isOpen && sum < 0 ? 0 - sum : 0 }]
  })
  const balances = Object.fromEntries(aside.map((id) => [id, balanceOf(id, rows, today)]))
  const added = Object.values(balances).reduce((all, one) => all + one, 0)
  const total = added > 0 ? added : 0
  const held = sums.reduce((all, [, { holds }]) => all + holds, 0)
  return {
    ...{ goals: Object.fromEntries(sums), balances, total },
    free: held < total ? total - held : 0,
    over: held > total ? held - total : 0,
  }
}
