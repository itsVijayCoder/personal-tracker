import * as z from "zod"
import { invariant } from "./invariant"

/** A day as YYYY-MM-DD. It has no time and no time zone, so it cannot shift. */
export type DateKey = `${number}-${number}-${number}`

const calendarDay = z.iso.date()
const isDateKey = (value: unknown): value is DateKey => calendarDay.safeParse(value).success

export const dateKey: z.ZodType<DateKey> = z.custom<DateKey>(isDateKey, "This day does not exist")

const dayInMs = 86_400_000

// Days are counted in UTC, where every day has 24 hours.
const toMs = (date: DateKey) => Date.parse(`${date}T00:00:00Z`)

function toKey(date: Date): DateKey {
  const key = date.toISOString().slice(0, 10)
  invariant(isDateKey(key), `${key} is not a day`)
  return key
}

export function addDays(date: DateKey, days: number): DateKey {
  invariant(Number.isInteger(days), "a part of a day")
  return toKey(new Date(toMs(date) + days * dayInMs))
}

/** The same day of another month, or `day` if given. A day the month lacks becomes its last day. */
export function addMonths(date: DateKey, months: number, day?: number): DateKey {
  invariant(Number.isInteger(months), "a part of a month")
  const from = new Date(toMs(date))
  const wanted = day ?? from.getUTCDate()
  invariant(Number.isInteger(wanted) && wanted >= 1 && wanted <= 31, "a day no month has")

  const target = new Date(from)
  // Day 0 of the month after is the last day of the month that is wanted.
  target.setUTCMonth(from.getUTCMonth() + months + 1, 0)
  target.setUTCDate(Math.min(wanted, target.getUTCDate()))
  return toKey(target)
}

export const daysBetween = (from: DateKey, to: DateKey): number => (toMs(to) - toMs(from)) / dayInMs

function exists(zone: string): boolean {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(0) !== ""
  } catch {
    return false
  }
}

/** The name of a time zone, as a phone gives it, such as Asia/Kolkata. */
export const timeZone = z.string().max(64).refine(exists, "This time zone does not exist")

function localTime(now: number, timeZone: string): Record<string, string> {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
  return Object.fromEntries(format.formatToParts(now).map(({ type, value }) => [type, value]))
}

export function todayIn(now: number, timeZone: string): DateKey {
  const { year, month, day } = localTime(now, timeZone)
  return dateKey.parse(`${year}-${month}-${day}`)
}

/** What a clock on the wall shows, as minutes since midnight. */
export function minutesInto(now: number, timeZone: string): number {
  const { hour, minute } = localTime(now, timeZone)
  return Number(hour) * 60 + Number(minute)
}
