import { addDays, type DateKey, daysBetween } from "@/shared/date"
import type { ItemState } from "./item"
import { nextOpen, openOccurrences } from "./open"
import type { MainIncomeState, MoneySnapshot } from "./snapshot"

/** The days that safe to spend has to last for. */
export interface Window {
  from: DateKey
  /** Its last day. */
  to: DateKey
  days: number
  /** Why it ends there. The caption says so when it is not payday. */
  covers: "until-payday" | "late-income" | "no-payday"
}

const whileLate = 7
const withoutPayday = 30

const earliest = (dates: readonly (DateKey | null)[]): DateKey | null =>
  dates.reduce(
    (first, date) => (first === null || (date !== null && date < first) ? date : first),
    null,
  )

/** An item that was changed ahead is two items, and either can have the next date. */
export function mainIncomeOf(items: readonly ItemState[], today: DateKey): MainIncomeState | null {
  const main = items.filter(({ item }) => item.isMainIncome)
  if (main.length === 0) return null
  return {
    payday: earliest(main.map((state) => nextOpen(state, today))),
    late: earliest(main.map((state) => openOccurrences(state, today, today)[0]?.due ?? null)),
  }
}

export function windowOf({
  today,
  mainIncome,
}: Pick<MoneySnapshot, "today" | "mainIncome">): Window {
  const covering = (days: number, covers: Window["covers"]): Window => {
    return { from: today, to: addDays(today, days - 1), days, covers }
  }
  if (mainIncome?.late) return covering(whileLate, "late-income")
  if (!mainIncome?.payday) return covering(withoutPayday, "no-payday")
  return covering(daysBetween(today, mainIncome.payday), "until-payday")
}
