import { addDays, type DateKey } from "@/shared/date"
import { type Paise, rupees } from "@/shared/money"
import type { MonthTotals } from "./month-totals"
import type { MonthView } from "./months"

/** What was spent on a day, less what came back. Null for a day to come or that nobody knows. */
export interface MonthDay {
  date: DateKey
  spending: Paise | null
  /** Without what settled a bill or subscription. */
  everyday: Paise | null
}

type Seen = Pick<MonthView, "today" | "month" | "trackingSince" | "totals">

/**
 * Every day of a month. One before anything was tracked is only known when it has an entry, as no
 * entry says nothing about it.
 */
export function monthDays({ today, month, trackingSince, totals }: Seen): readonly MonthDay[] {
  const spent = new Map(totals.byDay.map((day) => [day.date, day]))
  const days: MonthDay[] = []
  for (let date = month.start; date <= month.end; date = addDays(date, 1)) {
    const isTracked = trackingSince !== null && date >= trackingSince && date <= today
    const nothing = isTracked ? 0 : null
    days.push(spent.get(date) ?? { date, spending: nothing, everyday: nothing })
  }
  return days
}

/** One line of how a month was paid. */
export type PaidLine = { amount: Paise } & (
  { of: "account"; accountId: string } | { of: "refunds" | "written-off" }
)

/** What each account paid, then what came back and what a friend will not return. The sum is the spending. */
export function howPaid({ byAccount, refunds, writtenOff }: MonthTotals): readonly PaidLine[] {
  const lines: PaidLine[] = [
    ...byAccount.map(({ id, amount }) => ({ of: "account", accountId: id, amount }) as const),
    { of: "written-off", amount: writtenOff },
    { of: "refunds", amount: 0 - refunds },
  ]
  return lines.filter(({ amount }) => amount !== 0)
}

/** A smaller change is about the same. */
const least = rupees(50)
const worthSaying = (change: Paise) => Math.abs(change) >= least

export interface Comparison {
  /** Above zero when more was spent. Zero when that is about the same. */
  change: Paise
  /** The main category that changed most, if one did. */
  most: { id: string | null; change: Paise } | null
  /** On which nothing was spent but bills. */
  quietDays: number
}

/** A month against the same days of the one before. Null unless that one was tracked from its start. */
export function againstLastMonth(view: MonthView): Comparison | null {
  const { totals, lastMonth } = view
  if (lastMonth === null) return null
  const changes = new Map<string | null, Paise>()
  const add = (id: string | null, amount: Paise) => changes.set(id, (changes.get(id) ?? 0) + amount)
  for (const { id, amount } of totals.byCategory) add(id, amount)
  for (const { id, amount } of lastMonth.byCategory) add(id, -amount)
  const [most] = [...changes]
    .map(([id, change]) => ({ id, change }))
    .filter((one) => worthSaying(one.change))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))

  const change = totals.spending - lastMonth.spending
  // Where all came back there was spending, and with a bill alone there was none.
  const quiet = monthDays(view).filter(
    ({ date, spending, everyday }) =>
      everyday === 0 && (spending !== 0 || !totals.byDay.some((day) => day.date === date)),
  )
  return {
    change: worthSaying(change) ? change : 0,
    most: most ?? null,
    quietDays: quiet.length,
  }
}
