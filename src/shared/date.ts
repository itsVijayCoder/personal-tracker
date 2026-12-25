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

/** For a day that is known to exist, so that only its year can be one that has no key. */
const hasFourDigitYear = (key: string): key is DateKey => /^\d{4}-/.test(key)

const twoDigits = (value: number) => (value < 10 ? `0${value}` : `${value}`)

function keyOf(year: number, month: number, day: number): DateKey {
  const key = `${String(year).padStart(4, "0")}-${twoDigits(month)}-${twoDigits(day)}`
  invariant(hasFourDigitYear(key), `${key} is not a day`)
  return key
}

const toKey = (date: Date): DateKey =>
  keyOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())

export function addDays(date: DateKey, days: number): DateKey {
  invariant(Number.isInteger(days), "a part of a day")
  return toKey(new Date(toMs(date) + days * dayInMs))
}

const isDayOfMonth = (day: number) => Number.isInteger(day) && day >= 1 && day <= 31

/** The same day of another month, or `day` if given. A day the month lacks becomes its last day. */
export function addMonths(date: DateKey, months: number, day?: number): DateKey {
  invariant(Number.isInteger(months), "a part of a month")
  const from = new Date(toMs(date))
  const wanted = day ?? from.getUTCDate()
  invariant(isDayOfMonth(wanted), "a day no month has")

  const target = new Date(from)
  // Day 0 of the month after is the last day of the month that is wanted.
  target.setUTCMonth(from.getUTCMonth() + months + 1, 0)
  target.setUTCDate(Math.min(wanted, target.getUTCDate()))
  return toKey(target)
}

function lengthOf(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

const partsOf = (date: DateKey) => {
  const from = new Date(toMs(date))
  return { year: from.getUTCFullYear(), month: from.getUTCMonth() + 1, day: from.getUTCDate() }
}

// Home asks for thousands of days in a row. The two below count on from the last one, which takes a
// small part of the time that addDays and addMonths need, as these work each day out anew.

/** A day, and every so many days after it. It never ends. */
export function* everyDays(first: DateKey, days: number): Generator<DateKey, never> {
  invariant(Number.isInteger(days) && days > 0, "a step of whole days")
  let { year, month, day } = partsOf(first)
  for (;;) {
    yield keyOf(year, month, day)
    day += days
    for (let length = lengthOf(year, month); day > length; length = lengthOf(year, month)) {
      day -= length
      month = month === 12 ? 1 : month + 1
      if (month === 1) year++
    }
  }
}

/** A day of the month of `first`, and of every so many months after it. It never ends. */
export function* everyMonths(
  first: DateKey,
  months: number,
  day: number,
): Generator<DateKey, never> {
  invariant(Number.isInteger(months) && months > 0, "a step of whole months")
  invariant(isDayOfMonth(day), "a day no month has")
  let { year, month } = partsOf(first)
  for (;;) {
    yield keyOf(year, month, Math.min(day, lengthOf(year, month)))
    month += months
    year += Math.floor((month - 1) / 12)
    month = ((month - 1) % 12) + 1
  }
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
