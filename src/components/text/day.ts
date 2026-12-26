import { addDays, type DateKey } from "@/shared/date"

const written = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options })
const weekday = written({ weekday: "short" })
const inThisYear = written({ day: "numeric", month: "short" })
const inAnotherYear = written({ day: "numeric", month: "short", year: "numeric" })

/** "Sat" */
export const weekdayOf = (date: DateKey): string => weekday.format(Date.parse(date))

/** "Today", "Yesterday", "Sat, 19 Dec", or "19 Dec 2025" of another year. */
export function dayText(date: DateKey, today: DateKey): string {
  if (date === today) return "Today"
  if (date === addDays(today, -1)) return "Yesterday"
  if (date.slice(0, 4) !== today.slice(0, 4)) return inAnotherYear.format(Date.parse(date))
  // Put together here, as browsers do not agree on the comma.
  return `${weekdayOf(date)}, ${inThisYear.format(Date.parse(date))}`
}
