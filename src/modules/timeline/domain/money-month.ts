import { addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { type MoneyMonth, moneyMonth, type MonthStart } from "@/modules/money/domain"
import type { Item, ItemState } from "./item"
import { firstDate, occurrences } from "./occurrences"
import { openOccurrences } from "./open"

const isMonthly = ({ rule }: Item) => rule.repeats === "month" && rule.every === 1

/**
 * The money month that a day belongs to. From payday, it starts when the main income is due, also
 * when that was skipped, so a month never moves afterwards.
 */
export function moneyMonthOf(
  date: DateKey,
  start: MonthStart,
  items: readonly ItemState[],
): MoneyMonth {
  if (start !== "payday") return moneyMonth(date, start)
  const main = items.map(({ item }) => item).filter((item) => item.isMainIncome && isMonthly(item))
  // The month ends before the next one starts, which is within two months.
  const soon = addMonths(date, 2)
  const paydays = main.flatMap((item) => {
    // The months before the first payday follow it, so it is always known.
    const first = firstDate(item)
    return occurrences(item, first, first > soon ? first : soon)
  })
  return moneyMonth(date, paydays.sort())
}

/** The day each salary that came was due, by its entry. */
export const salariesDue = (items: readonly ItemState[]): ReadonlyMap<string, DateKey> =>
  new Map(
    items
      .filter(({ item }) => item.isMainIncome)
      .flatMap(({ settlements }) => settlements)
      .flatMap(({ transactionId, date }) =>
        transactionId === null ? [] : [[transactionId, date]],
      ),
  )

/** The open bills and subscriptions up to the last day of a month, with those that are overdue. */
export function billsToCome(items: readonly ItemState[], today: DateKey, until: DateKey): Paise {
  if (until < today) return 0
  return items
    .filter(({ item }) => item.entryKind === "out")
    .reduce((sum, state) => {
      return sum + state.item.amount * openOccurrences(state, today, until).length
    }, 0)
}
