import { addMonths, type DateKey } from "@/shared/date"

/** The first time a day of the month comes round after a date. Days run from 1 to 28. */
export function nextOn(day: number, after: DateKey): DateKey {
  const sameMonth = addMonths(after, 0, day)
  return sameMonth > after ? sameMonth : addMonths(after, 1, day)
}
