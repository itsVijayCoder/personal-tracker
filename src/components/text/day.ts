import type { DateKey } from "@/shared/date"

const written = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options })
const weekday = written({ weekday: "short" })

/** "Sat" */
export const weekdayOf = (date: DateKey): string => weekday.format(Date.parse(date))
