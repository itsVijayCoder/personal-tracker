import { addDays, addMonths, type DateKey } from "@/shared/date"

/** The day a money month starts on: payday, or a day of the month from 1 to 28. */
export type MonthStart = "payday" | number

export interface MoneyMonth {
  /** The calendar month whose 16th falls inside, such as 2026-12. */
  name: string
  start: DateKey
  /** Its last day. */
  end: DateKey
}

/**
 * Where the month begins that holds this 16th: on one of the days up to it, after the 16th before.
 * One start for each calendar month, so no name repeats or goes missing.
 */
function startOf(sixteenth: DateKey, starts: number | readonly DateKey[]): DateKey {
  const before = addMonths(sixteenth, -1)
  const on = (day: number) => addMonths(day <= 16 ? sixteenth : before, 0, day)
  if (typeof starts === "number") return on(starts)

  const due = starts.find((date) => date > before && date <= sixteenth)
  if (due !== undefined) return due
  const nearest = starts.findLast((date) => date <= before) ?? starts[0]
  return on(nearest === undefined ? 1 : Number(nearest.slice(8)))
}

/**
 * The money month that a day belongs to. `starts` is a day of the month, or every due date of the
 * main income from the first one on, oldest first. Without any it is the 1st.
 */
export function moneyMonth(date: DateKey, starts: number | readonly DateKey[]): MoneyMonth {
  const near = addMonths(date, 0, 16)
  const sixteenth =
    [addMonths(near, 1), near].find((day) => startOf(day, starts) <= date) ?? addMonths(near, -1)
  return {
    name: sixteenth.slice(0, 7),
    start: startOf(sixteenth, starts),
    end: addDays(startOf(addMonths(sixteenth, 1), starts), -1),
  }
}

/** The name of the month that starts on this day, for when nothing else is known of it yet. */
export const monthNamed = (start: DateKey): string =>
  (start <= addMonths(start, 0, 16) ? start : addMonths(start, 1, 1)).slice(0, 7)
