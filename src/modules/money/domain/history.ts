import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Account } from "./account"
import { type BalanceCheck, balanceOf, latestCheck } from "./balance"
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

/** The same for a loan, which goes forward from a check, as its interest rests on each day. */
export const loanBalances = (
  account: Account,
  checks: readonly BalanceCheck[],
  entries: readonly Entry[],
  months: readonly Span[],
): (Paise | null)[] =>
  months.map(({ end }) => {
    const check = latestCheck(checks.filter(({ date }) => date <= end))
    return check && balanceOf(account, check, entries, end)
  })
