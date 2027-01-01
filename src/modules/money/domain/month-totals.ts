import { type DateKey, daysBetween } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import type { OwnAccount, Person } from "./account"
import { behaviourOf } from "./behaviours"
import { effect } from "./effect"
import type { Entry } from "./entry"
import { spentOf } from "./entry-page"
import type { MoneyMonth } from "./money-month"

/** A part of the month's spending. The id is null for what has no category. */
interface Part<Id = string> {
  id: Id
  amount: Paise
}
type CategoryPart = Part<string | null>

export interface MonthTotals {
  income: Paise
  /** Expenses less refunds, from any account. */
  spending: Paise
  /** The spending that did not settle a bill or subscription. */
  everyday: Paise
  /** How much the accounts set aside, the people and the loans changed. Below zero for less. */
  saved: Paise
  lent: Paise
  toLoans: Paise
  notSpentYet: Paise
  /** The days with an expense or refund, in order. */
  byDay: readonly { date: DateKey; spending: Paise; everyday: Paise }[]
  /**
   * Main categories, largest first, each with what is on itself and on its smaller ones, and what
   * went to the one bill in it that cost most.
   */
  byCategory: readonly (CategoryPart & {
    largestBill: Paise
    parts: readonly CategoryPart[]
  })[]
  /** What each own account paid, largest first. With write-offs, less refunds, it is the spending. */
  byAccount: readonly Part[]
  refunds: Paise
  writtenOff: Paise
}

/** What a month asks of an account. */
type Holder = Pick<OwnAccount, "id" | "holder" | "behaviour"> | Pick<Person, "id" | "holder">

interface Known {
  accounts: readonly Holder[]
  /** The main category of each smaller one. */
  parents: ReadonlyMap<string, string>
}

/**
 * An entry, or all of one day that are alike, added up. Its date is the day it counts on: that of a
 * salary is the day it was due, so that it belongs to that month, early or late.
 */
export type MonthEntry = Pick<
  Entry,
  "kind" | "accountId" | "toAccountId" | "amount" | "date" | "categoryId" | "itemId"
>

const add = <Id>(sums: Map<Id, Paise>, id: Id, amount: Paise) =>
  sums.set(id, (sums.get(id) ?? 0) + amount)

/** Equal ones are in the order of their ids, so that a change that is taken back moves nothing. */
const bySize = (a: Part<string | null>, b: Part<string | null>) =>
  b.amount - a.amount || ((a.id ?? "") < (b.id ?? "") ? -1 : 1)

const largestFirst = <Id extends string | null>(sums: ReadonlyMap<Id, Paise>): Part<Id>[] =>
  [...sums].map(([id, amount]) => ({ id, amount })).sort(bySize)

type ForItem = Pick<Entry, "itemId"> & { amount: Paise }

/** What went to the one bill or subscription that cost most. Zero when there was none. */
export function largestBill(paid: readonly ForItem[]): Paise {
  const bills = new Map<string, Paise>()
  for (const { itemId, amount } of paid) if (itemId !== null) add(bills, itemId, amount)
  return Math.max(0, ...bills.values())
}

/** Everything that is asked about a month. */
export function addUpMonth(
  { start, end }: MoneyMonth,
  entries: readonly MonthEntry[],
  { accounts, parents }: Known,
): MonthTotals {
  const holders = new Map(accounts.map((account) => [account.id, account]))
  const isPerson = (id: string) => holders.get(id)?.holder === "person"
  const sums = { income: 0, spending: 0, everyday: 0, refunds: 0, writtenOff: 0 }
  const flows = { saved: 0, lent: 0, toLoans: 0 }
  const byDay = new Map<DateKey, { spending: Paise; everyday: Paise }>()
  const byAccount = new Map<string, Paise>()
  const byCategory = new Map<string | null, Map<string | null, Paise>>()
  const paidIn = new Map<string | null, ForItem[]>()

  for (const entry of entries) {
    const { kind, accountId, amount, categoryId, date } = entry
    if (date < start || date > end) continue

    for (const change of effect(entry)) {
      const account = holders.get(change.accountId)
      invariant(account !== undefined, "an entry in an account that is not known")
      const flow = account.holder === "person" ? "lent" : behaviourOf(account.behaviour).monthFlow
      if (flow !== null) flows[flow] += change.amount
    }
    if (kind === "in") sums.income += amount
    if (kind === "in" || kind === "move") continue

    const spent = spentOf(entry)
    const everyday = entry.itemId === null ? spent : 0
    sums.spending += spent
    sums.everyday += everyday
    if (kind === "back") sums.refunds += amount
    else if (isPerson(accountId)) sums.writtenOff += amount
    else add(byAccount, accountId, amount)

    const day = byDay.get(date) ?? { spending: 0, everyday: 0 }
    byDay.set(date, { spending: day.spending + spent, everyday: day.everyday + everyday })
    const main = categoryId === null ? null : (parents.get(categoryId) ?? categoryId)
    const parts = byCategory.get(main) ?? new Map<string | null, Paise>()
    byCategory.set(main, add(parts, categoryId, spent))
    paidIn.set(main, [...(paidIn.get(main) ?? []), { itemId: entry.itemId, amount: spent }])
  }

  const categories = [...byCategory].map(([id, sums]) => {
    const parts = largestFirst(sums)
    return {
      id,
      amount: parts.reduce((sum, { amount }) => sum + amount, 0),
      largestBill: largestBill(paidIn.get(id) ?? []),
      parts,
    }
  })
  return {
    ...sums,
    ...flows,
    notSpentYet: sums.income - sums.spending - flows.toLoans - flows.saved - flows.lent,
    byDay: [...byDay]
      .map(([date, day]) => ({ date, ...day }))
      .sort((a, b) => (a.date < b.date ? -1 : 1)),
    byCategory: categories.sort(bySize),
    byAccount: largestFirst(byAccount),
  }
}

/** A few days say nothing about a usual one. */
const enoughDays = 7

/** Everyday spending by the days so far, today included. Null until there are enough of them. */
export function usualDay(
  everyday: Paise,
  { start, end }: MoneyMonth,
  today: DateKey,
  trackingSince: DateKey,
): Paise | null {
  const first = trackingSince > start ? trackingSince : start
  const days = daysBetween(first, today < end ? today : end) + 1
  return days < enoughDays ? null : Math.round(everyday / days)
}
