import { addDays, addMonths, type DateKey } from "@/shared/date"

const written = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options })
const weekday = written({ weekday: "short" })
const inThisYear = written({ day: "numeric", month: "short" })
const inAnotherYear = written({ day: "numeric", month: "short", year: "numeric" })

/** "Sat" */
export const weekdayOf = (date: DateKey): string => weekday.format(Date.parse(date))

/** "Today", "Yesterday", "Sat, 19 Dec", or "19 Dec 2025" where the year is not plain. */
export function dayText(date: DateKey, today: DateKey): string {
  if (date === today) return "Today"
  if (date === addDays(today, -1)) return "Yesterday"
  return dateText(date, today)
}

/** The same without its weekday, for where there is little room: "19 Dec" */
export const shortDayText = (date: DateKey, today: DateKey): string =>
  dayText(date, today).replace(/^\w+, /, "")

/** `shortDayText` after other words: "today", "19 Dec" */
export const innerDayText = (date: DateKey, today: DateKey): string =>
  shortDayText(date, today).replace(/^[TY]/, (letter) => letter.toLowerCase())

/** A day by its date alone, also today: "25 Dec" */
export const plainDayText = (date: DateKey, today: DateKey): string =>
  dateText(date, today).replace(/^\w+, /, "")

/** `dayText` for the middle of a sentence, where every day has its date. */
export function dateText(date: DateKey, today: DateKey): string {
  // The next January needs no year in December.
  const isSoon = date > today && date < addMonths(today, 11)
  if (!isSoon && date.slice(0, 4) !== today.slice(0, 4))
    return inAnotherYear.format(Date.parse(date))
  // Put together here, as browsers do not agree on the comma.
  return `${weekdayOf(date)}, ${inThisYear.format(Date.parse(date))}`
}

const longWeekday = written({ weekday: "long" })
const month = { short: inThisYear, long: written({ day: "numeric", month: "long" }) }

/** "Thursday 31 Dec" for a title, "Thursday 31 December" to be read out. */
export const wholeDayText = (date: DateKey, as: "short" | "long" = "short"): string =>
  `${longWeekday.format(Date.parse(date))} ${month[as].format(Date.parse(date))}`

const inFull = {
  plain: written({ month: "long" }),
  withYear: written({ month: "long", year: "numeric" }),
}

/** "November" for the month "2026-11", with its year where another November could be meant. */
export function monthText(name: string, today: DateKey): string {
  const first = Date.parse(`${name}-01`)
  const isPlain =
    first > Date.parse(addMonths(today, -11)) && first < Date.parse(addMonths(today, 11))
  return inFull[isPlain ? "plain" : "withYear"].format(first)
}

/** The same under a chart: "Nov" */
export const shortMonthText = (name: string, today: DateKey): string =>
  monthText(name, today).slice(0, 3)
