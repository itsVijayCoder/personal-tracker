import { moneyMonthOf, startSettings } from "@/modules/timeline/domain"
import { addDays, type DateKey } from "@/shared/date"
import type { MoneyMonth, MonthStart, Span } from "../domain"
import { itemOf } from "./items"
import type { MoneyReader } from "./ports"

export interface MonthPorts<Read extends keyof MoneyReader> {
  money: Pick<MoneyReader, Read | "monthFacts">
  /** Until it can be chosen. */
  monthStart?: MonthStart
}

export const earlier = (one: DateKey, other: DateKey): DateKey => (one < other ? one : other)

/** When the months are, and since when anything is known. */
export async function readCalendar({
  money,
  monthStart = startSettings.monthStart,
}: MonthPorts<never>) {
  const { mainIncome, trackingSince, firstEntry } = await money.monthFacts()
  const items = mainIncome.map((row) => ({ item: itemOf(row), settlements: [] }))
  const known = [trackingSince, firstEntry].flatMap((date) => date ?? []).sort()
  const monthOn = (day: DateKey): MoneyMonth => moneyMonthOf(day, monthStart, items)
  const monthBefore = ({ start }: Span) => monthOn(addDays(start, -1))
  return {
    ...{ monthOn, monthBefore, trackingSince, knownSince: known[0] ?? null },
    /** The month of a day after as many before it, the oldest first. */
    lastMonths: (today: DateKey, before: number): MoneyMonth[] => {
      const months = [monthOn(today)]
      for (let left = before; left > 0; left--) {
        const [oldest] = months
        if (oldest !== undefined) months.unshift(monthBefore(oldest))
      }
      return months
    },
  }
}
