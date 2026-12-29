import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Account } from "./account"
import { type BalanceCheck, balanceFrom, latestCheck } from "./balance"
import type { Entry } from "./entry"
import type { MoneyMonth } from "./money-month"

export type Span = Pick<MoneyMonth, "start" | "end">

/** What the entries did to an account, without a second look at each of them. */
interface Changes<Check> {
  /** In a whole month, by its place. */
  inMonth: (place: number) => Paise
  /** From a check to the end of its month. */
  since: (check: Check, end: DateKey) => Paise
}

/**
 * What an account had at the end of each month, the last of which is now. It goes back from now, and
 * from each check on the way, so that a month that was checked shows the figure that was read, and
 * one without a check rests on the next one that has any. Null for as long as nobody had looked.
 */
export function balancesBack<Check extends BalanceCheck>(
  now: Paise,
  checks: readonly Check[],
  months: readonly Span[],
  { inMonth, since }: Changes<Check>,
): (Paise | null)[] {
  const ends: (Paise | null)[] = []
  let after = now
  for (const [place, { start, end }] of [...months.entries()].reverse()) {
    const own = checks.filter(({ date }) => date >= start && date <= end)
    const atEnd = (check: Check | null) =>
      check === null ? after : check.amount + since(check, end)
    ends.unshift(checks.some(({ date }) => date <= end) ? atEnd(latestCheck(own)) : null)
    // The first day on which somebody looked is the nearest to the months before.
    const [first] = own.map(({ date }) => date).sort()
    const nearest = latestCheck(own.filter(({ date }) => date === first))
    after = atEnd(nearest) - inMonth(place)
  }
  return ends
}

/** What an account had from the end of a day on, until the next one. Null while nobody had looked. */
export interface DayBalance {
  date: DateKey
  amount: Paise | null
}

/** Only the days on which it became something else, with the first and the last one. */
export const stepsIn = (days: readonly DayBalance[]): readonly DayBalance[] =>
  days.filter(({ amount }, at) => at === days.length - 1 || days[at - 1]?.amount !== amount)

/**
 * What an account had at the end of each day, the last of which is now. It says the same as
 * `balancesBack` at the end of each month: after a check, its month goes on from it, and the days
 * before it go back from it. So what nobody can explain shows where a month begins.
 */
export function balancesByDay<Check extends BalanceCheck>(
  now: Paise,
  checks: readonly Check[],
  months: readonly Span[],
  { onDay, since }: { onDay: (date: DateKey) => Paise; since: (check: Check) => Paise },
): readonly DayBalance[] {
  const byDay = Map.groupBy(checks, ({ date }) => date)
  const [first] = [...byDay.keys()].sort()
  const readOn = (date: DateKey) => {
    const check = latestCheck(byDay.get(date) ?? [])
    return check && check.amount + since(check)
  }
  let after = now
  const days: DayBalance[] = []
  for (const { start, end } of months.toReversed()) {
    const back: { date: DateKey; amount: Paise; read: Paise | null }[] = []
    for (let date = end; date >= start; date = addDays(date, -1)) {
      const read = readOn(date)
      back.unshift({ date, read, amount: read ?? after })
      after = (read ?? after) - onDay(date)
    }
    let last: Paise | null = null
    const forward = back.map(({ date, read, amount }) => {
      last = read ?? (last === null ? null : last + onDay(date))
      return { date, amount: first !== undefined && date >= first ? (last ?? amount) : null }
    })
    days.unshift(...forward)
  }
  return days
}

/** The same for a loan, which goes forward from a check, as its interest rests on each day. */
export const loanBalances = (
  account: Account,
  checks: readonly BalanceCheck[],
  entries: readonly Entry[],
  months: readonly Span[],
): (Paise | null)[] => {
  const found = new Map<BalanceCheck, ReturnType<typeof balanceFrom>>()
  return months.map(({ end }) => {
    const check = latestCheck(checks.filter(({ date }) => date <= end))
    if (check === null) return null
    const balanceAt = found.get(check) ?? balanceFrom(account, check, entries)
    found.set(check, balanceAt)
    return balanceAt(end)
  })
}
